'use strict';

const scope = self.registration.scope;
const cachePrefix = 'homeledger:' + scope + ':';
const cacheName = cachePrefix + '22';
const files = [
  'styles.css?v=opening-forward', 'app.js?v=property', 'auth.js?v=22', 'language.js?v=profile-images', 'reports.js',
  'receipt.js', 'receipt-files.js', 'maintenance.js?v=property', 'property-data.js', 'property-workspace.js?v=3',
  'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
  'ocr/tesseract.min.js', 'ocr/assets.js', 'pdf/pdf-lib.min.js',
].map(path => new URL(path, scope).href);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(cachePrefix) && key !== cacheName)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || !files.includes(request.url)) return;
  const cacheKey = request.url;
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
