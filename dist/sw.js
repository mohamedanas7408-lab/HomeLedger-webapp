'use strict';

const scope = self.registration.scope;
const cachePrefix = 'homeledger:' + scope + ':';
const cacheName = cachePrefix + '4';
const appShell = new URL('./index.html', scope).href;
const files = [
  'index.html', 'styles.css', 'app.js', 'auth.js', 'language.js', 'reports.js',
  'receipt.js', 'receipt-files.js', 'maintenance.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
  'ocr/tesseract.min.js', 'ocr/assets.js', 'pdf/pdf-lib.min.js',
].map(path => new URL(path, scope).href);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files)));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(cachePrefix) && key !== cacheName)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  const navigation = request.mode === 'navigate' && url.origin === new URL(scope).origin &&
    [new URL(scope).pathname, new URL(appShell).pathname].includes(url.pathname);
  if (request.method !== 'GET' || (!navigation && !files.includes(request.url))) return;
  const cacheKey = navigation ? appShell : request.url;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    let response;
    try {
      response = await fetch(request);
    } catch {
      return await cache.match(cacheKey) ?? Response.error();
    }
    if (response.ok) {
      try {
        await cache.put(cacheKey, response.clone());
      } catch {
        // A full cache does not prevent HomeLedger from loading online.
      }
    }
    return response;
  })());
});
