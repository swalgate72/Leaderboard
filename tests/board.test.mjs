// Hole-by-hole board views. Run: node tests/board.test.mjs
import assert from 'node:assert/strict';
import * as S from '../scoring.js';
import * as B from '../js/board.js';

const par = Array(18).fill(4), si = Array.from({ length: 18 }, (_, i) => i + 1);
const all = ['Steve W', 'Sam P', 'Ana R', 'Jo B'];
const start = (format, n, o = {}) => S.buildInitialState({
  format, names: all.slice(0, n), handicapIndexes: Array(n).fill(0), playingHandicaps: Array(n).fill(0),
  matchHandicaps: Array(n).fill(0), allowancePct: 100, si, par, numHoles: 18, holeOffset: 0, courseName: 'C', teeName: 'T',
  groupNumber: 1, totalGroups: 1, ...o });
const play  = (s, holes) => holes.reduce((g, h) => S.processHole(g, h), s);
const names = g => ({ first: i => g.names[i].split(' ')[0], side: s => `P${s}` });
const model = g => B.boardModel(g, names(g));
const hole  = (m, i) => m.rows.filter(r => !r.nine)[i];
const wins  = (m, i) => hole(m, i).cells.map((c, k) => (c.win ? m.cols[k].label : '')).filter(Boolean);
const heads = m => m.cols.map(c => `${c.label} ${c.total}`);
const right = (m, n) => Array.from({ length: n }, (_, i) => hole(m, i).right);

// Stableford: leader first, a shared best is not shaded, pick-ups show P
{
  const g = play(start('stableford', 3), [[4, 4, 5], [5, 4, 5], [4, 5, 6]]);
  g.log[2].pickups = [false, false, true];
  const m = model(g);
  assert.deepEqual(heads(m), ['Steve 5', 'Sam 5', 'Ana 2']);
  assert.deepEqual([wins(m, 0), wins(m, 1), wins(m, 2)], [[], ['Sam'], ['Steve']]);
  assert.match(B.boardHtml(m), /<i>P<\/i>/);
  assert.equal(m.rows.length, 20);
  assert.equal(m.rows[9].nine, 'OUT');
  assert.deepEqual(m.rows[9].cells, [5, 5, 2]);
  assert.deepEqual(m.rows[19].cells, [null, null, null]);
  assert.equal(hole(m, 3).current, true);
}
// Stroke: lowest first, totals to par
assert.deepEqual(heads(model(play(start('stroke', 2), [[5, 3], [4, 4]]))), ['Sam −1', 'Steve +1']);
// Match: running state from the first player
{
  const m = model(play(start('match', 2), [[4, 5], [5, 4], [5, 4], [4, 4]]));
  assert.deepEqual(right(m, 4), ['1 UP', 'AS', '1 DN', '1 DN']);
  assert.deepEqual(heads(m), ['Steve 1 DN', 'Sam 1 UP']);
  assert.deepEqual(wins(m, 3), []);
}
// Skins: a tie carries, and the winner takes the pot
{
  const m = model(play(start('skins', 3), [[4, 4, 5], [4, 5, 5]]));
  assert.deepEqual(right(m, 2), ['Carry', 'Steve ×2']);
  assert.deepEqual([wins(m, 0), wins(m, 1)], [[], ['Steve']]);
}
// In the Chair: take it, defend it for a point, any tie empties it
{
  const m = model(play(start('itc', 3), [[3, 4, 4], [3, 4, 4], [4, 4, 5], [5, 4, 5]]));
  assert.deepEqual(right(m, 4), ['Steve', 'Steve +1', '–', 'Sam']);
  assert.deepEqual(wins(m, 2), []);
}
// Split 6: every hole adds to 6, header is every point won
{
  const m = model(play(start('split6', 3), [[3, 4, 5], [4, 4, 5], [4, 4, 4]]));
  for (let i = 0; i < 3; i++) assert.equal(hole(m, i).cells.reduce((t, c) => t + c.v, 0), 6);
  assert.equal(m.cols.reduce((t, c) => t + Number(c.total), 0), 18);
  assert.deepEqual([wins(m, 0), wins(m, 1), wins(m, 2)], [['Steve'], [], []]);
}
// Best 2: exactly two shaded on every hole, including ties and out-of-order scores
{
  const m = model(play(start('best2', 4), [[3, 5, 4, 6], [4, 4, 4, 4], [6, 5, 4, 3]]));
  for (let i = 0; i < 3; i++) assert.equal(wins(m, i).length, 2);
  assert.deepEqual(right(m, 3), ['5', '4', '5']);
  assert.deepEqual(wins(m, 0).sort(), ['Ana', 'Steve']);
}
// Pairs
{
  const bb = model(play(start('betterball', 4), [[4, 6, 5, 5], [5, 5, 4, 7]]));
  assert.deepEqual(right(bb, 2), ['1 UP', 'AS']);
  assert.deepEqual(hole(bb, 0).cells.map(c => c.v), [4, 5]);
  const cs = model(play(start('csm', 4, { teamScoringMode: 'match' }), [[4, 6, 5, 6]]));
  assert.deepEqual(hole(cs, 0).cells.map(c => c.v), [10, 11]);
  assert.deepEqual(wins(cs, 0), ['P0']);
  const fs = model(play(start('foursomes', 4, { teamScoringMode: 'stableford' }), [[4, 5, 0, 2], [6, 4, 1, 3]]));
  assert.deepEqual(right(fs, 2), ['+1', '−1']);
  const st = model(play(start('greensomes', 4, { teamScoringMode: 'stroke' }), [[4, 5, 0, 2], [5, 4, 1, 3]]));
  assert.deepEqual(right(st, 2), ['+1', 'Level']);
  assert.deepEqual(heads(st), ['P0 +1', 'P1 +1']);
}
// Better Ball, Combined Score and 2 vs 2 Scramble on running totals
{
  const o = m => ({ pairTotals: true, teamScoringMode: m });
  const bb = model(play(start('betterball', 4, o('stableford')), [[4, 6, 5, 5], [5, 5, 4, 7]]));
  assert.deepEqual([heads(bb), right(bb, 2)], [['P0 3', 'P1 3'], ['+1', 'Level']]);
  const g = play(start('csm', 4, o('stroke')), [[4, 6, 5, 6]]);
  assert.deepEqual([heads(model(g)), wins(model(g), 0)], [['P0 +2', 'P1 +3'], ['P0']]);
  assert.equal(B.holeDetail(g, 0, names(g))[0].value, '4');
  const t = play(start('texas', 4, { texasScoringFmt: 'stroke', scramblePairs: true }), [[4, 5, 0, 2]]);
  assert.deepEqual([heads(model(t)), right(model(t), 1)], [['P0 E', 'P1 +1'], ['+1']]);
  assert.equal(S.buildScorecardRows(t)[0].players[1].gross, 5);
}
// Skins without carry-over
assert.deepEqual(right(model(play(start('skins', 3, { skinsCarry: false }), [[4, 4, 5], [4, 5, 5]])), 2), ['None', 'Steve']);
// Team scramble: gross, net, points, drive with two letters where initials clash
{
  const g = { ...start('texas', 3, { texasScoringFmt: 'stableford' }), teamHcp: 1 };
  const m = model(play(g, [[4, 0], [5, 2]]));
  assert.deepEqual(heads(m), ['Gross 9', 'Net 8', 'Points 4']);
  assert.deepEqual(right(m, 2), ['SW', 'A']);
}
assert.deepEqual(B.shortInitials(['Steve W', 'Sam W', 'Ana']), ['S1', 'S2', 'A']);
assert.deepEqual(B.shortInitials(['Meta Muse', 'Test User1', 'Test User2']), ['M', 'T1', 'T2']);
// Back nine only: one IN row
{
  const m = model(start('stableford', 2, { numHoles: 9, holeOffset: 9, si: si.slice(9), par: par.slice(9) }));
  assert.deepEqual(m.rows.filter(r => r.nine).map(r => r.nine), ['IN']);
  assert.equal(m.rows[0].n, 10);
}
console.log('board tests passed');

// A tournament's groups are rarely on the same hole: a hole only some have played still draws
{
  const { boardHtml } = await import('../js/board.js');
  const row = { i: 0, n: 1, par: 4, si: 1, played: true, right: '', cells: [{ v: 2, text: '2' }, null] };
  const html = boardHtml({ cols: [{ label: 'Ana', total: '2' }, { label: 'Ben', total: '–' }], right: null, rows: [row], legend: '' });
  if (!html.includes('Ben no score yet')) throw new Error('a hole only one group has played should draw');
}
