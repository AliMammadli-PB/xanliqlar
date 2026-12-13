// Bir günün Wialon mesajlarından yol, səfər və dayanacaqları hesablayır. `node gps-day.js` özünü yoxlayır.
const R = 6371;
const km = (a, b) => { const r = x => x * Math.PI / 180, dy = r(b.y - a.y), dx = r(b.x - a.x);
  return 2 * R * Math.asin(Math.sqrt(Math.sin(dy / 2) ** 2 + Math.cos(r(a.y)) * Math.cos(r(b.y)) * Math.sin(dx / 2) ** 2)); };

// Sensor dəyəri: parametr "ad" və ya "ad:bit" (bit 1-dən sayılır); in1..in32 mesajın giriş bit maskasından
function sensorValue(param, msg) {
  if (!param || !msg) return null;
  const [name, bit] = String(param).split(':'), p = msg.p || {};
  let v = p[name];
  if (v == null && /^in\d+$/.test(name) && msg.i != null) v = (msg.i >> (+name.slice(2) - 1)) & 1;
  if (v == null) return null;
  return bit ? (Number(v) >> (+bit - 1)) & 1 : Number(v);
}

// msgs: [{t, pos:{y,x,s}, p, i}] · minStay: dayanacaq sayılan minimum müddət (san) · ignParam: alışdırma sensoru
function analyzeDay(msgs, { minStay = 300, minSpeed = 1, ignParam = null } = {}) {
  const pts = msgs.filter(m => m.pos && m.pos.y).sort((a, b) => a.t - b.t);
  const out = { km: 0, maxSpeed: 0, moveSec: 0, stopSec: 0, engineSec: 0, idleSec: 0, stops: [], trips: [], track: [], points: pts.length };
  if (!pts.length) return out;
  const still = m => m.pos.s <= minSpeed;
  // Dayanacaq: sürətsiz nöqtələr silsiləsi, növbəti hərəkətli nöqtəyədək (siqnal fasilələri də daxil)
  for (let i = 0; i < pts.length;) {
    if (!still(pts[i])) { i++; continue; }
    let j = i; while (j + 1 < pts.length && still(pts[j + 1])) j++;
    const to = pts[Math.min(j + 1, pts.length - 1)].t;
    if (to - pts[i].t >= minStay) out.stops.push({ from: pts[i].t, to, lat: pts[i].pos.y, lon: pts[i].pos.x, i, j });
    i = j + 1;
  }
  const inStop = t => out.stops.some(s => t >= s.from && t < s.to);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], dt = b.t - a.t;
    out.maxSpeed = Math.max(out.maxSpeed, b.pos.s);
    if (!(still(a) && still(b))) out.km += km(a.pos, b.pos); // dayanarkən GPS titrəməsi yola sayılmır
    if (ignParam && sensorValue(ignParam, a) && dt < 1800) { out.engineSec += dt; if (inStop(a.t)) out.idleSec += dt; }
  }
  // Səfərlər: dayanacaqlar arasındakı hissələr
  const edges = [pts[0].t, ...out.stops.flatMap(s => [s.from, s.to]), pts[pts.length - 1].t];
  for (let k = 0; k < edges.length; k += 2) {
    const from = edges[k], to = edges[k + 1], seg = pts.filter(p => p.t >= from && p.t <= to);
    let d = 0; for (let i = 1; i < seg.length; i++) d += km(seg[i - 1].pos, seg[i].pos);
    if (to - from >= 60 && d >= 0.1) out.trips.push({ from, to, km: +d.toFixed(1), maxSpeed: Math.max(...seg.map(p => p.pos.s)) });
  }
  out.stopSec = out.stops.reduce((n, s) => n + s.to - s.from, 0);
  out.moveSec = out.trips.reduce((n, t) => n + t.to - t.from, 0);
  out.km = +out.km.toFixed(1);
  for (const s of out.stops) { delete s.i; delete s.j; }
  const step = Math.ceil(pts.length / 800); // ponytail: iz ən çox 800 nöqtə, daha hamar lazım olsa RDP sadələşdirməsi
  out.track = pts.filter((_, i) => i % step === 0 || i === pts.length - 1).map(p => [+p.pos.y.toFixed(5), +p.pos.x.toFixed(5), p.t, p.pos.s]); // [enlik, uzunluq, vaxt, sürət]
  return out;
}
module.exports = { analyzeDay, sensorValue };

if (require.main === module) {
  const assert = require('assert');
  const P = (t, y, x, s, flag = 0) => ({ t, pos: { y, x, s }, p: { state_flag: flag } });
  // 10 dəq dayanıb (mühərrik işlək) → ~1.1 km gedir → 20 dəq dayanır (mühərrik sönülü)
  const msgs = [P(0, 40.4, 49.8, 0, 1), P(300, 40.4, 49.8, 0, 1), P(600, 40.4, 49.8, 30, 1), P(660, 40.405, 49.8, 40, 1), P(720, 40.41, 49.8, 0, 0), P(1920, 40.41, 49.8, 0, 0)];
  const d = analyzeDay(msgs, { ignParam: 'state_flag:1' });
  assert.equal(d.stops.length, 2); assert.equal(d.stops[0].to - d.stops[0].from, 600); assert.equal(d.stops[1].to - d.stops[1].from, 1200);
  assert.equal(d.trips.length, 1); assert(d.km > 1 && d.km < 1.3, 'km ' + d.km); assert.equal(d.maxSpeed, 40);
  assert.equal(d.engineSec, 720); assert.equal(d.idleSec, 600);
  assert.equal(sensorValue('state_flag:2', { p: { state_flag: 786434 } }), 1); assert.equal(sensorValue('in2', { p: {}, i: 2 }), 1); assert.equal(sensorValue('pwr_int', { p: { pwr_int: 13.9 } }), 13.9);
  assert.deepEqual(analyzeDay([]).stops, []);
  console.log('gps-day ok');
}
