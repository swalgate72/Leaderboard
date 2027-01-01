// A captain's own teams: kept between matches, in step with friends, merged without doubles, each with its own logo.
// Run: node tests/my-team.test.mjs
import assert from 'node:assert/strict';
import { mergeTeam, spread, mailTo } from '../js/my-team.js';
import { teamsOf, keepTeams, teamNamed, nameOf, logoOf, keepLogo, sameName, captainOf, assistantsOf, setCaptainOf, setAssistant } from '../js/team-store.js';
import { fillLogos } from '../js/club.js';

let held = null, told = 0, last = null;
const app = { logo: { get: async () => last, set: async v => { last = v; } }, courses: () => [], team: { get: async () => held && structuredClone(held), set: async v => { held = structuredClone(v); } }, changed: () => { told++; }, friends: () => friends };
let friends = [{ name: 'Tom Ash', hcp: 9.4, cloudPlayerId: 'P1' }, { name: 'Una Bell', hcp: '' }];
const first = async () => (await teamsOf(app))[0], keep = t => keepTeams(app, [t]);
assert.deepEqual(await teamsOf(app), []); let t = { id: 'a', name: '', players: [] };
assert.equal(mergeTeam(t, [{ name: ' Una  Bell ', hcp: 20 }, { name: 'Tom Ash', hcp: 12, cid: 'P1' }, { name: 'tom ash', hcp: 12 }, { name: ' ' }]), 2);
assert.deepEqual(t.players.map(p => [p.name, p.hcp]), [['Tom Ash', 12], ['Una Bell', 20]]); assert.ok(t.players.every(p => /^P-/.test(p.id) || p.id));
t.name = ' East  Berks '; await keep(t); assert.equal(held.teams[0].name, 'East Berks'); assert.equal(told, 1, 'the cloud backup hears of it');
// A friend's handicap is today's. One who has none keeps what was saved
t = await first(); assert.deepEqual(t.players.map(p => p.hcp), [9.4, 20]);
friends = [{ name: 'Thomas Ash', hcp: 8, cloudPlayerId: 'P1' }, { name: 'Una Bell', hcp: 18, cloudPlayerId: 'P2' }]; t = await first(); assert.deepEqual(t.players.map(p => [p.name, p.hcp, p.cid]), [['Tom Ash', 8, 'P1'], ['Una Bell', 18, 'P2']], 'found by account, or by name once they join');
// A list or a match fills in what is missing and never blanks anything
assert.equal(mergeTeam(t, [{ name: 'U Bell', cdh: '1012345678', hcp: 17 }, { name: 'Una Bell', cdh: '1012345678', email: 'una@example.com' }, { name: 'U. Bell', cdh: '1012345678' }]), 1);
assert.equal(t.players.find(p => p.name === 'U Bell').cdh, '1012345678'); assert.equal(t.players.length, 3);
const una = t.players.find(p => p.email) ?? {}; assert.equal(una.email, 'una@example.com'); mergeTeam(t, [{ name: una.name, hcp: undefined }]); assert.ok(una.email && Number.isFinite(una.hcp));
// The one team from before there could be several becomes the first, with its logo, and nothing of it is lost
held = { name: 'East Berks', players: [{ id: 'P-1', name: 'Una Bell', hcp: 20, email: 'una@example.com' }], at: 1 }; last = { data: 'eb' }; friends = [];
let all = await teamsOf(app); assert.deepEqual(all, [{ id: 'first', name: 'East Berks', logo: 'eb', players: [{ id: 'P-1', name: 'Una Bell', hcp: 20, email: 'una@example.com' }] }]);
all.push({ id: 'b', name: 'Seniors', players: [{ id: 'P-2', name: 'Una Bell', hcp: 20 }, { id: 'P-3', name: 'Tom Ash', hcp: 12, cdh: '1' }] }, { id: 'c', name: ' ', players: [], logo: 'x' }); await keepTeams(app, all);
all = await teamsOf(app); assert.deepEqual(all.map(x => [x.id, x.name, x.logo, x.players.length]), [['first', 'East Berks', 'eb', 1], ['b', 'Seniors', null, 2]], 'one never filled in is not kept');
assert.equal(teamNamed(all, ' east  berks').id, 'first'); assert.equal(teamNamed(all, ''), null); assert.equal(nameOf({ name: '' }), 'My team');
// Somebody in two teams has one handicap, unless the CDH numbers say they are two people
spread(all, all[0], [{ name: 'una bell', hcp: 17, email: 'u2@example.com' }, { name: 'Tom Ash', hcp: 3, cdh: '2' }, { name: 'New One', hcp: 1 }]);
assert.deepEqual(all[1].players.map(p => [p.name, p.hcp, p.email]), [['Tom Ash', 12, undefined], ['Una Bell', 17, 'u2@example.com']]); assert.equal(all[0].players[0].hcp, 20, 'the team it came from is left to the caller');
// Each team has its own logo. A name that is none of them gets the last one uploaded
assert.deepEqual([await logoOf(app, 'East Berks'), await logoOf(app, 'Seniors'), await logoOf(app, 'Blue'), await logoOf(app)], ['eb', null, 'eb', 'eb']);
await keepLogo(app, 'sn', 'seniors'); assert.deepEqual([await logoOf(app, 'East Berks'), await logoOf(app, 'Seniors'), await logoOf(app)], ['eb', 'sn', 'sn']);
await keepLogo(app, null, 'East Berks'); assert.deepEqual([await logoOf(app, 'East Berks'), await logoOf(app, 'Seniors'), await logoOf(app)], [null, 'sn', 'sn'], 'only that team');
const fill = async name => { const x = { blue: { name }, red: { name: 'Them' } }; await fillLogos(app, x); return x.blue.art; }; assert.deepEqual([await fill('Seniors'), await fill('East Berks'), await fill('Another')], ['sn', undefined, 'sn']);
await keepTeams(app, []); assert.deepEqual(await teamsOf(app), [], 'deleting the last one stays deleted');
assert.ok(sameName(' Una  bell', 'una Bell'));
const m = mailTo(['a+b@example.com', 'c@example.com'], 'A & B', 'One\nTwo?'); assert.equal(m, 'mailto:?bcc=a%2Bb%40example.com,c%40example.com&subject=A%20%26%20B&body=One%0ATwo%3F');
// Who runs a team: kept with it, one main captain, never an assistant as well, and not carried into another team
const run = { id: 'r', name: 'Seniors', players: [{ id: '1', name: 'Ann', hcp: 1 }, { id: '2', name: 'Bob', hcp: 2 }] }; assert.equal(captainOf(run), null);
setAssistant(run, '1', true); setAssistant(run, '2', true); setCaptainOf(run, '1'); await keepTeams(app, [run]);
let back = (await teamsOf(app))[0]; assert.deepEqual([captainOf(back).name, assistantsOf(back).map(p => p.name), back.players[0].asst], ['Ann', ['Bob'], undefined]);
setAssistant(back, '1', true); assert.equal(captainOf(back), null, 'made an assistant, so no longer main captain'); setCaptainOf(back, '2'); setCaptainOf(back, null); assert.deepEqual([captainOf(back), assistantsOf(back).map(p => p.name)], [null, ['Ann']]);
back.captain = 'gone'; await keepTeams(app, [back]); back = (await teamsOf(app))[0]; assert.ok(!('captain' in back), 'somebody no longer in the team');
const copy = { id: 'c', name: 'Juniors', players: [] }; mergeTeam(copy, back.players.map(({ id: _i, ...p }) => p)); assert.deepEqual(assistantsOf(copy), []);
console.log('my team: ok');
