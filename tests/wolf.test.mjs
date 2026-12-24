// Wolf rules, rotation, catch-up, edits and board. Run: node tests/wolf.test.mjs
import assert from 'node:assert/strict';
import * as S from '../scoring.js';
import * as B from '../js/board.js';
import * as F from '../js/formats.js';
import * as U from '../js/setup.js';

const names = ['Ann', 'Bob', 'Cat', 'Dan'], LONE = S.LONE_WOLF;
const start = (n, o = {}) => S.buildInitialState({
  format: 'wolf', names: names.slice(0, n), handicapIndexes: Array(n).fill(0), playingHandicaps: Array(n).fill(0), matchHandicaps: Array(n).fill(0),
  si: Array.from({ length: 18 }, (_, i) => i + 1), par: Array(18).fill(4), numHoles: 18, holeOffset: 0, ...(n === 4 ? { wolfCatchUp: true } : {}), ...o });
const now   = start;
const play  = (s, holes) => holes.reduce((g, h) => S.processHole(g, h), s);
const first = (n, grosses, o) => play(start(n, o), [grosses]).log[0];
const wolf  = (g, h) => S.wolfOnHole(g, h).wolf;
const label = g => ({ first: i => g.names[i], side: s => `P${s}` });
const halved = n => [...Array(n).fill(4), LONE];

// ── Points, 3 players. Ann is Wolf on the first hole ─────────────
assert.deepEqual(first(3, [4, 5, 5, 1]).holePts, [1, 1, 0], 'pair wins');
assert.deepEqual(first(3, [6, 4, 5, 1]).holePts, [1, 1, 0], 'the partner’s ball can win it');
assert.deepEqual(first(3, [5, 5, 4, 1]).holePts, [0, 0, 1], 'one player beats the pair');
assert.deepEqual(first(3, [4, 5, 5, LONE]).holePts, [2, 0, 0]);
assert.deepEqual(first(3, [5, 4, 6, LONE]).holePts, [0, 1, 1]);
assert.deepEqual(first(3, [4, 4, 6, LONE]).holePts, [0, 0, 0]);
// ── 4 players ────────────────────────────────────────────────────
assert.deepEqual(first(4, [4, 5, 5, 5, 2]).holePts, [1, 0, 1, 0]);
assert.deepEqual(first(4, [5, 4, 5, 6, 2]).holePts, [0, 1, 0, 1]);
assert.deepEqual(first(4, [4, 5, 5, 5, LONE]).holePts, [2, 0, 0, 0]);
assert.deepEqual(first(4, [5, 4, 6, 6, LONE]).holePts, [0, 1, 1, 1], 'all three score when a Lone Wolf loses');
assert.deepEqual(first(4, [4, 4, 6, 6, 2]).holePts, [0, 0, 0, 0]);
{ // net scores decide
  const e = first(4, [5, 4, 5, 5, LONE], { matchHandicaps: [2, 0, 0, 0] });
  assert.deepEqual([e.extras, e.best, e.result], [[1, 0, 0, 0], [4, 4], 0]);
}
assert.equal(first(4, [4, 5, 5, 5]).open, true, 'no choice, no points');
assert.equal(first(4, [4, 5, 5, 5, 0]).open, true, 'the Wolf can’t be their own partner');

// ── Blind Wolf: 3 points won, 2 each lost ───────────────────────
const BLIND = S.BLIND_WOLF, blindOn = { wolfBlind: true };
assert.deepEqual(first(4, [4, 5, 5, 5, BLIND], blindOn).holePts, [3, 0, 0, 0]);
assert.deepEqual(first(4, [5, 4, 6, 6, BLIND], blindOn).holePts, [0, 2, 2, 2]);
assert.deepEqual(first(3, [4, 5, 5, BLIND], blindOn).holePts, [3, 0, 0]);
assert.deepEqual(first(3, [5, 4, 6, BLIND], blindOn).holePts, [0, 2, 2]);
assert.deepEqual(first(4, [4, 4, 6, 6, BLIND], blindOn).holePts, [0, 0, 0, 0]);
{ // changing the choice on a played hole rescores it, and the board and hole detail name it
  const g = play(start(4, blindOn), [[4, 5, 5, 5, BLIND], [4, 3, 5, 5, LONE]]), m = B.boardModel(g, label(g));
  assert.deepEqual(g.totals, [3, 2, 0, 0]);
  assert.deepEqual(S.editHole(g, 0, [4, 5, 5, 5, LONE]).totals, [2, 2, 0, 0]);
  assert.deepEqual(m.rows.slice(0, 2).map(r => r.right), ['A blind', 'B alone']);
  assert.equal(B.holeDetail(g, 0, label(g)).at(-1).name, 'Ann, Blind Wolf');
  assert.deepEqual([S.wolfRecord(g)[0].alone, S.wolfRecord(g)[0].aloneWon], [1, 1]);
}

// ── Rotation and tee order ───────────────────────────────────────
{
  const g = start(3);
  assert.deepEqual([0, 1, 2, 3, 16, 17].map(h => wolf(g, h)), [0, 1, 2, 0, 1, 2], 'three players: no catch-up');
  assert.deepEqual([0, 1].map(h => S.wolfOnHole(start(4), h).order), [[1, 2, 3, 0], [2, 3, 0, 1]], 'Wolf last; last hole’s Wolf before that');
  assert.equal(S.wolfOnHole(start(4), 16), null, 'a closing hole is not known until it is reached');
  assert.equal(S.wolfOnHole(start(4, { wolfCatchUp: false }), 17).wolf, 1);
}
assert.deepEqual(S.wolfHoles(4, 18, 0, true)[0], [1, 5, 9, 13]);
assert.deepEqual(S.wolfHoles(4, 18, 0, false)[0], [1, 5, 9, 13, 17]);
assert.deepEqual(S.wolfHoles(4, 9, 9, true), [[10, 14], [11, 15], [12, 16], [13, 17]]);

// ── Catch-up ─────────────────────────────────────────────────────
const lonely = (w, n = 4) => [...Array.from({ length: n }, (_, i) => (i === w ? 3 : 4)), LONE]; // the Wolf wins alone
const sixteen = [0, 1, 2, 3].flatMap(r => [0, 1, 2, 3].map(w => (r === 0 && w !== 2 ? lonely(w) : halved(4))));
{ // Cat has 0 and the others 2 each. Rounds started before rules version 7 keep the usual order on a tie
  const start = (n, o) => ({ ...now(n, o), rulesVersion: 6 });
  const g = play(start(4), sixteen), on = S.wolfOnHole(g, 16);
  assert.deepEqual(g.totals, [2, 2, 0, 2]);
  assert.deepEqual([on.wolf, on.by, on.next, on.order], [2, 'catch-up', 0, [1, 3, 0, 2]]);
  assert.equal(S.wolfOnHole(play(start(4), Array(16).fill(halved(4))), 16).by, 'tied');
  assert.equal(wolf(play(start(4), Array(16).fill(halved(4))), 16), 0, 'tied: the order stands');
  // Nine holes: only the last
  const nine = play(start(4, { numHoles: 9 }), sixteen.slice(0, 8));
  assert.deepEqual([S.wolfOnHole(nine, 7).by, S.wolfOnHole(nine, 8).wolf], ['rotation', 2]);

  // Played on: Cat wins 17 alone, so all are level and 18 goes back to the order (Bob)
  const full = S.processHole(S.processHole(g, [4, 4, 3, 4, LONE, 2]), [4, 3, 4, 4, LONE, 1]);
  assert.deepEqual(full.totals, [2, 4, 2, 2]);
  assert.equal(S.openWolfHole(full), -1);

  // Editing hole 2 leaves Bob with fewest: hole 17 has a new Wolf and must be chosen again
  const edited = S.editHole(full, 1, [4, 4, 4, 4, LONE]);
  assert.deepEqual([edited.log[16].by, wolf(edited, 16)], ['tied', 0], 'Bob and Cat tie on 0');
  assert.deepEqual([S.openWolfHole(edited), edited.log[16].holePts], [16, [0, 0, 0, 0]]);
  // Undoing the edit brings everything back, choices included
  assert.deepEqual(S.editHole(edited, 1, full.log[1].grosses), full);
  // Choosing again closes the hole, and 18 is worked out afresh
  const again = S.editHole(edited, 16, [4, 4, 3, 4, 2, 0]);
  assert.deepEqual([again.log[16].open, again.log[16].holePts], [undefined, [1, 0, 1, 0]]);
  assert.equal(again.log[17].wolf, 1);
}

// ── Catch-up ties, rules version 7: the next in the order among those tied ──
{
  // Ann won hole 1 alone and everything else was halved: Bob, Cat and Dan are level on 0
  const g = play(start(4), [lonely(0), ...Array(15).fill(halved(4))]), on = S.wolfOnHole(g, 16);
  assert.deepEqual([g.totals, on.next, on.wolf, on.by, on.tied, on.order], [[2, 0, 0, 0], 0, 1, 'tied', [1, 2, 3], [0, 3, 2, 1]]);
  // Hole 18 is Bob's by the order. He has just won 17, so Cat is next of those tied
  const h18 = S.wolfOnHole(S.processHole(g, [4, 3, 4, 4, LONE, 1]), 17);
  assert.deepEqual([h18.next, h18.wolf], [1, 2]);
  assert.equal(wolf(play(start(4), Array(16).fill(halved(4))), 16), 0, 'all level: the order stands');
  // An edit keeps the round's own rules
  const old = play({ ...start(4), rulesVersion: 6 }, [lonely(0), ...Array(15).fill(halved(4))]);
  assert.deepEqual([wolf(old, 16), wolf(S.editHole(old, 3, halved(4)), 16), wolf(S.editHole(g, 3, halved(4)), 16)], [0, 0, 1]);
}

// ── Tee order: the others change places each time the same player is Wolf ──
{
  const tee = (g, h) => S.wolfOnHole(g, h).order, off = start(4, { wolfCatchUp: false });
  assert.deepEqual([0, 4, 8, 12, 16].map(h => tee(off, h)), [[1, 2, 3, 0], [2, 3, 1, 0], [3, 1, 2, 0], [1, 3, 2, 0], [3, 2, 1, 0]], 'Steve’s example: holes 1, 5, 9, 13');
  for (const w of [0, 1, 2, 3]) assert.equal(new Set([0, 1, 2, 3].map(t => String(tee(off, w + t * 4)))).size, 4, 'four turns, four orders');
  assert.deepEqual([0, 3, 6].map(h => tee(start(3), h)), [[1, 2, 0], [2, 1, 0], [1, 2, 0]]);
  // Catch-up: Cat is Wolf on 17 and 18, a fifth and sixth order after four turns
  const g = play(start(4), [0, 1, 2, 3].flatMap(r => [0, 1, 2, 3].map(w => (r === 0 && w !== 2 ? lonely(w) : halved(4)))));
  const all = [2, 6, 10, 14, 16].map(h => tee(g, h)).concat([tee(S.processHole(g, halved(4)), 17)]);
  assert.deepEqual([all.every(o => o[3] === 2), new Set(all.map(String)).size], [true, 6]);
  assert.deepEqual(tee({ ...off, rulesVersion: 7 }, 4), [1, 2, 3, 0], 'a round already started keeps its order');
}

// ── Every edit equals playing it that way ────────────────────────
for (const n of [3, 4]) {
  const holes = Array.from({ length: 18 }, (_, h) => [...Array.from({ length: n }, (_, i) => 3 + ((h * 7 + i * 5) % 4)), h % 3 ? LONE : (h + 1) % n]);
  const g = play(start(n), holes);
  for (const h of [0, 5, 15, 16, 17]) {
    const changed = holes.map((x, k) => (k === h ? [...x.slice(0, n).reverse(), LONE] : x));
    assert.deepEqual(S.editHole(g, h, changed[h]), play(start(n), changed));
  }
  assert.deepEqual(g.totals, g.names.map((_, i) => g.log.reduce((t, e) => t + e.holePts[i], 0)));
  assert.equal(S.wolfRecord(g).reduce((t, r) => t + r.holes, 0), 18);
}

// ── Board ────────────────────────────────────────────────────────
{
  const g = play(start(4), [[4, 5, 5, 5, LONE], [4, 3, 5, 5, 0]]), m = B.boardModel(g, label(g));
  assert.deepEqual(m.cols.map(c => `${c.label} ${c.total}`), ['Ann 3', 'Bob 1', 'Cat 0', 'Dan 0']);
  assert.deepEqual(m.rows.slice(0, 3).map(r => r.right), ['A alone', 'B', '']);
  assert.match(m.legend, /Next Wolf: Cat/);
  assert.deepEqual(B.holeDetail(g, 1, label(g)).map(r => r.name), ['Cat', 'Dan', 'Ann, Wolf Pack', 'Bob, Wolf']);
  assert.deepEqual(B.holeDetail(g, 17, label(g)).length, 4, 'a closing hole that isn’t known yet');
}

// ── Setup ────────────────────────────────────────────────────────
{
  const flow = { ...U.gameDefaults(F.gameById('wolf')), size: 4 }, from = [20, 13, 10, 23];
  assert.deepEqual(U.flowHandicaps(flow, from).units.map(u => u.shots), [9, 3, 0, 12], '90% of the difference, as in the mock-up');
  assert.equal(U.roundPlan(flow, from).options.wolfCatchUp, true);
  assert.equal(U.roundPlan(flow, from).options.wolfBlind, false, 'off unless chosen');
  assert.equal(U.roundPlan({ ...flow, blind: true }, from).options.wolfBlind, true);
  assert.equal(U.roundPlan({ ...flow, size: 3 }, from.slice(0, 3)).options.wolfCatchUp, null);
  assert.deepEqual(U.flowHandicaps({ ...flow, gross: true }, from).units.map(u => u.shots), [0, 0, 0, 0]);
}
console.log('wolf tests passed');
