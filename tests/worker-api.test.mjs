// Phase 1 API tests for cloudflare-worker.js against an in-memory SQLite stand-in for D1.
// Run: node tests/worker-api.test.mjs   (Node 22+, no npm packages needed)
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { makeD1 } from './d1-shim.mjs';
const root = fileURLToPath(new URL('..', import.meta.url));
const worker = (await import(root + 'cloudflare-worker.js')).default;
const env = { DB: makeD1(root + 'cloudflare/migrations/0001_identity_invites.sql') };
const ctx = { waitUntil: p => p };
async function call(method, path, { body, token, ip = '1.1.1.1' } = {}) {
  const headers = { 'CF-Connecting-IP': ip };
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  const r = await worker.fetch(new Request('https://w.dev' + path, { method, headers, body: body ? JSON.stringify(body) : undefined }), env, ctx);
  return { status: r.status, j: await r.json(), h: r.headers };
}
let r;
// not configured
r = await worker.fetch(new Request('https://w.dev/api/health'), {}, ctx); assert.equal(r.status, 503);
// preflight
r = await worker.fetch(new Request('https://w.dev/api/me', { method: 'OPTIONS' }), env, ctx);
assert.match(r.headers.get('Access-Control-Allow-Headers'), /Authorization/);
// validation
r = await call('POST', '/api/players', { body: { displayName: '  ', handicapIndex: 10 } }); assert.equal(r.j.error.code, 'invalid_name');
r = await call('POST', '/api/players', { body: { displayName: 'A', handicapIndex: 60 } }); assert.equal(r.j.error.code, 'invalid_handicap');
// create
const a = (await call('POST', '/api/players', { body: { displayName: 'Steve Walgate', handicapIndex: 18.44, legacyAlias: 'STEVE-4821', deviceLabel: 'iPhone' } })).j.data;
assert.equal(a.player.handicapIndex, 18.4); assert.ok(a.deviceToken.length >= 43);
const row = env.DB._db.prepare('SELECT token_hash FROM devices').get();
assert.notEqual(row.token_hash, a.deviceToken); assert.equal(row.token_hash.length, 64);
const b = (await call('POST', '/api/players', { body: { displayName: 'Dave Smith', handicapIndex: null } })).j.data;
const c = (await call('POST', '/api/players', { body: { displayName: 'Carl', handicapIndex: '+2' } })).j.data;
// auth
r = await call('GET', '/api/me'); assert.equal(r.status, 401);
r = await call('GET', '/api/me', { token: 'x'.repeat(43) }); assert.equal(r.status, 401);
r = await call('GET', '/api/me', { token: a.deviceToken }); assert.equal(r.j.data.player.displayName, 'Steve Walgate'); assert.equal(r.j.data.devices.length, 1);
r = await call('PATCH', '/api/me', { token: a.deviceToken, body: { handicapIndex: 17.9 } }); assert.equal(r.j.data.player.handicapIndex, 17.9); assert.equal(r.j.data.player.displayName, 'Steve Walgate');
// invite
const inv = (await call('POST', '/api/invites/friend', { token: a.deviceToken })).j.data;
assert.match(inv.code, /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$/); assert.equal(inv.url, 'https://ldrbd.app/f/' + inv.code);
const inv2 = (await call('POST', '/api/invites/friend', { token: a.deviceToken })).j.data; assert.equal(inv2.code, inv.code, 'reuses open code');
// resolve with lowercase + hyphen
const messy = inv.code.slice(0, 3).toLowerCase() + '-' + inv.code.slice(3);
r = await call('GET', '/api/invites/' + encodeURIComponent(messy)); assert.equal(r.j.data.inviter.displayName, 'Steve Walgate'); assert.equal(r.j.data.isOwn, false);
assert.equal(JSON.stringify(r.j).includes(a.player.id), false, 'no ids leaked');
r = await call('GET', '/api/invites/' + inv.code, { token: a.deviceToken }); assert.equal(r.j.data.isOwn, true);
r = await call('POST', `/api/invites/${inv.code}/accept`, { token: a.deviceToken }); assert.equal(r.j.error.code, 'own_invite');
// accept
r = await call('POST', `/api/invites/${inv.code}/accept`, { token: b.deviceToken }); assert.equal(r.status, 200); assert.equal(r.j.data.alreadyConnected, false); assert.equal(r.j.data.friend.displayName, 'Steve Walgate');
r = await call('POST', `/api/invites/${inv.code}/accept`, { token: b.deviceToken }); assert.equal(r.j.data.alreadyConnected, true, 'idempotent');
assert.equal(env.DB._db.prepare('SELECT COUNT(*) n FROM friendships').get().n, 1);
r = await call('GET', '/api/invites/' + inv.code, { token: b.deviceToken }); assert.equal(r.j.data.alreadyConnected, true);
r = await call('POST', `/api/invites/${inv.code}/accept`, { token: c.deviceToken }); assert.equal(r.j.error.code, 'invite_used');
// friends both sides
r = await call('GET', '/api/friends', { token: a.deviceToken }); assert.deepEqual(r.j.data.friends.map(f => f.displayName), ['Dave Smith']);
r = await call('GET', '/api/friends', { token: b.deviceToken }); assert.deepEqual(r.j.data.friends.map(f => f.displayName), ['Steve Walgate']); assert.equal(r.j.data.friends[0].handicapIndex, 17.9);
// new invite, already-friends path
const inv3 = (await call('POST', '/api/invites/friend', { token: a.deviceToken })).j.data; assert.notEqual(inv3.code, inv.code);
r = await call('POST', `/api/invites/${inv3.code}/accept`, { token: b.deviceToken }); assert.equal(r.j.data.alreadyConnected, true);
assert.equal(env.DB._db.prepare("SELECT status FROM invites WHERE code=?").get(inv3.code).status, 'active', 'not consumed by existing friend');
// fresh rotates
const inv4 = (await call('POST', '/api/invites/friend', { token: a.deviceToken, body: { fresh: true } })).j.data; assert.notEqual(inv4.code, inv3.code);
r = await call('GET', '/api/invites/' + inv3.code); assert.equal(r.j.error.code, 'invite_revoked');
// expiry
env.DB._db.prepare("UPDATE invites SET expires_at='2020-01-01T00:00:00Z' WHERE code=?").run(inv4.code);
r = await call('GET', '/api/invites/' + inv4.code); assert.equal(r.j.error.code, 'invite_expired');
r = await call('POST', `/api/invites/${inv4.code}/accept`, { token: c.deviceToken }); assert.equal(r.j.error.code, 'invite_expired');
// revoke by non-owner fails
const inv5 = (await call('POST', '/api/invites/friend', { token: a.deviceToken })).j.data;
r = await call('POST', `/api/invites/${inv5.code}/revoke`, { token: b.deviceToken }); assert.equal(r.status, 404);
r = await call('POST', `/api/invites/${inv5.code}/revoke`, { token: a.deviceToken }); assert.equal(r.j.data.revoked, true);
// remove friend
r = await call('DELETE', `/api/friends/${a.player.id}`, { token: b.deviceToken }); assert.equal(r.j.data.removed, true);
r = await call('GET', '/api/friends', { token: a.deviceToken }); assert.equal(r.j.data.friends.length, 0);
// bad code / rate limit on failed lookups
r = await call('GET', '/api/invites/ZZZ', { ip: '9.9.9.9' }); assert.equal(r.j.error.code, 'invite_not_found');
for (let i = 0; i < 19; i++) await call('GET', '/api/invites/QQQQQQ', { ip: '9.9.9.9' });
r = await call('GET', '/api/invites/' + inv5.code, { ip: '9.9.9.9' }); assert.equal(r.status, 429);
r = await call('GET', '/api/invites/QQQQQQ', { ip: '8.8.8.8' }); assert.equal(r.status, 404);
// create-player rate limit
for (let i = 0; i < 20; i++) await call('POST', '/api/players', { ip: '7.7.7.7', body: { displayName: 'X' + i } });
r = await call('POST', '/api/players', { ip: '7.7.7.7', body: { displayName: 'Y' } }); assert.equal(r.status, 429);
// unknown + legacy route untouched
r = await call('GET', '/api/nope', { token: a.deviceToken }); assert.equal(r.status, 404);
r = await worker.fetch(new Request('https://w.dev/health'), env, ctx); assert.equal(r.status, 200);
// bad json
r = await worker.fetch(new Request('https://w.dev/api/players', { method: 'POST', body: '{bad' }), env, ctx); assert.equal(r.status, 400);
console.log('ALL WORKER TESTS PASSED');
