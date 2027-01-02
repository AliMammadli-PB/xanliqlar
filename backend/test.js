'use strict';
// Uçdan-uca yoxlama: işləyən serverə qarşı (boş test bazası). BASE, ADMIN_PASS mühit dəyişənləri.
const assert = require('assert'), crypto = require('crypto');
const BASE = process.env.BASE || 'http://127.0.0.1:3046';
async function call(token, method, path, body, extra = {}) {
  const r = await fetch(`${BASE}/api/${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(token && method !== 'GET' ? { 'X-Op-Id': crypto.randomUUID() } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}
const ok = async (...a) => { const r = await call(...a); assert.equal(r.status, 200, `${a[1]} ${a[2]} → ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10); // Bakı (UTC+4)

(async () => {
  assert.equal((await call(null, 'GET', 'bootstrap')).status, 401, 'girişsiz 401 olmalıdır');
  assert.equal((await call(null, 'POST', 'login', { login: 'admin', password: 'yanlis' })).status, 401);
  const admin = (await ok(null, 'POST', 'login', { login: 'admin', password: process.env.ADMIN_PASS })).token;
  const boot = await ok(admin, 'GET', 'bootstrap');
  const zone = boot.zones.find(z => z.name === 'Nərimanov'), prod = boot.products[0];
  assert(zone && prod, 'ilkin zona və məhsul olmalıdır');

  const drv = await ok(admin, 'POST', 'staff', { name: 'Test Sürücü', login: 'drv', password: 'drv12345', role: 'driver', zone_id: zone.id });
  await ok(admin, 'POST', 'staff', { name: 'Test Satıcı', login: 'sel', password: 'sel12345', role: 'seller' });
  assert.equal((await call(admin, 'POST', 'staff', { name: 'x', login: 'drv', password: 'drv12345', role: 'driver' })).status, 409, 'təkrar login');
  const driver = (await ok(null, 'POST', 'login', { login: 'drv', password: 'drv12345' })).token;
  const seller = (await ok(null, 'POST', 'login', { login: 'sel', password: 'sel12345' })).token;
  assert.equal((await call(driver, 'GET', 'staff')).status, 403, 'sürücü işçiləri görə bilməz');
  assert.equal((await call(driver, 'GET', 'dashboard')).status, 403);
  assert.equal((await call(seller, 'PUT', 'settings', { inactive_days: 1 })).status, 403);

  // zona ünvandan tapılır (ə/e fərqi ilə), açılış borcu 8
  const c = await ok(seller, 'POST', 'customers', { name: 'Leyla Test', phone: '055 212 33 44', address: 'Nerimanov, Təbriz küç. 14', opening_debt: 8 });
  assert.equal(c.zone_id, zone.id, 'zona avtomatik tapılmalıdır');

  // sifariş: avtomatik sürücü, offline təkrar göndəriş eyni sifarişi qaytarır
  const cu = '11111111-1111-4111-8111-111111111111';
  const o = await ok(seller, 'POST', 'orders', { client_uuid: cu, customer_id: c.id, items: [{ product_id: prod.id, qty: 2 }], plan_date: today });
  assert.equal(o.driver_id, drv.id, 'zonanın sürücüsü təyin olunmalıdır');
  assert.equal((await ok(seller, 'POST', 'orders', { client_uuid: cu, customer_id: c.id, items: [{ product_id: prod.id, qty: 2 }], plan_date: today })).id, o.id);

  const mine = await ok(driver, 'GET', `orders?from=${today}&to=${today}`);
  assert.equal(mine.length, 1); assert.equal(mine[0].total_amount, prod.price * 2); assert.equal(mine[0].debt, 8);

  // çatdırma: 10 ₼ alındı, 1 boş bidon qaytarıldı; təkrar göndəriş ikiqat yazılmır
  const pu = '22222222-2222-4222-8222-222222222222';
  await ok(driver, 'POST', `orders/${o.id}/complete`, { paid: 10, returned: 1, pay_uuid: pu });
  await ok(driver, 'POST', `orders/${o.id}/complete`, { paid: 10, returned: 1, pay_uuid: pu });
  const cust = await ok(seller, 'GET', `customers/${c.id}`);
  assert.equal(cust.debt, 8 + prod.price * 2 - 10, 'borc = açılış + sifariş − ödəniş');
  assert.equal(cust.canister_count, 1, 'bidon = 2 verildi − 1 qaytarıldı');
  assert.equal(cust.payments.length, 1, 'ödəniş bir dəfə yazılmalıdır');

  await ok(driver, 'POST', 'expenses', { category: 'Yanacaq', amount: 3 });
  assert.equal((await ok(driver, 'GET', 'cash')).balance, 7, 'kassa = 10 yığılan − 3 xərc');
  await ok(seller, 'POST', 'payments', { customer_id: c.id, amount: 2 });
  const debts = await ok(seller, 'GET', 'debts');
  assert.equal(debts.total, cust.debt - 2);

  // başqa sürücünün sifarişini tamamlamaq olmaz
  const d2 = (await ok(admin, 'POST', 'staff', { name: 'İkinci', login: 'drv2', password: 'drv12345', role: 'driver' }), (await ok(null, 'POST', 'login', { login: 'drv2', password: 'drv12345' })).token);
  const o2 = await ok(seller, 'POST', 'orders', { customer_id: c.id, items: [{ product_id: prod.id, qty: 1 }], plan_date: today });
  assert.equal((await call(d2, 'POST', `orders/${o2.id}/complete`, { paid: 0 })).status, 403);
  await ok(seller, 'PUT', `orders/${o2.id}`, { status: 'cancelled' });

  const dash = await ok(admin, 'GET', 'dashboard');
  assert.equal(dash.orders, 1); assert.equal(dash.completed, 1); assert.equal(dash.revenue, 12);
  const rep = await ok(admin, 'GET', 'reports?period=week');
  assert.equal(rep.sales, prod.price * 2); assert.equal(rep.byZone[0].name, 'Nərimanov');
  assert.equal((await ok(seller, 'GET', 'customers?filter=debt')).rows.length, 1);
  await ok(seller, 'POST', 'calls', { customer_id: c.id, talked: true, result: 'Sifariş verəcək' });
  assert.equal((await ok(seller, 'GET', 'calls/next')).today, 1);
  assert.equal((await ok(admin, 'GET', 'gps')).configured, false);
  assert.equal((await call(admin, 'GET', 'customers/abc')).status, 400);
  assert.equal((await call(admin, 'GET', 'customers/999999999')).status, 404);

  // ── oflayn sinxron: təkrarın qarşısı (X-Op-Id), toqquşmalar, nüsxə, real vaxt, ICE ──
  const op = { 'X-Op-Id': '33333333-3333-4333-8333-333333333333' };
  const n1 = await call(seller, 'POST', 'customers', { name: 'Oflayn Müştəri', address: 'Nərimanov' }, op);
  const n2 = await call(seller, 'POST', 'customers', { name: 'Oflayn Müştəri', address: 'Nərimanov' }, op);
  assert.equal(n1.status, 200); assert.equal(n2.data.id, n1.data.id, 'eyni əməliyyat ikinci dəfə yeni müştəri yaratmamalıdır');
  assert.equal((await ok(seller, 'GET', 'customers?q=Oflayn')).rows.length, 1);
  assert.equal((await call(driver, 'POST', 'customers', { name: 'x' }, op)).status, 403, 'başqa hesab eyni əməliyyat id-sini işlədə bilməz');
  // rədd edilən əməliyyat yadda qalmır → düzəldilib yenidən göndərilə bilər
  const op2 = { 'X-Op-Id': '44444444-4444-4444-8444-444444444444' };
  assert.equal((await call(seller, 'POST', 'payments', { customer_id: c.id, amount: 0 }, op2)).status, 400);
  assert.equal((await call(seller, 'POST', 'payments', { customer_id: c.id, amount: 1 }, op2)).status, 200);

  // müştəri toqquşması: köhnə nüsxə üzərində dəyişiklik 409, force ilə yazılır
  const before = await ok(seller, 'GET', `customers/${c.id}`);
  await new Promise(r => setTimeout(r, 1100));
  await ok(admin, 'PUT', `customers/${c.id}`, { name: before.name, address: before.address, zone_id: before.zone_id, note: 'ofis' });
  const stale = { name: before.name, address: before.address, zone_id: before.zone_id, note: 'cihaz', base_updated_at: before.updated_at };
  assert.equal((await call(seller, 'PUT', `customers/${c.id}`, stale)).status, 409, 'köhnə nüsxə üzərində dəyişiklik toqquşmadır');
  assert.equal((await ok(seller, 'GET', `customers/${c.id}`)).note, 'ofis');
  await ok(seller, 'PUT', `customers/${c.id}`, { ...stale, force: true });
  assert.equal((await ok(seller, 'GET', `customers/${c.id}`)).note, 'cihaz');

  // çatdırma toqquşması: artıq çatdırılmış sifarişə başqa cihazdan ikinci ödəniş yazılmır
  assert.equal((await call(seller, 'POST', `orders/${o.id}/complete`, { paid: 5, pay_uuid: '55555555-5555-4555-8555-555555555555' })).status, 409);
  assert.equal((await ok(seller, 'GET', `orders/${o.id}`)).paid, 10);

  // oflayn nüsxə: sürücü yalnız öz zonasının müştərilərini və öz sifarişlərini alır
  const snapS = await ok(seller, 'GET', 'sync'), snapD = await ok(driver, 'GET', 'sync');
  assert.equal(snapS.customers.length, 2); assert(snapS.orders.length >= 2, 'satıcı bütün sifarişləri görür');
  assert(snapD.customers.every(x => x.zone_id === zone.id), 'sürücü yalnız öz zonasını görür');
  assert(snapD.orders.every(x => x.driver_id === drv.id), 'sürücü yalnız öz sifarişlərini görür');
  assert.equal((await call(null, 'GET', 'sync')).status, 401);

  // real vaxt: dəyişiklik onlayn cihazın uzun sorğusuna "data" hadisəsi kimi çatır
  // qəbz: şəkil və yer xərclə birlikdə yazılır; özü və admin görür, başqası yox; səhv şəkil rədd olunur
  const jpg = '/9j/' + 'A'.repeat(400), qb = { client_uuid: crypto.randomUUID(), category: 'Qəbzli', amount: 1, data: jpg, lat: 40.4, lng: 49.85, acc: 12.4, taken_at: Date.now() - 60000 };
  await ok(driver, 'POST', 'expenses', qb); await ok(driver, 'POST', 'expenses', qb);
  const rm = (await ok(driver, 'GET', 'cash')).moves, rx = rm.filter(x => x.title === 'Qəbzli');
  assert.equal(rx.length, 1); assert.equal(rx[0].photo, true); assert.equal(rm.find(x => x.title === 'Yanacaq').photo, false); assert.equal(rm.find(x => x.kind === 'in').photo, null);
  const rp = await ok(driver, 'GET', `expenses/${rx[0].id}/photo`);
  assert.equal(rp.data.replace(/\s/g, ''), jpg); assert.deepEqual([rp.lat, rp.lng, rp.acc], [40.4, 49.85, 12]); assert(Date.now() - new Date(rp.taken_at) > 50000);
  assert.equal((await call(seller, 'GET', `expenses/${rx[0].id}/photo`)).status, 403);
  assert.equal((await call(driver, 'GET', 'receipts')).status, 403);
  assert.equal((await call(driver, 'POST', 'expenses', { category: 'Q', amount: 1, data: '<script>' })).status, 400);
  const rl = await ok(admin, 'GET', 'receipts');
  assert(rl.some(x => x.category === 'Qəbzli' && x.photo && x.lat === 40.4) && rl.some(x => x.category === 'Yanacaq' && !x.photo && x.lat === null));
  await ok(admin, 'DELETE', `expenses/${rx[0].id}`);
  assert.equal((await call(admin, 'GET', `expenses/${rx[0].id}/photo`)).status, 404);

  // maaş və avansda qəbz tələb olunmur: «qəbz yoxdur» sayılmır
  await ok(driver, 'POST', 'expenses', { category: 'Maaş', amount: 1 });
  const mx = (await ok(driver, 'GET', 'cash')).moves.find(x => x.title === 'Maaş'); assert.equal(mx.photo, null);
  assert.equal((await ok(admin, 'GET', 'receipts')).find(x => x.category === 'Maaş').photo, null); await ok(admin, 'DELETE', 'expenses/' + mx.id);
  // eyni nömrə ilə iki ayrı müştəri; siyahının limiti; sifarişin qeydi sonradan dəyişir
  const t1 = await ok(seller, 'POST', 'customers', { name: 'Eyni Nömrə A', phone: '0557770140', address: 'Sınaq 8' }), t2 = await ok(seller, 'POST', 'customers', { name: 'Eyni Nömrə B', phone: '0557770140', address: 'Sınaq 9' });
  assert.notEqual(t1.id, t2.id); assert.equal((await ok(seller, 'GET', 'customers?q=0557770140')).rows.length, 2); assert.equal((await ok(seller, 'GET', 'customers?q=0557770140&limit=1')).rows.length, 1);
  const no = await ok(seller, 'POST', 'orders', { customer_id: t2.id, items: [{ product_id: prod.id, qty: 1 }], plan_date: '2024-03-03', note: 'əvvəlki' });
  await ok(admin, 'PUT', 'orders/' + no.id, { plan_date: '2024-03-04' }); assert.equal((await ok(admin, 'GET', 'orders/' + no.id)).note, 'əvvəlki');
  await ok(admin, 'PUT', 'orders/' + no.id, { note: ' qapını döy ' }); assert.equal((await ok(admin, 'GET', 'orders/' + no.id)).note, 'qapını döy');
  await ok(admin, 'PUT', 'orders/' + no.id, { note: '' }); assert.equal((await ok(admin, 'GET', 'orders/' + no.id)).note, null); await ok(admin, 'DELETE', 'orders/' + no.id);

  // bildiriş şəxsidir: sifariş yalnız təyin olunduğu sürücüyə, sürücü dəyişəndə yenisinə keçir; admin və satıcıya başqasının sifarişi gəlmir
  const noteOrders = async t => (await ok(t, 'GET', 'notifications')).items.filter(i => i.kind === 'order').map(i => i.id), dv2 = (await ok(d2, 'GET', 'bootstrap')).user.id;
  const nb = await ok(admin, 'POST', 'orders', { customer_id: t1.id, driver_id: drv.id, items: [{ product_id: prod.id, qty: 1 }], plan_date: today });
  assert((await noteOrders(driver)).includes(nb.id)); assert(!(await noteOrders(d2)).includes(nb.id)); assert.deepEqual(await noteOrders(admin), []); assert.deepEqual(await noteOrders(seller), []);
  await ok(admin, 'PUT', 'orders/' + nb.id, { driver_id: dv2 }); assert(!(await noteOrders(driver)).includes(nb.id)); assert((await noteOrders(d2)).includes(nb.id));
  await ok(admin, 'DELETE', 'orders/' + nb.id);

  const poll = call(driver, 'GET', 'rtc/poll');
  await new Promise(r => setTimeout(r, 300));
  await ok(seller, 'POST', 'payments', { customer_id: c.id, amount: 1 });
  const ev = (await poll).data.events;
  assert(ev.some(e => e.type === 'data' && e.path === 'payments'), 'real vaxt hadisəsi gəlməlidir');

  // eyni əməliyyat paralel iki dəfə gəlsə bir dəfə icra olunur (ikincisi birincini gözləyir)
  const op3 = { 'X-Op-Id': crypto.randomUUID() }, exp = { category: 'Paralel', amount: 1 };
  const [e1, e2] = await Promise.all([call(driver, 'POST', 'expenses', exp, op3), call(driver, 'POST', 'expenses', exp, op3)]);
  assert.equal(e1.status, 200); assert.equal(e2.status, 200); assert.deepEqual(e1.data, e2.data);
  assert.equal((await ok(driver, 'GET', 'cash')).moves.filter(m => m.title === 'Paralel').length, 1, 'paralel təkrar bir xərc yaratmalıdır');
  // rədd edilən əməliyyat heç bir iz qoymur (tranzaksiya geri qayıdır): yarımçıq müştəri yaranmır
  const before2 = (await ok(seller, 'GET', 'customers')).counts.total;
  assert.equal((await call(seller, 'POST', 'customers', { name: '' })).status, 400);
  assert.equal((await ok(seller, 'GET', 'customers')).counts.total, before2);

  // arxa fon kanalı (APK xidməti): zəng dəvəti tətbiq bağlı olanda da çatır; öz dəyişikliyim öz telefonuma bildiriş vermir
  const bgPoll = call(driver, 'GET', 'rtc/poll?ch=bg');
  await new Promise(r => setTimeout(r, 300));
  const me = (await ok(driver, 'GET', 'bootstrap')).user.id, callId = crypto.randomUUID();
  assert.equal((await ok(seller, 'POST', 'rtc/signal', { to: me, call: callId, type: 'invite', data: { video: false } })).online, true, 'yalnız arxa fon kanalı açıq olanda da əlçatandır');
  assert((await bgPoll).data.events.some(e => e.type === 'invite' && e.call === callId), 'dəvət arxa fon kanalına çatmalıdır');
  assert((await ok(driver, 'GET', 'rtc/poll')).events.some(e => e.type === 'invite' && e.call === callId), 'tətbiq açılanda eyni dəvəti öz kanalından alır');
  await ok(seller, 'POST', 'rtc/signal', { to: me, call: callId, type: 'end' });
  assert((await ok(driver, 'GET', 'rtc/poll?ch=bg')).events.some(e => e.type === 'end'), 'zəngin bitməsi də arxa fon kanalına çatır');
  const bg2 = call(driver, 'GET', 'rtc/poll?ch=bg');
  await new Promise(r => setTimeout(r, 300));
  await ok(driver, 'POST', 'expenses', { category: 'Öz', amount: 1 });
  await ok(seller, 'POST', 'payments', { customer_id: c.id, amount: 1 });
  const ev2 = (await bg2).data.events.filter(e => e.type === 'data');
  assert(ev2.length && ev2.every(e => e.by !== me), 'öz dəyişikliyim arxa fon kanalına getmir');

  // üst-üstə düşən sorğular: köhnəsi boş qayıdır, hadisə yenisinə dərhal çatır; əlaqəsi kəsilmiş sorğu hadisəni udmur
  const oldPoll = call(driver, 'GET', 'rtc/poll?ch=bg');
  await new Promise(r => setTimeout(r, 200));
  const newPoll = call(driver, 'GET', 'rtc/poll?ch=bg'), t0 = Date.now();
  assert.deepEqual((await oldPoll).data.events, []);
  await ok(seller, 'POST', 'rtc/signal', { to: me, call: callId, type: 'end' });
  assert((await newPoll).data.events.some(e => e.type === 'end')); assert(Date.now() - t0 < 5000, 'hadisə gecikməməlidir');
  const ac = new AbortController();
  fetch(`${BASE}/api/rtc/poll?ch=bg`, { headers: { Authorization: 'Bearer ' + driver }, signal: ac.signal }).catch(() => {});
  await new Promise(r => setTimeout(r, 200)); ac.abort(); await new Promise(r => setTimeout(r, 200));
  await ok(seller, 'POST', 'rtc/signal', { to: me, call: callId, type: 'end' });
  assert((await ok(driver, 'GET', 'rtc/poll?ch=bg')).events.some(e => e.type === 'end'), 'kəsilmiş bağlantı hadisəni itirməməlidir');

  const ice = await ok(driver, 'GET', 'rtc/ice');
  assert(ice.iceServers.length >= 1 && ice.iceServers[0].urls.length, 'ICE serverləri');
  if (process.env.EXPECT_TURN) { const t = ice.iceServers[1]; assert(t && t.username && t.credential, 'TURN müvəqqəti parolu'); }

  // Boş bidon götürmə: götürülən say sifarişdə qalır, müştəridəki sıfırlanır (kartdakı saydan asılı olmadan), ləğvdə geri qayıdır
  for (const [had, took] of [[3, 3], [5, 2], [0, 2]]) {
    const pc = await ok(admin, 'POST', 'customers', { name: `Bidon ${had}/${took}`, phone: `05577700${had}${took}`, address: 'Sınaq 1', canister_count: had });
    const po = await ok(admin, 'POST', 'orders', { customer_id: pc.id, plan_date: today, pickup: true, items: [] });
    await ok(admin, 'POST', `orders/${po.id}/complete`, { paid: 0, returned: took, canister_total: 0 });
    assert.equal((await ok(admin, 'GET', `orders/${po.id}`)).returned, took); assert.equal((await ok(admin, 'GET', `customers/${pc.id}`)).canister_count, 0);
    await ok(admin, 'PUT', `orders/${po.id}`, { status: 'cancelled' }); assert.equal((await ok(admin, 'GET', `customers/${pc.id}`)).canister_count, had);
  }
  // Anbar: sürücünün götürdüyü su qalıqdan götürəndə çıxır, satılanda ikinci dəfə çıxmır; qaytarma geri əlavə edir; yazılmayan götürmə satışda çıxır
  const wh = async () => { const r = await ok(admin, 'GET', 'stock?days=0'), l = r.loads.find(x => x.id === drv.id); return [r.products.find(x => x.id === prod.id).stock, l.taken, l.sold, l.van]; };
  await ok(admin, 'POST', 'stock', { kind: 'in', product_id: prod.id, qty: 100 });
  const [s0, , sold0, van0] = await wh(); assert.equal(van0, null, 'götürmə yazılmayıb');
  const load = qty => call(admin, 'POST', 'stock', { kind: 'load', product_id: prod.id, driver_id: drv.id, qty });
  assert.equal((await call(admin, 'POST', 'stock', { kind: 'load', product_id: prod.id, qty: -5 })).status, 400, 'sürücüsüz götürmə olmaz');
  assert.equal((await load(0)).status, 400); assert.equal((await call(seller, 'POST', 'stock', { kind: 'load', product_id: prod.id, driver_id: drv.id, qty: -5 })).status, 403);
  await load(-(sold0 + 40)); assert.deepEqual(await wh(), [s0 - 40, sold0 + 40, sold0, 40]);
  const lc = await ok(admin, 'POST', 'customers', { name: 'Anbar Test', phone: '0557770099', address: 'Sınaq 2' });
  const sell = async qty => { const o = await ok(admin, 'POST', 'orders', { customer_id: lc.id, plan_date: today, driver_id: drv.id, items: [{ product_id: prod.id, qty }] }); await ok(admin, 'POST', `orders/${o.id}/complete`, { paid: 0, returned: 0 }); return o.id; };
  const so = await sell(30); assert.deepEqual(await wh(), [s0 - 40, sold0 + 40, sold0 + 30, 10], 'satış qalığı ikinci dəfə azaltmır');
  await load(4); assert.deepEqual(await wh(), [s0 - 36, sold0 + 36, sold0 + 30, 6], 'qaytarma');
  await sell(10); assert.deepEqual(await wh(), [s0 - 40, sold0 + 36, sold0 + 40, -4], 'yazılmamış 4 ədəd satışda çıxır');
  await ok(admin, 'PUT', `orders/${so}`, { status: 'cancelled' }); assert.deepEqual(await wh(), [s0 - 36, sold0 + 36, sold0 + 10, 26], 'ləğv');
  // Tarixçə: ad və ya telefonla bütün alışlar (ən yenisi əvvəl), tarix aralığı ilə daralır; tək aralıq da işləyir
  const hc = await ok(admin, 'POST', 'customers', { name: 'Tarixçə Alıcı', phone: '0557770123', address: 'Nərimanov, Sınaq 3' });
  const days = ['2025-02-03', '2025-11-20', today];
  for (const plan_date of days) await ok(admin, 'POST', 'orders', { customer_id: hc.id, plan_date, items: [{ product_id: prod.id, qty: 1 }] });
  const hist = async q => (await ok(admin, 'GET', 'orders?' + q)).filter(o => o.customer_id === hc.id).map(o => o.plan_date);
  assert.deepEqual(await hist('q=' + encodeURIComponent('tarixçə alıcı')), [...days].reverse()); assert.deepEqual(await hist('q=0557770123&from=&to='), [...days].reverse());
  assert.deepEqual(await hist('q=0557770123&from=2025-02-01&to=2025-11-20'), ['2025-11-20', '2025-02-03']); assert.deepEqual(await hist('from=2025-01-01&to=2025-12-01'), days.slice(0, 2));
  for (const bad of ['q=Tar&from=xx&to=2025-01-01', 'q=Tar&from=2025-01-01&to=xx', 'from=&to=']) assert.equal((await call(admin, 'GET', 'orders?' + bad)).status, 400, bad);
  assert((await ok(driver, 'GET', 'orders?q=a&from=2025-01-01&to=2099-01-01')).every(o => o.driver_id === drv.id), 'sürücü tarixçədə də yalnız öz sifarişlərini görür');
  // Avtomatik zona: satışda zona göndərilməyəndə kartdakı zona, əlavə ünvanda onun zonası götürülür
  const az = await ok(admin, 'POST', 'customers', { name: 'Avto Zona', phone: '0557770124', address: 'Nərimanov, Sınaq 4', addresses: [{ address: 'Yasamal, Sınaq 5' }] });
  const zoneOf = async x => (await ok(admin, 'GET', 'orders/' + (await ok(admin, 'POST', 'orders', { customer_id: az.id, plan_date: today, zone_id: null, items: [{ product_id: prod.id, qty: 1 }], ...x })).id)).zone_id;
  assert.equal(await zoneOf({}), zone.id); assert.equal(await zoneOf({ address_n: 1 }), boot.zones.find(z => z.name === 'Yasamal').id);
  // Əlavə nömrənin adı: nömrəyə bağlıdır, axtarışda tapılır, köhnə versiyanın (adsız) sorğusu onu silmir, artıq olmayan nömrənin adı saxlanmır
  const pn = await ok(admin, 'POST', 'customers', { name: 'İki Nömrəli', phone: '0557770125, 0557770126', phone_names: { '055 777 01 26': ' Aygün Qonşu ', '0500000000': 'Yad' }, address: 'Sınaq 6' });
  const names = async () => (await ok(admin, 'GET', 'customers/' + pn.id)).phone_names, base = { name: 'İki Nömrəli', address: 'Sınaq 6' };
  assert.deepEqual(await names(), { 994557770126: 'Aygün Qonşu' });
  assert.deepEqual((await ok(admin, 'GET', 'customers?q=' + encodeURIComponent('aygün qon'))).rows.map(r => r.id), [pn.id]);
  await ok(admin, 'POST', 'orders', { customer_id: pn.id, plan_date: today, items: [{ product_id: prod.id, qty: 1 }] });
  assert.equal((await ok(admin, 'GET', 'orders?q=' + encodeURIComponent('Aygün Qonşu')))[0].phone_names['994557770126'], 'Aygün Qonşu');
  await ok(admin, 'PUT', 'customers/' + pn.id, { ...base, phone: '0557770125, 0557770126' }); assert.deepEqual(await names(), { 994557770126: 'Aygün Qonşu' });
  const pm = await ok(admin, 'POST', 'customers', { name: 'İkinci Kart', phone: '0557770125, 0557770127', phone_names: { '0557770127': 'Rauf' } });
  await ok(admin, 'POST', `customers/${pn.id}/merge`, { from: pm.id }); assert.deepEqual(await names(), { 994557770126: 'Aygün Qonşu', 994557770127: 'Rauf' });
  await ok(admin, 'PUT', 'customers/' + pn.id, { ...base, phone: '0557770125', phone_names: {} }); assert.deepEqual(await names(), {});
  // Hesabat: tarix və saat aralığı; köhnə versiyanın (period=) sorğusu işləyir
  const rq = q => ok(admin, 'GET', 'reports?' + q), rc = await ok(admin, 'POST', 'customers', { name: 'Hesabat Alıcı', phone: '0557770130', address: 'Sınaq 7' });
  for (const plan_date of ['2022-03-05', '2022-03-20', '2022-07-01']) { const { id } = await ok(admin, 'POST', 'orders', { customer_id: rc.id, plan_date, items: [{ product_id: prod.id, qty: 1, unit_price: 5 }] }); await ok(admin, 'POST', `orders/${id}/complete`, { paid: 5, method: 'cash', returned: 0 }); }
  const mart = await rq('from=2022-03-01&to=2022-03-31'); assert.deepEqual([mart.orders, +mart.sales, mart.series.length, mart.by_month, +mart.series[4].sales, +mart.collected], [2, 10, 31, false, 5, 0]);
  const il = await rq('from=2022-01-01&to=2022-12-31'); assert.deepEqual([il.orders, il.by_month, il.series.map(x => +x.sales)], [3, true, [0, 0, 10, 0, 0, 0, 5, 0, 0, 0, 0, 0]]);
  // saatlı: bu gün çatdırılıb → keçmişdə planlansa da bu günün satışıdır
  const all = await rq(`from=${today}&to=${today}&t1=00:00`), noTime = await rq(`from=${today}&to=${today}`), [hh, mm] = new Date(Date.now() + 144e5).toISOString().slice(11, 16).split(':').map(Number), cut = hh * 60 + mm - 30;
  assert.equal(all.orders, (await rq(`from=${today}&to=${today}&t2=23:59`)).orders); assert(all.orders >= 3); assert.equal(all.collected, noTime.collected);
  if (cut > 0) { const at = `${String(cut / 60 | 0).padStart(2, '0')}:${String(cut % 60).padStart(2, '0')}`; const [x, y] = [await rq(`from=${today}&to=${today}&t2=${at}`), await rq(`from=${today}&to=${today}&t1=${at}`)]; assert.equal(x.orders + y.orders, all.orders); assert.equal(+x.collected + +y.collected, +all.collected); assert(y.orders >= 3); }
  for (const bad of ['from=2022-02-31&to=2022-03-01', "from=2022-03-01'&to=2022-03-02", 'from=2022-03-05&to=2022-03-01', 'from=2022-03-01&to=2022-03-01&t1=25:00', 'from=2022-03-01&to=2022-03-01&t1=18:00&t2=09:00']) assert.equal((await call(admin, 'GET', 'reports?' + bad)).status, 400, bad);
  for (const [k, n] of [['day', 1], ['week', 7], ['month', 30], ['year', 30]]) assert.equal((await rq('period=' + k)).series.length, n, k);
  console.log('BÜTÜN YOXLAMALAR KEÇDİ');
})().catch(e => { console.error('XƏTA:', e.message); process.exit(1); });
