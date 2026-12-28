// Course requests: the Worker's queue, provisional courses, keys, emails and privacy rules.
// Run: node tests/course-requests.test.mjs   (Node 22+, no npm packages needed)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeD1 } from './d1-shim.mjs';
import { makeKV } from './kv-shim.mjs';
import { signedIn, ADMIN_SQL } from './admin-session.mjs';
const root = fileURLToPath(new URL('..', import.meta.url));
const worker = (await import(root + 'cloudflare-worker.js')).default;
const sql = ['0001_identity_invites', '0002_cloud_backup', '0003_recovery_security', '0004_course_requests', '0005_provisional_courses'].map(f => `${root}cloudflare/migrations/${f}.sql`).concat(ADMIN_SQL);
const OLD_ADMIN = 'the-admin-secret', KEY = 'a-course-key-of-24-chars';
let env, mail, mailOk, waits;
const reset = () => {
  env = { DB: makeD1(...sql), COURSE_LIBRARY: makeKV(), ADMIN_SECRET: OLD_ADMIN, COURSE_KEY: KEY, RESEND_API_KEY: 're_x', EMAIL_FROM: 'L <a@mail.example>', EMAIL_HASH_KEY: 'h', COURSE_ALERT_EMAIL: 'owner@example.com' };
  mail = []; mailOk = true; waits = [];
};
globalThis.fetch = async (url, o) => {
  assert.equal(String(url), 'https://api.resend.com/emails');
  if (!mailOk) return new Response('{"name":"daily_quota_exceeded"}', { status: 429 });
  mail.push(JSON.parse(o.body)); return new Response('{}');
};
const quiet = console.error; console.error = () => {};
async function call(method, path, body, { key, admin, oldKey, token, ip = '1.1.1.1' } = {}) {
  // The admin page's own way in: a session, through /admin-api
  if (admin) path = path.replace(/^\/(api|admin)\//, '/admin-api/');
  const headers = { 'CF-Connecting-IP': ip, ...(key ? { 'X-Course-Key': key } : {}), ...(oldKey ? { 'X-Admin-Key': oldKey } : {}), ...(admin ? await signedIn(env) : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) };
  const r = await worker.fetch(new Request('https://w.dev' + path, { method, headers, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil: p => waits.push(p) });
  await Promise.all(waits);
  const j = await r.json(); return { status: r.status, d: j.data ?? j, e: j.error };
}
let n = 0;
const ask = (courseName, location, more = {}, o = {}) => call('POST', '/api/course-requests', { courseName, location, ...more }, { ip: 'ip' + n++, ...o });
const R = '/api/course-requests', bot = { key: KEY }, boss = { admin: true };
const rows = () => env.DB._db.prepare('SELECT * FROM course_requests ORDER BY rowid').all();
const holes = f => Array.from({ length: 18 }, (_, i) => f(i));
const card = (name = 'Sonning Golf Club', tee = {}) => ({ name, town: 'Reading', country: 'England', tees: [{ name: 'White (Men)', par: holes(() => 4), si: holes(i => i + 1), yards: holes(() => 400), courseRating: 70.1, slopeRating: 125, ...tee }] });
let r;

// Before the tables exist, health says so
reset(); env.DB = makeD1(...sql.slice(0, 4));
assert.equal((await call('GET', '/api/health')).d.courseRequests, false);
reset(); r = await call('GET', '/api/health');
assert.deepEqual(r.d, { db: true, email: true, emailMove: false, courseRequests: true, courseKey: true, courseAlerts: true, adminLogin: true });

// Validation and the robot trap
for (const [a, b, m, code] of [['', 'Reading', {}, 'invalid_name'], ['Golf Club ', '', {}, 'invalid_location'], ['Sonning', 'Reading', { email: 'nope' }, 'invalid_email']]) assert.equal((await ask(a, b, m)).e.code, code);
assert.equal((await ask('Sonning', 'Reading', { leaveBlank: 'x' })).d.result, 'received'); assert.equal(rows().length, 0);

// A request is stored, cleaned, and the owner is told without the requester's address
r = await ask('Sonning\r\nBcc: x\u202e', 'Reading', { email: ' Pat@Example.com ', tees: 'White, Yellow', notes: '<b>hi</b>', requesterName: 'Pat' });
assert.deepEqual([r.status, r.d], [201, { result: 'received', ready: false, willEmail: true }]);
assert.deepEqual([rows()[0].course_name, rows()[0].requester_email, rows()[0].tees], ['Sonning Bcc: x', 'pat@example.com', 'White, Yellow']);
assert.equal(mail[0].to[0], 'owner@example.com'); assert.equal(mail[0].subject, 'Course requested: Sonning Bcc: x, Reading'); assert.ok(!JSON.stringify(mail[0]).includes('pat@'));

// Keys
reset(); await ask('Sonning GC', 'Reading', { email: 'pat@example.com', requesterName: 'Pat' });
for (const o of [{}, { key: 'wrong' }, { key: OLD_ADMIN }, { oldKey: OLD_ADMIN }, { oldKey: KEY }]) assert.equal((await call('GET', R, null, o)).status, 401);
env.COURSE_KEY = 'short'; assert.equal((await call('GET', R, null, { key: 'short' })).status, 401);
delete env.COURSE_KEY; assert.equal((await call('GET', R, null, { key: 'undefined' })).status, 401);
env.COURSE_KEY = KEY;
r = await call('GET', R + '?status=new', null, bot); assert.equal(r.d.requests.length, 1);
assert.ok(!/pat/i.test(JSON.stringify(r.d)), 'no name or address for the course key'); assert.equal(r.d.requests[0].wantsReadyEmail, true);
r = await call('GET', R, null, boss); assert.equal(r.d.requests[0].requesterName, 'Pat'); assert.ok(!JSON.stringify(r.d).includes('pat@'));
assert.equal((await call('GET', R + '?status=bogus', null, bot)).status, 422);
for (const [m, p] of [['GET', '/admin/courses/pending'], ['GET', '/admin/kv-list'], ['DELETE', '/admin/courses/c_x'], ['PUT', '/admin/courses/c_x']]) assert.equal((await call(m, p, null, bot)).status, 401, 'the course key opens nothing else');
for (let i = 0; i < 20; i++) await call('GET', R, null, { key: 'bad' + i, ip: 'guess' });
assert.equal((await call('GET', R, null, { ...bot, ip: 'guess' })).status, 429);

// The whole journey: two players ask, one stranger doesn't
reset();
const join = async displayName => ({ token: (await call('POST', '/api/players', { displayName, handicapIndex: 9 }, { ip: 'p' + n++ })).d.deviceToken });
const pat = await join('Pat'), sam = await join('Sam'), eve = await join('Eve');
const M = '/api/my-courses', list = async who => (await call('GET', M, null, who)).d.courses;
await ask('Sonning', 'Reading', { email: 'pat@example.com' }, pat);
assert.deepEqual((await ask('The Sonning Golf Club', 'near Reading', {}, pat)).d, { result: 'requested', ready: false, willEmail: false }); assert.equal(rows().length, 1, 'asking twice adds nothing');
assert.equal((await ask('Sonning GC', 'Reading')).d.result, 'requested'); assert.equal(rows().length, 1, 'nothing to keep for someone unknown');
assert.deepEqual((await ask('Sonning', 'RG4 6GJ', { email: 'sam@example.com' }, sam)).d, { result: 'requested', ready: false, willEmail: true });
assert.deepEqual([rows()[1].status, rows()[1].duplicate_of], ['duplicate', rows()[0].id]); assert.equal(mail.length, 1, 'no second alert');
assert.equal((await ask('Sonning', 'Dorset', {}, eve)).d.result, 'received', 'a namesake elsewhere is another course');
const id = rows()[0].id, at = `${R}/${id}`;
for (const status of ['approved', 'provisional', 'awaiting-validation']) assert.equal((await call('PATCH', at, { status }, bot)).e.code, 'use_course_routes');
r = await call('PATCH', at, { status: 'researching', handlerNotes: 'Looking' }, bot); assert.equal(r.d.request.status, 'researching');
r = await call('POST', at + '/course', { course: card('Sonning', { si: holes(() => 1), par: [4], slopeRating: '125' }) }, bot); assert.equal(r.e.code, 'invalid_course'); assert.ok(r.e.problems.length);
r = await call('POST', at + '/course', { course: card('Sonning', { si: holes(() => 1), courseRating: 7 }) }, bot); assert.equal(r.e.problems.length, 2);
assert.deepEqual(await list(pat), []);
mail.length = 0;
r = await call('POST', at + '/course', { course: { ...card('Sonning <img> Golf Club'), latitude: 51.47, longitude: -0.92 }, sourceNotes: 'Club card, 2026' }, bot); assert.equal(r.status, 201); const cid = r.d.courseId;
assert.deepEqual(mail.map(m => m.to[0]).sort(), ['owner@example.com', 'pat@example.com', 'sam@example.com']); assert.ok(rows().slice(0, 2).every(x => x.requester_email), 'addresses kept until it is finished');

// Only the people who asked can see it
assert.deepEqual((await list(pat)).map(c => [c.id, c.status, c.version, c.course.name]), [[cid, 'provisional', 1, 'Sonning img Golf Club']]); assert.equal((await list(sam)).length, 1); assert.deepEqual(await list(eve), []);
assert.equal((await call('GET', M)).status, 401); assert.ok(!JSON.stringify(await list(pat)).includes('Club card'));
assert.equal((await call('GET', '/courses')).d.courses.length, 0); assert.deepEqual((await call('GET', '/courses/catalogue')).d.courses, []); assert.equal((await call('GET', '/courses/' + cid)).status, 404); assert.equal((await call('GET', '/courses?q=sonning')).d.courses.length, 0);
for (const what of ['check', 'report']) assert.equal((await call('POST', `${M}/${cid}/${what}`, { version: 1, note: 'mine now' }, eve)).status, 404);
assert.equal((await call('POST', at + '/approve', null, bot)).e.code, 'admin_only'); assert.equal((await call('PATCH', at, { status: 'rejected' }, bot)).e.code, 'admin_only');

// Something's wrong, with a photo; the assistant sees it and corrects the card
const photo = 'data:image/png;base64,iVBORw0KGgo='; mail.length = 0;
assert.equal((await call('POST', `${M}/${cid}/report`, { version: 1, note: '' }, pat)).e.code, 'invalid_note'); assert.equal((await call('POST', `${M}/${cid}/report`, { version: 1, note: 'see', photo: 'data:text/html;base64,AAAA' }, pat)).e.code, 'invalid_photo');
assert.equal((await call('POST', `${M}/${cid}/report`, { version: 1, tee: 'White (Men)', hole: 7, note: 'Par 5 now', photo }, pat)).status, 201);
assert.equal(rows()[0].status, 'researching'); assert.match(mail[0].subject, /^Problem reported/); assert.equal((await list(pat))[0].reported, true); assert.equal((await list(pat))[0].status, 'provisional', 'still playable');
r = await call('GET', R + '?status=new,researching', null, bot); const seen = r.d.requests.find(x => x.id === id).course.reports[0]; assert.deepEqual([seen.tee, seen.hole, seen.note, seen.hasPhoto], ['White (Men)', 7, 'Par 5 now', true]); assert.ok(!JSON.stringify(r.d).includes('base64'));
r = await worker.fetch(new Request(`https://w.dev${at}/reports/${seen.id}/photo`, { headers: { 'X-Course-Key': KEY } }), env, {}); assert.equal(r.headers.get('Content-Type'), 'image/png'); assert.equal((await r.arrayBuffer()).byteLength, 8);
mail.length = 0; const par5 = card('Sonning Golf Club', { par: holes(i => (i === 6 ? 5 : 4)) });
r = await call('POST', at + '/course', { course: par5 }, bot); assert.deepEqual([r.d.courseId, r.d.version], [cid, 2]); assert.ok(mail.some(m => m.to[0] === 'pat@example.com' && /corrected/.test(m.subject)));
assert.equal((await call('POST', `${M}/${cid}/check`, { version: 1 }, pat)).e.code, 'course_changed');
r = await call('GET', at, null, boss); assert.equal(r.d.request.course.previous.card.tees[0].par[6], 4); assert.equal(r.d.request.course.card.tees[0].par[6], 5); assert.equal(r.d.request.course.reports.length, 0);
assert.equal(env.DB._db.prepare('SELECT COUNT(photo) AS n FROM course_reports').get().n, 0);

assert.equal(r.d.request.course.card.latitude, 51.47, 'a correction without a position keeps the one we had');

// Looks right, once
mail.length = 0; await call('POST', `${M}/${cid}/check`, { version: 2 }, pat); await call('POST', `${M}/${cid}/check`, { version: 2 }, sam);
assert.equal(rows()[0].status, 'awaiting-validation'); assert.equal(mail.length, 1); assert.equal((await list(pat))[0].status, 'awaiting-validation');
r = await call('GET', at, null, boss); assert.equal(r.d.request.course.checkedBy, 'Sam'); r = await call('GET', at, null, bot); assert.ok(!('checkedBy' in r.d.request.course)); assert.ok(r.d.request.course.checkedAt);

// The admin approves: everyone's catalogue, emails, then the addresses go
mail.length = 0; mailOk = false; const rev = (await call('GET', '/courses/catalogue')).d.rev;
r = await call('POST', at + '/approve', null, boss); assert.deepEqual(r.d.readyEmails, { sent: 0, notSent: 2 }); assert.equal(rows()[0].requester_email, 'pat@example.com', 'kept until sent');
mailOk = true;
r = await call('POST', at + '/approve', null, boss); assert.deepEqual(r.d.readyEmails, { sent: 2, notSent: 0 }); assert.deepEqual(mail.map(m => m.to[0]).sort(), ['pat@example.com', 'sam@example.com']);
assert.deepEqual((await call('POST', at + '/approve', null, boss)).d.readyEmails, { sent: 0, notSent: 0 }); assert.ok(rows().slice(0, 2).every(x => x.requester_email === null)); assert.equal(rows()[0].status, 'approved');
r = await call('GET', '/courses/catalogue?rev=' + rev); assert.deepEqual([r.d.courses[0].id, r.d.courses[0].version], [cid, 2]); assert.ok(!JSON.stringify(r.d).includes('Club card'));
assert.deepEqual((await call('GET', '/courses/catalogue?rev=' + r.d.rev)).d, { rev: r.d.rev, unchanged: true });
assert.deepEqual((await list(pat)).map(c => [c.status, c.course]), [['approved', undefined]]); assert.equal((await call('POST', `${M}/${cid}/check`, { version: 2 }, pat)).e.code, 'course_closed'); assert.equal((await call('POST', at + '/course', { course: card() }, bot)).e.code, 'request_closed');

// A yardage corrected in admin is a new version, and the one before is kept
const lib = (await call('GET', '/admin-api/courses?limit=200', null, boss)).d.courses[0]; assert.equal(lib.sourceNotes, 'Club card, 2026'); lib.tees[0].yards[0] = 412;
assert.equal((await call('PUT', '/admin/courses/' + cid, lib, boss)).d.version, 3); r = await call('GET', '/courses/catalogue'); assert.deepEqual([r.d.courses[0].version, r.d.courses[0].tees[0].yards[0]], [3, 412]);
assert.deepEqual(env.DB._db.prepare('SELECT version FROM course_versions ORDER BY version').all().map(v => v.version), [1, 2, 3]);
await call('DELETE', '/admin/courses/' + cid, null, boss); assert.deepEqual((await call('GET', '/courses/catalogue')).d.courses, []);

// A stale listing cannot lose a change for long
reset(); const real = env.COURSE_LIBRARY.list; await call('GET', '/courses/catalogue'); const put = JSON.stringify({ id: 'c_1', ...card() });
await env.COURSE_LIBRARY.put('course:approved:c_1', put); assert.equal((await call('GET', '/courses/catalogue')).d.courses.length, 0);
await env.COURSE_LIBRARY.put('catalogue', JSON.stringify({ ...JSON.parse(await env.COURSE_LIBRARY.get('catalogue')), recheckAt: 1 })); assert.equal((await call('GET', '/courses/catalogue')).d.courses.length, 1);
let listings = 0; env.COURSE_LIBRARY.list = o => { listings++; return real(o); }; await call('GET', '/courses/catalogue'); assert.equal(listings, 0, 'one read, no listing');

// The example card in the assistant's guide passes the same checks
reset(); await ask('Example', 'Town'); const guide = JSON.parse(readFileSync(root + 'cloudflare/COURSE-REQUESTS.md', 'utf8').match(/```json\n([\s\S]*?)```/)[1]);
assert.equal((await call('POST', `${R}/${rows()[0].id}/course`, guide, bot)).status, 201);
reset(); await env.COURSE_LIBRARY.put('course:approved:c_9', JSON.stringify({ id: 'c_9', ...card() }));

// Now in the library: the next person is told, unless theirs is a different one
r = await ask('Sonning', 'Reading', { email: 'x@example.com' }); assert.equal(r.d.result, 'available'); assert.equal(r.d.course.location, 'Reading, England');
assert.equal((await ask('Sonning', 'Reading', { different: true })).d.result, 'received');

// Joining a request to a library course, to another request, and turning one down
reset(); const kim = await join('Kim'), lee = await join('Lee');
await env.COURSE_LIBRARY.put('course:approved:c_1', JSON.stringify({ id: 'c_1', ...card('Hennerton') }));
await ask('Wargrave', 'Reading', { email: 'kim@example.com' }, kim); const w = `${R}/${rows()[0].id}`;
await call('POST', w + '/course', { course: card('Wargrave') }, bot);
assert.equal((await call('PATCH', w, { courseId: 'c_1' }, bot)).e.code, 'admin_only'); assert.equal((await call('PATCH', w, { courseId: 'c_none' }, boss)).status, 404);
r = await call('PATCH', w, { courseId: 'c_1' }, boss); assert.equal(r.d.request.status, 'approved'); assert.ok(r.d.request.readyEmailSentAt); assert.deepEqual((await list(kim)).map(c => [c.status, c.replacedBy]), [['merged', 'c_1']]);
await ask('Bath Road', 'Reading', {}, kim); await ask('Calcot', 'Reading', { email: 'lee@example.com' }, lee); const [, a, b] = rows();
await call('POST', `${R}/${a.id}/course`, { course: card('Calcot Park') }, bot);
assert.equal((await call('PATCH', `${R}/${b.id}`, { status: 'duplicate' }, bot)).e.code, 'which_request');
await call('PATCH', `${R}/${b.id}`, { duplicateOf: a.id }, bot); assert.deepEqual((await list(lee)).map(c => c.course.name), ['Calcot Park']); assert.equal(rows()[2].requester_email, 'lee@example.com');
r = await call('PATCH', `${R}/${a.id}`, { status: 'rejected' }, boss); assert.equal(rows()[2].requester_email, null); assert.ok(rows()[1].handled_at); assert.ok((await list(kim)).some(c => c.status === 'rejected'));
r = await ask('Calcot', 'Reading', {}, lee); assert.equal(r.d.result, 'received', 'it can be asked for again');

// A suggested change to a library course updates it, and does not add another
reset(); await env.COURSE_LIBRARY.put('course:approved:c_1', JSON.stringify({ id: 'c_1', version: 4, ...card('Hennerton') }));
r = await call('POST', '/courses/submit', { ...card('Hennerton', { slopeRating: 111 }), editOf: 'c_1' });
r = await call('POST', '/admin/courses/approve/' + r.d.id, {}, boss); assert.deepEqual([r.d.id, r.d.version], ['c_1', 5]); r = await call('GET', '/courses/catalogue'); assert.deepEqual(r.d.courses.map(c => c.tees[0].slopeRating), [111]);
r = await call('POST', '/courses/submit', card('Crazy Golf')); await call('POST', '/admin/courses/approve/' + r.d.id, {}, boss); assert.equal((await call('GET', '/courses/catalogue')).d.courses.length, 2);

// Ninety days without validation: one reminder, and nothing is deleted
reset(); const jo = await join('Jo'); await ask('Old Course', 'Fife', {}, jo); await call('POST', `${R}/${rows()[0].id}/course`, { course: card('Old Course') }, bot);
env.DB._db.exec("UPDATE request_courses SET created_at = '2020-01-01T00:00:00.000Z'; UPDATE course_requests SET created_at = '2020-01-01T00:00:00.000Z'"); mail.length = 0;
await call('GET', R, null, bot); await call('GET', R, null, bot); assert.equal(mail.length, 1); assert.match(mail[0].text, /Old Course, since 2020-01-01/); assert.equal((await list(jo)).length, 1);

// Export, account deletion, retention
reset(); const p = await join('Pat');
await ask('Calcot Park', 'Reading', { requesterName: 'Pat', email: 'pat@example.com', notes: 'mine' }, p); r = await call('POST', `${R}/${rows()[0].id}/course`, { course: card() }, bot);
await call('POST', `${M}/${r.d.courseId}/report`, { version: 1, note: 'wrong' }, p);
r = await call('GET', '/api/me/export', null, p); assert.equal(r.d.courseRequests[0].email, 'pat@example.com'); assert.equal(r.d.courseReports[0].note, 'wrong');
await call('DELETE', '/api/me', { confirm: 'DELETE' }, p);
const blank = () => ['player_id', 'requester_name', 'requester_email', 'notes'].map(k => rows()[0][k]);
assert.deepEqual(blank(), [null, null, null, null]); assert.equal(rows()[0].course_name, 'Calcot Park'); assert.equal(env.DB._db.prepare('SELECT COUNT(*) AS n FROM course_reports').get().n, 0);
reset(); await ask('Calcot Park', 'Reading', { requesterName: 'Pat', email: 'pat@example.com', notes: 'mine' }); await call('GET', R, null, bot); assert.equal(rows()[0].notes, 'mine');
env.DB._db.exec("UPDATE course_requests SET created_at = '2020-01-01T00:00:00.000Z'"); await call('GET', R, null, bot); assert.deepEqual(blank(), [null, null, null, null]); assert.equal(rows()[0].course_name, 'Calcot Park');

// Limits: per person, and alerts per day while requests are still saved
reset(); for (let i = 0; i < 6; i++) assert.equal((await ask('Place ' + i, 'Kent', {}, { ip: 'same' })).status, 201);
assert.equal((await ask('Place 9', 'Kent', {}, { ip: 'same' })).status, 429);
mail.length = 0; for (let i = 0; i < 35; i++) await ask('Spot ' + i, 'Kent');
assert.ok(mail.length <= 30); assert.equal(rows().length, 41);

// Search reaches past the first page
reset(); const listAll = env.COURSE_LIBRARY.list;
for (let i = 0; i < 120; i++) await env.COURSE_LIBRARY.put('course:approved:c_' + i, JSON.stringify({ id: 'c_' + i, name: 'Course ' + i, tees: [] }));
env.COURSE_LIBRARY.list = async ({ prefix, cursor, limit = 50 }) => { const k = (await listAll({ prefix })).keys, s = Number(cursor ?? 0), e = s + limit; return { keys: k.slice(s, e), list_complete: e >= k.length, cursor: String(e) }; };
assert.equal((await call('GET', '/courses?q=course 119')).d.courses.length, 1);

// The public counter: only a number and an id, moved by a new request, a finished one and a reported problem
reset(); const count = async () => { const x = await worker.fetch(new Request('https://w.dev' + R + '/open-count', { headers: { 'CF-Connecting-IP': 'w' } }), env, { waitUntil() {} }); return [x.status, x.headers.get('Cache-Control'), await x.text()]; };
assert.deepEqual(await count(), [200, 'public, max-age=30', '{"open":0,"latest_id":null}']);
const una = await join('Una'); await ask('First Park', 'Kent', { email: 'una@example.com' }, una); await new Promise(f => setTimeout(f, 3)); await ask('Second Park', 'Kent');
const [one, two] = rows().map(x => x.id); assert.equal((await count())[2], JSON.stringify({ open: 2, latest_id: two }));
await call('PATCH', `${R}/${two}`, { status: 'rejected' }, boss); assert.equal((await count())[2], JSON.stringify({ open: 1, latest_id: one }));
const made = (await call('POST', `${R}/${one}/course`, { course: card('First Park') }, bot)).d.courseId; assert.equal((await count())[2], '{"open":0,"latest_id":null}');
await call('POST', `${M}/${made}/report`, { version: 1, note: 'Hole 3 is wrong' }, una); assert.equal((await count())[2], JSON.stringify({ open: 1, latest_id: one }));
await call('POST', `${R}/${one}/course`, { course: card('First Park') }, bot);

// Status changes by either key, and the admin's fuller view
for (const status of ['awaiting-validation', 'provisional', 'awaiting-validation']) assert.equal((await call('PATCH', `${R}/${one}`, { status, courseId: made }, bot)).d.request?.status, status);
assert.equal((await call('PATCH', `${R}/${one}`, { status: 'approved' }, bot)).e.code, 'use_course_routes');
r = (await call('GET', R + '?status=awaiting-validation', null, boss)).d.requests[0]; assert.ok(r.requesterId); assert.equal(r.wantsReadyEmail, true);
assert.ok(!('requesterId' in (await call('GET', R, null, bot)).d.requests[0]));
assert.equal((await call('PATCH', `${R}/${one}`, { status: 'approved' }, boss)).d.status, 'approved'); assert.equal((await call('GET', '/courses/catalogue')).d.courses.length, 1);
for (let i = 0; i < 240; i++) r = await count(); assert.equal(r[0], 429);

reset(); await ask('Slip', 'Town'); { const c = card('Slip'); c.tees[0].slope = c.tees[0].slopeRating; delete c.tees[0].slopeRating; assert.match((await call('POST', `${R}/${rows()[0].id}/course`, { course: c }, bot)).e.problems.join(), /use slopeRating, not slope/); }
// The example on the admin page is a card the Worker accepts
reset(); await ask('Example', 'Town'); const example = JSON.parse(readFileSync(root + 'admin-courses.html', 'utf8').match(/id="json-example">([\s\S]*?)<\/pre>/)[1]);
assert.equal((await call('POST', `${R}/${rows()[0].id}/course`, { course: example }, bot)).status, 201);
console.error = quiet;
console.log('course request tests passed');
