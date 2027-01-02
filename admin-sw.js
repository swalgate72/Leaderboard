// ================================================================
// LEADERBOARD ADMIN — admin-sw.js
// Keeps the admin app's own files on the phone, so it opens without signal. Its scope is /admin, so it never touches the
// player app, which has sw2.js. Nothing from /admin-api is ever kept here: admin-app.js keeps the last lists itself.
// Updates work as in sw2.js: a new build downloads whole, waits, and js/update.js switches to it at a safe moment.
// ================================================================

// Must match the build in version.json, admin-app.js and every ?v= below (tests/build.test.mjs checks)
const BUILD = '20270102c';
const CACHE_NAME = 'admin-v' + BUILD;
const PAGE = '/admin-courses.html';

const ESSENTIAL_URLS = [
  PAGE,
  '/admin.css?v=20270102c',
  '/admin-app.js?v=20270102c',
  '/admin-rules.js?v=20270102c',
  '/admin-players.js?v=20270102c',
  '/admin-societies.js?v=20270102c',
  '/admin-store.js?v=20270102c',
  '/js/update.js?v=20270102c',
  '/js/install.js?v=20270102c',
  '/js/live.js?v=20270102c',
  '/js/tee-pill.js?v=20270102c',
  '/js/course-list.js?v=20270102c',
  '/js/course-sync.js?v=20270102c',
  '/js/club-picture.js?v=20270102c',
  '/js/cup.js?v=20270102c',
  '/js/standings.js?v=20270102c',
  '/js/formats.js?v=20270102c',
  '/scoring.js?v=20270102c',
  '/game.js?v=20260704l',
];
const OPTIONAL_URLS = ['/admin-manifest.json', '/admin-icon.svg', '/admin-icon-180.png', '/admin-icon-192.png'];

const giveUp = ms => AbortSignal.timeout?.(ms);   // a worker with a request still open can't be replaced

async function precache() {
  const get = async url => {
    const response = await fetch(url, { cache: 'reload', signal: giveUp(90000) });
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

// As in sw2.js: if the old worker is still busy after five seconds, its files go, so the next load is this build
let active = false;
async function takeOver() {
  self.skipWaiting();
  for (let i = 0; i < 20 && !active; i++) await new Promise(r => setTimeout(r, 250));
  if (!active) await dropOldFiles();
  return true;
}
const dropOldFiles = async () => Promise.all((await caches.keys()).filter(k => k.startsWith('admin-v') && k !== CACHE_NAME).map(k => caches.delete(k)));

self.addEventListener('message', event => {
  const type = event.data?.type ?? event.data, reply = v => event.ports[0]?.postMessage(v);
  if (type === 'SKIP_WAITING') event.waitUntil(takeOver().then(reply));
  if (type === 'BUILD') reply(BUILD);
  if (type === 'REFILL') event.waitUntil(precache().then(() => reply(true), () => reply(false)));
});

self.addEventListener('activate', event => {
  active = true;
  event.waitUntil(dropOldFiles().then(() => clients.claim()));
});

self.addEventListener('fetch', event => {
  const { request } = event, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/admin-api/')) return;
  const page = request.mode === 'navigate';
  if (page && !['/admin', '/admin/', PAGE].includes(url.pathname)) return;
  event.respondWith(caches.open(CACHE_NAME).then(c => c.match(page ? PAGE : request)).then(hit => hit ?? fetch(request, page ? undefined : { signal: giveUp(30000) })));
});
