// What the Club Admin pages work out for themselves. Run: node tests/club-rules.test.mjs
import assert from 'node:assert/strict';
import { toCsv, textOf, finder, report, staleIn, organiserLink, fmtIndex, gameTitle, plural } from '../club-rules.js';

// A cell a spreadsheet would run as a formula becomes text, and a plus handicap stays a number
assert.equal(toCsv([['Name', 'Index'], ['=HYPERLINK("x")', '+1.2'], ['Al, Ace', -3], ['@a', '+44 20'], [null, '-']]), '\uFEFFName,Index\r\n"\'=HYPERLINK(""x"")",+1.2\r\n"Al, Ace",-3\r\n\'@a,\'+44 20\r\n,\'-\r\n');
assert.equal(textOf(new Uint8Array([0x52, 0xe9, 0x6d, 0x79])), 'Rémy', 'an older Windows file'); assert.equal(textOf(new TextEncoder().encode('Rémy')), 'Rémy');
assert.deepEqual([fmtIndex(-1.2), fmtIndex(null), fmtIndex(8), plural(1, 'round'), plural(1200, 'round')], ['+1.2', '–', '8.0', '1 round', '1,200 rounds']);
assert.ok(gameTitle('stableford') !== 'Other' && gameTitle('foursomes') !== 'Other' && gameTitle('zzz') === 'Other');

const m = (id, name, more = {}) => ({ id, name, hcp: 10, status: 'active', category: null, ...more }), members = [m('1', 'Al Ace', { cdh: '100' }), m('2', 'Sam Same'), m('3', 'Sam Same', { cdh: '300' }), m('4', 'Old Ollie', { status: 'inactive' }), m('5', 'Di Draw')];
const f = finder(members);
assert.deepEqual([f({ name: 'x', cdh: '100' })?.id, f({ name: ' al  ACE ' })?.id, f({ name: 'Sam Same' }), f({ name: 'Sam Same', cdh: '300' })?.id, f({ name: 'Nobody' })], ['1', '1', null, '3', null], 'two with one name are never guessed at');

const raw = { comps: [{ code: 'A', addedAt: '2026-05-01T00:00:00Z' }, { code: 'B', addedAt: '2027-01-01T00:00:00Z' }], people: [{ code: 'A', id: 'p1', name: 'Al Ace' }, { code: 'A', id: 'p2', name: 'Visitor Vic' }, { code: 'B', id: 'q1', name: 'AL ACE' }, { code: 'B', id: 'q2', name: 'Di Draw' }],
  rounds: [{ code: 'A', n: 1, game: 'stableford', date: '2026-05-02', players: ['p1', 'p2'] }, { code: 'B', n: 1, game: 'foursomes', date: null, players: ['q1', 'q2'] }, { code: 'B', n: 2, game: 'foursomes', date: '2027-01-02', players: ['q1', 'q1'] }] };
let r = report(raw, members);
assert.deepEqual([r.rounds, r.comps, r.active, r.played, r.others, r.players.map(p => [p.name, p.rounds, p.comps, p.last])], [3, 2, 4, 2, 1, [['Al Ace', 3, 2, '2027-01-02'], ['Di Draw', 1, 1, '2027-01-01']]]);
assert.deepEqual(r.games.map(g => [g.rounds, g.players]), [[2, 4], [1, 2]]);
r = report(raw, members, '2027-01-01'); assert.deepEqual([r.rounds, r.comps, r.others], [2, 1, 0]);

// New indexes go only into what has not begun, never over one changed by hand, and never to the visitors
const p = (id, name, hcp, adj = hcp) => ({ id, name, hcp, adj }), live = (more = {}, t = {}) => ({ t: { status: 'open', rounds: [{ status: 'open' }], ...t }, players: [p('a', 'Al Ace', 8), p('b', 'Di Draw', 9, 7), p('c', 'Visitor', 3)], scores: {}, claims: {}, ...more });
assert.deepEqual(staleIn(live(), members), [{ id: 'a', name: 'Al Ace', was: 8, hcp: 10 }]);
assert.deepEqual([staleIn(live({ scores: { 1: { g1: {} } } }), members), staleIn(live({}, { rounds: [{ status: 'closed' }] }), members), staleIn(live({ claims: { 1: { g1: {} } } }), members)], [[], [], []]);
const cup = { club: {}, teams: { blue: { name: 'Windlesham', players: ['a'] }, red: { name: 'East Berkshire', players: ['b'] } } };
assert.deepEqual([staleIn(live({}, { cup }), members, 'East Berkshire Golf Club').length, staleIn(live({}, { cup }), members, 'Windlesham Golf Club').length], [0, 1]);

assert.deepEqual(organiserLink(' https://ldrbd.app/?t=abc234#org=abcdefgh123 '), { code: 'ABC234', secret: 'abcdefgh123' }); assert.deepEqual(organiserLink('https://ldrbd.app/t/ABC234#org=abcdefgh123')?.code, 'ABC234'); assert.equal(organiserLink('https://ldrbd.app/t/ABC234'), null);
console.log('club rules: all passed');
