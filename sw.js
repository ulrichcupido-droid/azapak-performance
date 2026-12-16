/* Offline shell: the app opens without signal; data stays in the device browser. */
var C = 'azapak-clt-v5';
var FILES = ['./', 'index.html', 'styles.css?v=5', 'app.js?v=5', 'manifest.webmanifest', 'assets/azapak-logo.png', 'assets/icon-192.png', 'assets/icon-512.png', 'samples/employees_template.csv'];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(C).then(function (c) { return c.addAll(FILES); })); self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(caches.keys().then(function (k) { return Promise.all(k.filter(function (x) { return x !== C; }).map(function (x) { return caches.delete(x); })); })); self.clients.claim(); });
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(function (r) { var cp = r.clone(); caches.open(C).then(function (c) { c.put(e.request, cp); }); return r; }).catch(function () { return caches.match(e.request); }));
});
