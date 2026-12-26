/* eslint-disable no-undef */
/* Krikbuzz Live Service Worker — Offline Shell & Static Assets Only */
const CACHE_PREFIX = 'krikbuzz-shell-';
const CACHE_VERSION = '__KRIKBUZZ_CACHE_VERSION__';
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;
const PRECACHE_URLS = __KRIKBUZZ_PRECACHE_URLS__;
const PRECACHE_SET = new Set(PRECACHE_URLS);

const STATIC_ASSET_EXT_REGEX =
  /\.(?:js|mjs|cjs|css|map|png|jpg|jpeg|gif|webp|svg|ico|woff|woff2|ttf|eot|json|txt|xml|webmanifest)$/i;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function shouldHandleFetch(request, locationOrigin) {
  if (!request || request.method !== 'GET') {
    return false;
  }
  const upgradeHeader = request.headers && request.headers.get('Upgrade');
  if (upgradeHeader && upgradeHeader.toLowerCase() === 'websocket') {
    return false;
  }
  if (request.headers && request.headers.has('Authorization')) {
    return false;
  }

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return false;
  }

  if (url.origin !== locationOrigin) {
    return false;
  }
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    return false;
  }
  if (url.pathname === '/ws' || url.pathname.startsWith('/ws/')) {
    return false;
  }
  if (url.pathname === '/sw.js') {
    return false;
  }
  return true;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (!shouldHandleFetch(request, self.location.origin)) {
    return;
  }

  const url = new URL(request.url);

  // Navigation requests: network-first, fallback to precached /index.html only for non-asset SPA routes.
  if (request.mode === 'navigate') {
    if (url.pathname.startsWith('/assets/') || STATIC_ASSET_EXT_REGEX.test(url.pathname)) {
      return;
    }
    event.respondWith(
      fetch(request)
        .then((networkRes) => {
          const ct = networkRes?.headers?.get('content-type') || '';
          if (networkRes && networkRes.ok && ct.includes('text/html')) {
            const copy = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy));
          }
          return networkRes;
        })
        .catch(() =>
          caches.open(CACHE_NAME).then((cache) => cache.match('/index.html')).then((cached) =>
            cached || new Response('Offline', { status: 503, statusText: 'Offline' }),
          ),
        ),
    );
    return;
  }

  // Only serve/cache explicitly precached public static assets.
  if (!PRECACHE_SET.has(url.pathname)) {
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(url.pathname).then((cached) => {
        if (cached) {
          return cached;
        }
        return fetch(request).then((networkRes) => {
          if (networkRes && networkRes.ok) {
            cache.put(url.pathname, networkRes.clone());
          }
          return networkRes;
        });
      }),
    ),
  );
});
