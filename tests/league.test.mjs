// League rules: fixtures, points, the table, players and key moments. Run: node tests/league.test.mjs
import assert from 'node:assert/strict';
import { everyone, clubsWhy, digest, table, players, moments, clubStats, outcome, hasTable, firstBy, inOrder, momentText, bestScores } from '../js/league.js';

// Everyone plays everyone once, or home and away
for (const n of [2, 3, 4, 5, 8, 9]) {
  const ids = Array.from({ length: n }, (_, i) => `c${i}`), once = everyone(ids, false), twice = everyone(ids, true);
  assert.equal(once.length, n * (n - 1) / 2); assert.equal(twice.length, n * (n - 1)); assert.equal(new Set(once.map(f => [f.home, f.away].sort().join())).size, once.length);
  assert.equal(new Set(twice.map(f => `${f.home}${f.away}`)).size, twice.length);
  const homes = ids.map(i => once.filter(f => f.home === i).length); assert.ok(Math.max(...homes) - Math.min(...homes) <= 2, `${n}: ${homes}`);
}
assert.match(clubsWhy([{ name: 'A' }]), /another club/); assert.match(clubsWhy([{ name: 'A' }, { name: ' a ' }]), /same name/); assert.equal(clubsWhy([{ name: 'A' }, { name: 'B' }]), '');

// A real-looking Club Match: pairs, then singles
const tee = { par: Array(18).fill(4), si: Array.from({ length: 18 }, (_, i) => i + 1) };
const course = { id: 'c', name: 'East Berks', tee }, P = (id, name, hcp = 0) => ({ id, name, hcp, adj: hcp });
const card = (v, ids, g, { start = 1, p = {} } = {}) => ({ units: [{ key: 'blue', ids: [], v }], players: ids.map(id => ({ id, hcp: 0 })), thru: v.length, count: 18, state: { start, log: v.map((_, j) => ({ g: g(j), ...(p[j] ? { p: p[j] } : {}) })) } });
const match = (rounds, scores, people, { status = 'finished', names = ['East Berks', 'Windlesham'] } = {}) => ({ live: { t: { name: 'x', status, starts: null, settings: { pct: 100, basis: 'index', game: 'club' }, rounds: rounds.map((r, i) => ({ n: i + 1, status: status === 'finished' ? 'closed' : 'open', holes: 18, course, ...r })), cup: { club: true, min: 2, out: [], teams: { blue: { name: names[0], players: [] }, red: { name: names[1], players: [] } } } }, players: people, scores } });
const people = [P('a', 'Steve W'), P('b', 'Ann T', 18), P('c', 'Paul'), P('d', 'Bob')];
// Singles: Steve is 3 down after 3 and wins the last four. An ace at 14, started from the 10th. Ann beats Bob 6&5 with a shot a hole
const v1 = [-1, -1, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1], v2 = Array(13).fill(0).map((_, i) => (i % 2 ? 0 : 1)).concat();
const aceAt = 4;   // the fifth hole played is the 14th
const got = digest(match([{ game: 'singles', groups: [{ id: 'g1', players: ['a', 'c'] }, { id: 'g2', players: ['b', 'd'] }] }], { 1: {
  g1: card(v1, ['a', 'c'], j => [j === aceAt ? 1 : j === 6 ? 2 : 4, 4], { start: 10 }), g2: card(v2, ['b', 'd'], () => [4, 5], { p: { 3: [true, false] } }) } }, people));
assert.deepEqual([got.state, got.score], ['final', { blue: 2, red: 0 }]);
const say = got.moments.map(m => [m.kind, m.names[0], m.hole ?? m.text]);
assert.deepEqual(say, [['ace', 'Steve W', 14], ['eagle', 'Steve W', 16], ['comeback', 'Steve W', '1UP'], ['win', 'Ann T', '7&5']]);
const steve = got.players.find(p => p.name === 'Steve W'), ann = got.players.find(p => p.name === 'Ann T');
assert.deepEqual([steve.gross, steve.points, steve.holes], [67, 36 + 3 + 2, 18]);
assert.deepEqual([ann.gross, ann.points, ann.holes], [undefined, 36, 13], 'a pick-up is no points, and no gross for an unfinished round');

// One ball between two: a moment for both, and no best score for anyone. Shamble only counts an ace
const pairs = digest(match([{ game: 'foursomes', groups: [{ id: 'g1', players: ['a', 'b', 'c', 'd'] }] }, { game: 'shamble', groups: [{ id: 'g1', players: ['a', 'b', 'c', 'd'] }] }], { 1: { g1: card(Array(18).fill(0), ['a', 'b', 'c', 'd'], j => [j ? 4 : 2, 4]) }, 2: { g1: card([1, ...Array(17).fill(0)], ['a', 'b', 'c', 'd'], j => [j ? 4 : 1, 2, 4, 4]) } }, people));
assert.deepEqual(pairs.moments.map(m => [m.kind, m.names]), [['eagle', ['Steve W', 'Ann T']], ['ace', ['Steve W']]]);
assert.ok(pairs.players.every(p => p.points == null && p.gross == null)); assert.deepEqual(pairs.score, { blue: 1.5, red: 0.5 });

// Not over until every match is, unless the organiser finished it
const half = match([{ game: 'singles', groups: [{ id: 'g1', players: ['a', 'c'] }, { id: 'g2', players: ['b', 'd'] }] }], { 1: { g1: card(v1, ['a', 'c'], () => [4, 4]) } }, people, { status: 'open' });
assert.equal(digest(half).state, 'live'); half.live.scores[1].g2 = card(Array(18).fill(0), ['b', 'd'], () => [4, 4]); assert.equal(digest(half).state, 'final');
assert.equal(digest(match([{ game: 'singles', groups: [] }], {}, [], { status: 'open' })).state, 'none');

// The table
const lg = { clubs: [['c1', 'East Berks'], ['c2', 'Windlesham'], ['c3', 'Billingbear']].map(([id, name]) => ({ id, name })), points: { win: 2, draw: 1, loss: 0, match: false }, fixtures: [
  { id: 'f1', home: 'c1', away: 'c2', code: 'AAAAAA', date: '2027-02-01' }, { id: 'f2', home: 'c2', away: 'c3', result: { home: 3, away: 3 }, date: '2027-01-01' }, { id: 'f3', home: 'c2', away: 'c1', code: 'BBBBBB' }, { id: 'f4', home: 'c3', away: 'c1', code: 'CCCCCC' }] };
const all = { f1: got, f3: pairs };   // in f3 the clubs are the other way round: East Berks are Blue although away
assert.deepEqual(inOrder(lg.fixtures).map(f => f.id), ['f2', 'f1', 'f3', 'f4']);
assert.deepEqual(outcome(lg, lg.fixtures[2], all), { state: 'final', home: 0.5, away: 1.5 }); assert.equal(outcome(lg, lg.fixtures[3], all).state, 'none');
const rows = t => t.map(r => [r.pos, r.id, r.played, r.won, r.drawn, r.lost, r.diff, r.points]);
assert.deepEqual(rows(table(lg, all)), [[1, 'c1', 2, 2, 0, 0, 3, 4], [2, 'c2', 3, 0, 1, 2, -3, 1], [3, 'c3', 1, 0, 1, 0, 0, 1]], 'level on a point each: Windlesham have more match points');
assert.deepEqual(table({ ...lg, points: { win: 3, draw: 1, loss: 0, match: true } }, all).map(r => r.points), [6 + 3.5, 1 + 3, 1 + 3 + 0.5].sort((a, b) => b - a));
assert.deepEqual(table({ ...lg, fixtures: [] }, {}).map(r => [r.pos, r.tied]), [[1, true], [1, true], [1, true]]);

// Players and moments, over the season
const ps = players(lg, all), top = ps[0];
assert.deepEqual([top.name, top.club, top.played, top.won, top.halved, top.points, top.best.points], ['Steve W', 'c1', 3, 2, 1, 2.5, 41]);
assert.deepEqual(ps.filter(p => p.club === 'c2').map(p => p.name).sort(), ['Bob', 'Paul']); assert.equal(bestScores(ps)[0].name, 'Steve W'); assert.equal(top.games.length, 3);
const ms = moments(lg, { ...all, f1: { ...got, moments: [...got.moments, { kind: 'flag', team: 'red', names: ['Paul'], text: 'Holed a bunker shot on 18', by: 'Ann' }] } });
assert.deepEqual(ms.map(m => [m.kind, m.club]), [['ace', 'c1'], ['eagle', 'c1'], ['ace', 'c1'], ['flag', 'c2'], ['comeback', 'c1'], ['win', 'c1'], ['eagle', 'c1']]);
assert.equal(momentText(ms.find(m => m.kind === 'comeback')), '3 down, won 1 up');
const c = clubStats(lg, all, 'c1'); assert.deepEqual([c.row.pos, c.side, c.best.text, c.players.length], [1, { home: [1, 0, 0], away: [1, 0, 0] }, '2 – 0', 2]); assert.deepEqual(c.games.find(g => g.game === 'singles'), { game: 'singles', title: 'Singles', played: 2, points: 2 });
// Win 3, draw 1. Off or on, the results are the same, and a league that does not say has a table
{
  const L = { clubs: [{ id: 'c1', name: 'A' }, { id: 'c2', name: 'B' }, { id: 'c3', name: 'C' }], points: { win: 3, draw: 1 }, fixtures: [['c1', 'c2', 4, 2], ['c2', 'c3', 3, 3], ['c3', 'c1', 1, 5]].map(([home, away, a, b], i) => ({ id: `f${i}`, home, away, date: null, games: ['singles'], code: null, result: { home: a, away: b } })) };
  assert.deepEqual(table(L, {}).map(r => [r.id, r.points]), [['c1', 6], ['c2', 1], ['c3', 1]]);
  assert.deepEqual(table({ ...L, points: { win: 3, draw: 1, match: true } }, {}).map(r => [r.id, r.points]), [['c1', 15], ['c2', 6], ['c3', 5]]);
  assert.deepEqual([hasTable(L), hasTable({ ...L, table: true }), hasTable({ ...L, table: false })], [true, true, false]);
}
// League points first or match points first, each split by the other. Nothing is lost by changing it
{
  const L = { clubs: ['A', 'B', 'C', 'D'].map(n => ({ id: n, name: n })), points: { win: 3, draw: 1, loss: 0 }, fixtures: [['A', 'B', 2.5, 1.5], ['C', 'D', 6, 0], ['B', 'C', 4, 1], ['D', 'A', 3, 3]].map(([home, away, a, b], i) => ({ id: `f${i}`, home, away, date: null, games: ['singles'], code: null, result: { home: a, away: b } })) };
  const was = JSON.stringify(L), t = first => table({ ...L, first }, {}).map(r => [r.id, r.points, r.for]);
  assert.deepEqual(t('league'), [['A', 4, 5.5], ['C', 3, 7], ['B', 3, 5.5], ['D', 1, 3]]);
  assert.deepEqual(t('match'), [['C', 3, 7], ['A', 4, 5.5], ['B', 3, 5.5], ['D', 1, 3]]);
  assert.deepEqual([t(undefined), firstBy(L), JSON.stringify(L)], [t('league'), 'league', was]);
  // A 3 – 1 typed in by hand changes the order, and its players count because it names them
  const hand = { id: 'f9', home: 'D', away: 'C', date: '2027-03-01', games: ['betterball'], code: null, hand: true, result: { home: 3, away: 1, matches: [{ home: ['Ann', 'Bob'], away: ['Cy', 'Di'], side: 'home' }, { home: ['Eve'], away: ['Flo'], side: null }] } }, M = { ...L, fixtures: [...L.fixtures, hand] };
  assert.deepEqual(table(M, {}).map(r => r.id), ['D', 'A', 'C', 'B'].sort((a, b) => ({ A: 1, D: 0, C: 2, B: 3 }[a] - { A: 1, D: 0, C: 2, B: 3 }[b])));
  const ps = players(M, {}), ann = ps.find(p => p.name === 'Ann'), flo = ps.find(p => p.name === 'Flo'); assert.equal(ps.length, 6);
  assert.deepEqual([ann.club, ann.played, ann.won, ann.points, flo.club, flo.halved, flo.points], ['D', 1, 1, 1, 'C', 1, 0.5]);
}
console.log('league ok');
