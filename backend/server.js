'use strict';
// Xanlıqlar — vahid backend: API + tətbiq (admin panel və APK eyni veb tətbiqi istifadə edir).
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { Pool, types } = require('pg');

types.setTypeParser(1082, v => v);               // date → 'YYYY-MM-DD'
types.setTypeParser(1700, parseFloat);           // numeric → number
types.setTypeParser(20, v => parseInt(v, 10));   // bigint → number

const PORT = +process.env.PORT || 3045;
const WIALON_URL = process.env.WIALON_API_URL || 'https://hst-api.wialon.com';
const WIALON_TOKEN = process.env.WIALON_TOKEN || '';
const TURN_URLS = (process.env.TURN_URLS || '').split(',').map(x => x.trim()).filter(Boolean), TURN_SECRET = process.env.TURN_SECRET || '';
const PUBLIC = path.join(__dirname, 'public'), RELEASES = path.join(__dirname, 'releases');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c timezone=Asia/Baku' });

// X-Op-Id ilə gələn əməliyyat bütövlükdə bir tranzaksiyada icra olunur (aşağıda opRun): onun bağlantısı burada saxlanır
// və q/tx avtomatik onu işlədir.
const opConn = new (require('async_hooks').AsyncLocalStorage)();
const q = (t, p) => (opConn.getStore() || pool).query(t, p).then(r => r.rows);
const q1 = (t, p) => q(t, p).then(r => r[0]);
async function tx(fn) {
  if (opConn.getStore()) return fn(q); // artıq əməliyyatın tranzaksiyasındayıq
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn((t, p) => c.query(t, p).then(r => r.rows));
    await c.query('COMMIT');
    return r;
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}

// Təkrarın qarşısı: cihaz hər əməliyyata unikal X-Op-Id verir. Qeyd, dəyişiklik və saxlanan cavab EYNİ tranzaksiyadadır:
// server yarıda dayansa hər şey geri qayıdır (yarımçıq dəyişiklik və "ilişmiş" əməliyyat qalmır), cihaz sonra yenidən göndərir.
// Eyni əməliyyat paralel iki dəfə gəlsə ikincisi birincinin bitməsini gözləyir və onun cavabını alır.
async function opRun(op, staffId, fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    if (!(await c.query('INSERT INTO ops (id, staff_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id', [op, staffId])).rows[0]) {
      const old = (await c.query('SELECT staff_id, response FROM ops WHERE id = $1', [op])).rows[0];
      await c.query('ROLLBACK');
      if (!old || !old.response) throw new HttpError(503, 'Əməliyyat icra olunur — bir az sonra');
      if (old.staff_id !== staffId) throw new HttpError(403, 'Əməliyyat başqa hesaba aiddir');
      return { replay: old.response };
    }
    const out = await opConn.run(c, fn);
    await c.query('UPDATE ops SET response = $2 WHERE id = $1', [op, JSON.stringify(out ?? {})]);
    await c.query('COMMIT');
    return { out };
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = msg => { throw new HttpError(400, msg); };
const need = (cond, msg) => { if (!cond) bad(msg); };

// ── auth ────────────────────────────────────────────────────────────────────
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
function hashPass(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(pw, salt, 32).toString('hex') };
}
const checkPass = (pw, salt, hash) =>
  crypto.timingSafeEqual(Buffer.from(hashPass(pw, salt).hash, 'hex'), Buffer.from(hash, 'hex'));

const PERMS = ['customers', 'customers_edit', 'orders', 'deliver', 'payments', 'calls', 'debts', 'reports', 'gps'];
const ROLE_DEFAULTS = {
  seller: ['customers', 'customers_edit', 'orders', 'payments', 'calls', 'debts', 'gps'],
  driver: ['customers', 'deliver', 'payments', 'debts', 'gps'],
};
const can = (u, p) => u.role === 'super' ||
  (PERMS.includes(p) && (p in u.permissions ? !!u.permissions[p] : ROLE_DEFAULTS[u.role].includes(p)));
const userOut = u => ({
  id: u.id, name: u.name, login: u.login, role: u.role, zone_id: u.zone_id,
  perms: Object.fromEntries([...PERMS, 'admin'].map(p => [p, can(u, p)])),
});
// Sürücü yalnız öz zonasını görür (siyahılarda).
const zoneScope = (u, asked) => (u.role === 'driver' && u.zone_id) ? u.zone_id : (asked ? +asked : null);

const loginTries = new Map(); // ip → [timestamps]; ponytail: yaddaşda, tək proses üçün kifayətdir
function rateLimit(ip) {
  const now = Date.now(), arr = (loginTries.get(ip) || []).filter(t => now - t < 600e3);
  if (arr.length >= 10) throw new HttpError(429, 'Çox cəhd. 10 dəqiqə sonra yoxlayın.');
  arr.push(now); loginTries.set(ip, arr);
}

// ── köməkçilər ──────────────────────────────────────────────────────────────
const { fold, matchZone } = require('./zones');
const { analyzeDay, sensorValue } = require('./gps-day');
const detectZone = async address => matchZone(address, await q('SELECT id, name FROM zones WHERE active'));
const pickDriver = (x, zoneId, date) => x(
  `SELECT s.id, s.name FROM staff s
   LEFT JOIN orders o ON o.driver_id = s.id AND o.plan_date = $2 AND o.status = 'pending'
   WHERE s.role = 'driver' AND s.active AND s.zone_id = $1
   GROUP BY s.id ORDER BY count(o.id), s.name LIMIT 1`, [zoneId, date]).then(r => r[0]);
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const isUuid = s => /^[0-9a-f-]{36}$/i.test(s || '');
const money = v => { const n = Math.round(parseFloat(v) * 100) / 100; return Number.isFinite(n) ? n : NaN; };
const settingsObj = async () => Object.fromEntries((await q('SELECT key, value FROM settings')).map(r => [r.key, r.value]));
function latestRelease() {
  try { return JSON.parse(fs.readFileSync(path.join(RELEASES, 'latest.json'), 'utf8')); } catch { return null; }
}

const ORDER_SELECT = `
  SELECT o.id, o.customer_id, o.driver_id, o.zone_id, o.plan_date, o.status, o.total_amount, o.note, o.completed_at,
    c.name AS customer_name, c.phone, c.address, c.address_url, c.canister_count, b.debt, s.name AS driver_name,
    (SELECT json_agg(json_build_object('product_id', i.product_id, 'name', p.name, 'qty', i.qty, 'unit_price', i.unit_price, 'is_canister', p.is_canister))
       FROM order_items i JOIN products p ON p.id = i.product_id WHERE i.order_id = o.id) AS items,
    (SELECT COALESCE(sum(amount), 0) FROM payments WHERE order_id = o.id) AS paid
  FROM orders o JOIN customers c ON c.id = o.customer_id
  JOIN customer_balance b ON b.customer_id = c.id LEFT JOIN staff s ON s.id = o.driver_id`;

// ── Wialon GPS ──────────────────────────────────────────────────────────────
const wl = { sid: null, gisSid: null, uid: null, at: 0, data: null };
const addrCache = new Map();   // "lat,lon" (4 onluq ≈ 10 m) → ünvan
const stopped = new Map();     // unit id → { lat, lon, since }; ponytail: yaddaşdadır, server yenidən başlayanda sıfırlanır
async function wialon(svc, params, sid) {
  const body = new URLSearchParams({ svc, params: JSON.stringify(params) });
  if (sid) body.set('sid', sid);
  const r = await fetch(`${WIALON_URL}/wialon/ajax.html`, { method: 'POST', body, signal: AbortSignal.timeout(8000) });
  return r.json();
}
const WIALON_HOST = new URL(WIALON_URL).host;
// Koordinat → ünvan (Wialon/Gurtam geokoderi). Alınmasa ünvansız davam edir.
async function addAddresses(units) {
  const key = u => `${u.lat.toFixed(4)},${u.lon.toFixed(4)}`;
  const missing = units.filter(u => u.lat != null && !addrCache.has(key(u)));
  if (missing.length) try {
    if (addrCache.size > 2000) addrCache.clear();
    const coords = encodeURIComponent(JSON.stringify(missing.map(u => ({ lon: u.lon, lat: u.lat }))));
    const r = await fetch(`https://geocode-maps.wialon.com/${WIALON_HOST}/gis_geocode?coords=${coords}&flags=1255211008&gis_sid=${wl.gisSid}`, { signal: AbortSignal.timeout(6000) });
    const list = await r.json();
    if (Array.isArray(list)) missing.forEach((u, i) => addrCache.set(key(u), String(list[i] || '').replace(/\s*,\s*/g, ', ').replace(/\s+/g, ' ').trim()));
  } catch { /* geokoder cavab vermədi */ }
  for (const u of units) if (u.lat != null) u.address = addrCache.get(key(u)) || '';
}
// Sessiya ilə Wialon çağırışı: lazım olanda giriş edir, sessiya bitibsə bir dəfə təkrarlayır
async function wcall(svc, params) {
  for (let i = 0; i < 2; i++) {
    if (!wl.sid) {
      const l = await wialon('token/login', { token: WIALON_TOKEN });
      if (!l.eid) throw new HttpError(502, 'Wialon girişi alınmadı (token yoxlanılsın)');
      Object.assign(wl, { sid: l.eid, gisSid: l.gis_sid, uid: l.user?.id });
    }
    const r = await wialon(svc, params, wl.sid);
    if (r && [1, 8].includes(r.error)) { wl.sid = null; continue; } // sessiya bitib → yenidən giriş
    if (r && r.error) throw new HttpError(502, 'Wialon xətası: ' + r.error);
    return r;
  }
  throw new HttpError(502, 'Wialon cavab vermədi');
}
const sensOf = (item, type) => Object.values(item.sens || {}).find(z => z.t === type);
async function gpsUnits() {
  if (wl.data && Date.now() - wl.at < 10000) return wl.data;
  // bayraqlar: 1 əsas · 8 əlavə sahələr · 1024 son mesaj/mövqe · 4096 sensorlar · 8192 sayğaclar
  const r = await wcall('core/search_items', {
    spec: { itemsType: 'avl_unit', propName: 'sys_name', propValueMask: '*', sortType: 'sys_name' },
    force: 1, flags: 13321, from: 0, to: 0,
  });
  const units = r.items.map(i => {
    const ign = sensOf(i, 'engine operation'), volt = sensOf(i, 'voltage'), v = volt && sensorValue(volt.p, i.lmsg);
    return {
      id: String(i.id), name: i.nm, lat: i.pos?.y, lon: i.pos?.x, speed: i.pos?.s ?? 0, course: i.pos?.c, time: i.pos?.t,
      sats: i.pos?.sc, alt: i.pos?.z, gsm: i.lmsg?.p?.gsm ?? null,
      ignition: ign ? sensorValue(ign.p, i.lmsg) : null, ignParam: ign?.p || null,
      voltage: v != null ? +v.toFixed(2) : null,
      odometer: i.cnm ?? null, engineHours: i.cneh != null ? Math.round(i.cneh) : null,
      model: Object.values(i.flds || {}).map(f => [f.n, f.v].filter(Boolean).join(': ')).join(', '),
    };
  });
  for (const u of units) { // dayanma başlanğıcı: maşın eyni yerdə (≈60 m) sürətsiz ilk dəfə görünəndən
    if (u.lat == null || u.speed > 3) { stopped.delete(u.id); continue; }
    const s = stopped.get(u.id);
    if (!s || Math.abs(s.lat - u.lat) > 0.0006 || Math.abs(s.lon - u.lon) > 0.0008) stopped.set(u.id, { lat: u.lat, lon: u.lon, since: u.time });
    u.stopped_since = stopped.get(u.id).since;
  }
  await addAddresses(units);
  wl.data = units; wl.at = Date.now();
  return units;
}
// Bir maşının bir günü: Wialon mesaj tarixçəsindən iz, səfərlər, dayanacaqlar.
const dayCache = new Map(); let dayLock = Promise.resolve();
function gpsDay(unit, date) {
  const key = unit.id + '|' + date, hit = dayCache.get(key), from = Date.parse(date + 'T00:00:00+04:00') / 1000, now = Math.floor(Date.now() / 1000);
  if (!from || from > now) throw new HttpError(400, 'Tarix düzgün deyil');
  const live = from + 86400 > now; // bu gün hələ davam edir → 60 san keş; keçmiş günlər dəyişmir
  if (hit && (!live || Date.now() - hit.at < 60000)) return hit.data;
  // ponytail: Wialon mesaj yükləyicisi sessiyada təkdir → sorğular növbə ilə gedir; çox maşında ayrı sessiyalar
  const run = dayLock.then(async () => {
    const r = await wcall('messages/load_interval', { itemId: +unit.id, timeFrom: from, timeTo: Math.min(from + 86399, now), flags: 1, flagsMask: 0xFF01, loadCount: 20000 });
    wcall('messages/unload', {}).catch(() => {});
    const data = analyzeDay(r.messages || [], { ignParam: unit.ignParam });
    await addAddresses(data.stops);
    if (dayCache.size > 200) dayCache.clear();
    dayCache.set(key, { at: Date.now(), data });
    return data;
  });
  dayLock = run.catch(() => {});
  return run;
}

// ── marşrutlar ──────────────────────────────────────────────────────────────
const routes = [];
// perm: null = açıq, 'auth' = istənilən giriş etmiş, 'admin' = super, yaxud icazə adı / adlar massivi (biri kifayətdir)
const on = (method, pattern, perm, fn) => routes.push({
  method, perm, fn, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'),
});

on('POST', '/api/login', null, async ({ body, ip }) => {
  rateLimit(ip);
  const u = await q1('SELECT * FROM staff WHERE lower(login) = lower($1) AND active', [String(body.login || '').trim()]);
  if (!u || !checkPass(String(body.password || ''), u.pass_salt, u.pass_hash)) throw new HttpError(401, 'Login və ya parol səhvdir');
  const token = crypto.randomBytes(32).toString('hex');
  await q(`INSERT INTO sessions (token_hash, staff_id, expires_at) VALUES ($1, $2, now() + interval '60 days')`, [sha(token), u.id]);
  return { token, user: userOut(u) };
});
on('POST', '/api/logout', 'auth', async ({ token }) => { await q('DELETE FROM sessions WHERE token_hash = $1', [sha(token)]); return {}; });

on('GET', '/api/bootstrap', 'auth', async ({ u }) => ({
  user: userOut(u),
  zones: await q('SELECT id, name, active FROM zones ORDER BY name'),
  products: await q('SELECT id, name, price, is_canister, active FROM products ORDER BY id'),
  drivers: await q(`SELECT id, name, zone_id FROM staff WHERE role = 'driver' AND active ORDER BY name`),
  settings: await settingsObj(),
  release: latestRelease(),
}));

// Müştərilər
on('GET', '/api/customers', 'customers', async ({ u, qs }) => {
  const s = (qs.get('q') || '').trim(), filter = qs.get('filter') || '', zone = zoneScope(u, qs.get('zone'));
  const days = +(await settingsObj()).inactive_days || 90;
  const inactive = `(c.last_order_at IS NULL OR c.last_order_at < now() - make_interval(days => ${days}))`;
  const rows = await q(
    `SELECT c.id, c.name, c.phone, c.address, c.zone_id, c.canister_count, c.last_order_at, b.debt
     FROM customers c JOIN customer_balance b ON b.customer_id = c.id
     WHERE c.active AND ($1 = '' OR c.name ILIKE $2 OR c.phone ILIKE $2 OR c.id::text = $1)
       AND ($3::int IS NULL OR c.zone_id = $3)
       AND ($4 <> 'debt' OR b.debt > 0) AND ($4 <> 'paid' OR b.debt <= 0) AND ($4 <> 'inactive' OR ${inactive})
     ORDER BY ${filter === 'debt' ? 'b.debt DESC' : 'c.name'} LIMIT 50 OFFSET $5`,
    [s, `%${s}%`, zone, filter, +qs.get('offset') || 0]);
  const counts = await q1(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE b.debt > 0)::int AS debt, count(*) FILTER (WHERE ${inactive})::int AS inactive
     FROM customers c JOIN customer_balance b ON b.customer_id = c.id WHERE c.active AND ($1::int IS NULL OR c.zone_id = $1)`, [zone]);
  return { rows, counts };
});
on('GET', '/api/customers/:id', 'customers', async ({ p }) => {
  const c = await q1('SELECT c.*, b.debt FROM customers c JOIN customer_balance b ON b.customer_id = c.id WHERE c.id = $1', [+p.id]);
  if (!c) throw new HttpError(404, 'Müştəri tapılmadı');
  c.orders = await q(`${ORDER_SELECT} WHERE o.customer_id = $1 ORDER BY o.plan_date DESC, o.id DESC LIMIT 20`, [c.id]);
  c.payments = await q(
    `SELECT p.id, p.amount, p.method, p.note, p.paid_at, s.name AS staff_name FROM payments p LEFT JOIN staff s ON s.id = p.collected_by
     WHERE p.customer_id = $1 ORDER BY p.paid_at DESC LIMIT 20`, [c.id]);
  return c;
});
function customerFields(body) {
  const name = String(body.name || '').trim();
  need(name, 'Ad boş ola bilməz');
  return {
    name, phone: String(body.phone || '').replace(/[^\d+]/g, ''), address: String(body.address || '').trim(),
    address_url: String(body.address_url || '').trim(), note: String(body.note || '').trim(),
    canister_count: Math.max(0, parseInt(body.canister_count, 10) || 0),
  };
}
on('POST', '/api/customers', 'customers_edit', async ({ body }) => {
  const f = customerFields(body), debt = money(body.opening_debt || 0);
  need(!Number.isNaN(debt), 'Borc məbləği səhvdir');
  const zone = body.zone_id ? +body.zone_id : await detectZone(f.address);
  return q1(
    `INSERT INTO customers (name, phone, address, address_url, note, canister_count, zone_id, opening_debt)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, zone_id`,
    [f.name, f.phone, f.address, f.address_url, f.note, f.canister_count, zone, debt]);
});
on('PUT', '/api/customers/:id', 'customers_edit', async ({ body, p }) => {
  const f = customerFields(body);
  // Toqquşma: cihaz dəyişikliyi köhnə nüsxə üzərində edibsə (oflayn) və müştəri o vaxtdan dəyişibsə — istifadəçi qərar verir (force)
  if (body.base_updated_at && !body.force) {
    const cur = await q1('SELECT updated_at FROM customers WHERE id = $1', [+p.id]);
    if (cur && new Date(cur.updated_at) - new Date(body.base_updated_at) > 1000) throw new HttpError(409, 'Müştəri başqa cihazda dəyişdirilib');
  }
  const zone = body.zone_id ? +body.zone_id : await detectZone(f.address);
  const r = await q1(
    `UPDATE customers SET name=$1, phone=$2, address=$3, address_url=$4, note=$5, canister_count=$6, zone_id=$7, updated_at=now()
     WHERE id=$8 RETURNING id`, [f.name, f.phone, f.address, f.address_url, f.note, f.canister_count, zone, +p.id]);
  if (!r) throw new HttpError(404, 'Müştəri tapılmadı');
  return r;
});
on('DELETE', '/api/customers/:id', 'customers_edit', async ({ p }) => {
  await q('UPDATE customers SET active = false, updated_at = now() WHERE id = $1', [+p.id]); // soft-delete
  return {};
});

// Oflayn nüsxə: istifadəçinin görməyə icazəsi olan müştərilər və yaxın günlərin sifarişləri (cihazda IndexedDB-də saxlanır)
on('GET', '/api/sync', 'auth', async ({ u }) => {
  const out = { at: new Date().toISOString(), inactive_days: +(await settingsObj()).inactive_days || 90, customers: [], orders: [] };
  if (can(u, 'customers')) out.customers = await q(
    `SELECT c.id, c.name, c.phone, c.address, c.address_url, c.note, c.zone_id, c.canister_count, c.last_order_at, c.updated_at, b.debt
     FROM customers c JOIN customer_balance b ON b.customer_id = c.id WHERE c.active AND ($1::int IS NULL OR c.zone_id = $1) ORDER BY c.name`,
    [zoneScope(u, null)]);
  if (can(u, 'orders') || can(u, 'deliver')) out.orders = await q(
    `${ORDER_SELECT} WHERE o.plan_date BETWEEN current_date - 14 AND current_date + 21 AND ($1::uuid IS NULL OR o.driver_id = $1) ORDER BY o.plan_date, o.id`,
    [can(u, 'orders') ? null : u.id]);
  return out;
});

// Sifarişlər
on('GET', '/api/orders', ['orders', 'deliver'], async ({ u, qs }) => {
  const from = qs.get('from'), to = qs.get('to') || from;
  need(isDate(from) && isDate(to), 'Tarix səhvdir');
  const driver = can(u, 'orders') ? (isUuid(qs.get('driver')) ? qs.get('driver') : null) : u.id;
  return q(`${ORDER_SELECT} WHERE o.plan_date BETWEEN $1 AND $2 AND ($3::uuid IS NULL OR o.driver_id = $3)
            AND ($4::int IS NULL OR o.zone_id = $4) ORDER BY o.plan_date, o.id`,
    [from, to, driver, +qs.get('zone') || null]);
});
on('GET', '/api/orders/:id', ['orders', 'deliver'], async ({ u, p }) => {
  const order = await q1(`${ORDER_SELECT} WHERE o.id = $1 AND ($2::uuid IS NULL OR o.driver_id = $2)`,
    [+p.id, can(u, 'orders') ? null : u.id]);
  if (!order) throw new HttpError(404, 'Sifariş tapılmadı');
  return order;
});
on('POST', '/api/orders', ['orders', 'deliver'], async ({ u, body }) => {
  need(isDate(body.plan_date), 'Plan günü seçilməyib');
  need(Array.isArray(body.items) && body.items.length, 'Məhsul seçilməyib');
  need(!body.client_uuid || isUuid(body.client_uuid), 'client_uuid səhvdir');
  return tx(async x => {
    if (body.client_uuid) { // offline təkrar göndəriş → mövcud sifariş
      const dup = (await x('SELECT id, driver_id FROM orders WHERE client_uuid = $1', [body.client_uuid]))[0];
      if (dup) return dup;
    }
    const c = (await x('SELECT id, zone_id FROM customers WHERE id = $1 AND active', [+body.customer_id]))[0];
    need(c, 'Müştəri tapılmadı');
    const zone = body.zone_id ? +body.zone_id : c.zone_id;
    let driverId = null, driverName = null;
    if (!can(u, 'orders')) driverId = u.id;                        // sürücü öz adına satış yaradır
    else if (isUuid(body.driver_id)) driverId = body.driver_id;
    else if (zone) { const d = await pickDriver(x, zone, body.plan_date); if (d) { driverId = d.id; driverName = d.name; } }
    const prods = await x('SELECT id, price FROM products WHERE active');
    let total = 0;
    const items = body.items.map(it => {
      const p = prods.find(p => p.id === +it.product_id), qty = parseInt(it.qty, 10);
      need(p && qty > 0 && qty < 1000, 'Məhsul və ya say səhvdir');
      total += p.price * qty;
      return [p.id, qty, p.price];
    });
    const o = (await x(
      `INSERT INTO orders (client_uuid, customer_id, driver_id, zone_id, plan_date, total_amount, note, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, driver_id`,
      [body.client_uuid || null, c.id, driverId, zone, body.plan_date, total.toFixed(2), String(body.note || '').trim() || null, u.id]))[0];
    for (const [pid, qty, price] of items)
      await x('INSERT INTO order_items (order_id, product_id, qty, unit_price) VALUES ($1,$2,$3,$4)', [o.id, pid, qty, price]);
    if (zone && !c.zone_id) await x('UPDATE customers SET zone_id = $1 WHERE id = $2', [zone, c.id]);
    return { ...o, driver_name: driverName };
  });
});
on('PUT', '/api/orders/:id', 'orders', async ({ body, p }) => {
  const o = await q1('SELECT * FROM orders WHERE id = $1', [+p.id]);
  if (!o) throw new HttpError(404, 'Sifariş tapılmadı');
  if (o.status === 'completed') throw new HttpError(409, 'Tamamlanmış sifariş dəyişdirilə bilməz');
  const status = ['pending', 'cancelled'].includes(body.status) ? body.status : o.status;
  const date = isDate(body.plan_date) ? body.plan_date : o.plan_date;
  const driver = 'driver_id' in body ? (isUuid(body.driver_id) ? body.driver_id : null) : o.driver_id;
  await q('UPDATE orders SET status=$1, plan_date=$2, driver_id=$3 WHERE id=$4', [status, date, driver, o.id]);
  return {};
});
on('POST', '/api/orders/:id/complete', ['orders', 'deliver'], async ({ u, body, p }) => {
  const paid = money(body.paid || 0), returned = Math.max(0, parseInt(body.returned, 10) || 0);
  need(paid >= 0, 'Məbləğ səhvdir');
  need(!body.pay_uuid || isUuid(body.pay_uuid), 'pay_uuid səhvdir');
  return tx(async x => {
    const o = (await x('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [+p.id]))[0];
    if (!o) throw new HttpError(404, 'Sifariş tapılmadı');
    if (!can(u, 'orders') && o.driver_id !== u.id) throw new HttpError(403, 'Bu sifariş sizə aid deyil');
    if (o.status === 'cancelled') throw new HttpError(409, 'Sifariş ləğv edilib');
    if (o.status === 'completed') { // eyni əməliyyatın təkrarı → ok; başqa cihaz artıq çatdırıbsa → toqquşma
      const same = body.pay_uuid && (await x('SELECT 1 FROM payments WHERE client_uuid = $1', [body.pay_uuid]))[0];
      if (same || !body.pay_uuid) return {};
      throw new HttpError(409, 'Sifariş artıq başqa cihazda çatdırılıb');
    }
    if (o.status === 'pending') { // təkrar göndərişdə (offline) ikinci dəfə tətbiq olunmur
      const { n } = (await x(
        `SELECT COALESCE(sum(i.qty), 0)::int AS n FROM order_items i JOIN products p ON p.id = i.product_id
         WHERE i.order_id = $1 AND p.is_canister`, [o.id]))[0];
      await x(`UPDATE orders SET status = 'completed', completed_at = now() WHERE id = $1`, [o.id]);
      await x('UPDATE customers SET canister_count = GREATEST(0, canister_count + $1 - $2), last_order_at = now() WHERE id = $3',
        [n, returned, o.customer_id]);
    }
    if (paid > 0) await x(
      `INSERT INTO payments (client_uuid, customer_id, order_id, collected_by, amount, method)
       VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (client_uuid) DO NOTHING`,
      [body.pay_uuid || null, o.customer_id, o.id, u.id, paid, body.method === 'transfer' ? 'transfer' : 'cash']);
    return {};
  });
});

// Ödənişlər, borclar
on('POST', '/api/payments', 'payments', async ({ u, body }) => {
  const amount = money(body.amount);
  need(amount > 0, 'Məbləğ səhvdir');
  need(!body.client_uuid || isUuid(body.client_uuid), 'client_uuid səhvdir');
  need(await q1('SELECT 1 FROM customers WHERE id = $1', [+body.customer_id]), 'Müştəri tapılmadı');
  await q(
    `INSERT INTO payments (client_uuid, customer_id, collected_by, amount, method, note)
     VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (client_uuid) DO NOTHING`,
    [body.client_uuid || null, +body.customer_id, u.id, amount, body.method === 'transfer' ? 'transfer' : 'cash', String(body.note || '').trim() || null]);
  return {};
});
on('GET', '/api/debts', 'debts', async ({ u, qs }) => {
  const zone = zoneScope(u, qs.get('zone'));
  const where = 'c.active AND b.debt > 0 AND ($1::int IS NULL OR c.zone_id = $1)';
  return {
    ...(await q1(`SELECT COALESCE(sum(b.debt), 0) AS total, count(*)::int AS count FROM customers c JOIN customer_balance b ON b.customer_id = c.id WHERE ${where}`, [zone])),
    rows: await q(
      `SELECT c.id, c.name, c.phone, c.zone_id, c.last_order_at, b.debt FROM customers c JOIN customer_balance b ON b.customer_id = c.id
       WHERE ${where} ORDER BY b.debt DESC LIMIT 200`, [zone]),
  };
});

// Kassa və xərclər
on('GET', '/api/cash', 'auth', async ({ u, qs }) => {
  const sid = (u.role === 'super' && isUuid(qs.get('staff'))) ? qs.get('staff') : u.id;
  const sum = await q1(
    `SELECT (SELECT COALESCE(sum(amount), 0) FROM payments WHERE collected_by = $1 AND method = 'cash')
          - (SELECT COALESCE(sum(amount), 0) FROM expenses WHERE staff_id = $1) AS balance,
       (SELECT COALESCE(sum(amount), 0) FROM payments WHERE collected_by = $1 AND paid_at::date = current_date) AS collected_today,
       (SELECT COALESCE(sum(amount), 0) FROM expenses WHERE staff_id = $1 AND spent_at::date = current_date AND category <> 'təhvil') AS spent_today`, [sid]);
  sum.moves = await q(
    `SELECT * FROM (
       SELECT 'in' AS kind, c.name AS title, p.method AS sub, p.amount, p.paid_at AS at FROM payments p JOIN customers c ON c.id = p.customer_id WHERE p.collected_by = $1
       UNION ALL
       SELECT 'out', e.category, COALESCE(e.note, ''), e.amount, e.spent_at FROM expenses e WHERE e.staff_id = $1
     ) m ORDER BY at DESC LIMIT 60`, [sid]);
  return sum;
});
on('POST', '/api/expenses', 'auth', async ({ u, body }) => {
  const amount = money(body.amount), category = String(body.category || '').trim();
  need(amount > 0, 'Məbləğ səhvdir'); need(category, 'Kateqoriya seçilməyib');
  need(!body.client_uuid || isUuid(body.client_uuid), 'client_uuid səhvdir');
  await q(`INSERT INTO expenses (client_uuid, staff_id, category, amount, note) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (client_uuid) DO NOTHING`,
    [body.client_uuid || null, u.id, category, amount, String(body.note || '').trim() || null]);
  return {};
});

// Zəng mərkəzi
on('GET', '/api/calls/next', 'calls', async ({ u, qs }) => {
  const st = await settingsObj(), days = +st.inactive_days || 90;
  // ponytail: iki satıcı eyni anda eyni müştərini ala bilər; lazım olsa "kilid" sütunu əlavə edilər.
  const customer = await q1(
    `SELECT c.id, c.name, c.phone, c.address, c.zone_id, c.canister_count, c.last_order_at, b.debt
     FROM customers c JOIN customer_balance b ON b.customer_id = c.id
     WHERE c.active AND COALESCE(c.phone, '') <> ''
       AND (c.last_order_at IS NULL OR c.last_order_at < now() - make_interval(days => $1))
       AND NOT EXISTS (SELECT 1 FROM calls k WHERE k.customer_id = c.id AND k.created_at > now() - interval '14 days')
     ORDER BY c.last_order_at ASC NULLS LAST, c.id LIMIT 1 OFFSET $2`, [days, +qs.get('skip') || 0]);
  const { n } = await q1('SELECT count(*)::int AS n FROM calls WHERE staff_id = $1 AND created_at::date = current_date', [u.id]);
  return { customer: customer || null, today: n, limit: +st.daily_call_limit || 30 };
});
on('POST', '/api/calls', 'calls', async ({ u, body }) => {
  need(await q1('SELECT 1 FROM customers WHERE id = $1', [+body.customer_id]), 'Müştəri tapılmadı');
  await q('INSERT INTO calls (customer_id, staff_id, talked, result, note) VALUES ($1,$2,$3,$4,$5)',
    [+body.customer_id, u.id, !!body.talked, String(body.result || '').trim() || null, String(body.note || '').trim() || null]);
  return {};
});

// İcmal və hesabatlar
on('GET', '/api/dashboard', 'reports', async () => ({
  ...(await q1(
    `SELECT (SELECT count(*)::int FROM orders WHERE plan_date = current_date AND status <> 'cancelled') AS orders,
       (SELECT count(*)::int FROM orders WHERE plan_date = current_date AND status = 'completed') AS completed,
       (SELECT COALESCE(sum(amount), 0) FROM payments WHERE paid_at::date = current_date) AS revenue,
       (SELECT COALESCE(sum(debt), 0) FROM customer_balance WHERE debt > 0) AS debt`)),
  week: await q(
    `SELECT d::date AS day, COALESCE(sum(o.total_amount), 0) AS sales
     FROM generate_series(current_date - 6, current_date, interval '1 day') d
     LEFT JOIN orders o ON o.plan_date = d::date AND o.status = 'completed' GROUP BY d ORDER BY d`),
  drivers: await q(
    `SELECT s.id, s.name, s.zone_id, count(o.id)::int AS total, count(o.id) FILTER (WHERE o.status = 'completed')::int AS done
     FROM staff s LEFT JOIN orders o ON o.driver_id = s.id AND o.plan_date = current_date AND o.status <> 'cancelled'
     WHERE s.role = 'driver' AND s.active GROUP BY s.id ORDER BY s.name`),
}));
const PERIOD_DAYS = { day: 0, week: 6, month: 29, year: 364 };
on('GET', '/api/reports', 'reports', async ({ qs }) => {
  const days = PERIOD_DAYS[qs.get('period')] ?? 6;
  const range = `o.status = 'completed' AND o.plan_date BETWEEN current_date - ${days} AND current_date`;
  if (qs.get('format') === 'csv') {
    const rows = await q(
      `SELECT o.id, o.plan_date, c.name, c.phone, COALESCE(s.name, '') AS driver, COALESCE(z.name, '') AS zone, o.total_amount
       FROM orders o JOIN customers c ON c.id = o.customer_id LEFT JOIN staff s ON s.id = o.driver_id LEFT JOIN zones z ON z.id = o.zone_id
       WHERE ${range} ORDER BY o.plan_date, o.id`);
    const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    return { csv: '﻿' + ['Sifariş;Tarix;Müştəri;Telefon;Sürücü;Zona;Məbləğ', ...rows.map(r => Object.values(r).map(esc).join(';'))].join('\r\n') };
  }
  return {
    ...(await q1(
      `SELECT (SELECT COALESCE(sum(total_amount), 0) FROM orders o WHERE ${range}) AS sales,
         (SELECT count(*)::int FROM orders o WHERE ${range}) AS orders,
         (SELECT COALESCE(sum(amount), 0) FROM payments WHERE paid_at::date >= current_date - ${days}) AS collected,
         (SELECT COALESCE(sum(amount), 0) FROM expenses WHERE spent_at::date >= current_date - ${days} AND category <> 'təhvil') AS expenses`)),
    series: await q(
      `SELECT d::date AS day, COALESCE(sum(o.total_amount), 0) AS sales
       FROM generate_series(current_date - ${Math.min(days, 29)}, current_date, interval '1 day') d
       LEFT JOIN orders o ON o.plan_date = d::date AND o.status = 'completed' GROUP BY d ORDER BY d`),
    byDriver: await q(`SELECT COALESCE(s.name, 'Təyin edilməyib') AS name, count(*)::int AS orders, sum(o.total_amount) AS sales
                       FROM orders o LEFT JOIN staff s ON s.id = o.driver_id WHERE ${range} GROUP BY 1 ORDER BY 3 DESC`),
    byZone: await q(`SELECT COALESCE(z.name, 'Zonasız') AS name, count(*)::int AS orders, sum(o.total_amount) AS sales
                     FROM orders o LEFT JOIN zones z ON z.id = o.zone_id WHERE ${range} GROUP BY 1 ORDER BY 3 DESC`),
    byProduct: await q(`SELECT p.name, sum(i.qty)::int AS orders, sum(i.qty * i.unit_price) AS sales
                        FROM order_items i JOIN orders o ON o.id = i.order_id JOIN products p ON p.id = i.product_id WHERE ${range} GROUP BY 1 ORDER BY 3 DESC`),
  };
});

// GPS
// İstifadəçinin görə biləcəyi maşınlar (sürücü yalnız özünü görür)
async function unitsFor(u) {
  const staff = await q(`SELECT id, name, zone_id, wialon_unit_id FROM staff WHERE active AND wialon_unit_id IS NOT NULL`);
  const units = (await gpsUnits()).map(un => {
    const s = staff.find(s => s.wialon_unit_id === un.id || fold(s.wialon_unit_id) === fold(un.name));
    return { ...un, staff_id: s?.id, staff_name: s?.name, zone_id: s?.zone_id };
  });
  return u.role === 'driver' ? units.filter(un => un.staff_id === u.id) : units;
}
// Wialon-un öz xəritəsi (Gurtam Maps): kafellər GIS sessiyası ilə açılır; {z} = 17 − zoom
const gpsTiles = () => wl.gisSid ? `https://render-maps.wialon.com/${WIALON_HOST}/gis_render/{x}_{y}_{z}/${wl.uid}/tile.png?gis_sid=${wl.gisSid}` : null;
on('GET', '/api/gps', 'gps', async ({ u }) => {
  if (!WIALON_TOKEN) return { configured: false, units: [] };
  const units = await unitsFor(u);
  return { configured: true, units, tiles: gpsTiles(), now: Math.floor(Date.now() / 1000) };
});
on('GET', '/api/gps/day', 'gps', async ({ u, qs }) => {
  if (!WIALON_TOKEN) throw new HttpError(400, 'Wialon qurulmayıb');
  const unit = (await unitsFor(u)).find(x => x.id === qs.get('unit'));
  if (!unit) throw new HttpError(404, 'Maşın tapılmadı');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(qs.get('date') || '') ? qs.get('date') : new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
  return { unit, date, day: await gpsDay(unit, date), tiles: gpsTiles(), now: Math.floor(Date.now() / 1000) };
});

// ── Daxili zəng: WebRTC siqnallaşması ───────────────────────────────────────
// Səs və görüntü telefonlar arasında birbaşa gedir; server yalnız "zəng gəlir / qəbul / bitdi" siqnallarını ötürür.
// ponytail: növbələr yaddaşdadır və bir proses üçündür; server yenidən başlayanda davam edən zəngin siqnalı itir.
// Hər işçinin iki kanalı ola bilər: tətbiqin özü (ekran açıq olanda) və APK-nın arxa fon xidməti ("bg") — tətbiq bağlı olanda
// gələn zəngi və yeni sifarişi o göstərir. Hadisə hər iki kanala yazılır.
const rtc = new Map(); // "<staff id>" və ya "<staff id>|bg" → { queue, wake, seen }
const rtcPeer = id => rtc.get(id) || rtc.set(id, { queue: [], wake: null, seen: 0 }).get(id);
const chOnline = id => { const p = rtc.get(id); return !!p && (!!p.wake || Date.now() - p.seen < 40000); };
const rtcOnline = id => chOnline(id) || chOnline(id + '|bg');
const RTC_TYPES = ['invite', 'ringing', 'accept', 'decline', 'busy', 'offer', 'answer', 'ice', 'end'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Uzun sorğu: hadisə gələnədək (ən çox 25 san) gözləyir; eyni zamanda "onlayn" nişanıdır
// Real vaxt: hər uğurlu dəyişiklikdən sonra onlayn cihazlara "məlumat dəyişdi" hadisəsi gedir — onlar ekranı dərhal yeniləyir
function announce(pathname, by) {
  for (const [id, p] of rtc) if (chOnline(id) && id !== by + '|bg') { // müəllifin öz telefonuna "yeni sifariş" bildirişi getmir
    p.queue.push({ type: 'data', path: pathname.slice(5), by, at: Date.now() }); p.wake?.(); }
}
on('GET', '/api/rtc/poll', 'auth', async ({ u, qs, req }) => {
  const bg = qs.get('ch') === 'bg', p = rtcPeer(bg ? u.id + '|bg' : u.id);
  p.wake?.(); // eyni kanalın əvvəlki gözləyən sorğusu buraxılır (boş cavab alır — aşağıda)
  p.seen = Date.now();
  if (!p.queue.length) {
    // arxa fon xidməti daha uzun gözləyir (telefonu az oyadır); Cloudflare 100 saniyədən sonra kəsir
    let mine;
    await new Promise(r => { mine = p.wake = r; setTimeout(r, bg ? 55000 : 25000); req.on('close', r); });
    // Bu sorğunu yenisi əvəz edibsə və ya cihaz bağlantını kəsibsə (tətbiq bağlandı, şəbəkə dəyişdi) növbəyə toxunulmur:
    // hadisələr ölü bağlantıya göndərilib itməsin, canlı sorğu onları alsın.
    if (p.wake !== mine) return { events: [] };
    p.wake = null;
    if (req.destroyed) return { events: [] };
  }
  p.seen = Date.now();
  return { events: p.queue.splice(0).filter(e => Date.now() - e.at < 60000) };
});
on('POST', '/api/rtc/signal', 'auth', async ({ u, body }) => {
  const { to, type, call, data } = body;
  if (!RTC_TYPES.includes(type) || !UUID.test(call || '') || !UUID.test(to || '') || to === u.id) bad('Siqnal səhvdir');
  if (JSON.stringify(data ?? null).length > 20000) bad('Siqnal çox böyükdür');
  if (!await q1('SELECT 1 FROM staff WHERE id = $1 AND active', [to])) throw new HttpError(404, 'İşçi tapılmadı');
  if (type === 'invite') await q(`INSERT INTO staff_calls (id, from_id, to_id, video) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [call, u.id, to, !!data?.video]);
  // Tarixçə yalnız zəngin iştirakçıları tərəfindən yenilənir
  const mine = `id = $1 AND $2 IN (from_id, to_id)`;
  if (type === 'accept') await q(`UPDATE staff_calls SET status = 'answered', answered_at = now() WHERE ${mine} AND answered_at IS NULL`, [call, u.id]);
  if (type === 'decline' || type === 'busy') await q(`UPDATE staff_calls SET status = $3, ended_at = now() WHERE ${mine} AND answered_at IS NULL`, [call, u.id, type === 'busy' ? 'busy' : 'declined']);
  if (type === 'end') await q(`UPDATE staff_calls SET ended_at = now() WHERE ${mine} AND ended_at IS NULL`, [call, u.id]);
  const online = rtcOnline(to);
  if (online || type !== 'invite') for (const p of [rtcPeer(to), rtcPeer(to + '|bg')]) {
    p.queue.push({ from: u.id, name: u.name, type, call, data, at: Date.now() }); p.wake?.();
    if (p.queue.length > 300) p.queue.splice(0, 100);
  }
  return { online };
});
// ICE serverləri. TURN_URLS və TURN_SECRET verilibsə (coturn, use-auth-secret) 12 saatlıq müvəqqəti TURN parolu qaytarılır.
on('GET', '/api/rtc/ice', 'auth', async ({ u }) => {
  const ice = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
  if (TURN_URLS.length && TURN_SECRET) {
    const username = `${Math.floor(Date.now() / 1000) + 12 * 3600}:${u.id}`;
    ice.push({ urls: TURN_URLS, username, credential: crypto.createHmac('sha1', TURN_SECRET).update(username).digest('base64') });
  }
  return { iceServers: ice };
});
on('GET', '/api/rtc/peers', 'auth', async ({ u }) => ({
  peers: (await q(`SELECT id, name, role, phone FROM staff WHERE active AND id <> $1 ORDER BY name`, [u.id])).map(s => ({ ...s, online: rtcOnline(s.id) })),
  history: await q(`SELECT c.id, c.video, c.status, c.created_at, c.from_id = $1 AS outgoing,
                           CASE WHEN c.from_id = $1 THEN c.to_id ELSE c.from_id END AS peer_id, s.name AS peer_name,
                           COALESCE(extract(epoch FROM c.ended_at - c.answered_at), 0)::int AS seconds
                    FROM staff_calls c JOIN staff s ON s.id = CASE WHEN c.from_id = $1 THEN c.to_id ELSE c.from_id END
                    WHERE $1 IN (c.from_id, c.to_id) ORDER BY c.created_at DESC LIMIT 40`, [u.id]),
}));

on('GET', '/api/notifications', 'auth', async ({ u }) => {
  const allOrders = can(u, 'orders');
  const [orders, missed] = await Promise.all([
    allOrders || can(u, 'deliver') ? q(
      `SELECT o.id, c.name, o.created_at
       FROM orders o JOIN customers c ON c.id = o.customer_id
       WHERE o.status <> 'cancelled' AND o.created_at >= now() - interval '14 days'
         AND ($1::uuid IS NULL OR o.driver_id = $1)
       ORDER BY o.created_at DESC, o.id DESC LIMIT 20`,
      [allOrders ? null : u.id]) : [],
    q(`SELECT c.id, c.video, c.created_at, s.name
       FROM staff_calls c JOIN staff s ON s.id = c.from_id
       WHERE c.to_id = $1 AND c.status = 'missed' AND c.created_at >= now() - interval '14 days'
         AND (c.ended_at IS NOT NULL OR c.created_at < now() - interval '90 seconds')
       ORDER BY c.created_at DESC LIMIT 20`, [u.id]),
  ]);
  const items = [
    ...orders.map(o => ({ key: 'order:' + o.id, kind: 'order', id: o.id, label: 'Sifariş №' + o.id,
      detail: o.name, at: o.created_at })),
    ...missed.map(c => ({ key: 'missed:' + c.id, kind: 'missed',
      label: c.video ? 'Buraxılmış görüntülü zəng' : 'Buraxılmış səsli zəng', detail: c.name, at: c.created_at })),
  ];
  items.sort((a, b) => b.at - a.at);
  return { items: items.slice(0, 25), release: latestRelease() };
});

// İdarəetmə (yalnız super admin)
on('GET', '/api/staff', 'admin', () =>
  q('SELECT id, name, login, role, permissions, phone, zone_id, wialon_unit_id, active FROM staff ORDER BY active DESC, role, name'));
function staffFields(body) {
  const f = {
    name: String(body.name || '').trim(), login: String(body.login || '').trim(), role: body.role,
    phone: String(body.phone || '').trim() || null, zone_id: +body.zone_id || null,
    wialon_unit_id: String(body.wialon_unit_id || '').trim() || null, active: body.active !== false,
    permissions: Object.fromEntries(Object.entries(body.permissions || {}).filter(([k]) => PERMS.includes(k)).map(([k, v]) => [k, !!v])),
  };
  need(f.name && f.login, 'Ad və login boş ola bilməz');
  need(['super', 'seller', 'driver'].includes(f.role), 'Rol səhvdir');
  return f;
}
const dupLogin = e => { if (e.code === '23505') throw new HttpError(409, 'Bu login artıq var'); throw e; };
on('POST', '/api/staff', 'admin', async ({ body }) => {
  const f = staffFields(body);
  need(String(body.password || '').length >= 6, 'Parol ən azı 6 simvol olmalıdır');
  const { salt, hash } = hashPass(String(body.password));
  return q1(
    `INSERT INTO staff (name, login, pass_hash, pass_salt, role, permissions, phone, zone_id, wialon_unit_id, active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [f.name, f.login, hash, salt, f.role, f.permissions, f.phone, f.zone_id, f.wialon_unit_id, f.active]).catch(dupLogin);
});
on('PUT', '/api/staff/:id', 'admin', async ({ u, body, p }) => {
  const f = staffFields(body);
  if (p.id === u.id) need(f.role === 'super' && f.active, 'Öz rolunuzu və ya aktivliyinizi dəyişə bilməzsiniz');
  await q(`UPDATE staff SET name=$1, login=$2, role=$3, permissions=$4, phone=$5, zone_id=$6, wialon_unit_id=$7, active=$8 WHERE id=$9`,
    [f.name, f.login, f.role, f.permissions, f.phone, f.zone_id, f.wialon_unit_id, f.active, p.id]).catch(dupLogin);
  if (body.password) {
    need(String(body.password).length >= 6, 'Parol ən azı 6 simvol olmalıdır');
    const { salt, hash } = hashPass(String(body.password));
    await q('UPDATE staff SET pass_hash=$1, pass_salt=$2 WHERE id=$3', [hash, salt, p.id]);
    await q('DELETE FROM sessions WHERE staff_id = $1 AND staff_id <> $2', [p.id, u.id]); // parol dəyişdi → köhnə girişlər bağlanır
  }
  if (!f.active) await q('DELETE FROM sessions WHERE staff_id = $1', [p.id]);
  return {};
});
on('POST', '/api/zones', 'admin', ({ body }) => {
  need(String(body.name || '').trim(), 'Ad boş ola bilməz');
  return q1('INSERT INTO zones (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET active = true RETURNING id', [String(body.name).trim()]);
});
on('PUT', '/api/zones/:id', 'admin', async ({ body, p }) => {
  need(String(body.name || '').trim(), 'Ad boş ola bilməz');
  await q('UPDATE zones SET name=$1, active=$2 WHERE id=$3', [String(body.name).trim(), body.active !== false, +p.id]);
  return {};
});
const productFields = body => {
  const name = String(body.name || '').trim(), price = money(body.price);
  need(name && price >= 0, 'Ad və ya qiymət səhvdir');
  return [name, price, body.is_canister !== false, body.active !== false];
};
on('POST', '/api/products', 'admin', ({ body }) =>
  q1('INSERT INTO products (name, price, is_canister, active) VALUES ($1,$2,$3,$4) RETURNING id', productFields(body)));
on('PUT', '/api/products/:id', 'admin', async ({ body, p }) => {
  await q('UPDATE products SET name=$1, price=$2, is_canister=$3, active=$4 WHERE id=$5', [...productFields(body), +p.id]);
  return {};
});
on('PUT', '/api/settings', 'admin', async ({ body }) => {
  for (const k of ['canister_price', 'daily_call_limit', 'inactive_days']) {
    if (!(k in body)) continue;
    const v = parseFloat(body[k]);
    need(v >= 0 && v < 100000, 'Dəyər səhvdir');
    await q('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = $2', [k, JSON.stringify(v)]);
  }
  return {};
});

// Tətbiq yeniləməsi
on('GET', '/api/app/version', null, () => latestRelease() || {});

// ── HTTP ────────────────────────────────────────────────────────────────────
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
  '.apk': 'application/vnd.android.package-archive' };

const ASSET_FILES = ['app.css', ...fs.readdirSync(path.join(PUBLIC, 'js')).map(f => 'js/' + f)];
const ASSET_V = Math.max(...ASSET_FILES.map(f => fs.statSync(path.join(PUBLIC, f)).mtimeMs)).toString(36);
function serveFile(res, root, rel) {
  const file = path.join(root, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return false;
  const ext = path.extname(file);
  if (path.basename(file) === 'index.html') { // Cloudflare .js/.css fayllarını 4 saat keşləyir → ünvana versiya əlavə olunur, HTML isə keşlənmir
    const html = fs.readFileSync(file, 'utf8').replace(/((?:app\.css|js\/[\w-]+\.js))"/g, `$1?v=${ASSET_V}"`);
    res.writeHead(200, { 'Content-Type': MIME[ext], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', 'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()' });
    res.end(html);
    return true;
  }
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': fs.statSync(file).size,
    'Cache-Control': ext === '.apk' ? 'public, max-age=86400' : 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  fs.createReadStream(file).pipe(res);
  return true;
}
function readBody(req, limit = 1e6) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new HttpError(413, 'Sorğu çox böyükdür')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function authUser(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  if (!token) return {};
  const u = await q1(
    `SELECT s.* FROM sessions x JOIN staff s ON s.id = x.staff_id WHERE x.token_hash = $1 AND x.expires_at > now() AND s.active`, [sha(token)]);
  return { u, token };
}
// APK yükləmə (super admin): PUT /api/app/release?version=1.0.1&code=2&notes=...  gövdə = APK faylı
async function uploadRelease(req, qs) {
  const version = qs.get('version') || '', code = parseInt(qs.get('code'), 10);
  need(/^\d+\.\d+\.\d+$/.test(version) && code > 0, 'Versiya (1.2.3) və ya kod səhvdir');
  const cur = latestRelease();
  need(!cur || code > cur.versionCode, `Versiya kodu ${cur?.versionCode}-dən böyük olmalıdır`);
  const buf = await readBody(req, 150e6);
  need(buf.length > 1000 && buf.subarray(0, 2).toString() === 'PK', 'Fayl APK deyil');
  fs.mkdirSync(RELEASES, { recursive: true });
  const name = `xanliqlar-${version}.apk`;
  fs.writeFileSync(path.join(RELEASES, name), buf);
  const rel = { version, versionCode: code, apkUrl: `releases/${name}`, notes: qs.get('notes') || '', mandatory: qs.get('mandatory') === '1', publishedAt: new Date().toISOString() };
  fs.writeFileSync(path.join(RELEASES, 'latest.json'), JSON.stringify(rel, null, 2));
  return rel;
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x'), pathname = decodeURIComponent(url.pathname);
  if (!pathname.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
    if (pathname.startsWith('/releases/') && serveFile(res, RELEASES, pathname.slice(10))) return;
    if (serveFile(res, PUBLIC, pathname === '/' ? 'index.html' : pathname.slice(1))) return;
    throw new HttpError(404, 'Tapılmadı');
  }
  const { u, token } = await authUser(req);
  const ctx = { u, token, req, qs: url.searchParams, ip: req.headers['x-real-ip'] || req.socket.remoteAddress };
  let out;
  if (pathname === '/api/app/release' && req.method === 'PUT') {
    if (!u) throw new HttpError(401, 'Giriş tələb olunur');
    if (u.role !== 'super') throw new HttpError(403, 'İcazə yoxdur');
    out = await uploadRelease(req, url.searchParams);
  } else {
    let match;
    const route = routes.find(r => r.method === req.method && (match = r.re.exec(pathname)));
    if (!route) throw new HttpError(404, 'Tapılmadı');
    if (route.perm) {
      if (!u) throw new HttpError(401, 'Giriş tələb olunur');
      const ok = route.perm === 'auth' || (route.perm === 'admin' ? u.role === 'super' : [].concat(route.perm).some(p => can(u, p)));
      if (!ok) throw new HttpError(403, 'İcazə yoxdur');
    }
    ctx.p = match.groups || {};
    ctx.body = {};
    if (req.method !== 'GET') {
      const raw = await readBody(req);
      try { ctx.body = raw.length ? JSON.parse(raw) : {}; } catch { bad('JSON səhvdir'); }
      if (!ctx.body || typeof ctx.body !== 'object') bad('JSON səhvdir');
    }
    const op = req.method !== 'GET' && u && isUuid(req.headers['x-op-id']) ? req.headers['x-op-id'] : null;
    if (op) {
      const r = await opRun(op, u.id, () => route.fn(ctx));
      if (r.replay) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Replayed': '1' });
        return res.end(JSON.stringify(r.replay));
      }
      out = r.out;
    } else out = await route.fn(ctx);
    if (req.method !== 'GET' && !/^\/api\/(rtc\/|login|logout)/.test(pathname)) announce(pathname, u?.id);
  }
  if (out && typeof out.csv === 'string') {
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="hesabat.csv"' });
    return res.end(out.csv);
  }
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(out ?? {}));
}

// ── CLI: --init (sxem + ilkin məlumat), --create-admin ──────────────────────
async function cli(arg) {
  if (arg === '--init') {
    await pool.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
    for (const z of ['Binəqədi', 'Nərimanov', 'Nəsimi', 'Nizami', 'Sabunçu', 'Səbail', 'Suraxanı', 'Xətai', 'Xəzər', 'Yasamal', 'Qaradağ', 'Abşeron', 'Xırdalan', 'Sumqayıt'])
      await q('INSERT INTO zones (name) VALUES ($1) ON CONFLICT DO NOTHING', [z]);
    await q(`INSERT INTO products (name, price) VALUES ('Su 19 lt', 7) ON CONFLICT DO NOTHING`);
    console.log('init ok');
  } else if (arg === '--rezone') { // zonasız müştərilərə ünvandan zona tap
    const zones = await q('SELECT id, name FROM zones WHERE active');
    let n = 0;
    for (const c of await q('SELECT id, address FROM customers WHERE zone_id IS NULL')) {
      const z = matchZone(c.address, zones);
      if (z) { await q('UPDATE customers SET zone_id = $1 WHERE id = $2', [z, c.id]); n++; }
    }
    console.log(`zona tapıldı: ${n}`);
  } else if (arg === '--set-password') { // parol stdin-dən oxunur: set-password.sh <login>
    const password = fs.readFileSync(0, 'utf8').replace(/\r?\n$/, ''), login = process.argv[3] || '';
    if (password.length < 6) throw new Error('Parol ən azı 6 simvol olmalıdır');
    const { salt, hash } = hashPass(password);
    const r = await q('UPDATE staff SET pass_hash = $1, pass_salt = $2 WHERE lower(login) = lower($3) RETURNING id', [hash, salt, login]);
    if (!r.length) throw new Error('Belə login yoxdur: ' + login);
    await q('DELETE FROM sessions WHERE staff_id = $1', [r[0].id]);
    console.log('Parol dəyişdirildi: ' + login);
  } else if (arg === '--set-admin') { // stdin: 1-ci sətir yeni login, 2-ci sətir yeni parol → ilk super adminə yazılır
    const [login, password = ''] = fs.readFileSync(0, 'utf8').split(/\r?\n/);
    if (!login.trim() || password.length < 6) throw new Error('Login boş ola bilməz, parol ən azı 6 simvol olmalıdır');
    const { salt, hash } = hashPass(password);
    const r = await q(`UPDATE staff SET login = $1, pass_hash = $2, pass_salt = $3, active = true
                       WHERE id = (SELECT id FROM staff WHERE role = 'super' ORDER BY created_at LIMIT 1) RETURNING id`, [login.trim(), hash, salt]);
    await q('DELETE FROM sessions WHERE staff_id = $1', [r[0].id]);
    console.log('Super admin yeniləndi: ' + login.trim());
  } else if (arg === '--create-admin') {
    const password = crypto.randomBytes(9).toString('base64url'), { salt, hash } = hashPass(password);
    await q(`INSERT INTO staff (name, login, pass_hash, pass_salt, role) VALUES ('Super admin', 'admin', $1, $2, 'super')
             ON CONFLICT (login) DO UPDATE SET pass_hash = $1, pass_salt = $2, active = true`, [hash, salt]);
    console.log(`login: admin\nparol: ${password}`);
  }
  await pool.end();
}

if (process.argv[2]) cli(process.argv[2]).catch(e => { console.error(e); process.exit(1); });
else pool.query(`CREATE TABLE IF NOT EXISTS ops (id uuid PRIMARY KEY, staff_id uuid NOT NULL, response jsonb, at timestamptz NOT NULL DEFAULT now());
  DELETE FROM ops WHERE at < now() - interval '45 days' OR response IS NULL`).catch(e => console.error('ops miqrasiyası', e.message)).then(() => http.createServer((req, res) => {
  handle(req, res).catch(e => {
    const status = e.status || (e.code === '22P02' ? 400 : 500); // 22P02: səhv id formatı
    if (status === 500) console.error(req.method, req.url, e);
    if (res.headersSent) return res.destroy();
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: e.status ? e.message : status === 400 ? 'Sorğu səhvdir' : 'Server xətası' }));
  });
}).listen(PORT, '127.0.0.1', () => console.log(`xanliqlar-app :${PORT}`)));
