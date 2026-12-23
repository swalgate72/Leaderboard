// Run: node tests/scoring.test.mjs
import assert from 'node:assert/strict';
import * as engine from '../game.js';
import * as S from '../scoring.js';

// Compare as saved: rounds are stored as JSON, so undefined fields do not count, and
// neither does the matchDecided: false that the engine adds to every edited round.
const saved = s => { const o = JSON.parse(JSON.stringify(s)); if (o.matchDecided === false) delete o.matchDecided; return o; };
const same = (a, b, msg) => assert.deepEqual(saved(a), saved(b), msg);

const base = {
  names: ['A', 'B', 'C', 'D'], handicapIndexes: [10, 20, 8, 30], playingHandicaps: [10, 20, 8, 30],
  matchHandicaps: [10, 20, 8, 30], allowancePct: 100, numHoles: 9, holeOffset: 0,
  si: [1, 14, 5, 16, 9, 12, 3, 18, 7], par: [4, 3, 5, 4, 4, 3, 4, 5, 4],
};
const holes = [[4, 5], [3, 4], [6, 5], [4, 4], [5, 5]];
const play = (o, hs, api = S) => hs.reduce((s, h) => api.processHole(s, h), api.buildInitialState({ ...base, ...o }));

// Greensomes: 60% of the lower + 40% of the higher
assert.equal(S.greensomesPairHandicap(10, 20), 14);
assert.equal(S.greensomesPairHandicap(20, 10), 14);
assert.equal(S.greensomesPairHandicap(5, 10), 7);
assert.equal(S.greensomesPairHandicap(12, 12), 12);
assert.equal(S.greensomesPairHandicap(10, 20, 0), 16, 'rounds started under the old rule keep it');

const teamModes = [
  ...['match', 'stableford', 'stroke'].flatMap(m => [
    { format: 'foursomes', teamScoringMode: m }, { format: 'greensomes', teamScoringMode: m }]),
  { format: 'texas', texasScoringFmt: 'stableford' }, { format: 'texas', texasScoringFmt: 'match' },
];
for (const o of teamModes) {
  const hs = o.format === 'texas' && o.texasScoringFmt !== 'match' ? holes.map(([g], i) => [g, i % 4]) : holes;
  const before = play(o, hs), label = JSON.stringify(o);
  same(S.editHole(before, 1, hs[1]), before, `unchanged edit: ${label}`);
  const changed = hs.map((h, i) => (i === 1 ? [h[0] + 2, ...h.slice(1)] : h));
  same(S.editHole(before, 1, changed[1]), play(o, changed), `edit = replay: ${label}`);
}

// The pair handicaps used on each hole are the corrected ones
const g = play({ format: 'greensomes', teamScoringMode: 'stableford' }, holes);
same(g.log[0].pairHcps, [14, 17]);
assert.equal(g.format, 'greensomes');
same(g.matchHandicaps, base.matchHandicaps);
same(play({ format: 'greensomes', teamScoringMode: 'match' }, holes).log[0].pairHcps, [0, 3]);

// A round without a rules version scores, and re-scores after an edit, as it always did
const { rulesVersion, ...old } = play({ format: 'greensomes', teamScoringMode: 'stableford' }, []);
const oldRound = holes.reduce((s, h) => S.processHole(s, h), old);
same(oldRound, play({ format: 'greensomes', teamScoringMode: 'stableford' }, holes, engine));
same(S.editHole(oldRound, 0, holes[0]), oldRound);

// Formats without rules of their own match the engine exactly
const four = [[4, 5, 5, 6], [3, 3, 4, 4], [5, 6, 5, 7], [4, 5, 4, 5]];
for (const format of ['stableford', 'stroke', 'skins', 'itc', 'betterball', 'best2', 'match', 'split6']) {
  const n = format === 'match' ? 2 : format === 'split6' ? 3 : 4;
  const cut = k => base[k].slice(0, n);
  const o = { format, names: cut('names'), handicapIndexes: cut('handicapIndexes'), playingHandicaps: cut('playingHandicaps'), matchHandicaps: cut('matchHandicaps') };
  const hs = four.map(h => h.slice(0, n));
  const { rulesVersion: _, ...mine } = S.editHole(play(o, hs), 1, hs[2]);
  same(mine, engine.editHole(play(o, hs, engine), 1, hs[2]), format);
}

// Level handicaps from here on, so each gross score is also the net score
const level = { handicapIndexes: [0, 0, 0, 0], playingHandicaps: [0, 0, 0, 0], matchHandicaps: [0, 0, 0, 0] };
const asOld = s => { const { rulesVersion: _v, ...rest } = s; return rest; };

// Combined Score Match Play: the lower combined net wins
const csm = { ...level, format: 'csm', teamScoringMode: 'match' };
const pairHoles = [[3, 8, 5, 7], [4, 3, 4, 4], [5, 5, 4, 6]];
const m = play(csm, pairHoles);
same(m.log.map(e => [e.totalA, e.totalB, e.result, e.matchAfter]), [[11, 12, 1, 1], [7, 8, 1, 2], [10, 10, 0, 2]]);
assert.equal(m.matchScore, 2);
const pairEdited = [[6, 8, 5, 7], ...pairHoles.slice(1)];
same(S.editHole(m, 0, pairEdited[0]), play(csm, pairEdited), 'combined edit = replay');
assert.equal(S.combinedScoreUsesNet(m), true);
const byPoints = play({ ...csm, teamScoringMode: 'stableford' }, pairHoles);
assert.equal(S.combinedScoreUsesNet(byPoints), false);
same(asOld(byPoints), play({ ...csm, teamScoringMode: 'stableford' }, pairHoles, engine), 'Stableford choice still compares points');
same(pairHoles.reduce((s, h) => S.processHole(s, h), asOld(play(csm, []))), play(csm, pairHoles, engine), 'old combined rounds unchanged');

// ── Options from the new setup ───────────────────────────────────
const edited = (o, hs, i, to) => {
  const before = play(o, hs), next = hs.map((h, k) => (k === i ? to : h));
  same(S.editHole(before, i, hs[i]), before, `unchanged edit: ${JSON.stringify(o)}`);
  same(S.editHole(before, i, to), play(o, next), `edit = replay: ${JSON.stringify(o)}`);
};
const pairPlay = [[4, 6, 5, 5], [2, 5, 3, 3], [5, 8, 6, 4]]; // pars 4, 3, 5
const totals = (format, teamScoringMode) => ({ ...level, format, teamScoringMode, pairTotals: true });

// Better Ball: Stableford adds the better points, Stroke Play the lower net
let r = play(totals('betterball', 'stableford'), pairPlay);
same(r.teamPts, [2 + 3 + 2, 1 + 2 + 3]);
same(r.log.map(e => e.result), [1, 1, -1]);
r = play(totals('betterball', 'stroke'), pairPlay);
same(r.teamNets, [4 + 2 + 5, 5 + 3 + 4]);
assert.equal(S.pairTotalsMode(r), 'stroke');

// Combined Score: both partners' points, or both nets
same(play(totals('csm', 'stableford'), pairPlay).teamPts, [(2 + 0) + (3 + 0) + (2 + 0), (1 + 1) + (2 + 2) + (1 + 3)]);
same(play(totals('csm', 'stroke'), pairPlay).teamNets, [10 + 7 + 13, 10 + 6 + 10]);
for (const f of ['betterball', 'csm']) for (const m of ['stableford', 'stroke']) edited(totals(f, m), pairPlay, 1, [6, 6, 2, 3]);

// Rounds without the flag, and match play, are untouched
assert.equal(S.pairTotalsMode({ format: 'csm', teamScoringMode: 'stableford' }), null);
same(asOld(play({ ...level, format: 'betterball', teamScoringMode: 'stableford' }, pairPlay)), play({ ...level, format: 'betterball', teamScoringMode: 'stableford' }, pairPlay, engine));
same(play({ ...level, format: 'betterball', teamScoringMode: 'match', pairTotals: true }, pairPlay).matchScore, 1);

// 2 vs 2 Scramble on totals: two teams, each with its own handicap. grosses[2], [3] = drives
for (const mode of ['stableford', 'stroke']) {
  const o = { format: 'texas', texasScoringFmt: mode, scramblePairs: true, matchHandicaps: [1, 5] };
  const hs = [[4, 5, 0, 3], [3, 3, 1, 2], [5, 5, 0, 2]]; // SI 1, 14, 5
  const s = play(o, hs);
  if (mode === 'stableford') same(s.teamPts, [3 + 2 + 2, 2 + 2 + 3]); else same(s.teamNets, [3 + 3 + 5, 4 + 3 + 4]);
  assert.equal(s.format, 'texas');
  same(s.matchHandicaps, [1, 5]);
  same(s.log[0].grosses, hs[0], 'drives are kept');
  edited(o, hs, 0, [6, 4, 1, 2]);
}

// Skins: carry-over off, and the last hole
const skins = o => ({ ...level, format: 'skins', numHoles: 3, ...o });
const tieTieWin = [[4, 4, 5, 5], [3, 3, 3, 4], [4, 5, 5, 5]], lastTied = [[3, 4, 4, 4], [3, 3, 4, 4], [4, 4, 5, 5]];
same(play(skins({}), tieTieWin).skins, [3, 0, 0, 0]);
same(play(skins({ skinsCarry: false }), tieTieWin).skins, [1, 0, 0, 0]);
same(play(skins({}), lastTied).skins, [1, 0, 0, 0], 'nobody wins what is left, unless it is shared');
r = play(skins({ skinsLast: 'split' }), lastTied);
same(r.skins, [2, 1, 0, 0]);
same(r.log[2].sharedBy, [0, 1]);
edited(skins({ skinsLast: 'split' }), lastTied, 2, [4, 5, 5, 5]);
edited(skins({ skinsCarry: false }), tieTieWin, 0, [3, 4, 4, 4]);

// ── Handicaps for a new round ────────────────────────────────────
const H = S.roundHandicaps;
const from = [20.2, 13.4, 9.6, 22.8];
let hc = H({ format: 'betterball', mode: 'match', from, pct: 85 });
same(hc.playing, [17, 11, 8, 19], 'allowance is taken before rounding');
same(hc.units.map(u => u.shots), [9, 3, 0, 11]);
same(H({ format: 'betterball', mode: 'stableford', from, pct: 85 }).units.map(u => u.shots), [17, 11, 8, 19], 'full handicap on totals');
same(H({ format: 'stableford', from: [18.7], pct: 95 }).units, [{ players: [0], hcp: 18, shots: 18 }]);
hc = H({ format: 'foursomes', mode: 'match', from, pct: 100 });
same(hc.units, [{ players: [0, 1], hcp: 17, shots: 0 }, { players: [2, 3], hcp: 17, shots: 0 }]);
same(H({ format: 'greensomes', mode: 'stroke', from: [10, 20, 5, 10], pct: 90 }).units.map(u => u.shots), [13, 6]);
assert.equal(S.scrambleTeamHandicap([10, 20], 'weighted'), 7);
assert.equal(S.scrambleTeamHandicap([10, 20, 30], 'weighted'), 10);
assert.equal(S.scrambleTeamHandicap([10, 20, 30, 40], 'weighted'), 15);
assert.equal(S.scrambleTeamHandicap([10, 21]), 16);
assert.equal(S.scrambleTeamHandicap([20], 'average', 85), 17);

// What setup shows is what the round is scored with
const siAll = [1, 14, 5, 16, 9, 12, 3, 18, 7];
for (const [format, mode, twoTeams] of [['foursomes', 'match'], ['foursomes', 'stableford'], ['greensomes', 'match'], ['greensomes', 'stroke'], ['texas', 'match', true], ['texas', 'stableford', true], ['betterball', 'match'], ['betterball', 'stroke'], ['csm', 'stableford'], ['skins'], ['best2'], ['stableford']]) {
  for (const pct of [85, 100]) {
    const h = H({ format, mode, from, pct, twoTeams });
    const s = play({ format, teamScoringMode: mode, texasScoringFmt: mode, pairTotals: true, scramblePairs: twoTeams, ...S.handicapState(h, { format, twoTeams }) }, [[5, 5, 5, 5]]);
    const got = s.log[0].extras ?? s.log[0].holePts.map(p => p - 1); // best2 keeps points only
    same(got, h.units.map(u => S.strokesOnHole(u.shots, siAll[0])), `${format} ${mode} ${pct}%`);
  }
}

console.log('scoring tests passed');
