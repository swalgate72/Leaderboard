// A club's logo: kept with its course in the library, filled in for new competitions, and a captain's own where the
// course has none. Run: node tests/logos.test.mjs
import assert from 'node:assert/strict';
import { planCourses, cleanCourse, clubCourse, clubNameOf, clubsFrom } from '../js/course-sync.js';
import { snapCourse } from '../js/tourn-setup.js';
import { fillLogos, ownTeam, courseLogoUrl, teamBadge } from '../js/club.js';

const par = Array(18).fill(4), si = par.map((_, i) => i + 1), tees = [{ name: 'White', color: 'white', par, si, yards: par, courseRating: 70, slopeRating: 120 }];
const V = '0123456789ab', W = 'ba9876543210', lib = (id, name, logo) => ({ id, name, tees, version: 1, ...(logo ? { logo } : {}) });

// It reaches phones, and only when it is a real version
assert.equal(cleanCourse(lib('c1', 'East Berkshire Golf Course', V)).logo, V);
for (const bad of ['x', '<img>', V + '0', 5, null]) assert.ok(!('logo' in cleanCourse({ ...lib('c1', 'East Berkshire'), logo: bad })));
const first = planCourses({ local: [], library: [lib('c1', 'East Berkshire Golf Course')] }).put, next = planCourses({ local: first, library: [lib('c1', 'East Berkshire Golf Course', V)] }).put;
assert.equal(next[0].logo, V); assert.deepEqual(planCourses({ local: next, library: [lib('c1', 'East Berkshire Golf Course', V)] }).put, []);
assert.ok(!('logo' in planCourses({ local: next, library: [lib('c1', 'East Berkshire Golf Course')] }).put[0]), 'taken off in the library, taken off here');
assert.equal(snapCourse(next[0], tees[0]).logo, V); assert.ok(!('logo' in snapCourse(first[0], tees[0])));

// Which course a club plays on
const courses = [lib('c1', 'East Berkshire Golf Course', V), lib('c2', 'Windlesham Golf Club', W), lib('c3', 'Billingbear Park — Old Course', V), lib('c4', 'Billingbear Park — New Course', V), lib('c5', 'Pennard Golf Club')].map(c => ({ ...c, catalogue: true }));
const on = name => clubCourse(name, courses)?.id ?? null;
assert.deepEqual(['East Berks', 'east berkshire gc', 'Windlesham', 'Windlesham Ladies', 'Pennard', 'The Golf Club', 'Wind', 'Billingbear Park', '', 'Foxhills'].map(on), ['c1', 'c1', 'c2', 'c2', 'c5', null, null, null, null, null]);
assert.equal(clubCourse('Pennard', [{ ...courses[4], catalogue: false }]), null, 'only the library’s own courses');

// The club list: one line for each club, and what it is called on a board
assert.deepEqual(['East Berkshire Golf Course', 'Sunningdale Golf Club (Old Course)', 'Billingbear Park - Old Course', 'Donnington Grove Country Club', 'Goring & Streatley Golf Club', 'The Grove', 'Bird Hills Golf Centre', 'The Golf Club', 'La Manga Club (West Course)', undefined].map(clubNameOf), ['East Berkshire', 'Sunningdale', 'Billingbear Park', 'Donnington Grove', 'Goring & Streatley', 'The Grove', 'Bird Hills', 'The Golf Club', 'La Manga Club', '']);
assert.deepEqual(clubsFrom([lib('a', 'Park - Old Course'), lib('b', 'Park - New Course', V), lib('c', 'Badgemore Park Golf Club'), lib('d', 'Badgemore Park')]).map(c => [c.id, c.name]), [['b', 'Park'], ['c', 'Badgemore Park Golf Club']]);

// Filling in a new match
let saved = null, down = false;
globalThis.FileReader = class { readAsDataURL(b) { b.text().then(t => { this.result = 'data:' + t; this.onload(); }); } };
globalThis.fetch = async url => { if (down) throw new Error('offline'); return new Response(String(url).split('/').pop()); };
const app = { workerUrl: 'https://w.dev', logo: { get: async () => saved && { data: saved } }, courses: () => courses }, team = (name = '', captain = null, more = {}) => ({ name, captain: captain && { id: captain }, ...more });
const fill = async (blue, red, o = {}) => { const t = { blue, red }; await fillLogos(app, t, o); return [t.blue.art, t.red.art, t]; };
assert.equal(courseLogoUrl(app, { logo: V }), `https://w.dev/courses/logo/${V}`); assert.equal(courseLogoUrl(app, { logo: '../x' }), '');
assert.deepEqual((await fill(team(), team(), { course: courses[0] })).slice(0, 2), ['data:' + V, undefined], 'the home club gets the course’s');
assert.deepEqual((await fill(team('East Berks'), team('Windlesham'), { course: courses[0] })).slice(0, 2), ['data:' + V, 'data:' + W]);
assert.deepEqual((await fill(team('Foxhills'), team('Windlesham'), { course: courses[1] })).slice(0, 2), [undefined, 'data:' + W], 'at the away club’s own course');
saved = 'mine';
assert.deepEqual((await fill(team('Foxhills'), team('Pennard'), { course: courses[4] })).slice(0, 2), ['mine', undefined], 'no logo on the course: the saved one');
assert.deepEqual((await fill(team('East Berks'), team('Pennard', 'P1'), { me: 'P1' })).slice(0, 2), ['data:' + V, 'mine'], 'on the club they captain');
assert.deepEqual((await fill(team('Foxhills'), team(), { own: false })).slice(0, 2), [undefined, undefined]);
assert.deepEqual((await fill(team('East Berks', null, { art: null }), team('Windlesham', null, { art: 'up', up: true }))).slice(0, 2), [null, 'up'], 'never over a choice');
// The course or the captain changes: what was filled in follows, what was chosen stays
let [, , t] = await fill(team('Foxhills', 'P1'), team('Pennard'), { me: 'P1' });
t.blue.captain = null; t.red.captain = { id: 'P1' }; assert.equal(await fillLogos(app, t, { me: 'P1' }), true); assert.deepEqual([t.blue.art, t.red.art, t.blue.auto], [undefined, 'mine', undefined]);
assert.equal(await fillLogos(app, t, { me: 'P1' }), false); assert.equal(ownTeam(t, 'P1'), 'red'); assert.equal(ownTeam(t, null), 'blue');
await fillLogos(app, t, { me: 'P1', course: courses[0] }); assert.equal(t.blue.art, 'data:' + V); await fillLogos(app, t, { me: 'P1', course: courses[2] }); assert.equal(t.blue.art, 'data:' + V);
down = true; t.red.name = 'Windlesham'; await fillLogos(app, t, { me: 'P1' }); assert.equal(t.red.art, 'mine', 'no signal: nothing is lost'); down = false;

// ── The server ───────────────────────────────────────────────────
const { makeKV } = await import('./kv-shim.mjs'), { makeD1 } = await import('./d1-shim.mjs'), { signedIn, ADMIN_SQL } = await import('./admin-session.mjs');
const { readdirSync } = await import('node:fs'), dir = new URL('../cloudflare/migrations/', import.meta.url), worker = (await import('../cloudflare-worker.js')).default;
const env = { GAMES: makeKV(), COURSE_LIBRARY: makeKV(), DB: makeD1(...readdirSync(dir).sort().map(f => new URL(f, dir))), EMAIL_HASH_KEY: 'h', RESEND_API_KEY: 're_x', EMAIL_FROM: 'a@mail.example' }, admin = await signedIn(env);
const ask = (method, path, body, h = {}) => worker.fetch(new Request('https://w.dev' + path, { method, headers: { 'Content-Type': 'application/json', ...h }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil: p => p });
const A = async (method, path, body) => { const r = await ask(method, '/admin-api' + path, body, admin), j = await r.json(); return { status: r.status, d: j.data ?? j }; };
const png = tail => 'data:image/png;base64,' + Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), Buffer.from(tail)]).toString('base64');
assert.equal((await (await ask('GET', '/t/cup')).json()).courseLogos, 1);
assert.equal((await ask('PUT', '/admin-api/courses/logo', { data: png('one') }, { 'X-Admin-Request': '1' })).status, 401, 'only from Course Admin');
for (const data of ['', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,PHN2Zz48L3N2Zz48c3ZnPjwvc3ZnPg==']) assert.equal((await A('PUT', '/courses/logo', { data })).status, 422);
const one = (await A('PUT', '/courses/logo', { data: png('one') })).d.logo, two = (await A('PUT', '/courses/logo', { data: png('two') })).d.logo; assert.match(one, /^[0-9a-f]{12}$/); assert.notEqual(one, two);
const shown = await ask('GET', '/courses/logo/' + one); assert.equal(shown.headers.get('content-type'), 'image/png'); assert.equal(shown.headers.get('access-control-allow-origin'), '*'); assert.ok(Buffer.from(await shown.arrayBuffer()).toString().endsWith('one'));
for (const bad of ['x', V, '..%2Fcatalogue']) assert.equal((await ask('GET', '/courses/logo/' + bad)).status, 404);
// A new course: sent, given its logo while it waits, and approved with it
const card = { name: 'New Place', location: 'Reading', tees: [{ name: 'White', color: 'white', par, si, yards: Array(18).fill(350), courseRating: 70, slopeRating: 120 }] }, cat = async () => (await (await ask('GET', '/courses/catalogue')).json()).courses[0];
const id = (await A('POST', '/courses/submit', card)).d.id; assert.equal((await A('PUT', '/courses/pending/' + id, { ...card, logo: one })).status, 200);
await A('POST', '/courses/approve/' + id, {}); assert.deepEqual([(await cat()).logo, (await cat()).version], [one, 1]);
// Changing only the logo reaches phones without calling the card corrected. Leaving it out keeps it, null takes it off
const put = async x => { const { logo: _l, ...c } = await cat(), r = await A('PUT', '/courses/' + id, { ...c, ...x }); return [r.status, (await cat()).logo, (await cat()).version]; };
assert.deepEqual(await put({ logo: two }), [200, two, 1]); assert.deepEqual(await put({ logo: 'nonsense' }), [422, two, 1]); assert.deepEqual(await put({ town: 'Theale' }), [200, two, 2]); assert.deepEqual(await put({ logo: null }), [200, undefined, 2]); assert.deepEqual(await put({ logo: one }), [200, one, 2]);
// A player's suggested change can't bring one, and doesn't lose the one that is there
const sug = (await (await ask('POST', '/courses/submit', { ...card, name: 'New Place GC', editOf: id, logo: two })).json()).id; await A('POST', '/courses/approve/' + sug, {}); assert.deepEqual([(await cat()).name, (await cat()).logo], ['New Place GC', one]);
// A tournament keeps the logo its course had
const { createHash } = await import('node:crypto');
const { logo, tees: [tee] } = await cat(), body = { name: 'Cup Day', organiser: 'S', organiserHash: createHash('sha256').update('k').digest('hex'), settings: { game: 'stableford' }, rounds: [{ n: 1, game: 'stableford', holes: 18, course: { id, name: 'New Place', logo, tee }, groups: [] }], players: [] };
const made = await (await ask('POST', '/t', body)).json(), t2 = await (await ask('GET', '/t/' + made.code)).json(); assert.equal((t2.live ?? t2).t.rounds[0].course.logo, one, JSON.stringify(made));
// A team's card while scoring: initials under the logo, and only initials when there is none
assert.match(teamBadge('https://x/t/A/art/blue/1', 'EB', 'blue'), /team-badge is-blue".*<i>EB<\/i><img class="club-crest" src="https:\/\/x\/t\/A\/art\/blue\/1"/); assert.ok(!/<img/.test(teamBadge('', 'SH', 'red'))); assert.ok(!/<b>/.test(teamBadge('', '<b>', 'red')));
console.log('logos: ok');
