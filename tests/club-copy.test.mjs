// A Club Match made from another: the same again, and the return fixture. Settings come, scores do not.
import assert from 'node:assert/strict';
import { copyOf, swapSides } from '../js/club-copy.js';

const course = { id: 'eb', name: 'East Berkshire', tee: { name: 'White', par: [4], si: [1] } }, venue = { id: 'wi', name: 'Windlesham', tee: { name: 'Yellow', par: [5], si: [1] } };
const live = () => ({
  t: { name: 'East Berks v Windlesham', desc: 'Cup', starts: '2027-02-01', status: 'finished', settings: { game: 'club', pct: 85, basis: 'course', see: 'captain', dual: true, ties: 'countback' },
    rounds: [{ n: 1, status: 'closed', holes: 18, game: 'betterball', course, date: '2027-02-01', closedAt: 5, turns: { blue: 1, red: 1 }, groups: [{ id: 'g1', players: ['a', 'b'] }] }],
    cup: { min: 10, club: true, locked: true, out: ['z'], sponsor: { name: 'Pro Shop', art: 's1' }, teams: { blue: { name: 'East Berks', short: 'EB', colour: '#111111', crest: 'x', players: ['a'], captain: { id: 'a', name: 'Ann', here: true }, turn: 3 }, red: { name: 'Windlesham', short: 'WIN', colour: '#222222', players: ['b', 'hidden'], captain: { id: null, name: 'Bob' } } } } },
  players: [{ id: 'a', name: 'Ann', hcp: 9, adj: 10 }, { id: 'b', name: 'Cy', hcp: 4, asst: true, cdh: '1' }, { id: 'z', name: 'Zed', hcp: 1 }], scores: { 1: { g1: {} } },
});
let n = 0; const opts = { id: () => `n${n++}`, arts: { blue: 'EBART', red: 'WIART', sponsor: 'SP' }, me: { id: 'a', name: 'Ann', hcp: 10 }, friends: [{ name: 'ann', cid: 'c-ann' }] }, src = live(), was = JSON.stringify(src);

const d = copyOf(src, { ...opts, people: true, league: { code: 'LLLLLL', leg: 'f1' } });
assert.deepEqual([d.settings.pct, d.settings.see, d.settings.dual, d.cup.min, d.rounds[0].holes, d.rounds[0].game, d.rounds[0].course, d.cup.sponsor], [85, 'captain', true, 10, 18, 'betterball', course, { name: 'Pro Shop', art: 'SP' }]);
assert.deepEqual([d.rounds[0].groups, d.rounds[0].status, d.rounds[0].date, d.starts, d.scores, d.cup.out, d.cup.locked, d.league], [[], 'open', null, null, undefined, [], undefined, { code: 'LLLLLL' }]);
assert.deepEqual(d.players.map(p => [p.name, p.hcp, p.cid, p.asst, p.cdh]), [['Ann', 10, 'c-ann', undefined, undefined], ['Cy', 4, undefined, true, '1']]);
assert.ok(d.players.every(p => !['a', 'b'].includes(p.id))); assert.equal(d.me, d.players[0].id); assert.deepEqual(d.cup.teams.blue.captain, { id: d.me, name: 'Ann', cid: 'c-ann' }); assert.deepEqual(d.cup.teams.red.captain, { id: null, name: 'Bob' });

const r = copyOf(src, { ...opts, people: true, reverse: true, venue, league: { code: 'LLLLLL', leg: 'f1' } }), t = r.cup.teams;
assert.deepEqual([r.name, t.blue.name, t.blue.colour, t.blue.art, t.blue.captain.name, t.red.name, t.red.art, t.red.captain.name, r.rounds[0].course.id, r.league], ['Windlesham v East Berks', 'Windlesham', '#222222', 'WIART', 'Bob', 'East Berks', 'EBART', 'Ann', 'wi', { code: 'LLLLLL', leg: 'f1' }]);
assert.deepEqual([t.red.players, r.settings.pct, r.rounds[0].groups], [[r.me], 85, []]);
assert.equal(JSON.stringify(src), was, 'the match itself is left alone');

const bare = copyOf(src, opts); assert.deepEqual([bare.players.length, bare.cup.teams.blue.players, bare.cup.teams.blue.captain, bare.part, bare.league], [1, [], null, 'one', null]);
const own = live(); own.t.name = 'Presidents’ Cup'; assert.equal(copyOf(own, { ...opts, reverse: true }).name, 'Presidents’ Cup');
assert.equal(swapSides(swapSides(bare, venue), course).name, 'East Berks v Windlesham');
console.log('club-copy ok');
