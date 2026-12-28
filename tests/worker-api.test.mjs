// Phase 1 API tests for cloudflare-worker.js against an in-memory SQLite stand-in for D1.
// Run: node tests/worker-api.test.mjs   (Node 22+, no npm packages needed)
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { makeD1 } from './d1-shim.mjs';
const root = fileURLToPath(new URL('..', import.meta.url));
const worker = (await import(root + 'cloudflare-worker.js')).default;
const env = { DB: makeD1(root + 'cloudflare/migrations/0001_identity_invites.sql', root + 'cloudflare/migrations/0002_cloud_backup.sql', root + 'cloudflare/migrations/0003_recovery_security.sql', root + 'cloudflare/migrations/0004_course_requests.sql', root + 'cloudflare/migrations/0005_provisional_courses.sql') };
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

// ================= Phase 3: recovery email, moves, devices, privacy =================
// Unknown vs revoked tokens
r = await call('GET', '/api/me', { token: 'z'.repeat(43) }); assert.equal(r.j.error.reason, 'unknown_device');
r = await call('GET', '/api/health'); assert.deepEqual({ db: r.j.data.db, email: r.j.data.email }, { db: true, email: false });
r = await call('POST', '/api/recovery/email/start', { body: { email: 'a@b.co' } }); assert.equal(r.status, 503, 'email off without secrets');
// Turn email on with a fake Resend
const sent = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url).startsWith('https://api.resend.com/')) { sent.push(JSON.parse(init.body)); return new Response('{"id":"x"}', { status: 200 }); }
  return realFetch(url, init);
};
Object.assign(env, { RESEND_API_KEY: 're_test', EMAIL_HASH_KEY: 'k'.repeat(40), EMAIL_FROM: 'Leaderboard <recovery@mail.ldrbd.app>' });
r = await call('GET', '/api/health'); assert.equal(r.j.data.email, true);
// 1. Profile without email
const E = (await call('POST', '/api/players', { ip: '7.7.7.1', body: { displayName: 'Email Tester', handicapIndex: 12, deviceLabel: 'iPhone' } })).j.data;
r = await call('GET', '/api/me', { token: E.deviceToken }); assert.equal(r.j.data.recoveryEmail, null); assert.equal(r.j.data.emailAvailable, true);
// 2. Add recovery email → confirmation link
r = await call('POST', '/api/me/recovery-email', { token: E.deviceToken, body: { email: 'not-an-email' } }); assert.equal(r.j.error.code, 'invalid_email');
// Resend refusal: the owner sees Resend's status and error name; logs hold no key or address
{
  const saveFetch = globalThis.fetch, saveErr = console.error, logs = [];
  globalThis.fetch = async (url, init) => String(url).startsWith('https://api.resend.com/')
    ? new Response(JSON.stringify({ statusCode: 403, name: 'validation_error', message: 'You can only send to your own address (owner@example.org) until a domain is verified.' }), { status: 403 })
    : saveFetch(url, init);
  console.error = (...a) => logs.push(a.join(' '));
  env.RESEND_API_KEY = ' "re_secretvalue123" ';
  r = await call('POST', '/api/me/recovery-email', { token: E.deviceToken, body: { email: 'fail.case@example.net' } });
  console.error = saveErr; globalThis.fetch = saveFetch; env.RESEND_API_KEY = 're_test';
  assert.equal(r.status, 502); assert.equal(r.j.error.provider.status, 403);
  assert.match(r.j.error.provider.error, /^validation_error You can only send/);
  const all = logs.join('\n') + JSON.stringify(r.j);
  assert.match(logs.join(' '), /status=403 .*key=len=\d+ prefix=re_ has-whitespace has-quotes fromDomain=mail\.ldrbd\.app/);
  for (const bad of ['secretvalue', 'fail.case', 'owner@example.org', 'example.net']) assert.equal(all.includes(bad), false, 'no ' + bad + ' in logs or reply');
}
r = await call('POST', '/api/me/recovery-email', { token: E.deviceToken, body: { email: '  Steve.Tester@Example.co.uk ' } });
assert.equal(r.j.data.hint, 's•••@e•••.uk'); assert.equal(sent.length, 1);
assert.deepEqual(sent[0].to, ['steve.tester@example.co.uk']);
const vtok = sent[0].text.match(/verify-email=([A-Za-z0-9_\-]+)/)[1];
const dbDump = () => JSON.stringify(['recovery_emails', 'magic_links', 'devices', 'recovery_identities', 'players'].map(t => env.DB._db.prepare('SELECT * FROM ' + t).all()));
assert.equal(dbDump().toLowerCase().includes('example.co.uk'), false, 'address never stored');
assert.equal(dbDump().includes(vtok), false, 'token never stored');
r = await call('GET', '/api/me', { token: E.deviceToken }); assert.equal(r.j.data.recoveryEmail, null, 'not active until confirmed');
// Opening the link (page GET, or the page asking what it is for, however often) uses nothing up
for (let i = 0; i < 3; i++) {
  r = await call('GET', '/api/recovery-email/verify?token=' + vtok); assert.notEqual(r.status, 200);
  r = await call('POST', '/api/recovery-email/check', { body: { token: vtok } });
  assert.deepEqual([r.j.data.hint, r.j.data.displayName, r.j.data.playerId], ['s•••@e•••.uk', 'Email Tester', E.player.id]);
}
r = await call('GET', '/api/me', { token: E.deviceToken }); assert.equal(r.j.data.recoveryEmail, null, 'checking does not confirm');
// Confirmed from a device signed in as someone else: the email goes to the account that asked, theirs is untouched
const O = (await call('POST', '/api/players', { ip: '7.7.7.2', body: { displayName: 'Other Player', handicapIndex: 18.7 } })).j.data;
r = await call('POST', '/api/recovery-email/verify', { token: O.deviceToken, body: { token: vtok } });
assert.equal(r.j.data.verified, true); assert.equal(r.j.data.playerId, E.player.id);
r = await call('GET', '/api/me', { token: O.deviceToken }); assert.equal(r.j.data.recoveryEmail, null, 'other profile unchanged');
r = await call('POST', '/api/recovery-email/verify', { body: { token: vtok } }); assert.equal(r.j.error.code, 'link_used', 'verify link single use');
assert.match(r.j.error.message, /already used\. s•••@e•••\.uk is confirmed for Email Tester/);
r = await call('POST', '/api/recovery-email/check', { body: { token: 'x'.repeat(43) } }); assert.equal(r.j.error.code, 'link_invalid');
{ // superseded and expired links, on the other profile
  const linkFor = async email => { await call('POST', '/api/me/recovery-email', { token: O.deviceToken, body: { email } }); return sent.pop().text.match(/verify-email=([A-Za-z0-9_\-]+)/)[1]; };
  const v1 = await linkFor('other@example.org'), v2 = await linkFor('other@example.org');
  for (const p of ['check', 'verify']) {
    r = await call('POST', '/api/recovery-email/' + p, { body: { token: v1 } });
    assert.equal(r.j.error.code, 'link_replaced'); assert.match(r.j.error.message, /newest email.*send a new one/);
  }
  env.DB._db.prepare(`UPDATE magic_links SET expires_at = '2020-01-01T00:00:00.000Z' WHERE player_id = ? AND revoked_at IS NULL`).run(O.player.id);
  for (const p of ['check', 'verify']) {
    r = await call('POST', '/api/recovery-email/' + p, { body: { token: v2 } });
    assert.equal(r.j.error.code, 'link_expired'); assert.match(r.j.error.message, /send a new one/);
  }
  r = await call('GET', '/api/me', { token: O.deviceToken }); assert.equal(r.j.data.recoveryEmail, null);
}
r = await call('GET', '/api/me', { token: E.deviceToken }); assert.equal(r.j.data.recoveryEmail.hint, 's•••@e•••.uk');
// 3. Back up
r = await upload(E.deviceToken, { schema: 1, owner: { first_name: 'Email' }, rounds: [1] }, { base: 0 }); assert.equal(r.j.data.backup.revision, 1);
// generic answers: unknown address gets the same reply and no email
const before = sent.length;
r = await call('POST', '/api/recovery/email/start', { ip: '7.7.7.2', body: { email: 'nobody@example.com' } });
assert.deepEqual(r.j.data, { sent: true, expiresInMinutes: 15 }); assert.equal(sent.length, before);
// 4. Recover on device 2 by email
r = await call('POST', '/api/recovery/email/start', { ip: '7.7.7.2', body: { email: 'STEVE.TESTER@example.co.uk' } });
assert.deepEqual(r.j.data, { sent: true, expiresInMinutes: 15 }); assert.equal(sent.length, before + 1);
const mail = sent.at(-1); const ecode = mail.text.match(/recover=([A-Z0-9]{12})/)[1];
assert.ok(mail.text.includes(ecode.match(/.{4}/g).join('-')), 'typed code in email');
assert.equal(mail.text.includes(E.deviceToken), false); assert.equal(dbDump().includes(ecode), false, 'email code never stored');
r = await call('POST', '/api/recovery/email/redeem', { ip: '7.7.7.3', body: { code: ecode.toLowerCase().match(/.{4}/g).join(' '), deviceLabel: 'iPad' } });
assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal(r.j.data.player.id, E.player.id); assert.equal(r.j.data.method, 'email');
const E2 = r.j.data.deviceToken;
r = await call('GET', '/api/me/backup', { token: E2 }); assert.equal(r.j.data.backup.revision, 1);
// 7. reused link fails
r = await call('POST', '/api/recovery/email/redeem', { ip: '7.7.7.3', body: { code: ecode } }); assert.equal(r.j.error.code, 'recovery_failed', 'email code single use');
// expired link fails
r = await call('POST', '/api/recovery/email/start', { ip: '7.7.7.2', body: { email: 'steve.tester@example.co.uk' } });
const ecode2 = sent.at(-1).text.match(/recover=([A-Z0-9]{12})/)[1];
env.DB._db.prepare("UPDATE magic_links SET expires_at = '2020-01-01T00:00:00Z' WHERE purpose = 'recover' AND used_at IS NULL").run();
r = await call('POST', '/api/recovery/email/redeem', { ip: '7.7.7.3', body: { code: ecode2 } }); assert.equal(r.j.error.code, 'recovery_failed', 'expired');
// a newer email replaces the older code
const clearAddrLimit = () => env.DB._db.prepare("DELETE FROM rate_limits WHERE key LIKE 'email_start_addr:%'").run();
clearAddrLimit();
r = await call('POST', '/api/recovery/email/start', { ip: '7.7.6.1', body: { email: 'steve.tester@example.co.uk' } });
const ecode3 = sent.at(-1).text.match(/recover=([A-Z0-9]{12})/)[1];
r = await call('POST', '/api/recovery/email/start', { ip: '7.7.6.2', body: { email: 'steve.tester@example.co.uk' } });
const ecode4 = sent.at(-1).text.match(/recover=([A-Z0-9]{12})/)[1]; assert.notEqual(ecode4, ecode3);
r = await call('POST', '/api/recovery/email/redeem', { ip: '7.7.7.3', body: { code: ecode3 } }); assert.equal(r.j.error.code, 'recovery_failed', 'superseded');
// per-address limit: 3 an hour, then the same answer and no email
r = await call('POST', '/api/recovery/email/start', { ip: '7.7.6.3', body: { email: 'steve.tester@example.co.uk' } });
const sentNow = sent.length;
r = await call('POST', '/api/recovery/email/start', { ip: '7.7.6.4', body: { email: 'steve.tester@example.co.uk' } });
assert.deepEqual(r.j.data, { sent: true, expiresInMinutes: 15 }); assert.equal(sent.length, sentNow, 'no email past the limit');
clearAddrLimit();
// IP limit on starting
for (let i = 0; i < 6; i++) r = await call('POST', '/api/recovery/email/start', { ip: '7.7.7.9', body: { email: `x${i}@example.com` } });
assert.equal(r.status, 429);
// 5. Devices: list, revoke the first device, it loses access
r = await call('GET', '/api/me', { token: E2 }); assert.equal(r.j.data.devices.length, 2);
const firstDev = r.j.data.devices.find(d => !d.thisDevice); assert.equal(firstDev.label, 'iPhone');
// another player cannot revoke it (or even see it)
r = await call('DELETE', '/api/me/devices/' + firstDev.id, { token: a.deviceToken }); assert.equal(r.status, 404);
r = await call('DELETE', '/api/me/devices/' + firstDev.id, { token: E2 }); assert.equal(r.j.data.revoked, true); assert.equal(r.j.data.thisDevice, false);
r = await call('GET', '/api/me', { token: E.deviceToken }); assert.equal(r.status, 401); assert.equal(r.j.error.reason, 'device_revoked');
r = await call('GET', '/api/me/backup/download', { token: E.deviceToken }); assert.equal(r.status, 401);
r = await upload(E.deviceToken, { schema: 1, evil: true }, { base: 1, force: true }); assert.equal(r.status, 401, 'revoked device cannot overwrite');
// 6. Repeat recovery using the recovery code
r = await call('POST', '/api/recovery/code/create', { token: E2 }); const erc = r.j.data.code;
r = await call('POST', '/api/recovery/code/redeem', { ip: '7.7.8.1', body: { code: erc, deviceLabel: 'Android' } });
assert.equal(r.j.data.player.id, E.player.id); const E3 = r.j.data.deviceToken;
r = await call('GET', '/api/me/backup', { token: E3 }); assert.equal(r.j.data.backup.revision, 1);
// incorrect codes fail safely, with one generic message
r = await call('POST', '/api/recovery/code/redeem', { ip: '7.7.8.2', body: { code: 'ABCD-EFGH-JKMN-PQRS' } }); assert.equal(r.j.error.code, 'recovery_failed');
r = await call('POST', '/api/recovery/email/redeem', { ip: '7.7.8.2', body: { code: 'ABCD-EFGH-JKMN' } }); assert.equal(r.j.error.code, 'recovery_failed');
r = await call('POST', '/api/transfer/redeem', { ip: '7.7.8.2', body: { code: 'ABCDE-FGHJK' } }); assert.equal(r.j.error.code, 'transfer_failed');
// Move from the old phone: short-lived, single use, no token inside
r = await call('POST', '/api/me/transfer', { token: E3 }); const mv = r.j.data;
assert.match(mv.code, /^[A-Z2-9]{5}-[A-Z2-9]{5}$/); assert.equal(mv.link, 'https://ldrbd.app/#move=' + mv.code.replace('-', ''));
assert.equal(mv.link.includes(E3), false); assert.ok(Date.parse(mv.expiresAt) - Date.now() <= 10 * 60 * 1000 + 1000);
assert.equal(dbDump().includes(mv.code.replace('-', '')), false, 'move code never stored');
r = await call('POST', '/api/transfer/redeem', { ip: '7.7.8.3', body: { code: mv.code.toLowerCase() } }); assert.equal(r.j.data.player.id, E.player.id); const E4 = r.j.data.deviceToken;
r = await call('POST', '/api/transfer/redeem', { ip: '7.7.8.3', body: { code: mv.code } }); assert.equal(r.j.error.code, 'transfer_failed', 'single use');
r = await call('POST', '/api/me/transfer', { token: E3 }); const mv2 = r.j.data;
env.DB._db.prepare("UPDATE magic_links SET expires_at = '2020-01-01T00:00:00Z' WHERE purpose = 'transfer' AND used_at IS NULL").run();
r = await call('POST', '/api/transfer/redeem', { ip: '7.7.8.3', body: { code: mv2.code } }); assert.equal(r.j.error.code, 'transfer_failed', 'expired');
// any recovery revokes open move codes
r = await call('POST', '/api/me/transfer', { token: E3 }); const mv3 = r.j.data;
r = await call('POST', '/api/recovery/code/create', { token: E3 }); const erc2 = r.j.data.code;
r = await call('POST', '/api/recovery/code/redeem', { ip: '7.7.8.4', body: { code: erc2 } }); const E5 = r.j.data.deviceToken;
r = await call('POST', '/api/transfer/redeem', { ip: '7.7.8.3', body: { code: mv3.code } }); assert.equal(r.j.error.code, 'transfer_failed', 'revoked by recovery');
// 8. Another player can't reach this player's data by changing ids
r = await call('GET', '/api/me/backup', { token: a.deviceToken }); assert.notEqual(r.j.data.backup?.revision, 1);
r = await call('DELETE', '/api/friends/' + E.player.id, { token: a.deviceToken }); assert.equal(r.j.data.removed, true);
assert.equal((await call('GET', '/api/me/backup', { token: E5 })).j.data.backup.revision, 1, 'untouched');
r = await call('GET', '/api/me/backup?player=' + E.player.id, { token: a.deviceToken }); assert.notEqual(r.j.data.backup?.revision, 1);
r = await call('GET', `/api/players/${E.player.id}/backup`, { token: a.deviceToken }); assert.equal(r.status, 404);
// Remove and change the recovery email
r = await call('DELETE', '/api/me/recovery-email', { token: E5 }); assert.equal(r.j.data.removed, true);
r = await call('POST', '/api/recovery/email/start', { ip: '7.7.9.1', body: { email: 'steve.tester@example.co.uk' } });
assert.equal(r.j.data.sent, true);
// one address can't be confirmed for two profiles
r = await call('POST', '/api/me/recovery-email', { token: a.deviceToken, body: { email: 'shared@example.com' } });
const vA = sent.at(-1).text.match(/verify-email=([A-Za-z0-9_\-]+)/)[1];
await call('POST', '/api/recovery-email/verify', { body: { token: vA } });
{
  const add = (token, move) => call('POST', '/api/me/recovery-email', { token, body: { email: 'shared@example.com', ...(move ? { move: true } : {}) } });
  const link = (p, t, more = {}) => call('POST', '/api/recovery-email/' + p, { body: { token: t, ...more } });
  const tok = () => sent.at(-1).text.match(/verify-email=([A-Za-z0-9_\-]+)/)[1];
  const hintOf = async token => (await call('GET', '/api/me', { token })).j.data.recoveryEmail?.hint ?? null;
  const moves = () => env.DB._db.prepare('SELECT * FROM recovery_email_moves ORDER BY at').all();
  // Before migration 0007 the address is refused, as it was
  r = await add(E5, true); assert.equal(r.status, 409); assert.equal(r.j.error.canMove, false);
  r = await call('GET', '/api/health'); assert.equal(r.j.data.emailMove, false);
  env.DB._db.exec((await import('node:fs')).readFileSync(root + 'cloudflare/migrations/0007_recovery_email_moves.sql', 'utf8'));
  r = await call('GET', '/api/health'); assert.equal(r.j.data.emailMove, true);
  // Offered first: nothing is sent, and the other profile isn't named
  const n = sent.length; r = await add(E5);
  assert.equal(r.status, 409); assert.equal(r.j.error.canMove, true); assert.equal(sent.length, n); assert.equal(/Steve/.test(JSON.stringify(r.j)), false);
  // Asked for: the link goes to the address itself
  await add(E5, true); const old = tok(); await add(E5, true); const v = tok();
  assert.deepEqual(sent.at(-1).to, ['shared@example.com']); assert.match(sent.at(-1).subject, /Move/);
  // Opened by a scanner, or closed without confirming: nothing changes
  for (let i = 0; i < 3; i++) { r = await link('check', v); assert.deepEqual(r.j.data.move, { from: 'Steve', onlyMethod: true }); assert.equal(JSON.stringify(r.j).includes(a.player.id), false); }
  assert.equal(await hintOf(a.deviceToken), 's•••@e•••.com'); assert.equal(await hintOf(E5), null);
  // Superseded, or confirmed without the warning (an older app): refused, no change, link still good
  r = await link('verify', old, { move: true }); assert.equal(r.j.error.code, 'link_replaced');
  r = await link('verify', v); assert.equal(r.j.error.code, 'email_in_use');
  // Expired: refused
  const exp = env.DB._db.prepare('SELECT id, expires_at FROM magic_links WHERE used_at IS NULL AND revoked_at IS NULL AND purpose = ? AND player_id = ?').get('verify_email', E.player.id);
  const setExp = at => env.DB._db.prepare('UPDATE magic_links SET expires_at = ? WHERE id = ?').run(at, exp.id);
  setExp('2020-01-01T00:00:00.000Z'); r = await link('verify', v, { move: true }); assert.equal(r.j.error.code, 'link_expired'); setExp(exp.expires_at);
  assert.equal(await hintOf(a.deviceToken), 's•••@e•••.com'); assert.equal(moves().length, 0);
  // A failure part-way undoes everything, the used link included
  const batch = env.DB.batch; env.DB.batch = st => batch.call(env.DB, [...st, env.DB.prepare('INSERT INTO no_such_table VALUES (1)')]);
  const quiet = console.error; console.error = () => {}; r = await link('verify', v, { move: true }).catch(() => ({ status: 500 })); console.error = quiet; env.DB.batch = batch;
  assert.ok(r.status >= 500); assert.equal(await hintOf(a.deviceToken), 's•••@e•••.com'); assert.equal(moves().length, 0);
  // A sign-in code already emailed for the old profile stops working with the move
  await call('POST', '/api/recovery/email/start', { ip: '7.7.9.9', body: { email: 'shared@example.com' } });
  const code = sent.at(-1).text.match(/#recover=([A-Z0-9]+)/)[1];
  // Confirmed twice at once: one move, one log line
  const both = await Promise.all([link('verify', v, { move: true }), link('verify', v, { move: true })]);
  assert.deepEqual(both.map(x => x.status).sort(), [200, 400]); assert.equal(both.find(x => x.status === 200).j.data.moved, true);
  assert.equal(await hintOf(a.deviceToken), null); assert.equal(await hintOf(E5), 's•••@e•••.com');
  assert.deepEqual(moves().map(m => [m.from_player_id, m.to_player_id, m.email_hash.length]), [[a.player.id, E.player.id, 64]]);
  r = await call('POST', '/api/recovery/email/redeem', { ip: '7.7.9.9', body: { code } }); assert.equal(r.j.error.code, 'recovery_failed');
  r = await link('verify', v, { move: true }); assert.equal(r.j.error.code, 'link_used'); assert.equal(moves().length, 1);
  // At most three links a day to one address
  assert.equal((await add(a.deviceToken, true)).status, 200); assert.equal((await add(a.deviceToken, true)).status, 429);
}
// Export holds no secrets
r = await call('GET', '/api/me/export', { token: E5 });
assert.equal(r.j.data.player.id, E.player.id); assert.ok(r.j.data.devices.length >= 4); assert.equal(r.j.data.cloudBackup.revision, 1);
const ex = JSON.stringify(r.j.data); for (const t of [E.deviceToken, E2, E5, erc2]) assert.equal(ex.includes(t), false);
assert.equal(/token_hash|identifier_hash|email_hash/.test(ex), false);
// Delete account
r = await call('DELETE', '/api/me', { token: E5, body: {} }); assert.equal(r.j.error.code, 'confirm_required');
r = await call('DELETE', '/api/me', { token: E5, body: { confirm: 'DELETE' } }); assert.equal(r.j.data.deleted, true);
for (const t of ['backups', 'backup_versions', 'recovery_emails', 'recovery_identities', 'magic_links'])
  assert.equal(env.DB._db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE player_id = ?`).get(E.player.id).n, 0, t);
assert.equal(env.DB._db.prepare('SELECT display_name FROM players WHERE id = ?').get(E.player.id).display_name, 'Deleted player');
r = await call('GET', '/api/me', { token: E4 }); assert.equal(r.j.error.reason, 'device_revoked', 'other phones see it as signed out, not unknown');
r = await call('POST', '/api/recovery/code/redeem', { ip: '7.7.9.2', body: { code: erc2 } }); assert.equal(r.j.error.code, 'recovery_failed');
globalThis.fetch = realFetch;
console.log('ALL WORKER TESTS PASSED');
