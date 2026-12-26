// Tee times filling in for the groups after the one being set. Run: node tests/tee-times.test.mjs
import assert from 'node:assert/strict';
globalThis.document = { getElementById: () => null, addEventListener() {}, querySelectorAll: () => [] };
const { fillTimes } = await import('../js/tourn-setup.js');

const groups = (...times) => times.map((time, i) => ({ id: `g${i + 1}`, time }));
const set = (g, at, time) => { fillTimes(g, at, time); return g.map(x => x.time); };

let g = groups('', '', '');
assert.deepEqual(set(g, 0, '00:00'), ['00:00', '00:10', '00:20'], 'the first time given fills in the rest');
assert.deepEqual(set(g, 0, '09:00'), ['09:00', '09:10', '09:20'], 'correcting it moves the times that were filled in');
assert.deepEqual(set(g, 1, '09:15'), ['09:00', '09:15', '09:25'], 'later groups follow the one that moved');
assert.deepEqual(set(g, 0, '08:30'), ['08:30', '09:15', '09:25'], 'a time that was chosen is left alone');
assert.deepEqual(set(g, 0, ''), ['', '09:15', '09:25'], 'clearing one leaves the others');
assert.deepEqual(set(groups('', '10:00', ''), 0, '09:00'), ['09:00', '10:00', '']);
assert.deepEqual(set(groups('', ''), 0, '23:55'), ['23:55', '00:05']);
console.log('tee times: ok');
