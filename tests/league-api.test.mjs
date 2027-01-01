// Leagues on the server: saving, who may change what, and a Club Match feeding its fixture. Run: node tests/league-api.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { makeKV } from './kv-shim.mjs';
import { makeD1 } from './d1-shim.mjs';
import { digest, table, moments } from '../js/league.js';
const worker = (await import('../cloudflare-worker.js')).default, dir = new URL('../cloudflare/migrations/', import.meta.url);
const env = { GAMES: makeKV(), DB: makeD1(...readdirSync(dir).sort().map(f => new URL(f, dir))) }, sha = s => createHash('sha256').update(s).digest('hex');
const org = { 'X-Organiser-Secret': 'league-secret-1' }, pid = n => `P-${String(n).padStart(8, 'x')}`;
let ip = 1;
const raw = (method, path, body, headers = {}) => worker.fetch(new Request('https://w.dev/t' + path, { method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `10.0.0.${ip++}`, ...headers }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil: p => p });
const call = async (...a) => { const r = await raw(...a); return { status: r.status, j: await r.json() }; };
const tee = { name: 'White', par: Array(18).fill(4), si: Array.from({ length: 18 }, (_, i) => i + 1) };
const clubs = [{ id: 'c1', name: 'East Berks', colour: '#1e3a6e' }, { id: 'c2', name: 'Windlesham' }, { id: 'c3', name: 'Billingbear' }], fixture = (id, home, away, more = {}) => ({ id, home, away, ...more });
const good = { name: 'Winter League 2027', clubs, fixtures: [fixture('f1', 'c1', 'c2', { date: '2027-01-09', games: ['singles', 'nonsense'] }), fixture('f2', 'c2', 'c3', { result: { home: 4, away: 2.3 } })], points: { win: 2, draw: 1, loss: 0, match: false }, sponsor: { name: 'Pro <b>Shop' }, organiserHash: sha(org['X-Organiser-Secret']) };
let r;
assert.equal((await call('GET', '/cup')).j.league, 1);
for (const bad of [{ name: '' }, { clubs: clubs.slice(0, 1) }, { clubs: [...clubs, { id: 'c4', name: 'east  berks' }] }, { fixtures: [fixture('f1', 'c1', 'c1')] }, { fixtures: [fixture('f1', 'c1', 'c9')] }, { fixtures: [fixture('f1', 'c1', 'c2'), fixture('f1', 'c2', 'c3')] }, { organiserHash: 'x' }]) assert.equal((await call('POST', '/league', { ...good, ...bad })).status, 400, JSON.stringify(bad));
assert.equal((await call('POST', '/league', { ...good, fixtures: [fixture('f1', 'c1', 'c2', { code: 'ZZZZZZ' })] })).j.code, 'no_match');
const code = (await call('POST', '/league', good)).j.code; assert.match(code, /^[A-Z0-9]{6}$/);
r = (await call('GET', `/${code}`)).j; assert.deepEqual([r.league.fixtures[0].games, r.league.fixtures[1].result, r.league.sponsor.name, r.league.rev, r.marks], [['singles'], { home: 4, away: 2.5 }, 'Pro  b Shop', 1, {}]);
assert.equal(JSON.stringify(r).includes('hash'), false);
// The table is a choice. One that does not say has a table, as leagues did before. Points are kept while it is off.
assert.equal((await call('GET', '/cup')).j.leagueTable, 1); assert.equal(r.league.table, true);
{
  const c = (await call('POST', '/league', { ...good, table: false, points: { win: 3, draw: 1 } })).j.code, get = async () => (await call('GET', `/${c}`)).j.league;
  let l = await get(); assert.deepEqual([l.table, l.points.win], [false, 3]);
  assert.equal((await call('PUT', `/${c}`, { ...l, table: true }, org)).status, 200); l = await get(); assert.deepEqual([l.table, l.points.win], [true, 3]);
}
assert.equal((await call('GET', `/${code}/organiser`, null, org)).status, 200); assert.equal((await call('GET', `/${code}/organiser`, null, { 'X-Organiser-Secret': 'guess-guess' })).status, 401);
assert.equal((await call('PUT', `/${code}`, { ...r.league }, {})).status, 401);

// Crests
const png = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.alloc(60, 7)]).toString('base64');
assert.equal((await call('PUT', `/${code}/art/c1`, { data: png })).status, 401); assert.equal((await call('PUT', `/${code}/art/c9`, { data: png }, org)).status, 404); assert.equal((await call('PUT', `/${code}/art/c1`, { data: 'data:image/svg+xml;base64,PHN2Zz4=' }, org)).status, 400);
r = (await call('PUT', `/${code}/art/c1`, { data: png }, org)).j; const ver = r.league.clubs[0].crest; assert.match(ver, /^[0-9a-f]{12}$/);
assert.equal((await raw('GET', `/${code}/art/c1/${ver}`)).headers.get('Content-Type'), 'image/png'); assert.equal((await raw('GET', `/${code}/art/c1/${'0'.repeat(12)}`)).status, 404);

// A Club Match for the first fixture: singles, two a side
const mo = { 'X-Organiser-Secret': 'match-secret-1' }, people = ['h1', 'h2', 'a1', 'a2'].map((n, i) => ({ id: pid(n), name: `P ${n}`, hcp: 0, cdh: `101234567${i}` }));
const t = { name: 'EB v W', organiser: 'Steve', organiserHash: sha(mo['X-Organiser-Secret']), settings: { game: 'ryder', pct: 100, dual: false }, players: people, seats: { [pid('h1')]: { team: 'blue' }, [pid('h2')]: { team: 'blue' }, [pid('a1')]: { team: 'red' }, [pid('a2')]: { team: 'red' } }, rounds: [{ holes: 18, course: { id: 'c', name: 'East Berks', tee }, groups: [], game: 'singles' }], cup: { club: true, min: 2, teams: { blue: { name: 'East Berks', short: 'EB' }, red: { name: 'Windlesham', short: 'W' } } } };
const m = (await call('POST', '', t)).j.code, lg = async () => (await call('GET', `/${code}`)).j, put = async change => { const now = (await lg()).league; return call('PUT', `/${code}`, { ...now, ...change(now) }, org); };
r = await put(l => ({ fixtures: l.fixtures.map(f => (f.id === 'f1' ? { ...f, code: m } : f)) })); assert.equal(r.status, 200); const first = r.j.marks.f1; assert.ok(first > 0); assert.equal(r.j.league.clubs[0].crest, ver, 'a save keeps the crests');
assert.equal((await call('PUT', `/${code}`, { ...r.j.league, rev: 1 }, org)).j.code, 'changed', 'an older copy can’t undo a newer one');
assert.equal((await put(l => ({ fixtures: [...l.fixtures, fixture('f3', 'c3', 'c1', { code: m })] }))).status, 400, 'one match, one fixture');
r = await call('GET', `/${m}`); assert.deepEqual([r.j.league, r.j.notes], [{ code, name: 'Winter League 2027' }, []]);

// Picks that are still secret are not in what the league hands over
const players = (await call('GET', `/${m}`, null, mo)).j.players; assert.equal(players.length, 4);
await call('PUT', `/${m}/pick/1/blue`, { ids: [pid('h1'), pid('h2')], turn: 0 }, mo);
r = await call('GET', `/${code}/match/f1`); assert.equal(r.status, 200); assert.equal(/P h1|cdh|1012345/.test(JSON.stringify(r.j)), false); assert.equal(digest(r.j).state, 'none');
r = await call('PUT', `/${m}/pick/1/red`, { ids: [pid('a1'), pid('a2')], turn: 0 }, mo); assert.equal(r.status, 200);

// Scores come in: the number goes up, and what it stands for adds up in the table
const card = (ids, v, g) => ({ units: [{ key: 'blue', ids: [], v }], players: ids.map(id => ({ id: pid(id), hcp: 0 })), thru: v.length, count: 18, sent: true, state: { start: 1, log: v.map((_, j) => ({ g: g(j) })) } });
for (const [g, c] of [['g1', card(['h1', 'a1'], [-1, -1, -1, ...Array(11).fill(0), 1, 1, 1, 1], j => [j === 13 ? 1 : 4, 4])], ['g2', card(['h2', 'a2'], Array(10).fill(1), () => [4, 5])]]) {
  await call('POST', `/${m}/claim/1/${g}`, { scorer: g, name: 'Hal', id: c.players[0].id }); assert.equal((await call('PUT', `/${m}/card/1/${g}`, { scorer: g, name: 'Hal', card: c, state: c.state })).status, 200);
}
let now = await lg(); assert.ok(now.marks.f1 > first);
let d = digest((await call('GET', `/${code}/match/f1`)).j); assert.deepEqual([d.state, d.score], ['final', { blue: 2, red: 0 }]);
assert.deepEqual(d.moments.map(x => x.kind), ['ace', 'comeback', 'win']); assert.deepEqual(d.players.find(p => p.name === 'P h1').points, 39);
assert.deepEqual(table(now.league, { f1: d }).map(x => [x.club.name, x.points]), [['Windlesham', 2], ['East Berks', 2], ['Billingbear', 0]], 'two points each, and Windlesham have more match points');

// What a captain adds, before and after the match is over
const cap = (await call('POST', `/${m}/invite/red`, { role: 'captain' }, mo)).j.invite, key = (await call('POST', `/${cap}/accept`, { id: pid('cap'), name: 'Cap Red', hcp: 5 })).j.captain.key, as = { 'X-Cup-Keys': key };
assert.equal((await call('POST', `/${m}/note`, { text: 'x' })).status, 401); assert.equal((await call('POST', `/${m}/note`, { key, text: ' ' }, as)).status, 400);
r = await call('POST', `/${m}/note`, { key, text: 'Holed out from 150 yards', player: pid('a1') }, as); assert.deepEqual(r.j.live.notes.map(n => [n.team, n.text, n.player, n.by]), [['red', 'Holed out from 150 yards', 'P a1', 'Cap Red']]);
const live = (await call('GET', `/${m}`, null, mo)).j; assert.equal((await call('PUT', `/${m}`, { view: 'org', status: 'finished', rounds: live.t.rounds.map(x => ({ ...x, status: 'closed' })) }, mo)).status, 200);
r = await call('POST', `/${m}/note`, { team: 'blue', text: 'Won in the dark' }, mo); assert.equal(r.status, 200); const mine = r.j.live.notes.find(n => n.team === 'blue').id;
await call('DELETE', `/${m}/note/${mine}`, { key }, as); assert.equal((await call('GET', `/${m}`)).j.notes.length, 2, 'not the other club’s'); await call('DELETE', `/${m}/note/${mine}`, {}, mo);
d = digest((await call('GET', `/${code}/match/f1`)).j); assert.ok(d.moments.some(x => x.kind === 'flag' && x.names[0] === 'P a1')); assert.equal(d.moments.length, 4, 'the holes are still there once the round is frozen'); assert.ok(moments(now.league, { f1: d }).length === 4);

// A result typed in by hand, by an organiser for any fixture and by a captain for their own club's
{
  const res = (id, method, body, h) => call(method, `/${code}/result/${id}`, body, h), keys = [{ code: m, key }], find = (j, id) => j.league.fixtures.find(f => f.id === id), x = { home: 'c3', away: 'c1', date: '2027-02-02', result: { home: 3, away: 1, note: 'Played in rain', matches: [{ home: ['Ann', 'Bob'], away: ['Cy'], side: 'home' }, { home: [], away: ['Di'], side: 'away' }] } };
  assert.equal((await res('f7', 'PUT', { fixture: x })).status, 401); assert.equal((await res('f7', 'PUT', { fixture: x, keys: [{ code: m, key: 'guess' }] })).status, 401);
  assert.equal((await res('f7', 'PUT', { fixture: x, keys })).status, 401, 'Windlesham’s captain, for two other clubs');
  assert.equal((await res('f7', 'PUT', { fixture: { ...x, result: { home: 3 } } }, org)).status, 400); assert.equal((await res('f7', 'PUT', { fixture: { ...x, away: 'c3' } }, org)).status, 400);
  let q = await res('f7', 'PUT', { fixture: x, by: 'Steve' }, org); assert.equal(q.status, 200);
  assert.deepEqual([find(q.j, 'f7').hand, find(q.j, 'f7').result], [true, { home: 3, away: 1, note: 'Played in rain', by: 'Steve', matches: [{ home: ['Ann', 'Bob'], away: ['Cy'], side: 'home' }] }]);
  assert.equal((await res('f1', 'PUT', { fixture: { home: 'c1', away: 'c2', result: { home: 1, away: 1 } } }, org)).j.code, 'locked', 'one scored in the app');
  // A captain: a fixture waiting between the same two is used, and only what was made by hand goes altogether
  await put(l => ({ first: 'match', fixtures: [...l.fixtures, fixture('f8', 'c2', 'c1', { date: '2027-03-01', leg: 'f1' })] }));
  q = await res('f9', 'PUT', { fixture: { home: 'c2', away: 'c1', date: null, result: { home: 2.5, away: 1.5 } }, keys }); assert.equal(q.status, 200);
  assert.deepEqual([find(q.j, 'f9'), find(q.j, 'f8').result, find(q.j, 'f8').date, find(q.j, 'f8').leg, q.j.league.first], [undefined, { home: 2.5, away: 1.5, by: 'Windlesham captain' }, '2027-03-01', 'f1', 'match']);
  assert.equal((await res('f7', 'DELETE', { keys })).status, 401); assert.equal((await res('f8', 'PUT', { fixture: { home: 'c3', away: 'c1', result: { home: 1, away: 0 } }, keys })).status, 401, 'it can’t be given to two other clubs');
  q = await res('f8', 'DELETE', { keys }); assert.deepEqual([q.status, find(q.j, 'f8').result], [200, null]);
  q = await res('f7', 'DELETE', {}, org); assert.equal(find(q.j, 'f7'), undefined);
  await put(() => ({ status: 'finished' })); assert.equal((await res('f8', 'PUT', { fixture: { home: 'c2', away: 'c1', result: { home: 1, away: 0 } }, keys })).status, 409); await put(l => ({ status: 'open', fixtures: l.fixtures.filter(f => f.id !== 'f8') }));
}

// The match is gone, but the season still adds up
assert.equal((await call('DELETE', `/${m}`, null, mo)).status, 200);
r = await call('GET', `/${code}/match/f1`); assert.deepEqual([r.j.kept, digest(r.j).score], [true, { blue: 2, red: 0 }]);

// Deleting the league, and bringing it back
assert.equal((await call('DELETE', `/${code}`)).status, 401); assert.equal((await call('DELETE', `/${code}`, null, org)).status, 200);
assert.equal((await call('GET', `/${code}`)).status, 410); assert.equal((await call('POST', `/${code}/restore`, {})).status, 401); assert.equal((await call('POST', `/${code}/restore`, {}, org)).j.league.name, good.name); assert.equal((await call('GET', `/${code}`)).status, 200);
assert.equal((await call('GET', '/QQQQQQ')).j.code, 'not_found');
console.log('league api ok');
