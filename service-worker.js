const CACHE_NAME = 'muscle-timer-v4.21';
const ASSET_NAMES = ['style.css', 'app.js', 'store.js', 'native.js', 'icons.js', 'motion.js', 'exercises-db.js', 'session.js', 'weights.js', 'progress.js', 'vendor/supabase.js', 'sync.js', 'cloud.js', 'account.js', 'follow.js', 'sw-register.js', 'manifest.json', 'icon-192.svg', 'icon-512.svg', 'icon-180.png', 'floor.svg', 'vendor/chart.umd.js', 'vendor/capacitor.js', 'vendor/inter/inter-latin-opsz-normal.woff2', 'vendor/inter/inter-latin-ext-wght-normal.woff2'];
const ROOT = self.registration.scope;

self.addEventListener('install', e => {
  const urls = [ROOT].concat(ASSET_NAMES.map(n => new URL(n, ROOT).href));
  // "reload" skips the browser cache, which may still hold files of the previous version
  e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(urls.map(u => new Request(u, { cache: 'reload' })))));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE_NAME).map(x => caches.delete(x)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => {
    if (res.ok) { const c = res.clone(); caches.open(CACHE_NAME).then(ca => ca.put(e.request, c)); }
    return res;
  })));
});
