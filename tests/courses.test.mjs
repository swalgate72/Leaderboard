// East Berkshire's saved tees brought up to the club's card. Run: node tests/courses.test.mjs
import assert from 'node:assert/strict';
import { eastBerksUpdate } from '../local.js';

const name = 'East Berkshire Golf Course', sum = a => a.reduce((x, y) => x + y, 0);
const par = [4,4,4,4,3,4,4,4,3,4,5,4,3,4,4,3,4,4], si = [18,14,4,10,16,8,2,6,12,1,15,13,5,3,11,17,7,9];
const ladiesPar = [4,4,5,4,3,4,4,4,3,5,4,4,3,4,4,3,5,4], ladiesSi = [18,10,14,6,16,8,4,2,12,15,3,13,7,1,9,17,11,5];
const tee = (n, p, s, courseRating = null, slopeRating = null) => ({ name: n, color: '#fff', par: p, si: s, courseRating, slopeRating, yards: Array(18).fill(null) });
const rated = tees => tees.map(t => [t.name, t.courseRating, t.slopeRating, sum(t.par), sum(t.yards)]);

// As first saved on every phone: no ratings, and Red was the women's card
const old = { name, tees: [tee('White', par, si), tee('Yellow', par, si), tee('Red', ladiesPar, ladiesSi)] }, now = eastBerksUpdate(old);
assert.deepEqual(rated(now), [['White', 70.8, 125, 69, 6240], ['Yellow', 69.6, 122, 69, 6050], ['Red (women)', 71.9, 128, 72, 5398], ['Red (men)', 66.4, 117, 69, 5398]]);
assert.deepEqual([now[2].si, now[3].si], [ladiesSi, si]);
now.forEach(t => assert.deepEqual([...t.si].sort((a, b) => a - b), Array.from({ length: 18 }, (_, i) => i + 1)));
assert.equal(eastBerksUpdate({ name, tees: now }), null, 'done once');

// From the course library: Red has the men's rating and pars, but the women's stroke indexes
const lib = eastBerksUpdate({ name, tees: [tee('White', par, si, 70.8, 125), tee('Yellow', par, si, 69.6, 122), tee('Red', par, ladiesSi, 66.4, 117)] });
assert.deepEqual(lib.map(t => t.name), ['White', 'Yellow', 'Red (men)', 'Red (women)']);
assert.deepEqual(lib[2].si, si);
assert.deepEqual([lib[3].par, sum(lib[3].par)], [[4,4,5,4,3,4,4,4,3,5,5,4,3,4,4,3,5,4], 72]);

// Anything a person has changed stays, and so do other courses
assert.equal(eastBerksUpdate({ name, tees: [tee('White', par, si, 70, 120), tee('Red', par, si, 66, 116)] }), null);
assert.equal(eastBerksUpdate({ name: 'Pennard Golf Club', tees: old.tees }), null);
console.log('course tests passed');
