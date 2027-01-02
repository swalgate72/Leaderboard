// The dual-scorer check in cloudflare-worker.js. Run: node tests/dual-api.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { makeKV } from './kv-shim.mjs';
import { makeD1 } from './d1-shim.mjs';
const worker = (await import('../cloudflare-worker.js')).default, env = { GAMES: makeKV(), DB: makeD1() }, sha = s => createHash('sha256').update(s).digest('hex');
const org = { 'X-Organiser-Secret': 'organiser-secret-1' };
async function call(method, path, body, headers = {}) {
  const r = await worker.fetch(new Request('https://w.dev' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil: p => p });
  return { status: r.status, j: await r.json() };
}
const id = c => `P-${String(c).repeat(8)}`, [A, B, C, D, E] = 'abcde'.split('').map(id);
const tee = { name: 'White', par: Array(18).fill(4), si: Array.from({ length: 18 }, (_, i) => i + 1) }, course = { id: 'c1', name: 'Bearwood', tee };
const people = [[A, 'Ana'], [B, 'Ben'], [C, 'Cal'], [D, 'Dee'], [E, 'Eve']].map(([i, name]) => ({ id: i, name, hcp: 10 })), keys = { blue: 'k'.repeat(40), red: 'r'.repeat(40) };
const cup = { name: 'Cup', organiserHash: sha(org['X-Organiser-Secret']), settings: { game: 'ryder', pct: 100, dual: true }, players: people, rounds: [{ holes: 18, course, game: 'betterball', groups: [{ id: 'g1', players: [A, B, C, D] }] }],
  cup: { teams: { blue: { name: 'Blue', players: [A, B, E] }, red: { name: 'Red', players: [C, D] } }, hashes: { blue: sha(keys.blue), red: sha(keys.red) } } };
let code, r;
const make = async (t = cup) => { r = await call('POST', '/t', t); assert.equal(r.status, 201); code = r.j.code; };
const go = (m, path, body, h) => call(m, `/t/${code}${path}`, body, h), live = async () => (await go('GET', '')).j;
// A card as js/tournament.js sends it. list: the four gross scores on each hole; o: holes not checked by this scorer
const card = (list, { sent = false, o = [], start = 1, ids = [A, B, C, D] } = {}) => {
  const v = list.map(([a, b, c, d]) => Math.sign(Math.min(c, d) - Math.min(a, b)));
  return { units: [{ key: 'blue', ids: ids.slice(0, 2), v }, { key: 'red', ids: ids.slice(2), v: v.map(x => -x || 0) }], players: ids.map(i => ({ id: i, hcp: 10 })), thru: list.length, count: 18, ld: {}, ntp: {}, sent, state: { start, log: list.map((g, i) => ({ g, k: g.join('-'), ...(o.includes(i) ? { o: 0 } : {}) })) } };
};
const claim = (phone, who, x = {}, h) => go('POST', '/claim/1/g1', { scorer: phone, id: who, name: people.find(p => p.id === who)?.name ?? 'X', ...x }, h);
const put = (phone, who, list, x) => go('PUT', '/card/1/g1', { scorer: phone, id: who, name: 'n', card: card(list, x) });
const h1 = [4, 5, 5, 5], h2 = [4, 4, 4, 6], h2b = [4, 4, 5, 6], h3 = [5, 5, 4, 4];

assert.deepEqual((await call('GET', '/t/cup')).j, { ok: true, v: 2, club: 1, league: 1, leagueTable: 1, leagueOrder: 1, approve: 1, clubPlus: 1, courseLogos: 1, dual: true, dualVersion: 3, live: true, clubAdmin: 1, access: 1, societies: 1, fast: true });
// 1. Both agree: the hole locks, the board moves, both see it
await make(); assert.equal(r.status, 201); assert.equal((await live()).t.settings.dual, true);
r = await claim('pa', A); assert.equal(r.j.dual.side, 'a');
r = await claim('pb', B); assert.equal(r.j.code, 'taken', 'one scorer for a team');
r = await claim('pc', C); assert.equal(r.j.dual.side, 'b');
r = await put('pa', A, [h1]); assert.equal(r.j.dual.st[0], 'w', 'waiting for Red');
assert.equal((await live()).scores[1].g1.thru, 1, 'it counts straight away');
r = await put('pc', C, [h1]); assert.equal(r.j.dual.st[0], '2');
r = await go('POST', '/check/1/g1', { scorer: 'pa' }); assert.deepEqual([r.j.st[0], r.j.side], ['2', 'a']);
r = await live(); assert.deepEqual(r.scores[1].g1.units[0].v, [1]); assert.equal(r.scores[1].g1.dual.st[0], '2'); assert.equal(r.claims[1].g1.name, 'Ana and Cal'); assert.equal(r.seats[1].g1.a.id, A);
assert.equal(/"phone"|state|"hash/.test(JSON.stringify(r)), false, 'phones stay private');
// Locked: a later change is refused, and nothing is overwritten
r = await put('pa', A, [h3]); assert.equal(r.j.dual.a[0].k, '4-5-5-5'); assert.equal(r.j.dual.st[0], '2');

// 2 and 3. They differ, both entries are kept, then one is put right
await put('pa', A, [h1, h2]); r = await put('pc', C, [h1, h2b]);
assert.equal(r.j.dual.st.slice(0, 2), '2x'); assert.deepEqual([r.j.dual.a[1].k, r.j.dual.b[1].k], ['4-4-4-6', '4-4-5-6']);
r = await live(); assert.deepEqual(r.scores[1].g1.dual.x, { 1: { a: '4-4-4-6', b: '4-4-5-6' } }); assert.deepEqual(r.scores[1].g1.units[0].v, [1, 0], 'the entry that came first is shown');
r = await put('pc', C, [h1, h2]); assert.equal(r.j.dual.st.slice(0, 2), '22'); assert.equal((await live()).scores[1].g1.dual.x, undefined);

// 4. Nobody else can score, and the scorer can be changed part way through
r = await claim('pe', E); assert.equal(r.j.code, 'not_scorer', 'in the team but not in the match'); r = await put('pe', E, [h1]); assert.equal(r.status, 403);
r = await put('pb', B, [h3]); assert.equal(r.j.code, 'taken');
r = await go('POST', '/scorer/1/g1', { side: 'a', pick: B }); assert.equal(r.status, 401);
r = await go('POST', '/scorer/1/g1', { side: 'a', pick: B, key: keys.red }); assert.equal(r.status, 401, 'not the other captain');
r = await go('POST', '/scorer/1/g1', { side: 'a', pick: C, key: keys.blue }); assert.equal(r.status, 400, 'not in that team');
r = await go('POST', '/scorer/1/g1', { side: 'a', pick: B, key: keys.blue }); assert.deepEqual(r.j.seats[1].g1.a, { id: B, name: 'Ben', on: false, named: true });
r = await put('pa', A, [h1, h2, h3]); assert.equal(r.status, 403, 'the old scorer is out'); assert.match(r.j.error, /Ben is the scorer for Blue/);
r = await go('POST', '/check/1/g1', { scorer: 'pa' }); assert.equal(r.j.side, null);
r = await claim('pb', B); assert.equal(r.j.dual.side, 'a'); assert.equal(r.j.dual.a[1].k, '4-4-4-6', 'and carries on from there');
r = await put('pb', B, [h1, h2, h3]); assert.equal(r.j.dual.st.slice(0, 3), '22w');
r = await go('POST', '/scorer/1/g1', { side: 'a', pick: E }, org); r = await claim('pe', E); assert.equal(r.j.dual.side, 'a', 'a team-mate who is not playing can be chosen');
r = await claim('pe2', E); assert.deepEqual([r.j.code, r.j.self], ['taken', true]); r = await claim('pe2', E, { force: true }); assert.equal(r.j.dual.side, 'a', 'their other phone');
r = await claim('po', null, { side: 'a', force: true }); assert.equal(r.status, 403); r = await claim('po', null, { side: 'a', force: true }, org); assert.equal(r.j.dual.side, 'a', 'the organiser can always step in');

// 5. The organiser settles a hole, and it is on record
await put('pc', C, [h1, h2, [5, 5, 5, 4]]); assert.equal((await live()).scores[1].g1.dual.st[2], 'x');
r = await go('POST', '/fix/1/g1', { hole: 2, side: 'a' }); assert.equal(r.status, 401);
r = await go('POST', '/fix/1/g1', { hole: 2, side: 'b', name: 'Steve' }, org);
assert.deepEqual([r.j.scores[1].g1.dual.st[2], r.j.scores[1].g1.dual.fix[2].k, r.j.scores[1].g1.dual.fix[2].by, r.j.scores[1].g1.dual.fix[2].was], ['o', '5-5-5-4', 'Steve', { a: '5-5-4-4', b: '5-5-5-4' }]);
r = await put('po', null, [h1, h2, h3]); assert.equal(r.j.dual.st[2], 'o'); assert.equal(r.j.dual.a[2].k, '5-5-4-4', 'kept as entered');
r = await go('POST', '/fix/1/g1', { hole: 2, entry: { g: [6, 6, 5, 6], k: '6-6-5-6', u: [[-1, null, 0], [1, null, 0]] }, name: 'Steve' }, org);
assert.equal(r.j.scores[1].g1.units[0].v[2], -1, 'other scores altogether'); assert.equal(r.j.scores[1].g1.dual.fix[2].was.o, '5-5-5-4');
r = await go('POST', '/fix/1/g1', { hole: 9, side: 'a' }, org); assert.equal(r.status, 400);

// Closing keeps the card, with what was agreed and what was not
r = await go('PUT', '', { rounds: (await live()).t.rounds.map(x => ({ ...x, status: 'closed' })) }, org);
assert.equal(r.j.scores[1].g1.thru, 3); assert.equal(r.j.scores[1].g1.dual.st.slice(0, 3), '22o'); r = await put('pc', C, [h1]); assert.equal(r.j.code, 'closed');

// 6. Offline: whole cards arrive late, in any order
await make(); await claim('pa', A); await claim('pc', C);
await put('pa', A, [h1, h2, h3]); r = await put('pc', C, [h1, h2b, h3]); assert.equal(r.j.dual.st.slice(0, 3), '2x2');
await make(); r = await put('pa', A, [h1]); assert.equal(r.j.dual.side, 'a', 'a phone that started with no signal takes its place when it is back'); r = await put('pb', B, [h1]); assert.equal(r.j.code, 'taken');

// 8. One scorer only: never waits, and the second can check the earlier holes later
await make(); await claim('pc', C); r = await put('pc', C, [h1, h2, h3]); assert.equal(r.j.dual.st.slice(0, 3), '111');
r = await put('pc', C, [h1, h2b, h3]); assert.equal(r.j.dual.b[1].k, '4-4-5-6', 'and can put a slip right');
r = await claim('pa', A); assert.equal(r.j.dual.st.slice(0, 3), 'www'); assert.equal(r.j.dual.a && Object.keys(r.j.dual.a).length, 0);
r = await put('pa', A, [h1, h2b, h3], { o: [0, 1, 2] }); assert.equal(r.j.dual.st.slice(0, 3), 'www', 'seeing it is not confirming it');
r = await put('pa', A, [h1, h2, h3], { o: [2] }); assert.equal(r.j.dual.st.slice(0, 3), '2xw');
// The scorer finishes and the other never does: single-scored, nothing held up
r = await put('pc', C, [h1, h2, h3, h1], { sent: true }); assert.equal(r.j.dual.st.slice(0, 4), '2211'); assert.equal((await live()).scores[1].g1.sent, true);
await go('DELETE', '/claim/1/g1', { scorer: 'pa', wipe: true }); r = await live(); assert.equal(r.scores[1].g1.dual.st.slice(0, 4), '1111'); assert.equal(r.scores[1].g1.thru, 4);

// 7. Off: one scorer, as before. Switching either way loses nothing.
await make({ ...cup, settings: { ...cup.settings, dual: false } });
r = await claim('pa', A); assert.equal(r.j.dual, undefined); r = await claim('pc', C); assert.equal(r.j.code, 'taken'); r = await put('pa', A, [h1, h2]); assert.equal(r.j.dual, undefined);
r = await live(); assert.deepEqual([r.seats, r.scores[1].g1.dual], [undefined, undefined]); r = await go('POST', '/check/1/g1', { scorer: 'pa' }); assert.equal(r.j.code, 'not_dual');
r = await go('PUT', '', { settings: { ...cup.settings, dual: true } }, org); assert.equal(r.j.scores[1].g1.thru, 2); assert.equal(r.j.seats[1].g1.a.id, A); assert.equal(r.j.scores[1].g1.dual.st.slice(0, 3), 'pp-', 'scored without the check: not marked');
r = await claim('pc', C); assert.equal(r.j.dual.side, 'b'); r = await put('pc', C, [h1, h2b, h3]); assert.equal(r.j.dual.st.slice(0, 3), 'ppw', 'a second scorer is not asked about holes from before');
r = await go('PUT', '', { settings: { ...cup.settings, dual: false } }, org); assert.equal(r.j.scores[1].g1.thru, 3); assert.equal(r.j.scores[1].g1.dual, undefined);
r = await put('pa', A, [h1, h2, h3]); assert.equal(r.status, 200); r = await put('pc', C, [h1]); assert.equal(r.j.code, 'taken');

// Switching the check off and on changes only what comes after. Red's scorer is chosen and has not started
const flip = async dual => { r = await go('PUT', '', { settings: { ...cup.settings, dual } }, org); return r.j; }, st = (j, n = 4) => j.scores[1].g1.dual.st.slice(0, n);
await make(); await go('POST', '/scorer/1/g1', { side: 'b', pick: D }, org); await go('POST', '/scorer/1/g1', { side: 'a', pick: A }, org);
await claim('pa', A); await put('pa', A, [h1]); await flip(false); await put('pa', A, [h1, h2]);
r = await flip(true); assert.equal(st(r), '1p--', 'hole 1 stays single-scored, hole 2 stays unmarked'); assert.deepEqual(r.seats[1].g1, { a: { id: A, name: 'Ana', on: true, named: true }, b: { id: D, name: 'Dee', on: false, named: true } });
r = await claim('pc', C); assert.equal(r.j.code, 'not_scorer', 'the choice of Dee still counts');
r = await put('pa', A, [h1, h2, h3]); assert.equal(r.j.dual.st.slice(0, 4), '1p1-', 'checked again from here');
for (const on of [false, true, false, true]) r = await flip(on); assert.equal(st(r), '1p1-', 'nothing happened, so nothing changed');
// Dee joins. An entry for hole 2 that Dee's phone sends without having seen it is left out; one Dee chooses to make is not
r = await claim('pd', D); assert.equal(r.j.dual.a[1].off, 1); r = await put('pd', D, [h1, h2b, h3]); assert.equal(r.j.dual.st.slice(0, 3), '2p2');
r = await put('pa', A, [h1, h3, h3]); assert.equal(r.j.dual.st.slice(0, 3), '2p2', 'its own scorer can correct it, and it stays unmarked'); assert.equal(r.j.dual.a[1].k, '5-5-4-4');
const chose = card([h1, h2b, h3]); chose.state.log[1].c = 1; r = await go('PUT', '/card/1/g1', { scorer: 'pd', id: D, card: chose }); assert.equal(r.j.dual.st.slice(0, 3), '2x2');
// Every other state survives as well: agreed, different, put right by the organiser
await make(); await claim('pa', A); await claim('pc', C); await put('pa', A, [h1, h2, h2, h1]); await put('pc', C, [h1, h2b, h2b]); await go('POST', '/fix/1/g1', { hole: 2, side: 'b', name: 'Steve' }, org);
assert.equal(st(await live()), '2xow'); await flip(false); r = await flip(true); assert.equal(st(r), '2xow'); assert.equal(r.scores[1].g1.dual.fix[2].by, 'Steve'); assert.equal(r.seats[1].g1.b.on, true);
// While it is off the one scorer can change any of them, and what counts now is what was scored then
await flip(false); await put('pa', A, [h3, h2, h3, h1, h1]); r = await flip(true); assert.equal(st(r, 6), 'pxpwp-'); assert.deepEqual(r.scores[1].g1.units[0].v, [-1, 0, -1, 1, 1]);
r = await put('pc', C, [h1, h2b, h2b]); assert.equal(r.j.dual.st.slice(0, 6), 'pxpwp-', 'an old copy on the other phone changes nothing');
r = await go('POST', '/fix/1/g1', { hole: 2, side: 'a' }, org); assert.equal(st(r.j), 'pxow');
// Sent late: entered while the check was off, so it is not marked either
await make(); await claim('pa', A); const late = card([h1, h2]); late.state.log[0].f = 1; r = await go('PUT', '/card/1/g1', { scorer: 'pa', id: A, card: late }); assert.equal(r.j.dual.st.slice(0, 2), 'p1');
// Someone else took over while it was off, and a round cancelled while it was off is gone
await make(); await claim('pa', A); await put('pa', A, [h1]); await flip(false); await claim('pb', B, { force: true }); await put('pb', B, [h1, h2]); r = await flip(true); assert.equal(st(r), '1p--'); assert.equal(r.seats[1].g1.a.id, B); assert.equal(r.seats[1].g1.b, undefined);
await flip(false); await go('DELETE', '/claim/1/g1', { scorer: 'pb', wipe: true }); r = await flip(true); assert.equal(r.scores[1].g1, undefined); assert.equal(r.seats[1].g1.a.on, false);

// An ordinary group has no sides: any two of its players. The back nine, starting on hole 12
await make({ ...cup, cup: undefined, settings: { game: 'stableford', dual: true }, rounds: [{ holes: 'back9', course, groups: [{ id: 'g1', players: [A, B, C] }] }] });
const solo = (g, sent = false) => ({ units: [A, B, C].map((k, j) => ({ key: k, ids: [k], v: Array.from({ length: 9 }, (_, i) => (i === 2 ? 6 - g[j] : null)), g: Array.from({ length: 9 }, (_, i) => (i === 2 ? g[j] : null)) })), per: g.map(x => ({ gross: { 2: x }, pts: { 2: 6 - x } })), players: [A, B, C].map(i => ({ id: i, hcp: 9 })), sent, state: { start: 12, log: [{ g, k: g.join('-') }] } });
r = await claim('pb', B); assert.equal(r.j.dual.side, 'a'); r = await claim('pc', C); assert.equal(r.j.dual.side, 'b'); r = await claim('pa', A); assert.equal(r.j.code, 'taken');
await go('PUT', '/card/1/g1', { scorer: 'pb', card: solo([4, 5, 3]) }); r = await go('PUT', '/card/1/g1', { scorer: 'pc', card: solo([4, 5, 3]) }); assert.equal(r.j.dual.st, '--2------'); assert.equal(r.j.dual.start, 12);
r = (await live()).scores[1].g1; assert.deepEqual([r.units[2].v[2], r.units[2].g[2], r.players[2].pts, r.players[2].gross, r.thru], [3, 3, 3, 3, 1]);

// Singles go off as a four: one scorer a side for both matches in the tee group, and an odd match out on its own
const F = id('f'), all6 = [...people, { id: F, name: 'Fay', hcp: 10 }];
const singles = dual => ({ ...cup, settings: { ...cup.settings, dual }, players: all6, rounds: [{ holes: 18, course, game: 'singles', groups: [{ id: 'g1', players: [A, C] }, { id: 'g2', players: [B, D] }, { id: 'g3', players: [E, F] }] }],
  cup: { ...cup.cup, teams: { blue: { name: 'Blue', players: [A, B, E] }, red: { name: 'Red', players: [C, D, F] } } } });
const at = (gid, phone, who, x = {}, h) => go('POST', `/claim/1/${gid}`, { scorer: phone, id: who, name: 'n', ...x }, h);
const one = (list, ids) => ({ units: ids.map((i, s) => ({ key: i, ids: [i], v: list.map(([a, b]) => Math.sign(b - a) * (s ? -1 : 1)) })), players: ids.map(i => ({ id: i, hcp: 10 })), thru: list.length, count: 18, ld: {}, ntp: {}, sent: false, state: { start: 1, log: list.map(g => ({ g, k: g.join('-') })) } });
const put1 = (gid, phone, who, list, ids) => go('PUT', `/card/1/${gid}`, { scorer: phone, id: who, name: 'n', card: one(list, ids) });
await make(singles(true));
for (const g of ['g1', 'g2']) { r = await at(g, 'pa', A); assert.equal(r.j.dual.side, 'a', g); r = await at(g, 'pd', D); assert.equal(r.j.dual.side, 'b', g); }
await put1('g1', 'pa', A, [[4, 5]], [A, C]); await put1('g2', 'pa', A, [[4, 4]], [B, D]);
r = await put1('g1', 'pd', D, [[4, 5]], [A, C]); assert.equal(r.j.dual.st[0], '2'); r = await put1('g2', 'pd', D, [[4, 5]], [B, D]); assert.equal(r.j.dual.st[0], 'x', 'each match has its own holes');
r = await live(); assert.deepEqual([r.scores[1].g1.units[0].v, r.scores[1].g2.units[0].v], [[1], [0]]);
r = await at('g3', 'pa2', A); assert.equal(r.j.code, 'not_scorer', 'the next group is another four'); r = await at('g3', 'pe', E); assert.equal(r.j.dual.side, 'a');
r = await at('g1', 'pe3', E); assert.equal(r.j.code, 'not_scorer');
// The scorer chosen for one match has both
r = await go('POST', '/scorer/1/g2', { side: 'a', pick: B, key: keys.blue }); assert.deepEqual([r.j.seats[1].g1.a.id, r.j.seats[1].g2.a.id], [B, B]);
for (const g of ['g1', 'g2']) { r = await at(g, 'pb', B); assert.equal(r.j.dual.side, 'a'); }
r = await go('POST', '/scorer/1/g3', { side: 'a', pick: B, key: keys.blue }); assert.equal(r.j.seats[1].g1.a.id, B); assert.equal(r.j.seats[1].g3.a.id, B);
// Switched on while a player in match 1 scores both: they keep their own side in match 2 as well
await make(singles(false));
for (const g of ['g1', 'g2']) { r = await at(g, 'pc', C); assert.equal(r.status, 200); }
await put1('g2', 'pc', C, [[4, 5]], [B, D]);
r = await go('PUT', '', { settings: { ...cup.settings, dual: true } }, org); assert.equal(r.status, 200); assert.deepEqual([r.j.seats[1].g1.b.id, r.j.seats[1].g2.b.id], [C, C]);
console.log('dual api ok');
