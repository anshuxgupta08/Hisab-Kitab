/* GrainLedger service worker: works offline after the first visit. Bump VERSION when you change any file. */
const VERSION = 'grainledger-v1';
const FILES = ["./", "index.html", "style.css", "manifest.webmanifest", "accounts.js", "app.js", "backup.js", "billing.js", "dashboard.js", "finance.js", "home.js", "inventory.js", "parties.js", "reports.js", "returns.js", "storage.js", "transactions.js", "transport.js", "ui.js", "lib/exceljs.min.js", "lib/jspdf.umd.min.js", "icon-192.png", "icon-512.png", "apple-touch-icon.png"];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => {
    const net = fetch(req).then((res) => { if (res && res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); } return res; }).catch(() => hit || caches.match('index.html'));
    return hit || net;
  }));
});
