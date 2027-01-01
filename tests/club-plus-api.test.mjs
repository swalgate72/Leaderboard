// Stableford cards, who may see the scores of a round being played, the result by email, and guests who claim their
// place in a Club Match. Run: node tests/club-plus-api.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { makeKV } from './kv-shim.mjs';
import { makeD1 } from './d1-shim.mjs';
const worker = (await import('../cloudflare-worker.js')).default, dir = new URL('../cloudflare/migrations/', import.meta.url), sha = s => createHash('sha256').update(s).digest('hex');
const mail = []; globalThis.fetch = async (url, o) => { assert.equal(String(url), 'https://api.resend.com/emails'); mail.push(JSON.parse(o.body)); return new Response('{}'); };
const env = { GAMES: makeKV(), DB: makeD1(...readdirSync(dir).sort().map(f => new URL(f, dir))), RESEND_API_KEY: 're_x', EMAIL_FROM: 'L <a@mail.example>', EMAIL_HASH_KEY: 'h' };
const org = { 'X-Organiser-Secret': 'organiser-secret-1' }, pid = n => `P-${String(n).padStart(8, 'x')}`, as = (...k) => ({ 'X-Cup-Keys': k.join(',') });
let ip = 1, code, r;
const raw = (method, path, body, headers = {}) => worker.fetch(new Request('https://w.dev' + path, { method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `10.0.${ip >> 8}.${ip++ & 255}`, ...headers }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil: p => p });
const call = async (...a) => { const x = await raw(...a); return { status: x.status, j: await x.json() }; }, go = (m, path = '', body = null, h = {}) => call(m, `/t/${code}${path}`, body, h);
const tee = { name: 'White', par: Array(18).fill(4), si: Array.from({ length: 18 }, (_, i) => i + 1) };
const make = async (settings = {}, rounds = ['stableford']) => { const x = await call('POST', '/t', { name: 'EB v Windlesham', organiser: 'Steve', organiserHash: sha(org['X-Organiser-Secret']), settings: { game: 'ryder', pct: 100, dual: false, ties: 'countback', ...settings }, players: [], seats: {}, rounds: rounds.map(game => ({ holes: 18, course: { id: 'c', name: 'East Berks', tee }, groups: [], game })), cup: { club: true, min: 2, teams: { blue: { name: 'East Berks', short: 'EB' }, red: { name: 'Windlesham', short: 'W' } } }, captains: {} }); assert.equal(x.status, 201, JSON.stringify(x.j)); code = x.j.code; };
const captain = async (k, h = {}) => { const inv = (await go('POST', `/invite/${k}`, { role: 'captain' }, org)).j.invite, x = (await call('POST', `/t/${inv}/accept`, { id: pid('c' + k), name: `Cap ${k}`, hcp: 5 }, h)).j; return [x.captain.key, x.player.key]; };
const invite = async (k, key) => (await go('POST', `/invite/${k}`, { key })).j.invite;
const roster = (key, rows) => go('POST', '/roster', { key, how: 'hand', rows }, as(key)), pick = (k, key, ids) => go('PUT', `/pick/1/${k}`, { key, ids: ids.map(pid), turn: 0 });
const card = (a, b) => ({ units: [{ key: 'blue', ids: [], v: a }, { key: 'red', ids: [], v: b }], players: [{ id: pid('h1'), hcp: 9, gross: 80, pts: 36 }, { id: pid('a1'), hcp: 12 }], thru: a.length, count: 18, sent: a.length === 18, state: { start: 1, log: a.map(() => ({ g: [4, 5] })) } });
const acct = async name => { const { data } = (await call('POST', '/api/players', { displayName: name, handicapIndex: 10 })).j; return { id: data.player.id, h: { Authorization: 'Bearer ' + data.deviceToken } }; };
assert.equal((await call('GET', '/t/cup')).j.clubPlus, 1);

// ── Who sees the scores of a round being played, at every level ──
let blue, red, mate, other;
for (const dual of [false, true]) for (const see of ['org', 'captain', 'scorer', 'player']) {
  await make({ see, dual }, ['stableford', 'singles']); [blue] = await captain('blue'); [red] = await captain('red');
  await roster(blue, [{ id: pid('h1'), name: 'Hal One', hcp: 9 }, { id: pid('h2'), name: 'Hal Two', hcp: 9 }]); await roster(red, [{ id: pid('a1'), name: 'Ann One', hcp: 12 }, { id: pid('a2'), name: 'Ann Two', hcp: 12 }]);
  const join = async (k, key, name) => (await call('POST', `/t/${await invite(k, key)}/accept`, { id: pid(name.replace(' ', '').toLowerCase()), name })).j.player;
  const scorer = await join('blue', blue, 'Hal One'), help = await join('red', red, 'Ann Two'); mate = await join('blue', blue, 'Hal Two');
  await go('POST', '/assist', { key: red, id: pid('a2'), on: true }, as(red));
  await pick('blue', blue, ['h1', 'h2']); await pick('red', red, ['a1', 'a2']);
  r = await go('POST', '/claim/1/g1', { scorer: 'phone1', name: 'Hal One', id: pid('h1') }, as(scorer.key)); assert.equal(r.status, 200, JSON.stringify(r.j));
  assert.equal((await go('PUT', '/card/1/g1', { scorer: 'phone1', name: 'Hal One', id: pid('h1'), card: card([2, 3], [1, 2]) }, as(scorer.key))).status, 200);
  const sees = async h => { const x = (await go('GET', '', null, h)).j, c = x.scores[1]?.g1; assert.equal(!!x.hidden, !c, 'either the scores or a note that they are kept back'); assert.ok(!x.hidden || !JSON.stringify(x).includes('"gross"')); return !!c; };
  const at = ['org', 'captain', 'scorer', 'player'].indexOf(see), got = []; for (const h of [org, as(blue), as(help.key), as(scorer.key), as(mate.key), {}]) got.push(await sees(h));
  assert.deepEqual(got, [true, at >= 1, at >= 1, at >= 2, at >= 3, at >= 3], `${see}, dual ${dual}: organiser, captain, assistant, scorer, player, link`);
  // Nor by any other way in
  assert.equal((await go('GET', '/card/1/g1', null, as(mate.key))).status, at >= 3 ? 200 : 403); assert.equal((await go('GET', '/card/1/g1')).status, at >= 3 ? 200 : 403);
  r = await go('GET', '/sheet', null, as(mate.key)); assert.equal(!!r.j.scores[1]?.g1, at >= 3); assert.equal((await go('GET', '/sheet', null, org)).j.scores[1].g1.state.log.length, 2);
  const news = (await go('GET', '/live?rev=0&once=1')).j; assert.equal(JSON.stringify(news).includes('"units"'), false);
  r = await go('GET', '/live?rev=1&once=1'); if (at < 3) assert.ok(!r.j.cards, 'news says only that something changed');
  if (!dual && at < 3) { r = await go('POST', '/claim/1/g1', { scorer: 'sneak', name: 'x', force: true }); assert.equal(r.j.code, 'not_scorer', 'taking over is no way to see a card'); r = await go('POST', '/claim/1/g1', { scorer: 'phone9', name: 'Hal One', id: pid('h1'), force: true }, as(scorer.key)); assert.equal(r.j.card.units[0].v.length, 2, 'whoever does take over carries on from there'); }
  // An older app saves the settings without knowing of this one
  const t = (await go('GET', '', null, org)).j.t, { see: _s, ...rest } = t.settings; r = await go('PUT', '', { view: 'org', settings: rest }, org); assert.equal(r.j.t.settings.see, see === 'player' ? undefined : see);
  // Closed: everyone
  await go('PUT', '', { view: 'org', rounds: t.rounds.map((x, i) => (i ? x : { ...x, status: 'closed', closedAt: 1 })) }, org); assert.ok((await go('GET')).j.scores[1].g1, 'everyone, though round 2 is still to come');
  // And back to everyone when the organiser says so
  r = await go('PUT', '', { view: 'org', settings: { ...rest, see: 'player' } }, org); assert.equal(r.j.t.settings.see, undefined);
}

// ── The result by email ──────────────────────────────────────────
const files = { pdf: Buffer.from('%PDF-1.4 test').toString('base64'), xlsx: Buffer.from([0x50, 0x4b, 3, 4, 1, 2]).toString('base64') }, pinIn = m => /code is (\S+)/.exec(m.text)[1];
await make(); [blue] = await captain('blue'); [red] = await captain('red'); mail.length = 0;
const address = async (email, h, b = {}) => { const a = await go('POST', '/mail', { email, ...b }, h); assert.equal(a.j.asked, true, JSON.stringify(a.j)); return go('POST', '/mail', { pin: pinIn(mail.at(-1)), ...b }, h); };
assert.equal((await go('POST', '/mail', { email: 'x@example.com' })).status, 401); assert.equal((await go('POST', '/mail', { email: 'nope' }, org)).status, 400);
r = await go('POST', '/mail', { email: 'steve@example.com' }, org); assert.equal((await go('POST', '/mail', { pin: 'AAAAAA' }, org)).j.code, 'pin_bad');
r = await go('POST', '/mail', { pin: pinIn(mail.at(-1)) }, org); const proof = r.j.proof; assert.deepEqual(r.j.live.mail.list.map(x => [x.who, x.ok]), [['org', true]]); assert.ok(!JSON.stringify(r.j).includes('steve@example.com'), 'only a hint is ever shown');
r = await address('red@example.com', as(red), { key: red }); assert.deepEqual(r.j.live.mail.list.map(x => x.who), ['red'], 'a captain sees only their own'); assert.equal((await go('GET')).j.mail, undefined);
await go('POST', '/mail', { email: 'unproved@example.com', key: blue }, as(blue));
assert.equal((await go('POST', '/result', files, org)).j.code, 'not_over');
const t0 = (await go('GET', '', null, org)).j.t; await go('PUT', '', { view: 'org', status: 'finished', rounds: t0.rounds.map(x => ({ ...x, status: 'closed' })) }, org);
assert.equal((await go('POST', '/result', { ...files, pdf: Buffer.from('<html>').toString('base64') }, org)).status, 400); assert.equal((await go('POST', '/result', files)).status, 401); mail.length = 0;
r = await go('POST', '/result', { ...files, auto: true }, org); assert.equal(r.j.sent, 2); assert.deepEqual(mail.map(m => m.to[0]).sort(), ['red@example.com', 'steve@example.com'], 'each alone, and never an address nobody confirmed');
assert.deepEqual(mail[0].attachments.map(a => [a.filename, a.content]), [['EB v Windlesham.pdf', files.pdf], ['EB v Windlesham.xlsx', files.xlsx]]); assert.match(mail[0].subject, /Result: EB v Windlesham/);
assert.equal((await go('POST', '/result', { ...files, auto: true }, org)).j.already, true, 'by itself only once'); assert.equal((await go('POST', '/result', files, org)).j.sent, 2);
mail.length = 0; assert.equal((await go('POST', '/result', { ...files, key: red }, as(red))).j.sent, 1); assert.equal(mail[0].to[0], 'red@example.com');
const s1 = (await go('GET', '', null, org)).j; assert.ok(s1.mail.sent > 0); await go('PUT', '', { view: 'org', settings: { ...s1.t.settings, mailCaps: false } }, org); mail.length = 0; await go('POST', '/result', files, org); assert.deepEqual(mail.map(m => m.to[0]), ['steve@example.com']);
assert.equal((await go('DELETE', '/mail', { key: red }, as(red))).j.live.mail.list.length, 0);
// The next match: this phone has shown that the address is theirs
await make(); mail.length = 0; r = await go('POST', '/mail', { email: 'steve@example.com', proof }, org); assert.deepEqual([r.j.ok, mail.length], [true, 0]); r = await go('POST', '/mail', { email: 'else@example.com', proof }, org); assert.equal(r.j.asked, true);

// ── Approving a round: the organiser, both captains and their assistants, and nobody else ──
for (const dual of [false, true]) {
  await make({ dual }, ['singles', 'singles']); [blue] = await captain('blue'); [red] = await captain('red');
  await roster(blue, [{ id: pid('h1'), name: 'Hal One', hcp: 9 }, { id: pid('h2'), name: 'Hal Two', hcp: 9 }]); await roster(red, [{ id: pid('a1'), name: 'Ann One', hcp: 12 }, { id: pid('a2'), name: 'Ann Two', hcp: 12 }]);
  const join = async (k, key, name) => (await call('POST', `/t/${await invite(k, key)}/accept`, { id: pid(name.replace(' ', '').toLowerCase()), name })).j.player, scorer = await join('blue', blue, 'Hal One'), help = await join('red', red, 'Ann Two');
  await pick('blue', blue, ['h1', 'h2']); await pick('red', red, ['a1', 'a2']);
  const approve = (key, round = 1, h = as(key)) => go('POST', '/approve', { key, round }, h), who2 = { players: [{ id: pid('h2'), hcp: 9 }, { id: pid('a2'), hcp: 12 }] }, put = (g, c) => go('PUT', `/card/1/${g}`, { scorer: 'ph' + g, name: 'Hal One', id: pid('h1'), card: g === 'g2' ? { ...c, ...who2 } : c }, as(scorer.key));
  for (const g of ['g1', 'g2']) assert.equal((await go('POST', `/claim/1/${g}`, { scorer: 'ph' + g, name: 'Hal One', id: pid('h1') }, as(scorer.key))).status, 200);
  const won = { ...card(Array(10).fill(1), Array(10).fill(0)), sent: true };   // 10&8
  assert.equal((await put('g1', won)).status, 200);
  for (const key of [scorer.key, help.key, undefined, 'x'.repeat(40)]) assert.equal((await approve(key)).status, 401, 'not a player, a scorer or a stranger');
  await go('POST', '/assist', { key: red, id: pid('a2'), on: true }, as(red));
  r = await approve(help.key); assert.deepEqual([r.status, r.j.code], [409, 'not_in'], 'not while a match is out'); assert.match(r.j.error ?? JSON.stringify(r.j), /Match 2 is not in/);
  r = await put('g2', { ...card([1, 0, 1], [0, 1, 0]), sent: true }); assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal((await approve(help.key)).j.code, 'not_in', 'sent is not enough, it has to be over');
  r = await put('g2', { ...card(Array(18).fill(0), Array(18).fill(0)), sent: true }); assert.equal(r.status, 200, JSON.stringify(r.j)); assert.equal((await approve(help.key, 2)).status, 409, 'the rounds go in order');
  const t = (await go('GET', '', null, org)).j.t; await go('PUT', '', { view: 'org', settings: { ...t.settings, see: 'org' } }, org); assert.equal((await approve(help.key)).j.code, 'hidden'); await go('PUT', '', { view: 'org', settings: { ...t.settings, see: 'player' } }, org);
  r = await approve(help.key); assert.equal(r.status, 200, JSON.stringify(r.j)); assert.deepEqual(r.j.live.t.rounds.map(x => x.status), ['closed', 'open']); assert.ok(r.j.live.t.status !== 'finished' && r.j.live.scores[1].g1 && r.j.live.view.asst);
  assert.deepEqual([r.j.live.log.at(-1).kind, r.j.live.log.at(-1).by], ['close', 'Ann Two']); assert.equal((await approve(blue)).status, 200, 'twice is the same as once');
  assert.notEqual((await put('g1', card([0], [0]))).status, 200, 'the scores are locked');
  // The last round finishes the match, and the phone that approved it sends the files to everyone who asked
  mail.length = 0; await address('steve@example.com', org); await address('help@example.com', as(help.key), { key: help.key });
  for (const [k, key, ids] of [['blue', blue, ['h1', 'h2']], ['red', red, ['a1', 'a2']]]) await go('PUT', `/pick/2/${k}`, { key, ids: ids.map(pid), turn: 0 });
  const t2 = (await go('GET', '', null, org)).j.t; await go('PUT', '', { view: 'org', rounds: t2.rounds.map(x => (x.n === 2 ? { ...x, groups: x.groups.map(g => ({ ...g, award: { to: 'half', note: 'Rain' } })) } : x)) }, org);
  mail.length = 0; r = await approve(blue, 2); assert.equal(r.j.live.t.status, 'finished', JSON.stringify(r.j.code)); assert.equal((await go('POST', '/result', { ...files, auto: true, key: blue }, as(blue))).j.sent, 2);
  assert.deepEqual(mail.map(m => m.to[0]).sort(), ['help@example.com', 'steve@example.com'], 'the organiser and an assistant who gave an address');
  assert.equal((await go('POST', '/result', { ...files, auto: true }, org)).j.already, true, 'once, whoever’s phone it was');
}

// ── The other captain adds guests, and they claim their places ───
await make(); [red] = await captain('red'); [blue] = await captain('blue');
r = await roster(red, [{ id: pid('g1'), name: 'Guy Guest', hcp: 11 }, { id: pid('g2'), name: 'Cleo Card', hcp: 12, cdh: '1012345678' }, { id: pid('g3'), name: 'Mel Mail', hcp: 13, email: 'Mel@Example.com' }, { id: pid('g4'), name: 'Mia Later', hcp: 14, email: 'mia@example.com' }]);
assert.equal(r.status, 200); assert.equal(r.j.live.players.find(p => p.id === pid('g3')).mail, true); assert.ok(!JSON.stringify(r.j).toLowerCase().includes('mel@example'));
assert.equal((await roster(red, [{ id: pid('zz'), name: 'Cap blue', hcp: 1 }])).j.refused.length, 1, 'only their own team'); assert.equal(JSON.stringify((await go('GET', '', null, as(blue))).j).includes('Guy Guest'), false);
const inv = await invite('red', red), look = (await call('GET', `/t/${inv}`)).j.invite; assert.deepEqual(look.waiting.map(p => p.name).sort(), ['Cleo Card', 'Guy Guest', 'Mel Mail', 'Mia Later']);
const binv = await invite('blue', blue); assert.deepEqual((await call('GET', `/t/${binv}`)).j.invite.waiting, []); assert.equal((await go('GET')).j.waiting, undefined);
const accept = async (body, h = {}, i = inv) => (await call('POST', `/t/${i}/accept`, { id: pid(`n${ip}`), ...body }, h)).j;
assert.equal((await accept({ name: 'Gary G', claim: pid('g1') }, {}, binv)).player.id === pid('g1'), false, 'not with the other team’s invite');
assert.equal((await accept({ name: 'Guy G', claim: pid('g1') })).player.id, pid('g1')); assert.notEqual((await accept({ name: 'Second G', claim: pid('g1') })).player.id, pid('g1'), 'a place is claimed once');
assert.equal((await accept({ name: 'C Card', cdh: '1012 345679' })).code, 'no_cdh'); assert.equal((await accept({ name: 'C Card', cdh: '1012 345678' })).player.id, pid('g2'));
const confirmed = async (who, email) => { const h = (await import('node:crypto')).createHmac('sha256', 'h').update('lb-email:' + email).digest('hex'); await env.DB.prepare('INSERT INTO recovery_emails (player_id, email_hash, hint, created_at, verified_at) VALUES (?, ?, ?, ?, ?)').bind(who.id, h, 'm', 'x', 'x').run(); return h; };
const mel = await acct('Melanie'), stored = await env.DB.prepare('SELECT mail FROM club_guest WHERE id = ?').bind(pid('g3')).first(); assert.equal(await confirmed(mel, 'mel@example.com'), stored.mail, 'kept only as the same fingerprint a recovery email has');
assert.equal((await accept({ name: 'Melanie' }, mel.h)).player.id, pid('g3'));
// Or without any invite: the match finds them
const mia = await acct('Mia'); r = await call('GET', '/t/mine', null, mia.h); assert.equal((r.j.plays ?? r.j.players ?? []).length, 0); await confirmed(mia, 'mia@example.com');
r = await call('GET', '/t/mine', null, mia.h); assert.ok(JSON.stringify(r.j).includes(code), JSON.stringify(r.j));
r = await go('GET', '', null, as(red)); assert.ok([1, 2, 3].every(i => r.j.joined.includes(pid('g' + i)))); assert.equal(r.j.players.filter(p => p.name === 'Mel Mail').length, 1, 'the place they had, not a second one');
// Everything goes with the match
await go('DELETE', '', null, org); console.log('club plus api ok');
