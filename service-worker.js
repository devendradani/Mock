/* ============================================================
   VanRaksha — service-worker.js
   App-shell caching for offline support. Firestore data itself
   is cached separately by the Firestore SDK's IndexedDB
   persistence (enabled in firebase.js).
   ============================================================ */

const CACHE_NAME = "vanraksha-shell-v1";
const APP_SHELL = [
  "./",
  "./index.html",
  "./admin.html",
  "./manifest.json",
  "./css/styles.css",
  "./js/app.js",
  "./js/admin.js",
  "./js/firebase.js",
  "./js/storage.js",
  "./js/utils.js",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Never intercept Firebase/Firestore/Google API calls — let the
  // Firestore SDK's own offline persistence handle those.
  if (request.url.includes("googleapis.com") || request.url.includes("firebaseio.com") || request.url.includes("gstatic.com/firebasejs")) {
    return;
  }

  if (request.method !== "GET") return;

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          if (response && response.status === 200 && request.url.startsWith(self.location.origin)) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => caches.match("./index.html"));
    })
  );
});
