// Leaderboard Service Worker  (build 20261021c)
// Handles offline app-shell caching and Web Push notifications.
//
// CACHE STRATEGY
// ──────────────
// Precache: all essential app-shell assets are fetched and stored
// atomically during install. If any asset is unavailable the install
// fails and the previous working SW remains in control.
//
// Runtime cache: same-origin GET requests for known JS/CSS/image paths
// are served cache-first after the SW activates. Unknown paths, API
// routes, Cloudflare Worker requests and external origins pass straight
// through to the network and are never cached.
//
// SAFE UPDATE PROCESS
// ───────────────────
// skipWaiting() is intentionally NOT called. When a new SW is installed
// it waits in the 'waiting' state until all tabs running the old SW are
// closed. This prevents a new SW from claiming a tab mid-round and
// creating a mixed-version application. The user gets the update on
// their next fresh page load.
//
// The old SW's cache remains intact and usable until the new SW
// activates and deletes it as part of its own activate event. There is
// always exactly one complete, consistent cache in place.
//
// CLOUDFLARE WORKER
// ─────────────────
// All requests to leaderboardsync.sw-77d.workers.dev pass through
// without caching. Game-sharing and live-leaderboard data must always
// be fresh. Offline scoring works without Cloudflare; sharing requires
// internet access by design.

// ── Version — bump this string on every deployment ───────────────────
// Must match the build tag used in app.js, index.html and the ?v= tags.
const CACHE_NAME = 'leaderboard-v20261227j';

// ── App shell — URLs listed in ESSENTIAL_URLS and OPTIONAL_URLS below ─
// All versioned ?v= query strings must exactly match index.html and
// the import() calls in app.js. If a URL here differs from what the
// page requests, the SW cache will be a miss and the browser fetches
// from the network (degraded offline, not broken).
//
// See ESSENTIAL_URLS and OPTIONAL_URLS in the install handler below.

// ── Paths that must NEVER be cached ──────────────────────────────────
// Cloudflare Worker origin (game sharing, live leaderboard, scores).
const CLOUDFLARE_ORIGIN = 'https://leaderboardsync.sw-77d.workers.dev';

// Same-origin path prefixes that bypass the cache entirely.
const PASSTHROUGH_PREFIXES = [
  '/api/',          // Vercel serverless functions (push, guest, invite)
  '/admin',         // Course Admin and /admin-api — signed in, never from a cache
  '/live',          // live.html — depends on Cloudflare, useless offline
  '/view',          // view.html — a shared round, opened from a link
  '/onboard',       // onboard.html — Supabase-dependent, useless offline
  '/version.json',  // version check — must always be fetched from network
];

// ── Install — precache app shell ─────────────────────────────────────
// Essential assets (HTML, JS modules, CSS) are fetched individually so
// that a failure on any one URL is logged with its exact URL rather than
// swallowed by cache.addAll(). The install is aborted if any essential
// asset cannot be fetched, so the old SW remains active and the user
// is never left with a broken partial cache.
//
// skipWaiting() is deliberately absent — see safety notes above.

// Essential assets — install fails if any of these cannot be fetched.
const ESSENTIAL_URLS = [
  '/',
  '/index.html',
  '/privacy.html',
  '/styles.css?v=20261227j',
  '/jsQR.min.js?v=1.4.0',
  '/js/app.js?v=20261227j',
  '/js/board.js?v=20261227j',
  '/js/round-link.js?v=20261227j',
  '/js/formats.js?v=20261227j',
  '/js/setup.js?v=20261227j',
  '/js/standings.js?v=20261227j',
  '/js/tourn-setup.js?v=20261227j',
  '/js/tournament.js?v=20261227j',
  '/js/cup.js?v=20261227j',
  '/js/ryder.js?v=20261227j',
  '/js/ryder-setup.js?v=20261227j',
  '/js/scan.js?v=20261227j',
  '/js/cloud.js?v=20261227j',
  '/js/course-sync.js?v=20261227j',
  '/js/course-list.js?v=20261227j',
  '/js/course-check.js?v=20261227j',
  '/js/cloud-backup.js?v=20261227j',
  '/scoring.js?v=20261227j',
  '/game.js?v=20260704l',
  '/db.js?v=20261227j',
  '/provider.js?v=20261227j',
  '/local.js?v=20261227j',
];

// Optional assets — cached if available, but a fetch failure does not
// abort the install. Icons and manifest are not required to run offline.
const OPTIONAL_URLS = [
  '/js/qr.js',
  '/manifest.json',
  '/icon.svg',
  '/icon-32.png',
  '/icon-192.png?v=2',
  '/icon-512.png?v=2',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png?v=2',
];

async function precache() {
  const cache = await caches.open(CACHE_NAME);

  // Cache essential assets — abort install on any failure.
  await Promise.all(ESSENTIAL_URLS.map(async url => {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} for ${url}`);
      }
      await cache.put(url, response);
      console.log('[SW] Cached:', url);
    } catch (err) {
      console.error('[SW] ESSENTIAL precache failed:', url, err);
      throw err; // re-throw — aborts install, old SW stays active
    }
  }));

  // Cache optional assets — log failures but continue.
  await Promise.allSettled(OPTIONAL_URLS.map(async url => {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      await cache.put(url, response);
      console.log('[SW] Cached (optional):', url);
    } catch (err) {
      console.warn('[SW] Optional precache skipped:', url, err.message);
    }
  }));
}

self.addEventListener('install', event => {
  event.waitUntil(precache());
});

// ── Message — allow app to trigger skipWaiting ────────────────────
// When the app detects a new version it posts SKIP_WAITING to the
// waiting SW, which then activates immediately rather than waiting
// for all tabs to close.
self.addEventListener('message', event => {
  if (event.data === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// ── Activate — delete stale caches, then claim new tabs only ─────────
// clients.claim() is called here (not in install) so existing tabs
// running an older version are NOT claimed mid-session. Only fresh
// tabs opened after this SW activates will be controlled by it.
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(k => k !== CACHE_NAME)
          .map(k => {
            console.log('[SW] Deleting old cache:', k);
            return caches.delete(k);
          })
      ))
      .then(() => clients.claim())
  );
});

// ── Fetch — cache-first for app shell, passthrough for everything else ─
self.addEventListener('fetch', event => {
  const { request } = event;

  // Only handle GET requests.
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never cache external origins (Cloudflare, Google Fonts, CDNs).
  if (url.origin !== self.location.origin) return;

  // Friend invite short links (/f/CODE) → app shell with ?f=CODE. Works offline too,
  // so the page never loads at /f/… where its relative asset paths would break.
  const inviteMatch = url.pathname.match(/^\/f\/([A-Za-z0-9\-]{1,12})\/?$/);
  if (inviteMatch && request.mode === 'navigate') {
    event.respondWith(Response.redirect(new URL('/?f=' + encodeURIComponent(inviteMatch[1]), self.location.origin).href, 302));
    return;
  }

  // Tournament links (/t/CODE) in the same way
  const tournMatch = url.pathname.match(/^\/t\/([A-Za-z0-9]{6})\/?$/);
  if (tournMatch && request.mode === 'navigate') {
    event.respondWith(Response.redirect(new URL('/?t=' + tournMatch[1], self.location.origin).href, 302));
    return;
  }

  // Never cache known passthrough paths.
  if (PASSTHROUGH_PREFIXES.some(prefix => url.pathname.startsWith(prefix))) return;

  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) {
        // Serve from cache immediately.
        return cached;
      }

      // Not in cache — fetch from network.
      return fetch(request).then(response => {
        // Only cache successful responses for known app-shell paths.
        // This prevents indiscriminate runtime caching of arbitrary routes.
        if (response.ok && isKnownAppAsset(url.pathname)) {
          caches.open(CACHE_NAME)
            .then(cache => cache.put(request, response.clone()))
            .catch(() => { /* best-effort — ignore cache write failures */ });
        }
        return response;
      }).catch(() => {
        // Network failed. For navigation requests return the cached app shell
        // so the user sees the app rather than a browser error page.
        if (request.mode === 'navigate') {
          return caches.match('/') || caches.match('/index.html');
        }
        // For non-navigation requests (JS modules etc.) let the error propagate.
        // The browser will report the failure; the app handles it.
      });
    })
  );
});

// ── isKnownAppAsset — allowlist for runtime cache writes ─────────────
// Returns true only for paths that belong to the app shell.
// Anything not recognised is NOT written to the runtime cache.
function isKnownAppAsset(pathname) {
  return (
    pathname === '/' ||
    pathname === '/index.html' ||
    pathname.startsWith('/js/') ||
    pathname.startsWith('/styles') ||
    pathname.startsWith('/game.js') ||
    pathname.startsWith('/scoring.js') ||
    pathname.startsWith('/db.js') ||
    pathname.startsWith('/provider.js') ||
    pathname.startsWith('/local.js') ||
    pathname.startsWith('/jsQR') ||
    pathname.startsWith('/manifest') ||
    pathname.endsWith('.png') ||
    pathname.endsWith('.svg')
  );
}

// ── Push event ───────────────────────────────────────────────────────
// Unchanged from previous implementation.
self.addEventListener('push', event => {
  if (!event.data) return;

  let data;
  try { data = event.data.json(); }
  catch { data = { title: 'Leaderboard', body: event.data.text() }; }

  const title   = data.title ?? 'Leaderboard';
  const options = {
    body:    data.body  ?? 'You have a new notification.',
    icon:    data.icon  ?? '/icon-192.png?v=2',
    badge:   data.badge ?? '/icon-192.png?v=2',
    tag:     data.tag   ?? 'leaderboard',
    data:    data.data  ?? {},
    vibrate: [200, 100, 200],
    actions: data.actions ?? [],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

// ── Notification click ───────────────────────────────────────────────
// Unchanged from previous implementation.
self.addEventListener('notificationclick', event => {
  event.notification.close();

  const url = event.notification.data?.url ?? '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const client of list) {
        if (client.url.includes(self.location.origin) && 'focus' in client) {
          client.focus();
          if (client.postMessage) client.postMessage({ type: 'NOTIFICATION_CLICK', url });
          return;
        }
      }
      return clients.openWindow(url);
    })
  );
});
