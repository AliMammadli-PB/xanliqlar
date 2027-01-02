'use strict';
// ── API, oflayn nüsxə və sinxron növbəsi ────────────────────────────────────
// Onlayn: hər şey serverdən oxunur və yazılır. Oflayn: oxuma cihazdakı nüsxədən (snap) cavablanır, yazı növbəyə (outbox)
// düşür və nüsxəyə dərhal tətbiq olunur. Bağlantı qayıdanda növbə sıra ilə göndərilir, sonra nüsxə serverdən təzələnir.
const NET = { down: false, flushing: false, syncing: false, snapAt: 0 };
const netOff = () => !navigator.onLine || NET.down;
// Vəziyyət: offline | syncing | failed | pending | online
const syncState = () => netOff() ? 'offline' : NET.flushing ? 'syncing'
  : S.outbox.some(o => o.state === 'failed') ? 'failed' : S.outbox.length ? 'pending' : 'online';
// Göndərilməmiş əməliyyatlar iki müstəqil yerdə saxlanır: IndexedDB və localStorage jurnalı (dərhal, sinxron yazılır).
// Açılışda daha təzə olanı götürülür, ona görə birinin yazısı itsə (yer dolub, baza zədələnib) əməliyyat itmir.
const jkey = () => 'outbox:' + (S.uid || '-');
function loadOutbox() {
  const a = kv.get('outbox'), idb = Array.isArray(a) ? { t: 0, ops: a } : a || { t: 0, ops: [] }; // massiv = 1.1.0 formatı
  let j = null;
  try { j = JSON.parse(localStorage.getItem(jkey()) || 'null'); } catch { /* zədəli jurnal */ }
  const best = j && Array.isArray(j.ops) && j.t > idb.t ? j : idb;
  NET.outT = best.t;
  return best.ops;
}
function saveOutbox() {
  const rec = { t: NET.outT = Math.max(Date.now(), (NET.outT || 0) + 1), ops: S.outbox };
  let journal = true;
  try { rec.ops.length ? localStorage.setItem(jkey(), JSON.stringify(rec)) : localStorage.removeItem(jkey()); } catch { journal = false; }
  return kv.set('outbox', rec).then(ok => {
    if (!ok && !journal && rec.ops.length) { haptic(2); toast('DİQQƏT: əməliyyat cihazın yaddaşına yazılmadı. İnternetə qoşulana qədər tətbiqi bağlamayın.'); }
    return ok || journal;
  });
}
DB.onfail = () => { // snapshot/keş yazılmadı — əməliyyatlar jurnalda qalır
  if (Date.now() - (DB.warned || 0) < 120000) return;
  DB.warned = Date.now(); toast('Cihazın yaddaşına yazmaq alınmır — telefonda yer boşaldın'); paintSync();
};
const isNet = e => e instanceof TypeError || e?.name === 'AbortError' || e?.name === 'TimeoutError'; // şəbəkə xətası və ya vaxt aşımı

function setDown(down) {
  if (NET.down === down) return;
  NET.down = down; netBanner(); paintSync();
  if (!down) reconnect();
}

// signal verilməyibsə sorğu 30 saniyədən sonra kəsilir: mobil şəbəkə dəyişəndə "asılı qalan" bağlantı əbədi gözlətməsin
async function http(method, path, body, raw, opId, signal) {
  const token = S.token;
  const headers = token ? { Authorization: 'Bearer ' + token } : {};
  if (!raw && body !== undefined) headers['Content-Type'] = 'application/json';
  if (opId) headers['X-Op-Id'] = opId; // server eyni əməliyyatı ikinci dəfə icra etmir
  let r, timer;
  if (!signal && !raw) { const ac = new AbortController(); signal = ac.signal; timer = setTimeout(() => ac.abort(), 30000); }
  try { r = await fetch('api/' + path, { method, headers, signal, body: raw ? body : body === undefined ? undefined : JSON.stringify(body) }); }
  catch (e) { if (timer || !signal?.aborted) setDown(true); throw e; } // kanalın qəsdən yenilənməsi (rtcLoop) oflayn sayılmır
  finally { clearTimeout(timer); }
  setDown(false);
  if (r.headers.get('content-type')?.startsWith('text/csv')) return r.blob();
  const data = await r.json().catch(() => ({}));
  // Sorğu gedərkən hesabdan çıxılıb və ya başqa hesaba girilibsə cavab atılır: köhnə hesabın məlumatı yenisinin bazasına
  // yazılmasın. Yarımçıq qalan əməliyyat köhnə hesabın növbəsində qalır; o hesab qayıdanda server təkrarı tanıyır (X-Op-Id).
  if (token && token !== S.token) throw Object.assign(new Error('Hesab dəyişdi'), { name: 'AbortError', stale: true });
  if (!r.ok) {
    const e = new Error(data.error || 'Xəta baş verdi'); e.status = r.status;
    if (r.status === 401 && token && token === S.token && path !== 'login') { logoutLocal(); }
    throw e;
  }
  return data;
}

// Canlı məlumat (xəritə, zəng) və nüsxədən cavablanan siyahılar ayrıca keşlənmir
const NOCACHE = /^(gps|rtc|notifications|sync|customers|orders|debts|calls\/next|expenses)/;
async function get(path) {
  try {
    const d = await http('GET', path);
    if (!NOCACHE.test(path)) kv.set('c:' + path, d);
    return d;
  } catch (e) {
    if (!isNet(e)) throw e;
    const d = localGet(path) ?? kv.get('c:' + path);
    if (d == null) throw e;
    return d;
  }
}

// ── oflayn oxuma: server sorğularının cihazdakı nüsxədən cavabı ─────────────
const lower = s => String(s ?? '').toLocaleLowerCase('az');
function localGet(path) {
  const snap = kv.get('snap');
  if (!snap || !S.boot) return null;
  const [p, query] = path.split('?'), qs = new URLSearchParams(query || ''), seg = p.split('/');
  const s = lower(qs.get('q')).trim(), sd = /^[\d\s+()-]{3,}$/.test(s) ? intl(s).replace(/^994(?=\d{7})/, '') : s, hasPhone = x => lower(x.phone).replace(/\s/g, '').includes(sd), hasName = x => Object.values(x.phone_names || {}).some(n => lower(n).includes(s));
  const scope = +qs.get('zone') ? [+qs.get('zone')] : null; // sürücünün nüsxəsində onsuz da yalnız öz müştəriləri var
  if (p === 'customers') {
    const filter = qs.get('filter') || '', limit = Date.now() - snap.inactive_days * 864e5;
    const inactive = c => !c.last_order_at || new Date(c.last_order_at) < limit;
    const zoned = snap.customers.filter(c => !scope || scope.includes(c.zone_id));
    const rows = zoned.filter(c => (!s || lower(c.name).includes(s) || hasName(c) || hasPhone(c) || String(c.id) === s)
      && (filter !== 'incomplete' || !c.phone || !c.address || !c.zone_id || !c.address_url) && (filter !== 'debt' || c.debt > 0) && (filter !== 'paid' || c.debt <= 0) && (filter !== 'inactive' || inactive(c)));
    rows.sort(filter === 'debt' ? (a, b) => b.debt - a.debt : (a, b) => a.name.localeCompare(b.name, 'az'));
    const off = +qs.get('offset') || 0;
    return { rows: rows.slice(off, off + (+qs.get('limit') || 50)), counts: { total: zoned.length, debt: zoned.filter(c => c.debt > 0).length, inactive: zoned.filter(inactive).length, incomplete: zoned.filter(c => !c.phone || !c.address || !c.zone_id || !c.address_url).length } };
  }
  if (seg[0] === 'customers' && seg[1]) {
    const c = snap.customers.find(x => x.id === +seg[1]);
    if (!c) return null;
    return { ...c,
      orders: snap.orders.filter(o => o.customer_id === c.id).sort((a, b) => b.plan_date.localeCompare(a.plan_date) || b.id - a.id).slice(0, 20),
      // serverdəki ödəniş tarixçəsi nüsxədə yoxdur — yalnız cihazda gözləyən ödənişlər göstərilir
      payments: S.outbox.filter(o => o.path === 'payments' && +o.body.customer_id === c.id).reverse()
        .map(o => ({ id: o.id, amount: +o.body.amount, method: o.body.method, note: o.body.note, paid_at: o.at, staff_name: 'göndərilməyib' })) };
  }
  if (p === 'orders') {
    const from = qs.get('from'), to = qs.get('to') || from, driver = qs.get('driver');
    const rows = snap.orders.filter(o => (from ? o.plan_date >= from && o.plan_date <= to : s) && (!driver || o.driver_id === driver) && (!+qs.get('zone') || o.zone_id === +qs.get('zone'))
      && (!s || lower(o.customer_name).includes(s) || hasName(o) || (s.replace(/\D/g, '').length >= 5 && hasPhone(o)) || lower(o.address).includes(s) || String(o.id) === s || String(o.customer_id) === s));
    return s ? rows.sort((a, b) => b.plan_date.localeCompare(a.plan_date)) : rows;
  }
  if (seg[0] === 'orders' && seg[1]) return snap.orders.find(o => o.id === +seg[1]) || null;
  if (p === 'debts') {
    const rows = snap.customers.filter(c => c.debt > 0 && (!scope || scope.includes(c.zone_id))).sort((a, b) => b.debt - a.debt);
    return { total: round2(rows.reduce((s, c) => s + c.debt, 0)), count: rows.length, rows: rows.slice(0, 200) };
  }
  return null;
}
const round2 = n => Math.round(n * 100) / 100;

// Serverdən tam nüsxə. Göndərilməmiş yerli dəyişiklik varsa üstünə yazılmır (əvvəl növbə boşalmalıdır).
async function syncDown(force) {
  if (!S.token) return;
  const wait = NET.syncing ? 2000 : force ? 0 : NET.snapAt + 30000 - Date.now(); // ən çox 30 saniyədə bir; buraxılan dəyişiklik itmir — sonraya qalır
  if (wait > 0) { clearTimeout(syncDown.t); syncDown.t = setTimeout(() => syncDown(), wait); return; }
  if (S.outbox.some(o => o.state !== 'failed')) return;
  const uid = S.uid;
  NET.syncing = true;
  try { const snap = await http('GET', 'sync'); if (S.uid !== uid) return; kv.set('snap', snap); NET.snapAt = Date.now(); }
  catch { /* internet yoxdur və ya icazə yoxdur — köhnə nüsxə qalır */ }
  finally { NET.syncing = false; }
}

// ── oflayn yazı ─────────────────────────────────────────────────────────────
// Yerli (hələ serverə çatmamış) müştəri və sifarişlərin müvəqqəti id-si mənfidir; göndəriləndə həqiqi id ilə əvəzlənir.
const tempId = () => -(Date.now() % 1e9) - Math.floor(Math.random() * 1000);
const refsTemp = (path, body) => /\/-\d+/.test(path) || body?.customer_id < 0;

// queue=true: internet yoxdursa əməliyyat cihazda növbəyə yazılır, qoşulanda göndərilir
async function send(method, path, body, queue = false) {
  const op = { id: uuid(), method, path, body };
  if (queue && refsTemp(path, body)) { const r = enqueue(op, true); flush().then(liveRefresh); return r; } // əvvəlki yerli yaratma hələ göndərilməyib → sıra pozulmasın
  try { return await http(method, path, body, false, op.id); } catch (e) {
    if (!queue || !isNet(e)) throw e;
    return enqueue(op);
  }
}
function enqueue(op, quiet) {
  Object.assign(op, { at: new Date().toISOString(), state: 'pending', tries: 0 });
  try { applyLocal(op); } catch (e) { console.warn('applyLocal', e); }
  S.outbox.push(op); saveOutbox(); paintSync();
  if (!quiet) toast('İnternet yoxdur — cihazda saxlandı, qoşulanda göndəriləcək');
  return { queued: true, id: op.tmp ? +op.tmp : undefined };
}

// Növbədəki əməliyyatı cihazdakı nüsxəyə tətbiq edir ki, oflayn ekranlar onu dərhal göstərsin
function applyLocal(op) {
  const snap = kv.get('snap'), b = op.body || {}, now = op.at;
  const cust = id => snap?.customers.find(c => c.id === +id);
  const debtTo = c => snap.orders.forEach(o => { if (o.customer_id === c.id) o.debt = c.debt; });
  const cash = (kind, title, sub, amount, counts) => { // kassa ekranının keşi
    const k = kv.get('c:cash');
    if (!k || !(amount > 0)) return;
    if (counts) { k.balance = round2(+k.balance + (kind === 'in' ? amount : -amount)); }
    if (kind === 'in') k.collected_today = round2(+k.collected_today + amount); else if (title !== 'təhvil') k.spent_today = round2(+k.spent_today + amount);
    k.moves.unshift({ kind, title, sub, amount, at: now }); kv.set('c:cash', k);
  };
  let m;
  if (op.method === 'POST' && op.path === 'orders') {
    const c = cust(b.customer_id);
    op.label = 'Yeni sifariş · ' + (c?.name || 'müştəri #' + b.customer_id);
    if (!c) return;
    op.tmp = String(tempId());
    const items = b.items.map(i => { const p = S.boot.products.find(x => x.id === i.product_id); return { product_id: p.id, name: p.name, qty: i.qty, unit_price: +(i.unit_price ?? c.prices?.[p.id] ?? p.price), is_canister: p.is_canister }; });
    const driverId = b.driver_id || (U().role === 'driver' ? U().id : null);
    snap.orders.push({ id: +op.tmp, customer_id: c.id, driver_id: driverId, zone_id: +b.zone_id || c.addresses?.[b.address_n - 1]?.zone_id || c.zone_id, plan_date: b.plan_date, status: 'pending',
      deposit: +b.deposit || 0, deposit_amount: (+b.deposit || 0) * (+S.boot.settings.canister_price || 15), total_amount: round2(items.reduce((s, i) => s + i.qty * i.unit_price, 0) + (+b.deposit || 0) * (+S.boot.settings.canister_price || 15)), note: b.note || null, completed_at: null, customer_name: c.name, phone: c.phone, phone_names: c.phone_names,
      address: b.address || (b.address_n ? c.addresses?.[b.address_n - 1]?.address : c.address), address_url: b.address ? b.address_url : b.address_n ? c.addresses?.[b.address_n - 1]?.address_url : c.address_url, canister_count: c.canister_count, debt: c.debt,
      driver_name: S.boot.drivers.find(d => d.id === driverId)?.name || (driverId === U().id ? U().name : null), items, paid: +b.paid || 0, pickup: !!b.pickup, local: true });
    if (+b.paid) { c.debt = round2(+c.debt - +b.paid); debtTo(c); cash('in', c.name, b.method || 'cash', +b.paid, b.method !== 'transfer'); }
  } else if ((m = /^orders\/(-?\d+)\/complete$/.exec(op.path))) {
    const o = snap?.orders.find(x => x.id === +m[1]), paid = +b.paid || 0;
    op.label = `Çatdırma · ${o?.customer_name || 'sifariş #' + m[1]}`;
    if (!o || o.status !== 'pending') return;
    Object.assign(o, { status: 'completed', completed_at: now, returned: +b.returned || 0, paid: round2(+o.paid + paid) });
    const c = cust(o.customer_id);
    if (c) {
      c.debt = round2(+c.debt + +o.total_amount - paid); c.last_order_at = now;
      c.canister_count = b.canister_total ?? Math.max(0, c.canister_count + o.items.filter(i => i.is_canister).reduce((s, i) => s + i.qty, 0) - (+b.returned || 0));
      debtTo(c);
    }
    cash('in', o.customer_name, b.method || 'cash', paid, b.method !== 'transfer');
  } else if (op.method === 'POST' && op.path === 'payments') {
    const c = cust(b.customer_id);
    op.label = `Ödəniş · ${c?.name || ''} · ${m_(b.amount)}`;
    if (c) { c.debt = round2(+c.debt - +b.amount); debtTo(c); }
    cash('in', c?.name || 'Müştəri', b.method || 'cash', +b.amount, b.method !== 'transfer');
  } else if (op.method === 'POST' && op.path === 'expenses') {
    op.label = `Xərc · ${b.category} · ${m_(b.amount)}`;
    cash('out', b.category, b.note || '', +b.amount, true);
  } else if (op.method === 'POST' && op.path === 'customers') {
    op.label = 'Yeni müştəri · ' + b.name;
    if (!snap) return;
    op.tmp = String(tempId());
    snap.customers.push({ id: +op.tmp, name: b.name, phone: b.phone, phone_names: b.phone_names || {}, address: b.address, address_url: b.address_url, addresses: b.addresses || [], note: b.note, zone_id: +b.zone_id || null,
      canister_count: +b.canister_count || 0, last_order_at: null, updated_at: now, debt: +b.opening_debt || 0, local: true });
  } else if ((m = /^customers\/(-?\d+)$/.exec(op.path)) && op.method === 'PUT') {
    const c = cust(m[1]);
    op.label = 'Müştəri dəyişikliyi · ' + b.name;
    if (c) Object.assign(c, { name: b.name, phone: b.phone, address: b.address, address_url: b.address_url, ...(b.addresses ? { addresses: b.addresses } : {}), ...(b.phone_names ? { phone_names: b.phone_names } : {}), note: b.note, zone_id: +b.zone_id || c.zone_id, canister_count: +b.canister_count || 0, ...('repeat_days' in b ? { repeat_days: +b.repeat_days || null, repeat_qty: +b.repeat_qty || null } : {}) });
  } else if (op.method === 'POST' && op.path === 'stock') {
    op.label = `Anbar · ${b.kind === 'in' ? 'mal qəbulu' : b.kind === 'adjust' ? 'sayım' : b.kind === 'load' ? `${S.boot.drivers.find(d => d.id === b.driver_id)?.name || 'sürücü'} ${b.qty < 0 ? 'götürdü' : 'qaytardı'}` : 'boş bidon'} · ${Math.abs(b.qty)}`;
  } else if ((m = /^orders\/(-?\d+)$/.exec(op.path)) && op.method === 'PUT') { // çatdırmadan əvvəl dəyişən say / ünvan
    const o = snap?.orders.find(x => x.id === +m[1]);
    op.label = `Sifariş dəyişikliyi · ${o?.customer_name || '#' + m[1]}`;
    if (!o) return;
    if (b.items) {
      o.items = b.items.map(i => { const p = S.boot.products.find(x => x.id === i.product_id), old = o.items.find(x => x.product_id === i.product_id); return { product_id: p.id, name: p.name, qty: i.qty, unit_price: +(i.unit_price ?? old?.unit_price ?? cust(o.customer_id)?.prices?.[p.id] ?? p.price), is_canister: p.is_canister }; });
      o.total_amount = round2(o.items.reduce((s, i) => s + i.qty * i.unit_price, 0));
    }
    if (b.note !== undefined) o.note = b.note;
    if (b.address !== undefined) Object.assign(o, { address: b.address || o.address, address_url: b.address_url });
    if (b.plan_date) o.plan_date = b.plan_date;
  } else op.label = `${op.method} ${op.path}`;
  if (snap) kv.set('snap', snap);
}
const m_ = n => `${round2(+n)} ₼`;

// Növbəni sıra ilə göndərir. Şəbəkə/5xx xətasında dayanır (sonra yenidən cəhd); server rədd edəndə (4xx, toqquşma 409)
// əməliyyat "alınmadı" kimi qalır və Sinxronizasiya ekranında istifadəçi qərar verir. Heç nə səssiz silinmir.
async function flush() {
  if (NET.flushing || !S.token || !S.outbox.some(o => o.state !== 'failed')) return 0;
  NET.flushing = true; paintSync();
  const box = S.outbox; // bu hesabın növbəsi; hesab dəyişsə S.outbox başqa massiv olur və dövr dayanır
  const map = kv.get('idmap', {}), failedBefore = S.outbox.filter(o => o.state === 'failed').length;
  let sent = 0;
  try {
    for (const op of [...S.outbox]) {
      if (op.state === 'failed') continue;
      const path = op.path.replace(/-\d+/g, t => map[t] ?? t), body = op.body && { ...op.body };
      if (body && map[body.customer_id]) body.customer_id = map[body.customer_id];
      if (refsTemp(path, body)) { Object.assign(op, { state: 'failed', error: 'Asılı olduğu əvvəlki əməliyyat göndərilməyib' }); saveOutbox(); continue; }
      try {
        const r = await http(op.method, path, body, false, op.id);
        if (op.tmp && r?.id) { map[op.tmp] = r.id; kv.set('idmap', map); }
        if (S.outbox !== box) return sent;
        box.splice(box.indexOf(op), 1); sent++;
      } catch (e) {
        if (e.stale || S.outbox !== box) return sent; // hesab dəyişdi → yeni hesabın növbəsinə toxunulmur
        op.tries = (op.tries || 0) + 1;
        // şəbəkə / server əlçatmazdır → sonra yenidən cəhd, məlumat itmir. Eyni əməliyyat 5 dəfə 500 alırsa növbəni
        // bağlamasın deyə "alınmadı" kimi ayrılır (server onu geri qaytarıb; istifadəçi yenidən cəhd edə bilər).
        if (isNet(e) || e.status === 401 || (e.status >= 500 && !(e.status === 500 && op.tries >= 5))) { saveOutbox(); break; }
        Object.assign(op, { state: 'failed', error: e.message, conflict: e.status === 409 });
      }
      saveOutbox();
    }
  } finally { NET.flushing = false; paintSync(); }
  if (S.outbox !== box) return sent;
  if (!S.outbox.length) { kv.del('idmap'); S.done = {}; kv.set('done', S.done); }
  if (S.outbox.filter(o => o.state === 'failed').length > failedBefore) { haptic(2); toast('Bəzi əməliyyatlar göndərilmədi — Sinxronizasiyaya baxın'); }
  if (sent) await syncDown(true);
  return sent;
}

function logoutLocal() {
  S.token = ''; Secure.set(''); // nüsxə və növbə silinmir — eyni hesab yenidən girəndə davam edir; başqa hesab onları görmür
  S.stack = []; resetNotices(); EMBED ? parent.xanPanelRenew?.() : views.login();
}
function useAccount(user) { // hesab dəyişəndə həmin hesabın öz növbəsi və nüsxəsi yüklənir
  S.uid = user.id; if (!EMBED) store('uid', S.uid);
  S.outbox = loadOutbox(); S.done = kv.get('done', {});
}

// ── real vaxt ───────────────────────────────────────────────────────────────
// Server hər dəyişiklikdən sonra uzun sorğu kanalına (rtc/poll) "data" hadisəsi göndərir → açıq siyahı dərhal yenilənir.
const LIVE = new Set(['dash', 'receipts', 'orders', 'customers', 'customer', 'debts', 'cash', 'reports', 'staff', 'zones', 'products', 'more', 'sync', 'stock', 'followups', 'due', 'requests', 'dayend', 'audit']);
function liveRefresh() {
  if (!S.token || !S.boot || document.hidden || !LIVE.has(currentView().name)) return;
  clearTimeout(liveRefresh.t);
  if (currentView().name === 'orders' && OV.from && OV.len > 500) return; // geniş aralıq hər dəyişiklikdə yenidən yüklənmir; açanda və geri qayıdanda təzələnir
  // barmaqla sürüşdürərkən və ya «Daha çox» yüklənərkən siyahıya toxunma
  if (Date.now() - lastScroll < 1500 || $('#app .list .busy')) { liveRefresh.t = setTimeout(liveRefresh, 1500); return; }
  if (currentView().name === 'customers' && $('#clist')) { const v = renderVersion; return void loadCustomers(false, () => v === renderVersion).catch(() => {}); } // müştərilər: yalnız siyahı yenilənir, yer itmir
  if (document.querySelector('dialog[open]') || document.activeElement?.matches('input, select, textarea')) { liveRefresh.t = setTimeout(liveRefresh, 3000); return; } // yazını pozma — sonra yenilə
  render();
}
// Açıq sifariş kartı başqa cihazda dəyişib və ya silinibsə
async function liveOrder() {
  const v = currentView(), o = v.arg;
  if (v.name !== 'order' || !(o?.id > 0) || netOff()) return;
  const key = x => JSON.stringify([x.status, x.plan_date, x.driver_id, x.total_amount, x.paid, x.address, x.note]);
  try {
    const n = await http('GET', 'orders/' + o.id);
    if (currentView() !== v || key(n) === key(o)) return;
    v.arg = n; views.order.x = null; render(); toast('Sifariş başqa cihazda dəyişdirildi');
  } catch (e) { if (e.status === 404 && currentView() === v) { toast('Sifariş silinib və ya sizdən götürülüb'); back(); } }
}
function onData(e) {
  clearTimeout(onData.t);
  onData.boot = onData.boot || /^(zones|products|staff|settings|expense-templates)/.test(e.path);
  onData.t = setTimeout(async () => {
    if (onData.boot) { onData.boot = false; S.boot = await get('bootstrap').catch(() => S.boot); }
    liveRefresh(); if (/^orders|^payments/.test(e.path)) liveOrder(); syncNotices(); syncDown();
  }, 350);
}
function reconnect() {
  if (!S.token || !S.boot || reconnect.busy) return;
  reconnect.busy = true;
  RTC.kick = true; RTC.poll?.abort(); // real vaxt kanalı köhnə (ölü) bağlantıda gözləməsin
  syncNotices();
  flush().then(() => syncDown()).finally(() => { reconnect.busy = false; liveRefresh(); });
}
