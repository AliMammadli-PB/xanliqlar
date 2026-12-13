'use strict';
// Uçdan-uca yoxlama: işləyən serverə qarşı (boş test bazası). BASE, ADMIN_PASS mühit dəyişənləri.
const assert = require('assert');
const BASE = process.env.BASE || 'http://127.0.0.1:3046';
async function call(token, method, path, body) {
  const r = await fetch(`${BASE}/api/${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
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
  console.log('BÜTÜN YOXLAMALAR KEÇDİ');
})().catch(e => { console.error('XƏTA:', e.message); process.exit(1); });
