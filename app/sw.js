// Offline-Cache: App-Shell, Original-Vordrucke und PDF-Bibliothek werden beim Installieren vorgeladen.
// Bei neuen Dateien in ASSETS die VERSION erhöhen.
const VERSION = 'abnahme-v13';
const PDF_LIB = 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js';
const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/badges.js',
  'js/forms.js',
  'js/pdfexport.js',
  'js/app.js',
  'icons/favicon-32.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'img/badges/dsa-bronze.svg',
  'img/badges/seepferdchen.png',
  'img/badges/dsa-silber.svg',
  'img/badges/dsa-gold.svg',
  'img/badges/drsa-bronze.jpg',
  'img/badges/drsa-silber.jpg',
  'img/badges/drsa-gold.jpg',
  'img/badges/schnorchel.jpg',
  'forms/dsa-bronze.pdf',
  'forms/dsa-silber.pdf',
  'forms/dsa-gold.pdf',
  'forms/drsa-bronze.pdf',
  'forms/drsa-silber.pdf',
  'forms/drsa-gold.pdf',
  'forms/schnorchel.pdf',
  PDF_LIB,
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = e.request.url;

  // PDF-Bibliothek (feste Version): cache-first
  if (url === PDF_LIB) {
    e.respondWith(caches.match(url).then((hit) => hit || fetch(e.request)));
    return;
  }
  if (new URL(url).origin !== location.origin) return;

  // Eigene Dateien: network-first (online immer aktuell), offline aus dem Cache
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html')))
  );
});
