'use strict';
// ── başlanğıc ───────────────────────────────────────────────────────────────
async function start() {
  S.outbox = loadOutbox(); S.done = kv.get('done', {});
  // Onlayn: serverdən. Oflayn: əvvəl giriş etmiş hesabın cihazdakı nüsxəsi ilə açılır (get() keşə düşür).
  try { S.boot = await get('bootstrap'); } catch (e) {
    if (!S.token) return;
    toast(isNet(e) ? 'İnternet yoxdur. Bu cihazda ilk açılış üçün bağlantı lazımdır.' : e.message); return EMBED ? parent.xanPanelRenew?.() : views.login();
  }
  if (S.boot.user.id !== S.uid) useAccount(S.boot.user);
  notices.owner = U().id; notices.read = new Set(load('notice-read:' + U().id, []));
  rtcLoop(); syncNotices(); loadIce();
  flush().then(() => syncDown(true));
  EMBED ? xanOpen(parent.xanPanelView || ['orders']) : setTab(tabs()[0][0]);
  const rel = S.boot.release, sh = shell();
  if (rel && sh && !EMBED && rel.versionCode > sh.code) { toast(`Yeni versiya var: v${rel.version}`); if (rel.mandatory) go('settings'); }
}
// Sayt paneli bölməni buradan açır: ['cash'], ['cash', 'expense'], ['orders', 'newOrder', müştəri id]
window.xanOpen = async ([tab, view, customer]) => {
  if (!S.token || !S.boot) return; // hələ yüklənir — start() özü açacaq
  document.querySelectorAll('dialog.sheet[open]').forEach(d => d.shut());
  setTab(tab);
  if (!view) return;
  if (view === 'custForm') { // redaktə: "geri" və "yadda saxla" müştərinin tam kartına qayıdır
    if (!customer) return go(view, null);
    try { const c = await get('customers/' + customer); go('customer', +customer); go(view, c); } catch (e) { toast(e.message); }
    return;
  }
  if (view === 'staffForm') return go(view, { role: 'seller', permissions: {}, active: true });
  try { go(view, view === 'customer' ? +customer : customer ? { customer: await get('customers/' + customer) } : {}); } catch (e) { toast(e.message); }
};
addEventListener('online', reconnect);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { syncNotices(); flush(); liveRefresh(); if (RTC.call?.state === 'ringing' && !RTC.ringT) ring(true, true); } });
setInterval(() => { if (!document.hidden) syncNotices(); }, 45000);
setInterval(flush, 30000);
window.xanOnline = reconnect; // APK: şəbəkə qayıdanda qabıq çağırır (WebView arxa fonda "online" hadisəsini gecikdirə bilər)

// Brauzerdə (və interfeysi saytdan yükləyən köhnə 1.0.x APK-da) xidmət işçisi qabığı keşləyir.
// 1.1.0+ APK-da interfeys paketin içindədir → işçi lazım deyil, köhnəsi silinir.
if ('serviceWorker' in navigator) {
  if (Secure.native()) { navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {}); window.caches?.keys().then(ks => ks.forEach(k => caches.delete(k))).catch(() => {}); }
  else navigator.serviceWorker.register('sw.js?v=1717').catch(() => {});
}
if (window.visualViewport && !CSS.supports('height', '100dvh')) {
  const viewport = window.visualViewport;
  const fitViewport = () => {
    if (viewport.scale === 1) document.documentElement.style.setProperty('--app-height', viewport.height + 'px');
  };
  viewport.addEventListener('resize', fitViewport);
  fitViewport();
}
DB.ready.then(() => {
  migrateLegacy();
  navigator.storage?.persist?.().catch(() => {}); // brauzer yer azalanda bazanı silməsin
  S.token = Secure.get();
  S.token ? start() : EMBED ? parent.xanPanelRenew?.() : views.login();
});
