// The pure half of js/dual.js. Run: node tests/dual.test.mjs
import assert from 'node:assert/strict';
import { holeKey, keyText, differText, sideOf, placeIn, joinLog, toAdopt, toFill, isOff, disputes } from '../js/dual.js';
import { matchState, cupScore } from '../js/cup.js';
import { groupStates } from '../js/standings.js';

// What has to match: the scores, not whose drive was used
const names = ['A', 'B', 'C', 'D'];
assert.equal(holeKey({ format: 'betterball', names }, { grosses: [4, 5, 4, 6] }), '4-5-4-6');
assert.equal(holeKey({ format: 'greensomes', names }, { grosses: [4, 5, 1, 2] }), '4-5');
assert.equal(holeKey({ format: 'texas', texasScoringFmt: 'match', names }, { grosses: [null, null, -1, -1, 1] }), 'c1');
assert.equal(holeKey({ format: 'texas', texasScoringFmt: 'stableford', names }, { grosses: [4, 2] }), '4');
assert.equal(holeKey({ format: 'shamble', names: names.slice(0, 3) }, { grosses: [4, 5, 6, 0] }), '4-5-6');
assert.equal(keyText('4-5-4-6', { pairs: true }), '4-5 v 4-6'); assert.equal(keyText('4-5-4-6'), '4-5-4-6'); assert.equal(keyText('c1', { sides: ['Blue', 'Red'] }), 'Red conceded');
assert.equal(differText(7, '4-5', '4-4', { a: 'Blue', b: 'Red' }), 'Hole 7 differs – Blue entered 4-5, Red entered 4-4.');

// Sides, and who can score
const cup = { cup: {}, settings: {} }, solo = { settings: { game: 'stableford' } }, pairs = { settings: { game: 'betterball' } }, g = { id: 'g1', players: names };
assert.deepEqual(names.map(n => sideOf(cup, g, n)), ['a', 'a', 'b', 'b']); assert.equal(sideOf(solo, g, 'A'), null); assert.equal(sideOf(pairs, g, 'D'), 'b'); assert.equal(sideOf(cup, g, 'Z'), null);
const on = (id, x = {}) => ({ id, name: id, on: true, named: false, ...x });
assert.equal(placeIn({ t: cup, g, me: 'B' }).side, 'a');
assert.deepEqual(placeIn({ t: cup, g, me: 'B', seats: { a: on('A') } }, () => 'Blue'), { side: null, why: 'A is scoring for Blue', self: false, may: [] });
assert.equal(placeIn({ t: cup, g, me: 'A', seats: { a: on('A') } }).self, true);
assert.equal(placeIn({ t: cup, g, me: 'Z', seats: { b: on('Z', { on: false, named: true }) } }).side, 'b', 'chosen, though not playing');
assert.equal(placeIn({ t: cup, g, me: 'Z' }).side, null); assert.deepEqual(placeIn({ t: cup, g, me: 'Z', cap: 'red' }).may, ['b']); assert.deepEqual(placeIn({ t: cup, g, org: true }).may, ['a', 'b']);
assert.equal(placeIn({ t: solo, g, me: 'C', seats: { a: on('A') } }).side, 'b'); assert.match(placeIn({ t: solo, g, me: 'C', seats: { a: on('A'), b: on('B') } }).why, /two scorers/);

// Joining late: what the other scorer has is borrowed, in the order played
const e = k => ({ g: k.split('-').map(Number), k }), v = (x = {}) => ({ side: 'b', st: '', start: 12, a: {}, b: {}, fix: {}, ...x });
let j = joinLog(v({ a: { 2: e('4-4'), 3: e('5-4'), 4: e('3-3') } }), 9, 9);
assert.deepEqual([j.start, j.log.map(x => x.g.join('-')), j.borrowed], [12, ['4-4', '5-4', '3-3'], { 2: '4-4', 3: '5-4', 4: '3-3' }]);
assert.equal(joinLog(v({ a: { 2: e('4-4') } }), 9, 9).log.length, 0, 'one hole behind is only slower');
j = joinLog(v({ start: 1, a: { 0: e('4-4'), 1: e('4-4'), 2: e('9-9'), 3: e('4-4') }, b: { 0: e('4-5') }, fix: { 2: e('3-3') } }), 18, 0);
assert.deepEqual([j.log.map(x => x.g.join('-')), j.borrowed], [['4-5', '4-4', '3-3', '4-4'], { 1: '4-4', 3: '4-4' }]);
// Around the turn
assert.deepEqual(Object.keys(joinLog(v({ start: 18, a: { 17: e('4'), 0: e('5'), 1: e('6') } }), 18, 0).borrowed), ['0', '1', '17']);

// Scored while the check was off: always filled in, and never something to check
const off = k => ({ ...e(k), off: 1 }), gone = v({ start: 1, a: { 0: e('4-4'), 1: off('5-4'), 2: off('3-3'), 3: e('4-4') }, b: { 0: e('4-4') } });
j = joinLog(gone, 18, 0); assert.deepEqual([j.log.length, Object.keys(j.borrowed)], [3, ['1', '2']], 'and one hole behind them is still only slower');
assert.equal(isOff(gone, 1), true); assert.equal(isOff(gone, 0), false); assert.equal(isOff(gone, 3), false);
assert.deepEqual(toFill(gone, { 0: '4-4' }, 18, 0).map(x => [x.i, x.k]), [[1, '5-4'], [2, '3-3']]); assert.deepEqual(toFill(gone, {}, 18, 0), []);
assert.deepEqual(toFill(v({ start: 1, a: { 7: off('4'), 8: off('4') } }), Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(i => [i, '4'])), 9, 0).map(x => x.i), [7], 'the last hole is left to its scorer');
assert.deepEqual(toAdopt(gone, { 0: '4-4', 1: '9-9' }).map(x => [x.i, x.k, x.why]), [[1, '5-4', 'borrowed']]);

// Only settled holes are changed on this phone, never one still in dispute
const view = v({ st: '2xo1', start: 1, a: { 0: e('4-4'), 1: e('4-5'), 2: e('4-4'), 3: e('5-5') }, b: { 0: e('4-4'), 1: e('4-4') }, fix: { 2: e('3-3') } });
assert.deepEqual(toAdopt(view, { 0: '4-5', 1: '4-4', 2: '4-4', 3: '4-4' }, { 3: '4-4' }).map(x => [x.i, x.k, x.why]), [[0, '4-4', 'agreed'], [2, '3-3', 'fix'], [3, '5-5', 'borrowed']]);
assert.deepEqual(toAdopt(view, { 0: '4-4', 1: '9-9' }), []); assert.deepEqual(disputes(view), [1]);

// A match won on a hole that differs is not over, and gives no point, until it is settled or the round is closed
const live = (x, status = 'open') => { const won = Array(10).fill(1); return { t: { cup: {}, settings: {}, rounds: [{ n: 1, status, holes: 18, groups: [g] }] }, scores: { 1: { g1: { thru: 10, sent: true, units: [{ key: 'blue', v: won }, { key: 'red', v: won.map(() => -1) }], dual: { st: '2'.repeat(10), ...(x ? { x } : {}) } } } } }; };
const m = l => matchState(l, l.t.rounds[0], g);
assert.equal(m(live()).state, 'final'); assert.equal(groupStates(live(), 1)[0].state, 'in');
assert.deepEqual([m(live({ 9: { a: '4', b: '5' } })).state, m(live({ 9: {} })).points, m(live({ 9: {} })).unsure], ['live', null, [9]]); assert.equal(cupScore(live({ 9: {} })).score.blue, 0); assert.equal(groupStates(live({ 9: {} }), 1)[0].state, 'scored');
assert.equal(m(live({ 9: {} }, 'closed')).state, 'final');
console.log('dual ok');
