// Tournament order, countback, groups and starting holes (js/standings.js).
// Run: node tests/standings.test.mjs
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve: (s, c, next) => next(s.replace(/\?v=.*$/, ''), c) }); // one copy of each module
const S = await import('../js/standings.js');
const { gameById } = await import('../js/formats.js');
const { gameDefaults, roundPlan } = await import('../js/setup.js');
const E = await import('../scoring.js');
const { boardModel } = await import('../js/board.js');

const par = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5], si = [7, 3, 15, 1, 11, 9, 17, 5, 13, 8, 4, 16, 2, 12, 10, 18, 6, 14];
const tee = { name: 'White', par, si, courseRating: 71.2, slopeRating: 125 };
const ids = 'abcdefghijkl'.split('').map(c => `P-${c.repeat(8)}`);
const player = (i, hcp = 10) => ({ id: ids[i], name: `Player${i} Smith`, hcp, adj: hcp });
const round = (n, groups, x = {}) => ({ n, status: 'open', holes: 18, course: { name: 'X', tee }, groups, ...x });
const settings = (game, x = {}) => { const { game: _, ...d } = gameDefaults(gameById(game)); return { ...d, game, ties: 'countback', change: 'off', lock: 'closed', ld: [], ntp: [], size: 4, ...(d.mode ? { mode: 'stableford' } : {}), ...x }; };

// Play a round the way the app does. scores(i, cardHole) is a gross score.
function play(s, r, players, scores, { shift = 0, holes = null } = {}) {
  const { offset, count } = S.holesOf(r), g = gameById(s.game), from = players.map(p => S.handicapFor(p, s, r));
  const plan = roundPlan({ ...s, size: players.length }, from), cut = a => E.fromHole(a.slice(offset, offset + count), shift);
  let gs = E.buildInitialState({
    format: g.format, names: players.map(p => p.name), handicapIndexes: from, playingHandicaps: from.map(Math.round), matchHandicaps: from.map(Math.round),
    allowancePct: 100, si: cut(si), par: cut(par), numHoles: count, holeOffset: offset, courseName: 'X', teeName: 'White', groupNumber: 1, totalGroups: 1, longestDriveHoles: [], nearestPinHoles: [],
    teamScoringMode: 'match', texasScoringFmt: 'stableford', ...plan.options, ...plan.state,
  });
  gs.holeShift = shift;
  if (g.format === 'texas') Object.assign(gs, { driverUsage: { par3: [], par4: [], par5: [] }, texasTeamSize: g.tab === 'pairs' ? 2 : players.length, ...(g.tab === 'pairs' ? {} : { grossTotal: 0, texasPts: 0 }) }, plan.state);
  const one = ['foursomes', 'greensomes'].includes(g.format) || gs.scramblePairs;
  for (let i = 0; i < (holes ?? count); i++) {
    const h = E.holeNo(gs, i);
    gs = E.processHole(gs, one ? [scores(0, h), scores(2, h)] : g.format === 'texas' ? [scores(0, h), 0] : [...players.map((_, k) => scores(k, h)), ...(g.format === 'shamble' ? (g.tab === 'pairs' ? [-1, -1] : [-1]) : [])]);
  }
  return gs;
}
const cardOf = (gs, s, players, group) => S.groupCard(gs, { settings: s, ids: players.map(p => p.id), group });
const live = (s, players, rounds, scores = {}, status = 'open') => ({ t: { settings: s, rounds, status }, players, scores, claims: {} });

// ── groups ──
assert.deepEqual(S.groupSizes(11, 4), [4, 4, 3]); assert.deepEqual(S.groupSizes(9, 4), [3, 3, 3]); assert.deepEqual(S.groupSizes(5, 4), [3, 2]); assert.deepEqual(S.groupSizes(4, 4), [4]);
assert.deepEqual(S.makeGroups(ids.slice(0, 10), 4, gameById('betterball')).map(g => g.players.length), [4, 4, 2], 'pairs fill whole groups');
for (const [n, want] of [[10, [4, 3, 3]], [7, [4, 3]], [8, [4, 4]], [3, [3]], [1, [1]], [13, [4, 3, 3, 3]]]) assert.deepEqual(S.groupSizes(n), want);
{ // uneven groups: tee times, adding and removing, and what the organiser is told
  const G = (...sizes) => { let at = 0; return sizes.map((n, i) => ({ id: `g${i + 1}`, time: S.laterBy('09:00', i * 10), players: ids.slice(at, at += n) })); }, times = g => g.map(x => x.time);
  assert.deepEqual(times(S.makeGroups(ids.slice(0, 9), 4, gameById('stableford'), G(4, 4))), ['09:00', '09:10', '09:20'], 'an extra group follows on');
  let g = G(4, 0, 3); S.dropGroup(g, 'g2'); assert.deepEqual(times(g), ['09:00', '09:10']); assert.equal(g[1].id, 'g3');
  assert.equal(S.addGroup(g).id, 'g2'); assert.deepEqual(g.map(x => x.id), ['g1', 'g2', 'g3']);
  g = G(4, 0, 3); g[2].time = '11:30'; S.dropGroup(g, 'g2'); assert.deepEqual(times(g), ['09:00', '11:30'], 'a typed time stays');
  assert.equal(S.roomiest(G(4, 2, 3)).id, 'g2'); assert.equal(S.roomiest(G(4, 4)), null);
  const say = (game, ...sizes) => S.groupNotes(G(...sizes), gameById(game)).map(n => [n.text, !!n.block, !!n.soft]);
  assert.deepEqual(say('stableford', 4, 4, 3), []); assert.deepEqual(say('stableford', 1), []);
  assert.deepEqual(say('stroke', 4, 2), [['Group 2 has 2 players.', false, true]]);
  assert.deepEqual(say('betterball', 4, 4, 3), [['Group 3 has 3 players — pairs need even numbers in each group.', true, false]]);
  assert.deepEqual(say('betterball', 1), [['Group 1 has 1 player — pairs need even numbers in each group.', false, false]], 'still filling up');
  assert.deepEqual(say('foursomes', 4, 2), [['Group 2 has 2 players — Foursomes needs two pairs in the group before it can be scored.', false, false]]);
  assert.deepEqual(say('best2', 3, 2), [['Group 2 has 2 players — Best 2 needs at least 3 in each group.', false, false]]);
}
assert.equal(S.tourneyGames().some(g => g.tab === 'pairs'), true);
assert.equal(S.tourneyGames().some(g => ['wolf', 'rowan', 'match', 'daytona'].includes(g.id)), false);

// ── every game: the card adds up to the engine's own total, from any starting hole ──
let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const table = Array.from({ length: 4 }, () => par.map(p => p + Math.floor(rnd() * 4) - 0));
const four = [player(0, 3.2), player(1, 14.8), player(2, 21), player(3, 28.4)];
for (const g of S.tourneyGames(4)) for (const mode of g.modes ? S.tourneyModes(g) : [null]) {
  const s = settings(g.id, { mode }), r = round(1, [{ id: 'g1', players: ids.slice(0, 4) }]), low = S.isLow(s), name = `${g.id} ${mode}`;
  const gs = play(s, r, four, (k, h) => table[k][h - 1]), card = cardOf(gs, s, four, 'g1'), P = par.reduce((a, b) => a + b);
  const got = card.units.map(u => u.v.reduce((a, b) => a + b, 0));
  const want = g.tab === 'teams' ? [g.id === 'scramble' ? (low ? gs.log.reduce((t, e) => t + e.net, 0) - P : gs.texasPts) : gs.groupTotal]
    : g.tab === 'pairs' ? (low ? gs.teamNets.map(t => t - P * (g.id === 'csm' ? 2 : 1)) : gs.teamPts) : low ? gs.totals.map(t => t - P) : gs.totals;
  assert.deepEqual(got, want, name);
  assert.equal(card.units.length, g.tab === 'solo' ? 4 : g.tab === 'pairs' ? 2 : 1);
  // the same scores from hole 10 and hole 5 give the same card
  for (const shift of [9, 4]) {
    const moved = play(s, r, four, (k, h) => table[k][h - 1], { shift });
    assert.deepEqual(cardOf(moved, s, four, 'g1').units, card.units, `${name} from hole ${shift + 1}`);
    assert.equal(moved.log[0].h1, shift + 1);
    const back = E.toCardOrder(moved);
    assert.deepEqual(back.log.map(e => e.h1), par.map((_, i) => i + 1)); assert.deepEqual(back.par, par);
    assert.deepEqual(cardOf(back, s, four, 'g1').units, card.units, `${name} put back in card order`);
    assert.deepEqual([back.totals, back.teamPts, back.teamNets, back.groupTotal, back.texasPts], [gs.totals, gs.teamPts, gs.teamNets, gs.groupTotal, gs.texasPts], name);
  }
  // half way round from hole 10, the front nine is empty on the card
  const half = play(s, r, four, (k, h) => table[k][h - 1], { shift: 9, holes: 5 }), hc = cardOf(half, s, four, 'g1');
  assert.deepEqual(hc.units[0].v.map(v => v == null), par.map((_, i) => i < 9 || i > 13));
  const m = boardModel(half, { first: i => `P${i}`, side: i => `S${i}` });
  assert.deepEqual(m.rows.filter(x => !x.nine).map(x => x.n), par.map((_, i) => i + 1), 'the board stays in card order');
  assert.deepEqual(m.rows.filter(x => x.played).map(x => x.n), [10, 11, 12, 13, 14]); assert.equal(m.rows.find(x => x.current).n, 15);
}
// back nine, started on hole 14
{ const s = settings('stableford'), r = round(1, [], { holes: 'back9' }), gs = play(s, r, four, () => 5, { shift: 4 }); assert.deepEqual(gs.log.map(e => e.h1), [14, 15, 16, 17, 18, 10, 11, 12, 13]); assert.equal(E.holeIndex(gs, 14), 0); assert.equal(E.holeIndex(gs, 10), 5); assert.equal(E.holeIndex(gs, 9), -1); }

// ── the order ──
const flat = (id, v) => ({ units: [{ key: id, ids: [id], v }], players: [{ id, pts: v.reduce((a, b) => a + b, 0) }], thru: v.filter(x => x != null).length, count: 18, sent: true });
const pts = (n, tail = []) => { const a = Array(18).fill(0); tail.forEach((v, i) => { a[18 - tail.length + i] = v; }); let left = n - a.reduce((x, y) => x + y, 0); for (let i = 0; left > 0; i = (i + 1) % (18 - tail.length || 18)) { a[i]++; left--; } return a; };
const three = [player(0), player(1), player(2)], s1 = settings('stableford'), g3 = [{ id: 'g1', players: [ids[0]] }, { id: 'g2', players: [ids[1]] }, { id: 'g3', players: [ids[2]] }];
const cards = (...vs) => Object.fromEntries(vs.map((v, i) => [`g${i + 1}`, flat(ids[i], v)]));
let L = live(s1, three, [round(1, g3, { status: 'closed' }), round(2, g3, { status: 'closed' })], { 1: cards(pts(36), pts(37), pts(30)), 2: cards(pts(37), pts(36), pts(31)) }, 'finished');
let o = S.standings(L);
assert.deepEqual(o.rows.map(r => [r.id ?? r.ids[0], r.pos, r.total]), [[ids[0], 1, 73], [ids[1], 2, 73], [ids[2], 3, 61]]);
assert.equal(o.rows[0].why, 'the last round'); assert.equal(o.rows[2].behind, 12);
L.t.settings = { ...s1, ties: 'share' }; o = S.standings(L);
assert.deepEqual(o.rows.map(r => r.pos), [1, 1, 3]); assert.equal(o.rows[0].tied, true);
// one round: last 9, then 6, then 3, then 1
for (const [a, b, why] of [[pts(36, [2, 2, 2, 2, 2, 2, 2, 2, 3]), pts(36, [2, 2, 2, 2, 2, 2, 2, 2, 2]), 'the last 9 holes'], [pts(36, [1, 1, 1, 2, 2, 2, 2, 2, 2]), pts(36, [2, 2, 2, 2, 2, 1, 1, 2, 1]), 'the last 6 holes'], [pts(36, [2, 2, 2, 1, 1, 1, 2, 2, 2]), pts(36, [2, 2, 2, 2, 1, 1, 2, 2, 1]), 'the last 3 holes']]) {
  o = S.standings(live(s1, three.slice(0, 2), [round(1, g3.slice(0, 2), { status: 'closed' })], { 1: cards(a, b) }));
  assert.equal(o.rows[0].ids[0], ids[0]); assert.equal(o.rows[0].why, why); assert.deepEqual(o.rows.map(r => r.pos), [1, 2]);
}
o = S.standings(live(s1, three.slice(0, 2), [round(1, g3.slice(0, 2), { status: 'closed' })], { 1: cards(pts(36), pts(36)) })); assert.deepEqual(o.rows.map(r => r.pos), [1, 1], 'nothing left to split them');
// while playing, level is level: no countback yet
o = S.standings(live(s1, three, [round(1, g3)], { 1: cards(pts(20, [3]), pts(20, [1])) }));
assert.deepEqual(o.rows.map(r => r.pos), [1, 1, null], 'not started has no place'); assert.equal(o.settled, false);

// ── closing early: missing holes score nothing, or net double bogey in Stroke Play ──
const half = Array.from({ length: 18 }, (_, i) => (i < 9 ? 2 : null));
o = S.standings(live(s1, three, [round(1, g3, { status: 'closed' })], { 1: cards(half, pts(17)) }));
assert.deepEqual(o.rows.map(r => r.total), [18, 17, 0]); assert.equal(o.rows[2].per[0].missed, true);
const sk = settings('stroke'), zero = Array.from({ length: 18 }, (_, i) => (i < 9 ? 0 : null));
o = S.standings(live(sk, three.slice(0, 2), [round(1, g3)], { 1: cards(zero, Array(18).fill(0).map((_, i) => (i < 5 ? 1 : 0))) })); assert.equal(o.rows[0].total, 0, 'live, holes to come do not count');
o = S.standings(live(sk, three.slice(0, 2), [round(1, g3, { status: 'closed' })], { 1: cards(zero, Array(18).fill(0).map((_, i) => (i < 5 ? 1 : 0))) }));
assert.deepEqual(o.rows.map(r => [r.ids[0], r.total]), [[ids[1], 5], [ids[0], 18]], 'lowest wins');

// ── pairs and teams across rounds ──
const bb = settings('betterball'), eight = ids.slice(0, 8).map((_, i) => player(i));
const gA = [{ id: 'g1', players: ids.slice(0, 4) }, { id: 'g2', players: ids.slice(4, 8) }];
const pc = (g, a, b) => ({ units: [{ key: S.pairKey(g.players.slice(0, 2)), v: pts(a) }, { key: S.pairKey(g.players.slice(2)), v: pts(b) }], thru: 18, count: 18, sent: true });
L = live(bb, eight, [round(1, gA, { status: 'closed' }), round(2, [])], { 1: { g1: pc(gA[0], 40, 30), g2: pc(gA[1], 35, 42) } });
assert.deepEqual(S.standings(L).rows.map(r => r.name), ['Player6 & Player7', 'Player0 & Player1', 'Player4 & Player5', 'Player2 & Player3']);
const again = S.redraw(L, 4);
assert.deepEqual(again.map(g => g.players), [[ids[4], ids[5], ids[2], ids[3]], [ids[6], ids[7], ids[0], ids[1]]], 'leaders last, partners together');
L.t.rounds[1].groups = again; L.scores[2] = { g1: pc(again[0], 30, 30), g2: pc(again[1], 30, 30) };
assert.equal(S.standings(L).rows.length, 4, 'the same pairs carry on'); assert.equal(S.standings(L).rows[0].total, 72);
L = live(settings('best2'), eight, [round(1, gA, { status: 'closed' })], { 1: { g1: { units: [{ key: 'g1', v: pts(70) }] }, g2: { units: [{ key: 'g2', v: pts(80) }] } } });
assert.deepEqual(S.standings(L).rows.map(r => [r.name, r.total]), [['Team 2', 80], ['Team 1', 70]]);
L = live(s1, ids.slice(0, 7).map((_, i) => player(i)), [round(1, ids.slice(0, 7).map((id, i) => ({ id: `g${i + 1}`, players: [id] })), { status: 'closed' })], { 1: cards(...[30, 31, 32, 33, 34, 35, 36].map(n => pts(n))) });
assert.deepEqual(S.redraw(L, 4).map(g => g.players.map(id => ids.indexOf(id))), [[2, 1, 0], [6, 5, 4, 3]]);

// ── handicaps, prizes, group states ──
L = live(s1, three, [round(1, g3)], { 1: cards(pts(42), pts(30), pts(36)) });
assert.deepEqual(S.autoHandicaps(L, 1), [{ id: ids[0], before: 10, after: 8 }, { id: ids[1], before: 10, after: 12 }]);
L.scores[1].g3.thru = 17; assert.deepEqual(S.autoHandicaps(L, 1).map(c => c.id), [ids[0], ids[1]], 'unfinished cards are left out');
const lone = play(s1, round(1, []), four, () => 5), c0 = cardOf(lone, s1, four, 'g1'); assert.deepEqual(c0.players.map(p => p.pts), lone.totals);
L.t.settings = { ...s1, ld: [4], ntp: [3, 7] }; L.scores[1].g1.ld = { 4: { id: ids[0], yards: 240 } }; L.scores[1].g2.ld = { 4: { id: ids[1], yards: 251 } }; L.scores[1].g2.ntp = { 3: { id: ids[1], cm: 210 } }; L.scores[1].g1.ntp = { 3: { id: ids[0], cm: 90 } };
assert.deepEqual(S.prizes(L).map(p => [p.kind, p.hole, p.id, p.value]), [['ld', 4, ids[1], 251], ['ntp', 3, ids[0], 90], ['ntp', 7, null, null]]);
L.scores[1].g2.sent = false; delete L.scores[1].g3; L.claims = { 1: { g3: { name: 'Cal' } } };
assert.deepEqual(S.groupStates(L, 1).map(g => g.state), ['in', 'scored', 'playing']);
assert.equal(S.courseHandicap(10, tee).toFixed(2), ((10 * 125 / 113) + (71.2 - 72)).toFixed(2));
console.log('standings tests passed');
