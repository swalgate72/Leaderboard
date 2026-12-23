// Daytona and Shamble rules, edits and board. Run: node tests/daytona-shamble.test.mjs
import assert from 'node:assert/strict';
import * as S from '../scoring.js';
import * as B from '../js/board.js';

const names = ['Steve', 'Alex', 'Jamie', 'Chris'];
const start = (format, o = {}, n = 4) => S.buildInitialState({
  format, names: names.slice(0, n), handicapIndexes: Array(n).fill(0), playingHandicaps: Array(n).fill(0), matchHandicaps: Array(n).fill(0),
  si: Array.from({ length: 18 }, (_, i) => i + 1), par: Array(18).fill(4), numHoles: 18, holeOffset: 0, ...o });
const play  = (s, ...holes) => holes.reduce((g, h) => S.processHole(g, h), s);
const hole  = (o, grosses, par = 4) => play(start('daytona', { par: Array(18).fill(par), ...o }), grosses).log[0];
const board = g => B.boardModel(g, { first: i => g.names[i], side: s => `P${s}` });

// ── Daytona ──────────────────────────────────────────────────────
{
  const e = hole({}, [4, 5, 5, 6]);
  assert.deepEqual([e.sideScores, e.result, e.holePtsA, e.holePtsB], [[45, 56], 1, 11, 0]);
}
assert.deepEqual(hole({}, [10, 4, 4, 5]).sideScores, [104, 45], 'the ten goes first, whoever made it');
assert.deepEqual(hole({}, [4, 10, 12, 11]).sideScores, [104, 1112]);
{ // gross birdie flips the other pair
  const e = hole({}, [4, 5, 5, 6], 5);
  assert.deepEqual([e.numbersBefore, e.sideScores, e.flipped, e.holePtsA], [[45, 56], [45, 65], 1, 20]);
  assert.deepEqual(hole({ daytonaFlip: false }, [4, 5, 5, 6], 5).sideScores, [45, 56]);
}
assert.equal(hole({}, [4, 5, 4, 6], 5).flipped, null, 'both pairs birdie: no flip');
assert.equal(hole({ matchHandicaps: [18, 0, 0, 0] }, [4, 5, 5, 6]).flipped, null, 'a net birdie does not count');
assert.deepEqual(hole({}, [3, 5, 10, 4]).sideScores, [35, 104], 'a number with a ten is not flipped');
assert.equal(hole({}, [2, 5, 5, 6]).sideScores[1], 65, 'an eagle flips once');
{ // the pair that gets flipped can lose a hole it was winning
  const e = hole({}, [3, 8, 4, 5]);
  assert.deepEqual([e.sideScores, e.result], [[38, 54], 1]);
}
assert.deepEqual([hole({}, [4, 5, 5, 4]).result, hole({}, [4, 5, 5, 4]).holePtsA], [0, 0], 'equal numbers: no points');
{ // the maximum caps what counts, before the number is made
  const e = hole({ daytonaCap: 9 }, [12, 4, 4, 5]);
  assert.deepEqual([e.sideScores, e.nets[0], e.counts[0]], [[49, 45], 12, 9]);
  assert.equal(hole({ daytonaCap: 9 }, [3, 5, 12, 4]).sideScores[1], 94, 'a capped number can be flipped');
}
{ // every edit = playing it that way from the start, and pick-ups stay
  const hs = [[4, 5, 5, 6], [3, 5, 5, 6], [4, 4, 4, 4], [10, 4, 4, 5]], g = play(start('daytona'), ...hs);
  assert.deepEqual(g.teamPts, [11 + 30, 59]);
  g.log[3].pickups = [true, false, false, false];
  for (let i = 0; i < hs.length; i++) {
    const changed = hs.map((h, k) => (k === i ? [6, 6, 3, 4] : h));
    const edited = S.editHole(g, i, changed[i]);
    assert.deepEqual(edited.log[3].pickups, [true, false, false, false]);
    delete edited.log[3].pickups;
    assert.deepEqual(edited, play(start('daytona'), ...changed));
  }
  const m = board(g);
  assert.deepEqual(m.cols.map(c => c.total), ['41', '59']);
  assert.deepEqual(m.rows.slice(0, 4).map(r => r.right), ['+11', '+30', '0', '−59']);
  assert.deepEqual(m.rows[9].cells, [41, 59], 'OUT adds up points, not numbers');
  assert.match(m.rows[1].cells[1].text, /^65<sup class="is-flip">F/);
  assert.match(B.holeDetail(g, 1, { first: i => names[i], side: s => `P${s}` })[3].sub, /56 flipped by Steve’s birdie/);
}

// ── Shamble ──────────────────────────────────────────────────────
{ // par 4: 3, 4, 5, 6 are worth 3, 2, 1, 0
  const g = play(start('shamble'), [3, 4, 5, 6, 0], [6, 4, 4, 4, 2]);
  assert.deepEqual([g.log[0].holeB2, g.log[0].counted, g.groupTotal, g.totals], [5, [0, 1], 9, [3, 4, 3, 2]]);
  assert.deepEqual(S.drivesUsed(g), [1, 0, 1, 0]);
  assert.match(board(g).legend, /Drives used: Steve 1, Alex 0, Jamie 1, Chris 0/);
}
assert.equal(play(start('shamble', {}, 2), [3, 5, -1]).log[0].holeB2, 4, 'both count for two players');
{
  const one = play(start('shamble', { shamblePairs: true, shambleCount: 1 }), [3, 5, 4, 4, 1, -1]).log[0];
  assert.deepEqual([one.sideScores, one.counted, one.drives, one.result], [[3, 2], [0, 2], [1, -1], 1]);
  const both = play(start('shamble', { shamblePairs: true, shambleCount: 2 }), [3, 5, 4, 4, 1, -1]).log[0];
  assert.deepEqual([both.sideScores, both.counted, both.result], [[4, 4], [0, 1, 2, 3], 0]);
}
{ // shots come from the full playing handicap: 20 is two on the two hardest holes
  const g = play(start('shamble', { playingHandicaps: [20, 0, 0, 0] }), [6, 6, 6, 6, 0]);
  assert.deepEqual([g.log[0].extras, g.log[0].holePts], [[2, 0, 0, 0], [2, 0, 0, 0]]);
}
for (const o of [{}, { shamblePairs: true, shambleCount: 1 }]) { // edits, drives included
  const d = o.shamblePairs ? [0, 2] : [3], hs = [[3, 4, 5, 6, ...d], [4, 4, 4, 4, ...d], [5, 5, 3, 4, ...d]];
  const changed = [hs[0], [6, 3, 6, 6, ...d.map(() => -1)], hs[2]];
  assert.deepEqual(S.editHole(play(start('shamble', o), ...hs), 1, changed[1]), play(start('shamble', o), ...changed));
}
assert.equal(S.buildScorecardRows(play(start('shamble'), [3, 4, 5, 6, 0]))[0].players[0].isBest, true);
console.log('daytona and shamble tests passed');
