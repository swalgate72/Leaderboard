// Course requests: the Worker's queue, keys, emails and privacy rules.
// Run: node tests/course-requests.test.mjs   (Node 22+, no npm packages needed)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeD1 } from './d1-shim.mjs';
import { makeKV } from './kv-shim.mjs';
const root = fileURLToPath(new URL('..', import.meta.url));
const worker = (await import(root + 'cloudflare-worker.js')).default;
const sql = ['0001_identity_invites', '0002_cloud_backup', '0003_recovery_security', '0004_course_requests'].map(f => `${root}cloudflare/migrations/${f}.sql`);
const ADMIN = 'the-admin-secret', KEY = 'a-course-key-of-24-chars';
let env, mail, mailOk, waits;
const reset = () => {
  env = { DB: makeD1(...sql), COURSE_LIBRARY: makeKV(), ADMIN_SECRET: ADMIN, COURSE_KEY: KEY, RESEND_API_KEY: 're_x', EMAIL_FROM: 'L <a@mail.example>', EMAIL_HASH_KEY: 'h', COURSE_ALERT_EMAIL: 'owner@example.com' };
  mail = []; mailOk = true; waits = [];
};
globalThis.fetch = async (url, o) => {
  assert.equal(String(url), 'https://api.resend.com/emails');
  if (!mailOk) return new Response('{"name":"daily_quota_exceeded"}', { status: 429 });
  mail.push(JSON.parse(o.body)); return new Response('{}');
};
const quiet = console.error; console.error = () => {};
async function call(method, path, body, { key, admin, token, ip = '1.1.1.1' } = {}) {
  const headers = { 'CF-Connecting-IP': ip, ...(key ? { 'X-Course-Key': key } : {}), ...(admin ? { 'X-Admin-Key': admin } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) };
  const r = await worker.fetch(new Request('https://w.dev' + path, { method, headers, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil: p => waits.push(p) });
  await Promise.all(waits);
  const j = await r.json(); return { status: r.status, d: j.data ?? j, e: j.error };
}
let n = 0;
const ask = (courseName, location, more = {}, o = {}) => call('POST', '/api/course-requests', { courseName, location, ...more }, { ip: 'ip' + n++, ...o });
const R = '/api/course-requests', bot = { key: KEY }, boss = { admin: ADMIN };
const rows = () => env.DB._db.prepare('SELECT * FROM course_requests ORDER BY rowid').all();
const holes = f => Array.from({ length: 18 }, (_, i) => f(i));
const card = (name = 'Sonning Golf Club', tee = {}) => ({ name, town: 'Reading', country: 'England', tees: [{ name: 'White (Men)', par: holes(() => 4), si: holes(i => i + 1), yards: holes(() => 400), courseRating: 70.1, slopeRating: 125, ...tee }] });
let r;

// Before the table exists, health says so
reset(); env.DB = makeD1(...sql.slice(0, 3));
assert.equal((await call('GET', '/api/health')).d.courseRequests, false);
reset(); r = await call('GET', '/api/health');
assert.deepEqual(r.d, { db: true, email: true, courseRequests: true, courseKey: true, courseAlerts: true });

// Validation and the robot trap
for (const [a, b, m, code] of [['', 'Reading', {}, 'invalid_name'], ['Golf Club ', '', {}, 'invalid_location'], ['Sonning', 'Reading', { email: 'nope' }, 'invalid_email']]) assert.equal((await ask(a, b, m)).e.code, code);
assert.equal((await ask('Sonning', 'Reading', { leaveBlank: 'x' })).d.result, 'received'); assert.equal(rows().length, 0);

// A request is stored, cleaned, and the owner is told without the requester's address
r = await ask('Sonning\r\nBcc: x\u202e', 'Reading', { email: ' Pat@Example.com ', notes: '<b>hi</b>', requesterName: 'Pat' });
assert.deepEqual([r.status, r.d], [201, { result: 'received', willEmail: true }]);
assert.equal(rows()[0].course_name, 'Sonning Bcc: x'); assert.equal(rows()[0].requester_email, 'pat@example.com');
assert.equal(mail[0].to[0], 'owner@example.com'); assert.equal(mail[0].subject, 'Course requested: Sonning Bcc: x, Reading'); assert.ok(!JSON.stringify(mail[0]).includes('pat@'));

// Keys
reset(); await ask('Sonning GC', 'Reading', { email: 'pat@example.com', requesterName: 'Pat' });
for (const o of [{}, { key: 'wrong' }, { key: ADMIN }, { admin: KEY }]) assert.equal((await call('GET', R, null, o)).status, 401);
env.COURSE_KEY = 'short'; assert.equal((await call('GET', R, null, { key: 'short' })).status, 401);
delete env.COURSE_KEY; assert.equal((await call('GET', R, null, { key: 'undefined' })).status, 401);
delete env.ADMIN_SECRET; assert.equal((await call('GET', R)).status, 401); env.ADMIN_SECRET = ADMIN; env.COURSE_KEY = KEY;
r = await call('GET', R + '?status=new', null, bot); assert.equal(r.d.requests.length, 1);
assert.ok(!/pat/i.test(JSON.stringify(r.d)), 'no name or address for the course key'); assert.equal(r.d.requests[0].wantsReadyEmail, true);
r = await call('GET', R, null, boss); assert.equal(r.d.requests[0].requesterName, 'Pat'); assert.ok(!JSON.stringify(r.d).includes('pat@'));
assert.equal((await call('GET', R + '?status=bogus', null, bot)).status, 422);
for (const [m, p] of [['GET', '/admin/courses/pending'], ['GET', '/admin/kv-list'], ['DELETE', '/admin/courses/c_x'], ['PUT', '/admin/courses/c_x']]) assert.equal((await call(m, p, null, bot)).status, 401, 'the course key opens nothing else');
for (let i = 0; i < 20; i++) await call('GET', R, null, { key: 'bad' + i, ip: 'guess' });
assert.equal((await call('GET', R, null, { ...bot, ip: 'guess' })).status, 429);

// Duplicates: same course in other words, but not a namesake elsewhere
assert.equal((await ask('The Sonning Golf Club', 'near Reading')).d.result, 'requested'); assert.equal(rows().length, 1);
assert.deepEqual((await ask('Sonning', 'RG4 6GJ', { email: 'sam@example.com' })).d, { result: 'requested', willEmail: true });
assert.deepEqual([rows()[1].status, rows()[1].duplicate_of], ['duplicate', rows()[0].id]); assert.equal(mail.length, 1, 'no second alert');
assert.equal((await ask('Sonning', 'Dorset')).d.result, 'received');

// The whole journey with the course key
const id = rows()[0].id, at = `${R}/${id}`;
assert.equal((await call('PATCH', at, { status: 'approved' }, bot)).e.code, 'use_course_routes');
assert.equal((await call('POST', at + '/approve', null, bot)).e.code, 'no_course');
r = await call('PATCH', at, { status: 'researching', handlerNotes: 'Looking' }, bot); assert.equal(r.d.request.status, 'researching');
r = await call('POST', at + '/course', { course: card('Sonning', { si: holes(() => 1), par: [4], slopeRating: '125' }) }, bot); assert.equal(r.e.code, 'invalid_course'); assert.ok(r.e.problems.length);
r = await call('POST', at + '/course', { course: card('Sonning', { si: holes(() => 1), courseRating: 7 }) }, bot); assert.equal(r.e.problems.length, 2);
r = await call('POST', at + '/course', { course: card('Sonning <img> Golf Club') }, bot); assert.equal(r.status, 201); const cid = r.d.courseId;
r = await call('POST', at + '/course', { course: card() }, bot); assert.equal(r.d.courseId, cid, 'sending it again replaces it');
assert.equal((await call('GET', '/courses')).d.courses.length, 0, 'pending is not public');
mail.length = 0; mailOk = false;
r = await call('POST', at + '/approve', null, bot); assert.deepEqual(r.d.readyEmails, { sent: 0, notSent: 2 }); assert.equal(rows()[0].requester_email, 'pat@example.com', 'kept until sent');
mailOk = true;
r = await call('POST', at + '/approve', null, bot); assert.deepEqual(r.d.readyEmails, { sent: 2, notSent: 0 });
assert.deepEqual(mail.map(m => m.to[0]).sort(), ['pat@example.com', 'sam@example.com']); assert.ok(!mail[0].text.includes('Pat'));
assert.deepEqual((await call('POST', at + '/approve', null, bot)).d.readyEmails, { sent: 0, notSent: 0 }); assert.equal(mail.length, 2);
assert.ok(rows().every(x => x.requester_email === null)); assert.equal(rows()[0].status, 'approved');
r = await call('GET', '/courses?q=sonning'); assert.equal(r.d.courses[0].name, 'Sonning Golf Club'); assert.equal(r.d.courses[0].tees[0].color, 'white');

// The example card in the assistant's guide passes the same checks
reset(); await ask('Example', 'Town'); const guide = JSON.parse(readFileSync(root + 'cloudflare/COURSE-REQUESTS.md', 'utf8').match(/```json\n([\s\S]*?)```/)[1]);
assert.equal((await call('POST', `${R}/${rows()[0].id}/course`, guide, bot)).status, 201);
reset(); await env.COURSE_LIBRARY.put('course:approved:c_9', JSON.stringify({ id: 'c_9', ...card() }));

// Now in the library: the next person is told, unless theirs is a different one
r = await ask('Sonning', 'Reading', { email: 'x@example.com' }); assert.equal(r.d.result, 'available'); assert.equal(r.d.course.location, 'Reading, England');
assert.equal((await ask('Sonning', 'Reading', { different: true })).d.result, 'received');

// A course a stranger submitted cannot be published with the course key; the admin approving it closes the request
reset();
r = await call('POST', '/courses/submit', card('Hennerton Golf Club')); const sid = r.d.id;
assert.equal((await ask('Hennerton', 'Reading', { email: 'pat@example.com' })).d.result, 'requested');
assert.equal((await call('POST', `${R}/${rows()[0].id}/approve`, null, bot)).e.code, 'admin_only');
assert.equal((await call('PATCH', `${R}/${rows()[0].id}`, { courseId: sid }, bot)).e.code, 'admin_only');
mail.length = 0; assert.equal((await call('POST', '/admin/courses/approve/' + sid, {}, boss)).d.status, 'approved');
assert.equal(rows()[0].status, 'approved'); assert.equal(mail[0].to[0], 'pat@example.com');

// Discarding a pending course hands the request back; linking and turning down
reset(); await ask('Wargrave', 'Reading', { email: 'pat@example.com' }); const w = `${R}/${rows()[0].id}`;
r = await call('POST', w + '/course', { course: card('Wargrave') }, bot);
await call('DELETE', '/admin/courses/pending/' + r.d.courseId, null, boss); assert.deepEqual([rows()[0].status, rows()[0].admin_course_id], ['researching', null]);
await env.COURSE_LIBRARY.put('course:approved:c_1', JSON.stringify({ id: 'c_1', ...card('Hennerton') }));
r = await call('PATCH', w, { courseId: 'c_1' }, boss); assert.equal(r.d.request.status, 'approved'); assert.ok(r.d.request.readyEmailSentAt);
await ask('Nowhere', 'Reading', { email: 'pat@example.com' });
r = await call('PATCH', `${R}/${rows()[1].id}`, { status: 'rejected' }, boss); assert.equal(rows()[1].requester_email, null); assert.ok(rows()[1].handled_at);

// Export, account deletion, retention
reset(); const p = (await call('POST', '/api/players', { displayName: 'Pat', handicapIndex: 9 })).d;
await ask('Calcot Park', 'Reading', { requesterName: 'Pat', email: 'pat@example.com', notes: 'mine' }, { token: p.deviceToken });
r = await call('GET', '/api/me/export', null, { token: p.deviceToken }); assert.equal(r.d.courseRequests[0].email, 'pat@example.com');
await call('DELETE', '/api/me', { confirm: 'DELETE' }, { token: p.deviceToken });
assert.deepEqual(['player_id', 'requester_name', 'requester_email', 'notes'].map(k => rows()[0][k]), [null, null, null, null]); assert.equal(rows()[0].course_name, 'Calcot Park');
env.DB._db.exec("UPDATE course_requests SET created_at = '2020-01-01T00:00:00.000Z'"); await call('GET', R, null, bot); assert.equal(rows().length, 0);

// Limits: per person, and alerts per day while requests are still saved
for (let i = 0; i < 6; i++) assert.equal((await ask('Place ' + i, 'Kent', {}, { ip: 'same' })).status, 201);
assert.equal((await ask('Place 9', 'Kent', {}, { ip: 'same' })).status, 429);
mail.length = 0; for (let i = 0; i < 25; i++) await ask('Spot ' + i, 'Kent');
assert.ok(mail.length <= 20); assert.equal(rows().length, 31);

// Search reaches past the first page
reset(); const list = env.COURSE_LIBRARY.list;
for (let i = 0; i < 120; i++) await env.COURSE_LIBRARY.put('course:approved:c_' + i, JSON.stringify({ id: 'c_' + i, name: 'Course ' + i, tees: [] }));
env.COURSE_LIBRARY.list = async ({ prefix, cursor, limit = 50 }) => { const k = (await list({ prefix })).keys, s = Number(cursor ?? 0), e = s + limit; return { keys: k.slice(s, e), list_complete: e >= k.length, cursor: String(e) }; };
assert.equal((await call('GET', '/courses?q=course 119')).d.courses.length, 1);
console.error = quiet;
console.log('course request tests passed');
