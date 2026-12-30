// Deleting a tournament for everyone, and restoring it (/t in cloudflare-worker.js). Run: node tests/tourn-delete.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { makeKV } from './kv-shim.mjs';
const worker = (await import('../cloudflare-worker.js')).default;
const env = { GAMES: makeKV() }, kv = env.GAMES, secret = 'organiser-secret-1', organiserHash = createHash('sha256').update(secret).digest('hex'), org = { 'X-Organiser-Secret': secret };
let later = [];
async function call(method, path, body, headers = {}) {
  const r = await worker.fetch(new Request('https://w.dev' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil: p => later.push(p) });
  await Promise.all(later); later = [];
  return { status: r.status, j: await r.json() };
}
const [A, B, E] = 'abe'.split('').map(c => `P-${c.repeat(8)}`), tee = { name: 'White', par: Array(18).fill(4), si: Array.from({ length: 18 }, (_, i) => i + 1) };
const base = { name: 'Spring Cup', organiserHash, settings: { game: 'stableford' }, players: [{ id: A, name: 'Ana', hcp: 10 }, { id: B, name: 'Ben', hcp: 12 }], rounds: [{ holes: 18, course: { id: 'c1', name: 'Bearwood', tee }, groups: [{ id: 'g1', players: [A, B] }] }] };
const card = { scorer: 'p1', name: 'Ana', card: { units: [{ key: A, ids: [A], v: [2] }], players: [], thru: 1, count: 18, state: { log: [1] } } };
const realNow = Date.now, day = 864e5;
let r = await call('POST', '/t', base); const code = r.j.code;
await call('POST', `/t/${code}/join`, { id: E, name: 'Eve', hcp: 9 }); await call('POST', `/t/${code}/claim/1/g1`, { scorer: 'p1', name: 'Ana' }); await call('PUT', `/t/${code}/card/1/g1`, card);
const before = (await call('GET', '/t/' + code)).j;

// organisers only
for (const h of [{}, { 'X-Organiser-Secret': 'no' }]) { assert.equal((await call('DELETE', '/t/' + code, null, h)).status, 401); assert.equal((await call('POST', `/t/${code}/restore`, {}, h)).status, 401); }
r = await call('DELETE', '/t/' + code, null, org); assert.equal(r.status, 200); const { deletedAt } = r.j;
assert.equal((await call('DELETE', '/t/' + code, null, org)).j.deletedAt, deletedAt, 'twice is harmless and does not restart the 60 days');

// nothing works on it, for anyone
for (const [m, p, b, h] of [['GET', ''], ['PUT', '', { name: 'X' }, org], ['POST', '/join', { id: A }], ['POST', '/claim/1/g1', { scorer: 'p1' }], ['PUT', '/card/1/g1', card], ['GET', '/card/1/g1'], ['GET', '/organiser', null, org]]) {
  r = await call(m, `/t/${code}${p}`, b, h); assert.deepEqual([r.status, r.j.code, r.j.at], [410, 'deleted', deletedAt], m + p);
  assert.equal(/Spring|Ana/.test(JSON.stringify(r.j)), false);
}
assert.equal((await call('POST', `/t/${code}/restore`, {})).status, 401, 'a player cannot restore it');
assert.ok(Math.abs(kv._ends.get('t2:' + code) - (deletedAt / 1000 + 60 * 86400)) < 5, 'expires after 60 days');

// restored as it was, code and all
r = await call('POST', `/t/${code}/restore`, {}, org); assert.equal(r.status, 200); assert.ok(r.j.t.restoredAt > deletedAt);
const after = (await call('GET', '/t/' + code)).j, plain = x => { const { at: _a, t: { restoredAt: _r, ...t }, ...rest } = x; return { ...rest, t }; };
assert.deepEqual(plain(after), plain(before)); assert.equal(after.t.deletedAt, undefined);
assert.ok(kv._ends.get('t2:' + code) > Date.now() / 1000 + 399 * 86400); assert.equal([...kv._m.keys()].some(k => k.startsWith('t2del:')), false);
assert.equal((await call('PUT', `/t/${code}/card/1/g1`, card)).status, 200);
assert.equal((await call('POST', `/t/${code}/restore`, {}, org)).status, 200, 'restoring one that is not deleted changes nothing');

// day 59: still there. Day 60: wiped with its players and scores, and nothing else
const other = (await call('POST', '/t', base)).j.code;
const start = (await call('DELETE', '/t/' + code, null, org)).j.deletedAt;
Date.now = () => start + 59 * day; await call('POST', '/t', base); assert.equal((await call('GET', '/t/' + code)).status, 410);
Date.now = () => start + 60 * day; assert.equal((await call('POST', `/t/${code}/restore`, {}, org)).j.code, 'not_found');
await call('POST', '/t', base);
assert.deepEqual([...kv._m.keys()].filter(k => k.includes(code)), []); assert.equal((await call('GET', '/t/' + code)).j.code, 'not_found'); assert.equal((await call('GET', '/t/' + other)).status, 200);
Date.now = realNow;
console.log('tournament delete tests passed');
