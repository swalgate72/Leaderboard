// ================================================================
// LEADERBOARD ADMIN — admin-rules.js
// What the admin app shows and when a saved-up action may still be sent. Pure functions: no DOM, no storage, no network.
// Tested in tests/admin-rules.test.mjs. The pages are in admin-app.js.
// ================================================================

import { colourProblem } from './js/tee-pill.js?v=20270102a';
import { currentRound, roundClosed, groupStates, standings, gameName, isLow } from './js/standings.js?v=20270102a';
import { TEAMS, isCup, cupGame, cupScore, cupPoints, cupWinner, matchState, matchCount, half, sideIds, teamIds, picksIn } from './js/cup.js?v=20270102a';

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const REQ_OPEN = ['new', 'researching', 'provisional', 'awaiting-validation'];
export const isOpenRequest = r => REQ_OPEN.includes(r.status);
/** A request whose provisional card is waiting for a decision. */
export const hasCard = r => isOpenRequest(r) && r.course?.status === 'provisional';

// ── Courses ──────────────────────────────────────────────────────
/** ["Navy: saved as Blue", "Front (Men): no colour"] */
export const teeProblems = c => (c.tees ?? []).map(t => [t.name, colourProblem(t)]).filter(([, p]) => p).map(([n, p]) => `${n}: ${p}`);

const filled = v => (Array.isArray(v) ? v : []).filter(x => x != null && x !== '').length;   // an old card may hold one total
export const holeCount = c => (Math.max(0, ...(c?.tees ?? []).map(t => Math.max(filled(t.yards), filled(t.par)))) > 9 ? 18 : 9);
export const totalYards = v => (Array.isArray(v) ? v.reduce((s, x) => s + (Number(x) || 0), 0) : Number(v) || 0);

/** The same tee in the card before: by name, or by place when neither card has the other's name. */
export function oldTee(old, card, i) {
  const tee = card.tees[i], same = old?.tees?.find(t => t.name === tee.name);
  if (same || !old || old.tees?.length !== card.tees.length) return same ?? null;
  return card.tees.some(t => t.name === old.tees[i]?.name) ? null : old.tees[i];
}
const where = c => [c?.location, c?.town, c?.country].filter(Boolean).join(', ');
const position = c => (c?.latitude != null && c?.longitude != null ? `${c.latitude}, ${c.longitude}` : 'none');
const shown = v => (v == null || v === '' ? 'blank' : v);

/** What is different between two cards, in words, for reading before approving. */
export function cardChanges(old, card) {
  if (!old) return [];
  const out = [], say = (what, a, b) => { if (String(a ?? '') !== String(b ?? '')) out.push(`${what}: ${shown(a)} → ${shown(b)}`); };
  say('Name', old.name, card.name); say('Place', where(old), where(card));
  if (position(old) !== position(card)) out.push(`Position: ${position(old)} → ${position(card)}`);
  if ((old.logo ?? null) !== (card.logo ?? null)) out.push(!card.logo ? 'Logo: taken off' : old.logo ? 'Logo: changed' : 'Logo: added');
  const kept = new Set();
  (card.tees ?? []).forEach((t, i) => {
    const o = oldTee(old, card, i);
    if (!o) { out.push(`New tee: ${t.name}`); return; }
    kept.add(o);
    say(`${t.name} name`, o.name, t.name); say(`${t.name} colour`, o.color, t.color);
    say(`${t.name} course rating`, o.courseRating, t.courseRating); say(`${t.name} slope`, o.slopeRating, t.slopeRating);
    for (const [k, word] of [['par', 'par'], ['si', 'stroke index'], ['yards', 'yards']]) {
      const a = o[k], b = t[k];
      if (!Array.isArray(a) || !Array.isArray(b)) { if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) out.push(`${t.name}: ${word} filled in differently`); continue; }
      for (let h = 0; h < Math.max(a.length, b.length); h++) say(`${t.name} hole ${h + 1} ${word}`, a[h], b[h]);
    }
  });
  (old.tees ?? []).filter(t => !kept.has(t)).forEach(t => out.push(`Tee taken out: ${t.name}`));
  return out;
}

// Where a course is: decimal degrees, both or neither
export function positionProblems(c) {
  const out = [], a = c?.latitude ?? null, b = c?.longitude ?? null, ok = (v, most) => typeof v === 'number' && Math.abs(v) <= most;
  for (const [k, right] of [['lat', 'latitude'], ['lng', 'longitude'], ['lon', 'longitude'], ['long', 'longitude']]) if (c?.[k] !== undefined && c[right] === undefined) out.push(`use ${right}, not ${k}`);
  if (a === null && b === null) return out;
  if (!ok(a, 90)) out.push('latitude must be a number from -90 to 90, with longitude');
  if (!ok(b, 180)) out.push('longitude must be a number from -180 to 180, with latitude');
  return out;
}
// The mistakes that would stop the app playing a card, in words
const TEE_KEY_SLIPS = { slope: 'slopeRating', sr: 'slopeRating', slope_rating: 'slopeRating', rating: 'courseRating', cr: 'courseRating', course_rating: 'courseRating', strokeIndex: 'si', stroke_index: 'si', yardage: 'yards', yardages: 'yards', colour: 'color' };
export function cardProblems(c) {
  const out = [], tees = Array.isArray(c?.tees) ? c.tees : [], names = new Set();
  if (typeof c?.name !== 'string' || !c.name.trim()) out.push('name is missing');
  if (!tees.length) out.push('tees must be a list with at least one tee');
  out.push(...positionProblems(c));
  const holes = tees[0]?.par?.length;
  tees.forEach((t, i) => {
    const at = `tee ${i + 1}${t?.name ? ` (${t.name})` : ''}: `, list = (a, ok) => Array.isArray(a) && a.length === holes && a.every(ok);
    const within = (lo, hi) => v => Number.isInteger(v) && v >= lo && v <= hi, rating = (v, lo, hi) => v == null || (typeof v === 'number' && v >= lo && v <= hi);
    const name = String(t?.name ?? '').trim().toLowerCase();
    if (!name) out.push(at + 'name is missing'); else if (names.has(name)) out.push(at + 'another tee has the same name');
    names.add(name);
    for (const [k, right] of Object.entries(TEE_KEY_SLIPS)) if (t?.[k] !== undefined && t[right] === undefined) out.push(at + `use ${right}, not ${k}`);
    if ((holes !== 9 && holes !== 18) || !list(t?.par, within(3, 6))) out.push(at + 'par must be 18 (or 9) whole numbers from 3 to 6, the same number of holes on every tee');
    if (!list(t?.si, within(1, 18)) || new Set(t.si).size !== holes) out.push(at + 'si must be one different number from 1 to 18 for each hole');
    if (t?.yards != null && !list(t.yards, v => v === null || within(40, 750)(v))) out.push(at + 'yards must be one number from 40 to 750, or null, for each hole');
    if (!rating(t?.courseRating, 25, 90)) out.push(at + 'courseRating must be a number, or null');
    if (!rating(t?.slopeRating, 55, 155)) out.push(at + 'slopeRating must be a number from 55 to 155, or null');
  });
  return out;
}

const HOLD = 90000;
const stamp = c => c.updatedAt ?? c.approvedAt ?? c.submittedAt ?? '';
/**
 * A course list just fetched, put together with the one on this phone. The server's storage can go on giving an old copy
 * for a minute, so what this phone changed (at) or removed (gone: id → when) in the last minute and a half wins, unless
 * the server's copy is newer.
 */
export function mergeCourses(fresh, mine, gone = {}, now = Date.now()) {
  const recent = new Map(mine.filter(c => now - (c.at ?? 0) < HOLD).map(c => [c.id, c])), out = [];
  for (const c of fresh) {
    if (now - (gone[c.id] ?? 0) < HOLD) continue;
    const held = recent.get(c.id);
    out.push(held && stamp(held) >= stamp(c) ? held : c);
    recent.delete(c.id);
  }
  return [...out, ...recent.values()];
}

// ── Tournaments ──────────────────────────────────────────────────
const cards = (live, n) => Object.values(live.scores?.[n] ?? {});
/** The round every group has finished, which nobody has approved yet. Or null. */
export function readyRound(live) {
  if (!live || live.t.status === 'finished') return null;
  const r = currentRound(live.t);
  if (!r?.groups?.length) return null;
  const st = groupStates(live, r.n);
  return st.length && st.every(g => g.state === 'in') ? r : null;
}
/** Handicaps that change between rounds are worked out on the organiser's phone, so only they can approve. */
export const adminMayApprove = (live, r) => !(live.t.settings.change === 'auto' && live.t.rounds.some(x => x.n > r.n));

/** { key, label, tone }: where a tournament has got to. row is from the server's list, live its scores, when they are here. */
export function tournState(row, live = null) {
  const is = (key, label, tone) => ({ key, label, tone });
  if (row.status === 'finished') return is('finished', 'Finished', 'grey');
  if (row.status === 'deleted') return is('deleted', 'Deleted by its organiser', 'grey');
  if (row.status === 'leftover') return is('leftover', 'Already deleted', 'grey');
  if (!live) return row.scored ? is('live', 'Live', 'live') : is('open', row.scored === false ? 'Not started' : 'Open', 'blue');
  const { t } = live, r = currentRound(t);
  if (!r) return is('live', 'Live', 'live');
  if (readyRound(live)) return is('ready', 'Ready to approve', 'amber');
  const begun = r.groups.some(g => g.award) || cards(live, r.n).some(c => c.thru > 0);
  if (begun) return is('live', 'Live', 'live');
  if (!r.groups.length) {
    if (!isCup(t)) return is('waiting', 'Waiting for groups', 'amber');
    if (TEAMS.some(k => !t.cup.teams[k].captain)) return is('waiting', 'Waiting for captains', 'amber');
    if (!matchCount(t, r) || (t.cup.min && TEAMS.some(k => teamIds(t, k).length < t.cup.min))) return is('waiting', 'Waiting for players', 'amber');
    return is('waiting', 'Waiting for pairings', 'amber');
  }
  return t.rounds.some(roundClosed) ? is('between', 'Between rounds', 'blue') : is('open', 'Not started', 'blue');
}
const RANK = ['ready', 'live', 'between', 'waiting', 'open', 'leftover', 'finished', 'deleted'];
export const byState = (a, b) => RANK.indexOf(a.state.key) - RANK.indexOf(b.state.key) || (b.row.lastActivity ?? 0) - (a.row.lastActivity ?? 0);

const score = (n, low) => (!low ? `${n} pts` : n === 0 ? 'Level' : n > 0 ? `+${n}` : String(n));
/** Everything the board page draws. cup: teams, points and matches. Otherwise the places. */
export function board(live) {
  const { t, players } = live, name = id => players.find(p => p.id === id)?.name ?? 'Player';
  if (!isCup(t)) {
    const s = standings(live), low = isLow(t.settings);
    return { game: gameName(t.settings), rows: s.rows.filter(r => r.started).map(r => ({ pos: `${r.tied ? 'T' : ''}${r.pos}`, name: r.name, sub: r.sub ?? '', score: score(r.total, low), thru: r.now?.thru ? (r.now.thru >= r.now.count ? 'Finished' : `Through ${r.now.thru}`) : '' })), waiting: s.rows.filter(r => !r.started).length };
  }
  const c = cupScore(live), won = cupWinner(live);
  return {
    game: 'Ryder Cup',
    cup: {
      teams: TEAMS.map(k => { const x = t.cup.teams[k]; return { key: k, name: x.name, points: half(c.score[k]), captain: x.captain?.name ?? null, here: x.captain?.here !== false, players: teamIds(t, k).length, min: t.cup.min ?? null }; }),
      line: won === 'draw' ? 'Match drawn' : won ? `${t.cup.teams[won].name} win` : `${half(cupPoints(t).toWin)} points to win`,
      stands: c.live ? `As it stands ${half(c.stands.blue)} – ${half(c.stands.red)}` : '',
    },
    rounds: t.rounds.map(r => ({
      n: r.n, title: cupGame(r.game).title, course: r.course?.name ?? 'Course to be picked', closed: roundClosed(r), picks: !roundClosed(r) && !r.groups.length ? picksIn(live, r.n) : null,
      matches: r.groups.map(g => {
        const m = matchState(live, r, g);
        return { no: g.id.slice(1), blue: sideIds(g, 'blue').map(name), red: sideIds(g, 'red').map(name), side: m.side, text: m.state === 'waiting' ? '–' : !m.side ? 'Tied' : m.text, mid: m.state === 'final' ? 'Final' : m.thru ? `Through ${m.thru}` : 'Not started', unsure: m.unsure.length };
      }),
    })),
  };
}
/** One line for a tournament's card: "Blue 2½ – 1 Red", or who leads. */
export function scoreLine(live) {
  const b = board(live);
  if (b.cup) { const [x, y] = b.cup.teams; return { cup: [x, y] }; }
  const lead = b.rows.filter(r => /^T?1$/.test(r.pos));
  return { text: !lead.length ? '' : lead.length === 1 ? `${lead[0].name} leads, ${lead[0].score}` : `${plural(lead.length, 'player')} tied for the lead, ${lead[0].score}` };
}

// ── Security flags ───────────────────────────────────────────────
/** An entry from the audit list in plain words: { title, text }. */
export function flagText(f) {
  if (f.result === 'refused') return { title: `${f.who ?? 'An assistant'} was refused`, text: /^Tried/.test(f.action) ? f.action : `Tried: ${f.action.replace(/^./, c => c.toLowerCase())}` };
  if (f.result === 'email failed') return { title: 'An email could not be sent', text: f.action };
  if (/^Locked/.test(f.action)) return { title: 'Sign-in locked for 15 minutes', text: f.action.replace(/^[^:]*: /, '').replace(/^./, c => c.toUpperCase()) };
  if (/token/.test(f.action)) return { title: 'Wrong assistant token used', text: 'Somebody tried a token that does not work, or has been revoked' };
  if (/^Password reset/.test(f.action)) return { title: 'Password reset tried', text: 'For an address that is not an admin account' };
  return { title: f.action, text: '' };
}

// ── Needs you ────────────────────────────────────────────────────
/**
 * What is waiting, most pressing first: [{ kind, id, ... }]. Everything in it counts towards the badge.
 * data: { requests, pending, approved, tourns: [{ row, live }], flags, flagsRead }, admin: false for an assistant.
 */
export function needs(data, admin = true) {
  const out = [], add = (kind, id, x) => out.push({ kind, id, ...x });
  const flags = admin ? (data.flags ?? []).filter(f => f.at > (data.flagsRead ?? '')) : [];
  if (flags.length) add('flags', 'flags', { flags });
  const byClubs = admin ? (data.clubs?.changes ?? []).filter(x => x.id > (data.clubsRead ?? 0)) : [];
  const open = (data.requests ?? []).filter(isOpenRequest), old = (a, b) => (a.createdAt < b.createdAt ? -1 : 1);
  open.filter(r => hasCard(r) && r.course.reports.length).sort(old).forEach(r => add('reported', r.id, { r }));
  if (admin) open.filter(r => hasCard(r) && !r.course.reports.length).sort((a, b) => !!b.course.checkedAt - !!a.course.checkedAt || old(a, b)).forEach(r => add('approve', r.id, { r }));
  open.filter(r => r.status === 'new' && !hasCard(r)).sort(old).forEach(r => add('request', r.id, { r }));
  if (admin) {
    (data.pending ?? []).forEach(c => add('pending', c.id, { c }));
    (data.tourns ?? []).forEach(({ row, live }) => { const r = readyRound(live); if (r) add('round', row.code, { row, live, r }); });
  }
  if (byClubs.length) add('clubs', 'clubs', { changes: byClubs });
  const tees = (data.approved ?? []).filter(c => teeProblems(c).length);
  if (tees.length) add('tees', 'tees', { courses: tees });
  return out;
}

// ── Saved-up actions ─────────────────────────────────────────────
const cardKey = c => JSON.stringify([c?.name ?? null, c?.latitude ?? null, c?.longitude ?? null, c?.logo ?? null, (c?.tees ?? []).map(t => [t.name, t.color || null, t.courseRating ?? null, t.slopeRating ?? null, t.par, t.si, t.yards])]);
export const sameCard = (a, b) => cardKey(a) === cardKey(b);
/**
 * An action made without signal, looked at again against what the server says now, before it is sent.
 *   'send'     nothing has moved since
 *   'done'     it is already so: it got through the first time, or somebody else did the same
 *   'changed'  something is different, so a person has to look again
 * fresh: the request (with its card), or the course, as it is now. null = it has gone.
 */
export function recheck(item, fresh) {
  const s = item.seen ?? {};
  if (item.kind === 'approve-request') return !fresh ? 'changed' : fresh.status === 'approved' ? 'done' : hasCard(fresh) && fresh.course.version === s.version && fresh.course.reports.length === s.reports ? 'send' : 'changed';
  if (item.kind === 'request-status') return !fresh ? 'changed' : fresh.status === item.body.status ? 'done' : fresh.status === s.status && (fresh.course?.version ?? 0) === s.version ? 'send' : 'changed';
  if (item.kind === 'save-request') return !hasCard(fresh ?? {}) ? 'changed' : sameCard(fresh.course.card, item.body.course) ? 'done' : fresh.course.version === s.version ? 'send' : 'changed';
  if (item.kind === 'save-course') return !fresh ? 'changed' : sameCard(fresh, item.body) ? 'done' : (fresh.version ?? 1) === s.version && stamp(fresh) === s.stamp ? 'send' : 'changed';
  if (item.kind === 'approve-pending') return !fresh ? 'changed' : fresh.status === 'approved' ? 'done' : stamp(fresh) === s.stamp ? 'send' : 'changed';
  return 'changed';
}
export const seenCourse = c => ({ version: c.version ?? 1, stamp: stamp(c) });
