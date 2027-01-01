// ================================================================
// LEADERBOARD — js/cup.js
// Ryder Cup rules: two teams, the matches in a round, points and how a match stands.
// Pure functions. No DOM, no storage. Tested in tests/cup.test.mjs. The pages are in js/ryder.js.
//
// A Ryder Cup is a tournament with t.cup = { teams: { blue, red }, out: [ids withdrawn] }, where a team is
// { name, short, players: [ids], captain: { id, name } | null, turn }. Each round has its own game.
// With cup.min, captains recruit their own teams, and a phone only knows the players it may see (js/captain.js).
// A match is a group whose players are Blue's first, then Red's. Blue is always on the left.
// cloudflare-worker.js has the same sums for need() and the reveal.
// ================================================================

import { gameById } from './formats.js?v=20270101m';
import { matchRun, currentRound, roundClosed, holesOf, differing } from './standings.js?v=20270101m';

export const TEAMS = ['blue', 'red'];
export const other = team => (team === 'blue' ? 'red' : 'blue');
export const isCup = t => !!t?.cup;
// A Club Match is the same between two clubs: Blue is the home club, Red the away club, each with its own colour and crest
export const isClub = t => !!t?.cup?.club;
export const cupKind = t => (isClub(t) ? 'Club Match' : 'Ryder Cup');
// White words have to be easy to read on every one of these
export const COLOURS = [['Navy', '#1e3a6e'], ['Blue', '#1b4fa3'], ['Teal', '#0f6363'], ['Green', '#14612f'], ['Dark green', '#0d3d24'], ['Maroon', '#7a1f35'], ['Red', '#b3202c'], ['Orange', '#a84300'], ['Gold', '#7a5200'], ['Purple', '#5b2a86'], ['Pink', '#a8256f'], ['Black', '#1c1f24'], ['Grey', '#525c66']];
const mixed = (hex, part) => `#${[1, 3, 5].map(i => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * part).toString(16).padStart(2, '0')).join('')}`;
/** What the styles need to show two clubs in their own colours. Empty for a Ryder Cup. */
export const coloursOf = cup => (cup?.club ? Object.fromEntries(TEAMS.flatMap(k => (/^#[0-9a-f]{6}$/.test(cup.teams[k].colour ?? '') ? [[`--cup-${k}`, cup.teams[k].colour], [`--cup-${k}-tint`, mixed(cup.teams[k].colour, 0.11)]] : []))) : {});
export const styleOf = cup => Object.entries(coloursOf(cup)).map(([k, v]) => `${k}:${v}`).join(';');

// engine = the game in js/formats.js that scores it. After the shared drive, a Shamble match is Better Ball.
export const CUP_GAMES = [
  { id: 'foursomes',  title: 'Foursomes',   size: 2, engine: 'foursomes',  line: 'One ball per pair, alternate shots' },
  { id: 'betterball', title: 'Better Ball', size: 2, engine: 'betterball', line: 'Own ball, the better score in each pair counts' },
  { id: 'greensomes', title: 'Greensomes',  size: 2, engine: 'greensomes', line: 'Both drive, pick one, then alternate' },
  { id: 'scramble',   title: 'Scramble',    size: 2, engine: 'scramble2',  line: 'Each pair plays from its best shot' },
  { id: 'shamble',    title: 'Shamble',     size: 2, engine: 'betterball', line: 'Best drive, then own ball. The better score counts' },
  { id: 'singles',    title: 'Singles',     size: 1, engine: 'match',      line: 'One against one' },
  // Won on Stableford points over the whole round, not on holes. Only offered in a Club Match.
  { id: 'stableford', title: 'Stableford',  size: 1, engine: 'stableford', points: true, line: 'One against one, most Stableford points' },
  { id: 'stablefordpairs', title: 'Pairs Stableford', size: 2, engine: 'betterball', points: true, line: 'Own ball, the better points in each pair count' },
];
export const cupGames = club => CUP_GAMES.filter(g => club || !g.points);
export const onPoints = id => !!cupGame(id).points;
export const cupGame = id => CUP_GAMES.find(g => g.id === id) ?? CUP_GAMES.find(g => g.id === 'singles');

// The settings a round is scored with: Match Play off the lowest handicap in the match, or Stableford off full handicaps
export function cupSettings(t, r) {
  const g = cupGame(r.game), engine = gameById(g.engine);
  return { ...t.settings, cup: true, game: engine.id, mode: g.points && engine.modes ? 'stableford' : engine.modes ? 'match' : null, method: 'average', drives: null, drives3: null, minDrives: null, count: 1, relief: t.settings.relief ?? 'club1', ld: [], ntp: [], cupGame: g.id };
}

// ── Teams and matches ────────────────────────────────────────────
export const teamIds = (t, team) => t.cup.teams[team].players.filter(id => !(t.cup.out ?? []).includes(id));
export const teamOf = (t, id) => TEAMS.find(k => t.cup.teams[k].players.includes(id)) ?? null;
// Set by the organiser's minimum team size, t.cup.min, however many are recruited. In older Ryder Cups it is worked
// out from the smaller team. A round with its matches made keeps them.
export function matchCount(t, r) {
  if (r.groups?.length) return r.groups.length;
  return roundClosed(r) ? 0 : Math.floor((t.cup.min || Math.min(...TEAMS.map(k => teamIds(t, k).length))) / cupGame(r.game).size);
}
export const need = (t, r) => matchCount(t, r) * cupGame(r.game).size;
export const sitting = (t, r, team) => teamIds(t, team).length - need(t, r);
export const sideIds = (g, team) => { const half = g.players.length / 2; return team === 'blue' ? g.players.slice(0, half) : g.players.slice(half); };

// Who would miss two rounds running, if these are the picks for round n
export function missedTwice(t, n, team, ids) {
  const before = t.rounds.find(r => r.n === n - 1);
  if (!before?.groups?.length) return [];
  const played = new Set(before.groups.flatMap(g => g.players));
  return teamIds(t, team).filter(id => !ids.includes(id) && !played.has(id));
}

// ── Points ───────────────────────────────────────────────────────
export function cupPoints(t) {
  const per = t.rounds.map(r => matchCount(t, r)), total = per.reduce((a, b) => a + b, 0);
  return { per, total, toWin: total / 2 + 0.5 };
}
// 2.5 → "2½", 0.5 → "½"
export const half = n => (n % 1 ? `${Math.floor(n) || ''}½` : String(n));

/**
 * How one match stands. One on points also has pts: { blue, red } and how: 'countback' when that split it. { state: 'waiting' | 'live' | 'final', side, up, thru, left, text, won, points: { blue, red } | null, award }
 * unsure = the holes its two scorers have entered differently (js/dual.js). Until they are settled the match is not over.
 * side leads or won, and is null when level. In a closed round, a match that was not finished counts as it stood.
 */
export function matchState(live, r, g) {
  if (g.award) {
    const side = g.award.to === 'half' ? null : g.award.to;
    return { state: 'final', side, up: 0, thru: 0, left: 0, text: side ? 'WON' : 'TIED', points: pointsFor(side), award: g.award, unsure: [] };
  }
  if (onPoints(r.game)) return pointsState(live, r, g);
  const { count } = holesOf(r), card = live.scores?.[r.n]?.[g.id], v = card?.units?.find(u => u.key === 'blue')?.v ?? [], run = matchRun(v, count);
  const side = run.up > 0 ? 'blue' : run.up < 0 ? 'red' : null, up = Math.abs(run.up), unsure = differing(live, r, g.id), final = (run.over && !unsure.length) || (roundClosed(r) && run.thru > 0);
  if (!run.thru) return { state: 'waiting', side: null, up: 0, thru: 0, left: count, text: '', points: null, award: null, unsure };
  return {
    state: final ? 'final' : 'live', side, up, thru: run.thru, left: run.left, award: null, unsure, dormie: !final && up > 0 && up === run.left,
    text: !side ? 'TIED' : run.over && run.left ? `${up}&${run.left}` : `${up}UP`, points: final ? pointsFor(side) : null,
  };
}
// Level on points after the last hole: the better last 9, 6, 3 and 1 holes, if the organiser settles ties that way
const LAST = [9, 6, 3, 1], sum = a => a.reduce((n, x) => n + (x ?? 0), 0);
export function countbackOf(a, b, count) {
  for (const k of LAST.filter(x => x < count)) { const d = sum(a.slice(count - k, count)) - sum(b.slice(count - k, count)); if (d) return { cmp: d, why: k === 1 ? 'the last hole' : `the last ${k} holes` }; }
  return { cmp: 0, why: '' };
}
function pointsState(live, r, g) {
  const { count } = holesOf(r), card = live.scores?.[r.n]?.[g.id], [a, b] = TEAMS.map(k => (card?.units?.find(u => u.key === k)?.v ?? []).slice(0, count)), thru = a.length, unsure = differing(live, r, g.id);
  if (!thru) return { state: 'waiting', side: null, up: 0, thru: 0, left: count, text: '', points: null, award: null, unsure };
  const pts = { blue: sum(a), red: sum(b) }, final = (thru >= count && !unsure.length) || roundClosed(r), split = final && pts.blue === pts.red && live.t.settings?.ties !== 'share' ? countbackOf(a, b, count) : { cmp: 0, why: '' };
  const d = pts.blue - pts.red || split.cmp, side = d > 0 ? 'blue' : d < 0 ? 'red' : null;
  return { state: final ? 'final' : 'live', side, up: Math.abs(pts.blue - pts.red), thru, left: count - thru, award: null, unsure, pts, text: `${Math.max(pts.blue, pts.red)}–${Math.min(pts.blue, pts.red)}`, points: final ? pointsFor(side) : null, ...(split.cmp ? { how: split.why } : {}) };
}
/** Everyone in a round on points, best first: [{ ids, team, pts, thru, pos, tied, why }]. Countback settles ties once their round is complete. */
export function pointsBoard(live, r) {
  const { count } = holesOf(r), cb = live.t.settings?.ties !== 'share', rows = (r.groups ?? []).flatMap(g => TEAMS.map(team => { const v = (live.scores?.[r.n]?.[g.id]?.units?.find(u => u.key === team)?.v ?? []).slice(0, count); return { ids: sideIds(g, team), team, match: g.id, v, pts: sum(v), thru: v.length }; })).filter(x => x.ids.length);
  const split = (a, b) => (cb && a.thru >= count && b.thru >= count ? countbackOf(a.v, b.v, count) : { cmp: 0, why: '' }), on = x => (x.thru ? 1 : 0);
  rows.sort((a, b) => on(b) - on(a) || b.pts - a.pts || split(b, a).cmp);
  rows.forEach((x, i) => { const p = rows[i - 1], level = p?.thru && x.thru && p.pts === x.pts, s = level ? split(p, x) : null; x.pos = !x.thru ? null : level && !s.cmp ? p.pos : i + 1; if (s?.cmp) p.why = s.why; });
  rows.forEach(x => { x.tied = x.pos != null && rows.some(y => y !== x && y.pos === x.pos); });
  return rows;
}
const pointsFor = side => (side ? { blue: side === 'blue' ? 1 : 0, red: side === 'red' ? 1 : 0 } : { blue: 0.5, red: 0.5 });

// score = finished matches. stands = if every match being played stopped now.
export function cupScore(live, only = null) {
  const out = { score: { blue: 0, red: 0 }, stands: { blue: 0, red: 0 }, live: 0, done: 0 };
  live.t.rounds.filter(r => only == null || r.n === only).forEach(r => (r.groups ?? []).forEach(g => {
    const m = matchState(live, r, g), p = m.points ?? (m.state === 'live' ? pointsFor(m.side) : null);
    if (m.points) { TEAMS.forEach(k => { out.score[k] += m.points[k]; }); out.done++; } else if (p) out.live++;
    if (p) TEAMS.forEach(k => { out.stands[k] += p[k]; });
  }));
  return out;
}

// Who has won, once it can't change: a team, 'draw', or null while it is still open
export function cupWinner(live) {
  const { score } = cupScore(live), { toWin } = cupPoints(live.t), first = TEAMS.find(k => score[k] >= toWin && score[k] > score[other(k)]);
  if (first) return first;
  if (live.t.status !== 'finished') return null;
  return score.blue === score.red ? 'draw' : score.blue > score.red ? 'blue' : 'red';
}

// ── Picking ──────────────────────────────────────────────────────
export const picksIn = (live, n) => live.picks?.[n] ?? { blue: false, red: false };
// The round captains should be picking for now, or null
export function pickRound(live) {
  const r = currentRound(live.t);
  return r && live.t.status !== 'finished' && !r.groups.length && matchCount(live.t, r) > 0 ? r : null;
}

// Handicaps as shown on the page, in whole tenths so that sums are exact
const tenths = p => Math.round((Number(p.adj ?? p.hcp) || 0) * 10);
// How far apart two teams' averages are, given the ids in one of them
const apart = (ids, players) => {
  const a = players.filter(p => ids.has(p.id)), b = players.filter(p => !ids.has(p.id)), mean = t => t.reduce((n, p) => n + tenths(p), 0) / t.length / 10;
  return a.length && b.length ? Math.abs(mean(a) - mean(b)) : Infinity;
};
// The most level split there is with k players in one team: every total k players can reach is worked out, then the best is traced back
function levelest(players, k) {
  const low = Math.min(...players.map(tenths)), h = players.map(p => tenths(p) - low), all = h.reduce((a, b) => a + b, 0), n = h.length;
  const reach = [Array.from({ length: k + 1 }, (_, c) => (c ? 0n : 1n))];
  h.forEach((v, i) => reach.push(reach[i].map((bits, c) => (c ? bits | (reach[i][c - 1] << BigInt(v)) : bits))));
  const want = all * k / n;
  let sum = 0, best = Infinity;
  for (let t = 0, bits = reach[n][k]; bits; t++, bits >>= 1n) if (bits & 1n && Math.abs(t - want) < best) { best = Math.abs(t - want); sum = t; }
  const ids = new Set();
  for (let i = n, c = k; i && c; i--) if (!((reach[i - 1][c] >> BigInt(sum)) & 1n)) { ids.add(players[i - 1].id); sum -= h[i - 1]; c--; }
  return ids;
}
/**
 * Two teams as level as they can be on average handicap. now: the teams as they are, { blue, red } of ids.
 * The answer is never further apart than now. With nothing better to offer, same is true and the teams are as they were.
 */
export function balance(players, now = null) {
  const n = players.length, order = [...players].sort((a, b) => tenths(a) - tenths(b));
  const split = ids => ({ blue: order.filter(p => ids.has(p.id)).map(p => p.id), red: order.filter(p => !ids.has(p.id)).map(p => p.id) });
  if (n < 2) return { ...split(new Set(order.map(p => p.id))), gap: null, same: false };
  // Best first, blue red red blue: strong and weak players are spread, so it is kept whenever it is as level as can be
  const spread = new Set(order.filter((_, i) => [0, 3].includes(i % 4)).map(p => p.id)), near = 0.05;
  const pick = k => { const ids = levelest(order, k); return spread.size === k && apart(spread, order) < apart(ids, order) + near ? spread : ids; };
  let best = pick(spread.size);
  const placed = now && now.blue.length && now.red.length && order.every(p => now.blue.includes(p.id) !== now.red.includes(p.id));
  if (placed) {
    const was = new Set(now.blue), gap = apart(was, order);
    // Teams of 5 and 3 are made 4 and 4, unless that would leave them further apart
    const evens = Math.abs(now.blue.length - now.red.length) > 1 && apart(best, order) <= gap;
    if (!evens) {
      if (Math.abs(now.blue.length - now.red.length) > 1) best = pick(was.size);
      if (apart(best, order) > gap - near) return { blue: [...now.blue], red: [...now.red], gap, same: true };
    }
    // Blue and Red the way round that moves fewest people
    if ([...best].filter(id => was.has(id)).length + order.filter(p => !best.has(p.id) && !was.has(p.id)).length < n / 2) best = new Set(order.filter(p => !best.has(p.id)).map(p => p.id));
  }
  return { ...split(best), gap: apart(best, order), same: false };
}
export const averageHcp = (ids, players) => { const got = players.filter(p => ids.includes(p.id)); return got.length ? got.reduce((n, p) => n + (Number(p.adj ?? p.hcp) || 0), 0) / got.length : null; };
export const shortOf = name => { const w = String(name ?? '').trim().split(/\s+/).filter(Boolean); return (w.length > 1 ? w.map(x => x[0]).join('') : w[0] ?? '').slice(0, 3).toUpperCase(); };

// A captain's own link. Made from the organiser's key, so every organiser can send it again.
export const captainKey = async (secret, team, turn, sha256) => (await sha256(`${secret}:${team}:${turn}`)).slice(0, 40);
// Four players go off together: two singles matches, or one match of pairs. The number of the tee group that starts
// with match m (from 0), or null. Only for show: the order of play is still 1 to n.
export const teeGroupAt = (size, count, m) => (size === 1 && count > 2 && m % 2 === 0 ? m / 2 + 1 : null);
// The same grouping, for scoring: the matches that go round with match gid, itself included, in order. A last match on
// its own is alone, and a match of pairs is already a full group.
export function teeGroup(r, gid) {
  const at = r.groups.findIndex(g => g.id === gid), first = at - at % 2;
  return at < 0 ? [] : cupGame(r.game).size > 1 ? [r.groups[at]] : r.groups.slice(first, first + 2);
}
export const teeGroupNo = (r, gid) => Math.floor(r.groups.findIndex(g => g.id === gid) / 2) + 1;
export const matches = n => `${n} match${n === 1 ? '' : 'es'}`;
