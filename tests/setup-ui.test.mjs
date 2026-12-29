// The parts shared by every setup screen. Run: node tests/setup-ui.test.mjs
import assert from 'node:assert/strict';
import { GAMES } from '../js/formats.js';
import { shotStrip, gameIcon, footer, pairTone, stepText } from '../js/setup-ui.js';
import { pinned, townOf } from '../js/course-list.js';
import { teeWord, teeDots } from '../js/tee-pill.js';

// Every game has a tag, a colour and an icon
for (const g of GAMES) {
  assert.ok(g.best, g.id); assert.ok(g.tone, g.id); assert.match(gameIcon(g), /<svg/, g.id);
}
assert.equal(new Set(GAMES.map(gameIcon)).size, GAMES.length, 'no two games share an icon');
// A dot for each shot, on the hole where it falls
const strip = shotStrip({ on: { 1: [1, 3], 2: [2] } }, 0, 9), shots = [...strip.matchAll(/data-hole="(\d+)" data-shots="(\d)"><i>(.*?)<\/i>/g)];
assert.equal(shots.length, 9);
assert.deepEqual(shots.slice(0, 4).map(m => Number(m[2])), [1, 2, 1, 0]);
assert.ok(shots.every(m => (m[3].match(/<b>/g) ?? []).length === Number(m[2])));
assert.match(strip, /2 shots on hole 2\. 1 shot on holes 1 and 3/);
assert.match(shotStrip({ on: { 1: [10] } }, 9, 9), /data-hole="10" data-shots="1"/);
assert.match(shotStrip({ on: {} }, 0, 18), /No shots on any hole/);
// A button that can't be used says why
assert.match(footer('Next', { why: 'Add a player' }), /disabled/); assert.match(footer('Next', { why: 'Add a player' }), /Add a player/);
assert.doesNotMatch(footer('Next', {}), /disabled/);
assert.deepEqual([pairTone(0), pairTone(1)].map(s => s.trim()), ['is-a', 'is-b']);
assert.equal(stepText(3, 'players'), 'Step 3 of 6, players');

// Above the A–Z list: home, then up to three recent without home, then near ones only when the position is known
const at = (id, latitude, longitude) => ({ id, name: id, latitude, longitude }), list = [at('a', 51.4, -0.8), at('b', 51.41, -0.81), at('c', 51.42, -0.8), at('d', 55, -3), at('e', 51.39, -0.8)];
const shape = s => s.map(x => [x.title, x.rows.map(r => r.course.id)]);
assert.deepEqual(shape(pinned(list, { home: 'a', recent: ['a', 'd', 'gone', 'b'] })), [['Home course', ['a']], ['Recent', ['d', 'b']]]);
assert.deepEqual(shape(pinned(list, { home: 'a', recent: ['b'], here: { latitude: 51.4, longitude: -0.8 } })), [['Home course', ['a']], ['Recent', ['b']], ['Near you', ['e', 'c']]]);
assert.deepEqual(pinned(list), []);
assert.deepEqual(pinned(list, { home: 'a', recent: ['a', 'b'] }).map(s => s.note ?? ''), ['Played last', '']);
assert.equal(townOf({ location: 'Crowthorne, Berkshire, England' }), 'Crowthorne'); assert.equal(townOf({}), '');

// (men) and (women) are only said when a colour is there twice
const tees = [{ name: 'White (Men)', color: '#ffffff' }, { name: 'Red (Men)', color: '#c8102e' }, { name: 'Red (Women)', color: '#c8102e' }];
assert.equal(teeWord(tees[0], tees), 'White'); assert.notEqual(teeWord(tees[1], tees), teeWord(tees[2], tees));
assert.equal((teeDots(tees).match(/<i /g) ?? []).length, 2);
console.log('setup-ui tests passed');
