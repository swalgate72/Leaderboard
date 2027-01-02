// Club Admin on the server: signing in with a code, permissions, one club never seeing another, the members list,
// courses with their history, and competitions run from the desk. Run: node tests/club-admin.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { makeKV } from './kv-shim.mjs';
import { makeD1 } from './d1-shim.mjs';
import { signedIn } from './admin-session.mjs';
const worker = (await import('../cloudflare-worker.js')).default, dir = new URL('../cloudflare/migrations/', import.meta.url);
const env = { GAMES: makeKV(), COURSE_LIBRARY: makeKV(), DB: makeD1(...readdirSync(dir).sort().map(f => new URL(f, dir))), EMAIL_HASH_KEY: 'h', RESEND_API_KEY: 're_x', EMAIL_FROM: 'a@mail.example', COURSE_ALERT_EMAIL: 'boss@example.com' };
const mail = []; globalThis.fetch = async (url, o) => { assert.equal(String(url), 'https://api.resend.com/emails'); mail.push(JSON.parse(o.body)); return new Response('{}'); };
let wait = [], ip = 1;
const raw = async (method, path, body, headers = {}) => { const r = await worker.fetch(new Request('https://w.dev' + path, { method, headers: { 'Content-Type': 'application/json', 'X-Vercel-Forwarded-For': `10.0.${ip >> 8}.${ip++ & 255}`, 'CF-Connecting-IP': '9.9.9.9', ...headers }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil: p => wait.push(p) }); await Promise.all(wait); wait = []; return r; };
const call = async (...a) => { const r = await raw(...a), j = await r.json(); return { status: r.status, d: j.data ?? j, e: j.error, r }; };
const admin = await signedIn(env), support = { ...admin, 'X-Club-Support': '1', 'X-Club-Request': '1' };
const par = Array(18).fill(4), si = par.map((_, i) => i + 1), tee = (name, more = {}) => ({ name, color: null, par, si, yards: Array(18).fill(380), courseRating: 71.2, slopeRating: 125, ...more });
const lib = (id, name, more = {}) => env.COURSE_LIBRARY.put('course:approved:' + id, JSON.stringify({ id, name, location: 'Road', town: 'Town', country: 'England', latitude: 51, longitude: -1, tees: [tee('White'), tee('Yellow')], status: 'approved', version: 1, approvedAt: '2026-12-01T00:00:00.000Z', ...more }));
await lib('c_ab', 'East Berkshire Golf Club'); await lib('c_w1', 'Windlesham Golf Club'); await lib('c_w2', 'Windlesham - Short Course');
const png = tail => 'data:image/png;base64,' + Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), Buffer.from(tail)]).toString('base64');
let r;

// ── Steve opens a club from its course ───────────────────────────
assert.equal((await call('GET', '/t/cup')).d.clubAdmin, 1);
assert.equal((await call('POST', '/admin-api/clubs/open', { courseId: 'c_ab' }, { 'X-Admin-Request': '1' })).status, 401);
const open = async id => (await call('POST', '/admin-api/clubs/open', { courseId: id }, admin)).d;
const A = await open('c_ab'), B = await open('c_w1'); assert.deepEqual([A.name, (await open('c_ab')).id, B.name], ['East Berkshire Golf Club', A.id, 'Windlesham Golf Club']);
assert.equal((await call('POST', '/admin-api/clubs/open', { courseId: 'nope' }, admin)).status, 404);
const S = (method, club, path = '', body) => call(method, `/club-api/clubs/${club.id}${path}`, body, support);
r = await S('GET', A); assert.deepEqual([r.d.me.support, r.d.courses, r.d.club.name], [true, ['c_ab'], A.name]); assert.equal(r.r.headers.get('Cache-Control'), 'no-store'); assert.equal(r.r.headers.get('Access-Control-Allow-Origin'), null);
await S('GET', A);
assert.deepEqual((await call('GET', '/admin-api/account/audit', null, admin)).d.entries.filter(e => /Opened by/.test(e.action)).map(e => [e.target, e.who]), [[A.name, 'boss@example.com']], 'written down, once');
assert.equal((await call('GET', `/club-api/clubs/${A.id}`, null, { 'X-Club-Support': '1' })).status, 401, 'the header alone opens nothing');

// ── Invitations, and signing in with an emailed code ─────────────
const PASS = 'correct horse battery';
const invite = async (club, name, email, perms, title) => { const x = await S('POST', club, '/staff', { name, email, perms, title }); assert.equal(x.d.invited, true, JSON.stringify(x.e)); return { id: x.d.id, token: /#join=([\w-]+)/.exec(mail.at(-1).text)[1] }; };
const signIn = async (email, password = PASS) => { const l = await call('POST', '/club-api/auth/login', { email, password }, { 'X-Club-Request': '1' }); if (!l.d.login) return l; const code = /code is (\d{6})/.exec(mail.at(-1).text)[1]; const c = await call('POST', '/club-api/auth/code', { login: l.d.login, code }, { 'X-Club-Request': '1' }); return { ...c, cookie: c.r.headers.get('Set-Cookie').split(';')[0] }; };
const ALL = ['comps', 'results', 'members', 'course', 'staff', 'brand', 'reports'];
const ann = await invite(A, 'Ann Admin', 'Ann@Club.example', ALL, 'Club Manager'); assert.deepEqual([mail.at(-1).to, mail.at(-1).subject], [['ann@club.example'], `Your Club Admin sign-in for ${A.name}`]);
const X = { 'X-Club-Request': '1' }, setPass = (token, password = PASS) => call('POST', '/club-api/auth/password', { token, password }, X);
assert.equal((await setPass(ann.token, 'short')).status, 422); assert.equal((await setPass(ann.token)).d.email, 'ann@club.example'); assert.equal((await setPass(ann.token)).status, 410, 'a link works once');
assert.equal((await call('POST', '/club-api/auth/login', { email: 'ann@club.example', password: PASS })).status, 403, 'only from the page');
assert.equal((await signIn('ann@club.example', 'wrong password!')).status, 401);
// The password alone opens nothing, and five wrong codes end it
r = await call('POST', '/club-api/auth/login', { email: 'ann@club.example', password: PASS }, X); assert.deepEqual([r.r.headers.get('Set-Cookie'), Object.keys(r.d)], [null, ['login']]);
const real = /code is (\d{6})/.exec(mail.at(-1).text)[1], bad = real === '000000' ? '111111' : '000000';
for (let i = 1; i <= 5; i++) assert.equal((await call('POST', '/club-api/auth/code', { login: r.d.login, code: bad }, X)).status, i < 5 ? 401 : 410);
assert.equal((await call('POST', '/club-api/auth/code', { login: r.d.login, code: real }, X)).status, 410);
const sa = await signIn('ann@club.example'); assert.match(sa.r.headers.get('Set-Cookie'), /^__Host-lb_club=[\w-]{43}; Path=\/; Max-Age=86400; HttpOnly; Secure; SameSite=Lax$/); assert.deepEqual(sa.d.clubs.map(c => c.id), [A.id]);
const person = s => (method, club, path = '', body) => call(method, `/club-api/clubs/${club.id}${path}`, body, { Cookie: s.cookie, ...X }), Ann = person(sa);
const bob = await invite(B, 'Bob Boss', 'bob@wind.example', ALL); await setPass(bob.token); const Bob = person(await signIn('bob@wind.example'));
// Lost password: the same answer for anyone, and everyone else is signed out
const n = mail.length; assert.deepEqual((await call('POST', '/club-api/auth/forgot', { email: 'nobody@x.example' }, X)).d, { sent: true }); assert.equal(mail.length, n);
await call('POST', '/club-api/auth/forgot', { email: 'bob@wind.example' }, X); const reset = /#reset=([\w-]+)/.exec(mail.at(-1).text)[1]; await setPass(reset, PASS + '2');
assert.equal((await Bob('GET', B)).status, 401); const Bob2 = person(await signIn('bob@wind.example', PASS + '2')); assert.equal((await Bob2('GET', B)).status, 200);
// A lock on one account
for (let i = 0; i < 5; i++) await signIn('locked@x.example', 'nonsense nonsense'); assert.equal((await signIn('locked@x.example', 'nonsense nonsense')).status, 429);

// ── The members list ─────────────────────────────────────────────
const rows = [{ name: 'Al Ace', hcp: 1.2, cdh: '1000000001', email: 'al@x.example', category: '7 day' }, { name: 'Bo Birdie', hcp: 10 }, { name: 'Cy Chip', hcp: 20, cdh: '1000000003' }, { name: 'Di Draw', hcp: null }, { name: 'Sam Same', hcp: 5, cdh: '1000000005' }, { name: 'Sam Same', hcp: 6, cdh: '1000000006' }];
const imp = (who, club, list, more = {}) => who('POST', club, '/members/import', { rows: list, ...more });
r = await imp(Ann, A, rows); assert.deepEqual([r.d.counts.new, r.d.counts.check, r.d.rev], [6, 0, 1]); assert.equal((await Ann('GET', A, '/members')).d.members.length, 0, 'a preview changes nothing');
r = await imp(Ann, A, rows, { apply: true, rev: 1, file: 'members.csv' }); assert.equal(r.d.applied, true); assert.equal((await imp(Ann, A, rows, { apply: true, rev: 1 })).status, 409, 'not twice from the same preview');
const people = async (who = Ann, club = A) => Object.fromEntries((await who('GET', club, '/members')).d.members.map(m => [m.cdh ?? m.name, m]));
let P = await people(); assert.deepEqual([P['1000000001'].hcp, P['Di Draw'].hcp, P['1000000001'].category], [1.2, null, '7 day']);
const next = [{ name: 'Alan Ace', hcp: 0.9, cdh: '1000000001' }, { name: 'bo  birdie', hcp: 10.4 }, { name: 'Sam Same', hcp: 7 }, { name: 'Ed Eagle', hcp: -1.1, cdh: '1000000007' }, { name: 'Di Draw', hcp: 30 }];
r = await imp(Ann, A, next); const kinds = Object.fromEntries(r.d.rows.map(x => [x.name + (x.cdh ?? ''), x.kind]));
assert.deepEqual(r.d.counts, { new: 1, index: 3, detail: 0, back: 0, same: 0, check: 1, gone: 1 }); assert.equal(kinds['Sam Same'], 'check', 'two members share the name, so neither is touched'); assert.equal(r.d.rows.find(x => x.kind === 'gone').name, 'Cy Chip');
await imp(Ann, A, next, { apply: true, rev: r.d.rev }); P = await people();
assert.deepEqual([P['1000000001'].name, P['1000000001'].hcp, P['1000000001'].email, P['1000000003'].status, P['1000000005'].status, P['1000000007'].hcp], ['Alan Ace', 0.9, 'al@x.example', 'inactive', 'active', -1.1], 'a blank never wipes, and nobody is deleted');
r = await imp(Ann, A, [{ name: 'Cy Chip', hcp: 20, cdh: '1000000003' }], { keep: true }); assert.deepEqual([r.d.counts.back, r.d.counts.gone], [1, 0]); await imp(Ann, A, [{ name: 'Cy Chip', hcp: 20, cdh: '1000000003' }], { keep: true, apply: true, rev: r.d.rev }); assert.equal((await people())['1000000003'].status, 'active');
// CDH numbers that swap over, and a big drop that has to be confirmed
const lots = Array.from({ length: 1500 }, (_, i) => ({ name: `Member ${i}`, hcp: i % 54, cdh: String(2000000000 + i), email: `m${i}@x.example` }));
r = await imp(Ann, A, lots, { keep: true }); r = await imp(Ann, A, lots, { keep: true, apply: true, rev: r.d.rev }); assert.equal(r.d.counts.new, 1500);
r = await imp(Ann, A, lots.slice(0, 900)); assert.equal(r.d.many, true); assert.equal((await imp(Ann, A, lots.slice(0, 900), { apply: true, rev: r.d.rev })).e.code, 'many_gone');
r = await imp(Ann, A, lots.slice(0, 900), { apply: true, rev: r.d.rev, sure: true }); assert.equal(r.d.applied, true); assert.equal(Object.values(await people()).length, 1507);
r = await Ann('GET', A, '/members/imports'); assert.deepEqual([r.d.imports.length, r.d.imports[0].who, r.d.imports.at(-1).file], [5, 'Ann Admin', 'members.csv']); r = await Ann('GET', A, `/members/imports/${r.d.imports[3].id}`); assert.ok(r.d.lines.some(l => l.name === 'Alan Ace' && l.was === 1.2 && l.hcp === 0.9)); assert.ok(!JSON.stringify(r.d).includes('@'), 'no addresses in the history');
// By hand
r = await Ann('POST', A, '/members', { name: 'Flo Fade', hcp: 12, cdh: '1000000009' }); assert.equal(r.d.member.status, 'active'); const flo = r.d.member.id;
assert.equal((await Ann('POST', A, '/members', { name: 'Other', hcp: 1, cdh: '1000000009' })).status, 409); assert.equal((await Ann('POST', A, '/members', { name: 'Other', hcp: 70 })).status, 422);
r = await Ann('PATCH', A, `/members/${flo}`, { status: 'inactive' }); assert.deepEqual([r.d.member.status, r.d.member.hcp], ['inactive', 12]); r = await Ann('PATCH', A, `/members/${flo}`, { hcp: 11, status: 'active' }); assert.deepEqual([r.d.member.status, r.d.member.hcp, r.d.member.leftAt], ['active', 11, null]);
assert.equal((await Ann('DELETE', A, `/members/${flo}`)).status, 404, 'there is no way to delete');

// ── Permissions ──────────────────────────────────────────────────
const make = async (name, perms) => { const email = `${name}@club.example`, x = await Ann('POST', A, '/staff', { name, email, perms, title: 'A-Team Captain' }); await setPass(/#join=([\w-]+)/.exec(mail.at(-1).text)[1]); return [person(await signIn(email)), x.d.id]; };
const [Pro, proId] = await make('pro', ['comps', 'staff']), [Rex, rexId] = await make('rex', ['results']), [Mem] = await make('mem', ['members']);
r = await Pro('GET', A, '/members'); assert.ok(r.d.members.length > 900); assert.ok(r.d.members.every(m => !('email' in m) && !('cdh' in m) && m.status === 'active'), 'names and indexes only');
for (const [who, method, path, body] of [[Pro, 'POST', '/members/import', { rows }], [Pro, 'POST', '/members', { name: 'x' }], [Pro, 'GET', '/members/imports'], [Pro, 'PUT', '/courses/c_ab', {}], [Pro, 'POST', '/courses/c_ab/restore', { id: 1 }], [Pro, 'PATCH', '/brand', { name: 'x' }], [Pro, 'PUT', '/brand/crest', { data: null }], [Pro, 'GET', '/reports'], [Mem, 'GET', '/activity'], [Mem, 'POST', '/staff', { name: 'x' }], [Mem, 'DELETE', `/staff/${proId}`], [Mem, 'POST', '/comps/adopt', {}], [Mem, 'GET', '/teams'], [Mem, 'POST', '/t', {}], [Rex, 'POST', '/t', {}], [Ann, 'POST', '/courses', { courseId: 'c_w1' }], [Ann, 'DELETE', '/courses/c_ab']]) assert.equal((await who(method, A, path, body)).status, 403, `${method} ${path}`);
assert.ok(!JSON.stringify((await Mem('GET', A, '/staff')).d).includes('@'));
// Nobody can give what they don't have, touch someone above them, or lock themselves out
assert.equal((await Pro('POST', A, '/staff', { name: 'Sly', email: 'sly@x.example', perms: ['members'] })).status, 403); assert.equal((await Pro('PATCH', A, `/staff/${proId}`, { perms: ALL })).status, 403);
assert.equal((await Pro('PATCH', A, `/staff/${ann.id}`, { email: 'sly@x.example' })).status, 403); assert.equal((await Pro('DELETE', A, `/staff/${ann.id}`)).status, 403); assert.equal((await Pro('PATCH', A, `/staff/${ann.id}`, { title: 'Manager' })).status, 200);
assert.equal((await Ann('DELETE', A, `/staff/${ann.id}`)).status, 422); assert.equal((await Ann('PATCH', A, `/staff/${ann.id}`, { perms: ['comps'] })).status, 422);
assert.equal((await Ann('POST', A, '/staff', { name: 'Men’s Captain only', title: 'Men’s Captain' })).status, 200, 'someone in the directory with no sign-in');

// ── One club never sees another ──────────────────────────────────
for (const [m, path, body] of [['GET', ''], ['GET', '/members'], ['GET', '/staff'], ['GET', '/courses'], ['GET', '/comps'], ['GET', '/reports'], ['GET', '/activity'], ['GET', '/teams'], ['GET', '/members/imports'], ['POST', '/members/import', { rows }], ['PATCH', `/members/${flo}`, { hcp: 1 }], ['PUT', '/courses/c_ab', {}], ['POST', '/t', {}], ['POST', '/staff', { name: 'Bob', email: 'bob@wind.example', perms: ALL }]]) {
  const x = await Bob2(m, A, path, body), none = await Bob2(m, { id: 'k_zzzzzzzzzz' }, path, body); assert.deepEqual([x.status, x.e], [404, none.e], `${m} ${path}`); }
// Nor through its own club's address
assert.equal((await Bob2('PATCH', B, `/members/${flo}`, { hcp: 1 })).status, 404); assert.equal((await Bob2('PATCH', B, `/staff/${ann.id}`, { name: 'x' })).status, 404); assert.equal((await Bob2('PUT', B, '/courses/c_ab', { course: {} })).status, 404); assert.equal((await Bob2('GET', B, '/courses/c_ab/history')).status, 404);
const list = (await Ann('GET', A, '/members/imports')).d.imports[0].id; assert.equal((await Bob2('GET', B, `/members/imports/${list}`)).status, 404);
assert.deepEqual((await Bob2('GET', B, '/members')).d.members, []);

// ── Courses: live at once, Steve told, and any version back ──────
let course = (await Ann('GET', A, '/courses')).d.courses[0]; assert.deepEqual([course.id, course.versions], ['c_ab', 1]);
const edit = { ...course, tees: [{ ...course.tees[0], slopeRating: 131, yards: course.tees[0].yards.map((y, i) => (i === 2 ? 401 : y)) }, course.tees[1]] }, before = mail.length;
assert.equal((await Ann('PUT', A, '/courses/c_ab', { course: { ...edit, tees: [{ ...edit.tees[0], si: par }] }, entry: course.entry })).status, 422);
r = await Ann('PUT', A, '/courses/c_ab', { course: edit, entry: course.entry }); assert.deepEqual(r.d.lines, ['White: slope 125 to 131', 'White: hole 3 yards 380 to 401']);
const pub = async () => (await call('GET', '/courses/c_ab')).d; assert.deepEqual([(await pub()).tees[0].slopeRating, (await pub()).version, (await pub()).latitude], [131, 2, 51], 'live, with nobody approving it');
assert.deepEqual([mail.length - before, mail.at(-1).to, mail.at(-1).subject], [1, ['boss@example.com'], `${A.name} changed ${course.name}`]); assert.match(mail.at(-1).text, /slope 125 to 131/);
assert.equal((await Ann('PUT', A, '/courses/c_ab', { course: edit, entry: course.entry })).status, 409, 'from an older copy');
r = await call('GET', '/admin-api/clubs', null, admin); assert.deepEqual([r.d.changes[0].who, r.d.changes[0].club, r.d.changes[0].courseId], ['Ann Admin', A.name, 'c_ab']); assert.ok((await call('GET', '/admin-api/account/audit?kind=club', null, admin)).d.entries.length);
// A change in Course Admin is in the same history
await call('PUT', '/admin-api/courses/c_ab', { name: 'East Berks GC' }, admin);
let hist = (await Ann('GET', A, '/courses/c_ab/history')).d.history; assert.deepEqual(hist.map(h => [h.who, h.kind]), [['Leaderboard', 'admin'], ['Ann Admin', 'edit'], ['Leaderboard', 'before']]); assert.ok(hist.every(h => !Number.isNaN(Date.parse(h.at))));
r = await Ann('POST', A, '/courses/c_ab/restore', { id: hist[2].id, entry: hist[0].id }); assert.equal(r.status, 200);
let now = await pub(); assert.deepEqual([now.name, now.tees[0].slopeRating, now.tees[0].yards[2], now.version, now.longitude], ['East Berkshire Golf Club', 125, 380, 4, -1]);
hist = (await Ann('GET', A, '/courses/c_ab/history')).d.history; assert.equal(hist[0].kind, 'restore'); assert.match(hist[0].lines[0], /^Went back to the version of /);
await Ann('POST', A, '/courses/c_ab/restore', { id: hist[1].id, entry: hist[0].id }); assert.equal((await pub()).name, 'East Berks GC', 'and forward again');
// The crest is the logo on the course, and goes back with it
r = await Ann('PUT', A, '/brand/crest', { data: png('one') }); assert.equal((await pub()).logo, r.d.crest); assert.equal((await Ann('PUT', A, '/brand/crest', { data: 'data:image/svg+xml;base64,PHN2Zz4=' })).status, 422);
hist = (await Ann('GET', A, '/courses/c_ab/history')).d.history; await Ann('POST', A, '/courses/c_ab/restore', { id: hist[1].id, entry: hist[0].id }); assert.ok(!('logo' in await pub()));
r = await Ann('PATCH', A, '/brand', { colour: '#14532D', colour2: 'red', sponsor: 'Pro Shop' }); assert.deepEqual([r.d.club.colour, r.d.club.colour2, r.d.club.sponsor], ['#14532d', null, 'Pro Shop']);
// A course that had been changed before the club had it, and a second course from Steve only
await call('PUT', '/admin-api/courses/c_w2', { town: 'Bagshot' }, admin); assert.equal((await S('POST', B, '/courses', { courseId: 'c_ab' })).status, 409); assert.equal((await S('POST', B, '/courses', { courseId: 'c_w2' })).status, 200);
hist = (await Bob2('GET', B, '/courses/c_w2/history')).d.history; assert.deepEqual([hist.length, hist[0].lines], [2, ['Town: Town to Bagshot']]);
r = await Bob2('POST', B, '/courses/c_w2/restore', { id: hist[1].id }); now = (await call('GET', '/courses/c_w2')).d; assert.deepEqual([now.town, now.latitude], ['Town', 51], 'an old version that says nothing of the position leaves it');

// A new logo is kept first, and used when the course is saved with it
r = await Ann('POST', A, '/courses/c_ab/logo', { data: png('logo') }); assert.match(r.d.logo, /^[0-9a-f]{12}$/); assert.equal((await Bob2('POST', A, '/courses/c_ab/logo', { data: png('x') })).status, 404);

// ── Competitions ─────────────────────────────────────────────────
const pid = x => `P-${String(x).padStart(8, 'x')}`, round = { holes: 18, date: '2027-01-09', course: { id: 'c', name: 'EB', tee: tee('White') }, groups: [{ id: 'g1', players: [pid('a'), pid('b')] }] };
const comp = { name: 'January Medal', settings: { game: 'stroke', pct: 95 }, organiserHash: 'f'.repeat(64), rounds: [round], players: [{ id: pid('a'), name: 'Alan Ace', hcp: 1 }, { id: pid('b'), name: 'Bo Birdie', hcp: 10 }] };
r = await Pro('POST', A, '/t', comp); assert.equal(r.status, 201, JSON.stringify(r.d)); const code = r.d.code;
assert.equal((await call('GET', `/t/${code}`)).d.t.organiser, A.name); assert.notEqual(JSON.parse(await env.GAMES.get('t2:' + code)).organiserHash, 'f'.repeat(64), 'the browser never knows a key to it');
r = await Pro('GET', A, '/comps'); assert.deepEqual([r.d.comps.length, r.d.comps[0].name, r.d.comps[0].status, r.d.comps[0].players, r.d.comps[0].by], [1, 'January Medal', 'open', 2, 'pro']);
assert.equal((await Pro('PUT', A, `/t/${code}`, { name: 'January Cup' })).d.t.name, 'January Cup');
const close = { rounds: [{ ...round, status: 'closed', closedAt: 1 }], status: 'finished' };
assert.equal((await Pro('PUT', A, `/t/${code}`, close)).status, 403, 'closing needs the results tick'); assert.equal((await Rex('PUT', A, `/t/${code}`, { name: 'Mine' })).status, 403);
assert.equal((await Rex('PUT', A, `/t/${code}`, { ...close, rounds: [{ ...close.rounds[0], groups: [] }] })).status, 403, 'nor anything else on the way'); assert.equal((await Rex('DELETE', A, `/t/${code}`)).status, 403);
// Another club can look, as anyone can, and no more. Without an organiser's key nobody can from outside either
assert.equal((await Bob2('GET', B, `/t/${code}`)).status, 200); for (const [m, p, b] of [['PUT', '', close], ['DELETE', ''], ['POST', '/restore', {}]]) assert.equal((await Bob2(m, B, `/t/${code}${p}`, b)).status, 401);
assert.equal((await call('PUT', `/t/${code}`, close)).status, 401); assert.equal((await call('PUT', `/t/${code}`, close, { 'X-Club-Support': '1', Cookie: sa.cookie })).status, 401);
for (const p of [`/t/${code}/../${code}`, `/t/${code}/a/b/c/d`, '/t/..%2fx']) assert.ok((await Bob2('DELETE', B, p)).status >= 400);
r = await Rex('PUT', A, `/t/${code}`, close); assert.deepEqual([r.status, r.d.t.status, r.d.t.rounds[0].status], [200, 'finished', 'closed']);
assert.equal((await Pro('GET', A, '/comps')).d.comps[0].closed, 1);
r = await Ann('GET', A, '/reports'); assert.deepEqual([r.d.rounds.map(x => [x.game, x.date, x.players.length]), r.d.people.map(x => x.name)], [[['stroke', '2027-01-09', 2]], ['Alan Ace', 'Bo Birdie']]);
// A Club Match and a league, and one made on a phone
const cm = { name: 'EB v Wind', settings: { game: 'ryder', pct: 100 }, organiserHash: 'f'.repeat(64), players: [{ id: pid('h1'), name: 'Hal', hcp: 9, cdh: '1012345678' }], seats: { [pid('h1')]: { team: 'blue' } }, rounds: [{ holes: 18, course: round.course, groups: [], game: 'betterball' }], cup: { club: true, min: 2, teams: { blue: { name: 'East Berks', short: 'EB' }, red: { name: 'Wind', short: 'W' } } } };
r = await Ann('POST', A, '/t', cm); assert.equal(r.status, 201, JSON.stringify(r.d)); const match = r.d.code; r = await Ann('GET', A, `/t/${match}`); assert.deepEqual([r.d.view.org, r.d.t.cup.club], [true, true]); assert.equal((await Bob2('GET', B, `/t/${match}`)).d.view.org, false);
assert.equal((await Ann('POST', A, `/t/${match}/roster`, { team: 'blue', how: 'file', rows: [{ id: pid('h1'), hcp: 8.1 }] })).d.live.players[0].hcp, 8.1); assert.equal((await Rex('POST', A, `/t/${match}/roster`, { team: 'blue', rows: [] })).status, 403);
r = await Ann('POST', A, '/t/league', { name: 'Winter League', organiserHash: 'f'.repeat(64), clubs: [{ id: 'c1', name: 'EB' }, { id: 'c2', name: 'Wind' }], fixtures: [{ id: 'f1', home: 'c1', away: 'c2' }] }); assert.equal(r.status, 201, JSON.stringify(r.d)); const league = r.d.code;
r = await Rex('PUT', A, `/t/${league}/result/f1`, { fixture: { home: 'c1', away: 'c2', result: { home: 4, away: 2 } } }); assert.equal(r.d.league.fixtures[0].result.home, 4, JSON.stringify(r.d)); assert.equal((await Bob2('PUT', B, `/t/${league}/result/f1`, { fixture: { home: 'c1', away: 'c2', result: { home: 0, away: 9 } } })).status, 401);
const secret = 'made-on-a-phone1', phone = (await call('POST', '/t', { ...comp, name: 'Phone Cup', organiserHash: createHash('sha256').update(secret).digest('hex') })).d.code;
assert.equal((await Bob2('POST', B, '/comps/adopt', { code: phone, secret: 'guess' })).status, 422); assert.equal((await Bob2('POST', B, '/comps/adopt', { code: phone.toLowerCase(), secret })).d.name, 'Phone Cup'); assert.equal((await Ann('POST', A, '/comps/adopt', { code: phone, secret })).status, 409);
assert.equal((await Bob2('PUT', B, `/t/${phone}`, { name: 'Ours' })).status, 200); assert.equal((await call('PUT', `/t/${phone}`, { name: 'Still mine' }, { 'X-Organiser-Secret': secret })).status, 200);
assert.deepEqual((await Ann('GET', A, '/comps')).d.comps.map(c => [c.kind, c.status]).sort(), [['club', 'open'], ['league', 'open'], ['t', 'finished']]);
assert.equal((await Ann('DELETE', A, `/t/${match}`)).status, 200); assert.equal((await Ann('GET', A, '/comps')).d.comps.find(c => c.code === match).status, 'deleted'); assert.equal((await Ann('POST', A, `/t/${match}/restore`, {})).status, 200);
// Saved teams are the club's
await Ann('PUT', A, '/teams', { teams: { teams: [{ id: 't', name: 'A team' }] } }); assert.equal((await Pro('GET', A, '/teams')).d.teams.teams[0].name, 'A team'); assert.equal((await Bob2('GET', B, '/teams')).d.teams, null);

// ── Access ends at once, and everything is written down ──────────
assert.equal((await Ann('PATCH', A, `/staff/${rexId}`, { perms: ['reports'] })).status, 200); assert.equal((await Rex('PUT', A, `/t/${code}`, { status: 'open' })).status, 403);
assert.equal((await Ann('DELETE', A, `/staff/${proId}`)).status, 200); assert.equal((await Pro('GET', A)).status, 404);
await S('PATCH', A, '/brand', { sponsor: 'Ours' });
const act = (await Ann('GET', A, '/activity')).d.entries; assert.deepEqual([act[0].who, act[0].support, act[0].action], ['Leaderboard support', 1, 'Changed the club’s look']); assert.ok(!JSON.stringify(act).includes('boss@example.com'), 'Steve’s address is never shown to a club');
for (const a of ['Uploaded the members list', 'Changed a course', 'Went back to an earlier course version', 'Made a competition', 'Took someone off the staff', 'Signed in']) assert.ok(act.some(x => x.action === a), a);
assert.ok((await call('GET', '/admin-api/account/audit', null, admin)).d.entries.some(e => e.action === 'Club Admin: Changed the club’s look' && e.target === `${A.name}: sponsor`));
assert.deepEqual([...new Set((await Bob2('GET', B, '/activity')).d.entries.map(x => x.who))].sort(), ['Bob Boss', 'Leaderboard support']);
await call('POST', '/club-api/auth/logout', {}, { Cookie: sa.cookie, ...X }); assert.equal((await Ann('GET', A)).status, 401);
console.log('club admin: all passed');
