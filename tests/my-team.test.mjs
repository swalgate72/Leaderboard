// A captain's own team: kept between matches, in step with friends, and merged without doubles.
// Run: node tests/my-team.test.mjs
import assert from 'node:assert/strict';
import { teamOf, mergeTeam, keepTeam, mailTo, sameName } from '../js/my-team.js';

let held = null, told = 0;
const app = { team: { get: async () => held && structuredClone(held), set: async v => { held = structuredClone(v); } }, changed: () => { told++; }, friends: () => friends };
let friends = [{ name: 'Tom Ash', hcp: 9.4, cloudPlayerId: 'P1' }, { name: 'Una Bell', hcp: '' }];
let t = await teamOf(app); assert.deepEqual(t, { name: '', players: [] });
assert.equal(mergeTeam(t, [{ name: ' Una  Bell ', hcp: 20 }, { name: 'Tom Ash', hcp: 12, cid: 'P1' }, { name: 'tom ash', hcp: 12 }, { name: ' ' }]), 2);
assert.deepEqual(t.players.map(p => [p.name, p.hcp]), [['Tom Ash', 12], ['Una Bell', 20]]); assert.ok(t.players.every(p => /^P-/.test(p.id) || p.id));
t.name = ' East  Berks '; await keepTeam(app, t); assert.equal(held.name, 'East Berks'); assert.equal(told, 1, 'the cloud backup hears of it');
// A friend's handicap is today's. One who has none keeps what was saved
t = await teamOf(app); assert.deepEqual(t.players.map(p => p.hcp), [9.4, 20]);
friends = [{ name: 'Thomas Ash', hcp: 8, cloudPlayerId: 'P1' }, { name: 'Una Bell', hcp: 18, cloudPlayerId: 'P2' }]; t = await teamOf(app); assert.deepEqual(t.players.map(p => [p.name, p.hcp, p.cid]), [['Tom Ash', 8, 'P1'], ['Una Bell', 18, 'P2']], 'found by account, or by name once they join');
// A list or a match fills in what is missing and never blanks anything
assert.equal(mergeTeam(t, [{ name: 'U Bell', cdh: '1012345678', hcp: 17 }, { name: 'Una Bell', cdh: '1012345678', email: 'una@example.com' }, { name: 'U. Bell', cdh: '1012345678' }]), 1);
assert.equal(t.players.find(p => p.name === 'U Bell').cdh, '1012345678'); assert.equal(t.players.length, 3);
const una = t.players.find(p => p.email) ?? {}; assert.equal(una.email, 'una@example.com'); mergeTeam(t, [{ name: una.name, hcp: undefined }]); assert.ok(una.email && Number.isFinite(una.hcp));
assert.ok(sameName(' Una  bell', 'una Bell'));
const m = mailTo(['a+b@example.com', 'c@example.com'], 'A & B', 'One\nTwo?'); assert.equal(m, 'mailto:?bcc=a%2Bb%40example.com,c%40example.com&subject=A%20%26%20B&body=One%0ATwo%3F');
console.log('my team: ok');
