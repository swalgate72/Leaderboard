// Society Admin on the server: societies made in Course Admin, their own sign-in, no way to a course, members who get the
// society's access in the app, competitions, and the lists of who did what. Run: node tests/society-admin.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { makeKV } from './kv-shim.mjs';
import { makeD1 } from './d1-shim.mjs';
import { signedIn } from './admin-session.mjs';
const worker = (await import('../cloudflare-worker.js')).default, dir = new URL('../cloudflare/migrations/', import.meta.url);
const env = { GAMES: makeKV(), COURSE_LIBRARY: makeKV(), DB: makeD1(...readdirSync(dir).sort().map(f => new URL(f, dir))), EMAIL_HASH_KEY: 'h', RESEND_API_KEY: 're_x', EMAIL_FROM: 'a@mail.example', COURSE_ALERT_EMAIL: 'boss@example.com' };
const mail = []; let mailOk = true; globalThis.fetch = async (url, o) => { mail.push(JSON.parse(o.body)); return new Response('{}', { status: mailOk ? 200 : 500 }); };
let wait = [], ip = 1;
const call = async (method, path, body, headers = {}) => {
  const r = await worker.fetch(new Request('https://w.dev' + path, { method, headers: { 'Content-Type': 'application/json', 'X-Vercel-Forwarded-For': `10.0.${ip >> 8}.${ip++ & 255}`, 'CF-Connecting-IP': '9.9.9.9', ...headers }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil: p => wait.push(p) });
  await Promise.all(wait); wait = []; const j = await r.json(); return { status: r.status, d: j.data ?? j, e: j.error, r };
};
const admin = await signedIn(env), X = { 'X-Club-Request': '1' }, PASS = 'correct horse battery', A = (m, p, b) => call(m, '/admin-api' + p, b, admin), S = (m, id, p = '', b) => call(m, `/club-api/clubs/${id}${p}`, b, { ...admin, ...X, 'X-Club-Support': '1' });
const par = Array(18).fill(4), tee = { name: 'White', color: null, par, si: par.map((_, i) => i + 1), yards: Array(18).fill(380), courseRating: 71.2, slopeRating: 125 };
const card = { id: 'c_ab', name: 'East Berkshire Golf Club', tees: [tee], status: 'approved', version: 1, approvedAt: '2026-12-01T00:00:00.000Z' }; await env.COURSE_LIBRARY.put('course:approved:c_ab', JSON.stringify(card));
let r;

// ── A database from before societies is brought up to date, with its clubs as they were ──
const club = (await A('POST', '/clubs/open', { courseId: 'c_ab' })).d; await S('POST', club.id, '/members', { name: 'Old Member', hcp: 9 });
for (const q of ['DROP INDEX idx_ca_members_email', 'ALTER TABLE ca_members DROP COLUMN email_hash', 'ALTER TABLE ca_clubs DROP COLUMN kind', `UPDATE ca_meta SET v = '1'`]) await env.DB.prepare(q).run();
const plain = env.DB; env.DB = { prepare: q => plain.prepare(q), batch: q => plain.batch(q) };   // as a new copy of the Worker would find it
assert.deepEqual([(await S('GET', club.id)).d.club.kind, (await S('GET', club.id, '/members')).d.members[0].name], ['club', 'Old Member']);
env.DB = { prepare: q => plain.prepare(q), batch: q => plain.batch(q) }; await env.DB.prepare(`UPDATE ca_meta SET v = '1'`).run(); assert.equal((await S('GET', club.id)).status, 200, 'and again, if an older Worker ran in between');

// ── Made in Course Admin ─────────────────────────────────────────
assert.equal((await call('GET', '/t/cup')).d.societies, 1); assert.equal((await call('GET', '/admin-api/societies')).status, 401); assert.equal((await call('POST', '/admin-api/societies', { name: 'X' }, { 'X-Admin-Request': '1' })).status, 401);
const sue = { name: 'Sue Sec', title: 'Secretary', email: 'Sue@Soc.example' };
assert.equal((await A('POST', '/societies', { name: '', admin: sue })).status, 422); assert.equal((await A('POST', '/societies', { name: 'Reading Vets', admin: { name: 'Sue', email: 'no' } })).status, 422); assert.deepEqual((await A('GET', '/societies')).d.societies, [], 'nothing half made');
r = await A('POST', '/societies', { name: 'Reading Vets', may: ['tournament', 'league', 'nonsense'], admin: sue }); assert.equal(r.d.invited, true, JSON.stringify(r.e)); const V = r.d.club.id;
assert.deepEqual([mail.at(-1).to, mail.at(-1).subject], [['sue@soc.example'], 'Your Society Admin sign-in for Reading Vets']); assert.match(mail.at(-1).text, /ldrbd\.app\/society#join=/); const join = /#join=([\w-]+)/.exec(mail.at(-1).text)[1];
assert.equal((await A('POST', '/societies', { name: 'reading vets', admin: sue })).e.code, 'name_taken');
mailOk = false; r = await A('POST', '/societies', { name: 'Other Society', admin: { name: 'Oz', email: 'oz@soc.example' } }); mailOk = true; assert.equal(r.d.invited, false); const O = r.d.club.id;
r = (await A('GET', '/societies')).d.societies; assert.deepEqual(r.map(s => [s.name, s.status, s.members, s.admins.length, s.access]), [['Other Society', 'invited', 0, 1, []], ['Reading Vets', 'invited', 0, 1, ['tournament', 'league']]]);
assert.ok(!(await A('GET', '/clubs')).d.clubs.some(c => c.id === V), 'not among the golf clubs');
assert.equal((await A('PUT', `/societies/${club.id}/access`, { kind: 'league', on: true })).status, 404); assert.equal((await A('POST', `/societies/${club.id}/invite`, sue)).status, 404, 'a golf club is not a society');

// ── Signing in, always with an emailed code ──────────────────────
const signIn = async email => { const l = await call('POST', '/club-api/auth/login', { email, password: PASS, society: true }, X); assert.equal(l.r.headers.get('Set-Cookie'), null); assert.match(mail.at(-1).subject, /is your Society Admin code$/); const c = await call('POST', '/club-api/auth/code', { login: l.d.login, code: /^(\d{6})/.exec(mail.at(-1).subject)[1] }, X), Cookie = c.r.headers.get('Set-Cookie').split(';')[0]; return Object.assign((m, id, p = '', b) => call(m, `/club-api/clubs/${id}${p}`, b, { Cookie, ...X }), { clubs: c.d.clubs }); };
assert.equal((await call('POST', '/club-api/auth/password', { token: join, password: PASS }, X)).status, 200); const Sue = await signIn('sue@soc.example'); assert.deepEqual(Sue.clubs.map(c => [c.id, c.kind]), [[V, 'society']]);
r = await Sue('GET', V); assert.deepEqual([r.d.club.kind, r.d.courses, r.d.access, r.d.me.perms], ['society', [], { on: false, may: ['tournament', 'league'] }, ['comps', 'results', 'members', 'staff', 'brand', 'reports']]);
await call('POST', '/club-api/auth/forgot', { email: 'sue@soc.example', society: true }, X); assert.match(mail.at(-1).text, /ldrbd\.app\/society#reset=/);

// ── No way to a course, for the society or for Steve in it ───────
for (const who of [Sue, S]) for (const [m, p, b] of [['GET', '/courses'], ['POST', '/courses', { courseId: 'c_ab' }], ['PUT', '/courses/c_ab', { course: card }], ['GET', '/courses/c_ab/history'], ['POST', '/courses/c_ab/restore', { id: 1 }], ['POST', '/courses/c_ab/logo', { data: 'x' }], ['DELETE', '/courses/c_ab']]) assert.equal((await who(m, V, p, b)).status, 404, `${m} ${p}`);
const png = 'data:image/png;base64,' + Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), Buffer.from('v')]).toString('base64');
r = await Sue('PUT', V, '/brand/crest', { data: png }); assert.match(r.d.crest, /^\w{12}$/); await Sue('PATCH', V, '/brand', { colour: '#14532d', sponsor: 'Pro Shop' }); assert.deepEqual(JSON.parse(await env.COURSE_LIBRARY.get('course:approved:c_ab')), card, 'the library is as it was');
r = await Sue('POST', V, '/staff', { name: 'Cap', title: 'Captain of the Thursday lot', email: 'cap@soc.example', perms: ['comps', 'course'] }); const cap = (await Sue('GET', V, '/staff')).d.staff.find(s => s.id === r.d.id); assert.deepEqual([cap.perms, cap.title], [['comps'], 'Captain of the Thursday lot'], 'nobody can be given courses');
await call('POST', '/club-api/auth/password', { token: /#join=([\w-]+)/.exec(mail.at(-1).text)[1], password: PASS }, X); const Cap = await signIn('cap@soc.example'); assert.equal((await Cap('POST', V, '/members', { name: 'No', hcp: 1 })).status, 403);
for (const p of ['', '/members', '/staff', '/comps', '/reports', '/activity']) { assert.equal((await Sue('GET', O, p)).status, 404); assert.equal((await Sue('GET', club.id, p)).status, 404); }

// ── Members, and the society's access in the app ─────────────────
const player = async (name, email, confirm = true) => { const p = (await call('POST', '/api/players', { displayName: name, handicapIndex: 12 })).d; const h = { Authorization: 'Bearer ' + p.deviceToken }; if (email) { await call('POST', '/api/me/recovery-email', { email }, h); if (confirm) assert.ok((await call('POST', '/api/recovery-email/verify', { token: /#verify-email=([\w-]+)/.exec(mail.at(-1).text)[1] })).status < 300); } return { id: p.player.id, h }; };
const al = await player('Al Ace', 'al@x.example'), bo = await player('Bo Birdie'), cy = await player('Cy Chip', 'cy@x.example', false), may = async p => (await call('GET', '/t/access', null, p.h)).d.may;
const rows = [{ name: 'Al Ace', hcp: 1.2, email: 'AL@x.example' }, { name: 'Bo Birdie', hcp: 10 }, { name: 'Cy Chip', hcp: 20, email: 'cy@x.example' }], up = async list => { const x = await Sue('POST', V, '/members/import', { rows: list }); return Sue('POST', V, '/members/import', { rows: list, apply: true, rev: x.d.rev, sure: true }); };
r = await Sue('POST', V, '/members/import', { rows }); assert.deepEqual([r.d.counts.new, await may(al)], [3, []], 'a preview gives nobody anything');
await up(rows); assert.deepEqual([await may(al), await may(bo)], [['tournament', 'league'], []], 'the same name is not enough'); assert.deepEqual(await may(cy), [], 'nor an address that was never confirmed');
assert.ok(!JSON.stringify((await Sue('GET', V, '/members')).d).includes('hash') && !/linked/.test(JSON.stringify((await Sue('GET', V)).d)), 'a society is not told who has an account');
r = (await A('GET', '/societies')).d.societies.find(s => s.id === V); assert.deepEqual([r.members, r.linked, r.status], [3, 1, 'active']); assert.ok(r.lastAt);
r = (await A('GET', '/players?ticked=1')).d; assert.deepEqual([r.ticked, r.list.map(p => [p.name, p.access.map(a => [a.kind, a.source, a.from])])], [1, [['Al Ace', [['league', 'society', 'Reading Vets'], ['tournament', 'society', 'Reading Vets']]]]]);
await A('PUT', `/societies/${V}/access`, { kind: 'league', on: false }); assert.deepEqual(await may(al), ['tournament']); await A('PUT', `/societies/${V}/access`, { kind: 'league', on: true });
await up(rows.slice(1)); assert.deepEqual(await may(al), [], 'inactive ends it'); await up(rows); assert.deepEqual(await may(al), ['tournament', 'league'], 'and active again brings it back');
const id = (await Sue('GET', V, '/members')).d.members.find(m => m.name === 'Al Ace').id; await Sue('PATCH', V, `/members/${id}`, { email: 'new@x.example' }); assert.deepEqual(await may(al), []); await Sue('PATCH', V, `/members/${id}`, { email: 'al@x.example' }); assert.deepEqual(await may(al), ['tournament', 'league']);
await Sue('PATCH', V, `/members/${id}`, { hcp: 2 }); assert.deepEqual(await may(al), ['tournament', 'league'], 'a new index leaves it');
// A golf club's members get nothing from their club
await S('POST', club.id, '/members', { name: 'Bo Birdie', hcp: 10, email: 'bo@x.example' }); assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM ca_members WHERE club_id = ? AND email_hash IS NOT NULL').bind(club.id).first()).n, 0);

// ── Competitions: made and closed here, within the society's access ──
const hash = createHash('sha256').update('s').digest('hex'), P = n => `P-xxxxxxx${n}`, round = { holes: 18, date: '2027-01-09', course: { id: 'c', name: 'EB', tee }, groups: [{ id: 'g1', players: [P('a'), P('b')] }] };
const comp = { name: 'January Medal', settings: { game: 'stroke', pct: 95 }, organiserHash: hash, rounds: [round], players: [{ id: P('a'), name: 'Al Ace', hcp: 1 }, { id: P('b'), name: 'Bo Birdie', hcp: 10 }] };
const match = { name: 'Vets v Wind', settings: { game: 'ryder', pct: 100 }, organiserHash: hash, players: [], seats: {}, rounds: [{ holes: 18, course: round.course, groups: [], game: 'betterball' }], cup: { club: true, min: 2, teams: { blue: { name: 'Vets', short: 'V' }, red: { name: 'Wind', short: 'W' } } } };
const season = { name: 'Society League', organiserHash: hash, clubs: [{ id: 'c1', name: 'Vets' }, { id: 'c2', name: 'Wind' }], fixtures: [{ id: 'f1', home: 'c1', away: 'c2' }] };
r = await Sue('POST', V, '/t', match); assert.equal(r.status, 201, 'nothing is held back until the rule is on'); await A('PUT', '/players/rule', { on: true });
r = await Cap('POST', V, '/t', comp); assert.equal(r.status, 201, JSON.stringify(r.d)); const code = r.d.code; assert.equal((await call('GET', `/t/${code}`)).d.t.organiser, 'Reading Vets');
r = await Sue('POST', V, '/t', match); assert.deepEqual([r.status, r.d.code], [403, 'no_access'], JSON.stringify(r.d)); assert.match(r.d.error, /Your society/);
r = await Sue('POST', V, '/t/league', season); assert.equal(r.status, 201, JSON.stringify(r.d)); const league = r.d.code;
assert.equal((await Sue('POST', V, '/t', { ...match, inLeague: { code: league, secret: 'x' } })).status, 201, 'a match in its own league'); assert.equal((await Sue('POST', V, '/t', { ...match, inLeague: { code: 'ZZZZZZ', secret: 'x' } })).status, 403);
assert.equal((await S('POST', O, '/t', comp)).status, 403); assert.equal((await S('POST', club.id, '/t', match)).status, 201, 'golf clubs are as before');
assert.equal((await call('POST', '/t', comp, al.h)).status, 201, 'a member, from the app'); assert.equal((await call('POST', '/t', comp, bo.h)).status, 403);
const close = { rounds: [{ ...round, status: 'closed', closedAt: 1 }], status: 'finished' }; assert.equal((await Cap('PUT', V, `/t/${code}`, close)).status, 403); assert.equal((await Sue('PUT', V, `/t/${code}`, close)).d.t.status, 'finished');
assert.equal((await Sue('PUT', V, `/t/${league}/result/f1`, { fixture: { home: 'c1', away: 'c2', result: { home: 4, away: 2 } } })).d.league.fixtures[0].result.home, 4);
assert.deepEqual((await Sue('GET', V, '/reports')).d.rounds.map(x => x.code), [code]);

// ── Written down in both lists ───────────────────────────────────
await S('GET', V); await A('POST', `/societies/${V}/invite`, { name: 'Ned', email: 'ned@soc.example' });
const act = (await Sue('GET', V, '/activity')).d.entries; for (const a of ['Set up this society', 'Opened by Leaderboard support', 'Changed what the society may start', 'Uploaded the members list', 'Made a competition', 'Changed the society’s logo', 'Signed in']) assert.ok(act.some(x => x.action === a), a);
assert.ok(!JSON.stringify(act).includes('boss@example.com')); const log = (await A('GET', '/account/audit')).d.entries.map(e => `${e.action}|${e.target}`);
for (const l of ['Created a society|Reading Vets', 'Changed a society’s access|Reading Vets: League Admin off', 'Society Admin: Opened by Leaderboard support|Reading Vets']) assert.ok(log.includes(l), `${l}\n${log.join('\n')}`);
assert.ok(log.some(l => /^Society Admin: Added someone to the staff\|Reading Vets: Ned/.test(l)));
console.log('society admin: all passed');
