// What the admin app shows, and when a saved-up action may be sent (admin-rules.js). Run: node tests/admin-rules.test.mjs
import assert from 'node:assert/strict';
import { needs, recheck, mergeCourses, cardChanges, cardProblems, tournState, readyRound, adminMayApprove, teeProblems, holeCount, seenCourse, flagText, scoreLine } from '../admin-rules.js';
const holes = f => Array.from({ length: 18 }, (_, i) => f(i)), tee = (name, color, x = {}) => ({ name, color, par: holes(() => 4), si: holes(i => i + 1), yards: holes(() => 400), courseRating: 70, slopeRating: 120, ...x });
const course = (id, x = {}) => ({ id, name: 'C ' + id, tees: [tee('White', 'white')], version: 1, updatedAt: '2026-01-01', ...x });
const req = (id, status, x) => ({ id, status, courseName: 'R ' + id, createdAt: '2026-01-0' + id, ...(x ? { course: { status: 'provisional', version: 1, reports: [], card: course('x'), ...x } } : {}) });

// Needs you, most pressing first
const data = { flags: [{ id: 1, at: '2026-02-02' }], flagsRead: '', requests: [req(1, 'new'), req(2, 'provisional', {}), req(3, 'awaiting-validation', { checkedAt: 'x' }), req(4, 'provisional', { reports: [{}] }), req(5, 'approved', {}), req(6, 'researching')], pending: [course('p')], approved: [course('a'), course('b', { tees: [tee('Navy', 'blue')] })], tourns: [] };
assert.deepEqual(needs(data).map(n => n.kind + n.id), ['flagsflags', 'reported4', 'approve3', 'approve2', 'request1', 'pendingp', 'teestees']);
assert.deepEqual(needs(data, false).map(n => n.kind), ['reported', 'request', 'tees'], 'an assistant only sees what it can do');
assert.equal(needs({ ...data, flagsRead: '2026-02-02' })[0].kind, 'reported');
assert.deepEqual(needs({ requests: [], approved: [] }), []);
assert.deepEqual(teeProblems(course('x', { tees: [tee('White', 'white'), tee('Front', '')] })).length, 1);
assert.equal(holeCount({ tees: [{ par: Array(9).fill(4), yards: 3000 }] }), 9);

// Cards
const old = course('a', { tees: [tee('White', 'white'), tee('Red', 'red')] }), next = structuredClone(old);
assert.deepEqual(cardChanges(old, next), []);
next.tees[0].yards[2] = 410; next.tees[1].name = 'Pink'; next.tees[1].color = 'pink'; next.latitude = 51; next.longitude = -1;
assert.deepEqual(cardChanges(old, next), ['Position: none → 51, -1', 'White hole 3 yards: 400 → 410', 'Pink name: Red → Pink', 'Pink colour: red → pink']);
assert.deepEqual(cardChanges(old, { ...old, tees: [old.tees[0], tee('Blue', 'blue'), old.tees[1]] }), ['New tee: Blue']);
assert.deepEqual(cardChanges(old, { ...old, tees: [old.tees[0]] }), ['Tee taken out: Red']);
assert.deepEqual(cardProblems(old), []);
assert.equal(cardProblems({ ...old, latitude: 51 }).length, 1); assert.ok(cardProblems({ name: 'x', tees: [tee('A', '', { si: holes(() => 1) })] })[0].includes('si must'));

// The server's old copy must not undo what this phone just did
const at = 1e6, mine = course('a', { updatedAt: '2026-03-01', at });
assert.equal(mergeCourses([course('a')], [mine], {}, at + 1000)[0], mine);
assert.equal(mergeCourses([course('a')], [mine], {}, at + 100000)[0].updatedAt, '2026-01-01');
assert.equal(mergeCourses([course('a', { updatedAt: '2026-04-01' })], [mine], {}, at + 1000)[0].updatedAt, '2026-04-01', 'a newer one wins');
assert.deepEqual(mergeCourses([course('a')], [], { a: at }, at + 1000), []); assert.equal(mergeCourses([], [mine], {}, at + 1000).length, 1);

// Saved-up actions are only sent when nothing has moved
const seen = { status: 'provisional', version: 1, reports: 0 }, ap = { kind: 'approve-request', seen };
assert.equal(recheck(ap, req(1, 'provisional', {})), 'send'); assert.equal(recheck(ap, req(1, 'approved', {})), 'done'); assert.equal(recheck(ap, null), 'changed');
for (const x of [{ version: 2 }, { reports: [{}] }]) assert.equal(recheck(ap, req(1, 'provisional', x)), 'changed');
assert.equal(recheck({ kind: 'request-status', body: { status: 'rejected' }, seen: { status: 'new', version: 0 } }, req(1, 'new')), 'send');
assert.equal(recheck({ kind: 'request-status', body: { status: 'rejected' }, seen: { status: 'new', version: 0 } }, req(1, 'provisional', {})), 'changed');
const save = { kind: 'save-course', body: next, seen: seenCourse(old) };
assert.equal(recheck(save, old), 'send'); assert.equal(recheck(save, { ...next, updatedAt: 'later' }), 'done'); assert.equal(recheck(save, { ...old, updatedAt: 'later' }), 'changed'); assert.equal(recheck(save, null), 'changed');
assert.equal(recheck({ kind: 'approve-pending', seen: seenCourse(old) }, old), 'send'); assert.equal(recheck({ kind: 'delete-everything', seen: {} }, old), 'changed', 'anything unknown stops');

// Tournaments
const row = { status: 'open', scored: false }, card = thru => ({ thru, count: 18, sent: thru === 18, units: [{ key: 'a', ids: ['a'], v: holes(i => (i < thru ? 2 : null)) }], players: [] });
const live = (cards, x = {}) => ({ t: { name: 'T', status: 'open', settings: { game: 'stableford', size: 2, ...x }, rounds: [{ n: 1, holes: 18, course: { name: 'C', tee: tee('White') }, groups: [{ id: 'g1', players: ['a'] }] }, { n: 2, holes: 18, course: { name: 'C', tee: tee('White') }, groups: [] }] }, players: [{ id: 'a', name: 'Ana', hcp: 10 }], scores: { 1: cards } });
assert.equal(tournState(row, live({})).key, 'open'); assert.equal(tournState(row, live({ g1: card(4) })).key, 'live');
const ready = live({ g1: card(18) });
assert.equal(tournState(row, ready).key, 'ready'); assert.equal(readyRound(ready).n, 1); assert.ok(scoreLine(ready).text.startsWith('Ana leads'));
assert.equal(adminMayApprove(ready, readyRound(ready)), true); const auto = live({ g1: card(18) }, { change: 'auto' }); assert.equal(adminMayApprove(auto, readyRound(auto)), false);
assert.deepEqual(needs({ tourns: [{ row: { code: 'ABCDEF' }, live: ready }] }).map(n => n.kind), ['round']);
assert.equal(tournState({ status: 'finished' }).key, 'finished'); assert.equal(tournState({ status: 'open', scored: true }).key, 'live');
assert.ok(flagText({ result: 'refused', who: 'Muse', action: 'Tried' }).title.includes('Muse'));
console.log('admin rules ok');
