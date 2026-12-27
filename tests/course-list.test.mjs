// The course list: A–Z, nearest, search, and course positions through the Worker.
// Run: node tests/course-list.test.mjs
import assert from 'node:assert/strict';
import { orderCourses, milesBetween, milesText, matches, whereIs } from '../js/course-list.js';
import { cleanCourse, coordsOf, planCourses } from '../js/course-sync.js';
const at = (name, latitude, longitude, more = {}) => ({ id: name, name, ...(latitude == null ? {} : { latitude, longitude }), ...more });
const names = rows => rows.map(r => r.course.name);

// ── Order ──
const here = { latitude: 51.41, longitude: -0.83 };
const list = [at('Windlesham', 51.3662, -0.6833), at('Zed Links'), at('The Grove', 51.68, -0.43), at('Pennard', 51.5723, -4.093), at('aldenham'), at('East Berkshire', 51.3712, -0.8183)];
assert.deepEqual(names(orderCourses(list)), ['aldenham', 'East Berkshire', 'The Grove', 'Pennard', 'Windlesham', 'Zed Links']);
const near = orderCourses(list, here);
assert.deepEqual(names(near), ['East Berkshire', 'Windlesham', 'The Grove', 'Pennard', 'aldenham', 'Zed Links']);
assert.deepEqual(near.slice(-2).map(r => r.miles), [null, null]); assert.equal(list[0].name, 'Windlesham');
assert.ok(orderCourses(list).every(r => r.miles === null));
// London to Cardiff is about 131 miles
assert.ok(Math.abs(milesBetween({ latitude: 51.5074, longitude: -0.1278 }, { latitude: 51.4816, longitude: -3.1791 }) - 131.4) < 1);
assert.deepEqual([0, 4.24, 9.94, 9.96, 12.5, 140.2].map(milesText), ['0.0 mi', '4.2 mi', '9.9 mi', '10 mi', '13 mi', '140 mi']);
assert.ok(matches({ name: 'Denham', location: 'Denham, Uxbridge' }, ' uxb ') && matches({ name: 'X', town: 'Hook' }, 'hook') && !matches({ name: 'X' }, 'null'));

// ── Positions ──
for (const bad of [{}, { latitude: 51 }, { latitude: 91, longitude: 0 }, { latitude: 0, longitude: 181 }, { latitude: null, longitude: null }, { latitude: '', longitude: '' }]) assert.equal(coordsOf(bad), null);
assert.deepEqual(coordsOf({ latitude: 0, longitude: 0 }), { latitude: 0, longitude: 0 });
assert.deepEqual(whereIs(at('Windlesham (my version)'), list), coordsOf(list[0])); assert.equal(whereIs(at('Nowhere (my version)'), list), null);
const holes = f => Array.from({ length: 18 }, (_, i) => f(i)), tees = [{ name: 'White', par: holes(() => 4), si: holes(i => i + 1) }];
assert.ok(!('latitude' in cleanCourse({ id: 'c_1', name: 'A', tees }))); assert.equal(cleanCourse({ id: 'c_1', name: 'A', tees, latitude: 51, longitude: -1 }).latitude, 51);
// A position reaches a phone that already has the course, without looking like a correction, and can be taken off again
const lib = more => [{ id: 'c_1', name: 'A', tees, version: 1, ...more }], play = (local, library) => { const p = planCourses({ local, library, mine: [] }); return { ...p, after: p.put.length ? p.put : local }; };
const first = play([], lib()), moved = play(first.after, lib({ latitude: 51, longitude: -1 }));
assert.equal(moved.put.length, 1); assert.deepEqual(coordsOf(moved.after[0]), { latitude: 51, longitude: -1 }); assert.deepEqual(moved.corrected, []);
assert.equal(play(moved.after, lib({ latitude: 51, longitude: -1 })).put.length, 0); assert.equal(coordsOf(play(moved.after, lib()).after[0]), null);
console.log('course list tests passed');
