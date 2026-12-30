// Two singles matches on one card. Run: node tests/singles-group.test.mjs
import assert from 'node:assert/strict';
import { buildInitialState, processHole, editHole, singlesParts, singlesNeeds, singlesOver, openSinglesHole, withSingle, buildScorecardRows } from '../scoring.js';
import { teeGroup, teeGroupNo, teeGroupAt } from '../js/cup.js';
import { groupCard, matchRun } from '../js/standings.js';

const par = Array(18).fill(4), si = Array.from({ length: 18 }, (_, i) => i + 1), names = ['Steve', 'Ann', 'Philip', 'Ben'];
// Steve gives Ann 3 shots; Philip gets 2 from Ben. The two matches never share shots.
const fresh = () => ({ ...buildInitialState({ format: 'singles', names, handicapIndexes: [5, 8, 12, 10], playingHandicaps: [5, 8, 12, 10], matchHandicaps: [0, 3, 2, 0], si, par, numHoles: 18, holeOffset: 0, courseName: 'X', teeName: 'W' }), tourn: { group: 'g1', groups: ['g1', 'g2'], ids: ['s', 'a', 'p', 'b'], settings: {} } });
const play = (gs, list) => list.reduce(processHole, gs);

// Each match is scored exactly as it would be on its own
let gs = play(fresh(), [[4, 4, 5, 4], [4, 5, 4, 4], [4, 6, 4, 4]]), [m1, m2] = singlesParts(gs);
assert.deepEqual(m1.log.map(e => e.result), [-1, 0, 1]); assert.deepEqual(m2.log.map(e => e.result), [0, 1, 0]);
assert.deepEqual([m1.matchScore, m2.matchScore], [0, 1]); assert.deepEqual([m1.names, m2.names], [['Steve', 'Ann'], ['Philip', 'Ben']]);
assert.deepEqual([m1.tourn.group, m1.tourn.ids, m2.tourn.group, m2.tourn.ids], ['g1', ['s', 'a'], 'g2', ['p', 'b']]);
const alone = [[4, 4], [4, 5], [4, 6]].reduce(processHole, buildInitialState({ format: 'match', names: names.slice(0, 2), handicapIndexes: [5, 8], playingHandicaps: [5, 8], matchHandicaps: [0, 3], si, par, numHoles: 18, holeOffset: 0 }));
assert.deepEqual(m1.log, alone.log); assert.equal(m1.matchScore, alone.matchScore);
assert.deepEqual(groupCard(m2, { settings: { cup: true, game: 'match' }, ids: m2.tourn.ids, group: 'g2' }).units.map(u => [u.key, u.v]), [['blue', [0, 1, 0]], ['red', [0, -1, 0]]]);

// Match 1 is won 3&2 on 16; match 2 goes on to 18
const H = [4, 4, 4, 4], W = [3, 5, 4, 4];
gs = fresh(); gs.matchHandicaps = [0, 0, 0, 0];
gs = play(gs, [W, W, W, ...Array(12).fill(H)]);
assert.equal(singlesNeeds(gs, 0, 15), true, '3 up with 3 to play is dormie, not won');
gs = play(gs, [H]); [m1, m2] = singlesParts(gs);
assert.deepEqual([matchRun(m1.log.map(e => e.result), 18).over, matchRun(m2.log.map(e => e.result), 18).over], [true, false]);
assert.deepEqual([singlesNeeds(gs, 0, 16), singlesNeeds(gs, 1, 16), singlesOver(gs)], [false, true, false]);
gs = play(gs, [[null, null, 3, 4], [null, null, 4, 4]]); [m1, m2] = singlesParts(gs);
assert.deepEqual([m1.log.length, m1.matchScore, m2.log.length, m2.matchScore], [16, 3, 18, 1]);
assert.equal(singlesOver(gs), true); assert.equal(openSinglesHole(gs), -1);
assert.deepEqual(gs.log[16].results, [null, 1]); assert.equal(buildScorecardRows(gs).length, 18);

// A change to an early hole reopens match 1, which then needs its last two holes
let ed = editHole(gs, 0, [5, 3, 4, 4]);
assert.equal(singlesParts(ed)[0].matchScore, 1); assert.equal(openSinglesHole(ed), 16); assert.equal(singlesOver(ed), false);
ed = editHole(ed, 16, withSingle(ed.log[16].grosses, 0, [4, 4])); assert.equal(openSinglesHole(ed), 17);
ed = editHole(ed, 17, withSingle(ed.log[17].grosses, 0, [4, 4])); assert.equal(openSinglesHole(ed), -1);
assert.deepEqual(ed.log[17].grosses, [4, 4, 4, 4]); assert.equal(singlesParts(ed)[1].matchScore, 1, 'match 2 is untouched');

// Both won early: nothing left to score. And a match scored on another phone now needs nothing here
gs = play({ ...fresh(), matchHandicaps: [0, 0, 0, 0] }, Array(10).fill([3, 4, 5, 4])); assert.equal(singlesOver(gs), true);
gs = { ...play(fresh(), [H]), stopped: [false, true] }; assert.equal(singlesNeeds(gs, 1, 1), false);
gs = processHole(gs, [4, 4, null, null]); assert.equal(openSinglesHole(gs), -1); assert.deepEqual(singlesParts(gs).map(p => p.log.length), [2, 1]);
assert.deepEqual(withSingle(null, 1, [4, 5]), [null, null, 4, 5]);

// Matches 1 and 2 are group 1, 3 and 4 group 2, and an odd last match is a group of its own
const r = n => ({ game: 'singles', groups: Array.from({ length: n }, (_, i) => ({ id: `g${i + 1}` })) }), ids = (n, g) => teeGroup(r(n), g).map(x => x.id);
assert.deepEqual([ids(4, 'g1'), ids(4, 'g2'), ids(4, 'g3'), ids(5, 'g5'), ids(1, 'g1'), ids(4, 'zz')], [['g1', 'g2'], ['g1', 'g2'], ['g3', 'g4'], ['g5'], ['g1'], []]);
assert.deepEqual([1, 2, 3, 4, 5].map(i => teeGroupNo(r(5), `g${i}`)), [1, 1, 2, 2, 3]); assert.equal(teeGroupAt(1, 5, 4), 3);
assert.deepEqual(teeGroup({ game: 'betterball', groups: [{ id: 'g1' }, { id: 'g2' }] }, 'g2').map(x => x.id), ['g2']);
console.log('singles group ok');
