// ================================================================
// LEADERBOARD — scoring.js
// Scoring rules layered on top of the game.js engine. Pure functions, no UI.
// game.js itself is never modified: anything not overridden here passes
// straight through to it, and app.js imports everything from this file.
// ================================================================

import * as engine from './game.js?v=20260704l';

export {
  FORMAT_LABELS, FORMAT_DESCS, FORMAT_MIN_PLAYERS, formatsForPlayerCount,
  calcHandicaps, strokesOnHole, indivStrokesOnHole,
  stablefordPoints, matchPlayStatus, matchPlayIsOver,
  getResultSummary, buildScorecardRows,
  foursomedPairHandicap,
  buildMultiGroupLeaderboard,
  texasTeamHandicap,
  gpsDistanceYards, buildSideCompResults,
} from './game.js?v=20260704l';

// Stamped on every new round, so a round always keeps the rules it started with.
//   (none) — rounds started before build 20261223a
//   1      — Greensomes pair handicap is 60% of the lower + 40% of the higher
//   2      — Combined Score Match Play: the lower combined net wins the hole
export const RULES_VERSION = 2;

export function buildInitialState(opts) {
  return { ...engine.buildInitialState(opts), rulesVersion: RULES_VERSION };
}

// Greensomes pair handicap (WHS): 60% of the lower + 40% of the higher.
// Pass the round's rulesVersion when showing or scoring an existing round.
export function greensomesPairHandicap(hcpA, hcpB, rulesVersion = RULES_VERSION) {
  if (rulesVersion < 1) return engine.greensomesPairHandicap(hcpA, hcpB);
  const lower  = Math.min(hcpA, hcpB);
  const higher = Math.max(hcpA, hcpB);
  return Math.round((6 * lower + 4 * higher) / 10); // whole-number sum avoids 0.6/0.4 float error
}

// Run an engine call for a round. For Greensomes under current rules, the engine
// is given the finished pair handicaps as a Foursomes round (the average of two
// equal numbers is that number); all other scoring is identical in both formats.
function withRules(state, run) {
  if (state.format !== 'greensomes' || (state.rulesVersion ?? 0) < 1) return run(state);
  const mh = state.matchHandicaps ?? [];
  const a  = greensomesPairHandicap(mh[0] ?? 0, mh[1] ?? 0, state.rulesVersion);
  const b  = greensomesPairHandicap(mh[2] ?? 0, mh[3] ?? 0, state.rulesVersion);
  const out = run({ ...state, format: 'foursomes', matchHandicaps: [a, a, b, b] });
  return { ...out, format: state.format, matchHandicaps: state.matchHandicaps };
}

// Split 6 points won so far. The engine keeps a running score with the lowest player
// knocked back to 0 each hole; the gaps are the same, but the rules count every point.
export function split6Totals(state) {
  return (state.names ?? []).map((_, i) => (state.log ?? []).reduce((t, e) => t + (e.holePts?.[i] ?? 0), 0));
}

// Which two players' points count on a Best 2 hole. The engine's own list can miss the
// second one, so use this for display; its hole total is right either way.
// Equal scores go to the earlier player, so exactly two are always marked.
export function best2Counting(points) {
  return (points ?? []).map((p, i) => [p, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, 2).map(x => x[1]);
}

// True when a Combined Score round compares net totals rather than Stableford points.
export function combinedScoreUsesNet(state) {
  return state?.format === 'csm' && state.teamScoringMode === 'match' && (state.rulesVersion ?? 0) >= 2;
}

// Re-score a Combined Score Match Play log on combined net. The engine has already worked
// out strokes and nets for each hole; only who wins the hole, and the match score, changes.
function applyCombinedNet(state) {
  if (!combinedScoreUsesNet(state)) return state;
  let matchScore = 0;
  const log = state.log.map(e => {
    const totalA = e.nets[0] + e.nets[1];
    const totalB = e.nets[2] + e.nets[3];
    const result = Math.sign(totalB - totalA);
    matchScore += result;
    return { ...e, totalA, totalB, result, matchAfter: matchScore };
  });
  return { ...state, log, matchScore };
}

export function processHole(state, grosses) {
  return applyCombinedNet(withRules(state, s => engine.processHole(s, grosses)));
}

// The engine rebuilds a round from its log after an edit but does not zero these
// team totals first, so every hole would be counted a second time.
function zeroTeamTotals(state) {
  const next = { ...state };
  if (state.texasPts       != null) next.texasPts       = 0;
  if (state.grossTotal     != null) next.grossTotal     = 0;
  if (state.driverUsage    != null) next.driverUsage    = { par3: [], par4: [], par5: [] };
  if (state.teamPts        != null) next.teamPts        = [0, 0];
  if (state.teamNets       != null) next.teamNets       = [0, 0];
  if (state.teamMatchScore != null) next.teamMatchScore = 0;
  return next;
}

export function editHole(state, holeIdx, newGrosses) {
  if (!state.log?.[holeIdx]) return state;
  return applyCombinedNet(withRules(state, s => engine.editHole(zeroTeamTotals(s), holeIdx, newGrosses)));
}
