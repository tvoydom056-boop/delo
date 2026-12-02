const cacheName = 'arc-local-shell-v1';
const files = ['/', '/index.html', '/favicon.svg', '/manifest.webmanifest', '/src/app.mjs', '/src/ui.mjs', '/src/forms.mjs', '/src/quick.mjs', '/src/storage.mjs', '/src/domain.mjs', '/src/demo.mjs', '/src/views.mjs', '/src/sections.mjs', '/src/styles.css', '/src/sections.css', '/assets/fonts/inter-regular.woff', '/assets/fonts/inter-medium.woff', '/assets/fonts/inter-semibold.woff', '/assets/fonts/inter-bold.woff'];
self.addEventListener('install', event => { event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files)).then(() => self.skipWaiting())); });
self.addEventListener('activate', event => { event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== cacheName).map(key => caches.delete(key)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(fetch(event.request).then(response => {
    if (response.ok && files.includes(url.pathname)) { const copy = response.clone(); event.waitUntil(caches.open(cacheName).then(cache => cache.put(event.request, copy))); }
    return response;
  }).catch(async () => (await caches.match(event.request)) || (event.request.mode === 'navigate' ? caches.match('/index.html') : Response.error())));
});
