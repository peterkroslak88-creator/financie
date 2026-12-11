// Service worker – vďaka nemu appka funguje aj bez internetu.
// Ukladá si LEN súbory samotnej appky. Tvoje dáta sú v databáze (IndexedDB)
// a service worker sa ich nikdy nedotýka – ani pri aktualizácii appky.
// Zoznam súborov a verziu v bloku nižšie vytvára príkaz `npm run build`.

// <precache>
const VERSION = '1.0.0-bc09b4fb85';
const FILES = [
  "./",
  "css/app.css",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",
  "icons/icon.svg",
  "index.html",
  "js/analysis.js",
  "js/backup-flow.js",
  "js/backup.js",
  "js/categories.js",
  "js/categorize.js",
  "js/category-flow.js",
  "js/db.js",
  "js/defaults.js",
  "js/format.js",
  "js/hash.js",
  "js/import-flow.js",
  "js/import/anonymize.js",
  "js/import/errors.js",
  "js/import/iban.js",
  "js/import/importer.js",
  "js/import/pdf-loader.js",
  "js/import/pdf-text.js",
  "js/import/tatra-pdf.js",
  "js/import/text.js",
  "js/main.js",
  "js/payment-filter.js",
  "js/storage.js",
  "js/sw-register.js",
  "js/transactions.js",
  "js/ui.js",
  "js/views/categories.js",
  "js/views/overview.js",
  "js/views/payment-list.js",
  "js/views/payments.js",
  "js/views/settings.js",
  "js/views/uncategorized.js",
  "manifest.webmanifest",
  "vendor/pdfjs/LICENSE.txt",
  "vendor/pdfjs/VERSION.txt",
  "vendor/pdfjs/pdf.min.mjs",
  "vendor/pdfjs/pdf.worker.min.mjs",
  "js/version.js"
];
// </precache>

const CACHE_PREFIX = 'financny-analytik-';
const CACHE_NAME = CACHE_PREFIX + VERSION;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

// Nová verzia sa zapne až po ťuknutí na „Aktualizovať“ v appke.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // appka iné adresy nepoužíva

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    if (request.mode === 'navigate') {
      return (await cache.match('./')) || (await cache.match('index.html')) || fetch(request);
    }
    return (await cache.match(request, { ignoreSearch: true })) || fetch(request);
  })());
});
