// The admin app's own routes in cloudflare-worker.js: /live, /flags, one tournament, approving a round, and what an
// assistant may not do. Run: node tests/admin-live.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { makeKV } from './kv-shim.mjs';
import { makeD1 } from './d1-shim.mjs';
import { signedIn, ADMIN_SQL } from './admin-session.mjs';
const worker = (await import('../cloudflare-worker.js')).default;
const sql = ['0002_cloud_backup', '0003_recovery_security', '0004_course_requests', '0005_provisional_courses'].map(f => fileURLToPath(new URL(`../cloudflare/migrations/${f}.sql`, import.meta.url)));
const env = { GAMES: makeKV(), COURSE_LIBRARY: makeKV(), DB: makeD1(ADMIN_SQL[0], ...sql, ADMIN_SQL[1]), EMAIL_HASH_KEY: 'h', RESEND_API_KEY: 're_x', EMAIL_FROM: 'a@mail.example' };
globalThis.fetch = async () => new Response('{}');   // no email leaves
const admin = await signedIn(env), sha = s => createHash('sha256').update(s).digest('hex');
async function call(method, path, body, headers = {}) {
  const r = await worker.fetch(new Request('https://w.dev' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil: p => p });
  return { status: r.status, j: await r.json() };
}
const A = (method, path, body) => call(method, '/admin-api' + path, body, admin), live = async (t = 0) => (await A('GET', '/live?t=' + t)).j.data;

// An assistant, signed in with a token
const db = env.DB._db;
const made = await A('POST', '/account/tokens', { label: 'Muse' }); assert.ok(made.j.data, JSON.stringify(made));
const secret = made.j.data.token;
const signIn = await worker.fetch(new Request('https://w.dev/admin-api/auth/assistant', { method: 'POST', headers: { 'X-Admin-Request': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ token: secret }) }), env, { waitUntil: p => p });
const helper = { Cookie: signIn.headers.get('set-cookie').split(';')[0], 'X-Admin-Request': '1' };

// Nobody signed in hears anything
for (const p of ['/live', '/flags', '/tournaments/ABCDEF']) assert.equal((await call('GET', '/admin-api' + p, null, { 'X-Admin-Request': '1' })).status, 401);

// Each mark moves only for its own kind of change
let a = await live(), b = await live();
assert.deepEqual(a, b, 'nothing happened, so nothing moves');
await call('POST', '/api/course-requests', { courseName: 'Sonning', location: 'Reading' });
b = await live(); assert.notEqual(b.requests, a.requests); assert.equal(b.courses, a.courses); a = b;
const holes = f => Array.from({ length: 18 }, (_, i) => f(i)), tee = { name: 'White', color: 'white', par: holes(() => 4), si: holes(i => i + 1), yards: holes(() => 400), courseRating: 70, slopeRating: 120 };
const id = (await A('POST', '/courses/submit', { name: 'Bearwood', tees: [tee] })).j.id;
b = await live(); assert.equal(b.courses, a.courses + 1); a = b;
await A('POST', `/courses/approve/${id}`, {}); b = await live(); assert.ok(b.courses > a.courses); a = b;
await A('PUT', `/courses/${id}`, { name: 'Bearwood', tees: [{ ...tee, color: 'gold' }] }); b = await live(); assert.ok(b.courses > a.courses); a = b;

// Tournaments: a new one, a score and a round approved are each announced
const C = 'abcd'.split('').map(c => `P-${c.repeat(8)}`), org = { 'X-Organiser-Secret': 'organiser-secret-1' };
const round = groups => ({ holes: 18, course: { id: 'c1', name: 'Bearwood', tee }, groups }), groups = [{ id: 'g1', players: C.slice(0, 2) }, { id: 'g2', players: C.slice(2) }];
const make = async (settings = {}) => (await call('POST', '/t', { name: 'Spring', organiserHash: sha('organiser-secret-1'), organiser: 'Ana', settings: { game: 'stableford', size: 2, ...settings }, players: C.map((id, i) => ({ id, name: 'Player ' + i, hcp: 10 })), rounds: [round(groups), round(groups)] })).j.code;
const score = async (code, n, g) => { await call('POST', `/t/${code}/claim/${n}/${g}`, { scorer: 'p' + g, name: 'Ana' }); const ids = groups.find(x => x.id === g).players; return call('PUT', `/t/${code}/card/${n}/${g}`, { scorer: 'p' + g, card: { units: [{ key: ids[0], ids: [ids[0]], v: holes(() => 2) }], players: [], thru: 18, count: 18, sent: true, state: { log: [1] } } }); };
const first = await make(); b = await live(); assert.ok(b.tourns.rev > 0);
const code = await make(); a = b; b = await live(a.tourns.rev); assert.deepEqual(b.tourns.codes, [code], 'only what is new since then'); a = b;
assert.deepEqual((await live(a.tourns.rev)).tourns.codes, []);
for (const g of ['g1', 'g2']) assert.equal((await score(code, 1, g)).status, 200);
assert.deepEqual((await live(a.tourns.rev)).tourns.codes, [code]);
let one = (await A('GET', '/tournaments/' + code)).j;
assert.equal(one.row.name, 'Spring'); assert.equal(one.row.scored, true); assert.equal(one.live.scores[1].g1.thru, 18); assert.ok(one.live.rev > 0);
assert.ok(!JSON.stringify(one).includes(sha('organiser-secret-1')), 'no secrets');

// Approving: the round looked at, with the scores looked at
const approve = (body, h = admin, c = code) => call('POST', `/admin-api/tournaments/${c}/approve`, body, h);
assert.equal((await approve({ round: 2, rev: one.live.rev })).status, 409);
assert.equal((await approve({ round: 1, rev: one.live.rev - 1 })).status, 409);
assert.equal((await approve({ round: 1, rev: one.live.rev }, helper)).status, 403);
assert.equal((await approve({ round: 1, rev: one.live.rev })).status, 200);
assert.equal((await approve({ round: 1, rev: one.live.rev })).status, 409, 'once');
one = (await A('GET', '/tournaments/' + code)).j; assert.deepEqual(one.live.t.rounds.map(r => r.status === 'closed'), [true, false]); assert.equal(one.live.t.status, 'open');
for (const g of ['g1', 'g2']) assert.equal((await score(code, 2, g)).status, 200);
one = (await A('GET', '/tournaments/' + code)).j;
assert.equal((await approve({ round: 2, rev: one.live.rev })).j.status, 'finished', 'the last round finishes it');
// Handicaps that change between rounds are worked out on the organiser's phone
const auto = await make({ change: 'auto' }); one = (await A('GET', '/tournaments/' + auto)).j;
assert.equal((await approve({ round: 1, rev: one.live.rev }, admin, auto)).status, 409);
// Deleted by its organiser, then for good
await call('DELETE', '/t/' + first, null, org); one = (await A('GET', '/tournaments/' + first)).j; assert.equal(one.row.status, 'deleted'); assert.equal(one.live, null);
await A('DELETE', '/tournaments/' + first); assert.equal((await A('GET', '/tournaments/' + first)).status, 404);

// An assistant reads and edits, and may do none of the rest
b = (await call('GET', '/admin-api/live', null, helper)).j.data; assert.deepEqual(Object.keys(b).sort(), ['courses', 'requests']);
const req = db.prepare('SELECT id FROM course_requests').get().id;
assert.equal((await call('GET', '/admin-api/courses', null, helper)).status, 200);
assert.equal((await call('PUT', '/admin-api/courses/' + id, { name: 'Bearwood', tees: [{ ...tee, color: 'red' }] }, helper)).status, 200);
a = await live();
for (const [m, p] of [['GET', '/flags'], ['GET', '/tournaments/' + code], ['DELETE', '/tournaments/' + code], ['POST', '/courses/approve/x'], ['DELETE', '/courses/' + id], ['DELETE', '/courses/pending/x'], ['POST', `/course-requests/${req}/approve`]])
  assert.equal((await call(m, '/admin-api' + p, m === 'POST' ? {} : null, helper)).status, 403, `${m} ${p}`);
const turnedDown = await call('PATCH', '/admin-api/course-requests/' + req, { status: 'rejected' }, helper);
assert.ok(turnedDown.status >= 400); assert.equal(db.prepare('SELECT status FROM course_requests').get().status, 'new');

// What was refused is a security flag, and moves the audit mark
assert.ok((await live()).audit > a.audit);
const { flags } = (await A('GET', '/flags')).j.data;
assert.ok(flags.length >= 7 && flags.every(f => f.result === 'refused' && f.who === 'Muse')); assert.ok(!JSON.stringify(flags).includes(secret));
console.log('admin live ok');
