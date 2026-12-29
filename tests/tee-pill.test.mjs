// Tee colours: js/tee-pill.js. Run: node tests/tee-pill.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TEE_COLOURS, readColour, contrast, inkOn, colourProblem, teePill, teeTag, teePicker, teeOfCard } from '../js/tee-pill.js';
import { cleanTee } from '../js/course-sync.js';

// Words on every colour pass AA, whatever shade is saved
for (const hex of Object.values(TEE_COLOURS)) assert.ok(contrast(hex, inkOn(hex)) >= 4.5, hex);
for (let i = 0; i < 4096; i += 7) { const hex = '#' + [i >> 8, (i >> 4) & 15, i & 15].map(n => n.toString(16).repeat(2)).join(''); assert.ok(contrast(hex, inkOn(hex)) >= 4.5, hex); }
for (const k of ['white', 'yellow', 'silver', 'gold', 'pink']) assert.equal(inkOn(TEE_COLOURS[k]), '#000000', k);
for (const k of ['red', 'blue', 'navy', 'black', 'purple', 'green']) assert.equal(inkOn(TEE_COLOURS[k]), '#FFFFFF', k);

// The same tee is the same colour, however an older copy saved it
assert.deepEqual(readColour('#e8e8e8'), readColour('White'));
assert.deepEqual(readColour('#1a365d').names, ['navy']);
assert.deepEqual(readColour('yellow/red').hexes, ['#F5C400', '#C8102E']);
assert.deepEqual(readColour('#123456').hexes, ['#123456']);

// Blank is never guessed from the name, not even after the sync has tidied it
for (const color of ['', null, undefined]) assert.equal(readColour(color, 'White').state, 'blank');
const holes = Array(18).fill(4), si = holes.map((_, i) => i + 1);
assert.equal(readColour(cleanTee({ name: 'Silver', color: '', par: holes, si }).color, 'Silver').state, 'blank');
assert.equal(readColour('#607168', 'Navy').state, 'blank');
assert.deepEqual(readColour('#607168', 'Silver').names, ['silver'], 'the old course editor’s Silver');
assert.equal(readColour('tartan').state, 'unknown');
assert.equal(readColour('constructor').state, 'unknown');
assert.match(teePill({ name: 'White', color: null }), /is-blank/);

// What Course Admin flags
assert.equal(colourProblem({ name: 'Navy', color: 'blue' }), 'saved as Blue');
assert.equal(colourProblem({ name: 'Front (Men)', color: null }), 'no colour');
assert.equal(colourProblem({ name: 'White (Men)', color: '#e8e8e8' }), '');
assert.equal(colourProblem({ name: 'Yellow-Red Composite (men)', color: 'orange' }), '');
assert.equal(colourProblem({ name: 'Championship', color: 'black' }), '');

// Chosen shows without colour, and names are always text
const pick = teePicker('tee', [{ name: 'White', color: 'white' }, { name: '<b>', color: 'yellow/red' }], 0);
assert.match(pick, /is-pale is-on"[^>]*aria-pressed="true"[^>]*data-v="0"[^>]*><span class="tee-name"><svg/);
assert.match(pick, /is-two"[^>]*aria-pressed="false"/);
assert.ok(pick.includes('&lt;b&gt;') && !pick.includes('<b>'));
assert.equal(teeTag(null), '');

// A colour filled in later shows on rounds already played; a course that has gone keeps its own
const kept = { sharedId: 'c_1', name: 'W', tees: [{ name: 'Navy', color: 'blue' }] };
assert.equal(teeOfCard([{ sharedId: 'c_1', name: 'W2', tees: [{ name: 'Navy', color: 'navy' }] }], kept, 'Navy').color, 'navy');
assert.equal(teeOfCard([{ sharedId: 'c_1', name: 'W', tees: [{ name: 'Navy', color: null }] }], kept, 'Navy').color, 'blue');
assert.equal(teeOfCard([], kept, 'Navy').color, 'blue');
assert.equal(teeOfCard([], { name: 'Gone' }, 'Navy').color, null);
assert.equal(teeOfCard([], { tee: { name: 'Red', color: 'red' } }, 'Red').color, 'red');

// The Worker accepts the same names
const list = readFileSync(new URL('../cloudflare-worker.js', import.meta.url), 'utf8').match(/const TEE_COLOURS\s*= \[([^\]]*)\]/)[1].match(/\w+/g);
assert.deepEqual([...list].sort(), Object.keys(TEE_COLOURS).sort());
console.log('tee colours ok');
