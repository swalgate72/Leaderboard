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
//   2      — In the Chair: a seated player who ties for the lowest net keeps the chair
//            Combined Score Match Play: the lower combined net wins the hole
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

// True when a Combined Score round compares net totals rather than Stableford points.
export function combinedScoreUsesNet(state) {
  return state?.format === 'csm' && state.teamScoringMode === 'match' && (state.rulesVersion ?? 0) >= 2;
}

// Re-score a round's log under the version 2 rules. The engine has already worked out
// strokes and nets for each hole; only who wins the hole, and what follows, changes.
function applyVersion2Rules(state) {
  if (combinedScoreUsesNet(state)) {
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
  if (state.format === 'itc' && (state.rulesVersion ?? 0) >= 2) {
    let chair = null;
    let pts   = state.names.map(() => 0);
    const log = state.log.map(e => {
      const hole = engine.itcProcessHole({ chair, grosses: e.grosses, extras: e.extras });
      if (hole.winner === -1 && chair !== null) {
        const nets = e.grosses.map((g, i) => g - e.extras[i]);
        if (nets[chair] === Math.min(...nets)) hole.newChair = chair;
      }
      if (hole.pointScoredBy !== null) pts = pts.map((p, i) => (i === hole.pointScoredBy ? p + 1 : p));
      chair = hole.newChair;
      return { ...e, ...hole, ptsAfter: pts };
    });
    return { ...state, log, chair, pts };
  }
  return state;
}

export function processHole(state, grosses) {
  return applyVersion2Rules(withRules(state, s => engine.processHole(s, grosses)));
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
  return applyVersion2Rules(withRules(state, s => engine.editHole(zeroTeamTotals(s), holeIdx, newGrosses)));
}
