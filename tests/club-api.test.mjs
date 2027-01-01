// Club Matches on the server, and casual scores that are never out of date. Run: node tests/club-api.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { makeKV } from './kv-shim.mjs';
import { makeD1 } from './d1-shim.mjs';
const worker = (await import('../cloudflare-worker.js')).default, dir = new URL('../cloudflare/migrations/', import.meta.url);
const env = { GAMES: makeKV(), DB: makeD1(...readdirSync(dir).sort().map(f => new URL(f, dir))) }, sha = s => createHash('sha256').update(s).digest('hex');
const org = { 'X-Organiser-Secret': 'organiser-secret-1' }, pid = n => `P-${String(n).padStart(8, 'x')}`, as = (...k) => ({ 'X-Cup-Keys': k.join(',') });
let ip = 1, code;
const raw = (method, path, body, headers = {}) => worker.fetch(new Request('https://w.dev' + path, { method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `10.0.0.${ip++}`, ...headers }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil: p => p });
const call = async (...a) => { const r = await raw(...a); return { status: r.status, j: await r.json() }; }, go = (m, path = '', body = null, h = {}) => call(m, `/t/${code}${path}`, body, h);
const tee = { name: 'White', par: Array(18).fill(4), si: Array.from({ length: 18 }, (_, i) => i + 1) };
const make = async (x = {}) => { const r = await call('POST', '/t', { name: 'EB v Windlesham', organiser: 'Steve', organiserHash: sha(org['X-Organiser-Secret']), settings: { game: 'ryder', pct: 100, dual: false }, players: [{ id: pid('h1'), name: 'Hal One', hcp: 10, cdh: '1012345678' }], seats: { [pid('h1')]: { team: 'blue' } },
  rounds: [{ holes: 18, course: { id: 'c', name: 'East Berks', tee }, groups: [], game: 'betterball' }], cup: { club: true, min: 2, sponsor: { name: 'Pro Shop' }, teams: { blue: { name: 'East Berks', short: 'EB', colour: '#14532d' }, red: { name: 'Windlesham', short: 'W', colour: '#7f1d1d' } } }, captains: {}, ...x }); assert.equal(r.status, 201); code = r.j.code; };
let r;
assert.equal((await call('GET', '/t/cup')).j.club, 1);
await make();
r = await go('GET', '', null, org); assert.deepEqual([r.j.t.cup.club, r.j.t.cup.teams.red.colour, r.j.t.cup.sponsor.name, r.j.players[0].cdh], [true, '#7f1d1d', 'Pro Shop', '1012345678']);
const captain = async k => { const inv = (await go('POST', `/invite/${k}`, { role: 'captain' }, org)).j.invite, x = (await call('POST', `/t/${inv}/accept`, { id: pid('c' + k), name: `Cap ${k}`, hcp: 5 })).j; return [x.captain.key, x.player.key]; };
const [blue] = await captain('blue'), [red] = await captain('red');
const member = async (k, key, name) => { const inv = (await go('POST', `/invite/${k}`, { key })).j.invite; return (await call('POST', `/t/${inv}/accept`, { id: pid(name.replace(' ', '').toLowerCase()), name, hcp: 9 })).j; };

// Pictures: a real one, from an organiser or that club's own captain, at an address that never changes
const png = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.alloc(60, 7)]).toString('base64');
r = await go('PUT', '/art/red', { data: png, key: red }); const ver = r.j.live.t.cup.teams.red.crest; assert.match(ver, /^[0-9a-f]{12}$/);
assert.equal((await go('PUT', '/art/blue', { data: png, key: red })).status, 401); assert.equal((await go('PUT', '/art/sponsor', { data: png, key: red })).status, 401); assert.equal((await go('PUT', '/art/red', { data: png })).status, 401);
for (const data of ['data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,PHN2Zz4=', 'https://x.test/a.png', 'data:image/png;base64,' + 'A'.repeat(200000)]) assert.equal((await go('PUT', '/art/red', { data }, org)).status, 400);
let p = await raw('GET', `/t/${code}/art/red/${ver}`); assert.deepEqual([p.status, p.headers.get('Content-Type'), p.headers.get('Access-Control-Allow-Origin'), (await p.arrayBuffer()).byteLength], [200, 'image/png', '*', 68]);
assert.equal((await raw('GET', `/t/${code}/art/red/${'0'.repeat(12)}`)).status, 404);
r = await go('GET', '', null, org); r = await go('PUT', '', { view: 'org', cup: { ...r.j.t.cup, club: false, teams: { ...r.j.t.cup.teams, red: { name: 'Windlesham GC', short: 'WGC' } } } }, org);
assert.deepEqual([r.j.t.cup.club, r.j.t.cup.teams.red], [true, { ...r.j.t.cup.teams.red, name: 'Windlesham GC', colour: '#7f1d1d', crest: ver }], 'a save from an older copy never loses them');

// A club's list: matched by CDH first, then name. Nobody is taken from the other club.
const roster = (key, rows, h = {}, how = 'file') => go('POST', '/roster', { key, how, rows, ...h.body }, { ...as(key), ...h.head });
r = await roster(blue, [{ name: 'Harold One', cdh: '1012 345678', hcp: 9.6 }, { id: pid('h2'), name: 'Hal Two', hcp: 14, cdh: '1012345679' }, { id: pid('h3'), name: 'Hal Three', hcp: -1.2 }, { id: pid('zz'), name: 'Cap red', hcp: 1 }, { id: pid('bad'), name: 'No Index', hcp: '' }]);
assert.deepEqual([r.j.refused, r.j.live.players.find(x => x.id === pid('h1')).hcp], [['Cap red'], 9.6]); assert.equal(r.j.live.players.length, 4);
let log = r.j.live.log.at(-1); assert.deepEqual([log.kind, log.by, log.lines], ['file', 'Cap blue', ['Hal One: 10 to 9.6', 'Hal Two in, 14', 'Hal Three in, +1.2']]);
assert.equal((await roster('x'.repeat(40), [])).status, 401);
await roster(red, [1, 2, 3].map(i => ({ id: pid('a' + i), name: `Ann ${i}`, hcp: 10 + i, cdh: `20000000${i}0` })));
assert.equal(JSON.stringify((await go('GET', '', null, as(red))).j).includes('Hal'), false, 'nothing of the home squad, its list or its changes');
const plain = await member('blue', blue, 'Pat Plain'); assert.equal(JSON.stringify((await go('GET', '', null, as(plain.player.key))).j).includes('1012345678'), false, 'CDH numbers are for captains');
assert.equal(JSON.stringify((await go('GET')).j).includes('cdh'), false);

// Assistants: a tick gives the captain's rights, and taking it away ends them at once
const val = (await member('blue', blue, 'Val Help')).player, tick = (id, on, key = blue) => go('POST', '/assist', { key, id, on }, as(key));
assert.equal((await go('POST', '/squad', { key: val.key, add: [] })).status, 401);
assert.equal((await tick(pid('a1'), true)).status, 400, 'not from the other club'); assert.equal((await tick(val.id, true)).j.live.players.find(x => x.id === val.id).asst, true);
r = await go('GET', '', null, as(val.key)); assert.deepEqual([r.j.view.team, r.j.view.asst, r.j.players.find(x => x.id === pid('h1')).cdh], ['blue', true, '1012345678']);
assert.equal((await tick(pid('h2'), true, val.key)).status, 401, 'an assistant can’t choose assistants'); await tick(pid('h3'), true);
for (const [team, j] of [['blue', { id: pid('thief'), name: 'Val Help' }], [null, { id: pid('thief'), name: 'Hal Three' }]]) { const inv = team && (await go('POST', '/invite/blue', { key: blue })).j.invite; assert.equal((await call('POST', team ? `/t/${inv}/accept` : `/t/${code}/join`, j)).j.code, 'name_taken', 'nobody gets rights by typing a name'); }
r = await go('POST', '/squad', { key: val.key, add: [{ id: pid('h4'), name: 'Hal Four', hcp: 20, me: true }] }, as(val.key)); assert.equal(r.status, 200); log = r.j.live.log.at(-1); assert.deepEqual([log.by, log.lines], ['Val Help', ['Hal Four in']]);
assert.equal(r.j.live.t.cup.teams.blue.captain.id, pid('cblue'), 'the captain’s place is theirs');
r = await go('POST', '/message', { key: val.key, text: 'Meet at 8' }, as(val.key)); assert.match(r.j.messages.at(-1).text, /Val Help, assistant captain/);

// Picks by the assistant, a swap while they are secret, then the reveal
const pick = (k, key, ids) => go('PUT', `/pick/1/${k}`, { key, ids, turn: 0 }), swap = (key, out, in_, h = {}) => go('POST', '/swap', { key, round: 1, out: pid(out), in: pid(in_), ...h.body }, { ...as(key), ...h.head });
assert.equal((await swap(blue, 'h1', 'h2')).j.code, 'not_picked');
assert.equal((await pick('blue', val.key, [pid('h1'), pid('h2')])).status, 200);
r = await swap(val.key, 'h2', 'h3'); assert.deepEqual(r.j.ids, [pid('h1'), pid('h3')]); assert.equal((await swap(val.key, 'h1', 'h3')).status, 409);
assert.equal((await go('GET', '', null, as(red))).j.log.length, 1, 'the other club hears nothing of it');
// An organiser may be the other club's captain, so they are not told who it was until the reveal
const seenByOrg = async () => (await go('GET', '', null, org)).j.log.filter(e => e.kind === 'swap').at(-1).lines;
assert.deepEqual(await seenByOrg(), ['A swap in picks that are still secret']);
await pick('red', red, [pid('a1'), pid('a2')]);
assert.match((await seenByOrg())[0], /before the pairings were out/);
const groups = async h => (await go('GET', '', null, h)).j.t.rounds[0].groups;
assert.deepEqual((await groups(as(red)))[0].players, [pid('h1'), pid('h3'), pid('a1'), pid('a2')]);
await go('POST', '/squad', { key: blue, remove: [pid('h3')] }); assert.equal((await groups(org)).length, 1, 'someone dropping out after the reveal does not undo the matches');

// After it: everyone affected is told, until scoring has been opened. Then only the organiser, until there is a score
assert.equal((await swap(red, 'h1', 'h2')).status, 400, 'only your own squad');
r = await swap(val.key, 'h3', 'h2'); assert.deepEqual((await groups(org))[0].players, [pid('h1'), pid('h2'), pid('a1'), pid('a2')]);
const last = async h => { const x = (await go('GET', '', null, h)).j.log.at(-1); return [x.lines[0], x.by, !!x.tell]; };
assert.deepEqual(await last(as(red)), ['Round 1, match 1: Hal Two plays instead of Hal Three', 'Val Help', true]); assert.equal((await last(as(plain.player.key)))[2], false); assert.equal((await last({}))[2], false);
const claim = s => go('POST', '/claim/1/g1', { scorer: s, name: 'Hal One', id: pid('h1') }), card = (ids, thru) => ({ units: [{ key: 'blue', ids: [], v: Array(thru).fill(1) }], players: ids.map(id => ({ id: pid(id), hcp: 0 })), thru, count: 18, state: { start: 1, log: [] } });
const send = (s, ids, thru) => go('PUT', '/card/1/g1', { scorer: s, name: 'Hal', card: card(ids, thru) });
await claim('phone1'); assert.equal((await swap(blue, 'h2', 'h4')).j.code, 'started'); assert.equal((await roster(blue, [{ name: 'Hal One', hcp: 3 }])).j.code, 'started');
r = await swap(null, 'h2', 'h4', { body: { team: 'blue' }, head: org }); assert.equal(r.status, 200);
assert.equal((await send('phone1', ['h1', 'h2', 'a1', 'a2'], 1)).j.code, 'taken', 'a phone still scoring the player who left'); await claim('phone1'); assert.equal((await send('phone1', ['h1', 'h4', 'a1', 'a2'], 1)).status, 200);
assert.match((await swap(null, 'h4', 'h2', { body: { team: 'blue' }, head: org })).j.error, /Scores are in/);
await tick(val.id, false); assert.equal((await go('POST', '/squad', { key: val.key, add: [] })).status, 401); assert.equal((await go('GET', '', null, as(val.key))).j.view.team, null);
r = await go('GET', '', null, org); assert.ok(r.j.log.some(x => x.kind === 'assist' && x.lines[0] === 'Val Help no longer assistant captain') && r.j.log.some(x => x.kind === 'pick'));

// The same with two scorers: the organiser's swap clears both their places, and a captain's leaves the other club's scorer
await make({ settings: { game: 'ryder', pct: 100, dual: true } });
const [b2] = await captain('blue'), [r2] = await captain('red');
await roster(b2, ['h2', 'h3'].map(n => ({ id: pid(n), name: n, hcp: 9 }))); await roster(r2, ['a1', 'a2', 'a3'].map(n => ({ id: pid(n), name: n, hcp: 9 })));
await pick('blue', b2, [pid('h1'), pid('h2')]); await pick('red', r2, [pid('a1'), pid('a2')]);
const named = (k, s, id) => go('POST', '/scorer/1/g1', { side: s, pick: pid(id) }, k); await named(as(b2), 'a', 'h2'); await named(as(r2), 'b', 'a1');
r = await swap(b2, 'h2', 'h3'); assert.deepEqual(Object.keys(r.j.live.seats[1].g1), ['b']);
assert.equal((await go('PUT', '/card/1/g1', { scorer: 'p1', name: 'x', card: card(['h1', 'h2', 'a1', 'a2'], 0) })).j.code, 'taken');

// Casual rounds: what was just sent is what is read, and the change is on the same list a board follows
const score = n => call('PUT', '/scores/CASUAL', { rounds: [{ round: 1, group: 'a|b', players: [{ name: 'A', holesPlayed: n }] }] });
env.GAMES._m.set('scores:CASUAL:r1:old', JSON.stringify({ code: 'CASUAL', round: 1, group: 'old', players: [{ name: 'Before' }] }));
await score(1); r = await call('GET', '/scores/CASUAL'); const rev = r.j.rev; assert.ok(rev > 0); assert.equal(r.j.rounds.length, 2, 'a group saved before this is still there');
assert.deepEqual((await call('GET', `/t/CASUAL/live?rev=${rev}&once=1`)).j, { rev });
await score(2); assert.equal((await call('GET', `/t/CASUAL/live?rev=${rev}&once=1`)).j.all, 1); env.GAMES._m.set('scores:CASUAL:r1:a|b', '{"old":1}');
assert.equal((await call('GET', '/scores/CASUAL')).j.rounds.find(x => x.group === 'a|b').players[0].holesPlayed, 2, 'not the old copy'); assert.equal((await call('GET', '/scores/NOBODY')).status, 404);
console.log('club api ok');
