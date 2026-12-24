// Tətbiq qabığı: əvvəl şəbəkə, sonra offline keş. API və APK bu keşdən keçmir.
const CACHE = 'xan-shell-v1710';
const SHELL = ['./', ...['core', 'db', 'net', 'shell', 'orders', 'customers', 'finance', 'followups', 'plan', 'reports', 'map', 'admin', 'calls', 'sync', 'main'].map(n => 'js/' + n + '.js'), 'app.css', 'icon.svg', 'logo.png', 'manifest.webmanifest', 'fonts/sans-400.woff2', 'fonts/sans-500.woff2',
  ...['overview', 'orders', 'customers', 'more', 'wallet', 'debt', 'headset', 'staff', 'zones', 'settings', 'map', 'route', 'phone', 'video', 'transit', 'bottle'].map(n => 'art/r105/' + n + '.webp')];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith('xan-shell-') && key !== CACHE).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  if (request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)
    || url.pathname.includes('/api/') || url.pathname.includes('/releases/')) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (response.ok) {
        const key = request.mode === 'navigate' ? scope.href : request;
        await cache.put(key, response.clone()).catch(() => {});
      }
      return response;
    } catch {
      const cached = await cache.match(request, { ignoreSearch: true });
      return cached || (request.mode === 'navigate' && await cache.match(scope.href)) || Response.error();
    }
  })());
});
