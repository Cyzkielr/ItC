/*
 * Offline support: caches the static pages and assets listed below (an offline shell only).
 * Orders, POS sales, payments and stock changes never work offline.
 * Bump VERSION whenever you change any file, so phones fetch the new copy,
 * and add any new page or asset to PRECACHE.
 */
const VERSION = 'tindahan-v6';
const PRECACHE = [
  'admin/index.html',
  'admin/inventory.html',
  'admin/orders.html',
  'admin/payments.html',
  'admin/products.html',
  'admin/reports.html',
  'admin/transactions.html',
  'admin/users.html',
  'assets/css/styles.css',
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
  'assets/images/products/rice.webp',
  'assets/images/products/snack-chips.webp',
  'assets/images/products/soap.webp',
  'assets/images/products/soft-drink.webp',
  'assets/images/products/soy-sauce.webp',
  'assets/js/admin.js',
  'assets/js/app.js',
  'assets/js/core.js',
  'assets/js/data.js',
  'assets/js/icons.js',
  'assets/js/pos.js',
  'assets/js/pwa.js',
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
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(VERSION)
      .then((c) => c.addAll(['./', ...PRECACHE]))
      .then(() => self.skipWaiting())
  );
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((k) => Promise.all(k.filter((x) => x !== VERSION).map((x) => caches.delete(x))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(r, { ignoreSearch: true }).then((hit) => {
      const net = fetch(r)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(r, copy));
          }
          return res;
        })
        .catch(() => null);
      return (
        hit ||
        net.then(
          (res) => res || (r.mode === 'navigate' ? caches.match('./index.html') : Response.error())
        )
      );
    })
  );
});
