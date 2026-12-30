// Live updates in cloudflare-worker.js. KV here answers with old copies, as the real one can. Run: node tests/live-api.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { makeKV } from './kv-shim.mjs';
import { makeD1 } from './d1-shim.mjs';
const worker = (await import('../cloudflare-worker.js')).default, sha = s => createHash('sha256').update(s).digest('hex');
// Once a key has been read, the same answer comes back for a minute, "not there" included
const real = makeKV(), cache = new Map();
const kv = { ...real, async get(k, o) { if (!cache.has(k)) cache.set(k, await real.get(k)); const v = cache.get(k); return v == null ? null : o?.type === 'json' ? JSON.parse(v) : v; } };
const env = { GAMES: kv, DB: makeD1() }, org = { 'X-Organiser-Secret': 'organiser-secret-1' }, later = [];
const ctx = { waitUntil: p => later.push(p) }, fetch_ = (method, path, body, headers = {}) => worker.fetch(new Request('https://w.dev' + path, { method, headers, body: body ? JSON.stringify(body) : undefined }), env, ctx);
const call = async (...a) => { const r = await fetch_(...a); return { status: r.status, j: await r.json() }; };
const id = c => `P-${c.repeat(8)}`, [A, B, C, D] = 'abcd'.split('').map(id), tee = { name: 'White', par: Array(18).fill(4), si: Array.from({ length: 18 }, (_, i) => i + 1) };
const card = n => ({ units: [{ key: A, ids: [A], v: Array(n).fill(2) }], players: [{ id: A, hcp: 1 }], thru: n, count: 18, ld: {}, ntp: {}, sent: false, state: { start: 1, log: [] }, per: [] });
const base = { name: 'Live', organiserHash: sha(org['X-Organiser-Secret']), settings: { game: 'stableford', mode: 'stableford' }, players: [A, B, C, D].map((i, n) => ({ id: i, name: 'P' + n, hcp: 9 })), rounds: [{ holes: 18, course: { id: 'c', name: 'C', tee }, groups: [{ id: 'g1', players: [A, B] }, { id: 'g2', players: [C, D] }] }] };
assert.equal((await call('GET', '/t/cup')).j.live, true);
let r = await call('POST', '/t', base); assert.equal(r.status, 201, JSON.stringify(r.j));
const code = r.j.code, go = (m, p, b, h) => call(m, `/t/${code}${p}`, b, h), news = async rev => (await go('GET', `/live?rev=${rev}&once=1`)).j;

// A read straight after a write is never an old copy, whatever KV says
let live = (await go('GET', '')).j; assert.equal(live.rev, 0 + live.rev); assert.deepEqual(live.scores[1], {});
await real.get(`t2:${code}:card:1:g1`); await kv.get(`t2:${code}:card:1:g1`); await kv.get(`t2:${code}`);
await go('POST', '/claim/1/g1', { scorer: 's1', name: 'Al' });
assert.deepEqual(await news(live.rev), { rev: (await go('GET', '')).j.rev, all: 1 }, 'who is scoring: fetch everything');
live = (await go('GET', '')).j; assert.equal(live.claims[1].g1.name, 'Al'); assert.deepEqual(await news(live.rev), { rev: live.rev });
for (const n of [1, 2]) { await go('PUT', '/card/1/g1', { scorer: 's1', name: 'Al', card: card(n) }); assert.equal((await go('GET', '')).j.scores[1].g1.thru, n); }

// Only the changed group is sent, and only its latest card
let got = await news(live.rev);
assert.deepEqual(Object.keys(got.cards[1]), ['g1']); assert.equal(got.cards[1].g1.thru, 2); assert.equal(got.rev, (await go('GET', '')).j.rev);
assert.equal(/scorerHash|state|"per"/.test(JSON.stringify(got)), false, 'nothing private');
// A refused change tells nobody
live = (await go('GET', '')).j; assert.equal((await go('PUT', '/card/1/g1', { scorer: 'someone else', card: card(9) })).status, 409); assert.deepEqual(await news(live.rev), { rev: live.rev });
// Closing a round, and deleting
await go('PUT', '', { settings: { ...base.settings, change: 'off' } }, org); assert.equal((await news(live.rev)).all, 1);
assert.equal((await go('GET', '/live?once=1')).status, 400);

// The open connection: hello, the news within about a second, and nothing twice
live = (await go('GET', '')).j;
const res = await fetch_('GET', `/t/${code}/live?rev=${live.rev}`); assert.equal(res.headers.get('Content-Type'), 'text/event-stream'); assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
const reader = res.body.getReader(), dec = new TextDecoder(); let text = '';
const until = async what => { while (!text.includes(what)) { const { value, done } = await reader.read(); if (done) throw new Error('closed'); text += dec.decode(value); } };
await until('event: hello');
const t0 = Date.now(); await go('PUT', '/card/1/g1', { scorer: 's1', name: 'Al', card: card(3) }); await until('event: news'); assert.ok(Date.now() - t0 < 1500, `${Date.now() - t0} ms`);
assert.equal(JSON.parse(text.match(/event: news\ndata: (.*)/)[1]).cards[1].g1.thru, 3);
await until('event: tick'); assert.equal(text.match(/event: news/g).length, 1);
await reader.cancel();
await Promise.race([Promise.all(later), new Promise((_, no) => setTimeout(() => no(new Error('still looking after the phone left')), 8000).unref())]);

// KV refusing a write must not lose a score
env.GAMES = { ...kv, put: async () => { throw new Error('429'); } };
assert.equal((await go('PUT', '/card/1/g1', { scorer: 's1', name: 'Al', card: card(4) })).status, 200); assert.equal((await go('GET', '')).j.scores[1].g1.thru, 4); env.GAMES = kv;
// A slow KV write holds nobody up: the score is in and seen before it is done
env.GAMES = { ...kv, put: async (...a) => { await new Promise(r => setTimeout(r, 1500)); return kv.put(...a); } };
let from = (await go('GET', '')).j.rev, began = Date.now(); assert.equal((await go('PUT', '/card/1/g1', { scorer: 's1', name: 'Al', card: card(5) })).status, 200); assert.equal((await news(from)).cards[1].g1.thru, 5); assert.ok(Date.now() - began < 1000, 'not waiting for KV'); await Promise.all(later); env.GAMES = kv;
// A tournament made before this one is still read from KV
real._m.set('t2:OLDONE', JSON.stringify({ ...JSON.parse(real._m.get('t2:' + code)), code: 'OLDONE' })); real._m.set('t2:OLDONE:players', '[]'); real._m.set('t2:OLDONE:card:1:g2', JSON.stringify(card(7)));
r = await call('GET', '/t/OLDONE'); assert.equal(r.j.scores[1].g2.thru, 7); assert.equal(r.j.rev, 0);
// Deleting it is seen at once too
live = (await go('GET', '')).j; assert.equal((await go('DELETE', '', null, org)).status, 200); assert.equal((await news(live.rev)).all, 1); assert.equal((await go('GET', '')).status, 410);
console.log('live api ok');
process.exit(0);
