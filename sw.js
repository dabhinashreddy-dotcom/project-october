// ============================================================================
// NARIUS By Abhinash - Service Worker - Offline Caching
// ============================================================================

const CACHE_NAME = 'narius-bill-v1';
const ASSETS = [
  './',
  './index.html',
  './dashboard.html',
  './billing.html',
  './css/style.css',
  './css/dark-mode.css',
  './css/billing.css',
  './js/supabase-client.js',
  './js/login.js',
  'js/db.js',
  'js/billing.js',
  './manifest.json',
  './favicon.svg'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS)));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
  ));
});

self.addEventListener('fetch', (e) => {
  e.respondWith(
    caches.match(e.request).then(cached => cached || fetch(e.request).catch(() => cached))
  );
});
