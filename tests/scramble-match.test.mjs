// 2 vs 2 Scramble Match Play: who can play it, shots, the match, conceding. Run: node tests/scramble-match.test.mjs
import assert from 'node:assert/strict';
import * as F from '../js/formats.js';
import * as U from '../js/setup.js';
import * as S from '../scoring.js';
import { boardModel, holeDetail } from '../js/board.js';

const par = [4, 4, 4, 4, 3, 4, 4, 4, 3, 4, 5, 4, 3, 4, 4, 3, 4, 4];
const si  = [18, 14, 4, 10, 16, 8, 2, 6, 12, 1, 15, 13, 5, 3, 11, 17, 7, 9];
const game = F.gameById('scramble2'), flow = { ...U.gameDefaults(game), size: 4, mode: 'match' };
const names = { first: i => 'ABCD'[i], side: s => ['A & B', 'C & D'][s] };

// Only four players, and only in pairs
for (const n of [1, 2, 3, 4]) for (const g of F.gamesFor(n).filter(F.isScramble)) assert.equal(g.modes.includes('match'), n === 4 && g.id === 'scramble2');

// Pair handicaps 6 and 11 (averages): five shots, on stroke indexes 1 to 5, to the higher pair only
const from = [5, 7, 10, 12];
const start = (f = flow, hcps = from, s = si, p = par) => {
  const plan = U.roundPlan(f, hcps, s.length);
  return Object.assign(S.buildInitialState({ format: 'texas', names: ['A', 'B', 'C', 'D'], handicapIndexes: hcps, si: s, par: p, numHoles: s.length, holeOffset: 0, courseName: '', teeName: '', ...plan.options, ...plan.state }), plan.state);
};
{
  const [a, b] = U.shotsByHole(flow, from, si);
  assert.deepEqual([a.total, b.total, b.on[1].map(h => si[h - 1]).sort((x, y) => x - y)], [0, 5, [1, 2, 3, 4, 5]]);
  const gs = start();
  assert.deepEqual([gs.pairHcps, gs.matchHandicaps, gs.relief, gs.nineHoleShots], [[6, 11], [0, 5], 'club1', undefined]);
  // Weighted: 35% of the lower plus 15% of the higher
  assert.deepEqual(U.roundPlan({ ...flow, method: 'weighted' }, [12, 19, 15, 21]).options.pairHcps, [8, 9]);
}

// Nine holes: half the difference, a half rounding up, on the hardest of the nine. Setup and scoring agree.
for (const [s, holes] of [[si.slice(0, 9), [3, 7, 8]], [si.slice(9), [1, 4, 5]]]) {
  const shown = U.shotsByHole(flow, from, s);
  assert.deepEqual([shown[0].total, shown[1].total, shown[1].on[1]], [0, 3, holes]);
  let gs = start(flow, from, s, par.slice(0, 9));
  for (let h = 0; h < 9; h++) gs = S.processHole(gs, [4, 4]);
  assert.deepEqual(gs.log.flatMap((e, h) => (e.extras[1] ? [h + 1] : [])), holes);
  assert.equal(gs.matchScore, -3);
}
assert.deepEqual(S.spreadShots(11, [9, 8, 7, 6, 5, 4, 3, 2, 1]), [1, 1, 1, 1, 1, 1, 1, 2, 2]);
assert.deepEqual(S.spreadShots(2, [1, 1, 2]), [1, 1, 0], 'a repeated stroke index never adds shots');
// The other ways to score a 2 vs 2 Scramble keep their full handicaps over nine
assert.equal(U.shotsByHole({ ...flow, mode: 'stableford' }, from, si.slice(0, 9))[1].hcp, 11);
assert.equal(U.roundPlan({ ...flow, mode: 'stableford' }, from, 9).options.nineHoleShots, undefined);

// Play a match by result: 1 = first pair wins the hole, 0 = halved, -1 = lost
const gross = (gs, r) => { const h = gs.log.length; return [0, 1].map(s => 4 + S.pairShotsOnHole(gs, s, h) + (r === (s ? 1 : -1) ? 1 : 0)); };
const play = (gs, results) => results.reduce((s, r) => S.processHole(s, r === 'A' || r === 'B' ? S.concededHole(r === 'A' ? 0 : 1, [0, 3]) : gross(s, r)), gs);
let gs = play(start(), [1, 0, -1, 1, 1, 'B', 0, 'A', 0, 0, 1, 0, 0, 0, 0, 0]);
assert.deepEqual(gs.log.map(e => e.matchAfter), [1, 1, 0, 1, 2, 3, 3, 2, 2, 2, 3, 3, 3, 3, 3, 3]);
assert.ok(S.matchPlayIsOver(gs.matchScore, 16, 18) && !S.matchPlayIsOver(gs.log[14].matchAfter, 15, 18), '3&2, and dormie the hole before');

// Conceded: lost with no score, the drive still counts, and the board says so
const c = gs.log[7];
assert.deepEqual([c.conceded, c.result, c.nets, c.grosses.slice(0, 4)], [0, -1, [null, null], [null, null, 0, 3]]);
const board = boardModel(gs, names), row = board.rows.find(r => r.n === 8);
assert.deepEqual([row.cells[0].text, row.cells[0].win, row.cells[1].win, row.right], ['C', false, true, '2 UP']);
assert.equal(board.rows.find(r => r.nine === 'OUT').right, '2 UP');
assert.deepEqual(holeDetail(gs, 7, names).map(r => r.value), ['Conceded', 'Won']);
assert.deepEqual(board.rows.filter(r => r.played).map(r => r.right), gs.log.map(e => (e.matchAfter ? `${e.matchAfter} UP` : 'AS')));

// Editing an earlier hole replays the match, keeps later concessions, and can reopen it
const edited = S.editHole(gs, 0, [6, 4]);
assert.equal(edited.matchScore, 1);
assert.equal(edited.log[5].conceded, 1);
assert.ok(!S.matchPlayIsOver(edited.matchScore, 16, 18));
const scored = S.editHole(gs, 7, [4, 4, 0, 3]);
assert.deepEqual([scored.log[7].conceded, scored.matchScore], [undefined, 4]);
assert.equal(S.editHole(gs, 1, S.concededHole(1)).matchScore, 4);

console.log('scramble match play tests passed');
