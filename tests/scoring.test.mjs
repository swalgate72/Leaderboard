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
for (const format of ['stableford', 'stroke', 'skins', 'betterball', 'best2', 'match', 'split6']) {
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

// In the Chair: win, defend, tie for lowest while seated, others tie below, takeover
const itc = { ...level, format: 'itc' };
const chairHoles = [[5, 4, 5, 5], [5, 3, 4, 4], [4, 4, 5, 5], [4, 5, 4, 5], [4, 4, 5, 5], [3, 4, 4, 4]];
const c = play(itc, chairHoles);
same(c.log.map(e => e.newChair), [1, 1, 1, null, null, 0]);
same(c.log.map(e => e.pointScoredBy), [null, 1, null, null, null, null]);
same(c.pts, [0, 1, 0, 0]);
assert.equal(c.chair, 0);
const chairEdited = chairHoles.map((h, i) => (i === 0 ? [4, 5, 5, 5] : h));
same(S.editHole(c, 0, chairEdited[0]), play(itc, chairEdited), 'chair edit = replay');
const oldChair = chairHoles.reduce((s, h) => S.processHole(s, h), asOld(play(itc, [])));
same(oldChair, play(itc, chairHoles, engine), 'chair rounds already started keep the old rule');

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
console.log('scoring tests passed');
