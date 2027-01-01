// Ryder Cup points, matches and handicaps (js/cup.js). Run: node tests/cup.test.mjs
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve: (s, c, next) => next(s.replace(/\?v=.*$/, ''), c) });
const C = await import('../js/cup.js'), S = await import('../js/standings.js');
const { gameById } = await import('../js/formats.js'), { roundPlan, flowHandicaps } = await import('../js/setup.js'), E = await import('../scoring.js');

const id = (t, i) => `P-${t}${String(i).padStart(7, '0')}`, team = (t, n) => Array.from({ length: n }, (_, i) => id(t, i));
const tee = { par: Array(18).fill(4), si: Array.from({ length: 18 }, (_, i) => i + 1) };
const cup = (b, r, games, x = {}) => ({ status: 'open', settings: { game: 'ryder', pct: 100, basis: 'index' }, cup: { teams: { blue: { name: 'Europe', players: team('b', b) }, red: { name: 'USA', players: team('r', r) } }, out: [] }, rounds: games.map((game, i) => ({ n: i + 1, status: 'open', holes: 18, course: { tee }, groups: [], game })), ...x });
const live = (t, scores = {}) => ({ t, scores, players: [], claims: {}, joined: [], picks: {} });
const card = (v, sent = true) => ({ units: [{ key: 'blue', ids: [], v }, { key: 'red', ids: [], v: v.map(x => -x) }], thru: v.length, count: 18, sent });
const h = s => [...s].map(c => ({ W: 1, L: -1, '-': 0 }[c]));

// 1. ten each: 5 + 5 + 10, and 10.5 to win
let t = cup(10, 10, ['foursomes', 'betterball', 'singles']);
assert.deepEqual(C.cupPoints(t), { per: [5, 5, 10], total: 20, toWin: 10.5 }); assert.equal(C.half(10.5), '10½'); assert.equal(C.half(0.5), '½'); assert.equal(C.half(3), '3');
// 3. uneven teams: the smaller one decides, and the rest sit out
t = cup(10, 9, ['foursomes', 'singles']); assert.deepEqual(C.cupPoints(t), { per: [4, 9], total: 13, toWin: 7 });
assert.deepEqual([C.sitting(t, t.rounds[0], 'blue'), C.sitting(t, t.rounds[0], 'red'), C.sitting(t, t.rounds[1], 'blue'), C.sitting(t, t.rounds[1], 'red')], [2, 1, 1, 0]);
t.cup.out = [id('r', 0)]; assert.deepEqual(C.cupPoints(t).per, [4, 8], 'a withdrawal changes rounds to come');
t.rounds[0].groups = [{ id: 'g1', players: [id('b', 0), id('b', 1), id('r', 0), id('r', 1)] }]; assert.deepEqual(C.cupPoints(t).per, [1, 8], 'matches already made stand');
assert.deepEqual(C.missedTwice(t, 2, 'blue', team('b', 9)), [id('b', 9)]);

// 4. how matches stand
const run = (s, count = 18) => { const { up, thru, left, over } = S.matchRun(h(s), count); return [up, thru, left, over]; };
assert.deepEqual(run('WWWWWWWWWW'), [10, 10, 8, true]); assert.deepEqual(run('W'.repeat(9) + '------------'.slice(0, 1)), [9, 10, 8, true]);
assert.deepEqual(run('WWW-------------'), [3, 16, 2, true]); assert.deepEqual(run('WWW-------------LL'), [3, 16, 2, true], 'playing on changes nothing');
assert.deepEqual(run('WW--------------'), [2, 16, 2, false]); assert.deepEqual(run('-'.repeat(18)), [0, 18, 0, true]); assert.deepEqual(run('W-----L--', 9), [0, 9, 0, true]);
t = cup(5, 5, ['singles']);
t.rounds[0].groups = [0, 1, 2, 3, 4].map(i => ({ id: `g${i + 1}`, players: [id('b', i), id('r', i)] }));
let L = live(t, { 1: { g1: card(h('WWW-------------')), g2: card(h('-'.repeat(18))), g3: card(h('LL---'), false), g4: card(h('W-L'), false) } });
const show = i => { const m = C.matchState(L, t.rounds[0], t.rounds[0].groups[i]); return [m.state, m.side, m.text, m.thru]; };
assert.deepEqual([0, 1, 2, 3, 4].map(show), [['final', 'blue', '3&2', 16], ['final', null, 'TIED', 18], ['live', 'red', '2UP', 5], ['live', null, 'TIED', 3], ['waiting', null, '', 0]]);
assert.deepEqual(C.cupScore(L), { score: { blue: 1.5, red: 0.5 }, stands: { blue: 2, red: 2 }, live: 2, done: 2 }, 'a match not started counts for nobody');
assert.deepEqual(S.groupStates(L, 1).map(g => [g.state, g.left]), [['in', 0], ['in', 0], ['playing', 13], ['playing', 15], ['waiting', 18]], '3&2 is finished with 16 holes played');
L.scores[1].g1.sent = false; assert.equal(S.groupStates(L, 1)[0].state, 'scored');
t.rounds[0].groups[4].award = { to: 'red', note: 'Injured' }; assert.deepEqual(show(4), ['final', 'red', 'WON', 0]); assert.equal(S.groupStates(L, 1)[4].state, 'in');
assert.equal(C.matchState(live(t, { 1: { g1: card(h('W'.repeat(2) + '-'.repeat(14))) } }), t.rounds[0], t.rounds[0].groups[0]).dormie, true);
assert.equal(C.cupWinner(L), null); t.status = 'finished'; t.rounds[0].status = 'closed'; assert.equal(C.cupWinner(L), 'red', 'closed as it stood: 2 and 3'); 
t.rounds[0].groups[4].award.to = 'half'; assert.equal(C.cupWinner(L), 'draw'); t.status = 'open'; t.rounds[0].status = 'open';

// 5. handicaps come off the lowest in the match, at the allowance chosen, and 0% is scratch
const shots = (game, hcps, pct) => { const x = cup(4, 4, [game]); x.settings.pct = pct; return flowHandicaps(C.cupSettings(x, x.rounds[0]), hcps, 18).units.map(u => u.shots); };
assert.deepEqual(shots('singles', [10, 20], 100), [0, 10]); assert.deepEqual(shots('singles', [10, 20], 90), [0, 9]); assert.deepEqual(shots('singles', [10, 20], 0), [0, 0]);
assert.deepEqual(shots('betterball', [10, 20, 6, 30], 100), [4, 14, 0, 24]); assert.deepEqual(shots('shamble', [10, 20, 6, 30], 0), [0, 0, 0, 0]);
assert.deepEqual(shots('foursomes', [10, 20, 6, 30], 100), [0, 3]); assert.deepEqual(shots('scramble', [10, 20, 6, 30], 0), [0, 0]); assert.deepEqual(shots('greensomes', [10, 20, 6, 30], 85).length, 2);

// Every format, scored the way the app does it, sends the right hole results: Blue is always the first side
for (const g of C.CUP_GAMES.filter(g => !g.points)) {
  const x = cup(4, 4, [g.id]), s = C.cupSettings(x, x.rounds[0]), n = g.size * 2, from = Array(n).fill(10), plan = roundPlan(s, from), ids = [...team('b', g.size), ...team('r', g.size)];
  let gs = E.buildInitialState({ format: gameById(s.game).format, names: ids, handicapIndexes: from, playingHandicaps: from, matchHandicaps: from.map(() => 0), allowancePct: 100, si: tee.si, par: tee.par, numHoles: 18, holeOffset: 0, courseName: 'X', teeName: 'W', groupNumber: 1, totalGroups: 1, longestDriveHoles: [], nearestPinHoles: [], teamScoringMode: 'match', texasScoringFmt: 'match', ...plan.options, ...plan.state });
  const one = ['foursomes', 'greensomes', 'scramble'].includes(g.id), hole = (b, r) => (one ? [b, r, ...(g.id === 'scramble' ? [-1, -1] : [])] : [...Array(g.size).fill(b), ...Array(g.size).fill(r)]);
  [[4, 5], [4, 4], [6, 5]].forEach(([b, r]) => { gs = E.processHole(gs, hole(b, r)); });
  const c = S.groupCard(gs, { settings: s, ids, group: 'g1' });
  assert.deepEqual([c.units[0].v, c.units[1].v, c.thru], [[1, 0, -1], [-1, 0, 1], 3], g.id); assert.deepEqual(c.units[1].ids, team('r', g.size));
}
assert.deepEqual(C.balance([5, 10, 15, 20].map((hcp, i) => ({ id: i, hcp }))), { blue: [0, 3], red: [1, 2], gap: 0, same: false }); assert.equal(C.shortOf('Old Boys'), 'OB'); assert.equal(C.shortOf('Europe'), 'EUR');
// Balancing: as level as every possible split allows, and never worse than the teams already there
{
  const gapOf = (t, ps) => { const mean = ids => ids.reduce((n, id) => n + ps[id].hcp, 0) / ids.length; return Math.abs(mean(t.blue) - mean(t.red)); };
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let run = 0; run < 400; run++) {
    const n = 2 + Math.floor(rnd() * 9), ps = Array.from({ length: n }, (_, id) => ({ id, hcp: Math.round((rnd() * 40 - 3) * 10) / 10 })), ids = ps.map(p => p.id);
    let least = Infinity;
    for (let m = 1; m < 2 ** n - 1; m++) { const blue = ids.filter(i => m >> i & 1), red = ids.filter(i => !(m >> i & 1)); if (Math.abs(blue.length - red.length) < 2) least = Math.min(least, gapOf({ blue, red }, ps)); }
    const b = C.balance(ps); assert.ok(gapOf(b, ps) < least + 0.0501); assert.deepEqual([...b.blue, ...b.red].sort((x, y) => x - y), ids);
    const again = C.balance(ps, b); assert.ok(again.same); assert.deepEqual([again.blue, again.red], [b.blue, b.red]);
    const mix = [...ids].sort(() => rnd() - 0.5), k = 1 + Math.floor(rnd() * (n - 1)), now = { blue: mix.slice(0, k), red: mix.slice(k) }, to = C.balance(ps, now);
    assert.ok(gapOf(to, ps) <= gapOf(now, ps) + 1e-9, 'never worse');
  }
  // A big field is still quick
  const t = performance.now();
  C.balance(Array.from({ length: 60 }, (_, id) => ({ id, hcp: (id * 37 % 540) / 10 }))); assert.ok(performance.now() - t < 1500);
}
// Tee groups: two singles matches go off together, a match of pairs is a group of its own
assert.deepEqual([0, 1, 2, 3, 4].map(m => C.teeGroupAt(1, 5, m)), [1, null, 2, null, 3]);
assert.equal(C.teeGroupAt(1, 2, 0), null); assert.equal(C.teeGroupAt(2, 4, 2), null);
// Club Match: every colour can carry white words, no two are the same, and Blue and Red are left alone without one
const lum = h => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
C.COLOURS.forEach(([name, hex]) => assert.ok(1.05 / (lum(hex) + 0.05) >= 4.5, name)); assert.equal(new Set(C.COLOURS.map(c => c[1])).size, C.COLOURS.length);
const clubs = { club: true, teams: { blue: { colour: '#14612f' }, red: { colour: 'red;x:y' } } };
assert.deepEqual(C.coloursOf(clubs), { '--cup-blue': '#14612f', '--cup-blue-tint': '#e5eee8' }); assert.equal(C.styleOf({ ...clubs, club: false }), ''); assert.equal(C.cupKind({ cup: clubs }), 'Club Match'); assert.equal(S.gameName({ game: 'club' }), 'Club Match');
console.log('cup ok');
