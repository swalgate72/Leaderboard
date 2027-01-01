// ================================================================
// LEADERBOARD ADMIN — admin-sw.js
// Keeps the admin app's own files on the phone, so it opens without signal. Its scope is /admin, so it never touches the
// player app, which has sw2.js. Nothing from /admin-api is ever kept here: admin-app.js keeps the last lists itself.
// Updates work as in sw2.js: a new build downloads whole, waits, and js/update.js switches to it at a safe moment.
// ================================================================

// Must match the build in version.json, admin-app.js and every ?v= below (tests/build.test.mjs checks)
const BUILD = '20270101m';
const CACHE_NAME = 'admin-v' + BUILD;
const PAGE = '/admin-courses.html';

const ESSENTIAL_URLS = [
  PAGE,
  '/admin.css?v=20270101m',
  '/admin-app.js?v=20270101m',
  '/admin-rules.js?v=20270101m',
  '/admin-store.js?v=20270101m',
  '/js/update.js?v=20270101m',
  '/js/install.js?v=20270101m',
  '/js/live.js?v=20270101m',
  '/js/tee-pill.js?v=20270101m',
  '/js/course-list.js?v=20270101m',
  '/js/course-sync.js?v=20270101m',
  '/js/club-picture.js?v=20270101m',
  '/js/cup.js?v=20270101m',
  '/js/standings.js?v=20270101m',
  '/js/formats.js?v=20270101m',
  '/scoring.js?v=20270101m',
  '/game.js?v=20260704l',
];
const OPTIONAL_URLS = ['/admin-manifest.json', '/admin-icon.svg', '/admin-icon-180.png', '/admin-icon-192.png'];

async function precache() {
  const get = async url => {
    const response = await fetch(url, { cache: 'reload' });
    if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status} for ${url}`), { missing: response.status === 404 || response.status === 410 });
    // Read whole at once: a download left unread holds its connection, and the browser only opens a few
    return [url, new Response(await response.blob(), { headers: { 'Content-Type': response.headers.get('Content-Type') ?? '' } })];
  };
  const essential = await Promise.all(ESSENTIAL_URLS.map(get));
  if (!(await essential[0][1].clone().text()).includes(`admin-app.js?v=${BUILD}`)) throw new Error('the page is from another build');
  const optional = (await Promise.allSettled(OPTIONAL_URLS.map(get))).filter(r => r.status === 'fulfilled').map(r => r.value);
  const cache = await caches.open(CACHE_NAME);
  await Promise.all([...essential, ...optional].map(([url, response]) => cache.put(url, response)));
}

self.addEventListener('install', event => {
  event.waitUntil(precache().catch(async err => {
    console.error('[admin-sw] install failed:', err);
    await caches.delete(CACHE_NAME);
    if (err.missing) (await clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(c => new URL(c.url).pathname.startsWith('/admin')).forEach(c => c.postMessage({ type: 'UPDATE_BROKEN', build: BUILD }));
    throw err;
  }));
});

self.addEventListener('message', event => {
  const type = event.data?.type ?? event.data, reply = v => event.ports[0]?.postMessage(v);
  if (type === 'SKIP_WAITING') self.skipWaiting();
  if (type === 'BUILD') reply(BUILD);
  if (type === 'REFILL') event.waitUntil(precache().then(() => reply(true), () => reply(false)));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('admin-v') && k !== CACHE_NAME).map(k => caches.delete(k))))
    .then(() => clients.claim()));
});

self.addEventListener('fetch', event => {
  const { request } = event, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/admin-api/')) return;
  const page = request.mode === 'navigate';
  if (page && !['/admin', '/admin/', PAGE].includes(url.pathname)) return;
  event.respondWith(caches.open(CACHE_NAME).then(c => c.match(page ? PAGE : request)).then(hit => hit ?? fetch(request)));
});
