// Ryder Cup routes of cloudflare-worker.js (/t). Run: node tests/cup-api.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { makeKV } from './kv-shim.mjs';
const worker = (await import('../cloudflare-worker.js')).default;
const env = { GAMES: makeKV() }, sha = s => createHash('sha256').update(s).digest('hex');
const secret = 'organiser-secret-1', org = { 'X-Organiser-Secret': secret }, keys = { blue: 'blue-key', red: 'red-key' };
async function call(method, path, body, headers = {}) {
  const r = await worker.fetch(new Request('https://w.dev' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil: p => p });
  return { status: r.status, j: await r.json() };
}
const id = c => `P-${String(c).repeat(8)}`, B = 'abcd'.split('').map(id), R = 'efgh'.split('').map(id);
const tee = { name: 'White', par: Array(18).fill(4), si: Array.from({ length: 18 }, (_, i) => i + 1) };
const rd = (game, x = {}) => ({ holes: 18, course: { id: 'c', name: 'Bearwood', tee }, groups: [], game, ...x });
const cup = (x = {}) => ({ teams: { blue: { name: 'Europe', short: 'eur', players: B, captain: { id: B[0], name: 'Ana' } }, red: { name: 'USA', short: 'usa', players: R, captain: { name: 'Sam' } } }, out: [], hashes: { blue: sha(keys.blue), red: sha(keys.red) }, ...x });
const base = { name: 'Boxing Day Cup', organiserHash: sha(secret), settings: { game: 'ryder', pct: 100 }, players: [...B, ...R].map((i, k) => ({ id: i, name: `Player ${k}`, hcp: 10 })), rounds: [rd('foursomes'), rd('singles')], cup: cup() };
const pick = (n, team, ids, who = { key: keys[team] }, h = {}) => call('PUT', `/t/${code}/pick/${n}/${team}`, { ids, ...who }, h);
let r, code;

assert.equal((await call('GET', '/t/cup')).j.ok, true);
r = await call('POST', '/t', { ...base, cup: cup({ teams: { ...cup().teams, red: { name: 'USA', players: [B[0]] } } }) }); assert.equal(r.status, 400, 'nobody is in both teams');
r = await call('POST', '/t', { ...base, rounds: [rd(null)] }); assert.equal(r.status, 400, 'every round has a format');
r = await call('POST', '/t', { ...base, settings: { ...base.settings, pct: 0 } }); assert.equal((await call('GET', '/t/' + r.j.code)).j.t.settings.pct, 0, 'scratch');
code = (await call('POST', '/t', base)).j.code;
r = await call('GET', '/t/' + code);
assert.equal(r.j.t.cup.teams.blue.short, 'EUR'); assert.equal(r.j.t.cup.hashes, undefined); assert.deepEqual(r.j.picks, { 1: { blue: false, red: false }, 2: { blue: false, red: false } });

// blind: the other captain, the organiser and players only learn that a team is in
assert.equal((await pick(1, 'blue', B, { key: keys.red })).j.code, 'not_captain');
assert.equal((await pick(1, 'blue', B, {})).status, 401);
assert.equal((await pick(1, 'blue', [B[0], B[1], B[2], R[0]])).j.code, 'bad_pick', 'own team only');
assert.equal((await pick(1, 'blue', B.slice(0, 2))).j.code, 'bad_pick', 'the right number');
const blueOrder = [B[3], B[0], B[2], B[1]];
assert.equal((await pick(1, 'blue', blueOrder)).status, 200); assert.equal((await pick(1, 'blue', blueOrder)).status, 200, 'sending twice is harmless');
assert.equal((await pick(1, 'blue', B)).j.code, 'locked');
r = await call('GET', '/t/' + code); assert.deepEqual(r.j.picks[1], { blue: true, red: false }); assert.deepEqual(r.j.t.rounds[0].groups, []);
r = await call('POST', `/t/${code}/captain`, { key: keys.blue }); assert.deepEqual([r.j.team, r.j.picks[1].ids], ['blue', blueOrder]);
r = await call('POST', `/t/${code}/captain`, { key: keys.red }); assert.deepEqual([r.j.team, r.j.picks], ['red', {}]);
assert.equal((await call('POST', `/t/${code}/captain`, { key: 'no' })).status, 401);
r = await call('POST', `/t/${code}/claim/1/g1`, { scorer: 'p' }); assert.equal(r.j.code, 'not_ready', 'a phone keeps its scores and tries again');

// the organiser unlocks one team, and can pick for a captain
assert.equal((await call('DELETE', `/t/${code}/pick/1/blue`)).status, 401);
r = await call('DELETE', `/t/${code}/pick/1/blue`, null, org); assert.deepEqual(r.j.picks[1], { blue: false, red: false }); assert.equal(r.j.t.rounds[0].turns.blue, 1);
await call('PUT', '/t/' + code, { rounds: base.rounds }, org); r = await call('GET', '/t/' + code); assert.equal(r.j.t.rounds[0].turns.blue, 1, 'an older copy does not bring the old picks back');
assert.equal((await pick(1, 'blue', B)).status, 200);
r = await pick(1, 'red', [R[1], R[0], R[3], R[2]], {}, org); assert.equal(r.status, 200);

// both in: everyone sees the same matches, in order, Blue first
r = await call('GET', '/t/' + code);
assert.deepEqual(r.j.t.rounds[0].groups.map(g => g.players), [[B[0], B[1], R[1], R[0]], [B[2], B[3], R[3], R[2]]]); assert.equal(r.j.picks[1], undefined);
assert.equal((await pick(1, 'blue', blueOrder)).j.code, 'revealed'); assert.equal((await call('DELETE', `/t/${code}/pick/1/blue`, null, org)).j.code, 'revealed');
// both can pick again until a match starts
r = await call('DELETE', `/t/${code}/pick/1/all`, null, org); assert.deepEqual([r.j.t.rounds[0].groups, r.j.picks[1]], [[], { blue: false, red: false }]);
await pick(1, 'blue', B); await pick(1, 'red', R);
assert.equal((await call('POST', `/t/${code}/claim/1/g2`, { scorer: 'p', name: 'Ana' })).status, 200);
assert.equal((await call('DELETE', `/t/${code}/pick/1/all`, null, org)).j.code, 'started');
r = await call('PUT', `/t/${code}/card/1/g2`, { scorer: 'p', card: { units: [{ key: 'blue', ids: B.slice(2), v: [1] }], players: [], thru: 1, count: 18 } }); assert.equal(r.status, 200);

// an organiser's change keeps the revealed matches; an award is kept; a withdrawal changes later rounds only
let live = (await call('GET', '/t/' + code)).j;
r = await call('PUT', '/t/' + code, { cup: { ...live.t.cup, out: [B[0]] }, rounds: live.t.rounds.map(x => (x.n === 1 ? { ...x, groups: x.groups.map(g => (g.id === 'g1' ? { ...g, award: { to: 'red', note: 'Walkover <b>' } } : g)) } : x)) }, org);
assert.equal(r.j.t.rounds[0].groups.length, 2); assert.deepEqual(r.j.t.rounds[0].groups[0].award, { to: 'red', note: 'Walkover  b' });
assert.equal((await pick(2, 'red', R)).j.code, 'bad_pick', 'three matches now');
assert.equal((await pick(2, 'red', R.slice(0, 3))).status, 200);
assert.equal((await pick(2, 'blue', B.slice(0, 3))).j.code, 'bad_pick', 'a withdrawn player'); 
assert.equal((await call('POST', `/t/${code}/captain`, { key: keys.red })).j.team, 'red', 'captain links still work after a change');
// picks for one format never count for another
live = (await call('GET', '/t/' + code)).j;
r = await call('PUT', '/t/' + code, { rounds: live.t.rounds.map(x => (x.n === 2 ? { ...x, game: 'foursomes' } : x)) }, org); assert.equal(r.j.picks[2].red, false);
// a new link for one captain ends the old one
r = await call('PUT', '/t/' + code, { cup: { ...live.t.cup, hashes: { blue: sha('new') } } }, org); assert.equal(r.status, 200);
assert.equal((await call('POST', `/t/${code}/captain`, { key: keys.blue })).status, 401); assert.equal((await call('POST', `/t/${code}/captain`, { key: 'new' })).j.team, 'blue');
assert.equal(/"hashes"|organiserHash/.test(JSON.stringify((await call('GET', '/t/' + code)).j)), false);
console.log('cup api ok');
