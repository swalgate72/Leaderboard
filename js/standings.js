// ================================================================
// LEADERBOARD — js/standings.js
// Tournament rules: which games can be used, who is competing, the order,
// countback, closing a round, redrawing groups and handicap changes.
// Pure functions. No DOM, no storage. Tested in tests/standings.test.mjs.
//
// A live tournament is { t, players, scores, claims, joined }:
//   t        { code, name, settings, rounds: [{ n, status, course, holes, groups: [{ id, time, players: [id] }] }] }
//   players  [{ id, name, hcp, adj, from }]      adj = the index in use now, from = first round played
//   scores   { [round]: { [groupId]: card } }    card = what a scoring phone sends, see groupCard()
// ================================================================

import { GAMES, gameById, isPairsGame, isScramble, isShamble, MODE_LABELS } from './formats.js?v=20270101o';
import { indivStrokesOnHole, stablefordPoints } from '../scoring.js?v=20270101o';

const sum = a => a.reduce((n, v) => n + (v ?? 0), 0);
export const MAX_ON_PHONE = 4;

// ── Games ────────────────────────────────────────────────────────
// Everyone has to be compared with everyone, so only games that add up a score can be used.
const TOURNEY_IDS = ['stableford', 'stroke', 'betterball', 'csm', 'scramble2', 'shamble2', 'foursomes', 'greensomes', 'scramble', 'shamble', 'best2'];
export const tourneyGames = () => GAMES.filter(g => TOURNEY_IDS.includes(g.id));
export const tourneyModes = game => (game?.modes ?? []).filter(m => m !== 'match');
export const isTeamGame   = game => game?.tab === 'teams';
export const minInGroup   = game => (isPairsGame(game) ? 4 : isTeamGame(game) ? Math.min(...game.sizes) : 1);
export const isLow        = s => s.game === 'stroke' || s.mode === 'stroke';
export const unitWord     = s => (isLow(s) ? 'to par' : 'pts');
// Each player has a score of their own, so results can be used to change handicaps
export const ownBall      = game => !!game && !isScramble(game) && !['foursomes', 'greensomes'].includes(game.format);
export const gameName     = s => { if (s?.game === 'ryder') return 'Ryder Cup'; if (s?.game === 'club') return 'Club Match'; const g = gameById(s?.game); return g ? (g.modes ? `${g.title}, ${MODE_LABELS[s.mode]}` : g.title) : ''; };

// ── Holes and handicaps ──────────────────────────────────────────
export const holesOf = r => ({ offset: r.holes === 'back9' ? 9 : 0, count: r.holes === 18 ? 18 : 9 });

// Course handicap from the tee saved with the round, unrounded. The same sum on every phone.
export function courseHandicap(index, tee) {
  const i = Number(index) || 0;
  return tee?.slopeRating && tee?.courseRating ? i * tee.slopeRating / 113 + (tee.courseRating - sum(tee.par.slice(0, 18).map(Number))) : i;
}
export const handicapFor = (p, s, round) => Math.max(0, s.basis === 'index' ? Number(p.adj ?? p.hcp) || 0 : courseHandicap(p.adj ?? p.hcp, round.course?.tee));

// ── Groups ───────────────────────────────────────────────────────
// Groups never have to be the same size. These are only the suggestion: as few groups as four to a phone
// allows, and no group more than one player bigger than another. 11 is 4, 4 and 3; 9 is 3, 3 and 3.
export function groupSizes(n, size = MAX_ON_PHONE) {
  const k = Math.ceil(n / size), base = Math.floor(n / k) || 0;
  return Array.from({ length: k }, (_, i) => base + (i < n % k ? 1 : 0));
}
// Pairs need full groups, so the last one is left short rather than all of them
const sizesFor = (n, size, game) => (isPairsGame(game) ? Array.from({ length: Math.ceil(n / size) }, (_, i) => Math.min(size, n - i * size)) : groupSizes(n, size));

export function makeGroups(ids, size, game, old = []) {
  let at = 0;
  return withTimes(sizesFor(ids.length, size, game).map(n => ids.slice(at, at += n)), old);
}
// Groups keep the tee times there were. Any extra group goes ten minutes after the one before.
function withTimes(lists, old) {
  const out = [];
  lists.forEach((players, i) => out.push({ id: `g${i + 1}`, time: old[i] ? old[i].time ?? '' : laterBy(out[i - 1]?.time, 10), players }));
  return out;
}
export function laterBy(time, minutes) {
  if (!time) return '';
  const [h, m] = time.split(':').map(Number), t = (h * 60 + m + minutes + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
// Add a group in number order, ten minutes after the one before it
export function addGroup(groups, players = []) {
  let n = 1;
  while (groups.some(g => g.id === `g${n}`)) n++;
  if (n > 99) return null;
  const at = groups.filter(g => Number(g.id.slice(1)) < n).length, made = { id: `g${n}`, time: laterBy(groups[at - 1]?.time, 10), players };
  groups.splice(at, 0, made);
  return made;
}
// Take a group away. Groups behind it that were ten minutes apart move up to close the gap; other times stay.
export function dropGroup(groups, id) {
  const at = groups.findIndex(g => g.id === id), was = groups[at]?.time;
  if (at < 0) return;
  groups.splice(at, 1);
  if (was) for (let i = at; i < groups.length && groups[i].time === laterBy(was, (i - at + 1) * 10); i++) groups[i].time = laterBy(was, (i - at) * 10);
}
// The group with room that has fewest players
export const roomiest = groups => groups.filter(g => g.players.length < MAX_ON_PHONE).sort((a, b) => a.players.length - b.players.length)[0] ?? null;

/**
 * What to tell the organiser about these groups: [{ id, text, block, soft }].
 * block = this game can never score a group like that, so it can't be published. soft = only worth knowing.
 * While fewer than four players are in, a pairs game is still filling up and nothing is blocked.
 */
export function groupNotes(groups, game) {
  const used = groups.filter(g => g.players.length), total = sum(used.map(g => g.players.length)), least = game ? minInGroup(game) : 1;
  return used.map(g => {
    const n = g.players.length, has = `Group ${g.id.slice(1)} has ${n} player${n === 1 ? '' : 's'}`;
    if (isPairsGame(game) && n % 2) return { id: g.id, block: total >= 4, text: `${has} — pairs need even numbers in each group.` };
    if (isPairsGame(game) && n < 4) return { id: g.id, text: `${has} — ${game.title} needs two pairs in the group before it can be scored.` };
    if (n < least) return { id: g.id, text: `${has} — ${game.title} needs at least ${least} in each group.` };
    return n < 3 && used.length > 1 ? { id: g.id, soft: true, text: `${has}.` } : null;
  }).filter(Boolean);
}

// Next round's groups by position. Leaders go out in the last group. Pairs stay together.
export function redraw(live, size) {
  const game = gameById(live.t.settings.game), prev = lastGroups(live), order = standings(live).rows.flatMap(r => r.ids);
  if (isTeamGame(game)) return prev.map(g => ({ ...g, players: [...g.players] }));
  const rest = live.players.map(p => p.id).filter(id => !order.includes(id));
  const all = [...order, ...rest], n = isPairsGame(game) ? 4 : size;
  // Build from the leaders down, then turn the list round so they are last
  const made = [];
  let at = 0;
  for (const k of sizesFor(all.length, n, game)) made.push(all.slice(at, at += k));
  return withTimes(made.reverse(), prev);
}
const lastGroups = live => [...live.t.rounds].reverse().find(r => r.groups?.length)?.groups ?? [];
export const groupOf = (round, id) => round?.groups?.find(g => g.players.includes(id)) ?? null;
export const pairsOf = players => [players.slice(0, 2), players.slice(2, 4)].filter(p => p.length);

// ── Who is competing ─────────────────────────────────────────────
const first = n => String(n ?? '').trim().split(/\s+/)[0];
export const pairKey = ids => [...ids].sort().join('+');

export function entrants(live) {
  const { t, players } = live, game = gameById(t.settings.game), byId = new Map(players.map(p => [p.id, p]));
  const names = ids => ids.map(id => first(byId.get(id)?.name)).join(' & ');
  if (!isPairsGame(game) && !isTeamGame(game)) return players.map(p => ({ key: p.id, ids: [p.id], name: p.name, from: p.from ?? 1 }));
  const out = new Map();
  t.rounds.forEach(r => (r.groups ?? []).forEach((g, gi) => {
    if (isTeamGame(game)) {
      if (g.players.length) out.set(g.id, { key: g.id, ids: g.players, name: `Team ${gi + 1}`, sub: names(g.players), from: out.get(g.id)?.from ?? r.n });
    } else pairsOf(g.players).forEach(ids => { if (ids.length === 2) { const key = pairKey(ids); if (!out.has(key)) out.set(key, { key, ids, name: names(ids), from: r.n }); } });
  }));
  return [...out.values()];
}

// ── A match, for the Ryder Cup ───────────────────────────────────
// v is each hole in the order played: 1 won, 0 halved, -1 lost. The match ends when the lead is bigger than the
// holes left, and holes played on after that change nothing. left is what was still to play then.
export function matchRun(v, count) {
  let up = 0;
  for (let i = 0; i < (v?.length ?? 0) && i < count; i++) {
    up += Math.sign(v[i] || 0);
    if (Math.abs(up) > count - i - 1) return { up, thru: i + 1, left: count - i - 1, over: true };
  }
  const thru = Math.min(v?.length ?? 0, count);
  return { up, thru, left: count - thru, over: thru >= count };
}
const POINTS = ['stableford', 'stablefordpairs'];   // a match on points is played to the last hole
const matchOver = (card, count, r) => card?.units?.[0]?.key === 'blue' && !POINTS.includes(r.game) && matchRun(card.units[0].v, count).over;

// ── What a scoring phone sends ───────────────────────────────────
// gs is a round's state; ids are the tournament ids of gs.names, in the same order.
// Every list is in card order, with null for a hole not played yet.
export function groupCard(gs, { settings, ids, group }) {
  if (settings.cup) {
    const half = ids.length / 2;
    if (POINTS.includes(settings.cupGame)) {
      const log = gs.log ?? [], own = log.length ? holeStats(gs, settings) : null;
      return { units: ['blue', 'red'].map((key, s) => ({ key, ids: s ? ids.slice(half) : ids.slice(0, half), v: log.map(e => (half > 1 ? e.sideScores?.[s] : e.holePts?.[s]) ?? 0) })), players: ids.map((id, k) => ({ id, hcp: gs.playingHandicaps?.[k] ?? 0, gross: sum(own?.[k].gross ?? []), pts: sum(own?.[k].pts ?? []) })), thru: log.length, count: gs.numHoles ?? 18, ld: {}, ntp: {} };
    }
    const v = (gs.log ?? []).map(e => Math.sign(e.result ?? 0));
    return { units: [{ key: 'blue', ids: ids.slice(0, half), v }, { key: 'red', ids: ids.slice(half), v: v.map(x => -x || 0) }], players: ids.map((id, k) => ({ id, hcp: gs.playingHandicaps?.[k] ?? 0 })), thru: v.length, count: gs.numHoles ?? 18, ld: {}, ntp: {} };
  }
  const game = gameById(settings.game), low = isLow(settings), log = gs.log ?? [], count = gs.numHoles ?? 18;
  const place = (e, i) => (i + (gs.holeShift ?? 0)) % count;
  const across = fn => { const out = Array(count).fill(null); log.forEach((e, i) => { out[place(e, i)] = fn(e, i); }); return out; };
  const par = (e, i) => e.par ?? gs.par[i], teamGame = isTeamGame(game), pairs = isPairsGame(game);
  const oneBall = ['foursomes', 'greensomes'].includes(gs.format) || gs.scramblePairs;
  const net = (e, k) => e.nets?.[k] ?? e.grosses[k] - (e.extras?.[k] ?? 0);

  const unit = (key, unitIds, v, g = null, up = null) => ({ key, ids: unitIds, v: across(v), ...(g ? { g: across(g) } : {}), ...(up && log.some(up) ? { up: across(e => !!up(e)) } : {}) });
  let units;
  if (teamGame) {
    units = [isScramble(game)
      ? unit(group, ids, (e, i) => (low ? e.net - par(e, i) : e.pts ?? 0), e => e.gross)
      : unit(group, ids, e => e.holeB2 ?? 0)];
  } else if (pairs) {
    units = [0, 1].map(s => {
      const two = ids.slice(s * 2, s * 2 + 2), key = pairKey(two);
      if (oneBall) return unit(key, two, (e, i) => (low ? net(e, s) - par(e, i) : (s ? e.holePtsB : e.holePtsA) ?? 0), e => e.grosses[s], e => e.pairPickups?.[s]);
      return unit(key, two, (e, i) => (low ? e.sideScores[s] - par(e, i) * (gs.format === 'csm' ? 2 : 1) : e.sideScores[s]), null, e => e.pickups?.[s * 2] && e.pickups?.[s * 2 + 1]);
    });
  } else {
    units = ids.map((id, k) => unit(id, [id], (e, i) => (low ? net(e, k) - par(e, i) : e.holePts?.[k] ?? 0), e => e.grosses[k], e => e.pickups?.[k]));
  }

  const own = ownBall(game);
  const players = ids.map((id, k) => ({
    id, hcp: gs.playingHandicaps?.[k] ?? 0,
    ...(own ? {
      gross: sum(log.map(e => e.grosses[k])),
      pts: sum(log.map((e, i) => stablefordPoints(e.grosses[k], e.extras?.[k] ?? indivStrokesOnHole(gs.playingHandicaps?.[k] ?? 0, e.si ?? gs.si[i]), par(e, i)))),
    } : {}),
  }));
  const prize = (res, unitKey) => Object.fromEntries(Object.entries(res ?? {}).filter(([, r]) => ids[r?.playerIdx]).map(([h, r]) => [h, { id: ids[r.playerIdx], [unitKey]: r[unitKey] }]));
  return { units, players, thru: log.length, count, ld: prize(gs.ldResults, 'yards'), ntp: prize(gs.ntpResults, 'cm') };
}

// Each player's own gross and points on every hole, in card order: what a card's totals are made from.
// Only the dual-scorer check needs it, as the server puts one card together from two.
export function holeStats(gs, settings) {
  if ((settings.cup && !POINTS.includes(settings.cupGame)) || !ownBall(gameById(settings.game))) return null;
  const count = gs.numHoles ?? 18;
  return gs.names.map((_, k) => {
    const gross = Array(count).fill(null), pts = Array(count).fill(null);
    gs.log.forEach((e, i) => { const at = (i + (gs.holeShift ?? 0)) % count; gross[at] = e.grosses[k]; pts[at] = stablefordPoints(e.grosses[k], e.extras?.[k] ?? indivStrokesOnHole(gs.playingHandicaps?.[k] ?? 0, e.si ?? gs.si[i]), e.par ?? gs.par[i]); });
    return { gross, pts };
  });
}

// ── The order ────────────────────────────────────────────────────
// A hole nobody scored counts this much once its round is closed: no points,
// or in Stroke Play the same as picking up, a net double bogey.
export const missingHole = s => (isLow(s) ? (s.game === 'csm' ? 4 : 2) : 0);

const cardsOf = (live, n) => Object.values(live.scores?.[n] ?? {});
export const roundClosed = r => r.status === 'closed';

export function standings(live, { upTo = Infinity } = {}) {
  const { t } = live, s = t.settings, low = isLow(s), dir = low ? 1 : -1, miss = missingHole(s);
  const rounds = t.rounds.filter(r => r.n <= upTo);
  const rows = entrants(live).map(en => {
    const per = rounds.map(r => {
      const { count } = holesOf(r), closed = roundClosed(r);
      const card = cardsOf(live, r.n).filter(c => c.units?.some(u => u.key === en.key)).sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0];
      const u = card?.units.find(x => x.key === en.key);
      if (!u && !closed) return null;
      const raw = Array.from({ length: count }, (_, i) => (typeof u?.v?.[i] === 'number' ? u.v[i] : null));
      const v = raw.map(x => (x == null && closed ? miss : x)), thru = raw.filter(x => x != null).length;
      return { n: r.n, v, raw, g: u?.g ?? null, up: u?.up ?? null, thru, count, closed, total: sum(v), missed: closed && thru === 0, gross: u?.g ? sum(u.g) : null };
    }).filter(Boolean);
    const thru = sum(per.map(p => p.thru));
    return { ...en, per, total: sum(per.map(p => p.total)), started: per.some(p => p.closed || p.thru > 0), thru, now: per.find(p => !p.closed) ?? null };
  });

  // Countback only settles a tie once every round so far is closed
  const settled = rows.length > 0 && rounds.some(roundClosed) && rows.every(r => !r.now?.thru);
  const cb = settled && s.ties !== 'share';
  const cmp = (a, b) => (a.started === b.started ? (a.total - b.total) * dir : a.started ? -1 : 1);
  rows.sort((a, b) => cmp(a, b) || (cb ? countback(a, b, low).cmp : 0) || String(a.name).localeCompare(String(b.name)));

  const lead = rows.find(r => r.started);
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    const level = prev && cmp(prev, r) === 0, split = level && cb ? countback(prev, r, low) : null;
    r.pos = !r.started ? null : level && !split?.cmp ? prev.pos : i + 1;
    r.behind = lead && r.started ? Math.abs(r.total - lead.total) : null;
    if (split?.cmp) prev.why = split.why;
  });
  rows.forEach(r => { r.tied = r.pos != null && rows.some(o => o !== r && o.pos === r.pos); });
  return { rows, low, settled, unit: unitWord(s), final: t.status === 'finished' };
}

// Level on total: compare the last round, then its last 9, 6, 3 and 1 holes on the card.
// cmp < 0 means a is ahead. why says what split them.
export function countback(a, b, low) {
  const la = a.per.filter(p => p.closed).pop(), lb = b.per.filter(p => p.closed).pop(), dir = low ? 1 : -1;
  if (!la || !lb || la.n !== lb.n) return { cmp: 0, why: '' };
  const steps = [...(a.per.length > 1 ? [[la.count, 'the last round']] : []), ...[9, 6, 3, 1].filter(k => k < la.count).map(k => [k, k === 1 ? 'the last hole' : `the last ${k} holes`])];
  for (const [k, why] of steps) {
    const d = (sum(la.v.slice(-k)) - sum(lb.v.slice(-k))) * dir;
    if (d) return { cmp: d, why, a: sum(la.v.slice(-k)), b: sum(lb.v.slice(-k)) };
  }
  return { cmp: 0, why: '' };
}

// ── Prizes ───────────────────────────────────────────────────────
// Best mark on each prize hole: [{ round, hole, kind, id, value }], id null when nobody is marked
export function prizes(live, n = null) {
  const s = live.t.settings, out = [];
  live.t.rounds.filter(r => n == null || r.n === n).forEach(r => {
    const { offset, count } = holesOf(r);
    [['ld', 'yards', -1], ['ntp', 'cm', 1]].forEach(([kind, key, dir]) => (s[kind] ?? []).filter(h => h > offset && h <= offset + count).forEach(h => {
      const best = cardsOf(live, r.n).map(c => c[kind]?.[h]).filter(m => m && Number.isFinite(m[key])).sort((a, b) => (a[key] - b[key]) * dir)[0];
      out.push({ round: r.n, hole: h, kind, id: best?.id ?? null, value: best?.[key] ?? null });
    }));
  });
  return out;
}

// ── Rounds ───────────────────────────────────────────────────────
export const currentRound = t => t.rounds.find(r => !roundClosed(r)) ?? null;
export const teeOf = r => r?.course ?? null;
// Holes a group's two scorers have entered differently, by place on the card. Once the round is closed they are settled as shown.
export const differing = (live, r, id) => (roundClosed(r) ? [] : Object.keys(live.scores?.[r.n]?.[id]?.dual?.x ?? {}).map(Number));

// How each group stands in a round: waiting, playing, scored (all holes in, not sent) or in
export function groupStates(live, n) {
  const r = live.t.rounds.find(x => x.n === n), { count } = holesOf(r);
  return (r.groups ?? []).filter(g => g.players.length).map((g, i) => {
    // A match is done when it is won, and one the organiser has awarded needs no card
    const card = live.scores?.[n]?.[g.id], thru = card?.thru ?? 0, done = !!g.award || thru >= count || matchOver(card, count, r), differ = g.award ? [] : differing(live, r, g.id), sent = !!g.award || (!!card?.sent && done && !differ.length);
    return { ...g, no: Number(g.id.slice(1)) || i + 1, thru, left: done ? 0 : count - thru, sent, differ, scorer: live.claims?.[n]?.[g.id]?.name ?? null, state: sent ? 'in' : done ? 'scored' : thru || live.claims?.[n]?.[g.id] ? 'playing' : 'waiting' };
  });
}

// ── Automatic handicap changes ───────────────────────────────────
// Each player who finished moves by a third of the gap between their points and the average.
export function autoHandicaps(live, n) {
  const count = holesOf(live.t.rounds.find(r => r.n === n)).count, points = new Map();
  cardsOf(live, n).forEach(c => { if (c.thru >= count) c.players?.forEach(p => { if (Number.isFinite(p.pts)) points.set(p.id, p.pts); }); });
  if (points.size < 2) return [];
  const mean = sum([...points.values()]) / points.size;
  return live.players.filter(p => points.has(p.id)).map(p => {
    const before = Number(p.adj ?? p.hcp) || 0;
    const after = Math.min(54, Math.max(-10, Math.round((before + (mean - points.get(p.id)) / 3) * 10) / 10));
    return { id: p.id, before, after };
  }).filter(c => c.before !== c.after);
}

// ── Settings in words ────────────────────────────────────────────
export function minDriveNote(s) {
  const g = gameById(s.game);
  return isShamble(g) && s.minDrives ? `at least ${s.minDrives} drives each` : isScramble(g) && s.drives ? `at least ${s.drives} drives each` : '';
}
