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
export const RULES_VERSION = 1;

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

export function processHole(state, grosses) {
  return withRules(state, s => engine.processHole(s, grosses));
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
  return withRules(state, s => engine.editHole(zeroTeamTotals(s), holeIdx, newGrosses));
}
