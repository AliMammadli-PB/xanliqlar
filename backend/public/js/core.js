'use strict';
// Xanlıqlar tətbiqi — admin panel (brauzer) və APK (WebView) eyni koddur.

// ── köməkçilər ──────────────────────────────────────────────────────────────
const $ = s => document.querySelector(s);
// Saytın admin panelinin içində (iframe) açılıb: öz menyusu gizlidir, bölməni panel seçir, giriş açarını panel verir
const EMBED = window.parent !== window && new URLSearchParams(location.search).has('embed');
if (EMBED) document.documentElement.classList.add('embed');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ic = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#${n}"/></svg>`;
const num = n => {
  const [a, b] = (Math.round((+n || 0) * 100) / 100).toFixed(2).split('.');
  return a.replace(/\B(?=(\d{3})+$)/g, ' ') + (b === '00' ? '' : '.' + b);
};
const m = n => num(n) + ' ₼';
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const pd = s => { const [y, mo, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, mo - 1, d); };
const addDays = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ymd(d); };
const today = () => ymd(new Date());
const DOW = ['Baz', 'B.e', 'Ç.a', 'Çər', 'C.a', 'Cüm', 'Şən'], MON = ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'İyn', 'İyl', 'Avq', 'Sen', 'Okt', 'Noy', 'Dek'];
const overviewDate = date => {
  const day = pd(date);
  const months = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avqust', 'sentyabr', 'oktyabr', 'noyabr', 'dekabr'];
  const weekdays = ['bazar', 'bazar ertəsi', 'çərşənbə axşamı', 'çərşənbə', 'cümə axşamı', 'cümə', 'şənbə'];
  return `${day.getDate()} ${months[day.getMonth()]}, ${weekdays[day.getDay()]}`;
};
const dlabel = s => { const d = pd(s); return `${d.getDate()} ${MON[d.getMonth()]}`; };
const tlabel = iso => { const d = new Date(iso); return `${d.getDate()} ${MON[d.getMonth()]} · ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const daysAgo = iso => iso ? Math.floor((Date.now() - new Date(iso)) / 864e5) : null;
// Adların əvvəlindəki müştəri kodu (rəqəm) baş hərflərə düşmür: "10 Rəşad Dizayner" → RD
const initials = n => { const w = String(n || '?').split(/\s+/).filter(Boolean), t = w.filter(x => !/^\d/.test(x)); return (t.length ? t : w).slice(0, 2).map(x => x[0]).join('').toLocaleUpperCase('az'); };
const uuid = () => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
};
// Telefon: bir neçə nömrə vergüllə saxlanır; göstəriləndə "+994 77 123 45 67"
const phones = s => String(s || '').split(',').map(x => x.trim()).filter(Boolean);
const intl = p => { const d = String(p || '').replace(/\D/g, ''); return d.length === 9 ? '994' + d : d.length === 10 && d[0] === '0' ? '994' + d.slice(1) : d; };
const ph = p => { const d = intl(p); return /^994\d{9}$/.test(d) ? `+994 ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}` : String(p || ''); };
const phs = s => phones(s).map(ph).join(', ');
// Ünvan → Waze. Waze keçidi olduğu kimi açılır; keçiddə və ya ünvanda koordinat varsa (40.38,49.80 · 40°23'17.4"N 49°48'12.3"E)
// Waze həmin nöqtəyə yol göstərir; yoxdursa keçidin özü, o da yoxdursa ünvan mətni ilə Waze axtarışı.
// Waze ul/h<geohash> keçidi — koordinat linkin özündədir
const geohash = h => { const B = '0123456789bcdefghjkmnpqrstuvwxyz', r = [[-90, 90], [-180, 180]]; let even = 1;
  for (const ch of h) { const v = B.indexOf(ch); if (v < 0) return null; for (let bit = 4; bit >= 0; bit--) { const x = r[even], mid = (x[0] + x[1]) / 2; x[(v >> bit) & 1 ? 0 : 1] = mid; even ^= 1; } }
  return [(r[0][0] + r[0][1]) / 2, (r[1][0] + r[1][1]) / 2]; };
const coords = s => {
  const w = /waze\.com\/ul\/h([0-9a-z]{5,})/i.exec(String(s || '')); if (w) return geohash(w[1].toLowerCase());
  try { s = decodeURIComponent(String(s || '')); } catch { s = String(s || ''); }
  let m = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(s) || /(-?\d{1,2}\.\d{3,})\s*[,\s]\s*(-?\d{1,3}\.\d{3,})/.exec(s);
  if (m) return [+m[1], +m[2]];
  m = /(\d{1,2})°\s*(\d{1,2})['′’]\s*([\d.]+)["″”]?\s*N[\s,]*(\d{1,3})°\s*(\d{1,2})['′’]\s*([\d.]+)["″”]?\s*E/i.exec(s);
  return m ? [+m[1] + m[2] / 60 + m[3] / 3600, +m[4] + m[5] / 60 + m[6] / 3600] : null;
};
const mapUrl = c => {
  const u = c.address_url || '';
  if (/waze\.com/i.test(u)) return u;
  const ll = coords(u) || coords(c.address);
  if (ll) return `https://waze.com/ul?ll=${ll[0].toFixed(6)},${ll[1].toFixed(6)}&navigate=yes`;
  return u || `https://waze.com/ul?q=${encodeURIComponent(c.address || '')}&navigate=yes`;
};
const store = (k, v) => { try { localStorage[k] = JSON.stringify(v); } catch { /* yaddaş dolub — keşsiz davam */ } };
const load = (k, d) => { try { return JSON.parse(localStorage[k]) ?? d; } catch { return d; } };

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200);
}
// Toxunuş əks-səsi: APK-da sistem haptikası (icazə tələb etmir), brauzerdə vibrasiya. 0 — toxunuş, 1 — uğur, 2 — xəbərdarlıq
const haptic = (kind = 0) => { try { window.XanApp?.haptic ? XanApp.haptic(kind) : navigator.vibrate?.(kind ? [12, 40, 18] : 8); } catch { /* dəstəklənmir */ } };
// Şəkilli ikonlar (yaşıl-krem dəst). Adı olmayan yerdə xətt ikonu qalır.
const ART = {
  dash: 'overview', orders: 'orders', customers: 'customers', more: 'more', order: 'orders', newOrder: 'orders',
  customer: 'customers', pick: 'customers', custForm: 'customers', calls: 'headset', followups: 'headset', siteContent: 'overview', route: 'route', cmap: 'map', due: 'headset', dayend: 'wallet', audit: 'staff', dupes: 'customers', requests: 'orders', debts: 'debt',
  cash: 'wallet', expense: 'wallet', pay: 'wallet', reports: 'overview', gps: 'map', unit: 'route',
  stock: 'bottle', stockForm: 'bottle', talk: 'video', staff: 'staff', staffForm: 'staff', zones: 'zones', products: 'bottle', productForm: 'bottle', settings: 'settings',
};
const art = (name, fallback) => name
  ? `<img class="art art-${name}" src="art/r105/${name}.webp" alt="" width="40" height="40" draggable="false">`
  : ic(fallback, 'sm');
// Tema: sistem / açıq / tünd (Ayarlar-dan dəyişir)
const THEME = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const pref = load('theme', 'system'), dark = !EMBED && (pref === 'dark' || (pref === 'system' && THEME.matches));
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]').content = dark ? '#121517' : '#f6f4ef';
  try { window.XanApp?.theme?.(dark ? 1 : 0); } catch { /* köhnə qabıq */ }
  dispatchEvent(new Event('xan-theme'));
}
THEME.addEventListener('change', applyTheme); applyTheme();
// Şaquli dartma: barmağı 1:1 izləyir (--y), buraxanda yer və sürətə görə qərar verilir
function dragY(handle, target, { min = () => 0, max, start = () => 0, end }) {
  handle.addEventListener('pointerdown', e => {
    const y0 = e.clientY, base = start(); let y = base, t = e.timeStamp, v = 0;
    handle.setPointerCapture(e.pointerId); target.classList.add('drag');
    const move = ev => { const ny = Math.min(max(), Math.max(min(), base + ev.clientY - y0)); v = (ny - y) / Math.max(1, ev.timeStamp - t); y = ny; t = ev.timeStamp; target.style.setProperty('--y', y + 'px'); };
    const up = () => { ['pointermove', 'pointerup', 'pointercancel'].forEach((n, i) => handle.removeEventListener(n, i ? up : move)); target.classList.remove('drag'); end(y, v); };
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
  });
}
// Alt vərəq (bildiriş, təsdiq, ad daxil etmə). Aşağı dartmaq, fon və "geri" bağlayır.
function sheet(html, onClose) {
  const d = document.createElement('dialog');
  d.className = 'sheet'; d.innerHTML = '<div class="grab"></div>' + html;
  d.shut = result => {
    if (d.classList.contains('closing')) return;
    d.classList.add('closing'); d.style.removeProperty('--y');
    const done = () => { if (d.isConnected) { d.close(); d.remove(); } onClose?.(result); };
    matchMedia('(prefers-reduced-motion: reduce)').matches ? done() : setTimeout(done, 220);
  };
  d.addEventListener('cancel', e => { e.preventDefault(); d.shut(); });
  d.addEventListener('click', e => { const r = d.getBoundingClientRect(); if (e.target === d && (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right)) d.shut(); });
  dragY(d.querySelector('.grab'), d, { max: () => d.offsetHeight, end: (y, v) => (y > d.offsetHeight * .3 || v > .5) ? d.shut() : d.style.setProperty('--y', '0px') });
  d.tabIndex = -1; document.body.append(d); d.showModal(); d.focus(); // fokus vərəqin özündə: ilk sətirdə çərçivə görünməsin
  return d;
}
const ask = (title, msg = '', ok = 'Bəli', danger = false) => new Promise(res => {
  const d = sheet(`<h2>${esc(title)}</h2>${msg ? `<p class="msg">${esc(msg)}</p>` : ''}<div class="row2" style="margin-top:14px"><button class="btn ghost" data-r="0">Ləğv et</button><button class="btn ${danger ? 'danger' : 'primary'}" data-r="1">${esc(ok)}</button></div>`, r => res(!!r));
  d.addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b) d.shut(b.dataset.r === '1'); });
});
// Seçim menyusu: opts — [{ id, name, sub?, icon?, danger? }]; seçilənin id-si qayıdır (bağlananda undefined)
const choose = (title, opts, current) => new Promise(res => {
  const d = sheet(`<h2>${esc(title)}</h2><div class="menu">${opts.map((o, i) => `<button type="button" data-i="${i}" class="${String(o.id) === String(current ?? '\0') ? 'on' : ''}${o.danger ? ' danger' : ''}">${o.icon ? ic(o.icon) : ''}<span>${esc(o.name)}${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</span>${ic('check', 'tick')}</button>`).join('')}</div>`, r => res(r));
  d.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) d.shut(opts[b.dataset.i].id); });
});
// Müştəriyə zəng: hər nömrə üçün adi zəng və ya WhatsApp
async function callMenu(phone) {
  const list = phones(phone);
  if (!list.length) return toast('Telefon nömrəsi yoxdur');
  const v = await choose('Zəng', list.flatMap(p => { const d = intl(p), az = /^994\d{9}$/.test(d); return [
    { id: 'tel:' + (az ? '+' + d : p), name: 'Adi zəng', sub: ph(p), icon: 'phone' },
    ...(d.length >= 11 ? [{ id: 'https://wa.me/' + d, name: 'WhatsApp', sub: ph(p), icon: 'chat' }] : [])]; }));
  if (v) Object.assign(document.createElement('a'), { href: v, target: v.startsWith('tel:') ? '' : '_blank', rel: 'noopener' }).click();
}
const askText = (title, value = '', label = 'Ad', attrs = '') => new Promise(res => {
  const d = sheet(`<h2>${esc(title)}</h2><form>${field('pin', label, inp('ask-text', value, 'required autocomplete="off" ' + attrs))}<div class="row2" style="margin-top:14px"><button type="button" class="btn ghost" data-r="0">Ləğv et</button><button class="btn primary">Saxla</button></div></form>`, r => res(r || null));
  d.querySelector('form').onsubmit = e => { e.preventDefault(); d.shut(d.querySelector('input').value.trim()); };
  d.addEventListener('click', e => { if (e.target.closest('[data-r]')) d.shut(); });
  d.querySelector('input').select();
});

// ── vəziyyət ────────────────────────────────────────────────────────────────
// token, boot, outbox və done başlanğıcda yerli bazadan yüklənir (db.js, main.js); uid — bu cihazda son giriş edən hesab
const S = { token: '', uid: EMBED ? '' : load('uid', ''), boot: null, tab: null, stack: [], outbox: [], done: {} };
const U = () => S.boot.user, P = () => S.boot.user.perms;
const zn = id => (S.boot.zones.find(z => z.id === +id) || {}).name || 'Zonasız';
const zoneIds = x => x?.zone_ids?.length ? x.zone_ids : x?.zone_id ? [x.zone_id] : []; // sürücünün bir neçə zonası ola bilər
const zns = x => zoneIds(x).map(zn).join(', ') || 'Zonasız';
// Qiymət: bu sifarişdə yazılan → müştərinin xüsusi qiyməti → məhsulun qiyməti
const priceOf = (p, c, over) => +(over?.[p.id] ?? c?.prices?.[p.id] ?? p.price);
const askPrice = async (p, cur) => { const r = await askText(`${p.name} — qiymət`, cur, 'Qiymət (₼)', 'inputmode="decimal"'); if (r === undefined) return; const n = parseFloat(String(r).replace(',', '.')); if (n >= 0) return n; toast('Qiymət səhvdir'); };
const priceBtn = id => P().prices ? `<button type="button" class="tag" data-act="price" data-arg="${id}" style="border:0;font:inherit;margin-right:8px">qiymət</button>` : '';
const myZones = () => U().role === 'driver' ? zoneIds(U()) : [];
const ROLE = { boss: 'Boss', super: 'Super admin', seller: 'Satıcı', driver: 'Sürücü', warehouse: 'Anbardar' };
// İşçi hesabları: boss hamını (super admin daxil) idarə edir və silir; super admin yalnız satıcı, sürücü və anbardarı
const staffRight = s => ['seller', 'driver', 'warehouse'].includes(s.role) || (U().role === 'boss' && s.role === 'super');
const PERM_LABEL = { prices: 'Satışda qiyməti dəyişmək', customers: 'Müştəriləri görmək', customers_edit: 'Müştəri yaratmaq / dəyişmək', orders: 'Bütün sifarişlər (yarat, təyin et)', deliver: 'Çatdırma (öz sifarişləri)', payments: 'Ödəniş almaq', calls: 'Zəng mərkəzi', debts: 'Borclar', reports: 'İcmal və hesabatlar', gps: 'Canlı xəritə', stock: 'Anbar' };
const ROLE_DEFAULTS = { seller: ['customers', 'customers_edit', 'orders', 'payments', 'calls', 'debts', 'gps'], driver: ['customers', 'deliver', 'payments', 'debts', 'gps'] };
