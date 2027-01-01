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
  getResultSummary,
  foursomedPairHandicap,
  buildMultiGroupLeaderboard,
  texasTeamHandicap,
  gpsDistanceYards, buildSideCompResults,
} from './game.js?v=20260704l';

// Stamped on every new round, so a round always keeps the rules it started with.
//   (none) — rounds started before build 20261223a
//   1      — Greensomes pair handicap is 60% of the lower + 40% of the higher
//   2      — Combined Score Match Play: the lower combined net wins the hole
//   3      — rounds from the new setup carry their own options: pairTotals, scramblePairs,
//            skinsCarry and skinsLast (a round without them scores as it did before)
//   4      — Daytona and Shamble added; both are scored entirely in this file
//   5      — Wolf added, also scored entirely in this file
//   6      — Rowan added, also scored entirely in this file
//   7      — Blind Wolf added, for rounds with wolfBlind on. When players tie for fewest points on a
//            catch-up hole, the Wolf is the first of those tied in the order (before: the usual Wolf)
//   8      — Wolf: the others tee off in a different order each time the same player is Wolf
//   9      — Scramble Match Play: a pair can concede a hole, and over 9 holes the shots are half the
//            difference, given on the hardest of those 9 (rounds with nineHoleShots on)
//   10     — Singles group added: two Ryder Cup singles matches on one card, scored by whoever goes round with them
export const RULES_VERSION = 10;

// Setup options that this file understands and the engine does not
const OPTIONS = [
  'pairTotals', 'scramblePairs', 'skinsCarry', 'skinsLast',
  'pairHcps', 'nineHoleShots',                                 // Scramble Match Play: each pair's playing handicap, 9-hole shots
  'daytonaFlip', 'daytonaCap', 'daytonaGross',                 // birdie flip on/off, most a score can count as, gross not net
  'shamblePairs', 'shambleCount', 'minDrives', 'relief',       // 2 vs 2, scores counted per pair, drives each, drop from the drive
  'wolfCatchUp', 'wolfGross', 'wolfBlind',                     // fewest points is Wolf on the closing holes, gross not net, Blind Wolf offered
  'rowanTwoUp', 'rowanGross',                                  // 1 vs 2 starts on a two-point lead, gross not net
];

// The shortest name for each player that nobody else in the list shares: "Steve", then "Steve W",
// then the whole name. Two people with exactly the same name are numbered.
export function shortNames(names) {
  const full  = names.map((n, i) => String(n ?? '').trim().replace(/\s+/g, ' ') || `Player ${i + 1}`);
  const tries = [n => n.split(' ')[0], n => (n.includes(' ') ? `${n.split(' ')[0]} ${n.split(' ').pop()[0].toUpperCase()}` : n), n => n];
  return full.map((n, i) => {
    if (!String(names[i] ?? '').trim()) return n;
    for (const cut of tries) if (!full.some((o, k) => k !== i && cut(o).toLowerCase() === cut(n).toLowerCase())) return cut(n);
    return `${n} (${full.slice(0, i + 1).filter(o => o.toLowerCase() === n.toLowerCase()).length})`;
  });
}

// A gross score under par in words
export const underPar = (gross, par) => (gross === 1 ? 'Hole in one' : ['Birdie', 'Eagle', 'Albatross'][par - gross - 1] ?? 'Under par');

// ── What kind of game a round is ─────────────────────────────────
// Everyone plays their own ball, in two pairs: players 0+1 against 2+3
export const isShamblePairs = state => state?.format === 'shamble' && state.shamblePairs === true;
export const isOwnBallPairs = state => ['betterball', 'csm', 'daytona'].includes(state?.format) || isShamblePairs(state);
// One team whose two best points scores count on each hole
export const isBestTwoTeam  = state => state?.format === 'best2' || (state?.format === 'shamble' && !state.shamblePairs);
// Shots come from the full playing handicap, not the difference from the lowest
export const usesFullHandicap = format => ['stableford', 'stroke', 'best2', 'shamble'].includes(format);

export function buildInitialState(opts) {
  const state = { ...engine.buildInitialState(opts), rulesVersion: RULES_VERSION };
  if (opts.format === 'texas' && opts.texasScoringFmt) state.texasScoringFmt = opts.texasScoringFmt; // the engine always starts on Stableford
  OPTIONS.forEach(k => { if (opts[k] != null) state[k] = opts[k]; });
  if (OWN_SCORING[state.format]) return { ...state, ...OWN_SCORING[state.format].start(state) };
  const mode = pairTotalsMode(state) ?? (isScramblePairTotals(state) ? state.texasScoringFmt : null);
  if (mode) state[mode === 'stroke' ? 'teamNets' : 'teamPts'] = [0, 0];
  return state;
}

// Greensomes pair handicap (WHS): 60% of the lower + 40% of the higher.
// Pass the round's rulesVersion when showing or scoring an existing round.
export function greensomesPairHandicap(hcpA, hcpB, rulesVersion = RULES_VERSION) {
  if (rulesVersion < 1) return engine.greensomesPairHandicap(hcpA, hcpB);
  const lower  = Math.min(hcpA, hcpB);
  const higher = Math.max(hcpA, hcpB);
  return Math.round((6 * lower + 4 * higher) / 10); // whole-number sum avoids 0.6/0.4 float error
}

// 2 vs 2 Scramble scored on Stableford points or strokes. (Scramble match play has
// always been pairs; without this flag the other two make one team of everybody.)
export function isScramblePairTotals(state) {
  return state?.format === 'texas' && state.scramblePairs === true && state.texasScoringFmt !== 'match';
}

// Two own-ball pairs scored on running totals rather than holes won:
// 'stableford' (points), 'stroke', or null for match play.
export function pairTotalsMode(state) {
  if (state?.format === 'daytona' || isShamblePairs(state)) return 'stableford';
  if (!state?.pairTotals || !['betterball', 'csm'].includes(state.format)) return null;
  return ['stableford', 'stroke'].includes(state.teamScoringMode) ? state.teamScoringMode : null;
}

// Run an engine call for a round. Greensomes under current rules and 2 vs 2 Scramble on
// totals both go through the engine as a Foursomes round, with the finished pair handicap
// given to both partners (the average of two equal numbers is that number); all other
// scoring is identical.
function withRules(state, run) {
  const mh = state.matchHandicaps ?? [];
  if (isScramblePairTotals(state)) {
    const [a, b] = [mh[0] ?? 0, mh[1] ?? 0];
    const out = run({ ...state, format: 'foursomes', teamScoringMode: state.texasScoringFmt, matchHandicaps: [a, a, b, b] });
    return { ...out, format: state.format, teamScoringMode: state.teamScoringMode, matchHandicaps: mh };
  }
  if (state.format !== 'greensomes' || (state.rulesVersion ?? 0) < 1) return run(state);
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

// Better Ball and Combined Score on totals. Adds to each hole the score each pair counts,
// and who had the better of it, then the running totals (teamPts or teamNets).
function applyPairTotals(state) {
  const mode = pairTotalsMode(state);
  if (!mode) return state;
  const low = mode === 'stroke', combined = state.format === 'csm';
  let run = [0, 0], held = 0;
  const log = state.log.map(e => {
    const each = low ? e.nets : e.grosses.map((g, i) => engine.stablefordPoints(g, e.extras[i], e.par));
    const sides = [[each[0], each[1]], [each[2], each[3]]]
      .map(two => (combined ? two[0] + two[1] : low ? Math.min(...two) : Math.max(...two)));
    const result = Math.sign(sides[0] - sides[1]) * (low ? -1 : 1) || 0;
    run = [run[0] + sides[0], run[1] + sides[1]];
    held += result;
    return {
      ...e, result, matchAfter: held, sideScores: sides,
      ...(low ? { teamNetsAfter: run } : { sbPts: each, holePtsA: sides[0], holePtsB: sides[1], teamPtsAfter: run }),
      ...(combined ? { totalA: sides[0], totalB: sides[1] } : {}),
    };
  });
  return { ...state, log, matchScore: held, [low ? 'teamNets' : 'teamPts']: run };
}

// Skins options: carry-over off, and sharing what is left when the last hole is tied.
// Rebuilt from the log, so an edit to any hole flows through.
const round2 = n => Math.round(n * 100) / 100;
function applySkinsOptions(state) {
  if (state.format !== 'skins' || (state.skinsCarry !== false && state.skinsLast !== 'split')) return state;
  const carry = state.skinsCarry !== false;
  let skins = state.names.map(() => 0), pot = 1;
  const log = state.log.map((e, h) => {
    const nets = e.grosses.map((g, i) => g - (e.extras?.[i] ?? 0));
    const best = Math.min(...nets);
    const low  = nets.flatMap((n, i) => (n === best ? [i] : []));
    const potWon = pot, last = h === (state.numHoles ?? 18) - 1;
    const shared = low.length > 1 && last && state.skinsLast === 'split' ? low : null;
    if (low.length === 1 || shared) skins = skins.map((s, i) => (low.includes(i) ? round2(s + pot / low.length) : s));
    pot = low.length === 1 || shared || !carry ? 1 : pot + 1;
    const { sharedBy, ...rest } = e;
    return { ...rest, winner: low.length === 1 ? low[0] : -1, potWon, skinsAfter: skins, ...(shared ? { sharedBy: shared } : {}) };
  });
  return { ...state, log, skins, pot };
}

// ── Scramble Match Play, 2 vs 2 ──────────────────────────────────
export const isScrambleMatch = state => state?.format === 'texas' && state.texasScoringFmt === 'match';

// Shots spread over the holes being played, hardest first: how many on each hole.
// Holes that share a stroke index are taken in the order given, so the total is always right.
export function spreadShots(shots, si) {
  const order = si.map((_, i) => i).sort((a, b) => si[a] - si[b] || a - b), out = si.map(() => 0);
  for (let k = 0; k < shots; k++) out[order[k % order.length]]++;
  return out;
}

// Shots a pair gets on a hole (h is the hole's place in the round)
export function pairShotsOnHole(state, side, h) {
  const shots = state.matchHandicaps?.[side] ?? 0;
  return state.nineHoleShots ? spreadShots(shots, state.si)[h] : engine.strokesOnHole(shots, state.si[h]);
}

// A hole's grosses are each pair's score, whose drive each used (-1 = not recorded), then the
// pair that conceded, if one did. A conceded hole has no scores: the other pair just wins it.
export const concededHole = (side, drives = [-1, -1]) => [null, null, ...drives, side];
function applyScrambleMatch(state) {
  if (!isScrambleMatch(state)) return state;
  let matchScore = 0;
  const log = state.log.map((e, h) => {
    const extras = [0, 1].map(s => pairShotsOnHole(state, s, h)), conceded = e.grosses[4] ?? null;
    const nets   = conceded != null ? [null, null] : extras.map((x, s) => e.grosses[s] - x);
    const result = conceded != null ? (conceded ? 1 : -1) : Math.sign(nets[1] - nets[0]) || 0;
    matchScore += result;
    return { ...e, extras, nets, result, matchAfter: matchScore, ...(conceded != null ? { conceded } : {}) };
  });
  return { ...state, log, matchScore };
}

const applyRules = state => applySkinsOptions(applyPairTotals(applyCombinedNet(applyScrambleMatch(state))));

// ================================================================
// DAYTONA AND SHAMBLE
// The engine does not know these games. Each has start() for a new round's totals and
// hole() for everything about one hole; the totals are always rebuilt from the log.
// ================================================================
const SIDES = [[0, 1], [2, 3]];

// Two scores side by side as one number: lower first, unless only one is in double figures,
// which then goes first. 4 and 5 are 45; 10 and 4 are 104.
export function daytonaDigits(a, b) {
  const lo = Math.max(0, Math.min(a, b)), hi = Math.max(0, a, b);
  return hi >= 10 && lo < 10 ? [hi, lo] : [lo, hi];
}
const joined = digits => Number(digits.join(''));

function daytonaHole(state, grosses, si, par) {
  const extras  = state.names.map((_, i) => engine.strokesOnHole(state.matchHandicaps?.[i] ?? 0, si));
  const nets    = extras.map((x, i) => grosses[i] - x);
  const counts  = nets.map(n => (state.daytonaCap ? Math.min(n, state.daytonaCap) : n));
  const birdies = state.names.map((_, i) => grosses[i] < par);
  const digits  = SIDES.map(([a, b]) => daytonaDigits(counts[a], counts[b]));
  const before  = digits.map(joined);
  // One pair with a gross birdie, the other without: the other pair's two single figures swap
  const made = SIDES.map(two => two.some(i => birdies[i]));
  let flipped = null;
  if (state.daytonaFlip !== false && made[0] !== made[1]) {
    const other = made[0] ? 1 : 0, [x, y] = digits[other];
    if (x < 10 && y < 10 && x !== y) { digits[other] = [y, x]; flipped = other; }
  }
  const numbers = digits.map(joined), gap = Math.abs(numbers[0] - numbers[1]);
  const result = Math.sign(numbers[1] - numbers[0]) || 0;
  return {
    extras, nets, counts, birdies, flipped, numbersBefore: before, sideScores: numbers, result,
    holePtsA: result > 0 ? gap : 0, holePtsB: result < 0 ? gap : 0,
  };
}

// grosses: one score per player, then whose drive was used for each team (-1 = not recorded)
function shambleHole(state, grosses, si, par) {
  const n = state.names.length, pairs = isShamblePairs(state);
  const extras  = state.names.map((_, i) => engine.indivStrokesOnHole(state.playingHandicaps?.[i] ?? 0, si));
  const nets    = extras.map((x, i) => grosses[i] - x);
  const holePts = extras.map((x, i) => engine.stablefordPoints(grosses[i], x, par));
  const drives  = (pairs ? [0, 1] : [0]).map(t => grosses[n + t] ?? -1);
  const own = { extras, nets, holePts, drives };
  if (!pairs) {
    const counted = best2Counting(holePts);
    return { ...own, counted, holeB2: counted.reduce((t, i) => t + holePts[i], 0) };
  }
  // Best 1 on equal points counts the first partner, so one score is marked in each pair
  const counted = SIDES.flatMap(([a, b]) => (state.shambleCount === 2 ? [a, b] : [holePts[b] > holePts[a] ? b : a]));
  const sideScores = SIDES.map(two => two.reduce((t, i) => t + (counted.includes(i) ? holePts[i] : 0), 0));
  return { ...own, counted, sideScores, result: Math.sign(sideScores[0] - sideScores[1]) || 0, holePtsA: sideScores[0], holePtsB: sideScores[1] };
}

// ================================================================
// WOLF, 3 OR 4 PLAYERS
// The players are listed in Wolf order. After the scores, a hole's grosses hold the Wolf's
// partner (-1 = Lone Wolf, -2 = Blind Wolf) and who the Wolf was when that was chosen. The Wolf on a closing
// hole is worked out afresh every time, so if an earlier edit gives the hole a new Wolf the
// old choice no longer fits: the hole is left open and scores nothing until it is chosen again.
// ================================================================
export const LONE_WOLF = -1;
export const BLIND_WOLF = -2;   // alone, declared before anyone tees off
export const closingHoles = numHoles => (numHoles >= 18 ? 2 : 1);
const pointsBefore = (state, h) => state.names.map((_, i) => state.log.slice(0, h).reduce((t, e) => t + e.holePts[i], 0));

// The tee order of the others, as places after the Wolf in the Wolf order: one line for each time
// the same player is Wolf. Four players: three rotations, then the orders not used yet.
const WOLF_TEE_ORDERS = {
  3: [[1, 2], [2, 1]],
  4: [[1, 2, 3], [2, 3, 1], [3, 1, 2], [1, 3, 2], [3, 2, 1], [2, 1, 3]],
};

// Who is Wolf on a hole (0-based), or null on a closing hole that can't be known yet.
//   by     'rotation', 'catch-up' (fewest points) or 'tied' (level on fewest, so the order decides)
//   tied   who is level on fewest, when by is 'tied'
//   next   who the order gives
//   order  tee order, with the Wolf last
export function wolfOnHole(state, h) {
  const n = state.names.length, next = h % n, total = state.numHoles ?? 18;
  const fixed = total - (state.wolfCatchUp ? closingHoles(total) : 0);   // holes where the order alone decides
  const order = wolf => {
    if ((state.rulesVersion ?? 0) < 8) return [...Array.from({ length: n }, (_, k) => (next + 1 + k) % n).filter(i => i !== wolf), wolf];
    let turn = 0;                                                        // times they have been Wolf already
    for (let k = 0; k < h; k++) if ((k < fixed ? k % n : wolfOnHole(state, k)?.wolf) === wolf) turn++;
    const turns = WOLF_TEE_ORDERS[n];
    return [...turns[turn % turns.length].map(k => (wolf + k) % n), wolf];
  };
  if (h < 0 || h >= total) return null;
  if (h < fixed) return { wolf: next, by: 'rotation', next, order: order(next) };
  if (h > (state.log?.length ?? 0)) return null;
  const pts = pointsBefore(state, h), fewest = Math.min(...pts);
  const last = pts.flatMap((p, i) => (p === fewest ? [i] : []));
  if (last.length === 1) return { wolf: last[0], by: 'catch-up', next, order: order(last[0]) };
  const wolf = (state.rulesVersion ?? 0) < 7 ? next : Array.from({ length: n }, (_, k) => (next + k) % n).find(i => last.includes(i));
  return { wolf, by: 'tied', tied: last, next, order: order(wolf) };
}

// The holes each player is Wolf on by order alone, for setup: [[1, 5, 9, 13], ...]
export function wolfHoles(players, numHoles, offset = 0, catchUp = false) {
  const fixed = numHoles - (catchUp ? closingHoles(numHoles) : 0);
  return Array.from({ length: players }, (_, i) => Array.from({ length: fixed }, (_, h) => h).filter(h => h % players === i).map(h => h + 1 + offset));
}

// The first played hole whose Wolf changed after an edit, or -1
export const openWolfHole = state => (state?.format === 'wolf' ? (state.log ?? []).findIndex(e => e.open) : -1);

function wolfHole(state, grosses, si) {
  const n = state.names.length, { wolf, by } = wolfOnHole(state, state.hole);
  const partner = grosses[n], chosenBy = grosses[n + 1] ?? wolf;
  const extras  = state.names.map((_, i) => engine.strokesOnHole(state.matchHandicaps?.[i] ?? 0, si));
  const nets    = extras.map((x, i) => grosses[i] - x);
  const base    = { extras, nets, wolf, by };
  if (partner == null || chosenBy !== wolf || partner === wolf) return { ...base, open: true, partner: null, holePts: nets.map(() => 0), result: 0 };
  const blind = partner === BLIND_WOLF, lone = blind || partner === LONE_WOLF;
  const sides = [lone ? [wolf] : [wolf, partner], nets.map((_, i) => i).filter(i => i !== wolf && i !== partner)];
  const best  = sides.map(side => Math.min(...side.map(i => nets[i])));
  const result = Math.sign(best[1] - best[0]) || 0;     // 1 = the Wolf's side won
  const winners = result ? sides[result > 0 ? 0 : 1] : [];
  const each = blind ? (result > 0 ? 3 : 2) : lone && result > 0 ? 2 : 1;
  return { ...base, partner, lone, ...(blind ? { blind } : {}), sides, best, result, holePts: nets.map((_, i) => (winners.includes(i) ? each : 0)) };
}

// How each player has done as Wolf: { holes, alone, aloneWon, pack, packWon }
export function wolfRecord(state) {
  return state.names.map((_, i) => {
    const mine = (state.log ?? []).filter(e => e.wolf === i), done = mine.filter(e => !e.open);
    const alone = done.filter(e => e.lone), pack = done.filter(e => !e.lone), won = a => a.filter(e => e.result > 0).length;
    return { holes: mine.length, alone: alone.length, aloneWon: won(alone), pack: pack.length, packWon: won(pack) };
  });
}

// ================================================================
// ROWAN, 3 PLAYERS
// Everyone plays for themselves until somebody goes ahead. That player is then on their own
// against the better ball of the other two, until they are pulled back to all square.
// Where the game stands is { solo, lead, points }: who is on their own (null in individual
// play), how many up they are, and the holes each player has won in this spell of individual
// play. Each hole keeps where it stood after it, so an edit rebuilds every later hole.
// ================================================================
const ROWAN_START = { solo: null, lead: 0, points: [0, 0, 0] };

// Where a round stood before a hole (0-based), or stands now
export const rowanBefore = (state, h = state.log?.length ?? 0) => state.log?.[h - 1]?.after ?? ROWAN_START;

function rowanHole(state, grosses, si) {
  const extras = state.names.map((_, i) => engine.strokesOnHole(state.matchHandicaps?.[i] ?? 0, si));
  const nets   = extras.map((x, i) => grosses[i] - x);
  const was    = rowanBefore(state, state.hole);

  if (was.solo == null) {
    const low = Math.min(...nets), winners = nets.flatMap((n, i) => (n === low ? [i] : []));
    if (winners.length > 1) return { extras, nets, solo: null, winners: [], result: 0, after: was };
    const [w] = winners;
    const points = was.points.map((p, i) => p + (i === w ? 1 : 0));
    const gap    = points[w] - Math.max(...points.filter((_, i) => i !== w));
    const starts = state.rowanTwoUp ? gap >= 2 : true;
    return {
      extras, nets, solo: null, winners, result: 1, ...(starts ? { starts: true } : {}),
      after: starts ? { solo: w, lead: state.rowanTwoUp ? 2 : 1, points } : { ...was, points },
    };
  }

  const { solo } = was, pair = [0, 1, 2].filter(i => i !== solo);
  const best    = Math.min(...pair.map(i => nets[i]));
  const counted = pair.filter(i => nets[i] === best);
  const result  = Math.sign(best - nets[solo]) || 0;    // 1 = the solo player won
  const lead    = was.lead + result;
  return {
    extras, nets, solo, pair, best, counted, result,
    winners: result > 0 ? [solo] : result < 0 ? counted : [],
    after: lead ? { ...was, lead } : ROWAN_START,
  };
}

// Each player's score as the game stands: the lead for a solo player, holes won in Two-up
// individual play, and otherwise nothing. Highest wins, and level at the top is a draw.
export function rowanScores(state) {
  const { solo, lead, points } = rowanBefore(state);
  return state.names.map((_, i) => (solo != null ? (i === solo ? lead : 0) : state.rowanTwoUp ? points[i] : 0));
}

// Where the game stood after a hole, in a few characters: "Ann 2 UP", "2–1–0" or "AS".
// order: the players in the order their points are read out
export function rowanState(entry, labels, twoUp, order = labels.map((_, i) => i)) {
  const { solo, lead, points } = entry.after;
  return solo != null ? `${labels[solo]} ${lead} UP` : twoUp ? order.map(i => points[i]).join('–') : 'AS';
}

// How each player has done: { won, holes, soloWon }: holes won in individual play, holes
// played on their own, and how many of those they won
export function rowanRecord(state) {
  const log = state.log ?? [];
  return state.names.map((_, i) => {
    const solo = log.filter(e => e.solo === i);
    return { won: log.filter(e => e.solo == null && e.winners.includes(i)).length, holes: solo.length, soloWon: solo.filter(e => e.result > 0).length };
  });
}

// The players level at the top once every hole is played, or [] when somebody has won
export function rowanLevel(state) {
  if ((state.log?.length ?? 0) < (state.numHoles ?? 18) || rowanBefore(state).solo != null) return [];
  const scores = rowanScores(state), top = Math.max(...scores);
  const level = scores.flatMap((s, i) => (s === top ? [i] : []));
  return level.length > 1 ? level : [];
}

// A play-off after a level finish, one hole at a time: the lowest net score stays in, and the
// last player left wins. state.playoff lists the holes as { h, players, grosses }, with grosses
// in the order of players and left out until the hole has been played.
//   players  who is still level    winner  player or null
//   holes    those played          pending the hole chosen but not yet scored, or null
// An edit to the round can change who was level; holes played by other players are then left out.
export function rowanPlayoff(state) {
  let players = rowanLevel(state), pending = null;
  const holes = [];
  for (const p of players.length ? state.playoff ?? [] : []) {
    if (players.length < 2 || p.players.join() !== players.join()) break;
    if (!p.grosses) { pending = p.h; break; }
    const extras = p.players.map(i => engine.strokesOnHole(state.matchHandicaps?.[i] ?? 0, state.si[p.h]));
    const nets = p.grosses.map((g, k) => g - extras[k]), low = Math.min(...nets);
    players = p.players.filter((_, k) => nets[k] === low);
    holes.push({ ...p, extras, nets, through: players });
  }
  return { players, winner: players.length === 1 ? players[0] : null, holes, pending };
}

// ================================================================
// SINGLES GROUP, 2 MATCHES OF 1 AGAINST 1
// Two singles matches go round together and are scored on one phone. Players are Blue then Red of the first match,
// then of the second. Shots are worked out inside each match. A match that is won needs no more scores, so a hole
// can hold nothing (null) for one match and scores for the other. Everything about one match is asked of
// singlesParts(), which gives two ordinary Match Play rounds, scored by the same rules as a match on its own.
// ================================================================
export const isSinglesGroup = state => state?.format === 'singles';
const PER_PLAYER = ['names', 'playingHandicaps', 'matchHandicaps', 'handicapIndexes', 'playerIndexes', 'tournAdjIndexes', 'playerProfileIds'];

function singlesHole(state, grosses, si) {
  const extras = state.names.map((_, i) => engine.strokesOnHole(state.matchHandicaps?.[i] ?? 0, si));
  const nets   = extras.map((x, i) => (grosses[i] == null ? null : grosses[i] - x));
  return { extras, nets, results: SIDES.map(([a, b]) => (nets[a] == null || nets[b] == null ? null : Math.sign(nets[b] - nets[a]) || 0)), result: 0 };
}

// The two matches, each as its own Match Play round up to the first hole it has no scores for.
export function singlesParts(state) {
  return SIDES.map((two, k) => {
    const { allGroupStates, ...rest } = state, T = state.tourn;
    const part = { ...rest, format: 'match', log: [], hole: 0, matchScore: 0, matchDecided: false };
    PER_PLAYER.forEach(f => { if (Array.isArray(state[f])) part[f] = two.map(i => state[f][i]); });
    if (T?.groups) { const { groups, ...own } = T; part.tourn = { ...own, group: groups[k], ids: two.map(i => T.ids[i]) }; }
    let out = part;
    for (const e of state.log ?? []) {
      const g = two.map(i => e.grosses[i]);
      if (g.includes(null)) break;
      out = processHole(out, g);
      const now = out.log[out.log.length - 1];
      if (e.pickups) { const up = two.map(i => !!e.pickups[i]); if (up.some(Boolean)) now.pickups = up; }
      if (e.edited) now.edited = e.edited;
    }
    return out;
  });
}
/**
 * Two cards from one round: two singles matches, or two Stableford matches of a Club Match that go round together.
 * In Stableford every hole counts to the end, so those four play one ordinary round that is only divided to be sent.
 */
export const isTwoMatches = state => isSinglesGroup(state) || (state?.format === 'stableford' && state.tourn?.groups?.length === 2);
export function matchParts(state) {
  if (isSinglesGroup(state)) return singlesParts(state);
  return SIDES.map((two, k) => {
    const { allGroupStates, ...rest } = state, { groups, ...own } = state.tourn, pick = a => (Array.isArray(a) && a.length === state.names.length ? two.map(i => a[i]) : a);
    const part = { ...rest, tourn: { ...own, group: groups[k], ids: two.map(i => own.ids[i]) } };
    PER_PLAYER.forEach(f => { if (Array.isArray(state[f])) part[f] = two.map(i => state[f][i]); });
    part.totals = pick(state.totals);
    part.log = (state.log ?? []).map(e => ({ ...e, ...Object.fromEntries(['grosses', 'extras', 'nets', 'holePts', 'pickups'].filter(f => e[f]).map(f => [f, pick(e[f])])) }));
    return part;
  });
}
// The two matches again, when they are already known (parts), or worked out here
const partsOf = (state, parts) => parts ?? singlesParts(state);
/** Was match k already won before hole h (from 0)? */
export function singlesWonBefore(part, h) {
  const total = part.numHoles ?? 18;
  let run = 0;
  for (let i = 0; i < Math.min(h, part.log.length); i++) { run += part.log[i].result; if (engine.matchPlayIsOver(run, i + 1, total)) return true; }
  return false;
}
/** Does match k need scores on hole h? Not once it is won, or when this phone no longer scores it (state.stopped). */
export const singlesNeeds = (state, k, h, parts) => !state.stopped?.[k] && !singlesWonBefore(partsOf(state, parts)[k], h);
/** The first played hole that a match still being played has no scores for, or -1. Changing an earlier hole can reopen a match. */
export function openSinglesHole(state) {
  if (!isSinglesGroup(state)) return -1;
  const parts = singlesParts(state);
  return state.log.findIndex((_, h) => parts.some((p, k) => p.log.length <= h && singlesNeeds(state, k, h, parts)));
}
/** Is there nothing left to score? */
export function singlesOver(state) {
  const parts = singlesParts(state), h = state.log.length;
  return openSinglesHole(state) < 0 && (h >= (state.numHoles ?? 18) || !parts.some((_, k) => singlesNeeds(state, k, h, parts)));
}
/** Put one match's scores on a hole into the four. The other match keeps what it has, or has nothing yet. */
export const withSingle = (grosses, k, two) => SIDES.flatMap((at, m) => at.map((i, x) => (m === k ? two[x] : grosses?.[i] ?? null)));

const OWN_SCORING = {
  singles: { start: () => ({}), hole: singlesHole },
  rowan: { start: () => ({}), hole: rowanHole },
  wolf: { start: s => ({ totals: s.names.map(() => 0) }), hole: wolfHole },
  daytona: { start: () => ({ teamScoringMode: 'stableford', teamPts: [0, 0] }), hole: daytonaHole },
  shamble: {
    start: s => ({ totals: s.names.map(() => 0), ...(isShamblePairs(s) ? { teamScoringMode: 'stableford', teamPts: [0, 0] } : { groupTotal: 0 }) }),
    hole: shambleHole,
  },
};

// Better Ball: the player in each pair whose score counts on a hole, so one is marked in each
// pair. Partners who are level count as the first of them. low = lowest score wins.
export const betterBallCounting = (scores, low) => SIDES.map(([a, b]) => ((low ? scores[b] < scores[a] : scores[b] > scores[a]) ? b : a));

// Shamble: how many times each player's drive has been used so far
export function drivesUsed(state) {
  return state.names.map((_, i) => (state.log ?? []).filter(e => e.drives?.includes(i)).length);
}

function addOwnHole(state, grosses) {
  const h = state.hole, si = state.si[h], par = state.par[h];
  const entry = { h1: h + 1 + (state.holeOffset ?? 0), hIdx: h, si, par, grosses: [...grosses], ...OWN_SCORING[state.format].hole(state, grosses, si, par) };
  const next = { ...state, hole: h + 1 };
  if (state.teamPts)            entry.teamPtsAfter    = next.teamPts    = [state.teamPts[0] + entry.holePtsA, state.teamPts[1] + entry.holePtsB];
  if (state.totals)             entry.totalsAfter     = next.totals     = state.totals.map((t, i) => t + entry.holePts[i]);
  if (state.groupTotal != null) entry.groupTotalAfter = next.groupTotal = state.groupTotal + entry.holeB2;
  next.log = [...state.log, entry];
  return next;
}

// Change one hole and play the whole round through again, keeping what the scorer noted on each hole.
function editOwnHole(state, holeIdx, newGrosses) {
  const fresh = { ...state, ...OWN_SCORING[state.format].start(state), log: [], hole: 0 };
  return state.log.reduce((s, was, i) => {
    const out = addOwnHole(s, i === holeIdx ? newGrosses : was.grosses);
    ['ldResult', 'ntpResult', 'pickups'].forEach(k => { if (was[k]) out.log[i][k] = was[k]; });
    return out;
  }, fresh);
}

function ownScorecardRows(state) {
  const short = shortNames(state.names);
  return state.log.map(e => ({
    holeDisplay: e.h1, par: e.par, si: e.si, matchStr: null,
    players: state.names.map((_, i) => ({
      gross: e.grosses[i], extras: e.extras[i], net: e.nets[i], pts: e.holePts?.[i],
      isBest: e.results ? e.results[i >> 1] === (i % 2 ? -1 : 1) : e.winners?.includes(i) ?? e.counted?.includes(i) ?? (state.format === 'wolf' && e.holePts[i] > 0), pickup: e.pickups?.[i] ?? false,
    })),
    extra: state.format === 'rowan' ? rowanState(e, short, state.rowanTwoUp) : state.format === 'wolf' ? `${short[e.wolf]}${e.blind ? ', blind' : e.lone ? ', alone' : ''}` : e.results ? '' : e.sideScores ? e.sideScores.join('–') : `Best 2: ${e.holeB2} pts`,
  }));
}

// Rows for the shared scorecard. A 2 vs 2 Scramble has a score per pair, like Foursomes.
export function buildScorecardRows(state) {
  if (OWN_SCORING[state.format]) return ownScorecardRows(state);
  const pairs = state.format === 'texas' && (state.texasScoringFmt === 'match' || isScramblePairTotals(state));
  const rows  = engine.buildScorecardRows(pairs ? { ...state, format: 'foursomes' } : state);
  if (pairTotalsMode(state) || isScramblePairTotals(state)) rows.forEach(r => { r.matchStr = null; });
  // The engine can name the wrong second player when two share the best score
  if (state.format === 'best2') rows.forEach((r, h) => {
    const on = best2Counting(state.log[h].holePts);
    r.players.forEach((p, i) => { p.isBest = on.includes(i); });
  });
  if (state.format === 'skins') rows.forEach((r, h) => {
    const e = state.log[h];
    if (e.sharedBy) r.extra = `Shared (${e.potWon})`;
    else if (e.winner === -1 && state.skinsCarry === false) r.extra = 'No skin';
  });
  return rows;
}

export function processHole(state, grosses) {
  if (OWN_SCORING[state.format]) return numberHoles(addOwnHole(state, grosses));
  return numberHoles(applyRules(withRules(state, s => engine.processHole(s, grosses))));
}

// ── Starting on another hole ─────────────────────────────────────
// A group that starts on hole 10 plays 10 to 18, then 1 to 9. par, si and log are in the
// order of play; holeShift says how far that is from the order on the card.
export const holeNo = (state, i) => (state?.holeOffset ?? 0) + ((i + (state?.holeShift ?? 0)) % (state?.numHoles ?? 18)) + 1;
// The other way round: where a hole on the card comes in the order of play
export const holeIndex = (state, n) => {
  const count = state?.numHoles ?? 18;
  const at = n - 1 - (state?.holeOffset ?? 0);
  return at < 0 || at >= count ? -1 : (at - (state?.holeShift ?? 0) + count) % count;
};
// Move a list from card order to the order of play
export const fromHole = (list, shift) => (shift ? [...list.slice(shift), ...list.slice(0, shift)] : list);

function numberHoles(state) {
  if (state.holeShift) state.log.forEach((e, i) => { e.h1 = holeNo(state, i); });
  return state;
}

// A finished round, put back into the order on the card. The totals don't change.
export function toCardOrder(state) {
  const shift = state.holeShift ?? 0, count = state.numHoles ?? 18;
  if (!shift || state.log?.length !== count || isSinglesGroup(state)) return state;   // each of two singles matches is put back on its own
  const back = list => fromHole(list, count - shift), log = back(state.log);
  const out = editHole({ ...state, holeShift: 0, par: back(state.par), si: back(state.si), log }, 0, log[0].grosses);
  out.log.forEach((e, i) => {
    e.h1 = holeNo(out, i);
    ['pickups', 'pairPickups', 'edited'].forEach(k => { if (log[i][k]) e[k] = log[i][k]; });
  });
  out.hole = state.hole;
  return out;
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
  if (OWN_SCORING[state.format]) return numberHoles(editOwnHole(state, holeIdx, newGrosses));
  return numberHoles(applyRules(withRules(state, s => engine.editHole(zeroTeamTotals(s), holeIdx, newGrosses))));
}

// ================================================================
// HANDICAPS FOR A NEW ROUND
// ================================================================

// Scramble team handicap. 'average' is the app's own method. 'weighted' uses the
// recommended share for the size of the team, lowest handicap first.
const SCRAMBLE_WEIGHTS = { 1: [1], 2: [0.35, 0.15], 3: [0.30, 0.20, 0.10], 4: [0.25, 0.20, 0.15, 0.10] };
export function scrambleWeights(size) { return SCRAMBLE_WEIGHTS[size] ?? SCRAMBLE_WEIGHTS[4]; }
export function scrambleTeamHandicap(courseHcps, method = 'average', pct = 100) {
  if (!courseHcps.length) return 0;
  const sorted = [...courseHcps].sort((a, b) => a - b);
  const w = scrambleWeights(sorted.length);
  const raw = method === 'weighted'
    ? sorted.reduce((t, h, i) => t + h * (w[i] ?? 0), 0)
    : sorted.reduce((t, h) => t + h, 0) / sorted.length;
  return Math.ceil(raw * pct / 100 - 1e-9);
}

const roundHalfUp = n => Math.round(n + 1e-9) || 0;

// Everything setup shows about handicaps, and exactly what the round is then scored with.
//   format  engine format; mode 'stableford' | 'stroke' | 'match' for pairs and scrambles
//   from    each player's course handicap (or index), unrounded, pairs in order
//   pct     allowance; method the Scramble team handicap; twoTeams for 2 vs 2 Scramble
//   gross   gross scores are compared, so everyone plays off nothing
//   holes   how many are played: Scramble Match Play halves the difference over 9, a half rounding up
// Returns playing (one per player) and units: who receives shots together, their playing
// handicap, and the shots they get. relative = shots are the difference from the lowest.
export function roundHandicaps({ format, mode, from, pct = 100, method = 'average', twoTeams = false, gross = false, holes = 18 }) {
  const whole = from.map(roundHalfUp);
  const everyone = from.map((_, i) => i);
  const units = (groups, hcps, relative) => {
    const low = relative ? Math.min(...hcps) : 0;
    // A plus handicap gets no shots where shots are not shared out from the lowest
    return groups.map((players, i) => ({ players, hcp: hcps[i], shots: Math.max(0, hcps[i] - low) }));
  };

  if (['foursomes', 'greensomes', 'texas'].includes(format)) {
    if (format === 'texas' && !twoTeams) {
      return { playing: whole, relative: false, team: true, units: units([everyone], [scrambleTeamHandicap(whole, method, pct)], false) };
    }
    const relative = mode === 'match';
    const sides = [[0, 1], [2, 3]].filter(([, b]) => b < from.length);
    const hcps = sides.map(two => {
      const [a, b] = two.map(i => whole[i]);
      if (format === 'texas') return scrambleTeamHandicap([a, b], method, pct);
      const raw = format === 'greensomes' ? (6 * Math.min(a, b) + 4 * Math.max(a, b)) / 10 : (a + b) / 2;
      return roundHalfUp(raw * pct / 100);
    });
    const nine = format === 'texas' && relative && holes === 9, all = units(sides, hcps, relative);
    return { playing: whole, relative, team: true, nine, units: nine ? all.map(u => ({ ...u, shots: roundHalfUp(u.shots / 2) })) : all };
  }

  const playing  = from.map(h => (gross ? 0 : roundHalfUp(h * pct / 100)));
  const relative = ['match', 'singles', 'skins', 'itc', 'split6', 'daytona', 'wolf', 'rowan'].includes(format) || (['betterball', 'csm'].includes(format) && mode === 'match');
  return { playing, relative, team: false, units: units(everyone.map(i => [i]), playing, relative) };
}

// The handicap fields of a round's state, from roundHandicaps().
export function handicapState(h, { format, twoTeams = false }) {
  const shots = h.units.map(u => u.shots), hcps = h.units.map(u => u.hcp);
  if (format === 'texas') return twoTeams ? { playingHandicaps: h.playing, matchHandicaps: shots } : { playingHandicaps: h.playing, matchHandicaps: h.playing, teamHcp: hcps[0] };
  // One ball per pair: both partners carry the finished pair handicap, which the engine averages
  if (h.team) return { playingHandicaps: h.playing, matchHandicaps: [hcps[0], hcps[0], hcps[1], hcps[1]] };
  return { playingHandicaps: h.playing, matchHandicaps: shots };
}
