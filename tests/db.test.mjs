// db.js on a phone whose storage connection has gone dead (iOS does this in the background).
// Run: node tests/db.test.mjs
import assert from 'node:assert/strict';
import { mock } from 'node:test';

// Just enough IndexedDB: one connection object per open; a dead one never answers.
const data = new Map(), conns = [];
let openAnswers = true, allDead = false;
const later = fn => queueMicrotask(fn);
class Tx {
  constructor(db, mode) { this.db = db; this.mode = mode; this.aborted = false; }
  objectStore() {
    const ask = fn => {
      const req = {};
      if (!this.db.dead && !allDead) later(() => { if (!this.aborted) req.onsuccess?.({ target: { result: fn() } }); });
      return req;
    };
    return { transaction: this, get: id => ask(() => data.get(id)), put: r => ask(() => { data.set(r.id, r); }), delete: id => ask(() => { data.delete(id); }) };
  }
  abort() { this.aborted = true; }
}
globalThis.indexedDB = {
  open() {
    const req = {};
    const db = { dead: false, closed: false, close() { this.closed = true; }, transaction(_, mode) { if (this.closed) throw new DOMException('closing', 'InvalidStateError'); return new Tx(this, mode); } };
    if (openAnswers) later(() => { conns.push(db); req.onsuccess?.({ target: { result: db } }); });
    return req;
  },
};
console.warn = () => {};
mock.timers.enable({ apis: ['setTimeout'] });
const { rounds } = await import('../db.js');
// Let promises settle, moving the clock on a second at a time
const pass = async secs => { for (let i = 0; i <= secs; i++) { for (let k = 0; k < 30; k++) await Promise.resolve(); if (i < secs) mock.timers.tick(1000); } };
const watch = p => { const s = { state: 'waiting' }; p.then(v => { s.state = 'done'; s.value = v; }, e => { s.state = 'failed'; s.error = e; }); return s; };

let r = watch(rounds.put({ id: 'a', n: 1 })); await pass(0);
assert.equal(r.state, 'done'); assert.equal(conns.length, 1);

// Dead connection: saved on a new one, and the old one is closed
conns[0].dead = true;
r = watch(rounds.put({ id: 'b', n: 1 })); await pass(3);
assert.equal(r.state, 'waiting'); await pass(1);
assert.equal(r.state, 'done'); assert.equal(conns.length, 2); assert.ok(conns[0].closed); assert.equal(data.get('b').n, 1);

// A connection that was closed underneath: no wait at all
conns[1].closed = true;
r = watch(rounds.getAndPut('b', x => ({ ...x, n: 2 }))); await pass(0);
assert.equal(r.state, 'done'); assert.equal(data.get('b').n, 2); assert.equal(conns.length, 3);

// An ordinary error is not retried
r = watch(rounds.getAndPut('nope', x => x)); await pass(0);
assert.match(r.error.message, /Round not found/); assert.equal(conns.length, 3);

// Nothing answers, not even opening: it gives up with a message, then works once storage is back
allDead = true;
r = watch(rounds.put({ id: 'c' })); await pass(13);
assert.equal(r.error.name, 'StorageTimeout'); assert.ok(!data.has('c'));
allDead = false; openAnswers = false; conns.forEach(c => { c.closed = true; });
r = watch(rounds.put({ id: 'c' })); await pass(11);
assert.equal(r.error.name, 'StorageTimeout');
openAnswers = true;
r = watch(rounds.put({ id: 'c' })); await pass(0);
assert.equal(r.state, 'done'); assert.ok(data.has('c'));
console.log('db: all passed');
