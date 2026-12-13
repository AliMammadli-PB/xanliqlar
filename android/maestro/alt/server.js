// Maestro runScript: sınaq serverində "başqa cihaz" rolunu oynayır. Mühit: BASE, LOGIN, PW, ACTION (edit | order | call).
// call: LOGIN hesabından TO_LOGIN/TO_PW hesabına (cihazdakı istifadəçi) səsli zəng dəvəti göndərir.
var login = json(http.post(BASE + '/api/login', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: LOGIN, password: PW }) }).body);
var H = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + login.token };
if (ACTION === 'call') {
  var them = json(http.post(BASE + '/api/login', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: TO_LOGIN, password: TO_PW }) }).body);
  http.post(BASE + '/api/rtc/signal', { headers: H, body: JSON.stringify({ to: them.user.id, type: 'invite', data: { video: false },
    call: 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, function () { return Math.floor(Math.random() * 16).toString(16); }) }) });
}
var c = ACTION === 'call' ? null : json(http.get(BASE + '/api/customers?q=Elmira%20Yasamal', { headers: H }).body).rows[0];
if (ACTION === 'call') { /* yuxarıda göndərildi */ } else if (ACTION === 'edit') {
  var full = json(http.get(BASE + '/api/customers/' + c.id, { headers: H }).body);
  http.put(BASE + '/api/customers/' + c.id, { headers: H, body: JSON.stringify({ name: full.name, phone: full.phone, address: full.address, address_url: full.address_url || '',
    zone_id: full.zone_id, canister_count: full.canister_count, note: 'ofisdə dəyişdi ' + Date.now() }) });
} else {
  var boot = json(http.get(BASE + '/api/bootstrap', { headers: H }).body);
  var d = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
  http.post(BASE + '/api/orders', { headers: H, body: JSON.stringify({ customer_id: c.id, items: [{ product_id: boot.products[0].id, qty: 1 }], plan_date: d, note: 'real vaxt sınağı' }) });
}
output.done = true;
