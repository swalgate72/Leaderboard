// ================================================================
// LEADERBOARD — js/dual.js
// The dual-scorer check: two people score each match or group on their own phones, one a side, and a hole
// is locked once both have the same scores. The organiser switches it on for a tournament (settings.dual).
//
// The server keeps both entries and decides how each hole stands (cloudflare-worker.js, Dual-scorer check).
// What a scoring phone gets back is a view: { side, seats, st, start, players, a, b, fix }. a = Blue or the first
// pair, b = Red or the second. a, b and fix are { [place on the card]: { g, p, pp, k } }, where k is the scores
// that have to match, as text. st has one letter a hole:
//   2 both agree   1 one scorer only   w waiting for the other scorer   x they differ   o set by the organiser   p scored while the check was off   - not played
//
// The first half is pure and tested in tests/dual.test.mjs. createDual() is the pages; js/tournament.js passes in T.
// ================================================================

import { gameById, isPairsGame } from './formats.js?v=20261230i';
import { esc, list } from './setup.js?v=20261230i';
import { label, seg, firstNames } from './tourn-setup.js?v=20261230i';
import { ownBall, holesOf, groupOf, roundClosed, currentRound, differing } from './standings.js?v=20261230i';
import { isCup, cupSettings, teamIds, TEAMS, teeGroup } from './cup.js?v=20261230i';

export const SIDES = ['a', 'b'];
export const otherSide = s => (s === 'a' ? 'b' : 'a');
export const dualOn = rec => rec?.live?.t.settings.dual === true;
export const teamOfSide = s => TEAMS[SIDES.indexOf(s)];

// ── A round on this phone ────────────────────────────────────────
// rec.rounds[3] is what this phone scores in round 3. Two singles matches that go round together are scored as one
// round on the phone, but each has its own card on the server: the second is then in rec.rounds['3+'], with the same
// roundId. Below, n is either of those keys, and roundNo(n) is the number of the round.
export const roundNo = n => parseInt(n, 10);
export const slotsOf = (rec, n) => [roundNo(n), `${roundNo(n)}+`].filter(k => rec.rounds[k]);
/** The key for a group or match that this phone scores, or null. */
export const slotOf = (rec, n, gid) => slotsOf(rec, n).find(k => rec.rounds[k].group === gid) ?? null;
export function dropSlots(rec, n) { slotsOf(rec, n).forEach(k => { delete rec.rounds[k]; }); }
/** Can this phone send nothing more for that round? With two matches, only when both have gone. */
export const allLost = (rec, n) => { const k = slotsOf(rec, n); return k.length > 0 && k.every(x => rec.rounds[x].lost); };

// ── What two entries are compared on ─────────────────────────────
const oneBall = gs => ['foursomes', 'greensomes'].includes(gs.format) || gs.scramblePairs || (gs.format === 'texas' && gs.texasScoringFmt === 'match');
const teamBall = gs => gs.format === 'groupscramble' || gs.format === 'texas';
/** The scores of one hole as text, 4-5-4-6. A pick-up is the score it gives. Whose drive was used is left out. */
export function holeKey(gs, e) {
  const g = e.grosses, gave = e.conceded ?? (g[0] == null ? g[4] : null);
  if (gave != null) return `c${gave}`;
  return g.slice(0, oneBall(gs) ? 2 : teamBall(gs) ? 1 : gs.names.length).join('-');
}
/** Those scores for people to read. pairs: four scores are two pairs. sides: the names of the two sides. */
export function keyText(k, { pairs = false, sides = ['The first pair', 'The second pair'] } = {}) {
  if (!k) return 'nothing';
  if (k[0] === 'c') return `${sides[Number(k[1])]} conceded`;
  const v = k.split('-');
  return pairs && v.length === 4 ? `${v.slice(0, 2).join('-')} v ${v.slice(2).join('-')}` : v.join('-');
}
export const differText = (hole, a, b, names, how) => `Hole ${hole} differs – ${names.a} entered ${keyText(a, how)}, ${names.b} entered ${keyText(b, how)}.`;

// ── Sides ────────────────────────────────────────────────────────
/** Whose side a player is on. null in a group with no pairs, where any two of its players score. */
export function sideOf(t, g, id) {
  const at = g.players.indexOf(id);
  if (at < 0) return null;
  if (isCup(t)) return at < g.players.length / 2 ? 'a' : 'b';
  return isPairsGame(gameById(t.settings.game)) ? (at < 2 ? 'a' : 'b') : null;
}
/**
 * Can this phone score a group? { side, why, self, may }: side = the one it would score, or null with why.
 * mate = the other singles match in the tee group: one scorer a side does both. self = already scoring it on another phone. may = sides it can take from someone else, as organiser or captain.
 */
export function placeIn({ t, g, mate = null, seats = {}, me = null, org = false, cap = null }, name = s => s) {
  const may = org ? [...SIDES] : cap ? [SIDES[TEAMS.indexOf(cap)]] : [], inIt = !!me && g.players.includes(me);
  const side = SIDES.find(s => me && seats[s]?.id === me) ?? sideOf(t, g, me) ?? (mate && sideOf(t, mate, me)) ?? (inIt ? SIDES.find(s => !seats[s]?.on && !seats[s]?.named) ?? null : null);
  const x = side ? seats[side] : null, self = !!x && !!me && x.id === me;
  const why = !side ? (inIt ? 'This group already has two scorers' : '') : self ? '' : x?.on ? `${x.name} is scoring for ${name(side)}` : x?.named ? `${x.name} is the scorer for ${name(side)}` : '';
  return { side: why ? null : side, why, self: self && !!x.on, may };
}

// ── Taking up a side part way through ────────────────────────────
/**
 * The holes to start this phone with, in the order played: this side's own, then what the other scorer has beyond
 * them. Those are borrowed: shown here, but not entered by this side until it has checked them. One hole behind is
 * only the other scorer being quicker, so nothing is borrowed. { start, log, borrowed: { [place]: k } }
 */
export function joinLog(view, count, offset) {
  const start = view.start ?? offset + 1, at = j => (start - 1 - offset + j + count) % count, own = view[view.side] ?? {}, them = view[otherSide(view.side)] ?? {};
  let mine = 0, all = 0;
  // Holes scored while the check was off need no second entry, so they are always filled in
  while (mine < count && (view.fix[at(mine)] ?? own[at(mine)] ?? (them[at(mine)]?.off && them[at(mine)]))) mine++;
  for (all = mine; all < count && (view.fix[at(all)] ?? own[at(all)] ?? them[at(all)]);) all++;
  const log = [], borrowed = {};
  for (let j = 0; j < (all - mine > 1 ? all : mine); j++) {
    const i = at(j), e = view.fix[i] ?? own[i] ?? them[i];
    log.push({ g: e.g, p: e.p, pp: e.pp });
    if (!view.fix[i] && !own[i]) borrowed[i] = e.k;
  }
  return { start, log, borrowed };
}
/** Holes this phone holds differently from what counts: [{ i, g, p, pp, k, why }]. ks = { [place]: k } on this phone. */
export function toAdopt(view, ks, borrowed = {}) {
  const own = view[view.side] ?? {}, them = view[otherSide(view.side)] ?? {};
  return Object.keys(ks).map(Number).map(i => {
    const [e, why] = view.fix[i] ? [view.fix[i], 'fix'] : view.st[i] === '2' ? [own[i], 'agreed'] : !own[i] && (borrowed[i] != null || them[i]?.off) ? [them[i], 'borrowed'] : [];
    return e && e.k !== ks[i] ? { i, ...e, why } : null;
  }).filter(Boolean);
}
/** Scored by the other side while the check was off: nobody has to check it or enter it again. */
export const isOff = (view, i) => !!view?.side && !view.fix[i] && !view[view.side]?.[i] && !!view[otherSide(view.side)]?.[i]?.off;
/** Those holes, where this phone would be asked for them next. The last hole of a round is left to its scorer. */
export function toFill(view, ks, count, offset) {
  const start = view.start ?? offset + 1, at = j => (start - 1 - offset + j + count) % count, list = [];
  let j = 0;
  while (j < count && ks[at(j)] != null) j++;
  for (; j < count - 1 && isOff(view, at(j)); j++) list.push({ i: at(j), ...view[otherSide(view.side)][at(j)], add: true });
  return list;
}
export const disputes = view => [...(view?.st ?? '')].map((s, i) => (s === 'x' ? i : -1)).filter(i => i >= 0);
const clock = at => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

const MARKS = { 2: ['✓', 'ok', 'both scorers agree'], 1: ['1', 'one', 'one scorer only'], w: ['…', 'wait', 'waiting for the other scorer'], x: ['!', 'bad', 'the scorers differ'], o: ['O', 'org', 'corrected by the organiser'] };
export const markHtml = s => (MARKS[s] ? `<u class="dual-mk is-${MARKS[s][1]}" aria-label="${MARKS[s][2]}">${MARKS[s][0]}</u>` : '');
export const markKey = st => { const on = Object.keys(MARKS).filter(k => (st ?? '').includes(k)); return on.length ? `<p class="su-lead su-gap dual-key">${on.map(k => `<span>${markHtml(k)} ${MARKS[k][2]}</span>`).join(' ')}</p>` : ''; };

export function createDual(T) {
  const { app, sheet, closeSheet, api, keep, say, run, isOrg, tag } = T;

  // ── Words ──────────────────────────────────────────────────────
  const seatsOf = (rec, n, gid) => rec.live.seats?.[roundNo(n)]?.[gid] ?? {};
  const cardOf = (rec, n, gid) => rec.live.scores?.[roundNo(n)]?.[gid] ?? null;
  const roundIn = (rec, n) => rec.live.t.rounds.find(r => r.n === roundNo(n)), groupIn = (rec, n, gid) => roundIn(rec, n)?.groups.find(g => g.id === gid);
  function sideName(rec, n, g, s) {
    const { t } = rec.live, seats = { ...seatsOf(rec, n, g.id), ...rec.rounds[slotOf(rec, n, g.id)]?.dual?.seats }, nm = firstNames(rec.live.players);
    if (isCup(t)) return t.cup.teams[teamOfSide(s)].name;
    if (isPairsGame(gameById(t.settings.game))) return (s === 'a' ? g.players.slice(0, 2) : g.players.slice(2)).map(nm).join(' & ');
    const x = seats[s];
    return x?.name ? (x.id ? nm(x.id) : x.name) : s === 'a' ? 'First scorer' : 'Second scorer';
  }
  const namesOf = (rec, n, g) => ({ a: sideName(rec, n, g, 'a'), b: sideName(rec, n, g, 'b') });
  const howOf = (rec, n, g) => { const x = namesOf(rec, n, g); return { pairs: g.players.length === 4 && (isCup(rec.live.t) || isPairsGame(gameById(rec.live.t.settings.game))), sides: [x.a, x.b] }; };
  const holeOf = (rec, n, i) => holesOf(roundIn(rec, n)).offset + i + 1;
  // Whose score each number is
  function slots(rec, n, g) {
    const { t } = rec.live, r = roundIn(rec, n), s = isCup(t) ? cupSettings(t, r) : t.settings, game = gameById(s.game), ids = cardOf(rec, n, g.id)?.players?.map(p => p.id) ?? g.players, nm = firstNames(rec.live.players);
    if (ownBall(game)) return ids.map(nm);
    return isPairsGame(game) ? [ids.slice(0, 2), ids.slice(2)].map(two => two.map(nm).join(' & ')) : ['The team'];
  }
  const unsureText = (rec, r, id) => { const x = differing(rec.live, r, id).map(i => holeOf(rec, r.n, i)); return x.length ? `${x.length > 1 ? 'Holes' : 'Hole'} ${list(x.map(String))} ${x.length > 1 ? 'differ' : 'differs'}` : ''; };
  const mateOf = (rec, r, g) => (isCup(rec.live.t) ? teeGroup(r, g.id).find(x => x.id !== g.id) ?? null : null);
  // Which match, for a phone that scores two of them
  const which = (rec, n) => (slotsOf(rec, n).length > 1 ? `Match ${rec.rounds[n].group.slice(1)}: ` : '');
  const low1 = s => `${s[0].toLowerCase()}${s.slice(1)}`;
  const place = (rec, r, g) => placeIn({ t: rec.live.t, g, mate: mateOf(rec, r, g), seats: seatsOf(rec, r.n, g.id), me: rec.me, org: isOrg(rec), cap: rec.cap?.team }, s => sideName(rec, r.n, g, s));

  // ── What the server says about this phone's round ──────────────
  const asked = new Map();       // code:round → when the server was last asked
  const holding = (rec, n) => { const m = rec.rounds[n]; return dualOn(rec) && m?.roundId && m.side && !m.lost ? m : null; };
  async function heard(rec, n, view) {
    const mine = rec.rounds[n];
    asked.set(`${rec.code}:${n}`, Date.now());
    if (!mine || mine.lost) return;
    const g = groupIn(rec, n, mine.group), was = JSON.stringify(mine.dual ?? null);
    if (!view.side) {
      const now = view.seats[mine.side];
      mine.dual = view; mine.lost = mine.out = true;
      mine.err = now?.name && now.named ? `${which(rec, n)}${now.name} is the scorer${g ? ` for ${sideName(rec, n, g, mine.side)}` : ''} now` : which(rec, n) ? `This phone is no longer scoring match ${mine.group.slice(1)}` : 'This phone is no longer scoring this group';
      T.drop(rec, n); await keep(rec); say(mine.err); hide(); T.changed(rec); return;
    }
    mine.side = view.side; mine.dual = view;
    [...Object.keys(mine.borrowed ?? {})].forEach(i => { if (view.fix[i] || view[view.side]?.[i]) delete mine.borrowed[i]; });
    Object.keys(mine.redo ?? {}).forEach(i => { if (view.fix[i] || view[view.side]?.[i]) delete mine.redo[i]; });
    // Never while a change made here is still on its way: the answer to that settles it
    const wait = T.pending(rec, n), { count, offset } = holesOf(roundIn(rec, n)), more = wait ? [] : toFill(view, mine.ks ?? {}, count, offset);
    const all = wait ? [] : [...toAdopt(view, mine.ks ?? {}, mine.borrowed), ...more];
    if (!wait) Object.keys(mine.ks ?? {}).forEach(i => { if (isOff(view, i)) (mine.borrowed ??= {})[i] = view[otherSide(view.side)][i].k; });
    all.filter(x => x.why === 'borrowed' || x.add).forEach(x => { (mine.borrowed ??= {})[x.i] = x.k; });
    if (was !== JSON.stringify(view)) { await keep(rec); T.changed(rec); }
    if (all.length) {
      await app.adoptHoles(mine.roundId, all, mine.group);
      const x = all.find(q => q.why !== 'borrowed' && !q.add);
      if (x && g) say(x.why === 'fix' ? `${which(rec, n)}${which(rec, n) ? 'the' : 'The'} organiser corrected hole ${holeOf(rec, n, x.i)} to ${keyText(x.k, howOf(rec, n, g))}` : `${which(rec, n)}${which(rec, n) ? 'hole' : 'Hole'} ${holeOf(rec, n, x.i)} was already agreed as ${keyText(x.k, howOf(rec, n, g))}`);
      else if (more.length) say(`${span(rec, n, more.map(q => q.i)).replace('h', 'H')} filled in, scored while the check was off`);
    }
    tellNew(rec, n);
  }
  // Asked often while something is open between the two scorers, and otherwise now and then
  async function ask(rec, n) {
    const mine = holding(rec, n);
    if (!mine || T.pending(rec, n)) return;
    asked.set(`${rec.code}:${n}`, Date.now());
    try {
      const was = JSON.stringify(mine.dual), view = await api(`/${rec.code}/check/${roundNo(n)}/${mine.group}`, 'POST', { scorer: T.phoneId() }, null, { rec });
      await heard(rec, n, view);
      if (was !== JSON.stringify(view) && !T.pushed(rec.code)) await T.refresh(rec.code).catch(() => {});
    } catch (e) { if (['not_dual', 'closed', 'no_group'].includes(e.code)) await T.refresh(rec.code).catch(() => {}); }
  }
  function look(now = false) {
    if (document.visibilityState !== 'visible' || !navigator.onLine) return;
    const on = T.following();   // nothing live on screen, nothing asked
    T.all.forEach(rec => {
      if (!now && rec.code !== on) return;
      const r = rec.live && !rec.deletedAt && !rec.removedAt && !rec.gone && rec.live.t.status !== 'finished' ? currentRound(rec.live.t) : null;
      if (r) slotsOf(rec, r.n).forEach(n => {
        const mine = holding(rec, n);
        if (!mine) return;
        const st = mine.dual?.st ?? '', every = T.pushed(rec.code) && st ? 60e3 : /[wx]/.test(st) || !st ? 9e3 : mine.done && !/[1-]/.test(st) ? Infinity : 28e3;
        if (now || Date.now() - (asked.get(`${rec.code}:${n}`) ?? 0) > every) ask(rec, n);
      });
    });
    paintAlert();
  }
  /** The server has said something changed: cards = the scores that did, or null for anything else. */
  function news(rec, cards) {
    const r = rec.live && currentRound(rec.live.t);
    if (r) slotsOf(rec, r.n).forEach(n => {
      const mine = holding(rec, n), card = cards?.[r.n]?.[mine?.group];
      // This phone's own hole coming back, with nothing to settle, is no news
      if (mine && (!cards || (card && (card.dual?.st !== mine.dual?.st || card.dual?.x)))) ask(rec, n);
    });
  }
  setInterval(() => look(), 5000);
  document.addEventListener('visibilitychange', () => look(true));
  window.addEventListener('online', () => setTimeout(() => look(true), 1500));

  // ── Alerts ─────────────────────────────────────────────────────
  // On the scoring screen a dispute stays in the bar above the scores. Anywhere else in the app it is a card at the foot.
  const putOff = new Set();
  const sig = (v, i) => `${i}:${v.a[i]?.k}|${v.b[i]?.k}`;
  function tellNew(rec, n) {
    const mine = rec.rounds[n], fresh = disputes(mine.dual).filter(i => (mine.told ??= {})[i] !== sig(mine.dual, i));
    if (fresh.length) { fresh.forEach(i => { mine.told[i] = sig(mine.dual, i); }); keep(rec); try { navigator.vibrate?.([180, 90, 180]); } catch {} }
    paintAlert();
  }
  const alertText = (rec, n) => {
    const mine = holding(rec, n), g = mine && groupIn(rec, n, mine.group), x = g ? disputes(mine.dual) : [];
    if (!x.length) return '';
    const text = x.length > 1 ? `Holes ${list(x.map(i => String(holeOf(rec, n, i))))} differ from the other scorer’s.` : differText(holeOf(rec, n, x[0]), mine.dual.a[x[0]].k, mine.dual.b[x[0]].k, namesOf(rec, n, g), howOf(rec, n, g));
    return which(rec, n) ? which(rec, n) + low1(text) : text;
  };
  let card = null;
  const hide = () => { card?.remove(); card = null; };
  function paintAlert() {
    let at = null;
    const over = document.getElementById('screen-game')?.classList.contains('active') || document.querySelector('.su-shade.open, .modal-overlay.open');
    if (!over) T.all.forEach(rec => { const r = rec.live && !rec.deletedAt && !rec.removedAt ? currentRound(rec.live.t) : null; if (r) slotsOf(rec, r.n).forEach(n => { const mine = holding(rec, n); if (!at && mine && disputes(mine.dual).some(i => !putOff.has(`${rec.code}:${n}:${sig(mine.dual, i)}`))) at = { rec, n }; }); });
    if (!at) { hide(); return; }
    const text = alertText(at.rec, at.n);
    card ??= document.body.appendChild(Object.assign(document.createElement('div'), { className: 'dual-alert' }));
    if (card.dataset.t === text) return;
    card.dataset.t = text; card.setAttribute('role', 'alert');
    card.innerHTML = `<button type="button" data-go><b>${esc(text)}</b><small>Tap to resolve</small></button><button type="button" data-x aria-label="Not now">×</button>`;
    card.querySelector('[data-go]').onclick = () => { hide(); resolve(at.rec, at.n); };
    card.querySelector('[data-x]').onclick = () => { disputes(at.rec.rounds[at.n].dual).forEach(i => putOff.add(`${at.rec.code}:${at.n}:${sig(at.rec.rounds[at.n].dual, i)}`)); hide(); };
  }

  // ── Resolving, for a scorer ────────────────────────────────────
  // Both entries side by side
  function tableHtml(rec, n, g, ka, kb) {
    const x = namesOf(rec, n, g), who = slots(rec, n, g), cup = isCup(rec.live.t), v = k => (k == null ? [] : k[0] === 'c' ? null : k.split('-')), a = v(ka), b = v(kb), cell = (q, i) => (q === null ? 'Conceded' : q[i] ?? '–');
    const head = s => `<th scope="col"${cup ? ` class="is-${teamOfSide(s)}"` : ''}>${esc(x[s])}</th>`;
    return `<table class="dual-table"><thead><tr><th></th>${head('a')}${head('b')}</tr></thead><tbody>${who.map((w, i) => `<tr class="${ka != null && kb != null && cell(a, i) !== cell(b, i) ? 'is-off' : ''}"><th scope="row">${esc(w)}</th><td>${cell(a, i)}</td><td>${cell(b, i)}</td></tr>`).join('')}</tbody></table>`;
  }
  function resolve(rec, n, i = disputes(rec.rounds[n]?.dual)[0]) {
    const mine = holding(rec, n), g = mine && groupIn(rec, n, mine.group);
    if (!g || i == null || mine.dual.st[i] !== 'x') return;
    const v = mine.dual, them = otherSide(v.side), hole = holeOf(rec, n, i), how = howOf(rec, n, g), theirs = v[them][i];
    sheet({
      title: which(rec, n) ? `Match ${g.id.slice(1)}, hole ${hole} differs` : `Hole ${hole} differs`, text: 'Check it with the other scorer. The hole locks as soon as both entries match.', html: tableHtml(rec, n, g, v.a[i].k, v.b[i].k),
      buttons: [
        { label: `Change ours to ${keyText(theirs.k, how)}`, main: true, run: async () => { if (!await app.adoptHoles(mine.roundId, [{ i, ...theirs }], g.id)) T.lostRound(rec, n); } },
        { label: `Enter hole ${hole} again`, run: async () => { if (!await app.editHoleOf(mine.roundId, i, { fix: mine.done })) T.lostRound(rec, n); } },
        { label: 'Ours is right, leave it', quiet: true, run: () => { putOff.add(`${rec.code}:${n}:${sig(v, i)}`); paintAlert(); } },
      ],
    });
  }

  // ── Holes the other scorer entered before this one joined ──────
  const toCheck = (rec, n) => { const mine = rec.rounds[n], { offset, count } = holesOf(roundIn(rec, n)), first = (mine.dual?.start ?? offset + 1) - 1 - offset, from = i => (i - first + count) % count; return Object.keys(mine.borrowed ?? {}).map(Number).filter(i => !isOff(mine.dual, i)).sort((a, b) => from(a) - from(b)); };
  function span(rec, n, at) { const x = at.map(i => holeOf(rec, n, i)), run_ = x.length > 2 && x.every((h, k) => !k || h === x[k - 1] + 1); return `${x.length > 1 ? 'holes' : 'hole'} ${run_ ? `${x[0]} to ${x[x.length - 1]}` : list(x.map(String))}`; }
  function checkText(rec, n) {
    const mine = holding(rec, n), g = mine && groupIn(rec, n, mine.group), at = g ? toCheck(rec, n) : [];
    return at.length ? `${which(rec, n)}${esc(mine.dual.seats[otherSide(mine.side)]?.name ?? 'The other scorer')} scored ${span(rec, n, at)} alone.` : '';
  }
  function checkSheet(rec, n) {
    const mine = holding(rec, n), g = mine && groupIn(rec, n, mine.group), at = g ? toCheck(rec, n) : [];
    if (!g || !at.length) return;
    const how = howOf(rec, n, g), who = slots(rec, n, g);
    sheet({
      title: `${which(rec, n)}${which(rec, n) ? 'check' : 'Check'} ${span(rec, n, at)}`, text: 'Entered by the other scorer before you joined. Tap a hole that is wrong to put in your own scores.',
      html: `<p class="su-lead">In this order: ${esc(list(who))}.</p><div class="su-card tn-scroll">${at.map(i => `<button type="button" class="su-row" data-i="${i}"><span class="su-id"><b>Hole ${holeOf(rec, n, i)}</b></span><b class="tn-num">${esc(keyText(mine.borrowed[i], how))}</b></button>`).join('')}</div>`,
      buttons: [{ label: 'All correct', main: true, run: async () => { mine.borrowed = {}; await T.resend(rec, n); say('Checked. Those holes are locked'); } }, { label: 'Later', quiet: true }],
      wire: el => el.querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', async () => { closeSheet(); if (!await app.editHoleOf(mine.roundId, Number(b.dataset.i), { fix: mine.done })) T.lostRound(rec, n); })),
    });
  }

  // ── For the scoring screen. j = the hole's place in the order played ─
  const at = (gs, j) => (j + (gs.holeShift ?? 0)) % (gs.numHoles ?? 18);
  const mineOf = gs => { const X = gs?.tourn, rec = X && T.all.get(X.code), n = rec && slotOf(rec, X.round, X.group), m = n && rec.rounds[n]; return m && dualOn(rec) ? { rec, n, mine: m } : null; };
  /** How each hole stands, in the order played, or null when the check is off. */
  function marks(gs) { const x = mineOf(gs), st = x?.mine.dual?.st; return st ? Array.from({ length: gs.numHoles ?? 18 }, (_, j) => (st[at(gs, j)] === '-' && j < gs.log.length ? 'w' : st[at(gs, j)])) : null; }
  /** Why a hole can't be changed on this phone, or ''. */
  function locked(gs, j) {
    const x = mineOf(gs), s = x && !x.mine.lost && j < gs.log.length ? x.mine.dual?.st[at(gs, j)] : null;
    return s === '2' ? '✓ Both scorers agree, so this hole is locked.' : s === 'o' ? 'Corrected by the organiser, so it is locked.' : '';
  }
  // The scorer has saved this hole again, so it is their own entry now
  function touched(gs, j) {
    const x = mineOf(gs), i = x && at(gs, j);
    if (!x) return;
    if (isOff(x.mine.dual, i) && x.mine.ks?.[i] != null) (x.mine.redo ??= {})[i] = 1;
    if (x.mine.borrowed) delete x.mine.borrowed[i];
  }
  const out = gs => { const x = mineOf(gs); return x?.mine.out ? x.mine.err : ''; };
  /** { sent, wait, unsure, bar: { kind, text, more, run } } for the bar above the scores. */
  function status(gs) {
    const x = mineOf(gs), v = x?.mine.dual;
    if (!v || x.mine.lost) return null;
    const { rec, n, mine } = x, g = groupIn(rec, n, mine.group), off = disputes(v);
    if (!g) return null;
    const hole = i => holeOf(rec, n, i), last = gs.log.length ? at(gs, gs.log.length - 1) : null, open = [...v.st].map((s, i) => i).filter(i => v.st[i] === 'w' && v[v.side]?.[i]), check = checkText(rec, n);
    const sent = off.length ? '⚠ Provisional' : open.length ? `Waiting for ${sideName(rec, n, g, otherSide(v.side))} on hole ${hole(open[0])}` : last == null ? '' : { 2: `✓ Hole ${hole(last)} confirmed`, 1: `Hole ${hole(last)} single-scored`, o: `Hole ${hole(last)} set by the organiser` }[v.st[last]] ?? (mine.borrowed?.[last] != null && !isOff(v, last) ? 'Not checked yet' : '');
    return {
      sent, wait: open.length > 0, bad: off.length > 0,
      bar: off.length ? { kind: 'bad', text: alertText(rec, n), more: 'Tap to resolve', run: () => resolve(rec, n) } : check ? { kind: 'check', text: check, more: 'Tap to check them', run: () => checkSheet(rec, n) } : null,
    };
  }

  // ── Who scores, for everyone to see and the organiser or captain to change ─
  function choose(rec, n, g, s, done) {
    const { t } = rec.live, cup = isCup(t), seats = seatsOf(rec, n, g.id), nm = firstNames(rec.live.players), them = seats[otherSide(s)], mate = mateOf(rec, roundIn(rec, n), g), all = [...g.players, ...(mate?.players ?? [])];
    const ids = (cup ? [...new Set([...all.filter(id => (sideOf(t, g, id) ?? sideOf(t, mate ?? g, id)) === s), ...teamIds(t, teamOfSide(s))])] : g.players.filter(id => (sideOf(t, g, id) ?? s) === s)).filter(id => id !== them?.id && rec.live.players.some(p => p.id === id));
    const set = pick => run(null, '', async () => {
      T.take(rec, await api(`/${rec.code}/scorer/${n}/${g.id}`, 'POST', { side: s, pick, ...(rec.cap?.key ? { key: rec.cap.key } : {}) }, rec.secret, { rec }));
      slotsOf(rec, n).forEach(k => asked.delete(`${rec.code}:${k}`)); look(); say(pick ? `${nm(pick)} is the scorer now` : 'Whoever opens scoring first'); done();
    });
    sheet({
      title: `Scorer for ${sideName(rec, n, g, s)}`, text: `${mate ? `They score matches ${list([g, mate].map(x => Number(x.id.slice(1))).sort((a, b) => a - b).map(String))}, which go round together. ` : ''}${seats[s]?.on ? `${seats[s].name} is scoring now. Their scores so far are kept, and their phone stops scoring.` : 'They score every hole on their own phone.'}`,
      html: `<div class="su-card tn-scroll">${ids.map(id => `<button type="button" class="su-row" data-p="${esc(id)}"><span class="su-id"><b>${esc(rec.live.players.find(p => p.id === id).name)}</b>${cup && !all.includes(id) ? `<small>Not playing in this ${mate ? 'group' : 'match'}</small>` : ''}</span>${seats[s]?.id === id ? tag('Scorer') : ''}</button>`).join('')}
        <button type="button" class="su-row" data-p=""><span class="su-id"><b>Whoever opens scoring first</b></span></button></div>`,
      buttons: [{ label: 'Cancel', quiet: true }], wire: el => el.querySelectorAll('[data-p]').forEach(b => b.addEventListener('click', () => { closeSheet(); if (b.dataset.p && b.dataset.p === seats[s]?.id) return; set(b.dataset.p || null); })),
    });
  }

  // ── The organiser settles a hole ───────────────────────────────
  function settle(rec, n, g, i, done) {
    const c = cardOf(rec, n, g.id), st = c?.dual?.st?.[i], x = c?.dual?.x?.[i], fix = c?.dual?.fix?.[i], hole = holeOf(rec, n, i), how = howOf(rec, n, g), nm = namesOf(rec, n, g);
    if (!st || st === '-') { say(`Hole ${hole} has not been played yet`); return; }
    const send = body => run(null, '', async () => {
      T.take(rec, await api(`/${rec.code}/fix/${n}/${g.id}`, 'POST', { hole: i, name: rec.live.players.find(p => p.id === rec.me)?.name ?? app.me()?.name ?? '', ...body }, rec.secret, { rec }));
      slotsOf(rec, n).forEach(k => asked.delete(`${rec.code}:${k}`)); look(); say(`Hole ${hole} corrected`); done();
    });
    sheet({
      title: x ? `Hole ${hole} differs` : `Hole ${hole}`, text: `${{ 2: 'Both scorers agree on this hole.', 1: 'Entered by one scorer only.', w: 'One scorer has entered it so far.', o: `Corrected by ${fix?.by} to ${keyText(fix?.k, how)} at ${clock(fix?.at)}.` }[st] ?? 'What you choose is final, and everyone sees that you corrected it.'}`,
      html: x ? tableHtml(rec, n, g, x.a, x.b) : '',
      buttons: [...(x ? SIDES.map(s => ({ label: `Use ${nm[s]}’s ${keyText(x[s], how)}`, run: () => send({ side: s }) })) : []), { label: 'Enter other scores', run: () => other(rec, n, g, i, send) }, { label: 'Leave it', quiet: true }],
    });
  }
  function other(rec, n, g, i, send) {
    const c = cardOf(rec, n, g.id), r = roundIn(rec, n), who = slots(rec, n, g), par = r.course.tee.par[holeOf(rec, n, i) - 1], from = c.dual.fix?.[i]?.k ?? c.dual.x?.[i]?.a ?? '', now = from && from[0] !== 'c' ? from.split('-').map(Number) : who.map((_, k) => Number(c.units[k]?.g?.[i]) || Number(par));
    const row = (w, k) => `<div class="su-row cap-size"><span class="su-id"><b>${esc(w)}</b></span><button type="button" data-k="${k}" data-by="-1" aria-label="One fewer for ${esc(w)}">−</button><b class="tn-num" data-n="${k}">${now[k]}</b><button type="button" data-k="${k}" data-by="1" aria-label="One more for ${esc(w)}">+</button></div>`;
    sheet({
      title: `Hole ${holeOf(rec, n, i)}, par ${par}`, text: 'Gross scores.', html: `<div class="su-card dual-enter">${who.map(row).join('')}</div>`,
      buttons: [{ label: 'Save these scores', main: true, run: () => run(null, '', async () => { const entry = await T.scoreHole(rec, r, g, i, now); await send({ entry }); }) }, { label: 'Cancel', quiet: true }],
      wire: el => el.querySelectorAll('[data-by]').forEach(b => b.addEventListener('click', () => { const k = Number(b.dataset.k); now[k] = Math.min(20, Math.max(1, now[k] + Number(b.dataset.by))); el.querySelector(`[data-n="${k}"]`).textContent = now[k]; })),
    });
  }

  /** The scorers, what differs and what was corrected, for a match's or a group's page. { html, on } */
  function part(rec, r, g, redraw) {
    const { t } = rec.live, n = r.n, c = cardOf(rec, n, g.id), seats = seatsOf(rec, n, g.id), open = !roundClosed(r) && t.status !== 'finished' && !g.award, p = place(rec, r, g), nm = namesOf(rec, n, g), how = howOf(rec, n, g), off = differing(rec.live, r, g.id), at = slotOf(rec, n, g.id), here = at && holding(rec, at);
    const cup = isCup(t), solo = !cup && !isPairsGame(gameById(t.settings.game));
    const row = (s, k) => { const x = seats[s]; return `<div class="su-row">${cup ? `<i class="cup-dot is-${teamOfSide(s)}" aria-hidden="true"></i>` : ''}<span class="su-id"><b>${esc(x?.name ?? (solo ? `Scorer ${k + 1}` : nm[s]))}</b><small>${solo ? '' : x?.name ? `${esc(nm[s])}. ` : ''}${x?.on ? 'Scoring' : x?.named ? 'Chosen, not started yet' : open ? 'Whoever opens scoring first' : 'No scorer'}</small></span>${x?.name ? tag('Scorer') : ''}${open && p.may.includes(s) ? `<button type="button" class="su-pill" data-a="scorer" data-v="${s}">${x?.name ? 'Change' : 'Choose'}</button>` : ''}</div>`; };
    const fixes = Object.entries(c?.dual?.fix ?? {});
    return {
      html: `${off.map(i => `<div class="su-note is-amber"><b>${esc(differText(holeOf(rec, n, i), c.dual.x[i].a, c.dual.x[i].b, nm, how))}</b><span>Provisional until ${here ? 'you both have the same' : 'the two scorers agree'}, or the organiser settles it.${here || (open && isOrg(rec)) ? ` <button type="button" class="cap-inline" data-a="settle" data-v="${i}">Resolve hole ${holeOf(rec, n, i)}</button>` : ''}</span></div>`).join('')}
        ${label('Scorers')}<div class="su-card">${SIDES.map(row).join('')}</div>
        ${fixes.length ? `${label('Corrected by the organiser')}<div class="su-card">${fixes.map(([i, f]) => `<div class="su-row"><span class="su-id"><b>Hole ${holeOf(rec, n, Number(i))}: ${esc(keyText(f.k, how))}</b><small>${esc(f.by)}, ${clock(f.at)}. ${SIDES.filter(s => f.was[s] != null).map(s => `${esc(nm[s])} had ${esc(keyText(f.was[s], how))}`).join('. ')}</small></span></div>`).join('')}</div>` : ''}`,
      on: {
        scorer: s => choose(rec, n, g, s, redraw), hole: i => settle(rec, n, g, Number(i), redraw),
        settle: i => { if (here) resolve(rec, at, Number(i)); else settle(rec, n, g, Number(i), redraw); },
      },
    };
  }

  const seatNames = (rec, n, id) => { const x = Object.values(seatsOf(rec, n, id)).filter(q => q.on).map(q => q.name); return x.length ? `${list(x)} ${x.length > 1 ? 'are' : 'is'} scoring` : ''; };
  // The group or match this player scores: their own, or one a captain chose them for
  const myGroup = (rec, r) => r?.groups.find(g => rec.me && SIDES.some(s => seatsOf(rec, r.n, g.id)[s]?.id === rec.me)) ?? groupOf(r, rec.me);
  const sidePick = (rec, r, g, now) => `${label('Score for')}${seg('side', SIDES.map(s => [s, sideName(rec, r.n, g, s)]), now)}`;

  return { heard, look, news, marks, locked, touched, out, status, part, place, settle, resolve, sideName, seatNames, seatsOf, myGroup, sidePick, unsureText, holeOf, alertText, paintAlert, forget: (code, n) => asked.delete(`${code}:${n}`), checkText: (rec, n) => checkText(rec, n), check: checkSheet };
}
