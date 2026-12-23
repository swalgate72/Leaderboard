// Tournament routes of cloudflare-worker.js (/t). Run: node tests/tournament-api.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { makeKV } from './kv-shim.mjs';
const worker = (await import('../cloudflare-worker.js')).default;
const env = { GAMES: makeKV() };
const secret = 'organiser-secret-1', organiserHash = createHash('sha256').update(secret).digest('hex');
async function call(method, path, body, headers = {}) {
  const r = await worker.fetch(new Request('https://w.dev' + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil: p => p });
  return { status: r.status, j: await r.json() };
}
const org = { 'X-Organiser-Secret': secret };
const id = c => `P-${String(c).repeat(8)}`, [A, B, C, D, E] = 'abcde'.split('').map(id);
const tee = { name: 'White', par: Array(18).fill(4), si: Array.from({ length: 18 }, (_, i) => i + 1), courseRating: 70, slopeRating: 120 };
const round = (groups = [], x = {}) => ({ holes: 18, course: { id: 'c1', name: 'Bearwood', tee }, groups, ...x });
const people = [[A, 'Ana'], [B, 'Ben'], [C, 'Cal'], [D, 'Dee']].map(([i, name]) => ({ id: i, name, hcp: 10 }));
const base = { name: 'Spring Cup', organiserHash, organiser: 'Ana', settings: { game: 'stableford', pct: 95, size: 2, junk: 1 }, players: people, rounds: [round([{ id: 'g1', time: '09:00', players: [A, B] }, { id: 'g2', players: [C, D] }]), round()] };
let r;

// create, with bad input refused
r = await call('POST', '/t', { ...base, name: ' ' }); assert.equal(r.status, 400);
r = await call('POST', '/t', { ...base, organiserHash: 'x' }); assert.equal(r.status, 400);
r = await call('POST', '/t', { ...base, rounds: [round([{ id: 'g1', players: [A] }, { id: 'g2', players: [A] }])] }); assert.equal(r.status, 400, 'nobody is in two groups');
r = await call('POST', '/t', base); assert.equal(r.status, 201);
const code = r.j.code; assert.match(code, /^[A-Z0-9]{6}$/);

r = await call('GET', '/t/' + code.toLowerCase());
assert.equal(r.j.t.name, 'Spring Cup'); assert.equal(r.j.players.length, 4); assert.equal(r.j.t.settings.junk, undefined);
assert.equal(JSON.stringify(r.j).includes(organiserHash), false, 'the organiser hash is never sent out');
r = await call('GET', '/t/ZZZZZZ'); assert.equal(r.status, 404); assert.equal(r.j.code, 'not_found');

// joining twice, and joining by a name already on the list, never adds anyone
r = await call('POST', `/t/${code}/join`, { id: A }); assert.equal(r.j.id, A);
r = await call('POST', `/t/${code}/join`, { id: A }); assert.equal(r.j.id, A);
r = await call('POST', `/t/${code}/join`, { id: E, name: ' ben ', hcp: 9 }); assert.equal(r.j.id, B, 'matched by name');
r = await call('POST', `/t/${code}/join`, { id: E, name: 'Eve', hcp: 99 }); assert.equal(r.j.id, E);
r = await call('POST', `/t/${code}/join`, { id: E, name: 'Eve', hcp: 20 }); assert.equal(r.j.id, E);
r = await call('POST', `/t/${code}/join`, { id: id('f'), name: 'EVE', hcp: 20 }); assert.equal(r.j.id, E, 'the same new name twice');
r = await call('GET', '/t/' + code); assert.equal(r.j.players.length, 5); assert.deepEqual(r.j.joined.sort(), [A, B, E]);
assert.equal(r.j.players.find(p => p.id === E).hcp, 20);

// organiser only
r = await call('PUT', '/t/' + code, { name: 'X' }); assert.equal(r.status, 401);
r = await call('GET', `/t/${code}/organiser`, null, org); assert.equal(r.status, 200);
r = await call('GET', `/t/${code}/organiser`, null, { 'X-Organiser-Secret': 'no' }); assert.equal(r.status, 401);
r = await call('PUT', '/t/' + code, { players: people, removed: [E] }, org); assert.equal(r.j.players.length, 4, 'taken out stays out');
r = await call('GET', '/t/' + code); assert.equal(r.j.players.length, 4);

// one phone scores a group; another has to say so to take over
const card = (thru, sent = false) => ({ units: [{ key: A, ids: [A], v: Array(18).fill(2) }], players: [], thru, count: 18, sent, state: { log: [1] } });
r = await call('POST', `/t/${code}/claim/1/g1`, { scorer: 'phone-1', name: 'Ana' }); assert.equal(r.status, 200);
r = await call('POST', `/t/${code}/claim/1/g1`, { scorer: 'phone-2', name: 'Ben' }); assert.equal(r.status, 409); assert.equal(r.j.name, 'Ana');
r = await call('PUT', `/t/${code}/card/1/g1`, { scorer: 'phone-2', card: card(1) }); assert.equal(r.j.code, 'taken');
r = await call('PUT', `/t/${code}/card/1/g1`, { scorer: 'phone-1', name: 'Ana', card: card(3) }); assert.equal(r.status, 200);
r = await call('POST', `/t/${code}/claim/1/g1`, { scorer: 'phone-2', name: 'Ben', force: true }); assert.equal(r.status, 200);
r = await call('PUT', `/t/${code}/card/1/g1`, { scorer: 'phone-1', card: card(4) }); assert.equal(r.status, 409, 'the first phone can no longer overwrite');
r = await call('GET', `/t/${code}/card/1/g1`); assert.deepEqual(r.j.state, { log: [1] }); assert.equal(r.j.scorerHash, undefined);
r = await call('GET', '/t/' + code);
assert.equal(r.j.scores[1].g1.thru, 3); assert.equal(r.j.scores[1].g1.state, undefined); assert.equal(r.j.claims[1].g1.name, 'Ben');
assert.equal(/phone-|Hash|"hash"/.test(JSON.stringify(r.j)), false, 'scorer ids stay private');
r = await call('PUT', `/t/${code}/card/1/g9`, { scorer: 'x', card: card(1) }); assert.equal(r.status, 404);

// closing locks the round
const rounds = (await call('GET', '/t/' + code)).j.t.rounds;
r = await call('PUT', '/t/' + code, { rounds: [{ ...rounds[0], status: 'closed' }, rounds[1]] }, org);
assert.equal(r.j.t.rounds[0].status, 'closed'); assert.equal(r.j.scores[1].g1.thru, 3);
r = await call('PUT', `/t/${code}/card/1/g1`, { scorer: 'phone-2', card: card(5) }); assert.equal(r.j.code, 'closed');
r = await call('POST', `/t/${code}/claim/1/g1`, { scorer: 'phone-2' }); assert.equal(r.j.code, 'closed');
r = await call('POST', `/t/${code}/join`, { id: id('g'), name: 'Late Lee', hcp: 3 });
r = await call('GET', '/t/' + code); assert.equal(r.j.players.at(-1).from, 2, 'a late player starts in the open round');

// finishing stops new joins; an unlocked round freezes then
r = await call('PUT', '/t/' + code, { status: 'finished' }, org); assert.equal(r.j.t.status, 'finished');
r = await call('POST', `/t/${code}/join`, { id: id('h'), name: 'Too Late' }); assert.equal(r.j.code, 'finished');
r = await call('POST', '/t', { ...base, settings: { ...base.settings, lock: 'finished' } }); const c2 = r.j.code;
r = await call('GET', '/t/' + c2);
await call('PUT', '/t/' + c2, { rounds: [{ ...r.j.t.rounds[0], status: 'closed' }, r.j.t.rounds[1]] }, org);
r = await call('PUT', `/t/${c2}/card/1/g1`, { scorer: 'p', card: card(18, true) }); assert.equal(r.status, 200, 'can still be fixed');
r = await call('PUT', '/t/' + c2, { status: 'finished' }, org); assert.equal(r.j.scores[1].g1.thru, 18);
r = await call('PUT', `/t/${c2}/card/1/g1`, { scorer: 'p', card: card(1) }); assert.equal(r.j.code, 'closed');

// cancelling a round frees the group
r = await call('POST', '/t', base); const c3 = r.j.code;
await call('POST', `/t/${c3}/claim/1/g1`, { scorer: 'p', name: 'Ana' }); await call('PUT', `/t/${c3}/card/1/g1`, { scorer: 'p', card: card(2) });
await call('DELETE', `/t/${c3}/claim/1/g1`, { scorer: 'p', wipe: true });
r = await call('GET', '/t/' + c3); assert.deepEqual([r.j.claims[1], r.j.scores[1]], [{}, {}]);

// older tournaments still answer on their own routes
r = await call('POST', '/tournament', { name: 'Old', duration: '1m', format: 'stableford', organiserHash }); assert.equal(r.status, 201);
r = await call('GET', '/tournament/' + r.j.code); assert.equal(r.j.name, 'Old');
console.log('tournament api tests passed');
