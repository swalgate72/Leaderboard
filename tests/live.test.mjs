// Following a tournament on screen: js/live.js. Run: node tests/live.test.mjs
import assert from 'node:assert/strict';
import { agoText, liveText, waitFor, withCards, createLive } from '../js/live.js';
assert.deepEqual([0, 4999, 12000, 59999, 60000, 3600e3].map(agoText), ['just now', 'just now', '12s ago', '59s ago', '1m ago', '1h ago']);
assert.equal(liveText('push', 0, 12000), 'Live. Updated 12s ago'); assert.equal(liveText('poll', 0, 0), 'Updated just now'); assert.equal(liveText('off', 0, 6e4), 'Offline. Updated 1m ago');
assert.deepEqual([0, 1, 2, 9].map(n => waitFor(n)), [4000, 8000, 16000, 60000]);
const had = { 1: { g1: 'a', g2: 'b' } }; assert.deepEqual(withCards(had, { 1: { g2: 'c' }, 2: { g1: 'd' } }), { 1: { g1: 'a', g2: 'c' }, 2: { g1: 'd' } }); assert.deepEqual(had, { 1: { g1: 'a', g2: 'b' } });

const open = [], tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
globalThis.EventSource = class { constructor(url) { this.url = url; this.on = {}; open.push(this); } addEventListener(k, f) { this.on[k] = f; } close() { this.shut = true; } say(k, d) { this.on[k]?.({ data: JSON.stringify(d ?? {}) }); } };
let want = 'AAA', fulls = 0, cards = 0; const rec = { rev: 5, seenAt: Date.now() }, asks = []; let answer = { rev: 5 };
globalThis.fetch = async url => { asks.push(url); if (!answer) throw new Error('offline'); return { ok: true, json: async () => answer }; };
const live = createLive({ want: () => want, rec: () => rec, url: p => p, full: async () => { fulls++; rec.rev = 9; }, cards: (c, n) => { cards++; rec.rev = n.rev; return true; }, changed() {} });
live.check(); live.check(); assert.equal(open.length, 1, 'one connection'); assert.equal(open[0].url, '/AAA/live?rev=5');
open[0].say('hello'); assert.ok(live.pushed('AAA')); assert.equal(live.pushed('BBB'), false);
open[0].say('news', { rev: 6, cards: {} }); assert.deepEqual([cards, fulls, rec.rev], [1, 0, 6], 'scores alone need no fetch');
open[0].say('news', { rev: 9, all: 1 }); await tick(); assert.deepEqual([fulls, rec.rev], [1, 9]);
open[0].say('again'); assert.ok(open[0].shut); assert.equal(open[1].url, '/AAA/live?rev=9', 'carries on from the last change');
// Nothing live on screen: closed, and nothing is asked
want = null; live.check(); assert.ok(open[1].shut); assert.equal(live.state('AAA'), null); await tick(600); assert.equal(open.length, 2); assert.equal(asks.length, 0);
// The connection does not get through: tried once more, then asked for, and it backs off
want = 'AAA'; live.check(); open[2].onerror(); await tick(450); assert.equal(open.length, 4); open[3].onerror(); await tick(20);
assert.equal(live.state('AAA'), 'poll'); assert.equal(asks[0], '/AAA/live?rev=9&once=1');
live.again(); assert.equal(open.length, 5); live.stop();
console.log('live ok');
