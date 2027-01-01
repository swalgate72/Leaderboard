// ================================================================
// LEADERBOARD — js/league.js
// League rules: fixtures, points, the table, and everything counted from the Club Matches played in a season.
// Pure functions. No DOM, no storage. Tested in tests/league.test.mjs. The pages are in js/league-pages.js.
//
// A league is { name, clubs: [{ id, name, short, colour, crest }], fixtures, points, games, min, sponsor, status }.
// A fixture is { id, home, away, date, course: { id, name } | null, games: [cup game ids], code, result }. code is its
// Club Match, once there is one. result = { home, away, note, by, matches } typed in by hand, for a match played without
// the app. matches = [{ home: [names], away: [names], side }] when somebody has said who played. leg = the fixture it is the return of.
// What a Club Match says is boiled down once by digest(), and everything else is added up from that.
// ================================================================

import { matchState, onPoints, cupScore, cupGame, cupPoints, sideIds, half, TEAMS, other } from './cup.js?v=20270101o';
import { holesOf, handicapFor, roundClosed } from './standings.js?v=20270101o';
import { indivStrokesOnHole, stablefordPoints } from '../scoring.js?v=20270101o';

export const MOST_CLUBS = 16, MOST_FIXTURES = 240, MOST_ROUNDS = 4;
export const POINTS = { win: 2, draw: 1, loss: 0, match: false };
export const tidy = s => String(s ?? '').trim().replace(/\s+/g, ' ');
const same = s => tidy(s).toLowerCase();
export const clubOf = (lg, id) => lg.clubs.find(c => c.id === id) ?? null;
export const pts = n => `${half(n)} ${n === 1 || n === 0.5 ? 'pt' : 'pts'}`;
export const gamesText = games => [...new Set(games)].map(g => cupGame(g).title).join(', ');
export const playerKey = (club, name) => `${club}|${same(name)}`;

// ── Setting one up ───────────────────────────────────────────────
export function clubsWhy(clubs) {
  const names = clubs.map(c => same(c.name));
  if (names.some(n => !n)) return 'Every club needs a name';
  if (new Set(names).size < names.length) return 'Two clubs have the same name';
  return clubs.length < 2 ? `Add ${clubs.length ? 'another club' : 'the clubs'} to continue` : '';
}
/** Everyone plays everyone, in rounds where nobody plays twice. twice: again with home and away the other way round. */
export function everyone(ids, twice) {
  const ring = ids.length % 2 ? [...ids, null] : [...ids], n = ring.length, out = [];
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < n / 2; i++) {
      const a = ring[i], b = ring[n - 1 - i];
      if (a != null && b != null) out.push((i ? i % 2 : r % 2) ? { home: b, away: a } : { home: a, away: b });
    }
    ring.splice(1, 0, ring.pop());
  }
  return twice ? [...out, ...out.map(f => ({ home: f.away, away: f.home }))] : out;
}
/** In order of play: dated first, then the order they were added. */
export const inOrder = fixtures => fixtures.map((f, i) => ({ f, i })).sort((a, b) => (a.f.date ?? '9').localeCompare(b.f.date ?? '9') || a.i - b.i).map(x => x.f);

// ── One Club Match, boiled down ──────────────────────────────────
// Who hit what. A ball of their own is worth a best score; a shared one is only worth a moment, for both of them.
const OWN = ['singles', 'betterball', 'stableford', 'stablefordpairs'];
const UNDER = { '-2': 'eagle', '-3': 'albatross' };
function cardFacts(live, r, g) {
  const card = live.scores?.[r.n]?.[g.id], log = card?.state?.log, out = { players: {}, moments: [] };
  if (!Array.isArray(log) || !log.length) return out;
  const { offset, count } = holesOf(r), tee = r.course?.tee, first = (card.state.start ?? offset + 1) - 1 - offset, ids = (card.players ?? []).map(p => p.id);
  const own = [...OWN, 'shamble'].includes(r.game), balls = own ? ids.map(id => [id]) : [ids.slice(0, ids.length / 2), ids.slice(ids.length / 2)];
  const got = balls.map(() => ({ gross: 0, points: 0, holes: 0, whole: true, birdies: 0 }));
  log.slice(0, count).forEach((e, j) => {
    const at = offset + (((first + j) % count) + count) % count, par = Number(tee?.par?.[at]), si = Number(tee?.si?.[at]);
    balls.forEach((who, k) => {
      const s = e.g?.[k], up = own ? e.p?.[k] : e.pp?.[k], x = got[k];
      if (!Number.isInteger(s) || s < 1 || up || !par) { x.whole = false; if (up) x.holes++; return; }
      x.gross += s; x.holes++;
      if (s === par - 1) x.birdies++;
      if (own) { const p = live.players.find(q => q.id === who[0]); if (p && si) x.points += stablefordPoints(s, indivStrokesOnHole(Math.round(handicapFor(p, live.t.settings, r)), si), par); }
      // After the best drive a Shamble ball has had help, so only an ace is their own there
      const kind = s === 1 ? 'ace' : r.game === 'shamble' ? null : UNDER[s - par] ?? (s - par < -3 ? 'albatross' : null);
      if (kind) out.moments.push({ kind, ids: who, hole: at + 1, par });
    });
  });
  if (OWN.includes(r.game)) ids.forEach((id, k) => { const x = got[k]; out.players[id] = { holes: x.holes, birdies: x.birdies, ...(count === 18 && x.holes >= 10 ? { points: x.points } : {}), ...(x.whole && x.holes === 18 ? { gross: x.gross } : {}) }; });
  return out;
}
/** live: the Club Match as anyone may see it, with the holes of each card. notes: what captains flagged. */
export function digest({ live, notes = [] }) {
  const { t } = live, { score, stands, done, live: on } = cupScore(live), name = new Map(live.players.map(p => [p.id, p.name])), total = cupPoints(t).total, names = ids => ids.map(id => name.get(id) ?? 'Player');
  const all = t.status === 'finished' || t.rounds.every(roundClosed) || (t.rounds.every(r => r.groups?.length) && done === total), out = { state: done && all ? 'final' : done || on ? 'live' : 'none', score, stands, total, clubs: Object.fromEntries(TEAMS.map(k => [k, t.cup.teams[k].name])), course: t.rounds.find(r => r.course)?.course?.name ?? '', date: t.rounds.find(r => r.date)?.date ?? t.starts ?? null, matches: [], players: [], moments: [] };
  t.rounds.forEach(r => (r.groups ?? []).forEach((g, i) => {
    const m = matchState(live, r, g), sides = { blue: sideIds(g, 'blue'), red: sideIds(g, 'red') }, { count } = holesOf(r), facts = cardFacts(live, r, g), v = live.scores?.[r.n]?.[g.id]?.units?.find(u => u.key === 'blue')?.v ?? [];
    out.matches.push({ round: r.n, no: i + 1, game: r.game, blue: names(sides.blue), red: names(sides.red), state: m.state, side: m.side, text: m.state === 'waiting' ? '' : m.side || m.pts ? m.text : m.state === 'final' ? 'Halved' : 'AS' });
    if (m.state === 'final') TEAMS.forEach(k => sides[k].forEach(id => out.players.push({ team: k, name: name.get(id) ?? 'Player', round: r.n, game: r.game, with: names(sides[k].filter(q => q !== id)), against: names(sides[other(k)]), won: m.side === k ? 1 : 0, halved: m.side ? 0 : 1, text: m.side ? m.text : 'Halved', ...facts.players[id] })));
    facts.moments.forEach(x => out.moments.push({ kind: x.kind, team: sides.blue.includes(x.ids[0]) ? 'blue' : 'red', names: names(x.ids), hole: x.hole, par: x.par }));
    if (m.state !== 'final' || m.award || !m.side || onPoints(r.game)) return;
    // How far behind the winners were at their worst
    let run = 0, worst = 0;
    v.slice(0, m.thru).forEach(x => { run += Math.sign(x || 0) * (m.side === 'blue' ? 1 : -1); worst = Math.min(worst, run); });
    if (worst <= -3) out.moments.push({ kind: 'comeback', team: m.side, names: names(sides[m.side]), by: -worst, text: m.text });
    if (v.length && m.thru < count) out.moments.push({ kind: 'win', team: m.side, names: names(sides[m.side]), by: m.up, left: m.left, text: m.text });
  }));
  notes.forEach(n => out.moments.push({ kind: 'flag', team: n.team, names: n.player ? [n.player] : [], text: n.text, by: n.by }));
  return out;
}

// ── A fixture's result ───────────────────────────────────────────
/** { state: 'none' | 'live' | 'final', home, away, typed }. got = digests by fixture id. */
export function outcome(lg, f, got) {
  if (f.result) return { state: 'final', home: f.result.home, away: f.result.away, typed: true };
  const d = f.code ? got[f.id] : null;
  if (!d || d.state === 'none') return { state: 'none', home: 0, away: 0 };
  const s = d.state === 'final' ? d.score : d.stands, k = homeSide(lg, f, d);
  return { state: d.state, home: s[k], away: s[other(k)] };
}
/** Which side of its Club Match is this fixture's home club. Blue, unless the clubs were put in the other way round. */
export function homeSide(lg, f, d) {
  const [h, a] = [f.home, f.away].map(id => same(clubOf(lg, id)?.name)), [b, r] = TEAMS.map(k => same(d.clubs[k]));
  return b !== h && r !== a && (b === a || r === h) ? 'red' : 'blue';
}
const clubAt = (lg, f, d, team) => (team === homeSide(lg, f, d) ? f.home : f.away);

// ── The table ────────────────────────────────────────────────────
/** What the table goes by first: 'league' points or 'match' points. The other one splits clubs that are level. */
export const firstBy = lg => (lg.first === 'match' ? 'match' : 'league');
/** By the organiser's first choice, then the other, then match points won less lost. Clubs level on all three share a place. */
export const hasTable = lg => lg.table !== false;   // leagues from before it was a choice have one
export function table(lg, got) {
  const p = { ...POINTS, ...lg.points }, rows = lg.clubs.map(c => ({ id: c.id, club: c, played: 0, won: 0, drawn: 0, lost: 0, for: 0, against: 0, points: 0, form: [] })), by = new Map(rows.map(r => [r.id, r]));
  inOrder(lg.fixtures).forEach(f => {
    const o = outcome(lg, f, got);
    if (o.state !== 'final') return;
    [[f.home, o.home, o.away], [f.away, o.away, o.home]].forEach(([id, a, b]) => {
      const r = by.get(id); if (!r) return;
      const res = a > b ? 'W' : a < b ? 'L' : 'D';
      r.played++; r[{ W: 'won', D: 'drawn', L: 'lost' }[res]]++; r.for += a; r.against += b; r.form.push(res);
      r.points += p[{ W: 'win', D: 'draw', L: 'loss' }[res]] + (p.match ? a : 0);
    });
  });
  const key = r => [...(firstBy(lg) === 'match' ? [r.for, r.points] : [r.points, r.for]), r.for - r.against], less = (a, b) => { const x = key(a), y = key(b), i = x.findIndex((v, j) => v !== y[j]); return i < 0 ? 0 : y[i] - x[i]; };
  rows.sort((a, b) => less(a, b) || a.club.name.localeCompare(b.club.name));
  rows.forEach((r, i) => { const level = i && !less(rows[i - 1], r); r.pos = level ? rows[i - 1].pos : i + 1; r.diff = r.for - r.against; });
  rows.forEach(r => { r.tied = rows.filter(q => q.pos === r.pos).length > 1; });
  return rows;
}

// ── Players ──────────────────────────────────────────────────────
// The same as digest() gives for a player, from a result typed in by hand. team is 'home' or 'away' here.
const typedPlayers = f => (f.result.matches ?? []).flatMap(m => ['home', 'away'].flatMap(k => m[k].map(name => ({ team: k, name, round: 1, game: f.games[0], with: m[k].filter(n => n !== name), against: m[k === 'home' ? 'away' : 'home'], won: m.side === k ? 1 : 0, halved: m.side ? 0 : 1, text: '' }))));
/** Everyone who has played a finished match, best first. One typed in by hand counts when it says who played. The same name in one club is one player. */
export function players(lg, got) {
  const by = new Map();
  inOrder(lg.fixtures).forEach(f => {
    const d = f.result ? null : f.code && got[f.id]; if (!f.result && (!d || d.state === 'none')) return;
    (d ? d.players : typedPlayers(f)).forEach(x => {
      const club = d ? clubAt(lg, f, d, x.team) : f[x.team], key = playerKey(club, x.name), p = by.get(key) ?? { key, club, name: x.name, played: 0, won: 0, halved: 0, lost: 0, points: 0, birdies: 0, best: null, gross: null, games: [] };
      by.set(key, p);
      p.played++; p.won += x.won; p.halved += x.halved; p.lost += x.won || x.halved ? 0 : 1; p.points += x.won + x.halved / 2; p.birdies += x.birdies ?? 0;
      if (x.points != null && (!p.best || x.points > p.best.points)) p.best = { points: x.points, holes: x.holes, fixture: f.id };
      if (x.gross != null && (p.gross == null || x.gross < p.gross)) p.gross = x.gross;
      p.games.push({ ...x, pts: x.points, fixture: f.id, rival: club === f.home ? f.away : f.home });
    });
  });
  const all = [...by.values()];
  all.forEach(p => { p.rate = p.points / p.played; });
  return all.sort((a, b) => b.points - a.points || b.rate - a.rate || (b.best?.points ?? 0) - (a.best?.points ?? 0) || a.name.localeCompare(b.name));
}
/** The best Stableford score of the season, and who has it. */
export const bestScores = (all, n = 3) => all.filter(p => p.best).sort((a, b) => b.best.points - a.best.points || a.name.localeCompare(b.name)).slice(0, n);

// ── Key moments ──────────────────────────────────────────────────
const RANK = { ace: 0, albatross: 1, flag: 2, comeback: 3, win: 4, eagle: 5 };
/** The newest fixture first. Of the big wins only the biggest of the season counts, shared if there are two alike. */
export function moments(lg, got) {
  const all = inOrder(lg.fixtures).map((f, i) => ({ f, i })).flatMap(({ f, i }) => { const d = !f.result && f.code && got[f.id]; return d ? d.moments.map(m => ({ ...m, fixture: f.id, order: i, club: clubAt(lg, f, d, m.team), rival: clubAt(lg, f, d, other(m.team)) })) : []; });
  const wins = all.filter(m => m.kind === 'win'), top = Math.max(0, ...wins.map(m => m.by)), left = Math.max(0, ...wins.filter(m => m.by === top).map(m => m.left));
  return all.filter(m => m.kind !== 'win' || (m.by === top && m.left === left)).sort((a, b) => b.order - a.order || RANK[a.kind] - RANK[b.kind]);
}
export const MOMENT = { ace: 'Hole-in-one', albatross: 'Albatross', eagle: 'Eagle', comeback: 'Comeback', win: 'Biggest win', flag: 'From the captain' };
export const momentText = m => ({ ace: `Hole ${m.hole}, par ${m.par}`, albatross: `Hole ${m.hole}, par ${m.par}`, eagle: `Hole ${m.hole}, par ${m.par}`, comeback: `${m.by} down, won ${String(m.text).replace('UP', ' up')}`, win: `Won ${m.text}`, flag: m.text })[m.kind];

// ── One club ─────────────────────────────────────────────────────
export function clubStats(lg, got, id) {
  const row = table(lg, got).find(r => r.id === id), list = inOrder(lg.fixtures).filter(f => f.home === id || f.away === id), games = {}, side = { home: [0, 0, 0], away: [0, 0, 0] };
  let best = null;
  list.forEach(f => {
    const o = outcome(lg, f, got), at = f.home === id ? 'home' : 'away', a = o[at], b = o[at === 'home' ? 'away' : 'home'];
    if (o.state !== 'final') return;
    side[at][a > b ? 0 : a === b ? 1 : 2]++;
    if (a > b && (!best || a - b > best.by)) best = { by: a - b, fixture: f.id, text: `${half(a)} – ${half(b)}` };
    const d = !o.typed && got[f.id]; if (!d) return;
    const k = clubAt(lg, f, d, 'blue') === id ? 'blue' : 'red';
    d.matches.filter(m => m.state === 'final').forEach(m => { const g = games[m.game] ??= { played: 0, points: 0 }; g.played++; g.points += m.side === k ? 1 : m.side ? 0 : 0.5; });
  });
  return { row, fixtures: list, best, side, games: Object.entries(games).map(([game, g]) => ({ game, title: cupGame(game).title, ...g })).sort((a, b) => b.played - a.played), players: players(lg, got).filter(p => p.club === id), moments: moments(lg, got).filter(m => m.club === id) };
}
