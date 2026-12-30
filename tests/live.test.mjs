// Following a tournament on screen: js/live.js. Run: node tests/live.test.mjs
import assert from 'node:assert/strict';
import { agoText, liveText, waitFor, withCards, createLive } from '../js/live.js';
assert.deepEqual([0, 4999, 12000, 59999, 60000, 3600e3].map(agoText), ['just now', 'just now', '12s ago', '59s ago', '1m ago', '1h ago']);
assert.equal(liveText('push', 0, 12000), 'Live. Updated 12s ago'); assert.equal(liveText('poll', 0, 0), 'Updated just now'); assert.equal(liveText('off', 0, 6e4), 'Offline. Updated 1m ago');
assert.deepEqual([0, 1, 2, 9].map(n => waitFor(n)), [2000, 4000, 8000, 60000]);
const had = { 1: { g1: 'a', g2: 'b' } }; assert.deepEqual(withCards(had, { 1: { g2: 'c' }, 2: { g1: 'd' } }), { 1: { g1: 'a', g2: 'c' }, 2: { g1: 'd' } }); assert.deepEqual(had, { 1: { g1: 'a', g2: 'b' } });

const open = [], tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
globalThis.EventSource = class { constructor(url) { this.url = url; this.on = {}; open.push(this); } addEventListener(k, f) { this.on[k] = f; } close() { this.shut = true; } say(k, d) { this.on[k]?.({ data: JSON.stringify(d ?? {}) }); } };
let want = 'AAA', fulls = 0, cards = 0; const rec = { rev: 5, seenAt: Date.now() }, asks = []; let answer = { rev: 5 };
globalThis.fetch = async url => { asks.push(url); const a = answer; if (!a) throw new Error('offline'); return { ok: true, json: async () => a }; };
const live = createLive({ want: () => want, every: () => 300, rec: () => rec, url: p => p, full: async () => { fulls++; rec.rev = 9; }, cards: (c, n) => { cards++; rec.rev = n.rev; return true; }, changed() {} });
live.check(); live.check(); assert.equal(open.length, 1, 'one connection'); assert.equal(open[0].url, '/AAA/live?rev=5');
open[0].say('hello'); assert.ok(live.told('AAA')); assert.equal(live.told('BBB'), false); assert.equal(live.state('AAA'), 'push');
open[0].say('news', { rev: 6, cards: {} }); assert.deepEqual([cards, fulls, rec.rev], [1, 0, 6], 'scores alone need no fetch');
open[0].say('news', { rev: 9, all: 1 }); await tick(); assert.deepEqual([fulls, rec.rev], [1, 9]);
open[0].say('again'); assert.ok(open[0].shut); assert.equal(open[1].url, '/AAA/live?rev=9', 'carries on from the last change'); open[1].say('hello');
await tick(2500); assert.equal(asks.length, 0, 'nothing is asked while the connection holds');
// Nothing live on screen: closed, and nothing is asked
want = null; live.check(); assert.ok(open[1].shut); assert.equal(live.state('AAA'), null); await tick(700); assert.deepEqual([open.length, asks.length], [2, 0]);
// No greeting: asked after two seconds, and still told of changes. A late greeting ends the asking.
want = 'AAA'; live.check(); await tick(1900); assert.equal(asks.length, 0); await tick(200); assert.equal(asks[0], '/AAA/live?rev=9&once=1'); assert.equal(live.state('AAA'), 'poll'); assert.ok(live.told('AAA'));
await tick(650); assert.ok(asks.length >= 3); open[2].say('hello'); let n = asks.length; assert.equal(live.state('AAA'), 'push'); await tick(700); assert.equal(asks.length, n);
// It breaks: asked at once, and the connection tried again beside the asking, once soon and then not for a minute
open[2].onerror(); await tick(20); assert.equal(asks.length, n + 1); assert.equal(open.length, 4); open[3].onerror(); await tick(1500); assert.equal(open.length, 4); assert.ok(asks.length >= n + 5);
// The round on screen ends: nothing more is asked
want = null; await tick(320); n = asks.length; assert.equal(live.state('AAA'), null); await tick(700); assert.equal(asks.length, n);
// No answer at all: backs off
want = 'AAA'; answer = null; live.again(); open.at(-1).onerror(); await tick(20); n = asks.length; await tick(1800); assert.equal(asks.length, n); await tick(400); assert.equal(asks.length, n + 1); assert.equal(live.state('AAA'), 'lost'); await tick(3000); assert.equal(asks.length, n + 1, 'then four seconds');
live.stop(); console.log('live ok'); process.exit(0);
