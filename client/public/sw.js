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

const SEEN_PUSH_EVENT_IDS = new Set();
const SEEN_PUSH_ORDER = [];
const MAX_SEEN_PUSH_EVENTS = 100;

function sanitizeNotificationUrl(rawUrl, origin) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return `${origin}/`;
  }
  try {
    const resolved = new URL(rawUrl, origin);
    if (resolved.origin !== origin) {
      return `${origin}/`;
    }
    return resolved.toString();
  } catch {
    return `${origin}/`;
  }
}

function parseWicketPushPayload(rawData, origin) {
  if (!rawData) return null;
  let parsed;
  try {
    parsed = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || parsed.type !== 'wicket') {
    return null;
  }
  const title =
    typeof parsed.title === 'string' && parsed.title.trim()
      ? parsed.title.trim().slice(0, 100)
      : 'WICKET! — Krikbuzz Live';
  const body =
    typeof parsed.body === 'string' && parsed.body.trim()
      ? parsed.body.trim().slice(0, 240)
      : 'A wicket has fallen in the live match.';
  const eventId =
    typeof parsed.eventId === 'string' && parsed.eventId.trim()
      ? parsed.eventId.trim().slice(0, 120)
      : `wicket:${Date.now()}`;

  return {
    type: 'wicket',
    eventId,
    title,
    body,
    url: sanitizeNotificationUrl(parsed.url, origin),
  };
}

self.addEventListener('push', (event) => {
  let rawText = null;
  try {
    rawText = event.data ? event.data.text() : null;
  } catch {
    rawText = null;
  }

  const payload = parseWicketPushPayload(rawText, self.location.origin);
  if (!payload) {
    return;
  }

  if (SEEN_PUSH_EVENT_IDS.has(payload.eventId)) {
    return;
  }
  SEEN_PUSH_EVENT_IDS.add(payload.eventId);
  SEEN_PUSH_ORDER.push(payload.eventId);
  if (SEEN_PUSH_ORDER.length > MAX_SEEN_PUSH_EVENTS) {
    const oldest = SEEN_PUSH_ORDER.shift();
    if (oldest) SEEN_PUSH_EVENT_IDS.delete(oldest);
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: payload.eventId,
      renotify: false,
      data: { url: payload.url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = sanitizeNotificationUrl(
    event.notification?.data?.url,
    self.location.origin,
  );

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if (client.url && client.url.startsWith(self.location.origin) && 'focus' in client) {
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      }),
  );
});
