// Following a tournament on screen: js/live.js. Run: node tests/live.test.mjs
import assert from 'node:assert/strict';
import { agoText, liveText, waitFor, withCards, createLive } from '../js/live.js';
assert.deepEqual([0, 4999, 12000, 59999, 60000, 3600e3].map(agoText), ['just now', 'just now', '12s ago', '59s ago', '1m ago', '1h ago']);
assert.equal(liveText('live', 0, 12000), 'Live. Updated 12s ago'); assert.equal(liveText('slow', 0, 0), 'Updated just now'); assert.equal(liveText('off', 0, 6e4), 'Offline. Updated 1m ago');
assert.deepEqual([0, 1, 2, 9].map(n => waitFor(n)), [2000, 4000, 8000, 60000]);
const had = { 1: { g1: 'a', g2: 'b' } }; assert.deepEqual(withCards(had, { 1: { g2: 'c' }, 2: { g1: 'd' } }), { 1: { g1: 'a', g2: 'c' }, 2: { g1: 'd' } }); assert.deepEqual(had, { 1: { g1: 'a', g2: 'b' } });

const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
let want = 'AAA', fulls = 0, cards = 0; const rec = { rev: 5, seenAt: Date.now() }, asks = []; let answer = { rev: 5 };
globalThis.fetch = async url => { asks.push([url, Date.now()]); const a = answer; if (!a) throw new Error('offline'); return { ok: true, json: async () => a }; };
const live = createLive({ want: () => want, every: () => 300, rec: () => rec, url: p => p, full: async () => { fulls++; rec.rev = 9; }, cards: (c, n) => { cards++; rec.rev = n.rev; return true; }, changed() {} });
live.check(); live.check(); await tick(20); assert.equal(asks.length, 1, 'asked at once, and once'); assert.equal(asks[0][0], '/AAA/live?rev=5&once=1');
assert.ok(live.told('AAA')); assert.equal(live.told('BBB'), false);
answer = { rev: 6, cards: {} }; await tick(320); assert.deepEqual([cards, fulls, rec.rev], [1, 0, 6], 'scores alone need no fetch'); assert.ok(asks[1][1] - asks[0][1] < 340);
answer = { rev: 9, all: 1 }; await tick(300); assert.deepEqual([fulls, rec.rev], [1, 9]);
// The round on screen ends, or the page is left: nothing more is asked
want = null; await tick(320); const n = asks.length; assert.equal(live.state('AAA'), null); await tick(700); assert.equal(asks.length, n);
// Back again: asked at once
want = 'AAA'; answer = { rev: 9 }; live.again(); await tick(20); assert.equal(asks.length, n + 1);
// No answer: backs off
answer = null; await tick(320); assert.equal(asks.length, n + 2); assert.ok(live.told('AAA')); await tick(1500); assert.equal(asks.length, n + 2, 'two seconds after the first failure'); await tick(700); assert.equal(live.state('AAA'), 'lost'); await tick(2500); assert.equal(asks.length, n + 3, 'then four');
live.stop(); console.log('live ok');
