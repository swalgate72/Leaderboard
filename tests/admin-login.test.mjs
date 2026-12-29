// Course Admin sign-in: password, emailed code, sessions, resets, assistant access, audit list.
// Run: node tests/admin-login.test.mjs   (Node 22+, no npm packages needed)
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { makeD1 } from './d1-shim.mjs';
import { makeKV } from './kv-shim.mjs';
const root = fileURLToPath(new URL('..', import.meta.url));
const worker = (await import(root + 'cloudflare-worker.js')).default;
const sql = ['0001_identity_invites', '0002_cloud_backup', '0003_recovery_security', '0004_course_requests', '0005_provisional_courses', '0006_admin_login'].map(f => `${root}cloudflare/migrations/${f}.sql`);
const OWNER = 'owner@example.com', PW = 'correct horse battery', COURSE_KEY = 'a-course-key-of-24-chars', OLD = 'old-admin-key';
let env, mail, mailOk, n = 0;

// A clock the tests can move
const RealDate = Date; let skew = 0;
globalThis.Date = class extends RealDate { constructor(...a) { a.length ? super(...a) : super(RealDate.now() + skew); } static now() { return RealDate.now() + skew; } };
const MIN = 60000, forward = ms => { skew += ms; };

globalThis.fetch = async (url, o) => {
  assert.equal(String(url), 'https://api.resend.com/emails');
  if (!mailOk) return new Response('{"name":"daily_quota_exceeded"}', { status: 429 });
  mail.push(JSON.parse(o.body)); return new Response('{}');
};
const quiet = console.error; console.error = () => {};
const reset = () => {
  env = { DB: makeD1(...sql), COURSE_LIBRARY: makeKV(), GAMES: makeKV(), ADMIN_EMAIL: OWNER, ADMIN_SECRET: OLD, COURSE_KEY, RESEND_API_KEY: 're_x', EMAIL_FROM: 'L <a@mail.example>', EMAIL_HASH_KEY: 'h' };
  mail = []; mailOk = true;
};
/** One browser: keeps its cookie. Each has its own address unless given one. */
function browser(ip = 'ip' + n++) {
  const b = { cookie: '', ip };
  b.call = async (method, path, body, headers = {}) => {
    const waits = [];
    const r = await worker.fetch(new Request('https://w.dev' + path, { method, body: body ? JSON.stringify(body) : undefined,
      headers: { 'CF-Connecting-IP': 'vercel', 'X-Vercel-Forwarded-For': b.ip, 'X-Admin-Request': '1', ...(b.cookie ? { Cookie: 'other=1; ' + b.cookie } : {}), ...headers } }), env, { waitUntil: p => waits.push(p) });
    await Promise.all(waits);
    const set = r.headers.get('Set-Cookie');
    if (set) { b.set = set; b.cookie = /Max-Age=0/.test(set) ? '' : set.split(';')[0]; }
    const j = await r.json(); return { status: r.status, d: j.data ?? j, e: j.error, h: r.headers };
  };
  b.auth = (route, body = {}) => b.call('POST', '/admin-api/auth/' + route, body);
  b.in = async () => (await b.call('GET', '/admin-api/auth/state')).d.session?.role ?? null;
  return b;
}
const lastCode = () => mail.at(-1).text.match(/code is (\d{6})\./)[1];
const wrong = code => String((Number(code) + 1) % 1e6).padStart(6, '0');
const linkToken = what => mail.at(-1).text.match(new RegExp(`https://ldrbd\\.app/admin#${what}=([\\w-]{43})`))[1];
async function setUp() {
  reset(); const b = browser(); await b.auth('setup');
  assert.equal((await b.auth('password', { token: linkToken('setup'), password: PW })).status, 200);
}
async function signIn(b = browser(), password = PW) {
  const { login } = (await b.auth('login', { email: OWNER, password })).d;
  assert.equal((await b.auth('code', { login, code: lastCode() })).status, 200); return b;
}
const all = q => env.DB._db.prepare(q).all();
const course = name => ({ name, tees: [{ name: 'White', par: Array(18).fill(4), si: Array.from({ length: 18 }, (_, i) => i + 1) }] });
let r, b;

// ── First account ──
reset(); b = browser();
assert.deepEqual((await b.call('GET', '/admin-api/auth/state')).d, { session: null, setupNeeded: true, setupEmail: true });
assert.equal((await b.auth('login', { email: OWNER, password: PW })).status, 401);
delete env.ADMIN_EMAIL; assert.equal((await b.auth('setup')).status, 503); env.ADMIN_EMAIL = OWNER;
r = await b.auth('setup', { email: 'thief@example.com' }); assert.equal(r.status, 200); assert.ok(!JSON.stringify(r.d).includes(OWNER));
assert.deepEqual(mail.map(m => m.to), [[OWNER]], 'the link only ever goes to ADMIN_EMAIL');
const first = linkToken('setup'); await b.auth('setup'); const second = linkToken('setup');
r = await b.auth('password', { token: first, password: 'short' }); assert.equal(r.e.code, 'weak_password');
assert.equal((await b.auth('password', { token: first, password: PW })).status, 200, 'a refused password does not use up the link');
assert.equal((await b.auth('password', { token: second, password: 'another password' })).status, 410, 'only one first account');
assert.equal((await b.auth('setup')).e.code, 'already_set_up'); assert.equal(all('SELECT * FROM admin_accounts').length, 1);
assert.deepEqual((await b.call('GET', '/admin-api/auth/state')).d, { session: null, setupNeeded: false, setupEmail: false });
assert.match(all('SELECT password_hash FROM admin_accounts')[0].password_hash, /^pbkdf2-sha256\$100000\$[\w-]{43}\$[\w-]{43}$/);
assert.equal(await b.in(), null, 'setting a password does not sign in');

// ── 1. Password, then code, then 24 hours without one ──
await setUp(); b = browser(); mail = [];
const badPw = await b.auth('login', { email: OWNER, password: 'nope nope nope' }), badEmail = await b.auth('login', { email: 'who@example.com', password: PW });
assert.deepEqual([badPw.status, badPw.e], [badEmail.status, badEmail.e]); assert.equal(badPw.e.message, 'Email, password or code not recognised.'); assert.equal(mail.length, 0);
r = await b.auth('login', { email: ' Owner@Example.com ', password: PW }); const login = r.d.login; assert.equal(b.cookie, '');
assert.equal(mail[0].text, `Your Leaderboard admin code is ${lastCode()}. It expires in 10 minutes. If you didn't request this, ignore this email.`);
const code = lastCode(); r = await b.auth('code', { login, code: wrong(code) }); assert.deepEqual([r.status, r.e], [401, badPw.e]); assert.equal(await b.in(), null);
r = await b.auth('code', { login, code: code.slice(0, 3) + ' ' + code.slice(3) }); assert.equal(r.status, 200);
for (const bit of ['__Host-lb_admin=', 'HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/', 'Max-Age=86400']) assert.ok(b.set.includes(bit), bit); assert.ok(!/Domain/i.test(b.set));
assert.equal(await b.in(), 'admin'); assert.equal((await browser().auth('code', { login, code })).status, 410, 'a code works once');
forward(23.9 * 60 * MIN); assert.equal(await b.in(), 'admin'); r = await b.call('GET', '/admin-api/courses/pending'); assert.equal(r.status, 200);
assert.equal(r.h.get('Cache-Control'), 'no-store'); assert.equal(r.h.get('Access-Control-Allow-Origin'), null);

// ── 2. After 24 hours, on another browser, or signed out ──
forward(0.2 * 60 * MIN); assert.equal(await b.in(), null); assert.equal((await b.call('GET', '/admin-api/courses/pending')).status, 401);
b = await signIn(b); const kept = b.cookie; assert.equal(await browser().in(), null);
await b.auth('logout'); assert.equal(b.cookie, ''); b.cookie = kept; assert.equal(await b.in(), null, 'signing out ends it on the server too');

// ── 3. Locks ──
await setUp(); b = browser(); let l = (await b.auth('login', { email: OWNER, password: PW })).d.login, c = lastCode();
for (let i = 1; i <= 5; i++) assert.equal((await b.auth('code', { login: l, code: wrong(c) })).status, i < 5 ? 401 : 410);
assert.equal((await b.auth('code', { login: l, code: c })).status, 410, 'the right code is too late'); assert.equal((await b.auth('resend', { login: l })).status, 410);
await signIn(b);   // a new password entry is all it takes
// guesses sent together can't share a try
l = (await b.auth('login', { email: OWNER, password: PW })).d.login; c = lastCode();
r = await Promise.all(Array.from({ length: 12 }, () => b.auth('code', { login: l, code: wrong(c) }))); assert.equal(all('SELECT MAX(attempts) AS a FROM admin_logins')[0].a, 5);
// one account, tried from many places
await setUp(); for (let i = 0; i < 5; i++) assert.equal((await browser().auth('login', { email: OWNER, password: 'bad' + i })).status, 401);
b = browser(); r = await b.auth('login', { email: OWNER, password: PW }); assert.equal(r.status, 429); assert.match(r.e.message, /15 minutes/);
forward(14 * MIN); assert.equal((await b.auth('login', { email: OWNER, password: PW })).status, 429); forward(2 * MIN); await signIn(b);
// many accounts, tried from one place
await setUp(); b = browser('one-place'); for (let i = 0; i < 5; i++) await b.auth('login', { email: `a${i}@example.com`, password: PW });
assert.equal((await b.auth('login', { email: OWNER, password: PW })).status, 429); await signIn(browser());
// an unknown account locks in the same way, so a lock gives nothing away
await setUp(); for (let i = 0; i < 5; i++) await browser().auth('login', { email: 'who@example.com', password: PW }); assert.equal((await browser().auth('login', { email: 'who@example.com', password: PW })).status, 429);
// made-up addresses sent straight to the Worker still run out
await setUp(); for (let i = 0; i < 60; i++) await browser().auth('assistant', { token: 'x' }); assert.equal((await browser().auth('assistant', { token: 'x' })).status, 429);

// ── Codes: expiry and "Resend" ──
await setUp(); b = browser(); l = (await b.auth('login', { email: OWNER, password: PW })).d.login; c = lastCode();
assert.equal((await b.auth('resend', { login: l })).status, 429, 'once a minute'); forward(61000);
r = await Promise.all([b.auth('resend', { login: l }), b.auth('resend', { login: l })]); assert.deepEqual(r.map(x => x.status).sort(), [200, 429]); assert.equal(mail.length, 3);
if (lastCode() !== c) assert.equal((await b.auth('code', { login: l, code: c })).status, 401, 'only the newest code works');
forward(10 * MIN + 1000); assert.equal((await b.auth('code', { login: l, code: lastCode() })).status, 401, 'expired');
for (let i = 0; i < 4; i++) { forward(61000); assert.equal((await b.auth('resend', { login: l })).status, 200); } forward(61000); assert.equal((await b.auth('resend', { login: l })).status, 429, 'five resends');
assert.equal((await b.auth('code', { login: l, code: lastCode() })).status, 200);
mailOk = false; assert.equal((await browser().auth('login', { email: OWNER, password: PW })).status, 503);

// ── 4. Forgotten password ──
await setUp(); const one = await signIn(), two = await signIn(); mail = [];
assert.deepEqual((await browser().auth('forgot', { email: 'who@example.com' })).d, { sent: true }); assert.equal(mail.length, 0);
b = browser(); assert.deepEqual((await b.auth('forgot', { email: OWNER })).d, { sent: true }); let link = linkToken('reset');
const halfway = (await browser().auth('login', { email: OWNER, password: PW })).d.login, halfCode = lastCode();
assert.equal((await b.auth('password', { token: link, password: 'a brand new one' })).status, 200);
assert.deepEqual([await one.in(), await two.in()], [null, null]); assert.equal((await b.auth('code', { login: halfway, code: halfCode })).status, 410, 'half-finished sign-ins end too');
assert.equal((await b.auth('password', { token: link, password: 'yet another one' })).status, 410, 'works once');
assert.equal((await browser().auth('login', { email: OWNER, password: PW })).status, 401); await signIn(browser(), 'a brand new one');
await b.auth('forgot', { email: OWNER }); link = linkToken('reset'); forward(31 * MIN); assert.equal((await b.auth('password', { token: link, password: 'yet another one' })).status, 410, 'expires');

// ── 5. The old key opens nothing ──
await setUp(); const old = { 'X-Admin-Key': OLD, 'X-Course-Key': '' };
for (const [m, p] of [['GET', '/admin/courses/pending'], ['GET', '/admin/kv-list'], ['GET', '/admin/kv-get?key=game:x'], ['GET', '/admin/tournaments'], ['POST', '/admin/courses/approve/c_1'], ['PUT', '/admin/courses/c_1'], ['DELETE', '/admin/courses/c_1'],
  ['GET', '/api/course-requests'], ['GET', '/admin-api/courses'], ['GET', '/admin-api/tournaments'], ['GET', '/admin-api/account']]) assert.equal((await browser().call(m, p, null, old)).status, 401, p);

// ── 6. Assistant access ──
await setUp(); const boss = await signIn(), A = '/admin-api/account';
await env.COURSE_LIBRARY.put('course:approved:c_ok', JSON.stringify({ id: 'c_ok', version: 1, ...course('Approved') }));
await browser().call('POST', '/api/course-requests', { courseName: 'Theale', location: 'Reading', requesterName: 'Pat', email: 'pat@example.com' });
const req = all('SELECT id FROM course_requests')[0].id;
r = await boss.call('POST', A + '/tokens', { label: 'Muse' }); const { token, id: tokenId } = r.d; assert.match(token, /^lba_[\w-]{43}$/);
assert.ok(!JSON.stringify((await boss.call('GET', A)).d).includes(token), 'shown once');
assert.equal((await boss.call('POST', A + '/tokens', { label: token })).e.code, 'invalid_label'); assert.equal(all('SELECT * FROM assistant_tokens').length, 1);
const muse = browser(); mail = []; r = await muse.auth('assistant', { token }); assert.deepEqual([r.status, r.d.session.role, r.d.session.name, mail.length], [200, 'assistant', 'Muse', 0]);
r = await muse.call('POST', '/admin-api/courses/submit', course('New Place')); assert.equal(r.status, 201); const pending = r.d.id;
assert.equal((await muse.call('PUT', '/admin-api/courses/pending/' + pending, { ...course('New Place'), town: 'Reading', editOf: 'c_ok' })).status, 200);
assert.deepEqual((({ town, editOf, status }) => ({ town, editOf, status }))((await muse.call('GET', '/admin-api/courses/pending')).d.courses[0]), { town: 'Reading', editOf: undefined, status: 'pending' });
assert.equal((await muse.call('GET', '/admin-api/courses')).d.courses.length, 1); r = await muse.call('GET', '/admin-api/course-requests'); assert.equal(r.d.requests.length, 1); assert.ok(!/pat/i.test(JSON.stringify(r.d)), 'no names or addresses');
const no = [['POST', '/courses/approve/' + pending], ['DELETE', '/courses/pending/' + pending], ['DELETE', '/courses/c_ok'], ['PATCH', '/course-requests/' + req], ['POST', `/course-requests/${req}/approve`], 
  ['GET', '/tournaments'], ['POST', '/tournaments/ABCDEF/close'], ['DELETE', '/tournaments/ABCDEF'], ['GET', '/kv-list'], ['GET', '/kv-get'], ['GET', '/account'], ['GET', '/account/audit'], ['POST', '/account/password'], ['POST', '/account/tokens'], ['DELETE', '/account/tokens/' + tokenId], ['POST', '/account/sign-out-everywhere']];
for (const [m, p] of no) assert.equal((await muse.call(m, '/admin-api' + p, m === 'GET' ? null : { status: 'rejected', password: 'x'.repeat(20) })).status, 403, m + p);
assert.equal((await env.COURSE_LIBRARY.get('course:pending:' + pending, { type: 'json' })).status, 'pending'); assert.equal(all('SELECT status FROM course_requests')[0].status, 'new');
r = (await boss.call('GET', A + '/audit?kind=assistant')).d.entries; assert.ok(r.every(x => x.who === 'Muse' && x.at && x.result));
for (const [what, target, result] of [['Signed in', null, 'ok'], ['Submitted a pending course', 'New Place', 'ok'], ['Edited a pending course', `New Place (${pending})`, 'ok'], ['Approved a course', `New Place (${pending})`, 'refused']]) assert.ok(r.some(x => x.action === what && x.target === target && x.result === result), what);
assert.equal(r.filter(x => x.result === 'refused').length, no.length);
// it can edit an approved course: a new version, the card only, and never a broken one
const live = () => env.COURSE_LIBRARY.get('course:approved:c_ok', { type: 'json' });
r = await muse.call('PUT', '/admin-api/courses/c_ok', { ...course('Approved'), tees: [{ name: 'White', par: [4], si: [1] }] }); assert.equal(r.status, 422); assert.ok(r.e.problems.length); assert.equal((await live()).version, 1);
r = await muse.call('PUT', '/admin-api/courses/c_ok', { ...course('Approved'), town: 'Reading', approvedAt: 'never', id: 'c_other' }); assert.deepEqual([r.status, r.d.version], [200, 2]);
assert.deepEqual((({ id, town, status, approvedAt }) => [id, town, status, approvedAt])(await live()), ['c_ok', 'Reading', 'approved', undefined]); assert.equal((await browser().call('GET', '/courses/catalogue')).d.courses[0].town, 'Reading');
// Positions: an assistant can set one, never blank one by leaving it out, and moving a course is not a new version of its card
const place = async () => { const { latitude, longitude, version } = await live(); return [latitude, longitude, version]; }, readingCard = { ...course('Approved'), town: 'Reading' };
for (const bad of [{ latitude: 91, longitude: 0 }, { latitude: 51 }, { latitude: '51', longitude: '0' }, { lat: 51, lng: 0 }]) for (const who of [muse, boss]) assert.equal((await who.call('PUT', '/admin-api/courses/c_ok', { ...readingCard, ...bad })).status, 422);
assert.equal((await boss.call('POST', '/admin-api/courses/positions', { positions: [{ id: 'c_ok', latitude: 51.4, longitude: -0.8 }, { id: 'c_gone', latitude: 1, longitude: 1 }] })).d.added.join(), 'c_ok'); assert.deepEqual(await place(), [51.4, -0.8, 2]);
assert.equal((await browser().call('GET', '/courses/catalogue')).d.courses[0].latitude, 51.4);
assert.deepEqual((await boss.call('POST', '/admin-api/courses/positions', { positions: [{ id: 'c_ok', latitude: 1, longitude: 1 }] })).d.added, []); assert.equal((await boss.call('POST', '/admin-api/courses/positions', { positions: [{ id: 'c_ok', latitude: 1 }] })).status, 422);
assert.equal((await muse.call('POST', '/admin-api/courses/positions', { positions: [] })).status, 403);
await muse.call('PUT', '/admin-api/courses/c_ok', { ...course('Approved'), tees: (await live()).tees, town: 'Theale' }); assert.deepEqual(await place(), [51.4, -0.8, 3]);
await boss.call('PUT', '/admin-api/courses/c_ok', { ...await live(), latitude: 51.5, longitude: -0.9 }); assert.deepEqual(await place(), [51.5, -0.9, 3]);
await boss.call('PUT', '/admin-api/courses/c_ok', { ...await live(), latitude: null, longitude: null }); assert.deepEqual(await place(), [undefined, undefined, 3]);
// Tee colours: a new one reaches phones without calling the card corrected, and an assistant's is checked
{ const paint = async (who, color, x = {}) => { const c = await live(); return (await who.call('PUT', '/admin-api/courses/c_ok', { ...c, ...x, tees: c.tees.map((t, i) => (i ? t : { ...t, color })) })).d.version; }, seen = async () => (await browser().call('GET', '/courses/catalogue')).d, rev = (await seen()).rev;
  assert.equal(await paint(boss, 'navy'), 3); assert.equal((await seen()).courses[0].tees[0].color, 'navy'); assert.notEqual((await seen()).rev, rev);
  assert.equal(await paint(muse, 'yellow/red'), 3); assert.equal((await live()).tees[0].color, 'yellow/red');
  await paint(muse, 'tartan/red'); assert.notEqual((await live()).tees[0].color, 'tartan/red'); assert.equal((await live()).version, 3); }
// and save or correct a provisional one, which still waits for the admin
r = await muse.call('POST', `/admin-api/course-requests/${req}/course`, { course: course('Theale') }); assert.ok(r.status < 300); assert.equal(all('SELECT status FROM course_requests')[0].status, 'provisional'); assert.equal(all('SELECT saved_by FROM course_versions WHERE course_id <> \'c_ok\'')[0].saved_by, 'assistant');
assert.equal((await muse.call('POST', `/admin-api/course-requests/${req}/approve`)).status, 403);
const dup = browser(); await dup.auth('assistant', { token }); assert.equal((await boss.call('DELETE', `${A}/tokens/${tokenId}`)).status, 200);
assert.deepEqual([await muse.in(), await dup.in()], [null, null]); assert.equal((await muse.call('GET', '/admin-api/courses')).status, 401); assert.equal((await browser().auth('assistant', { token })).status, 401);
assert.equal((await browser().auth('login', { email: OWNER, password: token })).status, 401);

// ── The admin's own actions, and settings ──
assert.equal((await boss.call('POST', '/admin-api/courses/approve/' + pending, {})).status, 200); assert.equal((await boss.call('DELETE', '/admin-api/courses/' + pending)).status, 200);
r = (await boss.call('GET', A + '/audit')).d.entries; assert.deepEqual(r.slice(0, 2).map(x => [x.action, x.target, x.who]), [['Deleted an approved course', `New Place (${pending})`, OWNER], ['Approved a course', `New Place (${pending})`, OWNER]]);
const other = await signIn(); assert.equal((await boss.call('POST', A + '/password', { current: 'wrong', password: 'changed password' })).status, 403);
assert.equal((await boss.call('POST', A + '/password', { current: PW, password: 'changed password' })).status, 200); assert.deepEqual([await boss.in(), await other.in()], ['admin', null]);
const again = await signIn(browser(), 'changed password'); assert.equal((await boss.call('GET', A)).d.sessions, 2); await boss.call('POST', A + '/sign-out-everywhere'); assert.deepEqual([await boss.in(), await again.in()], [null, null]);

// ── Another site can't use the session ──
b = await signIn(browser(), 'changed password'); assert.equal((await b.call('POST', A + '/sign-out-everywhere', null, { 'X-Admin-Request': '' })).status, 403); assert.equal(await b.in(), 'admin');
r = await worker.fetch(new Request('https://w.dev/admin-api/courses', { method: 'OPTIONS' }), env, {}); assert.ok(!/X-Admin-Request/i.test(r.headers.get('Access-Control-Allow-Headers')));

// ── Nothing usable is stored, and old rows go ──
const dump = JSON.stringify(['admin_accounts', 'admin_logins', 'admin_links', 'admin_sessions', 'assistant_tokens', 'admin_audit'].map(t => all('SELECT * FROM ' + t)));
for (const secret of [PW, 'changed password', token, token.slice(4), b.cookie.split('=')[1], link]) assert.ok(!dump.includes(secret)); assert.ok(!all('SELECT code_hash FROM admin_logins').some(x => /^\d{6}$/.test(x.code_hash)));
forward(400 * 24 * 60 * MIN); await signIn(browser(), 'changed password'); assert.equal(all('SELECT * FROM admin_sessions').length, 1); assert.ok(all('SELECT * FROM admin_audit').length <= 2);

// ── 7. The course requests key ──
await setUp(); const R = '/api/course-requests', bot = { 'X-Course-Key': COURSE_KEY }, m2 = browser(); await m2.call('POST', R, { courseName: 'Theale', location: 'Reading' }); const q = all('SELECT id FROM course_requests')[0].id;
assert.equal((await m2.call('GET', R + '/open-count')).d.open, 1); assert.equal((await m2.call('GET', R + '?status=new', null, bot)).d.requests.length, 1);
assert.equal((await m2.call('PATCH', `${R}/${q}`, { status: 'researching' }, bot)).status, 200); assert.ok((await m2.call('POST', `${R}/${q}/course`, { course: course('Theale') }, bot)).status < 300); assert.equal(all('SELECT status FROM course_requests')[0].status, 'provisional');
assert.equal((await m2.call('POST', `${R}/${q}/approve`, null, bot)).status, 403); assert.equal((await m2.call('GET', '/admin-api/course-requests', null, bot)).status, 401);

// ── Before the tables or settings exist ──
env.DB = makeD1(...sql.slice(0, 5)); assert.equal((await browser().call('GET', '/admin-api/auth/state')).e.code, 'no_tables'); assert.equal((await browser().call('GET', '/api/health')).d.adminLogin, false);
delete env.EMAIL_HASH_KEY; assert.equal((await browser().call('GET', '/admin-api/auth/state')).status, 503);
console.error = quiet; console.log('admin login tests passed');
