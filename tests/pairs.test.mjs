// Picking pairs: js/pairs.js, and the handicaps shown on a pair
// Run: node tests/pairs.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const v = JSON.parse(readFileSync(new URL('../version.json', import.meta.url))).build;
const P = await import(`../js/pairs.js?v=${v}`), S = await import(`../js/setup.js?v=${v}`), F = await import(`../js/formats.js?v=${v}`);
const sec = (id, pairs, singles, more) => ({ id, pairs, singles, ...more });
const show = secs => secs?.map(s => `${s.pairs.map(p => p.join('')).join(' ')}|${s.singles.join('')}`) ?? null;

// A member who has gone breaks only their own pair
assert.deepEqual(show([P.sectionOf('x', ['a', 'c', 'd', 'e'], [['a', 'b'], ['d', 'c']])]), ['dc|ae']);
assert.deepEqual(show([P.sectionOf('x', ['a', 'b'], undefined)]), ['|ab']);

// One section
const four = [sec('x', [], ['a', 'b', 'c', 'd'])], ab = P.pairUp(four, 'a', 'b');
assert.deepEqual(show(ab), ['ba|cd']);
assert.deepEqual(show(four), ['|abcd'], 'nothing is changed in place');
assert.deepEqual(show(P.pairUp(ab, 'a', 'c')), ['ac|bd'], 'onto someone alone: the old partner is let go');
assert.deepEqual(show(P.pairUp(ab, 'c', 'a')), ['bc|ad'], 'onto someone paired: they swap');
const both = P.pairUp(ab, 'c', 'd');
assert.deepEqual(show(P.pairUp(both, 'a', 'c')), ['bc da|'], 'between pairs: they swap');
assert.deepEqual(show(P.exchange(ab, 'a', 'c')), ['bc|ad']);
assert.equal(P.pairUp(ab, 'a', 'b'), null); assert.equal(P.pairUp(four, 'a', 'a'), null);
assert.deepEqual(show(P.split(both, 'b')), ['dc|ba']); assert.equal(P.split(four, 'a'), null);
assert.deepEqual(show(P.shift(both, 'd', -1)), ['dc ba|']); assert.equal(P.shift(both, 'd', 1), null);

// Sitting out: no more pairs than there are matches
const full = [sec('x', [['a', 'b']], ['c', 'd'], { max: 1 })];
assert.equal(P.pairUp(full, 'c', 'd'), null); assert.deepEqual(P.unpaired(full), []);
assert.deepEqual(show(P.pairUp(full, 'c', 'a')), ['cb|ad']);
assert.deepEqual(P.unpaired([sec('x', [], ['a', 'b', 'c'], { max: 1 })]), ['a', 'b', 'c']);

// Between groups: both stay the size they were, unless the other had an odd number
const two = [sec('g1', [['a', 'b']], ['c', 'd']), sec('g2', [], ['e', 'f', 'g', 'h'])];
assert.deepEqual(show(P.pairUp(two, 'c', 'e')), ['ab|fd', 'ec|gh']);
assert.deepEqual(show(P.pairUp(two, 'a', 'e')), ['|cdbf', 'ea|gh']);
assert.deepEqual(show(P.pairUp(two, 'e', 'a')), ['eb|cd', '|afgh']);
assert.deepEqual(show(P.pairUp([sec('g1', [], ['a', 'b', 'c', 'd']), sec('g2', [], ['e'])], 'a', 'e')), ['|bcd', 'ea|']);
assert.equal(P.pairUp([{ ...two[0], locked: true }, two[1]], 'e', 'c'), null, 'a group that has started stays as it is');

// Shuffling
for (let i = 0; i < 300; i++) {
  const next = P.shufflePairs(both);
  assert.equal(next[0].pairs.length, 2); assert.deepEqual(P.membersOf(next[0]).sort(), ['a', 'b', 'c', 'd']);
  assert.notDeepEqual(next[0].pairs.map(P.pairKey).sort(), ['a+b', 'c+d'], 'never the same pairs again');
  const some = P.shufflePairs([sec('x', [], ['a', 'b', 'c', 'd', 'e'], { max: 1 })], ['e']);
  assert.ok(some[0].pairs[0].includes('e'), 'whoever sat out last time plays'); assert.equal(some[0].singles.length, 3);
  const groups = P.shufflePairs([sec('g1', [['a', 'b']], [], { locked: true }), sec('g2', [], ['c', 'd', 'e', 'f']), sec('g3', [], ['g', 'h', 'i'])]);
  assert.deepEqual(show(groups)[0], 'ab|'); assert.deepEqual([groups[1].pairs.length, groups[2].pairs.length, groups[2].singles.length], [2, 1, 1]);
}
assert.equal(P.shufflePairs([sec('x', [], ['a', 'b'])])[0].pairs.length, 1, 'only one way is fine');

// Continue
const say = id => id.toUpperCase();
assert.equal(P.whyNot(ab, say), 'Pair up C and D to continue'); assert.equal(P.whyNot(both, say), '');
assert.equal(P.whyNot(two, say), 'Pair up 6 players to continue');
assert.equal(P.whyNot([sec('g', [['a', 'b']], ['c'])], say), '', 'one left over in an odd group');
assert.equal(P.whyNot([sec('x', [], ['a', 'b', 'c'], { max: 1 })], say), 'Make 1 pair to continue');
assert.equal(P.whyNot([sec('x', [['a', 'b']], ['c', 'd', 'e'], { max: 2 })], say), 'Make 1 more pair to continue');
assert.equal(P.whyNot([sec('x', [['a', 'b']], ['c', 'd'], { max: 2 })], say), 'Pair up C and D to continue');

// What a pair shows is what the round is scored with, whatever the allowance
const si = [7, 1, 13, 5, 17, 3, 11, 15, 9, 8, 2, 14, 6, 18, 4, 12, 16, 10], from = [5.2, 18.4, 12.1, 24.9];
for (const id of ['betterball', 'csm', 'daytona', 'scramble2', 'shamble2', 'foursomes', 'greensomes']) {
  const g = F.gameById(id);
  for (const mode of g.modes ?? [null]) for (const pct of F.ALLOWANCES) for (const method of ['average', 'weighted']) for (const holes of [18, 9]) {
    const flow = { ...S.gameDefaults(g), size: 4, mode, pct, method }, card = si.slice(0, holes), h = S.flowHandicaps(flow, from, holes), shots = S.shotsByHole(flow, from, card);
    [[0, 1], [2, 3]].forEach(([a, b], k) => {
      const mine = [from[a], from[b]], got = S.pairStats(flow, mine, { other: k ? from.slice(0, 2) : from.slice(2), si: card }), bare = S.pairStats(flow, mine), n = i => (h.relative ? `, ${shots[i].total ? S.plural(shots[i].total, 'shot') : 'no shots'}` : '');
      if (h.team) { assert.equal(got.badge, `Pair handicap ${h.units[k].hcp}${n(k)}`); assert.equal(bare.badge, `Pair handicap ${h.units[k].hcp}`); return; }
      assert.deepEqual(got.subs, [a, b].map(i => `Plays off ${h.playing[i]}${n(i)}`), `${id} ${mode}`);
      assert.deepEqual(bare.subs, [a, b].map(i => `Plays off ${h.playing[i]}`));
      const sum = h.playing[a] + h.playing[b], gap = 2 * sum - h.playing.reduce((x, y) => x + y, 0);
      assert.equal(bare.badge, `Combined ${sum}`);
      assert.equal(got.badge, `Combined ${sum}, ${gap ? `${Math.abs(gap)} ${gap > 0 ? 'higher' : 'lower'}` : 'level'}`);
    });
  }
}
assert.deepEqual(S.pairStats({ ...S.gameDefaults(F.gameById('daytona')), gross: true }, [4, 9]), {}, 'gross: nobody gets shots');
console.log('pairs tests passed');
