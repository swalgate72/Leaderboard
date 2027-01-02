// Who may start a tournament, Ryder Cup, Club Match or league: the ticks in Course Admin, the rule's switch, and the
// server refusing the rest. And setting up a golf club from its course. Run: node tests/access.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { makeKV } from './kv-shim.mjs';
import { makeD1 } from './d1-shim.mjs';
import { signedIn } from './admin-session.mjs';
const worker = (await import('../cloudflare-worker.js')).default, dir = new URL('../cloudflare/migrations/', import.meta.url);
const env = { GAMES: makeKV(), COURSE_LIBRARY: makeKV(), DB: makeD1(...readdirSync(dir).sort().map(f => new URL(f, dir))), EMAIL_HASH_KEY: 'h', RESEND_API_KEY: 're_x', EMAIL_FROM: 'a@mail.example', COURSE_ALERT_EMAIL: 'boss@example.com' };
const mail = []; globalThis.fetch = async (url, o) => { mail.push(JSON.parse(o.body)); return new Response('{}'); };
let wait = [], ip = 1;
const call = async (method, path, body, headers = {}) => {
  const r = await worker.fetch(new Request('https://w.dev' + path, { method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `10.0.${ip >> 8}.${ip++ & 255}`, ...headers }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil: p => wait.push(p) });
  await Promise.all(wait); wait = []; const j = await r.json(); return { status: r.status, d: j.data ?? j, e: j.error };
};
const admin = await signedIn(env), A = (method, path, body) => call(method, '/admin-api' + path, body, admin), sha = s => createHash('sha256').update(s).digest('hex');
const player = async name => { const r = await call('POST', '/api/players', { displayName: name, handicapIndex: 12.4 }); assert.ok(r.d.deviceToken, JSON.stringify(r)); return { id: r.d.player.id, h: { Authorization: 'Bearer ' + r.d.deviceToken } }; };
const pat = await player('Pat Organiser'), lee = await player('Lee League'), jo = await player('Jo Player');

const par = Array(18).fill(4), course = { id: 'c', name: 'Course', par, si: par.map((_, i) => i + 1), tee: { name: 'White', rating: 72, slope: 113 } }, hash = sha('secret');
const people = ['a', 'b', 'c', 'd'].map(n => ({ id: `p_${n}00000`, name: `Player ${n}`, hcp: 10 }));
const plain = { name: 'Cup', settings: { game: 'stableford', size: 4 }, rounds: [{ n: 1, course, groups: [] }], players: [], organiserHash: hash };
const cup = club => ({ name: 'Match', settings: { game: 'ryder', pct: 100 }, organiserHash: hash, players: [], seats: {}, captains: {}, rounds: [{ holes: 18, course, groups: [], game: 'betterball' }], cup: { ...(club ? { club } : {}), min: 2, teams: { blue: { name: 'Alpha', short: 'A' }, red: { name: 'Beta', short: 'B' } } } });
const clubs = [{ id: 'c1', name: 'Alpha', short: 'ALP', colour: '#1b4fa3' }, { id: 'c2', name: 'Beta', short: 'BET', colour: '#b3261e' }], league = { name: 'Winter', clubs, fixtures: [], organiserHash: hash };
const start = { tournament: (h, x) => call('POST', '/t', { ...plain, ...x }, h), ryder: (h, x) => call('POST', '/t', { ...cup(false), ...x }, h), club: (h, x) => call('POST', '/t', { ...cup(true), ...x }, h), league: h => call('POST', '/t/league', league, h) };
const tried = async (who, x) => { const out = {}; for (const k of Object.keys(start)) out[k] = (await start[k](who.h, x)).status; return out; };
const all = n => ({ tournament: n, ryder: n, club: n, league: n });

// ── Off until an admin switches it on ────────────────────────────
assert.equal((await call('GET', '/t/cup')).d.access, 1);
assert.deepEqual(await tried({ h: {} }), all(201), 'nothing changes when the Worker is pasted');
assert.deepEqual((await call('GET', '/t/access', null, jo.h)).d, { on: false, may: [] });
const before = (await start.club({})).d.code, oldLeague = (await start.league({})).d.code, oldTourn = (await start.tournament({})).d.code;

// ── The Players tab ──────────────────────────────────────────────
for (const [m, p] of [['GET', '/players'], ['PUT', '/players/rule'], ['PUT', `/players/${pat.id}/access`], ['GET', '/clubs/course/c_ab'], ['POST', '/clubs/invite']]) assert.equal((await call(m, '/admin-api' + p, m === 'GET' ? null : { on: true, kind: 'club' }, { 'X-Admin-Request': '1' })).status, 401);
let r = await A('GET', '/players'); assert.deepEqual([r.d.on, r.d.players, r.d.ticked, r.d.list.length, r.d.more], [false, 3, 0, 3, false]);
assert.deepEqual((await A('GET', '/players?q=LEE')).d.list.map(p => [p.name, p.hcp, p.access]), [['Lee League', 12.4, []]]);
assert.equal((await A('GET', '/players?q=%25')).d.list.length, 0, 'a % is only a %');
const tick = (who, kind, on = true) => A('PUT', `/players/${who.id}/access`, { kind, on });
r = await tick(pat, 'tournament'); assert.deepEqual(r.d.access.map(a => [a.kind, a.source, a.endsAt]), [['tournament', 'manual', null]]);
await tick(pat, 'tournament'); await tick(pat, 'club'); await tick(lee, 'league');
for (const [kind, on] of [['admin', true], ['toString', true], ['club', 'yes']]) assert.equal((await A('PUT', `/players/${pat.id}/access`, { kind, on })).status, 422);
assert.equal((await A('PUT', '/players/nobody/access', { kind: 'club', on: true })).status, 404);
assert.deepEqual((await A('GET', '/players?ticked=1')).d.list.map(p => p.name).sort(), ['Lee League', 'Pat Organiser']);
const log = (await A('GET', '/account/audit')).d.entries; assert.ok(log.some(e => e.action === 'Changed a player’s access' && e.target === 'Lee League: League Admin on' && e.who === 'boss@example.com' && e.at), 'who and when is written down');

// ── On: the server refuses what isn't ticked ─────────────────────
assert.equal((await A('PUT', '/players/rule', { on: 'x' })).status, 422); assert.equal((await A('PUT', '/players/rule', { on: true })).d.on, true);
assert.deepEqual((await call('GET', '/t/access', null, pat.h)).d, { on: true, may: ['tournament', 'club'] }); assert.deepEqual((await call('GET', '/t/access')).d, { on: true, may: [] });
assert.deepEqual(await tried(jo), all(403)); assert.deepEqual(await tried({ h: {} }), all(403));
assert.deepEqual(await tried(pat), { tournament: 201, ryder: 403, club: 201, league: 403 }); assert.deepEqual(await tried(lee), { ...all(403), league: 201 });
r = await start.ryder(jo.h); assert.equal(r.d.code, 'no_access'); assert.match(r.d.error, /a Ryder Cup/);
assert.equal((await call('POST', '/tournament', { name: 'Old', duration: '1w', format: 'x', organiserHash: hash }, jo.h)).status, 403, 'nor the way older apps did it');
assert.equal((await call('PUT', `/t/${oldTourn}`, { ...cup(false), players: people }, { ...jo.h, 'X-Organiser-Secret': 'secret' })).status, 400, 'a tournament can’t be turned into a Ryder Cup');
await tick(pat, 'club', false); assert.equal((await start.club(pat.h)).status, 403); await tick(pat, 'club');

// What is already set up is run as before, with no tick
const org = { 'X-Organiser-Secret': 'secret' };
for (const c of [before, oldTourn]) assert.equal((await call('PUT', `/t/${c}`, { name: 'Renamed', view: 'org' }, org)).status, 200);
assert.equal((await call('PUT', `/t/${oldLeague}`, { ...league, rev: 1, name: 'Renamed' }, org)).status, 200);

// A Club Match in a league: whoever runs that league, or the first match of a season for someone who may start one
assert.equal((await start.club(jo.h, { inLeague: { code: oldLeague, secret: 'secret' } })).status, 201);
for (const inLeague of [{ code: oldLeague, secret: 'wrong' }, { code: oldLeague }, { code: 'ZZZZZZ', secret: 'secret' }, { fresh: true }, 'x']) assert.equal((await start.club(jo.h, { inLeague })).status, 403, JSON.stringify(inLeague));
assert.equal((await start.club(lee.h, { inLeague: { fresh: true } })).status, 201); assert.equal((await start.ryder(lee.h, { inLeague: { fresh: true } })).status, 403);

// Access from a club or a purchase counts the same, until it ends, and the tick leaves it alone
const give = (kind, source, ref, ends) => env.DB.prepare(`INSERT INTO access_grants (holder, holder_id, kind, source, source_ref, at, ends_at) VALUES ('player', ?, ?, ?, ?, '2027-01-01T00:00:00Z', ?)`).bind(jo.id, kind, source, ref, ends).run();
await give('ryder', 'club', 'k_x', null); await give('tournament', 'paid', 'o1', '2026-01-01T00:00:00Z'); await give('league', 'paid', 'o2', '2099-01-01T00:00:00Z');
await tick(jo, 'ryder'); await tick(jo, 'ryder', false); assert.deepEqual((await call('GET', '/t/access', null, jo.h)).d.may, ['ryder', 'league']);
assert.deepEqual((await call('GET', '/api/me/export', null, jo.h)).d.mayStart.map(x => x.from).sort(), ['club', 'paid']);
await call('DELETE', '/api/me', { confirm: 'DELETE' }, jo.h); assert.equal(env.DB._db.prepare('SELECT COUNT(*) AS n FROM access_grants WHERE holder_id = ?').get(jo.id).n, 0);

// ── A golf club, from its course ─────────────────────────────────
const tee = { name: 'White', color: null, par, si: course.si, yards: par.map(() => 380), courseRating: 71, slopeRating: 125 };
await env.COURSE_LIBRARY.put('course:approved:c_ab', JSON.stringify({ id: 'c_ab', name: 'East Berkshire Golf Club', location: 'Road', town: 'Town', country: 'England', tees: [tee], status: 'approved', version: 1 }));
assert.deepEqual((await A('GET', '/clubs/course/c_ab')).d, { club: null });
for (const b of [{ courseId: 'c_ab', name: '', email: 'a@b.example' }, { courseId: 'c_ab', name: 'Ann', email: 'nope' }]) assert.equal((await A('POST', '/clubs/invite', b)).status, 422);
assert.equal((await A('POST', '/clubs/invite', { courseId: 'zz', name: 'Ann', email: 'a@b.example' })).status, 404);
assert.deepEqual((await A('GET', '/clubs/course/c_ab')).d, { club: null }, 'nothing is made by a wrong try');
r = await A('POST', '/clubs/invite', { courseId: 'c_ab', name: 'Ann Admin', title: 'Manager', email: 'Ann@Club.example' }); assert.equal(r.d.invited, true); assert.equal(r.d.club.name, 'East Berkshire Golf Club');
assert.deepEqual(mail.at(-1).to, ['ann@club.example']); const token = /#join=([\w-]+)/.exec(mail.at(-1).text)[1], X = { 'X-Club-Request': '1' };
r = await A('GET', '/clubs/course/c_ab'); assert.deepEqual([r.d.staff.length, r.d.staff[0].ready, r.d.staff[0].title, r.d.imported, r.d.changes, r.d.access, r.d.members], [1, false, 'Manager', null, [], [], 0]);
assert.ok((await A('GET', '/account/audit')).d.entries.some(e => /Added someone to the staff/.test(e.action) && /Ann Admin/.test(e.target)));
// The person invited signs in with a code, and their club may start anything its ticks allow, whatever the players' rule says
await call('POST', '/club-api/auth/password', { token, password: 'correct horse battery' }, X);
const { login } = (await call('POST', '/club-api/auth/login', { email: 'ann@club.example', password: 'correct horse battery' }, X)).d, code = /code is (\d{6})/.exec(mail.at(-1).text)[1];
const res = await worker.fetch(new Request('https://w.dev/club-api/auth/code', { method: 'POST', headers: { 'Content-Type': 'application/json', ...X }, body: JSON.stringify({ login, code }) }), env, { waitUntil: () => {} }), ann = { ...X, Cookie: res.headers.get('set-cookie').split(';')[0] };
const club = (await A('GET', '/clubs/course/c_ab')).d; assert.ok(club.staff[0].ready && club.staff[0].lastIn);
for (const [path, body] of [['/t', plain], ['/t', cup(true)], ['/t/league', league]]) assert.equal((await call('POST', `/club-api/clubs/${club.club.id}${path}`, body, ann)).status, 201);
assert.equal((await A('GET', '/clubs/course/c_ab')).d.comps, 3);

// Off again
await A('PUT', '/players/rule', { on: false }); assert.deepEqual(await tried({ h: {} }), all(201));
console.log('access: ok');
