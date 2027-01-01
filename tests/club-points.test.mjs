// Stableford in a Club Match: how a match is won, the points board, two matches on one phone, and the files of the
// result. Run: node tests/club-points.test.mjs (set OUT=folder to look at the files)
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { matchState, pointsBoard, cupScore, cupWinner, cupSettings, cupGames, countbackOf } from '../js/cup.js';
import { groupCard, groupStates, holeStats, handicapFor } from '../js/standings.js';
import { roundPlan } from '../js/setup.js';
import { digest } from '../js/league.js';
import { isTwoMatches, matchParts } from '../scoring.js';
import { processHole } from '../scoring.js';
import { resultModel, xlsxOf, pdfOf } from '../js/club-file.js';

assert.deepEqual(cupGames(false).map(g => g.id).filter(x => x.startsWith('stable')), []); assert.equal(cupGames(true).length, 8);
const par = Array.from({ length: 18 }, (_, i) => [4, 5, 3, 4, 4, 4][i % 6]), si = [7, 1, 15, 3, 11, 9, 5, 17, 13, 8, 2, 16, 4, 12, 10, 6, 18, 14];
const course = { id: 'c', name: 'East Berkshire', tee: { name: 'White', par, si, rating: 70, slope: 113 } };
const people = [['a', 'Ann Trent', 0], ['b', 'Bill Ö’Neil', 18], ['c', 'Cara Łuk', 9], ['d', 'Dev Shah', 18]].map(([id, name, hcp]) => ({ id, name, hcp }));
const team = (name, players, colour) => ({ name, short: name.slice(0, 3).toUpperCase(), players, colour, captain: { id: players[0], name: people.find(p => p.id === players[0]).name } });
const make = (game, groups, more = {}) => ({ t: { name: 'Winter Match', status: 'open', settings: { game: 'club', pct: 100, basis: 'index', ties: 'countback', ...more }, cup: { club: true, min: 2, out: [], teams: { blue: team('East Berkshire', ['a', 'c'], '#14612f'), red: team('Windlesham', ['b', 'd'], '#7a1f35') } },
  rounds: [{ n: 1, game, status: 'open', course, holes: 18, date: '2027-02-06', groups }] }, players: people, scores: { 1: {} } });
// A round as the phone plays it
function play(live, ids, groups, holes) {
  const r = live.t.rounds[0], set = cupSettings(live.t, r), plan = id => roundPlan({ ...set, size: id.length }, id.map(x => handicapFor(people.find(p => p.id === x), set, r)), 18), plans = groups ? [plan(ids.slice(0, 2)), plan(ids.slice(2))] : [plan(ids)];
  const state = Object.fromEntries(Object.keys(plans[0].state).map(k => [k, plans.flatMap(p => p.state[k])]));
  let gs = { format: plans[0].game.format, names: ids, par, si, numHoles: 18, holeOffset: 0, hole: 0, log: [], totals: ids.map(() => 0), teamPts: [0, 0], teamNets: [0, 0], ...plans[0].options, ...state, tourn: { group: 'g1', ids, settings: set, ...(groups ? { groups } : {}) } };
  holes.forEach(g => { gs = processHole(gs, g); });
  return gs;
}
const cardOf = (gs, live) => ({ ...groupCard(gs, { settings: gs.tourn.settings, ids: gs.tourn.ids, group: gs.tourn.group }), sent: true, state: { start: 1, log: gs.log.map(e => ({ g: e.grosses })) } });

// Two singles, one phone. Ann: pars, 36. Bill off 18: bogeys, 36, level. Cara off 9: 36 + 9. Dev: bogeys with a double at the last
const two = [{ id: 'g1', players: ['a', 'b'] }, { id: 'g2', players: ['c', 'd'] }], live = make('stableford', two);
const gs = play(live, ['a', 'b', 'c', 'd'], ['g1', 'g2'], par.map((p, i) => [p, p + 1, p, i === 17 ? p + 2 : p + 1]));
assert.ok(isTwoMatches(gs)); const parts = matchParts(gs); assert.deepEqual(parts.map(p => [p.tourn.group, p.tourn.ids.join('')]), [['g1', 'ab'], ['g2', 'cd']]);
assert.deepEqual(parts[1].playingHandicaps, [9, 18], 'everyone off their own handicap');
parts.forEach(p => { live.scores[1][p.tourn.group] = cardOf(p); });
const sumPar = par.reduce((a, b) => a + b); assert.deepEqual(live.scores[1].g2.players.map(p => [p.gross, p.pts]), [[sumPar, 45], [sumPar + 19, 35]]);
const r = live.t.rounds[0], state = i => matchState(live, r, r.groups[i]);
assert.deepEqual([state(1).side, state(1).text, state(1).state], ['blue', '45–35', 'final']);
// 36 each and the same on every hole: halved even with countback
assert.deepEqual([state(0).side, state(0).pts, state(0).points], [null, { blue: 36, red: 36 }, { blue: 0.5, red: 0.5 }]);
assert.deepEqual(cupScore(live).score, { blue: 1.5, red: 0.5 }); assert.equal(cupWinner(live), 'blue');
// Level in total, better on the last 9: countback, unless the organiser chose half each
const swap = structuredClone(live); swap.scores[1].g1.units[1].v[0] = 1; swap.scores[1].g1.units[1].v[12] = 3;
assert.deepEqual([matchState(swap, r, two[0]).side, matchState(swap, r, two[0]).how], ['red', 'the last 9 holes']); swap.t.settings.ties = 'share'; assert.equal(matchState(swap, r, two[0]).side, null);
assert.equal(countbackOf([2, 2, 2, 2, 2, 2, 2, 2, 3], [3, 2, 2, 2, 2, 2, 2, 2, 2], 9).why, 'the last 6 holes');
// A lead that can't be caught does not end it, and nobody has the point before the last hole
const early = structuredClone(live); early.scores[1].g2.units.forEach((u, k) => { u.v = Array(17).fill(k ? 0 : 4); }); Object.assign(early.scores[1].g2, { thru: 17, sent: false });
assert.deepEqual([matchState(early, r, two[1]).state, matchState(early, r, two[1]).left, groupStates(early, 1)[1].left], ['live', 1, 1]);
// Level matches still being played have no winner on countback yet
assert.deepEqual(pointsBoard(live, r).map(x => [x.pos, x.tied, x.ids[0], x.pts]), [[1, false, 'c', 45], [2, true, 'a', 36], [2, true, 'b', 36], [4, false, 'd', 35]]);
assert.ok(holeStats(parts[0], parts[0].tourn.settings)[0].pts.every(x => x === 2));

// Pairs: the better points on each hole
const pl = make('stablefordpairs', [{ id: 'g1', players: ['a', 'c', 'b', 'd'] }]), pg = play(pl, ['a', 'c', 'b', 'd'], null, par.map((p, i) => [p, p, p + 1, i ? p + 1 : p]));
pl.scores[1].g1 = cardOf(pg); const pr = pl.t.rounds[0], pm = matchState(pl, pr, pr.groups[0]);
assert.ok(!isTwoMatches(pg)); assert.deepEqual([pm.pts, pm.side], [{ blue: 45, red: 37 }, 'blue']); assert.deepEqual(pointsBoard(pl, pr).map(x => [x.ids.join(''), x.pts]), [['ac', 45], ['bd', 37]]);

// The league gets best scores and wins, and no "won from behind" from points
live.t.status = 'finished'; r.status = 'closed';
const d = digest({ live }); assert.equal(d.state, 'final'); assert.deepEqual(d.players.find(p => p.name === 'Cara Łuk').points, 45); assert.ok(!d.moments.some(m => ['comeback', 'win'].includes(m.kind))); assert.equal(d.matches[1].text, '45–35');

// The files say what the board says
const m = resultModel(live); assert.deepEqual(m.clubs.map(c => c.points), [1.5, 0.5]); assert.equal(m.word, 'East Berkshire win');
const g2 = m.rounds[0].matches[1]; assert.deepEqual([g2.text, g2.points, g2.people.map(p => [p.index, p.playing, p.shots])], ['45–35', [1, 0], [[9, 9, 9], [18, 18, 18]]]);
assert.deepEqual(g2.rows.map(x => [x.label, x.total]), [['Cara Łuk', par.reduce((a, b) => a + b)], ['Dev Shah', par.reduce((a, b) => a + b) + 19], ['East Berkshire points', 45], ['Windlesham points', 35]]);
// Match Play, won early, with one not started and one awarded
const mp = make('singles', [...two, { id: 'g3', players: ['a', 'd'] }]); mp.t.rounds[0].groups[2].award = { to: 'red', note: 'Walkover' };
mp.scores[1].g1 = { units: [{ key: 'blue', v: Array(10).fill(1) }, { key: 'red', v: Array(10).fill(-1) }], players: [{ id: 'a', hcp: 0 }, { id: 'b', hcp: 18 }], thru: 10, count: 18, state: { start: 1, log: Array.from({ length: 10 }, () => ({ g: [4, 7], p: [false, true] })) } };
const mm = resultModel(mp).rounds[0].matches; assert.deepEqual(mm.map(x => x.text), ['10&8', 'Not played', 'Awarded']); assert.equal(mm[0].rows[1].cells[0], 'P'); assert.deepEqual(mm[0].rows[2].cells[9], { text: '10UP', side: 0 }); assert.equal(mm[0].people[1].shots, 18);
for (const [name, x] of [['points', live], ['play', mp]]) {
  const pdf = pdfOf(resultModel(x)), xlsx = xlsxOf(resultModel(x));
  assert.equal(String.fromCharCode(...pdf.slice(0, 5)), '%PDF-'); assert.equal(String.fromCharCode(...xlsx.slice(0, 2)), 'PK');
  if (process.env.OUT) { writeFileSync(`${process.env.OUT}/${name}.pdf`, pdf); writeFileSync(`${process.env.OUT}/${name}.xlsx`, xlsx); }
}
console.log('club points ok');
