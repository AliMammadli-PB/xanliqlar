'use strict';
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
    if (body.getAttribute('aria-busy') !== 'true') return toast(e.message); // məzmun ekrandadır — yerində qalsın
    const net = isNet(e);
    body.setAttribute('aria-busy', 'false');
    body.innerHTML = `<div class="state" role="alert">${ic(net ? 'offline' : 'alert')}<b>${net ? 'İnternet bağlantısı yoxdur' : 'Yüklənmədi'}</b><p>${esc(net ? 'Bağlantını yoxlayıb yenidən cəhd edin.' : e.message)}</p><button class="btn tonal" data-act="retry">Yenidən cəhd et</button></div>`;
    acts.retry = render; haptic(2);
  });
}
function go(name, arg) { S.stack.push({ name, arg }); history.pushState({}, ''); render(); }
window.xanCloseOverlay = () => {
  const open = [...document.querySelectorAll('dialog.sheet[open]')].pop();
  if (open) { open.shut(); return true; }
  if (!document.querySelector('.mapframe.full')) return false;
  GV.map?.exitFull?.(); UV.map?.exitFull?.();
  return true;
};
function back() { if (!window.xanCloseOverlay() && S.stack.length) history.back(); }
const netBanner = () => $('#app .offline')?.toggleAttribute('hidden', !netOff());
addEventListener('offline', () => { netBanner(); paintSync(); }); addEventListener('online', () => { netBanner(); paintSync(); });
// Sinxron nişanı: oflayn / göndərilir / alınmadı / gözləyir. Hər şey göndərilibsə və internet varsa görünmür.
const SYNC_UI = { offline: ['offline', 'Oflayn'], syncing: ['rotate', 'Göndərilir'], failed: ['alert', 'Alınmadı'], pending: ['rotate', 'Gözləyir'] };
function syncChip() {
  const st = syncState(), n = S.outbox.length;
  if (st === 'online' || (st === 'offline' && !n)) return '<span id="sync-chip" hidden></span>';
  return `<button class="sync s-${st}" id="sync-chip" data-act="sync" aria-label="Sinxronizasiya: ${SYNC_UI[st][1]}${n ? ', ' + n + ' əməliyyat' : ''}">${ic(SYNC_UI[st][0], 'sm')}${n || ''}</button>`;
}
function paintSync() {
  const el = $('#sync-chip');
  if (el) el.outerHTML = syncChip();
  paintNotices();
  if (currentView().name === 'sync' && S.boot && S.token) render();
}
function setTab(name) { if (S.tab !== name || S.stack.length) page.nav = { dir: 'tab', at: performance.now() }; S.tab = name; S.stack = []; render(); }
addEventListener('popstate', () => { S.stack.pop(); if (S.token && S.boot) render(); });
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = acts[el.dataset.act];
  if (!fn) return;
  if (el.matches('button, .chip, .tag, .lrow, .order')) haptic();
  Promise.resolve(fn(el.dataset.arg, el)).catch(err => { haptic(2); toast(err.message); });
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
  if (p.orders || p.deliver) t.push(['orders', 'Sifarişlər', 'box']);
  if (p.customers) t.push(['customers', 'Müştərilər', 'users']);
  if (p.calls && !p.reports) t.push(['calls', 'Zəng', 'phone']);
  if (p.deliver && !p.orders) t.push(['cash', 'Kassa', 'wallet']);
  return [...t.slice(0, 4), ['more', 'Daha çox', 'menu']];
}
// Səhifə çərçivəsi. Kök tablarda alt naviqasiya, alt səhifələrdə "geri".
function page({ title, sub = '', body, foot = '', fab = '', a = {}, pending = false, flush: bleed = false }) {
  const isSub = S.stack.length > 0, view = currentView();
  const root = $('#app'), key = `${view.name}:${typeof view.arg === 'object' ? view.arg?.id ?? '' : view.arg ?? ''}`;
  const changed = root.dataset.page !== key || root.dataset.pending === 'true';
  const scroll = !pending && !changed ? (root.querySelector('.body')?.scrollTop || 0) : 0;
  // İrəli/geri keçid animasiyası; skelet tez əvəz olunanda animasiya qaldığı yerdən davam edir
  const depth = S.stack.length, now = performance.now();
  if (root.dataset.depth != null && +root.dataset.depth !== depth) page.nav = { dir: depth > +root.dataset.depth ? 'fwd' : 'bwd', at: now };
  const nav = page.nav && now - page.nav.at < 240 ? page.nav : null;
  root.dataset.page = key; root.dataset.pending = String(pending); root.dataset.depth = depth;
  const sync = syncChip();
  root.innerHTML = `
    <header class="topbar${isSub ? ' sub' : ''}">
      ${isSub ? `<button class="iconbtn" data-act="back" aria-label="Geri">${ic('back')}</button>` : '<span class="mark"><img src="logo.png" alt="" width="28" height="26"></span>'}
      <h1 id="screen-title">${title}${sub ? `<small>${sub}</small>` : ''}</h1>
      <div class="topbar-actions">${sync}${fab}<button class="iconbtn notice-toggle" id="notice-toggle" data-act="notices" aria-label="Bildirişlər" aria-haspopup="dialog">
        ${ic('bell')}<span class="notice-count" id="notice-count" aria-hidden="true" hidden></span>
      </button></div>
    </header>
    <div class="offline" role="status" ${netOff() ? '' : 'hidden'}>${ic('offline', 'sm')}İnternet yoxdur — cihazdakı məlumat göstərilir, dəyişikliklər sonra göndəriləcək</div>
    <main class="body${bleed ? ' flush' : ''}${nav ? ' ' + nav.dir : ''}" ${nav ? `style="animation-delay:-${Math.round(now - nav.at)}ms"` : ''} aria-labelledby="screen-title" aria-busy="${pending}">${body}</main>
    ${foot ? `<div class="foot">${foot}</div>` : ''}
    ${`<nav class="nav${isSub ? ' deep' : ''}" aria-label="Əsas menyu"><span class="nav-brand"><img src="logo.png" alt="" width="34" height="31">Xanlıqlar</span>${tabs().map(([id, label, icon]) => `<button type="button" data-act="tab" data-arg="${id}" ${S.tab === id ? 'class="on" aria-current="page"' : ''}><span class="nav-icon">${ic(icon)}</span><span>${label}</span></button>`).join('')}</nav>`}`;
  acts = { back, tab: setTab, notices: showNotices, sync: () => { if (currentView().name !== 'sync') go('sync'); }, ...a };
  if (scroll) root.querySelector('.body').scrollTop = scroll;
  focusActions(root);
  paintNotices();
}
// Skelet ekranın öz quruluşunu təkrarlayır: icmal, siyahı və ya profil
const SK_ROW = '<div class="r"><i></i><div><i></i><i></i></div></div>';
const SK = {
  dash: '<i class="h"></i><div class="t2"><i></i><i></i></div><i class="c"></i>' + SK_ROW.repeat(3),
  list: '<i class="s"></i><i class="g"></i>' + SK_ROW.repeat(8),
  detail: '<div class="p"><i></i><div><i></i><i></i></div></div><div class="t2"><i></i><i></i></div><div class="t2"><i></i><i></i></div>' + SK_ROW.repeat(4),
};
const SK_OF = { dash: 'dash', reports: 'dash', cash: 'dash', debts: 'dash', customer: 'detail', order: 'detail', noticeOrder: 'detail', unit: 'detail', settings: 'detail' };
const loading = (title, flush = false) => page({ title, pending: true, flush, body: flush ? '' : `<div class="sk" role="status" aria-label="Yüklənir">${SK[SK_OF[currentView().name] || 'list']}</div>` });
// Boş vəziyyət: ikon, nə olduğu, nə etmək olar
const empty = (icon, title, text = '', action = '') => `<div class="empty"><span class="ei">${ic(icon)}</span><b>${title}</b>${text ? `<p>${text}</p>` : ''}${action}</div>`;
// Əsas göstərici lövhəsi: böyük rəqəm + (istəyə görə) irəliləyiş və kiçik göstəricilər
const hero = (label, value, { bar, stats = [] } = {}) => `<section class="hero"><span class="hl">${label}</span><b class="hv num">${value}</b>
  ${bar ? `<div class="hbar"><span>${bar[0]}</span><div class="progress"><i style="width:${bar[2] ? bar[1] / bar[2] * 100 : 0}%"></i></div><b class="num">${bar[1]} / ${bar[2]}</b></div>` : ''}
  ${stats.length ? `<div class="hs">${stats.map(([l, v, cls = '']) => `<div><span>${l}</span><b class="num ${cls}">${v}</b></div>`).join('')}</div>` : ''}</section>`;
// Süzgəc çipi: toxunanda alt vərəqdə seçim siyahısı açılır
const pickChip = (act, label, all, set) => `<button type="button" class="chip${set ? ' set' : ''}" data-act="${act}" aria-haspopup="dialog"><span>${esc(set ? label : all)}</span>${chev}</button>`;
const field = (icon, label, inner, extra = '', cls = '') => `<label class="field ${cls}"><span class="ic">${ic(icon, 'sm')}</span><div class="t"><small>${label}</small>${inner}</div>${extra}</label>`;
const inp = (id, val = '', attrs = '') => `<input id="${id}" value="${esc(val)}" ${attrs}>`;
const sel = (id, opts, val, first) => `<select id="${id}">${first != null ? `<option value="">${first}</option>` : ''}${opts.map(o => `<option value="${esc(o.id)}" ${String(o.id) === String(val ?? '') ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select>`;
const val = id => $('#' + id).value.trim();
const chev = ic('chev', 'sm'), next = ic('next', 'sm');
const zonesActive = () => S.boot.zones.filter(z => z.active);
const lrow = (av, title, sub, right, act, arg, avCls = '') => `<div class="lrow" ${act ? `data-act="${act}" data-arg="${esc(arg)}"` : ''}><span class="av ${avCls}">${av}</span><div class="mn"><b>${esc(title)}</b><small>${esc(sub)}</small></div>${right}</div>`;
async function busy(el, fn) { el.disabled = true; el.classList.add('busy'); try { await fn(); } finally { el.disabled = false; el.classList.remove('busy'); } }

// ── bildirişlər ─────────────────────────────────────────────────────────────
// 1.1.1+ APK: arxa fon xidməti (LinkService) tətbiq görünməyəndə zəngi və yeni sifarişi özü göstərir
const nativeBg = () => { try { return !!window.XanApp?.bg?.(); } catch { return false; } };
const shellNotify = (title, text, tag) => { try { window.XanApp?.notify?.(String(title), String(text || ''), String(tag || '')); } catch { /* köhnə qabıq */ } };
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
    label: S.outbox.some(o => o.state === 'failed') ? 'Göndərilməyən əməliyyat var' : S.outbox.length + ' əməliyyat göndərilməyi gözləyir', detail: 'Sinxronizasiyanı aç' });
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
  const icon = { order: 'box', missed: 'phone', release: 'dl', queue: 'rotate' };
  list.innerHTML = items.length ? items.map(item => `
    <button type="button" class="notice-row${notices.read.has(item.key) ? '' : ' unread'}" data-notice-key="${esc(item.key)}">
      <span class="av">${ic(icon[item.kind] || 'bell', 'sm')}</span>
      <span class="notice-copy"><strong>${esc(item.label)}</strong><small>${esc(item.detail)}${item.at ? ' · ' + esc(tlabel(item.at)) : ''}</small></span>
      ${next}
    </button>`).join('') : (notices.error ? empty('offline', esc(notices.error)) : notices.loaded ? empty('bell', 'Bildiriş yoxdur', 'Yeni sifariş və buraxılmış zənglər burada görünəcək.') : '<div class="sk">' + SK_ROW.repeat(3) + '</div>');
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
    if (notices.loaded && fresh && document.hidden && !nativeBg()) shellNotify(fresh.label, fresh.detail, fresh.key); // tətbiq arxa fondadır → sistem bildirişi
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
  dialog.after = after; dialog.shut();
  return true;
}

function openNotice(item) {
  readNotices([item.key]);
  closeNotices(() => {
    if (item.kind === 'order') go('noticeOrder', item.id);
    else if (item.kind === 'missed') go('talk');
    else if (item.kind === 'release') go('settings');
    else go('sync');
  });
}

function showNotices() {
  if ($('#notice-dialog')?.open) return;
  const dialog = sheet(`<h2 id="notice-title">Bildirişlər</h2><div id="notice-list" class="notice-list"></div>
    <button class="btn ghost sm" id="notice-mark" type="button" data-notice-control="read" hidden>Hamısını oxunmuş et</button>`,
    () => { $('#notice-toggle')?.focus(); dialog.after?.(); });
  dialog.id = 'notice-dialog'; dialog.setAttribute('aria-labelledby', 'notice-title');
  dialog.addEventListener('click', e => {
    if (e.target.closest('[data-notice-control="read"]')) return readNotices(noticeItems().map(item => item.key));
    const key = e.target.closest('[data-notice-key]')?.dataset.noticeKey;
    const item = noticeItems().find(row => row.key === key);
    if (item) openNotice(item);
  });
  paintNotices();
  syncNotices();
}

// ── giriş ───────────────────────────────────────────────────────────────────
views.login = () => {
  renderVersion++;
  delete $('#app').dataset.page;
  delete $('#app').dataset.pending;
  $('#app').innerHTML = `
    <form class="login" id="lf">
      <span class="logo"><img src="logo.png" alt="Qazax Xanlıqlar" width="70" height="64"></span>
      <h1>Xanlıqlar</h1>
      <p>Çatdırılma və sürücülərin idarəsi</p>
      ${field('at', 'Login', '<input id="login" autocomplete="username" autocapitalize="none" required>')}
      ${field('lock', 'Parol', '<input id="password" type="password" autocomplete="current-password" required>', `<button type="button" class="iconbtn" id="pw-eye" aria-label="Parolu göstər" aria-pressed="false">${ic('eye')}</button>`)}
      <div class="err" id="err" role="alert"></div>
      <button class="btn primary" id="lb">Daxil ol</button>
    </form>`;
  $('#pw-eye').onclick = e => { const p = $('#password'), show = p.type === 'password'; p.type = show ? 'text' : 'password'; e.currentTarget.setAttribute('aria-pressed', show); };
  $('#lf').onsubmit = async e => {
    e.preventDefault();
    await busy($('#lb'), async () => {
      try {
        const r = await http('POST', 'login', { login: val('login'), password: $('#password').value });
        S.token = r.token; Secure.set(r.token); useAccount(r.user);
        await start();
      } catch (err) { haptic(2); $('#err').textContent = isNet(err) ? 'İnternet yoxdur. Bu cihazda ilk giriş üçün bağlantı lazımdır.' : err.message; }
    });
  };
};
