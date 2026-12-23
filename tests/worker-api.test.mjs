// Phase 1 API tests for cloudflare-worker.js against an in-memory SQLite stand-in for D1.
// Run: node tests/worker-api.test.mjs   (Node 22+, no npm packages needed)
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { makeD1 } from './d1-shim.mjs';
const root = fileURLToPath(new URL('..', import.meta.url));
const worker = (await import(root + 'cloudflare-worker.js')).default;
const env = { DB: makeD1(root + 'cloudflare/migrations/0001_identity_invites.sql', root + 'cloudflare/migrations/0002_cloud_backup.sql') };
const ctx = { waitUntil: p => p };
async function call(method, path, { body, token, ip = '1.1.1.1', raw, headers: extra } = {}) {
  const headers = { 'CF-Connecting-IP': ip, ...(extra ?? {}) };
  if (body) headers['Content-Type'] = 'application/json';
  if (raw) {
    if (token) headers.Authorization = 'Bearer ' + token;
    const r = await worker.fetch(new Request('https://w.dev' + path, { method, headers, body: raw }), env, ctx);
    const bytes = new Uint8Array(await r.arrayBuffer());
    let j = null; try { j = JSON.parse(Buffer.from(bytes).toString()); } catch {}
    return { status: r.status, j, h: r.headers, bytes };
  }
  if (token) headers.Authorization = 'Bearer ' + token;
  const r = await worker.fetch(new Request('https://w.dev' + path, { method, headers, body: body ? JSON.stringify(body) : undefined }), env, ctx);
  const bytes = new Uint8Array(await r.arrayBuffer());
  let j = null; try { j = JSON.parse(Buffer.from(bytes).toString()); } catch {}
  return { status: r.status, j, h: r.headers, bytes };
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

// ================= Phase 2: cloud backup + recovery code =================
import { createHash, randomUUID } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
const sha = b => createHash('sha256').update(b).digest('hex');
async function upload(token, data, { base, force = false, gzip = true, id = randomUUID(), badSum = false } = {}) {
  const json = Buffer.from(JSON.stringify(data));
  const bytes = gzip ? gzipSync(json) : json;
  return call('PUT', '/api/me/backup', { token, raw: bytes, headers: {
    'X-Backup-Id': id, 'X-Base-Revision': String(base), 'X-Schema-Version': '1', 'X-App-Version': 'test',
    'X-Checksum-Sha256': badSum ? '0'.repeat(64) : sha(bytes), 'X-Backup-Encoding': gzip ? 'gzip' : 'identity',
    'X-Data-Bytes': String(json.length), ...(force ? { 'X-Force': '1' } : {}) } });
}
const P = (await call('POST', '/api/players', { ip: '5.5.5.5', body: { displayName: 'Backup Tester', handicapIndex: 10 } })).j.data;
r = await call('GET', '/api/me/backup', { token: P.deviceToken }); assert.equal(r.j.data.backup, null);
r = await call('GET', '/api/me/backup/download', { token: P.deviceToken }); assert.equal(r.status, 404);
// first upload
r = await upload(P.deviceToken, { schema: 1, owner: { first_name: 'Backup' }, rounds: [1] }, { base: 0 });
assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.data.backup.revision, 1); assert.equal(r.j.data.backup.fromThisDevice, true);
const firstId = r.j.data.backup.backupId;
// identical retry of same id is idempotent
// second upload advances revision
r = await upload(P.deviceToken, { schema: 1, rounds: [1, 2] }, { base: 1 }); assert.equal(r.j.data.backup.revision, 2);
// stale base → 409 with current details
r = await upload(P.deviceToken, { schema: 1, rounds: [9] }, { base: 1 }); assert.equal(r.status, 409);
assert.equal(r.j.error.code, 'backup_conflict'); assert.equal(r.j.error.current.revision, 2);
// force wins
r = await upload(P.deviceToken, { schema: 1, rounds: [9, 9] }, { base: 1, force: true }); assert.equal(r.j.data.backup.revision, 3);
// bad checksum / bad format / too big
r = await upload(P.deviceToken, { x: 1 }, { base: 3, badSum: true }); assert.equal(r.status, 422); assert.equal(r.j.error.code, 'checksum_mismatch');
r = await call('PUT', '/api/me/backup', { token: P.deviceToken, raw: Buffer.from('hello'), headers: { 'X-Backup-Id': randomUUID(), 'X-Base-Revision': '3', 'X-Schema-Version': '1', 'X-Checksum-Sha256': sha(Buffer.from('hello')), 'X-Backup-Encoding': 'gzip' } });
assert.equal(r.status, 422);
const big = Buffer.alloc(5 * 1024 * 1024 + 10, 0x7b);
r = await call('PUT', '/api/me/backup', { token: P.deviceToken, raw: big, headers: { 'X-Backup-Id': randomUUID(), 'X-Base-Revision': '3', 'X-Schema-Version': '1', 'X-Checksum-Sha256': sha(big), 'X-Backup-Encoding': 'identity' } });
assert.equal(r.status, 413);
// download returns exactly the current bytes with headers
r = await call('GET', '/api/me/backup/download', { token: P.deviceToken });
assert.equal(r.h.get('X-Backup-Revision'), '3'); assert.equal(r.h.get('X-Backup-Encoding'), 'gzip');
assert.equal(sha(r.bytes), r.h.get('X-Checksum-Sha256'));
assert.deepEqual(JSON.parse(gunzipSync(r.bytes)), { schema: 1, rounds: [9, 9] });
// large payload is chunked and reassembled (2.5 MB, uncompressed)
const largeData = { schema: 1, pad: 'x'.repeat(2.5 * 1024 * 1024) };
r = await upload(P.deviceToken, largeData, { base: 3, gzip: false }); assert.equal(r.j.data.backup.revision, 4);
assert.equal(env.DB._db.prepare('SELECT COUNT(*) n FROM backup_chunks WHERE backup_id = ?').get(r.j.data.backup.backupId).n, 3);
r = await call('GET', '/api/me/backup/download', { token: P.deviceToken }); assert.equal(JSON.parse(Buffer.from(r.bytes)).pad.length, largeData.pad.length);
// retention: after many uploads only latest 5 (+ daily) remain, and chunks of pruned versions are gone
let rev = 4;
for (let i = 0; i < 8; i++) { r = await upload(P.deviceToken, { schema: 1, i }, { base: rev }); rev = r.j.data.backup.revision; }
assert.equal(rev, 12);
const kept = env.DB._db.prepare('SELECT COUNT(*) n FROM backup_versions WHERE player_id = ?').get(P.player.id).n;
assert.ok(kept <= 6, 'kept ' + kept);
const orphan = env.DB._db.prepare('SELECT COUNT(*) n FROM backup_chunks WHERE backup_id NOT IN (SELECT backup_id FROM backup_versions)').get().n;
assert.equal(orphan, 0);
assert.equal(env.DB._db.prepare('SELECT COUNT(*) n FROM backup_versions WHERE backup_id = ?').get(firstId).n, 0);
// other players cannot read it
r = await call('GET', '/api/me/backup/download', { token: a.deviceToken }); assert.equal(r.status, 404);
r = await call('GET', '/api/me/backup', { token: P.deviceToken }); assert.equal(r.j.data.backup.revision, 12); assert.equal(r.j.data.versionsKept, kept);
// recovery code
r = await call('GET', '/api/me', { token: P.deviceToken }); assert.equal(r.j.data.recoveryCode, null);
r = await call('POST', '/api/recovery/code/create', { token: P.deviceToken }); const rc1 = r.j.data.code;
assert.match(rc1, /^([A-HJKMNP-Z2-9]{4}-){3}[A-HJKMNP-Z2-9]{4}$/);
assert.equal(JSON.stringify(env.DB._db.prepare('SELECT * FROM recovery_identities').all()).includes(rc1.replace(/-/g, '')), false, 'code not stored');
r = await call('POST', '/api/recovery/code/create', { token: P.deviceToken }); const rc2 = r.j.data.code; assert.notEqual(rc1, rc2);
r = await call('POST', '/api/recovery/code/redeem', { ip: '6.6.6.6', body: { code: rc1 } }); assert.equal(r.j.error.code, 'recovery_failed', 'old code revoked');
r = await call('POST', '/api/recovery/code/redeem', { ip: '6.6.6.6', body: { code: rc2.toLowerCase().replace(/-/g, ' '), deviceLabel: 'iPad' } });
assert.equal(r.status, 200); assert.equal(r.j.data.player.id, P.player.id); const newDev = r.j.data.deviceToken; const rc3 = r.j.data.recoveryCode.code;
assert.notEqual(newDev, P.deviceToken); assert.notEqual(rc3, rc2);
r = await call('POST', '/api/recovery/code/redeem', { ip: '6.6.6.6', body: { code: rc2 } }); assert.equal(r.j.error.code, 'recovery_failed', 'single use');
// new device sees the backup, as not from this device, and can download it
r = await call('GET', '/api/me/backup', { token: newDev }); assert.equal(r.j.data.backup.revision, 12); assert.equal(r.j.data.backup.fromThisDevice, false); assert.equal(r.j.data.backup.deviceLabel, null);
r = await call('GET', '/api/me', { token: newDev }); assert.equal(r.j.data.devices.length, 2); assert.ok(r.j.data.recoveryCode);
// old device uploading on stale base after new device uploads → conflict
r = await upload(newDev, { schema: 1, from: 'ipad' }, { base: 12 }); assert.equal(r.j.data.backup.revision, 13);
r = await upload(P.deviceToken, { schema: 1, from: 'phone' }, { base: 12 }); assert.equal(r.status, 409); assert.equal(r.j.error.current.deviceLabel, 'iPad');
// redeem rate limit (10 failures per IP per hour)
for (let i = 0; i < 10; i++) await call('POST', '/api/recovery/code/redeem', { ip: '4.4.4.4', body: { code: 'AAAA-AAAA-AAAA-AAAA' } });
r = await call('POST', '/api/recovery/code/redeem', { ip: '4.4.4.4', body: { code: rc3 } }); assert.equal(r.status, 429);
// CORS exposes backup headers
r = await worker.fetch(new Request('https://w.dev/api/me/backup', { method: 'OPTIONS' }), env, ctx);
assert.match(r.headers.get('Access-Control-Allow-Headers'), /X-Base-Revision/); assert.match(r.headers.get('Access-Control-Expose-Headers'), /X-Backup-Revision/);
// delete removes everything
r = await call('DELETE', '/api/me/backup', { token: newDev }); assert.equal(r.j.data.deleted, true);
assert.equal(env.DB._db.prepare('SELECT COUNT(*) n FROM backup_versions WHERE player_id = ?').get(P.player.id).n, 0);
assert.equal(env.DB._db.prepare('SELECT COUNT(*) n FROM backup_chunks').get().n, 0);
r = await call('GET', '/api/me/backup', { token: newDev }); assert.equal(r.j.data.backup, null);
console.log('ALL WORKER TESTS PASSED');
