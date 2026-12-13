'use strict';
// Xanlıqlar tətbiqi — admin panel (brauzer) və APK (WebView) eyni koddur.

// ── köməkçilər ──────────────────────────────────────────────────────────────
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ic = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#${n}"/></svg>`;
const ART = {
  dash: 'overview', noticeOrder: 'orders', orders: 'orders', customers: 'customers', more: 'more', order: 'orders', newOrder: 'orders',
  customer: 'customers', pick: 'customers', custForm: 'customers', calls: 'headset', debts: 'debt',
  cash: 'wallet', expense: 'wallet', pay: 'wallet', reports: 'overview', gps: 'map', unit: 'route',
  talk: 'video', staff: 'staff', staffForm: 'staff', zones: 'zones', products: 'bottle', productForm: 'bottle', settings: 'settings',
};
const art = (name, fallback) => name
  ? `<img class="art art-${name}" src="art/r105/${name}.webp" alt="" width="40" height="40" draggable="false">`
  : ic(fallback, 'sm');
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
const initials = n => String(n || '?').split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toLocaleUpperCase('az');
const uuid = () => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
};
const mapUrl = c => c.address_url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.address || '')}`;
const store = (k, v) => { try { localStorage[k] = JSON.stringify(v); } catch { /* yaddaş dolub — keşsiz davam */ } };
const load = (k, d) => { try { return JSON.parse(localStorage[k]) ?? d; } catch { return d; } };

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200);
}

// ── vəziyyət ────────────────────────────────────────────────────────────────
const S = { token: localStorage.token || '', boot: load('boot', null), tab: null, stack: [], outbox: load('outbox', []), done: load('done', {}) };
const U = () => S.boot.user, P = () => S.boot.user.perms;
const zn = id => (S.boot.zones.find(z => z.id === +id) || {}).name || 'Zonasız';
const ROLE = { super: 'Super admin', seller: 'Satıcı', driver: 'Sürücü' };
const PERM_LABEL = { customers: 'Müştəriləri görmək', customers_edit: 'Müştəri yaratmaq / dəyişmək', orders: 'Bütün sifarişlər (yarat, təyin et)', deliver: 'Çatdırma (öz sifarişləri)', payments: 'Ödəniş almaq', calls: 'Zəng mərkəzi', debts: 'Borclar', reports: 'İcmal və hesabatlar', gps: 'Canlı xəritə' };
const ROLE_DEFAULTS = { seller: ['customers', 'customers_edit', 'orders', 'payments', 'calls', 'debts', 'gps'], driver: ['customers', 'deliver', 'payments', 'debts', 'gps'] };

// ── API + offline növbə ─────────────────────────────────────────────────────
async function http(method, path, body, raw) {
  const token = S.token;
  const headers = token ? { Authorization: 'Bearer ' + token } : {};
  if (!raw && body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch('api/' + path, { method, headers, body: raw ? body : body === undefined ? undefined : JSON.stringify(body) });
  if (r.headers.get('content-type')?.startsWith('text/csv')) return r.blob();
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(data.error || 'Xəta baş verdi'); e.status = r.status;
    if (r.status === 401 && token && token === S.token && path !== 'login') { logoutLocal(); }
    throw e;
  }
  return data;
}
const isNet = e => e instanceof TypeError; // fetch şəbəkə xətası
// cache=true: cavab saxlanır, internet olmayanda son saxlanmış göstərilir
async function get(path, cache = false) {
  try {
    const d = await http('GET', path);
    if (cache) store('c:' + path, d);
    return d;
  } catch (e) {
    const c = cache && isNet(e) ? load('c:' + path, null) : null;
    if (c) { toast('İnternet yoxdur — son saxlanmış məlumat'); return c; }
    throw e;
  }
}
// queue=true: internet yoxdursa növbəyə yazılır, qoşulanda göndərilir (client_uuid təkrarın qarşısını alır)
async function send(method, path, body, queue = false) {
  try { return await http(method, path, body); } catch (e) {
    if (!queue || !isNet(e)) throw e;
    S.outbox.push({ method, path, body }); store('outbox', S.outbox);
    toast('İnternet yoxdur — yadda saxlandı, qoşulanda göndəriləcək');
    return { queued: true };
  }
}
async function flush() {
  if (S.flushing || !S.outbox.length || !S.token) return;
  S.flushing = true;
  try {
    while (S.outbox.length) {
      const it = S.outbox[0];
      try { await http(it.method, it.path, it.body); } catch (e) {
        if (isNet(e) || e.status === 401 || e.status >= 500) break;   // sonra yenidən cəhd; məlumat itmir
        toast('Göndərilmədi: ' + e.message);                           // server rədd etdi (4xx) → növbədən çıxır
      }
      S.outbox.shift(); store('outbox', S.outbox);
    }
    if (!S.outbox.length) { S.done = {}; store('done', S.done); }
  } finally { S.flushing = false; }
}
function logoutLocal() {
  S.token = ''; localStorage.removeItem('token'); // növbə (outbox) silinmir
  S.stack = []; resetNotices(); views.login();
}

// ── naviqasiya ──────────────────────────────────────────────────────────────
let acts = {}, timer = null, renderVersion = 0;
const views = {};
function currentView() { return S.stack[S.stack.length - 1] || { name: S.tab }; }
function render() {
  clearInterval(timer); timer = null;
  const v = currentView(), version = ++renderVersion;
  const current = () => version === renderVersion && Boolean(S.token);
  (async () => {
    if (current()) await views[v.name](v.arg, current);
  })().catch(e => {
    if (!current()) return;
    const body = $('#app .body');
    if (!body) return;
    if (body.getAttribute('aria-busy') === 'true') body.querySelector('.empty')?.remove();
    body.setAttribute('aria-busy', 'false');
    body.insertAdjacentHTML('afterbegin', `<div class="empty" role="status">${esc(e.message)}</div>`);
  });
}
function go(name, arg) { S.stack.push({ name, arg }); history.pushState({}, ''); render(); }
window.xanCloseOverlay = () => {
  if ($('#notice-dialog')?.open) { closeNotices(); return true; }
  if (!document.querySelector('.mapframe.full')) return false;
  GV.map?.exitFull?.(); UV.map?.exitFull?.();
  return true;
};
function back() { if (!window.xanCloseOverlay() && S.stack.length) history.back(); }
function setTab(name) { S.tab = name; S.stack = []; render(); }
addEventListener('popstate', () => { S.stack.pop(); if (S.token && S.boot) render(); });
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = acts[el.dataset.act];
  if (fn) Promise.resolve(fn(el.dataset.arg, el)).catch(err => toast(err.message));
});

document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const el = e.target.closest('[data-act][role="button"]');
  if (!el || e.target !== el || el.matches('button, a[href], input')) return;
  e.preventDefault(); el.click();
});
function focusActions(container) {
  container?.querySelectorAll('[data-act]:not([tabindex])').forEach(el => {
    if (el.matches('button, a[href], input, select, textarea') || el.querySelector('button, a[href], input, select, textarea')) return;
    el.tabIndex = 0; el.setAttribute('role', 'button');
  });
}

function tabs() {
  const p = P(), t = [];
  if (p.reports) t.push(['dash', 'İcmal', 'home']);
  if (p.orders || p.deliver) t.push(['orders', 'Sifarişlər', p.reports ? 'box' : 'home']);
  if (p.customers) t.push(['customers', 'Müştərilər', 'user']);
  if (p.calls && !p.reports) t.push(['calls', 'Zəng', 'phone']);
  if (p.deliver && !p.orders) t.push(['cash', 'Kassa', 'wallet']);
  return [...t.slice(0, 4), ['more', 'Daha çox', 'menu']];
}
// Səhifə çərçivəsi. Kök tablarda alt naviqasiya, alt səhifələrdə "geri".
function page({ title, body, foot = '', fab = '', a = {}, pending = false }) {
  const sub = S.stack.length > 0, view = currentView();
  const root = $('#app'), key = `${view.name}:${typeof view.arg === 'object' ? view.arg?.id ?? '' : view.arg ?? ''}`;
  const changed = root.dataset.page !== key || root.dataset.pending === 'true';
  const scroll = !pending && !changed ? (root.querySelector('.body')?.scrollTop || 0) : 0;
  root.dataset.page = key;
  root.dataset.pending = String(pending);
  const sync = S.outbox.length
    ? `<button class="sync" data-act="sync" aria-label="${S.outbox.length} göndərilməmiş əməliyyat">${ic('rotate', 'sm')}${S.outbox.length}</button>` : '';
  root.innerHTML = `
    <header class="topbar">
      <div class="brand">${sub ? `<button class="iconbtn back-button" data-act="back" aria-label="Geri">${ic('back')}</button>`
        : '<span class="mark"><img src="logo.png" alt="" width="34" height="32"></span>'}<span class="wm">Xanlıqlar</span></div>
      <div class="topbar-actions">${sync}<button class="iconbtn notice-toggle" id="notice-toggle" data-act="notices" aria-label="Bildirişlər" aria-haspopup="dialog">
        ${ic('bell')}<span class="notice-count" id="notice-count" aria-hidden="true" hidden></span>
      </button></div>
    </header>
    <main class="body${changed && !pending ? ' page-enter' : ''}" aria-labelledby="screen-title" aria-busy="${pending}">
      <div class="screen-head">${view.name !== 'dash' ? `<span class="screen-art">${art(ART[view.name], 'home')}</span>` : ''}<h1 id="screen-title">${title}</h1>${fab ? `<div class="screen-actions">${fab}</div>` : ''}</div>
      ${body}
    </main>
    ${foot ? `<div class="foot">${foot}</div>` : ''}
    ${sub ? '' : `<nav class="nav" aria-label="Əsas menyu">${tabs().map(([id, label, icon]) => `<button type="button" data-act="tab" data-arg="${id}" ${S.tab === id ? 'class="on" aria-current="page"' : ''}><span class="nav-icon">${art(ART[id], icon)}</span><span>${label}</span></button>`).join('')}</nav>`}`;
  acts = { back, tab: setTab, notices: showNotices, sync: async () => { await flush(); render(); toast(S.outbox.length ? 'Hələ internet yoxdur' : 'Hamısı göndərildi'); }, ...a };
  if (scroll) root.querySelector('.body').scrollTop = scroll;
  focusActions(root);
  paintNotices();
}
const loading = title => page({ title, pending: true, body: '<div class="empty" role="status">Yüklənir…</div>' });
const field = (icon, label, inner, extra = '', cls = '') => `<label class="field ${cls}"><span class="ic">${ic(icon, 'sm')}</span><div class="t"><small>${label}</small>${inner}</div>${extra}</label>`;
const inp = (id, val = '', attrs = '') => `<input id="${id}" value="${esc(val)}" ${attrs}>`;
const sel = (id, opts, val, first) => `<select id="${id}">${first != null ? `<option value="">${first}</option>` : ''}${opts.map(o => `<option value="${esc(o.id)}" ${String(o.id) === String(val ?? '') ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>`;
const val = id => $('#' + id).value.trim();
const chev = ic('chev', 'sm').replace('class="i sm"', 'class="i sm" style="color:var(--faint)"');
const zonesActive = () => S.boot.zones.filter(z => z.active);
const lrow = (av, title, sub, right, act, arg, avStyle = '') => `<div class="lrow" ${act ? `data-act="${act}" data-arg="${esc(arg)}"` : ''}><span class="av" style="${avStyle}">${av}</span><div class="mn"><b>${esc(title)}</b><small>${esc(sub)}</small></div>${right}</div>`;
async function busy(el, fn) { el.disabled = true; try { await fn(); } finally { el.disabled = false; } }

// ── bildirişlər ─────────────────────────────────────────────────────────────
const notices = { owner: '', items: [], read: new Set(), loaded: false, error: '', inflight: null };

function resetNotices() {
  $('#notice-dialog')?.remove();
  Object.assign(notices, { owner: '', items: [], read: new Set(), loaded: false, error: '', inflight: null });
}

function noticeItems() {
  const items = [...notices.items], release = S.boot?.release, app = shell();
  if (release?.version && (!app || release.versionCode > app.code)) {
    items.unshift({ key: 'release:' + release.versionCode, kind: 'release', label: 'Android ' + release.version + ' hazırdır',
      detail: 'Tətbiqi yenilə', at: release.publishedAt });
  }
  if (S.outbox.length) items.unshift({ key: 'queue:' + S.outbox.length, kind: 'queue',
    label: S.outbox.length + ' əməliyyat göndərilməyi gözləyir', detail: 'Sinxronizasiyanı yoxla' });
  return items;
}

function paintNotices() {
  const items = noticeItems(), count = items.filter(item => !notices.read.has(item.key)).length;
  const bell = $('#notice-toggle'), badge = $('#notice-count');
  if (bell && badge) {
    bell.setAttribute('aria-label', count ? 'Bildirişlər, ' + count + ' oxunmamış' : 'Bildirişlər');
    badge.hidden = !count;
    badge.textContent = count > 9 ? '9+' : String(count);
  }
  const list = $('#notice-list');
  if (!list) return;
  const active = document.activeElement?.dataset.noticeKey;
  const icon = { order: 'orders', missed: 'phone', release: 'settings', queue: 'wallet' };
  list.innerHTML = items.length ? items.map(item => `
    <button type="button" class="notice-row${notices.read.has(item.key) ? '' : ' unread'}" data-notice-key="${esc(item.key)}">
      <span class="notice-art">${art(icon[item.kind], 'bell')}</span>
      <span class="notice-copy"><strong>${esc(item.label)}</strong><small>${esc(item.detail)}${item.at ? ' · ' + esc(tlabel(item.at)) : ''}</small></span>
      ${ic('forward', 'sm')}
    </button>`).join('') : `<p class="notice-empty">${esc(notices.error || (notices.loaded ? 'Hələ bildiriş yoxdur.' : 'Bildirişlər yüklənir…'))}</p>`;
  $('#notice-mark').hidden = !count;
  if (active) [...list.children].find(child => child.dataset.noticeKey === active)?.focus();
}

function readNotices(keys) {
  keys.forEach(key => notices.read.add(key));
  store('notice-read:' + notices.owner, [...notices.read].slice(-160));
  paintNotices();
}

async function syncNotices() {
  if (!S.token || !S.boot?.user || notices.inflight) return;
  const token = S.token, owner = U().id;
  if (notices.owner !== owner) {
    notices.owner = owner; notices.read = new Set(load('notice-read:' + owner, []));
  }
  const request = http('GET', 'notifications');
  notices.inflight = request;
  try {
    const { items, release } = await request;
    if (token !== S.token) return;
    const known = new Set(notices.items.map(item => item.key));
    const fresh = items.find(item => !known.has(item.key) && !notices.read.has(item.key));
    if (notices.loaded && fresh && !document.hidden && !$('#notice-dialog')?.open) toast(fresh.label);
    notices.items = items; notices.loaded = true; notices.error = '';
    S.boot.release = release;
    paintNotices();
  } catch (e) {
    if (token !== S.token) return;
    notices.error = isNet(e) ? 'Bildirişlər üçün internet bağlantısı lazımdır.' : 'Bildirişlər yüklənmədi.';
    paintNotices();
  } finally {
    if (notices.inflight === request) notices.inflight = null;
  }
}

function closeNotices(after) {
  const dialog = $('#notice-dialog');
  if (!dialog?.open || dialog.classList.contains('closing')) return false;
  dialog.classList.add('closing');
  const finish = () => {
    if (!dialog.isConnected) return;
    dialog.close(); dialog.remove(); $('#notice-toggle')?.focus();
    after?.();
  };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) finish();
  else setTimeout(finish, 155);
  return true;
}

function openNotice(item) {
  readNotices([item.key]);
  closeNotices(() => {
    if (item.kind === 'order') go('noticeOrder', item.id);
    else if (item.kind === 'missed') go('talk');
    else if (item.kind === 'release') go('settings');
    else flush().then(() => { render(); toast(S.outbox.length ? 'Göndərilməmiş əməliyyatlar var' : 'Hamısı göndərildi'); });
  });
}

function showNotices() {
  if ($('#notice-dialog')?.open) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'notice-dialog'; dialog.className = 'notice-dialog'; dialog.setAttribute('aria-labelledby', 'notice-title');
  dialog.innerHTML = `<div class="notice-head"><h2 id="notice-title">Bildirişlər</h2>
      <button class="iconbtn notice-close" type="button" data-notice-control="close" aria-label="Bağla" autofocus>${ic('close')}</button>
    </div><div id="notice-list" class="notice-list"></div>
    <button class="notice-mark" id="notice-mark" type="button" data-notice-control="read" hidden>Hamısını oxunmuş et</button>`;
  dialog.addEventListener('cancel', e => { e.preventDefault(); closeNotices(); });
  dialog.addEventListener('click', e => {
    if (e.target.closest('[data-notice-control="close"]')) return closeNotices();
    if (e.target.closest('[data-notice-control="read"]')) return readNotices(noticeItems().map(item => item.key));
    const key = e.target.closest('[data-notice-key]')?.dataset.noticeKey;
    const item = noticeItems().find(row => row.key === key);
    if (item) return openNotice(item);
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeNotices();
  });
  document.body.append(dialog);
  paintNotices();
  dialog.showModal();
  syncNotices();
}

// ── giriş ───────────────────────────────────────────────────────────────────
views.login = () => {
  renderVersion++;
  delete $('#app').dataset.page;
  delete $('#app').dataset.pending;
  $('#app').innerHTML = `
    <form class="login" id="lf">
      <img src="logo.png" alt="Qazax Xanlıqlar" width="132" height="121" style="display:block;margin:0 auto 6px">
      <h1>Hesabınıza daxil olun</h1>
      <label class="inp">${ic('at', 'sm')}<input id="login" aria-label="Login" placeholder="Login" autocomplete="username" autocapitalize="none" required></label>
      <label class="inp">${ic('lock', 'sm')}<input id="password" aria-label="Parol" type="password" placeholder="Parol" autocomplete="current-password" required></label>
      <div class="err" id="err" role="status"></div>
      <button class="btn primary" id="lb">Daxil ol</button>
      <div class="roleflags"><span class="rf">${art('transit', 'truck')}Sürücü</span><span class="rf">${art('customers', 'user')}Satıcı</span><span class="rf">${art('staff', 'shield')}Super admin</span></div>
    </form>`;
  $('#lf').onsubmit = async e => {
    e.preventDefault();
    await busy($('#lb'), async () => {
      try {
        const r = await http('POST', 'login', { login: val('login'), password: $('#password').value });
        S.token = r.token; localStorage.token = r.token;
        await start();
      } catch (err) { $('#err').textContent = isNet(err) ? 'İnternet bağlantısı yoxdur' : err.message; }
    });
  };
};

// ── sifarişlər ──────────────────────────────────────────────────────────────
const OV = { day: today(), status: 'pending', driver: '', zone: '', rows: [] };
const ostatus = o => S.done[o.id] && o.status === 'pending' ? 'completed' : o.status;
const itemsText = o => (o.items || []).map(i => `${i.name} × ${i.qty}`).join(', ');
const BADGE = { pending: '<span class="badge wait">Gözləyir</span>', completed: `<span class="badge done">Çatdı</span>`, cancelled: '<span class="badge cancel">Ləğv</span>' };
const orderCard = o => `
  <div class="card order" data-act="order" data-arg="${o.id}">
    <div class="top"><div><div class="who">${esc(o.customer_name)} <span class="id num">· ${o.id}</span></div>
      <div class="prod">${ic('drop', 'sm').replace('class="i sm"', 'class="i sm" style="color:var(--green)"')}${esc(itemsText(o))} · <b class="num">${m(o.total_amount)}</b></div></div>${BADGE[ostatus(o)]}</div>
    <div class="route"><div class="stop"><span class="mk"></span>${esc(o.address || 'Ünvan yoxdur')}</div>
      ${P().orders ? `<div class="stop" style="color:var(--muted);font-size:12px"><span class="mk" style="border-color:var(--line)"></span>${esc(o.driver_name || 'Sürücü təyin edilməyib')} · ${esc(zn(o.zone_id))}</div>` : ''}</div>
  </div>`;
views.orders = async (_, current) => {
  const d = pd(OV.day), mon = addDays(OV.day, -((d.getDay() + 6) % 7)), sun = addDays(mon, 6);
  if (!$('#app .days')) loading('Sifarişlər');
  const rows = await get(`orders?from=${mon}&to=${sun}${OV.driver ? '&driver=' + OV.driver : ''}${OV.zone ? '&zone=' + OV.zone : ''}`, true);
  if (!current()) return;
  OV.rows = rows;
  paintOrderWeek(mon, sun);
};

function paintOrderWeek(mon, sun) {
  const live = OV.rows.filter(o => ostatus(o) !== 'cancelled');
  const dayRows = OV.rows.filter(o => o.plan_date === OV.day);
  const cnt = st => dayRows.filter(o => ostatus(o) === st).length;
  const shown = dayRows.filter(o => ostatus(o) === OV.status);
  const dayLive = dayRows.filter(o => ostatus(o) !== 'cancelled');
  page({
    title: 'Sifarişlər',
    body: `
      <div class="card hello"><span class="ava">${U().role === 'driver' ? art('transit', 'truck') : art('customers', 'user')}</span>
        <div><b>Salam, ${esc(U().name)}</b><div class="sub">${esc(ROLE[U().role])}${U().zone_id ? ' · ' + esc(zn(U().zone_id)) : ''} · <b class="num" style="color:var(--green-ink)">${live.filter(o => o.plan_date === today()).length}</b> sifariş bu gün</div></div></div>
      <div class="sec order-week"><h2>Həftəlik plan</h2><div class="weeknav"><button data-act="week" data-arg="-7" aria-label="Əvvəlki həftə">‹</button><span>${pd(mon).getMonth() === pd(sun).getMonth() ? pd(mon).getDate() + '–' + dlabel(sun) : dlabel(mon) + ' – ' + dlabel(sun)}</span><button data-act="week" data-arg="7" aria-label="Növbəti həftə">›</button></div></div>
      <div class="days">${[0, 1, 2, 3, 4, 5, 6].map(i => { const day = addDays(mon, i); return `<button type="button" class="day ${day === OV.day ? 'on' : ''}" data-act="day" data-arg="${day}" aria-pressed="${day === OV.day}" aria-label="${overviewDate(day)}"><small>${DOW[pd(day).getDay()]}</small><span class="d num">${pd(day).getDate()}</span><span class="n num">${live.filter(o => o.plan_date === day).length}</span></button>`; }).join('')}</div>
      <div class="tiles">
        <div class="tile"><div class="lbl">${ic('box', 'sm')}Çatdırılan</div><div class="v num">${cnt('completed')}<span class="c">/${dayLive.length}</span></div></div>
        <div class="tile"><div class="lbl">${ic('wallet', 'sm')}Yığılan</div><div class="v num">${num(dayRows.reduce((s, o) => s + o.paid, 0))} <span class="c">₼</span></div></div>
      </div>
      ${P().orders ? `<div class="filters" style="margin-top:12px">${sel('fdriver', S.boot.drivers, OV.driver, 'Sürücülər')}${sel('fzone', zonesActive(), OV.zone, 'Bütün zonalar')}</div>` : ''}
      <div class="chips order-status" aria-label="Sifariş statusu">${[['pending', 'Gözləyən'], ['completed', 'Çatdırılıb'], ['cancelled', 'Ləğv']].map(([k, l]) => `<button type="button" class="chip ${OV.status === k ? 'on' : ''}" data-act="status" data-arg="${k}" aria-pressed="${OV.status === k}"><span>${l}</span><span class="ct num">${cnt(k)}</span></button>`).join('')}</div>
      ${shown.map(orderCard).join('') || '<div class="empty">Bu gün üçün sifariş yoxdur</div>'}`,
    fab: `<button class="fab" data-act="new" aria-label="Yeni sifariş">${ic('plus', 'sm')}<span>Yeni</span></button>`,
    a: {
      day: v => { OV.day = v; paintOrderWeek(mon, sun); }, week: v => { OV.day = addDays(OV.day, +v); render(); },
      status: v => { OV.status = v; paintOrderWeek(mon, sun); }, new: () => go('newOrder', {}),
      order: id => go('order', OV.rows.find(o => o.id === +id)),
    },
  });
  if (P().orders) { $('#fdriver').onchange = e => { OV.driver = e.target.value; render(); }; $('#fzone').onchange = e => { OV.zone = e.target.value; render(); }; }
}

views.noticeOrder = async (id, current) => {
  loading('Sifariş');
  const order = await get('orders/' + id);
  if (current()) views.order(order);
};

views.order = o => {
  const st = ostatus(o), canisters = (o.items || []).filter(i => i.is_canister).reduce((s, i) => s + i.qty, 0);
  const oldDebt = Math.max(0, st === 'pending' ? o.debt : o.debt - o.total_amount + o.paid);
  const X = views.order.x = views.order.x?.id === o.id ? views.order.x : { id: o.id, returned: canisters, method: 'cash' };
  const pending = st === 'pending';
  page({
    title: `Sifariş <b class="num">#${o.id}</b>`,
    body: `
      <div class="card"><div class="who" style="font-size:16px;font-weight:800">${esc(o.customer_name)}</div>
        <div class="prod" style="margin:3px 0 12px;font-size:12.5px;color:var(--muted)">${esc(o.address || 'Ünvan yoxdur')}</div>
        <div class="row2"><a class="btn ghost block" style="font-size:13.5px;padding:11px;text-decoration:none" href="tel:${esc(o.phone)}">${ic('phone', 'sm')}Zəng</a>
          <a class="btn ghost block" style="font-size:13.5px;padding:11px;text-decoration:none" href="${esc(mapUrl(o))}" target="_blank" rel="noopener">${ic('map', 'sm')}Yol göstər</a></div></div>
      <div class="card">
        ${(o.items || []).map(i => `<div class="line"><span class="k">${esc(i.name)} × ${i.qty}</span><span class="v num">${m(i.qty * i.unit_price)}</span></div>`).join('')}
        ${pending && canisters ? `<div class="line"><span class="k">Boş bidon qaytarıldı</span><span class="stepper"><button data-act="ret" data-arg="-1">−</button><b class="num">${X.returned}</b><button data-act="ret" data-arg="1">+</button></span></div>` : ''}
        ${oldDebt ? `<div class="line"><span class="k">Köhnə borc</span><span class="v debt num">+${m(oldDebt)}</span></div>` : ''}
        <div class="total"><span class="k">${pending ? 'Ödəniləcək' : 'Sifariş məbləği'}</span><span class="v num">${m(pending ? o.total_amount + oldDebt : o.total_amount)}</span></div>
        ${!pending && st !== 'cancelled' ? `<div class="line" style="border-top:1px dashed var(--line);margin-top:10px"><span class="k">Ödənilib</span><span class="v num">${m(o.paid)}</span></div>` : ''}
      </div>
      ${o.note ? `<div class="card"><div class="k" style="font-size:12px;color:var(--muted)">Qeyd</div>${esc(o.note)}</div>` : ''}
      ${pending && (P().deliver || P().orders) ? `
        <div class="eyebrow">ÖDƏNİŞ</div>
        ${field('coin', 'Alınan məbləğ (₼)', inp('paid', o.total_amount, 'type="number" inputmode="decimal" min="0" step="0.01"'))}
        <div class="chips wrap" style="margin:0 1px 10px">
          <span class="chip" data-act="amt" data-arg="${o.total_amount}">Sifariş: ${m(o.total_amount)}</span>
          ${oldDebt ? `<span class="chip" data-act="amt" data-arg="${o.total_amount + oldDebt}">Borcla: ${m(o.total_amount + oldDebt)}</span>` : ''}
          <span class="chip" data-act="amt" data-arg="0">Borc kimi yaz</span></div>
        <div class="chips" style="margin:0 1px 4px">${[['cash', 'Nağd'], ['transfer', 'Köçürmə']].map(([k, l]) => `<span class="chip ${X.method === k ? 'on' : ''}" data-act="method" data-arg="${k}">${l}</span>`).join('')}</div>` : ''}
      ${pending && P().orders ? `
        <div class="eyebrow">İDARƏ</div>
        ${field('truck', 'Sürücü', sel('odriver', S.boot.drivers, o.driver_id, 'Təyin edilməyib'), chev)}
        ${field('cal', 'Plan günü', inp('odate', o.plan_date, 'type="date"'))}
        <div class="row2"><button class="btn ghost" data-act="save">Dəyişikliyi saxla</button><button class="btn ghost" style="color:var(--red);border-color:#f3cfcb" data-act="cancel">Ləğv et</button></div>` : ''}
      ${st === 'cancelled' && P().orders ? `<button class="btn ghost" data-act="reopen" style="margin-top:12px">Sifarişi bərpa et</button>` : ''}`,
    foot: pending && (P().deliver || P().orders) ? `<button class="btn primary" style="box-shadow:none" data-act="deliver">${ic('check', 'sm')}Çatdırıldı</button>` : '',
    a: {
      ret: v => { const keep = $('#paid')?.value; X.returned = Math.max(0, X.returned + +v); render(); if (keep != null) $('#paid').value = keep; },
      amt: v => { $('#paid').value = v; },
      method: v => { const keep = $('#paid').value; X.method = v; render(); $('#paid').value = keep; },
      deliver: (_, el) => busy(el, async () => {
        const paid = parseFloat($('#paid').value || '0');
        if (!(paid >= 0)) return toast('Məbləğ səhvdir');
        const r = await send('POST', `orders/${o.id}/complete`, { paid, method: X.method, returned: X.returned, pay_uuid: uuid() }, true);
        if (r.queued) { S.done[o.id] = 1; store('done', S.done); } else toast('Sifariş tamamlandı');
        back();
      }),
      save: async () => { await send('PUT', `orders/${o.id}`, { driver_id: val('odriver') || null, plan_date: val('odate') }); toast('Saxlanıldı'); back(); },
      cancel: async () => { if (confirm('Sifariş ləğv edilsin?')) { await send('PUT', `orders/${o.id}`, { status: 'cancelled' }); back(); } },
      reopen: async () => { await send('PUT', `orders/${o.id}`, { status: 'pending' }); back(); },
    },
  });
};

views.newOrder = N => {
  N.items = N.items ?? Object.fromEntries(S.boot.products.filter(p => p.active).map((p, i) => [p.id, i === 0 ? 1 : 0]));
  N.date = N.date ?? today(); N.driver = N.driver ?? ''; N.note = N.note ?? '';
  const c = N.customer, prods = S.boot.products.filter(p => p.active);
  const total = prods.reduce((s, p) => s + p.price * (N.items[p.id] || 0), 0);
  const keep = () => { if ($('#ndate')) { N.date = val('ndate'); N.note = val('nnote'); if ($('#ndriver')) N.driver = val('ndriver'); if ($('#nzone')) N.zone = val('nzone'); } };
  if (c && N.zone === undefined) N.zone = c.zone_id || '';
  page({
    title: 'Yeni sifariş',
    body: `
      <div class="eyebrow">MÜŞTƏRİ</div>
      <div data-act="pick">${field('user', 'Müştəri', `<b>${c ? `${esc(c.name)} · ${c.id}` : 'Müştəri seçin'}</b>`, `<span class="tag">${c ? 'dəyiş' : 'seç'}</span>`)}</div>
      ${c ? field('pin', 'Zona', sel('nzone', zonesActive(), N.zone, 'Zonasız'), c.zone_id && String(N.zone) === String(c.zone_id) ? '<span class="tag">avtomatik</span>' : chev, 'auto') : ''}
      <div class="eyebrow">SİFARİŞ</div>
      ${prods.map(p => field('drop', `${m(p.price)}`, `<b>${esc(p.name)}</b>`, `<span class="stepper"><button type="button" data-act="qty" data-arg="${p.id}:-1">−</button><b class="num">${N.items[p.id] || 0}</b><button type="button" data-act="qty" data-arg="${p.id}:1">+</button></span>`)).join('')}
      ${field('cal', 'Plan günü', inp('ndate', N.date, 'type="date"'))}
      ${P().orders ? `<div class="eyebrow">SÜRÜCÜ</div>${field('truck', 'Sürücü', sel('ndriver', S.boot.drivers.map(d => ({ id: d.id, name: `${d.name} · ${zn(d.zone_id)}` })), N.driver, 'Avtomatik — zonaya görə'), N.driver ? chev : '<span class="tag">avtomatik</span>', N.driver ? '' : 'auto')}` : ''}
      ${field('callout', 'Qeyd', inp('nnote', N.note, 'placeholder="İstəyə görə"'))}
      <div class="total" style="padding:14px 2px 4px"><span class="k">Yekun</span><span class="v num">${m(total)}</span></div>`,
    foot: `<button class="btn primary" style="box-shadow:none" data-act="create">${ic('check', 'sm')}${P().orders ? 'Yarat və sürücüyə göndər' : 'Sifarişi yarat'}</button>`,
    a: {
      pick: () => { keep(); go('pick', N); },
      qty: v => { keep(); const [id, d] = v.split(':'); N.items[id] = Math.max(0, (N.items[id] || 0) + +d); render(); },
      create: (_, el) => busy(el, async () => {
        keep();
        if (!c) return toast('Müştəri seçin');
        const items = Object.entries(N.items).filter(([, q]) => q > 0).map(([product_id, qty]) => ({ product_id: +product_id, qty }));
        if (!items.length) return toast('Məhsul sayı 0-dır');
        N.uuid = N.uuid ?? uuid();
        const r = await send('POST', 'orders', { client_uuid: N.uuid, customer_id: c.id, items, plan_date: N.date, zone_id: N.zone || null, driver_id: N.driver || null, note: N.note }, true);
        if (!r.queued) toast(r.driver_name ? `Yaradıldı — sürücü: ${r.driver_name}` : (r.driver_id ? 'Sifariş yaradıldı' : 'Yaradıldı — bu zonada sürücü yoxdur, əl ilə təyin edin'));
        back();
      }),
    },
  });
  if ($('#ndriver')) $('#ndriver').onchange = () => { keep(); render(); };
};

// Müştəri seçimi (yeni sifariş üçün)
views.pick = N => {
  page({ title: 'Müştəri seç', body: `<div class="search">${ic('search', 'sm')}<input id="pq" placeholder="Ad, telefon və ya nömrə" autofocus></div><div class="card" id="plist"><div class="empty">Axtarmaq üçün yazın</div></div>`,
    a: { choose: id => { N.customer = views.pick.rows.find(c => c.id === +id); N.zone = undefined; back(); } } });
  const search = async () => {
    const input = $('#pq'), query = input.value.trim();
    const { rows } = await get('customers?q=' + encodeURIComponent(query));
    if ($('#pq') !== input || input.value.trim() !== query) return;
    views.pick.rows = rows;
    $('#plist').innerHTML = rows.map(c => lrow(esc(initials(c.name)), c.name, `${c.phone || ''} · ${zn(c.zone_id)}`, '', 'choose', c.id)).join('') || '<div class="empty">Tapılmadı</div>';
  };
  $('#pq').oninput = () => { clearTimeout(views.pick.t); views.pick.t = setTimeout(() => search().catch(e => toast(e.message)), 300); };
  search().catch(() => {});
};

// ── müştərilər ──────────────────────────────────────────────────────────────
const CV = { q: '', filter: '', zone: '', rows: [], counts: {} };
const debtCell = d => d > 0 ? `<span class="rt debt num">${m(d)}</span>` : `<span class="rt num" style="color:var(--green-ink)">${m(Math.max(0, d))}</span>`;
const custRow = c => lrow(esc(initials(c.name)), c.name, `${c.phone || 'telefon yoxdur'} · ${zn(c.zone_id)}`, debtCell(c.debt), 'cust', c.id);
function fillCustomers() {
  const el = $('#clist');
  if (el) el.innerHTML = (CV.rows.map(custRow).join('') || '<div class="empty">Müştəri tapılmadı</div>') + (CV.end ? '' : `<button class="btn ghost" data-act="more" style="margin-top:10px">Daha çox</button>`);
  focusActions(el);
}
async function loadCustomers(more, current) {
  const request = CV.request = (CV.request || 0) + 1;
  const r = await get(`customers?q=${encodeURIComponent(CV.q)}&filter=${CV.filter}&zone=${CV.zone}&offset=${more ? CV.rows.length : 0}`);
  if (!current() || request !== CV.request) return;
  CV.rows = more ? CV.rows.concat(r.rows) : r.rows; CV.counts = r.counts; CV.end = r.rows.length < 50;
  fillCustomers();
  return true;
}
views.customers = async (_, current) => {
  if (!$('#clist')) loading('Müştərilər');
  if (!await loadCustomers(false, current)) return;
  page({
    title: 'Müştərilər',
    body: `<div class="search">${ic('search', 'sm')}<input id="cq" placeholder="Ad və ya telefon axtar…" value="${esc(CV.q)}"></div>
      <div class="chips customer-status" aria-label="Müştəri statusu">${[['', 'Hamısı', CV.counts.total], ['debt', 'Borclu', CV.counts.debt], ['paid', 'Borcsuz', CV.counts.total - CV.counts.debt], ['inactive', 'Passiv', CV.counts.inactive]].map(([k, l, n]) => `<button type="button" class="chip ${CV.filter === k ? 'on' : ''}" data-act="filter" data-arg="${k}" aria-pressed="${CV.filter === k}"><span>${l}</span><span class="ct num">${n ?? ''}</span></button>`).join('')}</div>
      ${U().role === 'driver' && U().zone_id ? '' : `<div class="filters" style="margin-bottom:10px">${sel('czone', zonesActive(), CV.zone, 'Bütün zonalar')}</div>`}
      <div class="card" id="clist"></div>`,
    fab: P().customers_edit ? `<button class="fab" style="${S.stack.length ? 'bottom:20px' : ''}" data-act="add" aria-label="Yeni müştəri">${ic('plus', 'sm')}<span>Yeni</span></button>` : '',
    a: { filter: v => { CV.filter = v; render(); }, more: (_, el) => busy(el, () => loadCustomers(true, current)), add: () => go('custForm', null), cust: id => go('customer', +id) },
  });
  fillCustomers();
  $('#cq').oninput = e => { CV.q = e.target.value.trim(); clearTimeout(CV.t); CV.t = setTimeout(() => { if (current()) loadCustomers(false, current).catch(er => toast(er.message)); }, 300); };
  if ($('#czone')) $('#czone').onchange = e => { CV.zone = e.target.value; render(); };
};

views.customer = async (id, current) => {
  loading('Müştəri');
  const c = await get('customers/' + id);
  if (!current()) return;
  const d = daysAgo(c.last_order_at);
  page({
    title: 'Müştəri',
    body: `
      <div class="card"><div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
          <div><div style="font-size:17px;font-weight:800;letter-spacing:-.015em">${esc(c.name)} <span class="num" style="color:var(--faint);font-weight:600">· ${c.id}</span></div>
          <div style="font-size:12.5px;color:var(--muted);margin-top:3px">${esc(c.address || 'Ünvan yoxdur')}</div></div>
          <span class="badge ${c.debt > 0 ? 'cancel' : 'done'}">${c.debt > 0 ? 'Borclu' : 'Borcsuz'}</span></div>
        <div class="row2" style="margin-top:12px"><a class="btn ghost block" style="font-size:13.5px;padding:11px;text-decoration:none" href="tel:${esc(c.phone)}">${ic('phone', 'sm')}${esc(c.phone || 'Zəng')}</a>
          <a class="btn ghost block" style="font-size:13.5px;padding:11px;text-decoration:none" href="${esc(mapUrl(c))}" target="_blank" rel="noopener">${ic('map', 'sm')}Xəritə</a></div></div>
      <div class="statg" style="margin-top:11px">
        <div class="st ${c.debt > 0 ? 'debt' : ''}"><div class="l">${ic('coin', 'sm')}Borc</div><div class="n num">${m(Math.max(0, c.debt))}</div></div>
        <div class="st"><div class="l">${ic('drop', 'sm')}Bidon</div><div class="n num">${c.canister_count}</div></div>
        <div class="st"><div class="l">${ic('pin', 'sm')}Zona</div><div class="n" style="font-size:16px">${esc(zn(c.zone_id))}</div></div>
        <div class="st"><div class="l">${ic('clock', 'sm')}Son sifariş</div><div class="n" style="font-size:16px">${d == null ? '—' : d + ' gün əvvəl'}</div></div>
      </div>
      ${c.note ? `<div class="card" style="margin-top:11px"><small style="color:var(--muted)">Qeyd</small><div>${esc(c.note)}</div></div>` : ''}
      <div class="row2" style="margin-top:12px">
        ${P().orders || P().deliver ? `<button class="btn primary block" style="font-size:14px;padding:12px" data-act="order">${ic('plus', 'sm')}Sifariş</button>` : ''}
        ${P().payments ? `<button class="btn ghost block" style="font-size:14px;padding:12px" data-act="pay">${ic('wallet', 'sm')}Ödəniş al</button>` : ''}
        ${P().customers_edit ? `<button class="btn ghost block" style="font-size:14px;padding:12px" data-act="edit">Redaktə</button>` : ''}</div>
      <div class="sec"><h2>Sifarişlər</h2></div>
      <div class="card">${c.orders.map(o => lrow(ic('box', 'sm'), `#${o.id} · ${itemsText(o)}`, `${dlabel(o.plan_date)} · ${o.driver_name || 'sürücüsüz'}`, `<span class="rt num">${m(o.total_amount)}<br>${BADGE[o.status]}</span>`)).join('') || '<div class="empty">Sifariş yoxdur</div>'}</div>
      <div class="sec"><h2>Ödənişlər</h2></div>
      <div class="card">${c.payments.map(p => lrow('+', m(p.amount), `${tlabel(p.paid_at)} · ${p.method === 'cash' ? 'Nağd' : 'Köçürmə'} · ${p.staff_name || ''}`, '')).join('') || '<div class="empty">Ödəniş yoxdur</div>'}</div>`,
    a: { order: () => go('newOrder', { customer: c }), pay: () => go('pay', c), edit: () => go('custForm', c) },
  });
};

views.pay = c => {
  const X = views.pay.x = views.pay.x?.id === c.id ? views.pay.x : { id: c.id, method: 'cash', uuid: uuid() };
  page({
    title: 'Ödəniş al',
    body: `<div class="card hello"><span class="ava">${ic('user')}</span><div><b>${esc(c.name)}</b><div class="sub">Borc: <b class="num ${c.debt > 0 ? 'debt' : ''}">${m(Math.max(0, c.debt))}</b></div></div></div>
      <div class="eyebrow">ÖDƏNİŞ</div>
      ${field('coin', 'Məbləğ (₼)', inp('pamount', c.debt > 0 ? c.debt : '', 'type="number" inputmode="decimal" min="0" step="0.01"'))}
      <div class="chips" style="margin:0 1px 10px">${[['cash', 'Nağd'], ['transfer', 'Köçürmə']].map(([k, l]) => `<span class="chip ${X.method === k ? 'on' : ''}" data-act="method" data-arg="${k}">${l}</span>`).join('')}</div>
      ${field('callout', 'Qeyd', inp('pnote', '', 'placeholder="İstəyə görə"'))}`,
    foot: `<button class="btn primary" style="box-shadow:none" data-act="save">${ic('check', 'sm')}Ödənişi yaz</button>`,
    a: {
      method: v => { const a = $('#pamount').value, n = $('#pnote').value; X.method = v; render(); $('#pamount').value = a; $('#pnote').value = n; },
      save: (_, el) => busy(el, async () => {
        const amount = parseFloat(val('pamount'));
        if (!(amount > 0)) return toast('Məbləğ daxil edin');
        const r = await send('POST', 'payments', { client_uuid: X.uuid, customer_id: c.id, amount, method: X.method, note: val('pnote') }, true);
        views.pay.x = null; if (!r.queued) toast('Ödəniş yazıldı'); back();
      }),
    },
  });
};

views.custForm = c => {
  page({
    title: c ? 'Müştərini redaktə et' : 'Yeni müştəri',
    body: `<div class="eyebrow">MƏLUMAT</div>
      ${field('user', 'Ad, soyad', inp('fname', c?.name, 'required'))}
      ${field('phone', 'Telefon', inp('fphone', c?.phone, 'type="tel" inputmode="tel"'))}
      ${field('pin', 'Ünvan', inp('faddr', c?.address))}
      ${field('map', 'Xəritə keçidi', inp('furl', c?.address_url, 'placeholder="Google Maps linki (istəyə görə)"'))}
      ${field('pin', 'Zona', sel('fzone', zonesActive(), c?.zone_id, 'Avtomatik — ünvandan'), chev, 'auto')}
      ${field('drop', 'Bidon sayı', inp('fcan', c?.canister_count ?? 0, 'type="number" inputmode="numeric" min="0"'))}
      ${c ? '' : field('coin', 'Açılış borcu (₼)', inp('fdebt', 0, 'type="number" inputmode="decimal" step="0.01"'))}
      ${field('callout', 'Qeyd', inp('fnote', c?.note))}
      ${c ? `<button class="btn ghost" style="margin-top:8px;color:var(--red);border-color:#f3cfcb" data-act="del">Müştərini sil</button>` : ''}`,
    foot: `<button class="btn primary" style="box-shadow:none" data-act="save">${ic('check', 'sm')}Yadda saxla</button>`,
    a: {
      save: (_, el) => busy(el, async () => {
        const body = { name: val('fname'), phone: val('fphone'), address: val('faddr'), address_url: val('furl'), zone_id: val('fzone') || null, canister_count: val('fcan'), note: val('fnote'), opening_debt: c ? undefined : val('fdebt') };
        if (!body.name) return toast('Ad boş ola bilməz');
        await send(c ? 'PUT' : 'POST', c ? 'customers/' + c.id : 'customers', body);
        toast('Saxlanıldı'); back();
      }),
      del: async () => { if (confirm('Müştəri silinsin?')) { await send('DELETE', 'customers/' + c.id); history.go(-2); S.stack.pop(); } },
    },
  });
};

// ── zəng mərkəzi ────────────────────────────────────────────────────────────
const RESULTS = ['Sifariş verəcək', 'Fikirləşəcək', 'Sonra zəng', 'İmtina', 'Nömrə səhvdir', 'Bidon qaytaracaq', 'Digər'];
const CL = { skip: 0, talked: null, result: '' };
views.calls = async (_, current) => {
  if (!$('#cnote')) loading('Zəng mərkəzi');
  const r = await get('calls/next?skip=' + CL.skip), c = r.customer, d = c && daysAgo(c.last_order_at);
  if (!current()) return;
  const note = $('#cnote')?.value || '';
  page({
    title: 'Zəng mərkəzi',
    body: `<div class="card hello"><span class="ava">${ic('callout')}</span><div style="flex:1"><b>Bu gün zənglər</b><div class="sub"><b class="num" style="color:var(--green-ink)">${r.today}</b> / ${r.limit} limit</div><div class="prog"><i style="width:${Math.min(100, r.today / r.limit * 100)}%"></i></div></div></div>
      ${!c ? '<div class="empty">Zəng ediləcək passiv müştəri qalmayıb</div>' : `
      <div class="eyebrow">ZƏNG EDİLƏCƏK</div>
      <div class="card"><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px"><div><div style="font-weight:800;font-size:15px">${esc(c.name)}</div><div style="font-size:12.5px;color:var(--muted)">${esc(c.phone)} · ${esc(zn(c.zone_id))}</div></div><span class="badge wait">${d == null ? 'sifarişsiz' : d + ' gün passiv'}</span></div>
        <div style="display:flex;gap:16px;margin:10px 0 12px;font-size:12.5px;color:var(--muted)"><span>Bidon: <b class="num" style="color:var(--ink)">${c.canister_count}</b></span><span>Borc: <b class="num ${c.debt > 0 ? 'debt' : ''}">${m(Math.max(0, c.debt))}</b></span></div>
        <div class="row2"><a class="btn primary block" style="padding:11px;font-size:14px;text-decoration:none" href="tel:${esc(c.phone)}">${ic('phone', 'sm')}Zəng et</a><button class="btn ghost block" style="padding:11px;font-size:14px" data-act="skip">Keç</button></div></div>
      <div class="chips" style="margin:14px 1px 4px">${[[1, 'Danışıldı'], [0, 'Danışılmadı']].map(([k, l]) => `<span class="chip ${CL.talked === k ? 'on' : ''}" data-act="talked" data-arg="${k}">${l}</span>`).join('')}</div>
      <div class="eyebrow">NƏTİCƏ</div>
      <div class="chips wrap" style="margin:0 1px 10px">${RESULTS.map(x => `<span class="chip ${CL.result === x ? 'on' : ''}" data-act="result" data-arg="${x}">${x}</span>`).join('')}</div>
      ${field('callout', 'Qeyd', inp('cnote', note, 'placeholder="Qısa qeyd"'))}
      <div class="row2"><button class="btn primary" data-act="save">Yadda saxla · növbəti</button>${P().orders ? `<button class="btn ghost" data-act="order">Sifariş yarat</button>` : ''}</div>`}`,
    a: {
      skip: () => { CL.skip++; CL.talked = null; CL.result = ''; render(); },
      talked: v => { CL.talked = +v; render(); }, result: v => { CL.result = v; render(); },
      order: () => go('newOrder', { customer: c }),
      save: (_, el) => busy(el, async () => {
        if (CL.talked == null) return toast('Danışıldı / danışılmadı seçin');
        await send('POST', 'calls', { customer_id: c.id, talked: !!CL.talked, result: CL.result, note: val('cnote') });
        CL.talked = null; CL.result = ''; $('#cnote').value = ''; render();
      }),
    },
  });
};

// ── borclar ─────────────────────────────────────────────────────────────────
const DV = { zone: '' };
views.debts = async (_, current) => {
  loading('Borclar');
  const r = await get('debts?zone=' + DV.zone);
  if (!current()) return;
  page({
    title: 'Borclar',
    body: `<div class="card herodebt"><div style="font-size:12.5px;color:var(--muted);display:flex;align-items:center;gap:7px"><span style="color:var(--red)">${ic('alert', 'sm')}</span>Ümumi borc</div>
        <div class="num debt" style="font-size:30px;letter-spacing:-.03em;margin-top:6px">${m(r.total)}</div><div style="font-size:12.5px;color:var(--muted);margin-top:4px"><b class="num" style="color:var(--ink)">${r.count}</b> borclu müştəri</div></div>
      ${U().role === 'driver' && U().zone_id ? '' : `<div class="filters" style="margin:12px 1px">${sel('dzone', zonesActive(), DV.zone, 'Bütün zonalar')}</div>`}
      <div class="card" style="margin-top:12px">${r.rows.map(c => { const d = daysAgo(c.last_order_at); return lrow(d ?? '—', c.name, `${zn(c.zone_id)}${d == null ? '' : ' · son sifariş ' + d + ' gün əvvəl'}`, `<span class="rt debt num">${m(c.debt)}</span>`, 'cust', c.id, 'background:var(--red-wash);color:var(--red);font-size:12px'); }).join('') || '<div class="empty">Borclu müştəri yoxdur</div>'}</div>`,
    a: { cust: id => go('customer', +id) },
  });
  if ($('#dzone')) $('#dzone').onchange = e => { DV.zone = e.target.value; render(); };
};

// ── kassa və xərc ───────────────────────────────────────────────────────────
const KV = { staff: '' };
views.cash = async (_, current) => {
  loading('Kassa hesabatı');
  const r = await get('cash' + (KV.staff ? '?staff=' + KV.staff : ''), true);
  if (!current()) return;
  page({
    title: 'Kassa hesabatı',
    body: `${U().role === 'super' ? `<div class="filters" style="margin-bottom:10px">${sel('kstaff', S.boot.drivers, KV.staff, 'Mənim kassam')}</div>` : ''}
      <div class="card hero"><div style="font-size:12.5px;opacity:.85;display:flex;align-items:center;gap:7px">${ic('wallet', 'sm')}Cibdə olan pul</div>
        <div class="num big">${m(r.balance)}</div><div class="meta"><span>Bu gün yığılan <b class="num">${m(r.collected_today)}</b></span><span>Xərc <b class="num">${m(r.spent_today)}</b></span></div></div>
      ${KV.staff ? '' : `<div class="row2" style="margin-top:12px"><button class="btn ghost" style="font-size:14px;padding:12px" data-act="expense">${ic('plus', 'sm')}Xərc əlavə et</button><button class="btn ghost" style="font-size:14px;padding:12px" data-act="hand">${ic('wallet', 'sm')}Təhvil ver</button></div>`}
      <div class="sec"><h2>Hərəkətlər</h2></div>
      <div class="card">${r.moves.map(x => x.kind === 'in'
        ? lrow('+', `${x.title} — ödəniş`, `${x.sub === 'cash' ? 'Nağd' : 'Köçürmə'} · ${tlabel(x.at)}`, `<span class="rt num" style="color:var(--green-ink)">+${m(x.amount)}</span>`)
        : lrow('−', x.title === 'təhvil' ? 'Şirkətə təhvil' : x.title, `${x.sub ? x.sub + ' · ' : ''}${tlabel(x.at)}`, `<span class="rt debt num">−${m(x.amount)}</span>`, '', '', 'background:var(--red-wash);color:var(--red)')).join('') || '<div class="empty">Hərəkət yoxdur</div>'}</div>`,
    a: { expense: () => go('expense', {}), hand: () => go('expense', { hand: true, balance: r.balance }) },
  });
  if ($('#kstaff')) $('#kstaff').onchange = e => { KV.staff = e.target.value; render(); };
};
const EXP_CATS = ['Yanacaq', 'Təmir', 'Yemək', 'Cərimə', 'Daşınma', 'Digər'];
views.expense = X => {
  X.cat = X.cat ?? (X.hand ? 'təhvil' : EXP_CATS[0]); X.uuid = X.uuid ?? uuid();
  page({
    title: X.hand ? 'Şirkətə təhvil ver' : 'Xərc əlavə et',
    body: `<div class="eyebrow">KASSA ƏMƏLİYYATI</div>
      ${X.hand ? '' : `<div class="chips wrap" style="margin:0 1px 12px">${EXP_CATS.map(c => `<span class="chip ${X.cat === c ? 'on' : ''}" data-act="cat" data-arg="${c}">${c}</span>`).join('')}</div>`}
      ${field('coin', 'Məbləğ (₼)', inp('eamount', X.hand && X.balance > 0 ? X.balance : '', 'type="number" inputmode="decimal" min="0" step="0.01"'))}
      ${field('callout', 'Qeyd', inp('enote', '', 'placeholder="İstəyə görə"'))}`,
    foot: `<button class="btn primary" style="box-shadow:none" data-act="save">${ic('check', 'sm')}Yadda saxla</button>`,
    a: {
      cat: v => { const a = $('#eamount').value, n = $('#enote').value; X.cat = v; render(); $('#eamount').value = a; $('#enote').value = n; },
      save: (_, el) => busy(el, async () => {
        const amount = parseFloat(val('eamount'));
        if (!(amount > 0)) return toast('Məbləğ daxil edin');
        const r = await send('POST', 'expenses', { client_uuid: X.uuid, category: X.cat, amount, note: val('enote') }, true);
        if (!r.queued) toast('Yazıldı'); back();
      }),
    },
  });
};

// ── icmal və hesabatlar ─────────────────────────────────────────────────────
const bars = (series, labels = true) => { const max = Math.max(1, ...series.map(s => s.sales)); return `<div class="bars" style="${labels ? 'margin-bottom:20px' : 'gap:3px'}">${series.map(s => `<div class="b ${s.day === today() ? 'on' : ''}" title="${dlabel(s.day)}: ${m(s.sales)}"><i style="height:${Math.round(s.sales / max * 100)}%"></i>${labels ? `<span>${DOW[pd(s.day).getDay()]}</span>` : ''}</div>`).join('')}</div>`; };
views.dash = async (_, current) => {
  if (!$('#app .overview-metrics')) loading('İcmal');
  const r = await get('dashboard', true);
  if (!current()) return;
  const date = today(), week = r.week;
  const maxSale = Math.max(0, ...week.map(d => Number(d.sales)));
  const scale = Math.max(10, Math.ceil(maxSale / 10) * 10);
  const debt = m(r.debt).replace(/ /g, '\u00a0'), compactDebt = debt.length > 10 ? ' long-amount' : '';
  page({
    title: 'İcmal',
    body: `<p class="overview-date">${ic('cal', 'sm')}<time datetime="${date}">${overviewDate(date)}</time></p>
      <section class="overview-hero" aria-labelledby="overview-revenue">
        <img class="overview-bottle" src="art/r105/bottle.webp" alt="Xanlıqlar 19 litrlik su bidonu" width="166" height="191">
        <p id="overview-revenue">Bu gün yığılan</p><div class="overview-amount num"><strong>${num(r.revenue)}</strong> <span>₼</span></div>
        <button type="button" class="hero-link" data-act="reports">Hesabatlar ${ic('forward', 'sm')}</button>
      </section>
      <dl class="overview-metrics" aria-label="Günün göstəriciləri">
        <div><dt>${ic('box', 'sm')}Sifariş</dt><dd class="num">${num(r.orders)}</dd></div>
        <div><dt>${ic('check', 'sm')}Çatdırılan</dt><dd class="num overview-delivered">${num(r.completed)}</dd></div>
        <div><dt>${ic('wallet', 'sm')}Ümumi borc</dt><dd class="num overview-owed${compactDebt}"><span>${debt}</span>
        ${P().debts ? '<button type="button" class="metric-action" aria-label="Ümumi borca bax" data-act="debts"></button>' : ''}</dd></div>
      </dl>
      <section aria-labelledby="overview-sales"><div class="sec"><h2 id="overview-sales">Son 7 gün — satış</h2></div>
        ${maxSale ? `<div class="card overview-chart" style="--days:${Math.max(1, week.length)}">
          <div class="chart-axis num" aria-hidden="true"><span>${num(scale)}</span><span>${num(scale / 2)}</span><span>0</span></div>
          <div class="chart-plot">
            ${week.map((d, i) => `<button class="chart-bar num" type="button" data-act="sales-day" data-arg="${i}"
              aria-label="${dlabel(d.day)} · ${m(d.sales)}" aria-pressed="${d.day === date}"><i aria-hidden="true" style="--bar:${Math.max(0, d.sales / scale * 100)}%"></i><span aria-hidden="true">${pd(d.day).getDate()}</span></button>`).join('')}
            <output class="chart-output" aria-live="polite"></output>
          </div>
        </div>` : `<div class="card chart-no-data">${art('overview', 'chart')}<p>Bu 7 gündə satış qeydə alınmayıb.</p></div>`}
      </section>
      <section aria-labelledby="overview-drivers"><div class="sec overview-drivers-head"><h2 id="overview-drivers">Sürücülər — bu gün</h2>${P().gps ? `<button class="section-link" data-act="gps">Canlı xəritə ${ic('forward', 'sm')}</button>` : ''}</div>
        <div class="card overview-drivers">${r.drivers.map(d => lrow(art('transit', 'truck'), d.name, zn(d.zone_id), `<span class="rt num">${d.done} / ${d.total}</span>`)).join('') || '<div class="empty">Sürücü yoxdur</div>'}</div>
      </section>`,
    a: {
      reports: () => go('reports'), gps: () => go('gps'), debts: () => go('debts'),
      'sales-day': (i, button) => {
        document.querySelectorAll('.chart-bar').forEach(el => el.setAttribute('aria-pressed', String(el === button)));
        $('.chart-output').textContent = dlabel(week[i].day) + ' · ' + m(week[i].sales);
      },
    },
  });
};
const RV = { period: 'week' };
views.reports = async (_, current) => {
  loading('Hesabatlar');
  const r = await get('reports?period=' + RV.period);
  if (!current()) return;
  const list = (rows, unit) => rows.map(x => lrow(esc(initials(x.name)), x.name, `${x.orders} ${unit}`, `<span class="rt num" style="color:var(--green-ink)">${m(x.sales)}</span>`)).join('') || '<div class="empty">Məlumat yoxdur</div>';
  page({
    title: 'Hesabatlar',
    body: `<div class="chips" style="margin:2px 1px 14px">${[['day', 'Gün'], ['week', 'Həftə'], ['month', 'Ay'], ['year', 'İl']].map(([k, l]) => `<span class="chip ${RV.period === k ? 'on' : ''}" data-act="period" data-arg="${k}">${l}</span>`).join('')}</div>
      <div class="card"><div style="font-size:12.5px;color:var(--muted)">Satış</div><div class="num" style="font-size:28px;font-weight:800;letter-spacing:-.03em;margin:4px 0 2px">${m(r.sales)}</div>
        <div style="font-size:12px;color:var(--muted)"><b class="num">${r.orders}</b> sifariş</div>${r.series.length > 1 ? bars(r.series, r.series.length <= 7) : ''}</div>
      <div class="statg" style="margin-top:11px"><div class="st"><div class="l">${ic('wallet', 'sm')}Yığılan</div><div class="n num">${m(r.collected)}</div></div><div class="st debt"><div class="l">${ic('coin', 'sm')}Xərc</div><div class="n num">${m(r.expenses)}</div></div></div>
      <div class="sec"><h2>Sürücü üzrə</h2></div><div class="card">${list(r.byDriver, 'sifariş')}</div>
      <div class="sec"><h2>Zona üzrə</h2></div><div class="card">${list(r.byZone, 'sifariş')}</div>
      <div class="sec"><h2>Məhsul üzrə</h2></div><div class="card">${list(r.byProduct, 'ədəd')}</div>
      <button class="btn ghost" style="margin-top:12px" data-act="csv">${ic('dl', 'sm')}Excel üçün ixrac et (CSV)</button>`,
    a: {
      period: v => { RV.period = v; render(); },
      csv: async () => { const b = await http('GET', `reports?period=${RV.period}&format=csv`); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `xanliqlar-hesabat-${today()}.csv`; a.click(); },
    },
  });
};

// ── canlı xəritə (Wialon / Gurtam Maps) ─────────────────────────────────────
const GV = { map: null, markers: {}, units: [], sel: null };
const ago = sec => { const mn = Math.max(0, Math.round(sec / 60)); return mn < 60 ? `${mn} dəq` : `${Math.floor(mn / 60)} saat ${mn % 60} dəq`; };
function loadLeaflet() { // xəritə kitabxanası yalnız bu ekran açılanda yüklənir
  if (loadLeaflet.p) return loadLeaflet.p;
  loadLeaflet.p = new Promise((ok, fail) => {
    document.head.insertAdjacentHTML('beforeend', '<link rel="stylesheet" href="vendor/leaflet.css">');
    const sc = document.createElement('script'); sc.src = 'vendor/leaflet.js'; sc.onload = ok;
    sc.onerror = () => { loadLeaflet.p = null; fail(new Error('Xəritə yüklənmədi — internet yoxdur')); };
    document.head.append(sc);
  });
  return loadLeaflet.p;
}
// Maşının vəziyyəti: hərəkətdə / dayanıb / siqnal yoxdur (15 dəq-dən köhnə)
function unitState(u, now) {
  if (u.lat == null) return { key: 'off', color: 'var(--faint)', text: 'yer məlumatı yoxdur' };
  if (now - u.time > 900) return { key: 'off', color: 'var(--faint)', text: `siqnal yoxdur · ${ago(now - u.time)}` };
  if (u.speed > 3) return { key: 'go', color: 'var(--green)', text: `${u.speed} km/s` };
  return { key: 'stop', color: 'var(--amber)', text: `dayanıb${u.stopped_since && now - u.stopped_since > 90 ? ' · ' + ago(now - u.stopped_since) : ''}` };
}
const unitTitle = u => u.staff_name ? `${u.staff_name} · ${u.name}` : u.name;
const unitPopup = (u, st) => `<b>${esc(unitTitle(u))}</b><br><span style="color:${st.color};font-weight:700">${esc(st.text)}</span><br>${esc(u.address || 'ünvan tapılmadı')}<br><small style="color:#5e6f67">Son siqnal: ${tlabel(u.time * 1000)}</small><br><a data-act="unit" data-arg="${esc(u.id)}" style="font-weight:700;cursor:pointer">Günlük yol və ətraflı →</a>`;
// Xəritə: əsas qat Wialon-un öz xəritəsi (Gurtam Maps, {z} = 17 − zoom), ehtiyat OpenStreetMap.
// buttons: [[ikon, başlıq, fn]] — sağ aşağıda əlavə düymələr; tam ekran həmişə var.
function mkMap(id, tiles, buttons = []) {
  const el = $('#' + id), map = L.map(id, { scrollWheelZoom: false, zoomControl: false }).setView([40.4093, 49.8671], 11);
  const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' });
  map.gurtam = tiles ? L.tileLayer(tiles, { maxZoom: 17, minZoom: 4, zoomReverse: true, attribution: 'Gurtam Maps · Wialon' }) : null;
  L.control.zoom({ position: 'bottomleft' }).addTo(map);
  L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
  (map.gurtam || osm).addTo(map);
  if (map.gurtam) L.control.layers({ 'Wialon xəritəsi': map.gurtam, 'OpenStreetMap': osm }, null, { position: 'topright' }).addTo(map);
  const full = () => { // CSS ilə tam ekran — WebView-da da işləyir
    const on = el.classList.toggle('full');
    map.scrollWheelZoom[on ? 'enable' : 'disable']();
    setTimeout(() => map.invalidateSize(), 60);
  };
  map.exitFull = () => el.classList.contains('full') && (full(), true);
  const bar = L.control({ position: 'topleft' });
  bar.onAdd = () => {
    const d = L.DomUtil.create('div', 'leaflet-bar mapbtns');
    for (const [icon, title, fn] of [['expand', 'Tam ekran', full], ...buttons]) {
      const b = L.DomUtil.create('a', '', d);
      b.innerHTML = ic(icon, 'sm'); b.title = title; b.href = '#'; b.setAttribute('role', 'button'); b.setAttribute('aria-label', title);
      L.DomEvent.on(b, 'click', e => { L.DomEvent.stop(e); fn(b); });
    }
    L.DomEvent.disableClickPropagation(d);
    return d;
  };
  bar.addTo(map);
  return map;
}
const carIcon = (u, st, label) => L.divIcon({
  className: 'car-marker', iconSize: [41, 35], iconAnchor: [20, 17], popupAnchor: [0, -19],
  html: `<span class="car-drawing" style="--unit-color:${st.color};--heading:${Number(u.course) || 0}deg">${art('transit', 'truck')}</span>${label ? `<div class="ulabel"><i style="background:${st.color}"></i>${esc(label)}</div>` : ''}`,
});
// Maşına yaxınlaş, pəncərəsini aç və izləməyə başla
function focusUnit(id) {
  const u = GV.units.find(x => x.id === id), mk = GV.markers[id];
  if (!u || !mk) return toast('Bu maşının yer məlumatı yoxdur');
  GV.sel = id;
  GV.map.setView([u.lat, u.lon], Math.max(GV.map.getZoom(), 16), { animate: true });
  mk.openPopup();
}
const fitUnits = () => { const pts = GV.units.filter(u => u.lat != null).map(u => [u.lat, u.lon]); GV.sel = null; GV.map.closePopup(); if (pts.length) GV.map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 }); };
function drawUnits(r) {
  GV.units = r.units;
  const pts = [];
  for (const u of r.units) {
    if (u.lat == null) continue;
    const st = unitState(u, r.now), ll = [u.lat, u.lon];
    pts.push(ll);
    const icon = carIcon(u, st, u.staff_name || u.name);
    const mk = GV.markers[u.id] || L.marker(ll, { icon }).addTo(GV.map);
    GV.markers[u.id] = mk;
    if (!mk._xan) { mk._xan = true; mk.on('click', () => focusUnit(u.id)); mk.on('popupclose', () => { if (GV.sel === u.id) GV.sel = null; }); }
    mk.setLatLng(ll).setIcon(icon).bindPopup(unitPopup(u, st), { maxWidth: 230, autoPan: false });
    if (GV.sel === u.id && GV.follow) GV.map.panTo(ll); // seçilmiş maşın izlənir
  }
  if (!GV.fitted && pts.length) { GV.map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 }); GV.fitted = true; }
  $('#gcount').textContent = `${r.units.length} maşın · Wialon`;
  $('#glist').innerHTML = r.units.map(u => { const st = unitState(u, r.now);
    return lrow(art('transit', 'truck'), unitTitle(u), [u.address || (u.zone_id ? zn(u.zone_id) : 'ünvan tapılmadı'), u.ignition != null ? (u.ignition ? 'mühərrik işləyir' : 'mühərrik sönülü') : '', u.voltage != null ? u.voltage + ' V' : ''].filter(Boolean).join(' · '),
      `<span class="badge" style="background:color-mix(in srgb, ${st.color} 14%, #fff);color:${st.color}">${esc(st.text)}</span><button class="iconbtn" data-act="unit" data-arg="${esc(u.id)}" aria-label="Ətraflı">${chev}</button>`, 'focus', u.id,
      'background:var(--green-wash)'); }).join('') || '<div class="empty">Maşın tapılmadı</div>';
  focusActions($('#glist'));
}
views.gps = async (_, current) => {
  loading('Canlı xəritə');
  const r = await get('gps');
  if (!current()) return;
  if (!r.configured) return page({ title: 'Canlı xəritə', body: '<div class="empty">Wialon tokeni serverdə qurulmayıb.</div>' });
  await loadLeaflet();
  if (!current()) return;
  page({
    title: 'Canlı xəritə',
    body: `<div id="gmap" class="mapframe"></div>
      <div class="sec"><h2>Maşınlar</h2><a id="gcount"></a></div><div class="card" id="glist"></div>
      <div style="font-size:11.5px;color:var(--faint);margin:10px 4px">Hər 15 saniyədən bir yenilənir. Maşına toxunun — xəritə ona yaxınlaşır və izləyir; oxa toxunun — günlük yol və göstəricilər. Xəritəyə iki dəfə toxunmaq yaxınlaşdırır.</div>`,
    a: { unit: id => go('unit', id), focus: id => { focusUnit(id); if (!$('#gmap').classList.contains('full')) $('#gmap').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } },
  });
  GV.map?.remove();
  GV.follow = true;
  GV.map = mkMap('gmap', r.tiles, [
    ['map', 'Bütün maşınları göstər', fitUnits],
    ['pin', 'Seçilmiş maşını izlə (açıq/bağlı)', b => { GV.follow = !GV.follow; b.classList.toggle('off', !GV.follow); toast(GV.follow ? 'İzləmə açıqdır — seçilmiş maşın mərkəzdə saxlanır' : 'İzləmə bağlıdır'); }],
  ]); GV.gurtam = GV.map.gurtam;
  GV.markers = {}; GV.fitted = false; GV.sel = null;
  drawUnits(r);
  // Yalnız markerlər və siyahı yenilənir — səhifə və xəritə yenidən çəkilmir
  timer = setInterval(async () => {
    try {
      const n = await get('gps');
      if (!current() || !$('#gmap')) return;
      if (GV.gurtam && n.tiles && n.tiles !== GV.gurtam._url) GV.gurtam.setUrl(n.tiles); // Wialon sessiyası yeniləndi
      drawUnits(n);
    } catch { /* növbəti cəhddə */ }
  }, 15000);
};

// ── maşın detalı: günlük yol, səfərlər, dayanacaqlar, göstəricilər ──────────
const UV = { map: null, date: null, layer: null };
const dur = sec => { const mn = Math.round(sec / 60); return mn < 60 ? `${mn} dəq` : `${Math.floor(mn / 60)} s ${mn % 60} dəq`; };
const hm = t => new Date(t * 1000).toLocaleTimeString('az', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Baku' });
const stat = (icon, label, value, cls = '') => `<div class="st ${cls}"><div class="l">${ic(icon, 'sm')}${label}</div><div class="n num" style="font-size:20px">${value}</div></div>`;
const kv = (k, v) => v == null || v === '' ? '' : `<div class="kv"><span>${k}</span><b class="num">${esc(v)}</b></div>`;
views.unit = async (id, current) => {
  if (!UV.date || UV.unit !== id) { UV.date = today(); UV.unit = id; }
  loading('Maşın');
  const [r] = await Promise.all([get(`gps/day?unit=${encodeURIComponent(id)}&date=${UV.date}`), loadLeaflet()]);
  if (!current()) return;
  const u = r.unit, d = r.day, st = unitState(u, r.now), isToday = UV.date === today();
  // Səfər və dayanacaqlar bir zaman xəttində
  const line = [...d.stops.map((x, i) => ({ ...x, stop: i + 1 })), ...d.trips].sort((a, b) => a.from - b.from);
  page({
    title: esc(unitTitle(u)),
    body: `<div class="card" style="display:flex;align-items:center;gap:10px;padding:12px 14px">
        <span class="badge" style="background:color-mix(in srgb, ${st.color} 14%, #fff);color:${st.color}">${esc(st.text)}</span>
        <div style="flex:1;min-width:0;font-size:12.5px;color:var(--muted)">${esc(u.address || 'ünvan tapılmadı')}</div>
        <a href="https://www.google.com/maps/search/?api=1&query=${u.lat},${u.lon}" target="_blank" rel="noopener" style="font-size:12px;font-weight:700;color:var(--green);white-space:nowrap">Xəritədə aç</a>
      </div>
      <div class="sec"><h2>Günlük yol</h2><input type="date" id="udate" value="${UV.date}" max="${today()}" class="dateinp"></div>
      <div id="umap" class="mapframe"></div>
      ${d.track.length > 1 ? `<div class="card play"><button class="iconbtn" id="pbtn" aria-label="Oynat">${ic('play', 'sm')}</button><input type="range" id="pos" min="0" max="${d.track.length - 1}" value="${d.track.length - 1}" aria-label="Günün vaxtı"><b class="num" id="pinfo"></b></div>` : ''}
      <div class="statg" style="margin-top:12px">
        ${stat('truck', 'Gedilən yol', d.km + ' km', 'accent')}
        ${stat('clock', 'Hərəkətdə', dur(d.moveSec))}
        ${stat('pin', 'Dayanacaq', `${d.stops.length} · ${dur(d.stopSec)}`)}
        ${stat('alert', 'Maks. sürət', d.maxSpeed + ' km/s', d.maxSpeed > 110 ? 'debt' : '')}
        ${u.ignParam ? stat('rotate', 'Mühərrik işləyib', dur(d.engineSec)) + stat('coin', 'Boş işləmə', dur(d.idleSec), d.idleSec > 3600 ? 'debt' : '') : ''}
      </div>
      <div class="sec"><h2>${isToday ? 'Bu gün' : dlabel(UV.date)} — səfərlər və dayanacaqlar</h2><a>${d.points} siqnal</a></div>
      <div class="card">${line.map(x => x.stop
        ? lrow(`<b style="font-size:12px">${x.stop}</b>`, `${hm(x.from)} – ${hm(x.to)} · dayanıb ${dur(x.to - x.from)}`, x.address || 'ünvan tapılmadı', chev, 'stop', x.stop - 1, 'background:var(--amber);color:#fff')
        : lrow(ic('truck', 'sm'), `${hm(x.from)} – ${hm(x.to)} · ${x.km} km`, `yolda ${dur(x.to - x.from)} · maks. ${x.maxSpeed} km/s`, '', '', '', 'background:var(--green);color:#fff')).join('')
        || '<div class="empty">Bu gün üçün Wialon-da məlumat yoxdur</div>'}</div>
      <div class="sec"><h2>Maşının göstəriciləri</h2><a>Wialon</a></div>
      <div class="card" style="padding:4px 14px">
        ${kv('Dövlət nömrəsi', u.name)}${kv('Marka', u.model)}${kv('Sürücü', u.staff_name)}${kv('Zona', u.zone_id ? zn(u.zone_id) : '')}
        ${kv('Mühərrik (açar)', u.ignition == null ? '' : u.ignition ? 'işləyir' : 'sönülü')}
        ${kv('Akkumulyator', u.voltage != null ? u.voltage + ' V' + (u.voltage < 11.8 ? ' — zəifdir' : '') : '')}
        ${kv('Yürüş (odometr)', u.odometer != null ? u.odometer.toLocaleString('az') + ' km' : '')}
        ${kv('Motosaat', u.engineHours != null ? u.engineHours.toLocaleString('az') + ' saat' : '')}
        ${kv('GPS peykləri', u.sats)}${kv('GSM siqnalı', u.gsm)}${kv('Hündürlük', u.alt != null ? u.alt + ' m' : '')}
        ${kv('Son siqnal', u.time ? tlabel(u.time * 1000) : '')}
      </div>`,
    a: { stop: i => { const x = d.stops[i]; UV.map.setView([x.lat, x.lon], 16); UV.stops[i].openPopup(); $('#umap').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } },
  });
  $('#udate').onchange = e => { if (e.target.value) { UV.date = e.target.value; render(); } };
  UV.map?.remove(); UV.play = null;
  UV.map = mkMap('umap', r.tiles, [['map', 'Bütün yolu göstər', () => UV.fit()]]);
  const green = getComputedStyle(document.documentElement).getPropertyValue('--green').trim() || '#0f7a45';
  const ll = p => [p[0], p[1]]; // iz nöqtəsi [enlik, uzunluq, vaxt, sürət] — Leaflet yalnız ilk ikisini qəbul edir
  if (d.track.length > 1) L.polyline(d.track.map(ll), { color: green, weight: 4, opacity: .85 }).addTo(UV.map);
  UV.stops = d.stops.map((x, i) => L.marker([x.lat, x.lon], { icon: L.divIcon({ className: '', iconSize: [24, 24], iconAnchor: [12, 12], popupAnchor: [0, -10], html: `<div class="smark">${i + 1}</div>` }) })
    .addTo(UV.map).bindPopup(`<b>Dayanacaq ${i + 1}</b><br>${hm(x.from)} – ${hm(x.to)} · ${dur(x.to - x.from)}<br>${esc(x.address || '')}`));
  if (u.lat != null && isToday) L.marker([u.lat, u.lon], { zIndexOffset: 500, icon: carIcon(u, st, u.name) }).addTo(UV.map);
  // Yolun oynadılması: sürgü günün istənilən anındakı yeri və sürəti göstərir
  if (d.track.length > 1) {
    const ghost = L.marker(ll(d.track[d.track.length - 1]), { zIndexOffset: 400, icon: carIcon({ course: 0 }, st, '') }).addTo(UV.map), pos = $('#pos');
    const bearing = (a, b) => (Math.atan2((b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180), b[0] - a[0]) * 180 / Math.PI + 360) % 360;
    const show = () => { const i = +pos.value, p = d.track[i], q = d.track[Math.max(i - 1, 0)];
      ghost.setLatLng(ll(p)).setIcon(carIcon({ course: i ? bearing(q, p) : 0 }, st, ''));
      $('#pinfo').textContent = `${hm(p[2])} · ${p[3]} km/s`;
      if (UV.play && !UV.map.getBounds().contains(ll(p))) UV.map.panTo(ll(p)); };
    pos.oninput = show; show();
    $('#pbtn').onclick = () => {
      if (UV.play) { clearInterval(UV.play); UV.play = null; } else {
        if (+pos.value >= d.track.length - 1) pos.value = 0;
        UV.play = timer = setInterval(() => { if (!$('#pos') || +pos.value >= d.track.length - 1) { clearInterval(UV.play); UV.play = null; $('#pbtn') && ($('#pbtn').innerHTML = ic('play', 'sm')); return; } pos.value = +pos.value + 1; show(); }, 120);
      }
      $('#pbtn').innerHTML = ic(UV.play ? 'pause' : 'play', 'sm');
    };
  }
  const pts = d.track.length ? d.track : u.lat != null ? [[u.lat, u.lon]] : [];
  UV.fit = () => pts.length && UV.map.fitBounds(pts.map(p => [p[0], p[1]]), { padding: [30, 30], maxZoom: 16 });
  UV.fit();
};

// ── daha çox, idarəetmə ─────────────────────────────────────────────────────
views.more = () => {
  const p = P(), items = [];
  if (p.debts) items.push(['debts', 'alert', 'Borclar', 'Borclu müştərilər və məbləğlər']);
  if (p.calls) items.push(['calls', 'phone', 'Zəng mərkəzi', 'Passiv müştərilərə zəng']);
  if (p.gps) items.push(['gps', 'map', 'Canlı xəritə', 'Maşınların yeri (Wialon)']);
  items.push(['talk', 'video', 'Daxili zəng', 'İşçilərlə səsli və görüntülü zəng']);
  items.push(['cash', 'wallet', 'Kassa', 'Cibdə olan pul, xərclər']);
  if (p.reports) items.push(['reports', 'chart', 'Hesabatlar', 'Satış, sürücü və zona üzrə']);
  if (p.admin) items.push(['staff', 'shield', 'İşçilər', 'Sürücü və satıcı hesabları, icazələr'], ['zones', 'pin', 'Zonalar', 'Rayonlar və ərazilər'], ['products', 'drop', 'Məhsullar', 'Məhsul və qiymətlər']);
  items.push(['settings', 'gear', 'Ayarlar', 'Parametrlər və tətbiq yeniləməsi']);
  page({
    title: 'Daha çox',
    body: `<div class="card hello"><span class="ava">${ic(U().role === 'driver' ? 'truck' : U().role === 'super' ? 'shield' : 'user')}</span><div><b>${esc(U().name)}</b><div class="sub">${ROLE[U().role]} · ${esc(U().login)}</div></div></div>
      <div class="card" style="margin-top:11px">${items.map(([id, icon, t, s]) => lrow(art(ART[id], icon), t, s, '<span class="row-chevron">' + ic('forward', 'sm') + '</span>', 'open', id)).join('')}</div>
      <button class="btn ghost" style="margin-top:14px;color:var(--red);border-color:#f3cfcb" data-act="logout">Çıxış</button>`,
    a: { open: id => go(id), logout: async () => { if (S.outbox.length && !confirm(`${S.outbox.length} göndərilməmiş əməliyyat var. Çıxsanız, yenidən daxil olanda göndəriləcək. Davam edilsin?`)) return; await http('POST', 'logout').catch(() => {}); logoutLocal(); } },
  });
};

views.staff = async (_, current) => {
  loading('İşçilər');
  const rows = await get('staff');
  if (!current()) return;
  page({
    title: 'İşçilər',
    body: `<div class="card">${rows.map(s => lrow(ic(s.role === 'driver' ? 'truck' : s.role === 'super' ? 'shield' : 'user', 'sm'), s.name, `${ROLE[s.role]} · ${s.login}${s.zone_id ? ' · ' + zn(s.zone_id) : ''}`, s.active ? '' : '<span class="badge cancel">deaktiv</span>', 'edit', s.id)).join('')}</div>`,
    fab: `<button class="fab" style="bottom:20px" data-act="add" aria-label="Yeni işçi">${ic('plus')}</button>`,
    a: { add: () => go('staffForm', { role: 'seller', permissions: {}, active: true }), edit: id => go('staffForm', { ...rows.find(s => s.id === id) }) },
  });
};
views.staffForm = s => {
  const keep = () => { if ($('#sname')) Object.assign(s, { name: val('sname'), login: val('slogin'), password: $('#spass').value, phone: val('sphone'), zone_id: val('szone'), wialon_unit_id: val('swialon') }); document.querySelectorAll('[data-perm]').forEach(c => { s.permissions[c.dataset.perm] = c.checked; }); };
  const has = p => p in s.permissions ? s.permissions[p] : (ROLE_DEFAULTS[s.role] || []).includes(p);
  page({
    title: s.id ? 'İşçini redaktə et' : 'Yeni işçi',
    body: `<div class="eyebrow">MƏLUMAT</div>
      ${field('user', 'Ad, soyad', inp('sname', s.name))}
      ${field('at', 'Giriş (login)', inp('slogin', s.login, 'autocapitalize="none" autocomplete="off"'))}
      ${field('lock', s.id ? 'Yeni parol (dəyişmək üçün)' : 'Parol (ən azı 6 simvol)', inp('spass', s.password, 'type="text" autocomplete="off"'))}
      ${field('phone', 'Telefon', inp('sphone', s.phone, 'type="tel"'))}
      <div class="eyebrow">ROL</div>
      <div class="chips" style="margin:0 1px 12px">${[['driver', 'truck', 'Sürücü'], ['seller', 'user', 'Satıcı'], ['super', 'shield', 'Super admin']].map(([k, i, l]) => `<span class="chip ${s.role === k ? 'on' : ''}" data-act="role" data-arg="${k}">${l}</span>`).join('')}</div>
      ${field('pin', 'Əsas zona', sel('szone', zonesActive(), s.zone_id, 'Zonasız'), chev)}
      ${field('map', 'Wialon maşın adı və ya ID', inp('swialon', s.wialon_unit_id, 'placeholder="Canlı xəritə üçün"'))}
      ${s.role === 'super' ? '<div class="empty" style="padding:14px">Super admin bütün icazələrə malikdir</div>' : `<div class="eyebrow">İCAZƏLƏR</div><div class="card">${Object.entries(PERM_LABEL).map(([k, l]) => `<label class="check"><input type="checkbox" data-perm="${k}" ${has(k) ? 'checked' : ''}>${l}</label>`).join('')}</div>`}
      <label class="check" style="margin:10px 4px"><input type="checkbox" id="sactive" ${s.active ? 'checked' : ''}>Hesab aktivdir</label>`,
    foot: `<button class="btn primary" style="box-shadow:none" data-act="save">${ic('check', 'sm')}${s.id ? 'Yadda saxla' : 'İşçini yarat'}</button>`,
    a: {
      role: v => { keep(); s.role = v; s.permissions = {}; render(); },
      save: (_, el) => busy(el, async () => {
        keep();
        const body = { ...s, active: $('#sactive').checked, zone_id: s.zone_id || null, permissions: s.role === 'super' ? {} : s.permissions };
        if (!body.name || !body.login) return toast('Ad və login boş ola bilməz');
        if (!s.id && (body.password || '').length < 6) return toast('Parol ən azı 6 simvol olmalıdır');
        await send(s.id ? 'PUT' : 'POST', s.id ? 'staff/' + s.id : 'staff', body);
        S.boot = await get('bootstrap', true); toast('Saxlanıldı'); back();
      }),
    },
  });
};

views.zones = () => {
  page({
    title: 'Zonalar',
    body: `<div class="card">${S.boot.zones.map(z => lrow(ic('pin', 'sm'), z.name, z.active ? 'Aktiv' : 'Deaktiv', `<span class="tag" data-act="toggle" data-arg="${z.id}">${z.active ? 'söndür' : 'aktiv et'}</span>`, 'rename', z.id)).join('')}</div>`,
    fab: `<button class="fab" style="bottom:20px" data-act="add" aria-label="Yeni zona">${ic('plus')}</button>`,
    a: {
      add: async () => { const name = prompt('Yeni zonanın adı:'); if (name?.trim()) { await send('POST', 'zones', { name }); await reboot(); } },
      rename: async id => { const z = S.boot.zones.find(z => z.id === +id), name = prompt('Zonanın adı:', z.name); if (name?.trim() && name !== z.name) { await send('PUT', 'zones/' + id, { name, active: z.active }); await reboot(); } },
      toggle: async (id, el) => { el.dataset.act = ''; const z = S.boot.zones.find(z => z.id === +id); await send('PUT', 'zones/' + id, { name: z.name, active: !z.active }); await reboot(); },
    },
  });
};
async function reboot() { S.boot = await get('bootstrap', true); render(); }

views.products = () => {
  page({
    title: 'Məhsullar',
    body: `<div class="card">${S.boot.products.map(p => lrow(ic('drop', 'sm'), p.name, p.active ? (p.is_canister ? 'Bidonlu məhsul' : 'Aktiv') : 'Deaktiv', `<span class="rt num">${m(p.price)}</span>`, 'edit', p.id)).join('')}</div>`,
    fab: `<button class="fab" style="bottom:20px" data-act="add" aria-label="Yeni məhsul">${ic('plus')}</button>`,
    a: { add: () => go('productForm', { is_canister: true, active: true }), edit: id => go('productForm', { ...S.boot.products.find(p => p.id === +id) }) },
  });
};
views.productForm = p => {
  page({
    title: p.id ? 'Məhsulu redaktə et' : 'Yeni məhsul',
    body: `${field('drop', 'Ad', inp('pname', p.name))}${field('coin', 'Qiymət (₼)', inp('pprice', p.price ?? '', 'type="number" inputmode="decimal" min="0" step="0.01"'))}
      <label class="check" style="margin:4px"><input type="checkbox" id="pcan" ${p.is_canister ? 'checked' : ''}>Bidonlu məhsul (müştərinin bidon sayına təsir edir)</label>
      <label class="check" style="margin:4px"><input type="checkbox" id="pact" ${p.active ? 'checked' : ''}>Aktivdir</label>`,
    foot: `<button class="btn primary" style="box-shadow:none" data-act="save">${ic('check', 'sm')}Yadda saxla</button>`,
    a: { save: (_, el) => busy(el, async () => { await send(p.id ? 'PUT' : 'POST', p.id ? 'products/' + p.id : 'products', { name: val('pname'), price: val('pprice'), is_canister: $('#pcan').checked, active: $('#pact').checked }); S.boot = await get('bootstrap', true); toast('Saxlanıldı'); back(); }) },
  });
};

// ── ayarlar + tətbiq yeniləməsi ─────────────────────────────────────────────
const shell = () => window.XanApp ? { code: XanApp.versionCode(), name: XanApp.versionName() } : null;
views.settings = async (_, current) => {
  loading('Ayarlar');
  const rel = await get('app/version', true).catch(() => S.boot.release || {}), sh = shell(), st = S.boot.settings;
  if (!current()) return;
  const newer = rel.versionCode && sh && rel.versionCode > sh.code;
  page({
    title: 'Ayarlar',
    body: `${P().admin ? `<div class="eyebrow">PARAMETRLƏR</div>
      ${field('drop', 'Bidon dəyəri (₼)', inp('s_canister_price', st.canister_price, 'type="number" inputmode="decimal" min="0"'))}
      ${field('phone', 'Günlük zəng limiti', inp('s_daily_call_limit', st.daily_call_limit, 'type="number" inputmode="numeric" min="0"'))}
      ${field('clock', 'Passiv müştəri müddəti (gün)', inp('s_inactive_days', st.inactive_days, 'type="number" inputmode="numeric" min="1"'))}
      <button class="btn ghost" data-act="saveSettings">Parametrləri saxla</button>
      <div style="font-size:12px;color:var(--faint);margin:8px 4px">Məhsul qiymətləri: Daha çox → Məhsullar. Zonalar: Daha çox → Zonalar.</div>` : ''}
      <div class="eyebrow">TƏTBİQ YENİLƏMƏSİ</div>
      ${newer ? `<div class="card" style="border-color:var(--green-line);background:linear-gradient(135deg,var(--green-wash),#f4faf7)">
          <div style="display:flex;align-items:center;gap:11px"><span style="width:42px;height:42px;border-radius:12px;background:var(--green);color:#fff;display:flex;align-items:center;justify-content:center;flex:none">${ic('dl')}</span>
            <div><b style="font-size:14.5px">Yeni versiya hazırdır</b><div style="font-size:12.5px;color:var(--muted);margin-top:2px">v${esc(sh.name)} → <b class="num" style="color:var(--green-ink)">v${esc(rel.version)}</b> · xanliqlar.az</div></div></div>
          ${rel.notes ? `<div style="font-size:12px;color:var(--muted);margin:10px 0 0;white-space:pre-line">${esc(rel.notes)}</div>` : ''}
          <a class="btn primary" style="box-shadow:none;margin-top:12px;text-decoration:none" href="${esc(rel.apkUrl)}">${ic('rotate', 'sm')}İndi yenilə</a></div>` : ''}
      ${field('spark', 'Cari versiya', `<b class="num">${sh ? esc(sh.name) : 'Veb'}</b>`, `<span class="tag" data-act="check">${newer ? 'yeniləmə var' : 'yoxla'}</span>`)}
      ${!sh && rel.apkUrl ? `<a class="btn ghost" style="text-decoration:none" href="${esc(rel.apkUrl)}">${ic('dl', 'sm')}Android tətbiqini yüklə (v${esc(rel.version)})</a>` : ''}
      ${P().admin ? `<div class="eyebrow">YENİ VERSİYA DƏRC ET</div>
        <div class="card"><div style="font-size:12.5px;color:var(--muted);margin-bottom:10px">Hazırkı: ${rel.version ? `v${esc(rel.version)} (kod ${rel.versionCode})` : 'yoxdur'}</div>
          <input type="file" id="rfile" accept=".apk" style="font-size:13px;margin-bottom:10px;max-width:100%">
          <div class="row2">${field('spark', 'Versiya', inp('rver', '', 'placeholder="1.0.1"'))}${field('spark', 'Kod', inp('rcode', '', 'type="number" placeholder="2"'))}</div>
          ${field('callout', 'Yeniliklər', inp('rnotes', '', 'placeholder="Qısa təsvir"'))}
          <button class="btn ghost" data-act="publish">${ic('dl', 'sm')}Dərc et</button></div>` : ''}
      <button class="btn ghost" style="margin-top:14px;color:var(--red);border-color:#f3cfcb" data-act="logout">Çıxış</button>`,
    a: {
      check: () => { render(); toast('Yoxlanıldı'); },
      saveSettings: async () => { await send('PUT', 'settings', Object.fromEntries(['canister_price', 'daily_call_limit', 'inactive_days'].map(k => [k, val('s_' + k)]))); S.boot = await get('bootstrap', true); toast('Saxlanıldı'); },
      publish: (_, el) => busy(el, async () => {
        const f = $('#rfile').files[0];
        if (!f) return toast('APK faylı seçin');
        await http('PUT', `app/release?version=${encodeURIComponent(val('rver'))}&code=${encodeURIComponent(val('rcode'))}&notes=${encodeURIComponent(val('rnotes'))}`, f, true);
        toast('Yeni versiya dərc edildi'); render();
      }),
      logout: async () => { await http('POST', 'logout').catch(() => {}); logoutLocal(); },
    },
  });
};

// ── daxili zəng: işçilər arası səsli və görüntülü (WebRTC) ──────────────────
// Səs/görüntü cihazlar arasında birbaşa gedir; server yalnız siqnalları ötürür (rtc/poll, rtc/signal).
// ponytail: yalnız STUN — iki tərəf də sərt mobil NAT arxasındadırsa bağlantı qurulmaya bilər; onda serverə TURN (coturn) əlavə olunmalıdır.
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const RTC = { call: null, pc: null, local: null, remote: null, pending: [], looping: false };
const shellSpeaker = n => { try { window.XanApp?.speaker?.(n); } catch { /* köhnə qabıq */ } }; // 1 dinamik, 0 qulaqlıq, -1 zəng bitdi
const sig = (type, data) => http('POST', 'rtc/signal', { to: RTC.call.peer, call: RTC.call.id, type, data }).catch(() => ({}));
async function rtcLoop() {
  if (RTC.looping) return;
  RTC.looping = true;
  while (S.token) {
    try { for (const e of (await http('GET', 'rtc/poll')).events) await rtcEvent(e).catch(err => console.warn('rtc', err)); }
    catch { await new Promise(r => setTimeout(r, 5000)); }
  }
  RTC.looping = false;
}
function ring(on, incoming) {
  clearInterval(RTC.ringT); RTC.ringT = null; navigator.vibrate?.(0);
  if (!on) return;
  const beep = () => { try {
    const ctx = RTC.ac || (RTC.ac = new AudioContext()), o = ctx.createOscillator(), g = ctx.createGain();
    ctx.resume(); o.frequency.value = incoming ? 880 : 440; g.gain.value = .15; o.connect(g).connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + (incoming ? .35 : .9));
  } catch { /* səs yoxdur */ } if (incoming) navigator.vibrate?.([300, 150, 300]); };
  beep(); RTC.ringT = setInterval(beep, incoming ? 1300 : 3000);
}
const mediaErr = e => { const sh = shell();
  if (sh && sh.code < 5) return 'Zəng üçün tətbiqi yeniləyin: Ayarlar → İndi yenilə';
  return e.name === 'NotAllowedError' ? 'Mikrofon/kamera icazəsi verilməyib — telefonun ayarlarından icazə verin' : 'Mikrofon və ya kamera açılmadı'; };
async function media(video) {
  RTC.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: video ? { facingMode: RTC.facing = 'user', width: { ideal: 640 } } : false });
  RTC.spk = video; shellSpeaker(video ? 1 : 0);
}
function mkPc() {
  const pc = RTC.pc = new RTCPeerConnection({ iceServers: ICE });
  RTC.local.getTracks().forEach(t => pc.addTrack(t, RTC.local));
  pc.ontrack = e => { RTC.remote = e.streams[0]; if ($('#rv')) $('#rv').srcObject = RTC.remote; };
  pc.onicecandidate = e => e.candidate && sig('ice', e.candidate);
  pc.onconnectionstatechange = () => {
    if (!RTC.call || RTC.pc !== pc) return;
    if (pc.connectionState === 'connected' && RTC.call.state !== 'active') { RTC.call.state = 'active'; RTC.call.t0 = Date.now(); callUI(); }
    if (pc.connectionState === 'failed') { sig('end'); callClose('Bağlantı qurulmadı — şəbəkə birbaşa əlaqəyə imkan vermir'); }
  };
}
const drainIce = async () => { for (const c of RTC.pending.splice(0)) await RTC.pc.addIceCandidate(c).catch(() => {}); };
async function callStart(peer, name, video) {
  if (RTC.call) return toast('Artıq zəngdəsiniz');
  RTC.call = { id: uuid(), peer, name, video, out: true, state: 'calling' };
  callUI();
  try { await media(video); } catch (e) { return callClose(mediaErr(e)); }
  callUI();
  const r = await sig('invite', { video });
  if (!RTC.call) return;
  if (r.online === false) return callClose(`${name} hazırda tətbiqdə deyil — ona buraxılmış zəng kimi görünəcək`);
  ring(true, false);
  RTC.noAns = setTimeout(() => { sig('end'); callClose('Cavab verilmədi'); }, 40000);
}
async function rtcEvent(e) {
  const c = RTC.call;
  if (e.type === 'invite') {
    if (c) return http('POST', 'rtc/signal', { to: e.from, call: e.call, type: 'busy' }).catch(() => {});
    RTC.call = { id: e.call, peer: e.from, name: e.name, video: !!e.data?.video, out: false, state: 'ringing' };
    ring(true, true); callUI(); sig('ringing');
    RTC.noAns = setTimeout(() => callClose('Buraxılmış zəng: ' + e.name), 45000);
    return;
  }
  if (!c || e.call !== c.id) return;
  if (e.type === 'ringing') { if ($('#cstate')) $('#cstate').textContent = 'Zəng çalır…'; }
  else if (e.type === 'accept') {
    clearTimeout(RTC.noAns); ring(false); c.state = 'connecting'; callUI(); mkPc();
    const offer = await RTC.pc.createOffer(); await RTC.pc.setLocalDescription(offer); sig('offer', offer);
  } else if (e.type === 'offer' && RTC.pc) {
    await RTC.pc.setRemoteDescription(e.data); await drainIce();
    const answer = await RTC.pc.createAnswer(); await RTC.pc.setLocalDescription(answer); sig('answer', answer);
  } else if (e.type === 'answer' && RTC.pc) { await RTC.pc.setRemoteDescription(e.data); await drainIce(); }
  else if (e.type === 'ice') { if (RTC.pc?.remoteDescription) await RTC.pc.addIceCandidate(e.data).catch(() => {}); else RTC.pending.push(e.data); }
  else if (e.type === 'decline') callClose('Zəng rədd edildi');
  else if (e.type === 'busy') callClose(c.name + ' başqa zəngdədir');
  else if (e.type === 'end') callClose(c.state === 'ringing' ? 'Buraxılmış zəng: ' + c.name : 'Zəng bitdi');
}
function callClose(msg) {
  clearTimeout(RTC.noAns); clearInterval(RTC.tick); ring(false);
  RTC.local?.getTracks().forEach(t => t.stop()); RTC.pc?.close(); shellSpeaker(-1);
  Object.assign(RTC, { call: null, pc: null, local: null, remote: null, pending: [] });
  callUI();
  if (msg) toast(msg);
  if ((S.stack[S.stack.length - 1] || {}).name === 'talk') render();
}
const callActs = {
  accept: async () => {
    const c = RTC.call; clearTimeout(RTC.noAns); ring(false); c.state = 'connecting'; callUI();
    try { await media(c.video); } catch (e) { sig('decline'); return callClose(mediaErr(e)); }
    mkPc(); callUI(); sig('accept');
  },
  decline: () => { sig('decline'); callClose(); },
  hang: () => { sig('end'); callClose('Zəng bitdi'); },
  mute: () => { const t = RTC.local?.getAudioTracks()[0]; if (t) { t.enabled = !t.enabled; callUI(); } },
  cam: () => { const t = RTC.local?.getVideoTracks()[0]; if (t) { t.enabled = !t.enabled; callUI(); } },
  speaker: () => { RTC.spk = !RTC.spk; shellSpeaker(RTC.spk ? 1 : 0); callUI(); },
  flip: async () => { // ön/arxa kamera
    try {
      const ns = await navigator.mediaDevices.getUserMedia({ video: { facingMode: RTC.facing = RTC.facing === 'user' ? 'environment' : 'user', width: { ideal: 640 } } });
      const nt = ns.getVideoTracks()[0], old = RTC.local.getVideoTracks()[0];
      await RTC.pc?.getSenders().find(x => x.track?.kind === 'video')?.replaceTrack(nt);
      RTC.local.removeTrack(old); old.stop(); RTC.local.addTrack(nt); callUI();
    } catch { toast('Kamera dəyişdirilmədi'); }
  },
};
function callUI() {
  let el = $('#call'); const c = RTC.call;
  clearInterval(RTC.tick);
  if (!c) {
    if (!el) return;
    el.querySelectorAll('video').forEach(video => { video.srcObject = null; });
    el.classList.add('closing');
    setTimeout(() => { if (el.classList.contains('closing')) el.remove(); }, 180);
    return;
  }
  if (!el) {
    el = document.createElement('div'); el.id = 'call'; document.body.append(el);
    el.addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) Promise.resolve(callActs[b.dataset.c]()).catch(err => toast(err.message)); });
  }
  const label = { calling: 'Zəng edilir…', ringing: c.video ? 'Görüntülü zəng gəlir' : 'Səsli zəng gəlir', connecting: 'Qoşulur…', active: '00:00' }[c.state];
  const micOn = RTC.local?.getAudioTracks()[0]?.enabled !== false, camOn = RTC.local?.getVideoTracks()[0]?.enabled !== false;
  const btn = (act, icon, text, cls = '') => `<button data-c="${act}" class="${cls}" aria-label="${text}">${ic(icon)}<small>${text}</small></button>`;
  el.className = (c.video ? 'video ' : '') + c.state;
  el.innerHTML = `<video id="rv" autoplay playsinline></video><video id="lv" autoplay playsinline muted></video>
    <div class="cinfo"><div class="cav">${esc(initials(c.name))}</div><b>${esc(c.name)}</b><span id="cstate">${label}</span></div>
    <div class="cbtns">${c.state === 'ringing'
      ? btn('decline', 'hangup', 'Rədd et', 'red') + btn('accept', c.video ? 'video' : 'phone', 'Cavab ver', 'green')
      : btn('mute', 'mic', micOn ? 'Mikrofon' : 'Səssiz', micOn ? '' : 'off')
        + (window.XanApp?.speaker ? btn('speaker', 'speaker', 'Dinamik', RTC.spk ? 'on' : '') : '')
        + (c.video ? btn('cam', 'video', camOn ? 'Kamera' : 'Kamera bağlı', camOn ? '' : 'off') + btn('flip', 'rotate', 'Çevir') : '')
        + btn('hang', 'hangup', 'Bitir', 'red')}</div>`;
  $('#rv').srcObject = RTC.remote; $('#lv').srcObject = c.video ? RTC.local : null;
  if (c.state === 'active') RTC.tick = setInterval(() => { const n = Math.floor((Date.now() - c.t0) / 1000); if ($('#cstate')) $('#cstate').textContent = `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`; }, 1000);
}
views.talk = async (_, current) => {
  loading('Daxili zəng');
  const r = await get('rtc/peers');
  if (!current()) return;
  const name = id => (r.peers.find(p => p.id === id) || r.history.find(h => h.peer_id === id) || {}).name || (r.history.find(h => h.peer_id === id) || {}).peer_name;
  const status = h => h.status === 'answered' ? `danışıq ${Math.floor(h.seconds / 60)}:${String(h.seconds % 60).padStart(2, '0')}` : h.status === 'declined' ? 'rədd edildi' : h.status === 'busy' ? 'məşğul idi' : h.outgoing ? 'cavab verilmədi' : 'buraxılmış';
  const cbtn = (act, icon, id, label) => `<button class="iconbtn cbtn" data-act="${act}" data-arg="${esc(id)}" aria-label="${label}">${art(icon, icon)}</button>`;
  page({
    title: 'Daxili zəng',
    body: `<div class="sec"><h2>İşçilər</h2><a>${r.peers.filter(p => p.online).length} nəfər tətbiqdədir</a></div>
      <div class="card">${r.peers.map(p => lrow(esc(initials(p.name)), p.name, `${ROLE[p.role]} · ${p.online ? 'tətbiqdədir' : 'tətbiqdə deyil'}`,
        cbtn('audio', 'phone', p.id, 'Səsli zəng') + cbtn('video', 'video', p.id, 'Görüntülü zəng') + (p.phone ? `<a class="iconbtn cbtn" href="tel:${esc(p.phone)}" aria-label="Telefonla zəng">${ic('callout', 'sm')}</a>` : ''),
        '', '', p.online ? 'background:var(--green);color:#fff' : '')).join('') || '<div class="empty">Başqa işçi yoxdur — "İşçilər" bölməsindən əlavə edin</div>'}</div>
      <div class="sec"><h2>Son zənglər</h2></div>
      <div class="card">${r.history.map(h => lrow(ic(h.video ? 'video' : 'phone', 'sm'), h.peer_name, `${h.outgoing ? 'Gedən' : 'Gələn'} · ${status(h)} · ${tlabel(h.created_at)}`, chev,
        h.video ? 'video' : 'audio', h.peer_id, h.status === 'missed' && !h.outgoing ? 'background:var(--red-wash);color:var(--red)' : '')).join('') || '<div class="empty">Hələ zəng olmayıb</div>'}</div>
      <div style="font-size:11.5px;color:var(--faint);margin:10px 4px">Zəng internet üzərindən gedir və pulsuzdur. Qarşı tərəfin tətbiqi açıq olmalıdır — bağlıdırsa, zəng ona buraxılmış kimi görünür.</div>`,
    a: { audio: id => callStart(id, name(id), false), video: id => callStart(id, name(id), true) },
  });
};

// ── başlanğıc ───────────────────────────────────────────────────────────────
async function start() {
  try { S.boot = await get('bootstrap', true); } catch (e) { if (!S.token) return; if (!S.boot) { toast(e.message); return views.login(); } }
  notices.owner = U().id; notices.read = new Set(load('notice-read:' + U().id, []));
  flush(); rtcLoop(); syncNotices();
  setTab(tabs()[0][0]);
  const rel = S.boot.release, sh = shell();
  if (rel && sh && rel.versionCode > sh.code) { toast(`Yeni versiya var: v${rel.version}`); if (rel.mandatory) go('settings'); }
}
addEventListener('online', () => { syncNotices(); flush().then(() => S.token && S.boot && !S.stack.length && render()); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNotices(); });
setInterval(() => { if (!document.hidden) syncNotices(); }, 45000);
setInterval(flush, 30000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js?v=106').catch(() => {});
if (window.visualViewport && !CSS.supports('height', '100dvh')) {
  const viewport = window.visualViewport;
  const fitViewport = () => {
    if (viewport.scale === 1) document.documentElement.style.setProperty('--app-height', viewport.height + 'px');
  };
  viewport.addEventListener('resize', fitViewport);
  fitViewport();
}
S.token ? start() : views.login();
