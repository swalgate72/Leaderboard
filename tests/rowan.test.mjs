// Rowan rules, edits, level finishes, play-offs and board. Run: node tests/rowan.test.mjs
import assert from 'node:assert/strict';
import * as S from '../scoring.js';
import * as B from '../js/board.js';
import * as F from '../js/formats.js';
import * as U from '../js/setup.js';

const names = ['Ann', 'Bob', 'Cat'];
const start = (o = {}) => S.buildInitialState({
  format: 'rowan', names, handicapIndexes: [0, 0, 0], playingHandicaps: [0, 0, 0], matchHandicaps: [0, 0, 0],
  si: Array.from({ length: 18 }, (_, i) => i + 1), par: Array(18).fill(4), numHoles: 18, holeOffset: 0, rowanTwoUp: false, ...o });
const two = o => start({ rowanTwoUp: true, ...o });
const play = (s, holes) => holes.reduce((g, h) => S.processHole(g, h), s);
const now = g => { const { solo, lead, points } = S.rowanBefore(g); return [solo, lead, points.join('')]; };
const A = [3, 4, 4], Bo = [4, 3, 4], C = [4, 4, 3], tie = [4, 4, 5];
const label = { first: i => names[i], side: s => `P${s}` };

// ── Standard ─────────────────────────────────────────────────────
assert.deepEqual(now(play(start(), [tie])), [null, 0, '000'], 'a tie for lowest starts nothing');
assert.deepEqual(now(play(start(), [A])).slice(0, 2), [0, 1], 'first outright winner is solo at 1 up');
assert.deepEqual(now(play(start(), [A, A])).slice(0, 2), [0, 2]);
assert.deepEqual(now(play(start(), [A, A, C])).slice(0, 2), [0, 1], 'the better ball of the two beats the solo player');
assert.deepEqual(now(play(start(), [A, [4, 6, 4]])).slice(0, 2), [0, 1], 'halved with the better ball');
assert.deepEqual(now(play(start(), [A, C])), [null, 0, '000'], 'back to all square');
assert.deepEqual(now(play(start(), [A, C, C])).slice(0, 2), [2, 1], 'anyone can be next');

// ── Two-up ───────────────────────────────────────────────────────
assert.deepEqual(now(play(two(), [A, A])), [0, 2, '200']);
assert.deepEqual(now(play(two(), [A, Bo, A])), [null, 0, '210'], '2–1–0 does not trigger');
assert.deepEqual(now(play(two(), [A, Bo, C, A, A])), [0, 2, '311']);
assert.deepEqual(now(play(two(), [A, Bo, A, Bo, A])), [null, 0, '320']);
assert.deepEqual(now(play(two(), [A, A, C, Bo])), [null, 0, '000'], 'points are cleared at all square');
assert.deepEqual(now(play(two(), [A, A, C, Bo, A])), [null, 0, '100']);

// Net scores decide
assert.deepEqual(play(start({ matchHandicaps: [1, 0, 0] }), [[4, 4, 4]]).log[0].winners, [0]);

// ── Every edit equals playing it that way ────────────────────────
for (const make of [start, two]) {
  const holes = Array.from({ length: 18 }, (_, h) => [0, 1, 2].map(i => 3 + ((h * h + h * 5 + i * 7) % 4)));
  const g = play(make(), holes);
  for (let h = 0; h < 18; h++) {
    const changed = holes.map((x, k) => (k === h ? [...x].reverse() : x));
    assert.deepEqual(S.editHole(g, h, changed[h]), play(make(), changed));
  }
}
{ // an early edit changes who is solo from then on
  const same = [4, 4, 4], g = play(start(), [A, same, same]);
  assert.deepEqual(now(S.editHole(g, 0, C)).slice(0, 2), [2, 1]);
  assert.equal(S.editHole(g, 0, C).log[2].solo, 2);
}

// ── The finish ───────────────────────────────────────────────────
const level = Array(17).fill(tie);
{
  const last = play(start(), [...level, Bo]);
  assert.deepEqual([S.rowanScores(last), last.log[17].starts, S.rowanLevel(last)], [[0, 1, 0], true, []], 'winning the last hole wins the game');
  assert.deepEqual(S.rowanLevel(play(start(), [...level, tie])), [0, 1, 2]);
  assert.deepEqual(S.rowanLevel(play(start(), level)), [], 'not finished yet');
  assert.deepEqual(S.rowanLevel(play(two(), [A, ...level])), [], 'most points wins in Two-up');
  assert.deepEqual(S.rowanScores(play(two(), [A, ...level])), [1, 0, 0]);
  assert.deepEqual(S.rowanLevel(play(two(), [A, Bo, ...level.slice(1)])), [0, 1], 'only those on most points are level');
}

// ── Play-off ─────────────────────────────────────────────────────
{
  const g = play(start({ matchHandicaps: [0, 0, 2] }), Array(18).fill([4, 4, 4]).map((x, h) => (h < 2 ? [4, 4, 5] : x)));
  const po = holes => S.rowanPlayoff({ ...g, playoff: holes }), all = [0, 1, 2];
  assert.deepEqual(po(undefined), { players: all, winner: null, holes: [], pending: null });
  assert.equal(po([{ h: 6, players: all }]).pending, 6);
  assert.equal(po([{ h: 6, players: all, grosses: [4, 3, 4] }]).winner, 1);
  assert.equal(po([{ h: 0, players: all, grosses: [4, 4, 4] }]).winner, 2, 'shots count in the play-off');
  const one = { h: 6, players: all, grosses: [3, 3, 4] };
  assert.deepEqual(po([one]).players, [0, 1], 'the highest drops out');
  assert.equal(po([one, { h: 7, players: [0, 1], grosses: [5, 4] }]).winner, 1);
  // An edit that settles the round sets the play-off aside; undoing the edit brings it back
  const done = { ...g, playoff: [{ ...one, grosses: [4, 3, 4] }] }, edited = S.editHole(done, 17, [3, 4, 4]);
  assert.equal(S.rowanPlayoff(edited).winner, null);
  assert.deepEqual(S.editHole(edited, 17, [4, 4, 4]), done);
}

// ── Board and card ───────────────────────────────────────────────
{
  const g = play(two(), [A, Bo, A, A, tie]), m = B.boardModel(g, label);
  assert.deepEqual(m.cols.map(c => `${c.label} ${c.total}`), ['Ann 2 UP', 'Bob –', 'Cat –']);
  assert.deepEqual(m.rows.slice(0, 6).map(r => r.right), ['1–0–0', '1–1–0', '2–1–0', 'A 2 UP', 'A 2 UP', '']);
  assert.deepEqual(m.rows[4].cells.map(c => c.win), [false, false, false], 'a halved hole has no shading');
  assert.deepEqual(B.holeDetail(g, 4, label).map(r => r.name), ['Ann, on their own', 'Bob', 'Cat']);
  assert.equal(B.holeDetail(g, 17, label).length, 3);
  const pair = play(start(), [A, C]);
  assert.deepEqual(B.boardModel(pair, label).cols.map(c => c.total), ['AS', 'AS', 'AS']);
  assert.deepEqual(pair.log[1].winners, [2], 'only the counting score is shaded');
  assert.equal(S.buildScorecardRows(g)[3].extra, 'Ann 2 UP');
}

// ── Setup ────────────────────────────────────────────────────────
{
  const flow = { ...U.gameDefaults(F.gameById('rowan')), size: 3 }, from = [20, 13, 10];
  assert.deepEqual(U.flowHandicaps(flow, from).units.map(u => u.shots), [9, 3, 0]);
  assert.deepEqual(U.roundPlan({ ...flow, twoUp: true }, from).options, { allowancePct: 90, rowanTwoUp: true, rowanGross: false });
}

// From the test of 23 December: Ann wins 1 and 2, the pair win 3 and 4, Ann wins 5 and 6. Changing hole 1
// to a tie leaves Ann 2 up by a different route: 1–1–1 after four holes, then 3–1–1, which starts 1 vs 2.
{
  const g = play(two(), [A, A, Bo, C, A, A]), out = S.editHole(g, 0, [5, 4, 4]);
  assert.deepEqual([now(g), now(out)], [[0, 2, '200'], [0, 2, '311']]);
  assert.deepEqual(out.log.map(e => e.after), play(two(), [[5, 4, 4], A, Bo, C, A, A]).log.map(e => e.after));
  assert.deepEqual([S.rowanBefore(g, 4).solo, S.rowanBefore(out, 4).points], [null, [1, 1, 1]]);
}
console.log('rowan tests passed');
