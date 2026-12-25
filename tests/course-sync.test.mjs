// Keeping the phone's courses in step with the course library.
// Run: node tests/course-sync.test.mjs
import assert from 'node:assert/strict';
import { planCourses, cleanCourse, courseMark, followSetup, isProvisional, cardOf } from '../js/course-sync.js';
const holes = f => Array.from({ length: 18 }, (_, i) => f(i));
const par = holes(() => 4), si = holes(i => i + 1);
const tee = (name, more = {}) => ({ name, color: 'white', courseRating: null, slopeRating: null, yards: holes(() => null), si, par, ...more });
const rated = (name, r = 70, s = 120) => tee(name, { courseRating: r, slopeRating: s });
const lib = (id, name, tees, more = {}) => ({ id, name, location: 'Ascot', town: 'Ascot', country: 'England', tees, version: 1, ...more });
const at = '2026-01-01T00:00:00.000Z', later = '2026-06-01T00:00:00.000Z';
const mine = (id, name, tees, more = {}) => ({ id, name, location: null, town: null, country: null, tees, isDefault: false, sharedId: null, version: 1, createdAt: at, updatedAt: at, ...more });
const seeds = [{ name: 'Windlesham Golf Club', tees: [tee('White'), tee('Red')] }];
const WIN = 'c_vgwbjb8a';
// Runs a plan and returns the phone afterwards
function run(local, o) {
  const plan = planCourses({ local, seeds, ...o }), m = new Map(local.map(c => [c.id, c]));
  plan.put.forEach(c => m.set(c.id, c)); plan.del.forEach(id => m.delete(id));
  return { ...plan, after: [...m.values()], get: id => m.get(id) };
}
const names = r => r.after.map(c => c.name).sort();
let r;

// Untouched built-in becomes the library's copy under the same id; courses only on the phone stay
const own = mine('u1', 'My Pitch and Putt', [tee('Mats')]);
r = run([mine('w', 'Windlesham Golf Club', [tee('White'), tee('Red')]), own], { library: [lib(WIN, 'Windlesham', [rated('Navy'), rated('White')]), lib('c_new', 'Theale', [rated('White')])] });
assert.deepEqual(names(r), ['My Pitch and Putt', 'Theale', 'Windlesham']);
assert.equal(r.get('w').catalogue, true); assert.equal(r.get('w').tees[0].slopeRating, 120); assert.equal(r.get('w').location, 'Ascot, England'); assert.deepEqual(r.get('u1'), own);
assert.deepEqual(r.was.w, ['White', 'Red']);
// Running it again changes nothing
const twice = run(r.after, { library: [lib(WIN, 'Windlesham', [rated('Navy'), rated('White')]), lib('c_new', 'Theale', [rated('White')])] });
assert.deepEqual([twice.put, twice.del], [[], []]);
// A correction reaches the phone; setups follow tees by name
const fixed = run(r.after, { library: [lib(WIN, 'Windlesham', [rated('Gold'), rated('Navy', 71), rated('White')], { version: 2 }), lib('c_new', 'Theale', [rated('White')])] });
assert.equal(fixed.put.length, 1); assert.equal(fixed.get('w').version, 2);
const setup = { courseId: 'w', teeIdx: 1, players: [{ teeIdx: 0, teeCourseId: 'w' }, { teeIdx: null }, { teeIdx: 1, teeCourseId: 'other' }] };
assert.ok(followSetup(setup, fixed, fixed.after)); assert.deepEqual([setup.teeIdx, setup.players[0].teeIdx, setup.players[2].teeIdx], [2, 1, 1]);
assert.equal(followSetup({ courseId: 'zz' }, fixed, fixed.after), false);

// A player's own edits are kept beside the library's copy, once
const edited = mine('w', 'Windlesham Golf Club', [tee('White', { courseRating: 69.9, slopeRating: 119 }), tee('Red')], { updatedAt: later });
r = run([edited], { library: [lib(WIN, 'Windlesham', [rated('White')])], home: 'w', used: new Set(['w']) });
assert.deepEqual(names(r), ['Windlesham', 'Windlesham Golf Club (my version)']); assert.equal(r.get('w').tees[0].courseRating, 69.9); assert.equal(r.get(WIN).catalogue, true);
assert.deepEqual(run(r.after, { library: [lib(WIN, 'Windlesham', [rated('White')])] }).put, []);

// Built-in plus a copy added from the library: one course left, the home one, and the other id points to it
const added = mine('x', 'Windlesham', [rated('White')], { sharedId: WIN });
r = run([added, mine('w', 'Windlesham Golf Club', [tee('White'), tee('Red')])], { library: [lib(WIN, 'Windlesham', [rated('White', 71)])], home: 'w' });
assert.equal(r.after.length, 1); assert.deepEqual([r.after[0].id, r.moved], ['w', { x: 'w' }]);
// The library copy, edited on the phone since
r = run([{ ...added, tees: [rated('White', 65)], updatedAt: later }], { library: [lib(WIN, 'Windlesham', [rated('White', 71)])] });
assert.deepEqual(names(r), ['Windlesham', 'Windlesham (my version)']);
// The player's own submission, corrected by the admin before approval
const sent = mine('s', 'Sonning', [rated('White', 68)], { sharedId: 'c_s', updatedAt: later }); sent.mark = courseMark(sent);
r = run([sent], { library: [lib('c_s', 'Sonning', [rated('White', 69)])] }); assert.equal(r.after.length, 1); assert.equal(r.get('s').tees[0].courseRating, 69);

// Taken out of the library: gone, unless it is somebody's home course. An empty or failed answer removes nothing
const cat = id => mine(id, 'Gone ' + id, [rated('White')], { sharedId: 'c_' + id, catalogue: true });
r = run([cat('a'), cat('b')], { library: [lib('c_new', 'Theale', [rated('White')])], used: new Set(['b']) });
assert.deepEqual(names(r), ['Gone b', 'Theale']); assert.ok(!r.get('b').catalogue);
assert.deepEqual(run([cat('a')], { library: [] }).del, []); assert.deepEqual(run([cat('a')], { library: null }).del, []);

// Cards the app can't use
assert.equal(cleanCourse(lib('c', 'Bad', [{ name: 'W', par: 72, si: 1 }])), null);
assert.deepEqual(cleanCourse(lib('c', 'Totals', [rated('White'), { ...rated('Red'), yards: 5600 }, { name: 'Bad', par, si: [1] }])).tees.map(t => [t.name, t.yards[0]]), [['White', null], ['Red', null]]);

// Provisional courses: only from the player's own list, corrected in place, then approved, merged or turned down
const prov = (more = {}) => ({ id: 'c_p', status: 'provisional', version: 1, checked: false, course: { name: 'Hidden', tees: [rated('White')] }, ...more });
r = run([own], { mine: [prov()] }); assert.deepEqual([r.get('c_p').provisional, r.get('c_p').mine, r.get('c_p').checked], [true, true, false]);
const held = r.after, chip = r.get('c_p');
assert.ok(isProvisional(chip, held)); assert.ok(isProvisional(cardOf(chip, chip.tees), []));
r = run(held, { mine: [prov({ version: 2, status: 'awaiting-validation', checked: true, course: { name: 'Hidden', tees: [rated('White', 72)] } })] }); assert.deepEqual([r.get('c_p').version, r.get('c_p').checked, r.get('c_p').tees[0].courseRating], [2, true, 72]);
r = run(held, { library: [lib('c_p', 'Hidden', [rated('White')])], mine: [prov({ status: 'approved' })] }); assert.deepEqual([r.after.length, r.get('c_p').catalogue, r.get('c_p').provisional], [2, true, undefined]);
assert.equal(isProvisional(cardOf(chip, chip.tees), r.after), false, 'the badge goes from older snapshots too');
r = run(held, { mine: [prov({ status: 'approved' })] }); assert.deepEqual([r.put, r.del], [[], []], 'kept until the library has it');
r = run(held, { library: [lib('c_q', 'Hidden Golf Club', [rated('White')])], mine: [prov({ status: 'merged', replacedBy: 'c_q' })] }); assert.deepEqual([r.moved, r.get('c_p')], [{ c_p: 'c_q' }, undefined]);
assert.deepEqual(run(held, { mine: [prov({ status: 'rejected' })] }).del, ['c_p']);
assert.ok(!run(held, { mine: [prov({ status: 'rejected' })], used: new Set(['c_p']) }).get('c_p').provisional);
// Same name as a library course, but not the same course
assert.equal(run(held, { library: [lib('c_z', 'Hidden', [rated('White')])] }).after.length, 3);
// A copy that came with a game goes after 30 days
const game = { ...chip, id: 'g', sharedId: 'c_g', mine: undefined, viaGame: 'ABC123' };
assert.deepEqual(planCourses({ local: [game], now: Date.parse(game.createdAt) + 29 * 864e5 }).del, []); assert.deepEqual(planCourses({ local: [game], now: Date.parse(game.createdAt) + 31 * 864e5 }).del, ['g']);
// A new version of a course this player asked for is worth telling them about, before and after approval
const v2 = [lib('c_p', 'Hidden', [rated('White')], { version: 2 })].map(c => ({ ...c, version: 2 })), okd = run(held, { library: [lib('c_p', 'Hidden', [rated('White')])], mine: [prov({ status: 'approved' })] });
assert.deepEqual(okd.corrected, []); assert.deepEqual(run(okd.after, { library: v2, mine: [prov({ status: 'approved' })] }).corrected, ['Hidden']);
assert.deepEqual(run(okd.after, { library: v2, mine: [] }).corrected, []); assert.deepEqual(run(held, { mine: [prov({ version: 2 })] }).corrected, ['Hidden']);
// A snapshot shares nothing with the course it came from
const snap = cardOf(chip, chip.tees); chip.tees[0].par[0] = 5; assert.equal(snap.tees[0].par[0], 4);
console.log('course sync tests passed');
