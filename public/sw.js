/*
 * Janet Store offline support.
 *
 * Strategy: NETWORK FIRST for every same-site GET. The cached copy is used only
 * when the network is unavailable, so an old or broken cached file can never
 * replace a working one (the previous cache-first worker could keep serving a
 * bad cached hero image after returning from Admin, and an install that failed
 * on one file left the older worker in control).
 *
 *  - API calls (api/...) are never cached: they are live data and may be private.
 *  - Precaching tolerates individual failures instead of failing the install.
 *  - Bump VERSION when files change; old caches are deleted on activation.
 */
const VERSION = 'janet-store-v8';
const PRECACHE = [
  'admin/content.html',
  'admin/index.html',
  'admin/inventory.html',
  'admin/orders.html',
  'admin/payments.html',
  'admin/products.html',
  'admin/reports.html',
  'admin/transactions.html',
  'admin/users.html',
  'assets/css/styles.css',
  'assets/data/site-content.json',
  'assets/fonts/bricolage-grotesque-latin-ext-wght-normal.woff2',
  'assets/fonts/bricolage-grotesque-latin-wght-normal.woff2',
  'assets/fonts/plus-jakarta-sans-latin-ext-wght-normal.woff2',
  'assets/fonts/plus-jakarta-sans-latin-wght-normal.woff2',
  'assets/icons/icon-192.png',
  'assets/icons/icon-512.png',
  'assets/icons/icon-maskable-512.png',
  'assets/icons/icon.svg',
  'assets/images/hero-products.webp',
  'assets/images/products/candies.webp',
  'assets/images/products/canned-goods.webp',
  'assets/images/products/detergent.webp',
  'assets/images/products/instant-noodles.webp',
  'assets/images/products/placeholder.svg',
  'assets/images/products/rice.webp',
  'assets/images/products/snack-chips.webp',
  'assets/images/products/soap.webp',
  'assets/images/products/soft-drink.webp',
  'assets/images/products/soy-sauce.webp',
  'assets/js/admin.js',
  'assets/js/app.js',
  'assets/js/content-editor.js',
  'assets/js/core.js',
  'assets/js/data.js',
  'assets/js/icons.js',
  'assets/js/pos.js',
  'assets/js/pwa.js',
  'assets/js/site.js',
  'cart.html',
  'checkout.html',
  'index.html',
  'login.html',
  'manifest.webmanifest',
  'order-status.html',
  'pos.html',
  'products.html',
  'visit.html',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) =>
        Promise.allSettled(PRECACHE.map((url) => cache.add(new Request(url, { cache: 'reload' }))))
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

const scopePath = new URL(self.registration.scope).pathname;

/** Only complete, same-origin, non-redirected answers are worth keeping. */
const cacheable = (response) =>
  response && response.ok && response.status === 200 && response.type === 'basic' && !response.redirected;

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith(scopePath + 'api/')) return; // live data: browser handles it normally

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (cacheable(response)) {
          const copy = response.clone();
          caches.open(VERSION).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const isPage = request.mode === 'navigate';
        const hit = await caches.match(request, { ignoreSearch: isPage });
        if (hit) return hit;
        if (isPage) {
          const home = await caches.match(new URL('index.html', self.registration.scope).href);
          if (home) return home;
        }
        return Response.error();
      })
  );
});
