// ============================================================================
// Service Worker - Offline Caching
// ============================================================================

const CACHE_NAME = 'waffle-bill-v1';
const ASSETS = [
  './',
  './index.html',
  './dashboard.html',
  './billing.html',
  './css/style.css',
  './css/dark-mode.css',
  './css/billing.css',
  './js/supabase-client.js',
  './js/auth.js',
  './js/db.js',
  './js/billing.js',
  './manifest.json'
];

// Install - cache assets
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS))
  );
});

// Activate - clean old caches
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
});

// Fetch - serve from cache, fallback to network
self.addEventListener('fetch', (e) => {
  e.respondWith(
    caches.match(e.request).then(cached => {
      return cached || fetch(e.request).catch(() => cached);
    })
  );
});