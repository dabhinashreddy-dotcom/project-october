// ============================================================================
// Offline Support & Service Worker Registration
// ============================================================================

// Register service worker
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js')
    .then(reg => console.log('SW registered', reg))
    .catch(err => console.log('SW failed', err));
}

// Request IndexedDB permissions and init
window.db.initOfflineDB().then(() => {
  console.log('Offline DB ready');
}).catch(err => {
  console.log('Offline DB init skipped', err);
});

// Periodic sync when online
setInterval(() => {
  if (navigator.onLine) {
    window.db.syncOfflineData();
  }
}, 30000);

// Initial sync on load
window.addEventListener('load', () => {
  if (navigator.onLine) {
    window.db.syncOfflineData();
  }
});