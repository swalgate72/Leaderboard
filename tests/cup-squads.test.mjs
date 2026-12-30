// Ryder Cups whose captains recruit: cloudflare-worker.js, Ryder Cup squads. Run: node tests/cup-squads.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { makeKV } from './kv-shim.mjs';
import { makeD1 } from './d1-shim.mjs';
const worker = (await import('../cloudflare-worker.js')).default, dir = new URL('../cloudflare/migrations/', import.meta.url);
const env = { GAMES: makeKV(), DB: makeD1(...readdirSync(dir).sort().map(f => new URL(f, dir))) }, sha = s => createHash('sha256').update(s).digest('hex');
const org = { 'X-Organiser-Secret': 'organiser-secret-1' };
let ip = 1;
async function call(method, path, body, headers = {}) {
  const r = await worker.fetch(new Request('https://w.dev' + path, { method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `10.0.0.${ip++}`, ...headers }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil: p => p });
  return { status: r.status, j: await r.json() };
}
const account = async name => { const { data } = (await call('POST', '/api/players', { displayName: name, handicapIndex: 10 })).j; return { id: data.player.id, h: { Authorization: 'Bearer ' + data.deviceToken } }; };
const befriend = async (a, b) => { const { data } = (await call('POST', '/api/invites/friend', {}, a.h)).j; assert.equal((await call('POST', `/api/invites/${data.code}/accept`, {}, b.h)).status, 200); };
const friendsOf = async a => (await call('GET', '/api/friends', null, a.h)).j.data.friends.map(f => f.displayName).sort();
const pid = n => `P-${String(n).padStart(8, 'x')}`, as = (...keys) => ({ 'X-Cup-Keys': keys.join(',') });
const [steve, ana, rory, sam, zed] = [await account('Steve'), await account('Ana'), await account('Rory'), await account('Sam'), await account('Zed')];
await befriend(steve, ana);

const tee = { name: 'White', par: Array(18).fill(4), si: Array.from({ length: 18 }, (_, i) => i + 1) }, rd = game => ({ holes: 18, course: { id: 'c', name: 'Bearwood', tee }, groups: [], game });
const base = { name: 'Winter Cup', organiser: 'Steve', organiserHash: sha(org['X-Organiser-Secret']), settings: { game: 'ryder', pct: 100 }, players: [], rounds: [rd('foursomes'), rd('singles')],
  cup: { min: 4, teams: { blue: { name: 'Europe', short: 'eur' }, red: { name: 'USA', short: 'usa' } } } };
let r;
assert.equal((await call('GET', '/t/cup')).j.v, 2);

// 1. The organiser picks a friend for Blue, and names someone without the app for Red. A stranger's account is never tied in.
r = await call('POST', '/t', { ...base, captains: { blue: { id: pid('ana'), name: 'Ana', hcp: 10, cid: ana.id }, red: { name: 'Zed', id: pid('zed'), hcp: 3, cid: zed.id } } }, steve.h);
let code = r.j.code; assert.equal(r.status, 201);
assert.deepEqual((await call('GET', '/t/mine', null, zed.h)).j, { captain: [], player: [] }, 'not a friend of the organiser');
r = await call('POST', '/t', { ...base, captains: { blue: { id: pid('ana'), name: 'Ana', hcp: 10, cid: ana.id }, red: { name: 'Rory' } } }, steve.h); code = r.j.code;
const go = (m, path = '', body = null, h = {}) => call(m, `/t/${code}${path}`, body, h);
r = await call('GET', '/t/mine', null, ana.h); assert.deepEqual([r.j.captain[0].code, r.j.captain[0].team], [code, 'blue']);
assert.equal((await call('GET', '/t/mine')).status, 401);
r = await go('GET', '', null, org); assert.equal(r.j.view.org, true); assert.deepEqual([r.j.t.cup.teams.blue.captain.name, r.j.t.cup.teams.blue.captain.here, r.j.t.cup.teams.red.captain.id], ['Ana', false, null]);
assert.equal(JSON.stringify(r.j).includes(ana.id), false, 'accounts are never sent out'); assert.equal(JSON.stringify(r.j).includes(steve.id), false);
r = await go('POST', '/seat', {}, ana.h); const blue = r.j.captain.key, anaKey = r.j.player.key; assert.equal(r.j.captain.team, 'blue');
assert.equal((await go('POST', '/seat', {}, rory.h)).status, 404); assert.equal((await go('POST', '/seat', { team: 'red' }, rory.h)).status, 404, 'only the organiser can take any team');

// 2. Red's captain has no app yet: one invite, for one person, who ends up friends with the organiser and Ana
assert.equal((await go('POST', '/invite/red', { role: 'captain' })).status, 401);
const inv = (await go('POST', '/invite/red', { role: 'captain' }, org)).j.invite; assert.match(inv, /^[A-Z2-9]{6}$/);
assert.equal((await go('POST', '/invite/red', { role: 'captain' }, org)).j.invite, inv, 'the same one until it is used');
r = await call('GET', '/t/' + inv); assert.deepEqual([r.j.invite.role, r.j.invite.teamName, r.j.invite.captain, r.j.invite.spent], ['captain', 'USA', 'Rory', false]);
r = await call('POST', `/t/${inv}/accept`, { id: pid('rory'), name: 'Rory Mac', hcp: 1 }, rory.h); const red = r.j.captain.key; assert.deepEqual([r.j.team, r.j.player.id, r.j.code], ['red', pid('rory'), code]);
assert.deepEqual(await friendsOf(rory), ['Ana', 'Steve']); assert.deepEqual(await friendsOf(ana), ['Rory', 'Steve']);
assert.equal((await call('POST', `/t/${inv}/accept`, { id: pid('sam'), name: 'Sam' }, sam.h)).j.code, 'invite_used'); assert.equal((await call('POST', `/t/${inv}/accept`, { id: pid('q'), name: 'Q' })).j.code, 'invite_used');
assert.equal((await call('POST', `/t/${inv}/accept`, { id: pid('rory'), name: 'Rory' }, rory.h)).status, 200, 'their own second phone');
assert.notEqual((await go('POST', '/invite/red', { role: 'captain' }, org)).j.invite, inv);

// 3. Recruiting: friends, guests and a team invite. More than the minimum is fine, and only your own team shows
const squad = (key, body, h = {}) => go('POST', '/squad', { key, ...body }, { ...as(key), ...h });
r = await squad(blue, { add: ['b1', 'b2', 'b3', 'b4'].map(n => ({ id: pid(n), name: n, hcp: 12, ...(n === 'b1' ? { cid: rory.id } : n === 'b2' ? { cid: zed.id } : {}) })) }, ana.h);
assert.deepEqual(r.j.refused, ['b1'], 'Rory is in the other team'); assert.equal(r.j.live.t.cup.teams.blue.players.length, 4); assert.deepEqual(r.j.live.t.cup.teams.red.players, []);
assert.equal((await call('GET', '/t/mine', null, zed.h)).j.player.length, 0);
assert.equal((await squad('x'.repeat(40), { add: [] })).status, 401); assert.equal((await go('POST', '/invite/red', { key: blue })).status, 401, 'not for the other team');
const join = (await go('POST', '/invite/blue', { key: blue })).j.invite;
r = await call('POST', `/t/${join}/accept`, { id: pid('sam'), name: 'Sam', hcp: 8 }, sam.h); const samKey = r.j.player.key; assert.equal(r.j.team, 'blue'); assert.deepEqual(await friendsOf(sam), ['Ana']);
assert.equal((await call('POST', `/t/${join}/accept`, { id: pid('sam2'), name: 'Sam', hcp: 8 }, sam.h)).j.player.id, pid('sam'), 'joining twice is harmless');
r = await call('POST', `/t/${join}/accept`, { id: pid('zz'), name: 'b2' }); assert.equal(r.j.player.id, pid('b2'), 'a guest takes the place kept for them'); const b2Key = r.j.player.key;
assert.equal((await call('POST', `/t/${join}/accept`, { id: pid('zz'), name: 'Rory Mac' })).j.code, 'name_taken');
await squad(red, { add: ['r1', 'r2', 'r3', 'r4'].map(n => ({ id: pid(n), name: n, hcp: 5 })) });

// 6. What each person sees
const names = async h => { const j = (await go('GET', '', null, h)).j; return [j.players.map(p => p.name).sort().join(), j.t.cup.teams.blue.players.length, j.t.cup.teams.red.players.length, j.view.team]; };
const blues = 'Ana,Sam,b2,b3,b4', reds = 'Rory Mac,r1,r2,r3,r4';
assert.deepEqual(await names(as(blue)), [blues, 5, 0, 'blue']); assert.deepEqual(await names(as(red)), [reds, 0, 5, 'red']); assert.deepEqual(await names(as(samKey)), [blues, 5, 0, null]);
assert.deepEqual(await names({}), ['', 0, 0, null], 'someone with only the code'); assert.equal((await names(org))[0].split(',').length, 10);
r = await go('POST', '/join', { id: pid('nn'), name: 'Rory Mac' }); assert.equal(r.j.code, 'name_taken', 'typing a name gets nobody into a team');

// 4. Two a side for four: a fixed number of matches, however big the pool. Blind until both are in
const pick = (n, team, ids, key) => go('PUT', `/pick/${n}/${team}`, { ids: ids.map(pid), key });
assert.equal((await pick(1, 'blue', ['ana', 'b2'], blue)).j.code, 'bad_pick'); assert.equal((await pick(1, 'red', ['r1', 'r2', 'r3', 'r4'], blue)).status, 401);
assert.equal((await go('POST', '/message', { key: blue, to: 'field', text: 'hi' })).j.code, 'no_field');
assert.equal((await pick(1, 'blue', ['sam', 'ana', 'b3', 'b4'], blue)).status, 200);
r = await go('GET', '', null, as(red)); assert.deepEqual([r.j.picks[1], r.j.t.rounds[0].groups], [{ blue: true, red: false }, []]);

// 5. Messages reach exactly who they were for
r = await go('POST', '/message', { key: blue, to: 'field', text: 'Tee at 9\nBring <waterproofs>' }); assert.equal(r.j.n, 4);
r = await go('POST', '/message', { key: blue, to: 'team', text: 'Dinner at 7' }); assert.equal(r.j.n, 5);
const news = async (...k) => (await go('GET', '/news', null, as(...k))).j.messages.map(m => m.text);
assert.deepEqual(await news(samKey), ['Tee at 9\nBring <waterproofs>', 'Dinner at 7']); assert.deepEqual(await news(b2Key), ['Dinner at 7'], 'b2 is sitting out'); assert.deepEqual(await news(red), []); assert.deepEqual((await go('GET', '/news', null, org)).j.messages, []);
assert.equal((await go('POST', '/message', { key: samKey, to: 'team', text: 'x' })).status, 401, 'players can’t send');

assert.equal((await pick(1, 'red', ['r4', 'r3', 'r2', 'r1'], red)).status, 200);
r = await go('GET'); assert.deepEqual(r.j.t.rounds[0].groups.map(g => g.players), [['sam', 'ana', 'r4', 'r3'].map(pid), ['b3', 'b4', 'r2', 'r1'].map(pid)]); assert.equal(r.j.players.length, 8, 'the matches are public, those sitting out are not');

// The organiser: old copies can't save, one change does not undo another, players can be moved until they have played
let live = (await go('GET', '', null, org)).j;
assert.equal((await go('PUT', '', { rounds: live.t.rounds }, org)).j.code, 'old_app');
await squad(blue, { add: [{ id: pid('late'), name: 'Late', hcp: 20 }] });
r = await go('PUT', '', { view: 'org', rounds: live.t.rounds.map(x => (x.n === 1 ? { ...x, status: 'closed' } : x)), players: live.players }, org); assert.equal(r.j.t.cup.teams.blue.players.length, 6, 'a recruit made meanwhile is still there');
r = await go('PUT', '', { view: 'org', seats: { [pid('b2')]: { team: 'red' }, [pid('b3')]: { team: 'red' } } }, org); assert.equal(r.j.t.cup.teams.red.players.includes(pid('b2')), true); assert.equal(r.j.t.cup.teams.blue.players.includes(pid('b3')), true, 'b3 has played for Blue');
r = await squad(blue, { remove: [pid('b3'), pid('late'), pid('r1')] }); assert.deepEqual(r.j.live.t.cup.out, [pid('b3')]); assert.equal(r.j.live.t.cup.teams.blue.players.includes(pid('late')), false);
r = await go('PUT', '', { view: 'org', cup: { ...live.t.cup, locked: true } }, org); assert.equal(r.j.t.cup.locked, true);
assert.equal((await squad(blue, { add: [{ id: pid('l2'), name: 'L2' }] })).j.code, 'locked'); assert.equal((await call('POST', `/t/${join}/accept`, { id: pid('l3'), name: 'L3' })).j.code, 'locked');
// A captain replaced: the old keys stop, and they stay a player
r = await go('PUT', '', { view: 'org', captains: { blue: { id: pid('sam'), name: 'Sam' } } }, org); assert.equal(r.j.t.cup.teams.blue.captain.name, 'Sam');
assert.equal((await squad(blue, {})).status, 401); assert.equal((await names(as(anaKey)))[3], null); assert.equal((await go('POST', '/seat', {}, sam.h)).j.captain.team, 'blue');
// Closing the account unties it, and deleting the tournament for good takes everything
await call('DELETE', '/api/me', { confirm: 'DELETE' }, sam.h); assert.equal(env.DB._db.prepare('SELECT COUNT(*) n FROM cup_people WHERE player_id = ?').get(sam.id).n, 0);
assert.equal((await go('DELETE', '', null, org)).status, 200); assert.equal((await call('GET', '/t/' + join)).status, 410);
console.log('cup squads ok');
