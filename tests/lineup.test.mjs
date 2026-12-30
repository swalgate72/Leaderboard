// A captain's picks (js/lineup.js). Run: node tests/lineup.test.mjs
import assert from 'node:assert/strict';
import { put, bench, meet, trade, deal, fitted, benchOf, pairsIn } from '../js/lineup.js';
const N = null, own = [...'abcdefg'];
assert.deepEqual(put([N, N, N, N], 'a', 2), [N, N, 'a', N]);
assert.deepEqual(put(['a', 'b', N, N], 'c', 0), ['c', 'b', N, N], 'from the bench: the other one is rested');
assert.deepEqual(put(['a', 'b', 'c', N], 'a', 2), ['c', 'b', 'a', N], 'in a match: they swap'); assert.equal(put(['a', N], 'a', 0), null);
assert.deepEqual(bench(['a', 'b'], 'b'), ['a', N]); assert.equal(bench(['a', N], 'b'), null);
assert.deepEqual(meet([N, N, N, N], 2, 'a', 'b'), ['b', 'a', N, N], 'two on the bench make the first free match');
assert.deepEqual(meet(['c', N, N, N], 2, 'a', 'b'), ['c', N, 'b', 'a']); assert.deepEqual(meet(['c', N, N, N], 2, 'a', 'c'), ['c', 'a', N, N]);
assert.equal(meet(['c', N, 'd', N], 2, 'a', 'b'), null, 'no free match'); assert.deepEqual(meet(['c', 'd', N, N], 2, 'a', 'd'), ['c', 'a', N, N]);
assert.equal(meet(['a', 'b', N, N], 2, 'a', 'b'), null, 'already together'); assert.deepEqual(meet(['a', 'b', N, N], 2, 'a', 'c'), ['c', 'b', N, N]); assert.deepEqual(meet(['a', 'b'], 1, 'a', 'b'), ['b', 'a']); assert.equal(meet(['a'], 1, 'b', 'c'), null);
assert.deepEqual(trade(['a', 'b', 'c', 'd'], 2, 0, 1), ['c', 'd', 'a', 'b']); assert.equal(trade(['a', 'b'], 1, 0, 2), null);
for (let i = 0; i < 50; i++) { const s = deal(own, 4, ['g', 'f']); assert.equal(new Set(s).size, 4); assert.ok(s.includes('g') && s.includes('f')); assert.equal(benchOf(s, own).length, 3); }
assert.deepEqual(fitted(['a', 'z', 'a', 'b', 'c'], 4, own), ['a', N, N, 'b']); assert.deepEqual(deal(['a'], 2).filter(Boolean), ['a']);
assert.deepEqual(pairsIn(['b', 'a', 'c', N], 2), ['a+b']); assert.deepEqual(pairsIn(['a', 'b'], 1), []);
console.log('lineup ok');
