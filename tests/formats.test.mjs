// The game list, setup defaults and what a round is started with. Run: node tests/formats.test.mjs
import assert from 'node:assert/strict';
import * as F from '../js/formats.js';
import * as U from '../js/setup.js';
import * as S from '../scoring.js';

const par = [4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5];
const si  = [7, 3, 15, 1, 11, 5, 17, 9, 13, 8, 4, 16, 2, 12, 6, 18, 10, 14];
const titles = (n, tab) => F.gamesFor(n).filter(g => g.tab === tab).map(g => g.title);

// Lists by number of players
assert.deepEqual(titles(1, 'solo'), ['Stableford', 'Stroke Play']);
assert.deepEqual([titles(1, 'pairs'), titles(1, 'teams')], [[], []]);
assert.deepEqual(titles(2, 'solo'), ['Match Play', 'Stableford', 'Stroke Play', 'Skins', 'In the Chair']);
assert.deepEqual(titles(3, 'solo'), ['Wolf', 'Rowan', 'Split 6', 'Stableford', 'Stroke Play', 'Skins', 'In the Chair']);
assert.deepEqual(titles(3, 'teams'), ['Scramble', 'Shamble', 'Best 2']);
assert.deepEqual(titles(4, 'pairs'), ['Better Ball', 'Daytona', 'Shamble 2 vs 2', 'Combined Score', 'Scramble 2 vs 2', 'Foursomes', 'Greensomes']);

// Every game has a full rules page, a suggested allowance setup can show, and no page is left over
for (const g of F.GAMES) {
  const r = F.RULES[g.id];
  for (const k of ['lead', 'chips', 'aim', 'how', 'scoring', 'handicaps', 'example', 'choices', 'note']) assert.ok(r[k]?.length, `${g.id} ${k}`);
  assert.ok(F.ALLOWANCES.includes(g.allowance), g.id);
  assert.match(U.rulesHtml(g, 'x'), /Your settings/);
}
assert.deepEqual(Object.keys(F.RULES).sort(), F.GAMES.map(g => g.id).sort());

// Every game, size and scoring choice: starts, scores 18 holes, and gives the shots Review showed
const names = ['A', 'B', 'C', 'D'], from = [18.7, 12.2, 9.4, 21.5];
let rounds = 0;
for (const g of F.GAMES) for (const size of g.sizes) for (const mode of g.modes ?? [null]) for (const pct of F.ALLOWANCES) {
  const flow = { ...U.gameDefaults(g), size, pct, ...(mode ? { mode } : {}) }, hcps = from.slice(0, size);
  const plan = U.roundPlan(flow, hcps), shown = U.shotsByHole(flow, hcps, si);
  let gs = S.buildInitialState({ format: g.format, names: names.slice(0, size), handicapIndexes: hcps, si, par, numHoles: 18, holeOffset: 0, courseName: '', teeName: '', ...plan.options, ...plan.state });
  Object.assign(gs, plan.state);
  const oneBall = plan.h.team, two = plan.pairs && oneBall;
  for (let h = 0; h < 18; h++) gs = S.processHole(gs, two ? [par[h], par[h] + 1] : oneBall ? [par[h], 0] : [...hcps.map((_, i) => par[h] + i % 2), ...(g.id === 'wolf' ? [S.LONE_WOLF] : [])]);
  assert.equal(gs.log.length, 18, `${g.id} ${size}`);
  shown.forEach((u, k) => {
    const got = gs.log.map(e => (oneBall && !two ? e.teamExtra : e.extras?.[k] ?? S.indivStrokesOnHole(gs.playingHandicaps[k], e.si)) ?? 0);
    const want = si.map((_, h) => Number(Object.entries(u.on).find(([, holes]) => holes.includes(h + 1))?.[0] ?? 0));
    assert.deepEqual(got, want, `${g.id} ${size} ${mode} ${pct}% unit ${k}`);
  });
  assert.equal(F.gameOfRound(gs).id, g.id);
  rounds++;
}
assert.ok(rounds > 100);

// Daytona: 90% of the difference, or nobody gets a shot on gross scores (mock-up figures)
{
  const flow = { ...U.gameDefaults(F.gameById('daytona')), size: 4 };
  const h = U.flowHandicaps(flow, [20, 13, 10, 23]);
  assert.deepEqual([h.playing, h.units.map(u => u.shots)], [[18, 12, 9, 21], [9, 3, 0, 12]]);
  assert.deepEqual(U.flowHandicaps({ ...flow, gross: true }, [20, 13, 10, 23]).units.map(u => u.shots), [0, 0, 0, 0]);
  assert.equal(U.roundPlan({ ...flow, cap: true }, [20, 13, 10, 23]).options.daytonaCap, 9);
}
// Shamble minimum drives: the usual number, and never more than can be met
assert.deepEqual([2, 3, 4].map(n => [F.usualDrives(18, n), F.usualDrives(9, n)]), [[6, 3], [4, 2], [3, 1]]);
assert.deepEqual([F.mostDrives(18, 4), F.mostDrives(9, 4)], [4, 2]);

// Worked example from the approved mock-up: Better Ball Match Play at 85%
{
  const flow = { ...U.gameDefaults(F.gameById('betterball')), size: 4, mode: 'match' };
  const h = U.flowHandicaps(flow, [20, 13, 10, 23]);
  assert.deepEqual([h.playing, h.units.map(u => u.shots)], [[17, 11, 9, 20], [8, 2, 0, 11]]);
}
// Back nine shows real hole numbers
assert.deepEqual(U.shotsByHole({ ...U.gameDefaults(F.gameById('stableford')), size: 1, pct: 100 }, [4], si.slice(9), 9)[0].on, { 1: [11, 13] });
assert.deepEqual(F.driveChoices(18, 4), [2, 3, 4]);
assert.deepEqual(F.driveChoices(9, 4), [1, 2]);
assert.equal(U.cardProblem({ par, si }, 0, 18), null);
assert.equal(U.cardProblem({ par, si: si.map((v, i) => (i ? v : 3)) }, 0, 18).blocked, false);
assert.equal(U.cardProblem({ par: [], si }, 0, 18).blocked, true);

// Short names never leave two players looking the same
assert.deepEqual(S.shortNames(['Meta Muse', 'Test User1', 'Test User2']), ['Meta', 'Test User1', 'Test User2']);
assert.deepEqual(S.shortNames(['Steve Walgate', 'Steve Jones', 'Alex']), ['Steve W', 'Steve J', 'Alex']);
assert.deepEqual(S.shortNames(['Ann Smith', 'Ann Smyth', 'Ann']), ['Ann Smith', 'Ann Smyth', 'Ann']);
assert.deepEqual(S.shortNames(['Al Fox', 'Al Fox', '']), ['Al Fox (1)', 'Al Fox (2)', 'Player 3']);

// One score is marked in each Better Ball pair, also when partners are level
assert.deepEqual(S.betterBallCounting([4, 4, 5, 3], true), [0, 3]);
assert.deepEqual(S.betterBallCounting([2, 3, 1, 1], false), [1, 2]);

// Nine holes on an 18-hole card: the full handicap gives only the shots that fall on those holes.
// East Berkshire front 9, 95%: 17, 23 and 14 are 8, 11 and 7 shots. Halving the handicap too would give 4, 6 and 3.
{
  const si9 = [18, 14, 4, 10, 16, 8, 2, 6, 12], flow = { ...U.gameDefaults(F.gameById('stableford')), size: 3 }, hcps = [18, 24, 15];
  const shown = U.shotsByHole(flow, hcps, si9), plan = U.roundPlan(flow, hcps);
  assert.deepEqual(shown.map(u => [u.hcp, u.total]), [[17, 8], [23, 11], [14, 7]]);
  assert.deepEqual(plan.state.playingHandicaps.map(h => si9.reduce((t, s) => t + S.indivStrokesOnHole(h, s), 0)), [8, 11, 7]);
}

console.log(`formats tests passed (${rounds} rounds)`);
