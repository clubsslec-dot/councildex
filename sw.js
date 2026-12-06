/* Councildex Service Worker（靜態資源快取與離線保底） */
const CACHE_NAME = "councildex-static-v3";

const STATIC_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./html/components/header.html",
  "./html/minutes-board.html",
  "./html/roster.html",
  "./html/drive-sync.html",
  "./css/core/dark-theme.css",
  "./css/core/progress-bar.css",
  "./css/core/layout-shared.css",
  "./css/pages/index.page.css",
  "./css/pages/index.page_2.css",
  "./css/views/minutes-board.css",
  "./css/views/roster.css",
  "./css/views/drive-sync.css",
  "./js/core/loading-bar.js",
  "./js/core/layout-loader.js",
  "./js/core/cache-store.js",
  "./js/core/minutes-status.js",
  "./js/core/meeting-types.js",
  "./js/core/org-structure.js",
  "./js/core/gov-calendar.js",
  "./js/core/permission.js",
  "./js/core/gas-sync.js",
  "./js/pages/index.page.js",
  "./js/pages/index.page_2.js",
  "./js/pages/minutes-board.page.js",
  "./js/pages/roster.page.js",
  "./js/pages/drive-sync.page.js",
  "./assets/icons/icon-192.svg",
  "./assets/icons/icon-512.svg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          STATIC_ASSETS.map((assetUrl) =>
            cache.add(assetUrl).catch(() => null)
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    caches.match(req).then((cachedResponse) => {
      const fetchPromise = fetch(req)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return networkResponse;
        })
        .catch(() => cachedResponse);

      return cachedResponse || fetchPromise;
    })
  );
});