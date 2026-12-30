// ================================================================
// LEADERBOARD — js/tourn-history.js
// Tournaments > History: what each tournament on this phone is, how long it is kept, and the order they are listed in.
// Pure functions. No DOM, no storage. Tested in tests/tourn-history.test.mjs. The pages are in js/tournament.js.
//
// A record (see js/tournament.js) carries:
//   removedAt   taken off this phone by its owner. Restoring it takes the mark away; nothing else changes.
//   deletedAt   the organiser deleted it for everyone, by the server's clock. Only an organiser can restore it.
//   backAt      when it was last restored, so an old one is not wiped the moment it comes back
// A setup that was never published is { code: 'draft-…', v: 2, draft: {the wizard's draft}, editedAt }.
// ================================================================

import { roundClosed } from './standings.js?v=20261230g';

const DAY = 864e5;
export const KEEP_REMOVED = 60, KEEP_DRAFT = 60, KEEP_FINISHED = 365;   // days
const WARN_DRAFT = 14, WARN_FINISHED = 30;                              // when the countdown starts to show

export const isHidden = rec => !!(rec.removedAt || rec.deletedAt);
// Someone who is not an organiser can't bring back what the organiser deleted
export const canRestore = rec => isHidden(rec) && (!rec.deletedAt || !!rec.secret);

const begun = live => live.t.rounds.some(r => roundClosed(r) || r.groups.some(g => g.award) || Object.keys(live.scores?.[r.n] ?? {}).length > 0 || Object.keys(live.claims?.[r.n] ?? {}).length > 0);
export function statusOf(rec) {
  if (isHidden(rec) || rec.gone) return 'removed';
  if (rec.draft) return 'draft';
  if (rec.live.t.status === 'finished') return 'finished';
  return begun(rec.live) ? 'live' : 'open';   // open = published, nobody has teed off
}
const finishedAt = t => Math.max(0, ...t.rounds.map(r => r.closedAt ?? 0)) || t.updatedAt || t.createdAt || 0;

/** When this record is wiped, or null if it is kept for good. */
export function wipeAt(rec) {
  if (rec.deletedAt) return rec.deletedAt + KEEP_REMOVED * DAY;
  if (rec.removedAt) return rec.removedAt + KEEP_REMOVED * DAY;
  if (rec.draft) return rec.editedAt + KEEP_DRAFT * DAY;
  if (rec.gone || rec.live?.t.status !== 'finished' || !finishedAt(rec.live.t)) return null;
  return Math.max(finishedAt(rec.live.t) + KEEP_FINISHED * DAY, (rec.backAt ?? 0) + WARN_FINISHED * DAY);
}
export const isOver = (rec, now = Date.now()) => { const at = wipeAt(rec); return at != null && at <= now; };

/** "Deletes in 12 days", once it is time to say so. */
export function countdown(rec, now = Date.now()) {
  const at = wipeAt(rec);
  if (at == null) return '';
  const days = Math.max(1, Math.ceil((at - now) / DAY));
  if (!isHidden(rec) && days > (rec.draft ? WARN_DRAFT : WARN_FINISHED)) return '';
  return `Deletes in ${days} day${days === 1 ? '' : 's'}`;
}

/** The day it is listed under: when it is played, or failing that when it was set up. */
export function dayOf(rec) {
  const t = rec.draft ?? rec.live.t, iso = t.starts ?? t.rounds.find(r => r.date)?.date;
  return iso ? new Date(`${iso}T12:00`).getTime() : (rec.draft ? rec.editedAt : t.createdAt ?? rec.seenAt ?? 0);
}
const nameOf = rec => rec.name ?? rec.draft?.name ?? '';
/** Most recent first, and only the names that match what was typed. */
export function historyList(recs, q = '') {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return recs.filter(r => words.every(w => nameOf(r).toLowerCase().includes(w))).sort((a, b) => dayOf(b) - dayOf(a) || (b.live?.t.createdAt ?? 0) - (a.live?.t.createdAt ?? 0));
}
