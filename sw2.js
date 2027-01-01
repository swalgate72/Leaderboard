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
// UPDATE PROCESS
// ──────────────
// A new SW downloads its whole build, then waits. It never takes over by
// itself, which could mix two builds mid-round. js/update.js in the page
// tells it to (SKIP_WAITING) at a safe moment, behind "Updating app…",
// and reloads. Phones that never get there switch on a fresh launch.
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
const CACHE_NAME = 'leaderboard-v20270101i';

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
  '/admin',         // the admin app, which has its own worker (admin-sw.js), and /admin-api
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
// skipWaiting() is deliberately absent — see the update process above.

// Essential assets — install fails if any of these cannot be fetched.
const ESSENTIAL_URLS = [
  '/',
  '/index.html',
  '/privacy.html',
  '/styles.css?v=20270101i',
  '/jsQR.min.js?v=1.4.0',
  '/js/app.js?v=20270101i',
  '/js/board.js?v=20270101i',
  '/js/round-link.js?v=20270101i',
  '/js/formats.js?v=20270101i',
  '/js/setup.js?v=20270101i',
  '/js/setup-ui.js?v=20270101i',
  '/js/pairs.js?v=20270101i',
  '/js/standings.js?v=20270101i',
  '/js/tourn-setup.js?v=20270101i',
  '/js/tournament.js?v=20270101i',
  '/js/tourn-history.js?v=20270101i',
  '/js/live.js?v=20270101i',
  '/js/cup.js?v=20270101i',
  '/js/dual.js?v=20270101i',
  '/js/ryder.js?v=20270101i',
  '/js/ryder-setup.js?v=20270101i',
  '/js/lineup.js?v=20270101i',
  '/js/captain.js?v=20270101i',
  '/js/club.js?v=20270101i',
  '/js/my-team.js?v=20270101i',
  '/js/team-store.js?v=20270101i',
  '/js/club-picture.js?v=20270101i',
  '/js/club-file.js?v=20270101i',
  '/js/league.js?v=20270101i',
  '/js/league-pages.js?v=20270101i',
  '/js/handicap-file.js?v=20270101i',
  '/js/scan.js?v=20270101i',
  '/js/update.js?v=20270101i',
  '/js/install.js?v=20270101i',
  '/js/cloud.js?v=20270101i',
  '/js/course-sync.js?v=20270101i',
  '/js/course-list.js?v=20270101i',
  '/js/tee-pill.js?v=20270101i',
  '/js/course-check.js?v=20270101i',
  '/js/cloud-backup.js?v=20270101i',
  '/scoring.js?v=20270101i',
  '/game.js?v=20260704l',
  '/db.js?v=20270101i',
  '/provider.js?v=20270101i',
  '/local.js?v=20270101i',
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

const BUILD = CACHE_NAME.replace('leaderboard-v', '');

// Everything is fetched before anything is stored, so a cache is never left half old, half new.
// 'reload' skips the browser's own cache, which could still hold the last build's page.
async function precache() {
  const get = async url => {
    const response = await fetch(url, { cache: 'reload' });
    // The server answered, and the file isn't there: trying again won't help until a new release
    if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status} for ${url}`), { missing: response.status === 404 || response.status === 410 });
    return [url, response];
  };
  const essential = await Promise.all(ESSENTIAL_URLS.map(get));
  // During a release the page can briefly still be the old one
  for (const [url, response] of essential) {
    if ((url === '/' || url === '/index.html') && !(await response.clone().text()).includes(`app.js?v=${BUILD}`)) throw new Error(`${url} is from another build`);
  }
  // Optional assets — a failure is logged and does not stop the install.
  const optional = (await Promise.allSettled(OPTIONAL_URLS.map(get))).filter(r => r.status === 'fulfilled' || console.warn('[SW] Optional precache skipped:', r.reason?.message)).map(r => r.value);
  const cache = await caches.open(CACHE_NAME);
  await Promise.all([...essential, ...optional].map(([url, response]) => cache.put(url, response)));
}

self.addEventListener('install', event => {
  event.waitUntil(precache().catch(async err => {
    console.error('[SW] install failed:', err);
    await caches.delete(CACHE_NAME);
    if (err.missing) (await clients.matchAll({ type: 'window', includeUncontrolled: true })).forEach(c => c.postMessage({ type: 'UPDATE_BROKEN', build: BUILD }));
    throw err;   // aborts the install: the old SW stays in charge
  }));
});

// ── Messages from js/update.js ────────────────────────────────────
self.addEventListener('message', event => {
  const type = event.data?.type ?? event.data, reply = v => event.ports[0]?.postMessage(v);
  if (type === 'SKIP_WAITING') self.skipWaiting();
  if (type === 'BUILD') reply(BUILD);
  if (type === 'REFILL') event.waitUntil(precache().then(() => reply(true), () => reply(false)));
});

// ── Activate — delete stale caches, then claim open pages ───────────
// Runs only once the page has asked for it (above) or every tab has closed.
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(k => k !== CACHE_NAME && !k.startsWith('admin-'))   // the admin app's files are admin-sw.js's to look after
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
