// Tətbiq qabığı: əvvəl şəbəkə, sonra offline keş. API və APK bu keşdən keçmir.
const CACHE = 'xan-shell-v106';
const ART = ['overview', 'orders', 'customers', 'more', 'wallet', 'debt', 'headset', 'staff',
  'zones', 'settings', 'map', 'route', 'phone', 'video', 'transit', 'bottle', 'mountains'].map(n => 'art/r105/' + n + '.webp');
const SHELL = ['./', 'app.js', 'app.css', 'icon.svg', 'logo.png', 'manifest.webmanifest',
  'art/r105/sans.woff2', 'art/r105/sans-bold.woff2', 'art/r105/serif-bold.woff2', ...ART];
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
