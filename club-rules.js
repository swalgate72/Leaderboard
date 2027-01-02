// ================================================================
// LEADERBOARD CLUB ADMIN — club-rules.js
// What the Club Admin pages work out for themselves. Pure functions: no DOM, no storage, no network.
// Tested in tests/club-rules.test.mjs. The pages are in club-admin.js, and the server checks everything again.
// ================================================================
import { gameById } from './js/formats.js?v=20270102c';
import { CUP_GAMES } from './js/cup.js?v=20270102c';

export const PERMS = [
  ['comps', 'Set up competitions', 'Make and change Club Matches, leagues and tournaments, with pairings, captains and who sees the scores'],
  ['results', 'Approve results', 'Approve and close rounds, award points, type in league results, send the result by email'],
  ['members', 'Manage members', 'Upload the handicap list, change members, and see their email addresses and CDH numbers'],
  ['course', 'Edit the course', 'Change tees, yardages, ratings and the logo, and go back to an earlier version'],
  ['staff', 'Captains and admins', 'Add people here, choose what they may do, and see the activity list'],
  ['brand', 'Club look', 'Change the club’s name, crest, colours and sponsor'],
  ['reports', 'Reports and data', 'See participation and formats played, and download the club’s data'],
];
/** The same for a golf society, which has no course. */
export const SOCIETY_PERMS = PERMS.filter(p => p[0] !== 'course').map(([p, t, d]) => (p === 'brand' ? [p, 'Society look', 'Change the society’s name, logo, colours and sponsor'] : p === 'members' ? [p, t, 'Upload the members list, change members, and see their email addresses and CDH numbers'] : [p, t, d.replace('the club’s', 'the society’s')]));
/** What a society’s access covers, as in Course Admin. */
export const STARTS = { tournament: 'Tournaments', ryder: 'Ryder Cups', club: 'Club Matches', league: 'Leagues' };
export const fmtIndex = h => (h == null || h === '' ? '–' : Number(h) < 0 ? `+${Math.abs(h).toFixed(1)}` : Number(h).toFixed(1));
export const plural = (n, word, many = `${word}s`) => `${Number(n).toLocaleString('en-GB')} ${n === 1 ? word : many}`;
export const gameTitle = id => gameById(id)?.title ?? CUP_GAMES.find(g => g.id === id)?.title ?? ({ ryder: 'Ryder Cup', club: 'Club Match' })[id] ?? 'Other';
export const KIND = { t: 'Tournament', cup: 'Ryder Cup', club: 'Club Match', league: 'League' };
export const STATUS = { open: 'Open', finished: 'Finished', deleted: 'Deleted', gone: 'No longer kept' };

/** Text as a spreadsheet file. A cell that a spreadsheet would run as a formula is made into plain text. */
export function toCsv(rows) {
  const cell = v => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s)) s = `'${s}`; return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '\uFEFF' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
/** A file's bytes as text. Spreadsheets on Windows often save names with accents in an older encoding. */
export function textOf(bytes) { try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); } }

const key = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
/** Members by CDH number, or by a name that only one of them has. */
export function finder(members) {
  const cdh = new Map(), name = new Map();
  members.forEach(m => { if (m.cdh) cdh.set(m.cdh, m); const k = key(m.name), had = name.get(k); name.set(k, had === undefined || (had && had.status !== 'active' && m.status === 'active') ? m : had?.status === 'active' && m.status !== 'active' ? had : null); });
  return p => (p.cdh && cdh.get(p.cdh)) || name.get(key(p.name)) || null;
}

/** Who played and what was played, in rounds that have been closed. from = the first day that counts, or ''. */
export function report({ comps, rounds, people }, members, from = '', to = '9999') {
  const who = new Map(people.map(p => [`${p.code}:${p.id}`, p])), find = finder(members), byCode = new Map(comps.map(c => [c.code, c])), out = new Map(), games = new Map(), others = new Set(), used = new Set();
  let places = 0;
  for (const r of rounds) {
    const c = byCode.get(r.code), day = r.date ?? c?.addedAt?.slice(0, 10) ?? '';
    if (!c || day < from || day > to) continue;
    used.add(r.code);
    const g = games.get(r.game) ?? { game: gameTitle(r.game), rounds: 0, players: 0 }; g.rounds++; g.players += r.players.length; games.set(r.game, g); places += r.players.length;
    for (const id of new Set(r.players)) {
      const p = who.get(`${r.code}:${id}`), m = p && find(p);
      if (!m) { if (p) others.add(key(p.name)); continue; }
      const x = out.get(m.id) ?? { id: m.id, name: m.name, category: m.category, rounds: 0, comps: new Set(), last: '' };
      x.rounds++; x.comps.add(r.code); if (day > x.last) x.last = day; out.set(m.id, x);
    }
  }
  const active = members.filter(m => m.status === 'active');
  return { players: [...out.values()].map(x => ({ ...x, comps: x.comps.size })).sort((a, b) => b.rounds - a.rounds || a.name.localeCompare(b.name)), games: [...games.values()].sort((a, b) => b.rounds - a.rounds), comps: used.size, rounds: [...games.values()].reduce((n, g) => n + g.rounds, 0), places, others: others.size, active: active.length, played: active.filter(m => out.has(m.id)).length };
}

/** Players in an open competition whose index is no longer the member's. Only one that has not begun, and only an index nobody has changed for the day. */
export function staleIn(live, members, clubName = '') {
  const t = live.t, begun = t.status === 'finished' || t.rounds.some(r => r.status === 'closed') || Object.values(live.scores ?? {}).some(r => Object.keys(r).length) || Object.values(live.claims ?? {}).some(r => Object.keys(r ?? {}).length);
  if (begun) return [];
  const find = finder(members), short = s => key(s).replace(/\b(golf|country|club|course|centre|gc|the|and|&)\b/g, '').replace(/\s+/g, ' ').trim();
  // In a Club Match only the club's own team: a visitor can have a member's name
  const own = t.cup?.club ? new Set(['blue', 'red'].filter(k => short(t.cup.teams[k].name) && (short(clubName).startsWith(short(t.cup.teams[k].name)) || short(t.cup.teams[k].name).startsWith(short(clubName)))).flatMap(k => t.cup.teams[k].players)) : null;
  return live.players.filter(p => !own || own.has(p.id)).map(p => ({ p, m: find(p) })).filter(({ p, m }) => m && m.status === 'active' && m.hcp != null && (p.adj == null || p.adj === p.hcp) && Math.abs(m.hcp - p.hcp) >= 0.05).map(({ p, m }) => ({ id: p.id, name: p.name, was: p.hcp, hcp: m.hcp }));
}

/** An organiser's link, pasted: /t/CODE#org=KEY or ?t=CODE#org=KEY. */
export function organiserLink(text) {
  const s = String(text ?? '').trim(), code = /(?:\/t\/|[?&]t=)([A-Za-z0-9]{6})\b/.exec(s)?.[1], secret = /#org=([A-Za-z0-9]{8,64})/.exec(s)?.[1];
  return code && secret ? { code: code.toUpperCase(), secret } : null;
}
