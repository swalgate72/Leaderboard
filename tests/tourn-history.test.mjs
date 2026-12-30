// Tournaments > History rules (js/tourn-history.js). Run: node tests/tourn-history.test.mjs
import assert from 'node:assert/strict';
import { statusOf, wipeAt, isOver, countdown, canRestore, isHidden, historyList } from '../js/tourn-history.js';
const DAY = 864e5, now = Date.UTC(2027, 5, 1), ago = d => now - d * DAY;
const round = x => ({ n: 1, status: 'open', groups: [{ id: 'g1', players: [] }], ...x });
const rec = (x = {}, t = {}, live = {}) => ({ code: 'ABCDEF', name: 'Spring Cup', ...x, live: { t: { status: 'open', createdAt: ago(5), rounds: [round()], ...t }, players: [], scores: {}, claims: {}, ...live } });
const draft = x => ({ code: 'draft-1', v: 2, draft: { name: 'Trip', rounds: [round()] }, name: 'Trip', editedAt: ago(0), ...x });

assert.equal(statusOf(rec()), 'open'); assert.equal(statusOf(rec({}, {}, { scores: { 1: { g1: {} } } })), 'live'); assert.equal(statusOf(rec({}, {}, { claims: { 1: { g1: {} } } })), 'live');
assert.equal(statusOf(rec({}, { status: 'finished' })), 'finished'); assert.equal(statusOf(draft()), 'draft');
for (const x of [{ removedAt: 1 }, { deletedAt: 1 }, { gone: true }]) assert.equal(statusOf(rec(x)), 'removed');

// removed: 60 days, counted all the way
assert.equal(countdown(rec({ removedAt: now }), now), 'Deletes in 60 days'); assert.equal(countdown(rec({ removedAt: ago(0.5) }), now), 'Deletes in 60 days');
assert.equal(countdown(rec({ removedAt: ago(1) }), now), 'Deletes in 59 days'); assert.equal(countdown(rec({ removedAt: ago(59.5) }), now), 'Deletes in 1 day');
assert.equal(isOver(rec({ removedAt: ago(59.99) }), now), false); assert.equal(isOver(rec({ removedAt: ago(60) }), now), true);
assert.equal(wipeAt(rec({ removedAt: ago(1), deletedAt: ago(30) })), ago(30) + 60 * DAY, 'the server wipes it by its own clock');
// live and not started: never
assert.equal(wipeAt(rec({}, { createdAt: ago(900) })), null); assert.equal(wipeAt(rec({}, { createdAt: ago(900) }, { scores: { 1: { g1: {} } } })), null);
// setups: 60 days from the last edit, said in the last 14
assert.equal(countdown(draft({ editedAt: ago(45) }), now), ''); assert.equal(countdown(draft({ editedAt: ago(46) }), now), 'Deletes in 14 days'); assert.equal(isOver(draft({ editedAt: ago(60) }), now), true);
assert.equal(countdown(draft({ editedAt: ago(50), removedAt: ago(10) }), now), 'Deletes in 50 days');
// finished: a year from the last round closing, said in the last 30 days
const done = (d, x) => rec(x, { status: 'finished', rounds: [round({ status: 'closed', closedAt: ago(d) })] });
assert.equal(countdown(done(334), now), ''); assert.equal(countdown(done(335), now), 'Deletes in 30 days'); assert.equal(isOver(done(364), now), false); assert.equal(isOver(done(365), now), true);
assert.equal(isOver(done(380, { backAt: ago(1) }), now), false, 'one just restored is not wiped at once');
assert.equal(isOver(rec({}, { status: 'finished', updatedAt: ago(10), createdAt: ago(500) }), now), false, 'finished with no scores');

// who can restore
assert.equal(canRestore(rec({ removedAt: 1 })), true); assert.equal(canRestore(rec({ deletedAt: 1 })), false); assert.equal(canRestore(rec({ deletedAt: 1, removedAt: 1 })), false);
assert.equal(canRestore(rec({ deletedAt: 1, secret: 's' })), true); assert.equal(canRestore(rec()), false); assert.equal(isHidden(rec()), false);

// order and search
const a = rec({ code: 'A', name: 'Autumn Cup' }, { starts: '2026-10-01' }), b = rec({ code: 'B', name: 'Spring Cup' }, { starts: '2027-04-01' }), c = rec({ code: 'C', name: 'Winter' }, { rounds: [round({ date: '2027-01-01' })] });
assert.deepEqual(historyList([a, c, b]).map(r => r.code), ['B', 'C', 'A']); assert.deepEqual(historyList([a, c, b], ' cup sp').map(r => r.code), ['B']); assert.deepEqual(historyList([a, b], 'zzz'), []);
console.log('tournament history tests passed');
