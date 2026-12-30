// The admin page's tournament routes in cloudflare-worker.js. Run: node tests/admin-tournaments.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { makeKV } from './kv-shim.mjs';
import { makeD1 } from './d1-shim.mjs';
import { signedIn, ADMIN_SQL } from './admin-session.mjs';
const worker = (await import('../cloudflare-worker.js')).default;
const env = { GAMES: makeKV(), DB: makeD1(...ADMIN_SQL), RESEND_API_KEY: 're_x', EMAIL_FROM: 'a@mail.example', EMAIL_HASH_KEY: 'h', ADMIN_SECRET: 'admin-key' }, kv = env.GAMES;
const secret = 'organiser-secret-1', organiserHash = createHash('sha256').update(secret).digest('hex');
const org = { 'X-Organiser-Secret': secret }, admin = await signedIn(env);
async function call(method, path, body, headers = {}) {
  const r = await worker.fetch(new Request('https://w.dev' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil: p => p });
  return { status: r.status, j: await r.json() };
}
const [A, B, C, D, E] = 'abcde'.split('').map(c => `P-${c.repeat(8)}`);
const tee = { name: 'White', par: Array(18).fill(4), si: Array.from({ length: 18 }, (_, i) => i + 1), courseRating: 70, slopeRating: 120 };
const round = groups => ({ holes: 18, course: { id: 'c1', name: 'Bearwood', tee }, groups });
const groups = [{ id: 'g1', players: [A, B] }, { id: 'g2', players: [C, D] }];
const players = [[A, 'Ana'], [B, 'Ben'], [C, 'Cal'], [D, 'Dee']].map(([id, name]) => ({ id, name, hcp: 10 }));
const make = async (name, x = {}) => (await call('POST', '/t', { name, organiserHash, organiser: 'Ana', settings: { game: 'stableford', size: 2 }, players, rounds: [round(groups), round(groups), round([])], ...x })).j.code;
const card = thru => ({ units: [{ key: A, ids: [A], v: Array(18).fill(2) }], players: [], thru, count: 18, sent: false, state: { log: [1] } });
const score = async (code, thru, n = 1) => { await call('POST', `/t/${code}/claim/${n}/g1`, { scorer: 'p1', name: 'Ana' }); return call('PUT', `/t/${code}/card/${n}/g1`, { scorer: 'p1', card: card(thru) }); };
const list = async () => (await call('GET', '/admin-api/tournaments', null, admin)).j;
const keysOf = code => [...kv._m.keys()].filter(k => k.includes(code));
let r;

// a signed-in admin only: no session, the old admin key and an organiser are all refused
const cup = await make('Spring Cup');
for (const h of [{}, { 'X-Admin-Key': 'admin-key', 'X-Admin-Request': '1' }, { ...org, 'X-Admin-Request': '1' }]) {
  for (const [m, p] of [['GET', ''], ['POST', `/${cup}/close`], ['DELETE', `/${cup}`]]) {
    assert.ok([401, 403].includes((await call(m, '/admin-api/tournaments' + p, null, h)).status));
    assert.equal((await call(m, '/admin/tournaments' + p, null, h)).status, 401);
  }
}
assert.equal((await call('GET', `/t/${cup}`)).j.t.status, 'open');

// the list
await call('POST', `/t/${cup}/join`, { id: A }); await call('POST', `/t/${cup}/join`, { id: E, name: 'Eve', hcp: 9 });
r = await list();
assert.equal(r.total, 1);
const { lastActivity, createdAt, ...row } = r.tournaments[0];
assert.deepEqual(row, { v: 2, code: cup, name: 'Spring Cup', organiser: 'Ana', status: 'open', starts: null, ends: null, rounds: 3, round: 1, players: 5, joined: 2, scored: false });
assert.ok(Math.abs(lastActivity - Date.now()) < 5000 && Math.abs(createdAt - Date.now()) < 5000);
assert.equal(JSON.stringify(r).includes(organiserHash), false, 'no secrets');
// last activity is the newest save of anything under the code
kv._ends.forEach((v, k) => kv._ends.set(k, v - 40 * 86400));
assert.ok(Math.abs((await list()).tournaments[0].lastActivity - (Date.now() - 40 * 864e5)) < 5000);
await score(cup, 5);
r = (await list()).tournaments[0]; assert.ok(Date.now() - r.lastActivity < 5000); assert.equal(r.scored, true);

// closing keeps the results, takes out unplayed rounds, and stops joining and scoring
r = await call('POST', `/admin-api/tournaments/${cup}/close`, null, admin); assert.equal(r.status, 200);
r = (await call('GET', `/t/${cup}`)).j;
assert.equal(r.t.status, 'finished'); assert.deepEqual(r.t.rounds.map(x => x.status), ['closed']); assert.equal(r.scores[1].g1.thru, 5); assert.equal(r.players.length, 5);
assert.equal((await call('POST', `/t/${cup}/join`, { id: 'P-ffffffff', name: 'Fay' })).j.code, 'finished');
assert.equal((await score(cup, 9)).j.code, 'closed');
assert.equal((await call('GET', `/t/${cup}`)).j.scores[1].g1.thru, 5);
r = await call('POST', `/admin-api/tournaments/${cup}/close`, null, admin); assert.equal(r.status, 200, 'closing twice is harmless');
assert.equal((await list()).tournaments[0].status, 'finished');

// closing one nobody has scored in
const empty = await make('Never started');
await call('POST', `/admin-api/tournaments/${empty}/close`, null, admin);
r = (await call('GET', `/t/${empty}`)).j; assert.equal(r.t.status, 'finished'); assert.equal(r.t.rounds.length, 1);
assert.equal((await score(empty, 3)).j.code, 'closed'); assert.deepEqual((await call('GET', `/t/${empty}`)).j.scores[1], {});

// scores in a later round, and scores that could still be fixed, are kept
const late = await make('Late', { settings: { game: 'stableford', size: 2, lock: 'finished' } });
await score(late, 18);
r = (await call('GET', `/t/${late}`)).j.t.rounds; r[0].status = 'closed';
await call('PUT', `/t/${late}`, { rounds: r }, org); await score(late, 4, 2);
await call('POST', `/admin-api/tournaments/${late}/close`, null, admin);
r = (await call('GET', `/t/${late}`)).j; assert.deepEqual(r.t.rounds.map(x => x.status), ['closed', 'closed']); assert.deepEqual([r.scores[1].g1.thru, r.scores[2].g1.thru], [18, 4]);

// one its organiser deleted is listed as that, can't be closed, and can be deleted for good
const bin = await make('Binned');
await call('DELETE', `/t/${bin}`, null, org);
r = (await list()).tournaments.find(t => t.code === bin); assert.equal(r.status, 'deleted'); assert.ok(r.deletedAt);
assert.equal((await call('POST', `/admin-api/tournaments/${bin}/close`, null, admin)).status, 409);
assert.equal((await call('DELETE', `/admin-api/tournaments/${bin}`, null, admin)).status, 200); assert.deepEqual(keysOf(bin), []);

// deleting takes everything under that code and nothing else
const others = kv._m.size - keysOf(cup).length;
r = await call('DELETE', `/admin-api/tournaments/${cup.toLowerCase()}`, null, admin); assert.equal(r.status, 200); assert.equal(r.j.left, 0);
assert.deepEqual(keysOf(cup), []); assert.equal(kv._m.size, others);
assert.equal((await call('GET', `/t/${cup}`)).j.code, 'not_found'); assert.equal((await score(cup, 6)).j.code, 'not_found'); assert.deepEqual(keysOf(cup), []);
assert.equal((await call('DELETE', `/admin-api/tournaments/${cup}`, null, admin)).status, 404);

// a card saved just after its tournament was deleted can be seen and cleared
await kv.put(`t2:${cup}:card:1:g1`, '{}', { expirationTtl: 400 * 86400 });
r = (await list()).tournaments.find(t => t.code === cup); assert.equal(r.status, 'leftover');
await call('DELETE', `/admin-api/tournaments/${cup}`, null, admin); assert.deepEqual(keysOf(cup), []);

// one made before the new tournaments: listed, and can be deleted
const old = (await call('POST', '/tournament', { name: 'Old', duration: '1m', format: 'stableford', organiserHash })).j.code;
await call('POST', '/roster/' + old, { players: [{ name: 'Ana', hcp: 1 }, { name: 'Ben', hcp: 2 }] }, org);
await kv.put(`scores:${old}:r1:g1`, '{}'); await kv.put(`claimed:${old}:1`, '{}'); await kv.put('scores:KEEPME:r1:g1', '{}');
r = (await list()).tournaments.find(t => t.code === old); assert.deepEqual([r.v, r.name, r.status, r.players], [1, 'Old', 'open', 2]);
assert.equal((await call('POST', `/admin-api/tournaments/${old}/close`, null, admin)).status, 404);
r = await call('DELETE', `/admin-api/tournaments/${old}`, null, admin); assert.equal(r.status, 200); assert.deepEqual(keysOf(old), []); assert.ok(kv._m.has('scores:KEEPME:r1:g1'));

// codes that are not codes
for (const bad of ['x', 'ABC', 'ABCDEFG', 'AB:DEF', '%2A']) assert.equal((await call('DELETE', `/admin-api/tournaments/${bad}`, null, admin)).status, 404);
console.log('admin tournament tests passed');
