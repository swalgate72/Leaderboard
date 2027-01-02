// ================================================================
// LEADERBOARD — js/tournament.js
// Tournaments: the list, joining, the tournament page, starting and sending a
// group's scores, the live leaderboard, and the organiser's controls.
// app.js passes in data, storage and the scoring screen (see createTournaments).
//
// Local first: each tournament is kept on the phone with the last standings seen, and
// scores wait in an outbox until they reach the server. Names and scores from the
// server were typed by other people, so everything shown goes through esc().
// ================================================================

import { gameById, isPairsGame, mostDrives, TOURNAMENT_RULES } from './formats.js?v=20270102c';
import { esc, plural, list, chevron, courseRow, initials, openRules, settingsLine, flowHandicaps, roundPlan, shotsByHole } from './setup.js?v=20270102c';
import { stepBar, beforeDraw, redrawn, gate } from './setup-ui.js?v=20270102c';
import { teeTag } from './tee-pill.js?v=20270102c';
import { isTwoMatches, matchParts } from '../scoring.js?v=20270102c';
import { boardHtml, signed } from './board.js?v=20270102c';
import {
  standings, prizes, groupStates, currentRound, groupCard, holeStats, holesOf, handicapFor, gameName, isLow, isTeamGame, ownBall, minInGroup, missingHole,
  makeGroups, addGroup, roomiest, matchRun, redraw as redrawGroups, autoHandicaps, groupOf, roundClosed, MAX_ON_PHONE,
} from './standings.js?v=20270102c';
import { isCup, isClub, cupKind, cupGame, onPoints, cupSettings, matches, teamOf, other, sideIds, TEAMS, teeGroup, teeGroupNo } from './cup.js?v=20270102c';
import { createCup } from './ryder.js?v=20270102c';
import { isSquad } from './captain.js?v=20270102c';
import { RYDER_RULES } from './ryder-setup.js?v=20270102c';
import { teamPage, teamsPage } from './my-team.js?v=20270102c';
import { teamsOf, nameOf } from './team-store.js?v=20270102c';
import { dress, picture, courseLogoUrl } from './club.js?v=20270102c';
import { clubNameOf, clubsFrom } from './course-sync.js?v=20270102c';
import { createLeagues } from './league-pages.js?v=20270102c';
import { createCopy } from './club-copy.js?v=20270102c';
import { isHidden, canRestore, statusOf, isOver, countdown, dayOf, historyList, KEEP_REMOVED } from './tourn-history.js?v=20270102c';
import { createDual, dualOn, joinLog, isOff, holeKey, otherSide, markHtml, markKey, roundNo, slotsOf, slotOf, dropSlots, allLost } from './dual.js?v=20270102c';
import { createLive, createGlow, liveText, withCards, waitFor } from './live.js?v=20270102c';
import { startWizard as openWizard, readDraft, saveDraft, clearDraft, roundsPart, groupsPart, pairsPart, pairsAsTheyAre, optionsPart, addPage, shotsHtml, label, seg, footer, newId, dayText, holesText, firstNames, rowName, courseProblem, shuffle } from './tourn-setup.js?v=20270102c';

const ORD = n => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;
const PENDING = 'lb-tourn-pending', OUTBOX = 'lb-tourn-outbox', FORGOTTEN = 'lb-cup-forgotten';
const DUAL_OLD = 'It needs the latest server update, which is not in place yet. Each match is scored on one phone until then. Once it is, switch it on in Organiser controls.';
const LIVE_PAGE = /^(home|board|sky|match|group|capt|caps|ctl|close|code|who|pick|log|asst)-/;   // pages that follow the tournament as it changes
const read = (k, other) => { try { return JSON.parse(localStorage.getItem(k)) ?? other; } catch { return other; } };
const write = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} };

// /t/CODE or ?t=CODE, with #org=SECRET on a second organiser's link, or #cap=KEY on a Ryder Cup captain's
export function tournamentFromLocation(loc = window.location) {
  const raw = loc.pathname.match(/^\/t\/([A-Za-z0-9]{6})\/?$/)?.[1] ?? new URLSearchParams(loc.search).get('t');
  const code = String(raw ?? '').toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) return null;
  return { code, secret: loc.hash.match(/org=([A-Za-z0-9]{8,64})/)?.[1] ?? null, captain: loc.hash.match(/cap=([a-f0-9]{40})/)?.[1] ?? null };
}
export const keepPending = link => write(PENDING, { ...link, at: Date.now() });   // link.auto: the first-visit page said what happens next
// The tournament link still waiting for a player to be made, or null
export const peekPending = () => { const p = read(PENDING, null); return p?.code && Date.now() - p.at < 7 * 864e5 ? p : null; };

// app: { courses(), friends(), me(), homeCourse(), lastTee(course), addCourse(cb), saveGuest(name, index), nameMatches, fmtIndex, parseIndex,
//        showScreen(id), showNav(on), goHome(), sheet, closeSheet, store, workerUrl, siteUrl, qr(url), scan(),
//        startRound(opts), openRound(id), endRound(id), round(), homeOn(), account(make), friendsChanged(), older: { list(), open(code), find(code) }, toast(text), changed() }
export function createTournaments(app) {
  const $ = id => document.getElementById(id);
  const { sheet, closeSheet } = app;
  const all = new Map();         // code → record kept on this phone, removed ones too (see js/tourn-history.js)
  let drafts = [];               // setups never published, as records
  let tab = 'now';               // the Tournaments page: 'now' or 'past'
  let shown = null;              // key of the page on screen
  let view = null;               // { code, draw } to repaint when new scores arrive
  let leagueBack = null;         // { match, league, back } while a Club Match is open from its league
  let backTo = null;             // where the leaderboard was opened from: 'round' or null

  // ── Server ─────────────────────────────────────────────────────
  class ApiError extends Error { constructor(message, code, status, data) { super(message); Object.assign(this, { code, status, data }); } }
  // rec: a Ryder Cup whose captains recruit is asked with this phone's own keys, which decide what the answer shows.
  // account: goes with the player's Leaderboard account, so the server knows whose friends and places are meant.
  const keysOf = rec => (isSquad(rec) ? [...new Set([rec.cap?.key, rec.seat].filter(Boolean))].join(',') : '');   // an assistant captain uses their own
  async function api(path, method = 'GET', body = null, secret = null, { rec = null, account = false, stay = false } = {}) {
    const token = account ? await app.account(true).catch(() => null) : null, keys = keysOf(rec);
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 12000);
    let r;
    try {
      r = await fetch(`${app.workerUrl}/t${path}`, { method, ...(stay ? { keepalive: true } : {}), signal: stop.signal, cache: 'no-store', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(secret ? { 'X-Organiser-Secret': secret } : {}), ...(keys ? { 'X-Cup-Keys': keys } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    } catch { throw new ApiError('No connection. Check your signal and try again.', 'offline', 0); } finally { clearTimeout(timer); }
    const data = await r.json().catch(() => ({}));
    if (r.ok) { const live = data.live ?? data; if (live.view) live.asked = keys; return data; }
    if (r.status === 404 && !data.code) throw new ApiError('Tournaments are not ready on the server yet. Try again later.', 'server_old', 404);
    throw new ApiError(data.error || 'Something went wrong. Try again.', data.code ?? 'error', r.status, data);
  }
  const sha256 = async s => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), b => b.toString(16).padStart(2, '0')).join('');
  const randomKey = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(36).padStart(2, '0')).join('').slice(0, 40);
  const phoneId = () => { let v = read('lb-tourn-phone', null); if (!v) { v = randomKey(); write('lb-tourn-phone', v); } return v; };

  // ── What this phone knows ──────────────────────────────────────
  async function loadAll() {
    await shelve();
    const rows = await app.store.getAll().catch(() => []), kept = rows.map(r => all.get(r.code) ?? r).filter(r => r.v !== 2 || !isOver(r)), stay = new Set(kept.map(r => r.code));
    // Kept as long as it should be: gone for good
    await Promise.all(rows.filter(r => !stay.has(r.code)).map(r => forget(r)));
    leagues.loaded(kept.filter(r => r.league));
    kept.filter(r => r.v === 2 && !r.draft && !r.league).forEach(r => all.set(r.code, r));
    drafts = kept.filter(r => r.draft);
    return kept.filter(r => !r.league);
  }
  async function forget(rec) {
    if (isSquad(rec)) write(FORGOTTEN, { ...read(FORGOTTEN, {}), [rec.code]: Date.now() });   // or the account would bring it back
    all.delete(rec.code); drafts = drafts.filter(d => d.code !== rec.code);
    if (rec.draft && readDraft()?.id === rec.draft.id) clearDraft();
    await app.store.delete(rec.code).catch(() => {});
  }
  // The setup being worked on lives in localStorage. A copy goes with the tournaments, so it is listed, backed up
  // and still there after a different one is started.
  async function shelve() {
    const d = readDraft();
    if (!d || !(d.name || d.step > 1)) return;
    if (!d.id) { d.id = newId(); saveDraft(d); }
    const code = `draft-${d.id}`, was = await app.store.get(code).catch(() => null);
    if (was && !was.removedAt && JSON.stringify(was.draft) === JSON.stringify(d)) return;
    await app.store.put({ code, v: 2, draft: d, name: d.name, editedAt: Date.now() }).catch(e => console.warn('[tournament] setup not kept', e));
  }
  async function get(code) { if (!all.has(code)) { const r = await app.store.get(code).catch(() => null); if (r?.v === 2 && !r.league) all.set(code, r); } return all.get(code) ?? null; }
  async function keep(rec) { rec.updatedAt = Date.now(); all.set(rec.code, rec); await app.store.put(JSON.parse(JSON.stringify(rec))).catch(e => console.warn('[tournament] not kept', e)); return rec; }
  const blank = code => ({ code, v: 2, me: null, secret: null, live: null, rounds: {}, seenAt: 0 });
  const isOrg = rec => !!rec.secret;
  // Who can approve a round that is all in: the organiser, and in a Club Match both captains and their assistants. The
  // server checks it again. Not a captain who is not shown the scores. Closing a round early is for the organiser.
  const mayClose = rec => isOrg(rec) || !!(rec.cap && isClub(rec.live?.t) && !rec.gone && !isHidden(rec) && !rec.live.hidden);
  const inIt = rec => !!(rec.me || rec.secret || rec.cap);   // playing, organising or a Ryder Cup captain
  // Can this round's scores still be changed?
  const editable = (t, r) => !!r && t.status !== 'finished' && (!roundClosed(r) || t.settings.lock === 'finished');

  // Fetch the latest. Offline keeps what was last seen and says so.
  async function refresh(code) {
    const rec = (await get(code)) ?? blank(code), asked = Date.now();
    try {
      const got = await latest(rec);
      // News that came while this was on its way is newer than it
      if (got.rev != null && got.rev < rec.rev && rec.revAt > asked) return rec;
      take(rec, got);
    } catch (e) {
      if (e.code !== 'offline' || !rec.live) throw e;
      rec.stale = true;
    }
    return rec;
  }
  // The organiser deleted it for everyone. Marked with the server's time, so an old copy is never taken for news.
  async function markDeleted(rec, at) {
    if (rec.deletedAt || !rec.live || !(at > (rec.live.t.restoredAt ?? 0))) return !!rec.deletedAt;
    rec.deletedAt = at; delete rec.gone;
    if (pop?.code === rec.code) closePop();
    if (inIt(rec) || rec.watch || rec.removedAt) { await keep(rec); app.changed(); }
    if (app.homeOn()) paintHome();
    if (view?.code === rec.code && isShown()) pastPage(rec);
    paint();
    return true;
  }
  // Deleted on the server by the admin. rec.gone keeps it out of the way and stops the checks for news. A finished one
  // stays as it was: this phone has the result. A new one gets five minutes, as the server can take a moment to know it.
  const DOWN = 'This tournament has been taken down';
  const isDown = rec => !!rec.live && rec.live.t.status !== 'finished' && Date.now() - (rec.live.t.createdAt ?? 0) > 5 * 60e3;
  async function latest(rec) {
    try {
      const ask = () => api(`/${rec.code}`, 'GET', null, isSquad(rec) ? rec.secret : null, { rec }), first = await ask();
      if (first.league && !first.t) throw new ApiError('That code is a league', 'league', 200, first);
      if (first.invite) throw new ApiError('That code is an invite', 'invite', 200, first.invite);
      if (!first.view || isSquad(rec) || !(rec.secret || rec.cap || rec.seat)) return first;
      rec.squads = true;   // now that it is known what kind this is, ask as who we are
      return await ask();
    } catch (e) {
      if (e.code === 'deleted') await markDeleted(rec, e.data.at);
      if (e.code === 'not_found' && isDown(rec)) { e.message = DOWN; if (!rec.gone) await takenDown(rec); }
      throw e;
    }
  }
  async function takenDown(rec) {
    rec.gone = true;
    if (inIt(rec) || rec.watch) await keep(rec);
    if (app.homeOn()) paintHome();
    if (view?.code === rec.code && isShown()) home(rec);
  }
  function take(rec, live) {
    if (rec.deletedAt) {
      // Only a restored tournament is newer than the deletion. Anything else is an old copy.
      if (!((live.t.restoredAt ?? 0) > rec.deletedAt)) return rec;
      delete rec.deletedAt; setTimeout(flush, 0);
    }
    rec.live = live; rec.seenAt = Date.now(); rec.stale = false; delete rec.gone;
    if (live.rev != null) { rec.rev = live.rev; rec.revAt = Date.now(); delete live.rev; }
    rec.name = live.t.name; rec.status = live.t.status; rec.squads = !!live.t.cup?.min;
    if (live.view) seated(rec, live);
    // The server can answer with a slightly old copy of this phone's own card
    Object.values(outbox()).filter(o => o.code === rec.code).forEach(o => own(rec, o));
    const two = dualOn(rec);   // with two scorers the server puts the card together, and always has the latest
    Object.entries(rec.rounds).forEach(([n, r]) => { const no = roundNo(n), c = live.scores?.[no]?.[r.group]; if (!two && r.card && editable(live.t, live.t.rounds[no - 1]) && !r.lost && (!c || (c.at ?? 0) < (r.sentAt ?? 0))) { (live.scores[no] ??= {})[r.group] = r.card; } });
    // A round that was closed before this phone finished it is over here too
    Object.entries(rec.rounds).forEach(([n, r]) => { if (r.roundId && !r.done && (slotsOf(rec, n).every(k => rec.rounds[k].out) || !editable(live.t, live.t.rounds[roundNo(n) - 1])) && app.endRound(r.roundId)) slotsOf(rec, n).forEach(k => { if (rec.rounds[k].roundId === r.roundId) rec.rounds[k].done = true; }); if (!two) delete r.dual; });
    // The check has just been switched on. The scorers' places were kept, so this phone takes up its own again, also
    // when it was told it was not the scorer while the check was off.
    if (two) Object.entries(rec.rounds).forEach(([n, r]) => {
      if (!r.roundId || r.dual || (r.lost && !r.lostOff)) return;
      const seats = live.seats?.[roundNo(n)]?.[r.group] ?? {}, side = Object.keys(seats).find(k => seats[k].on && rec.me && seats[k].id === rec.me);
      if (!side) return;
      r.side = side; delete r.lost; delete r.lostOff; delete r.err;
      dual.forget(rec.code, n); setTimeout(() => dual.look(true), 0);
    });
    if (inIt(rec) || rec.watch || rec.removedAt) keep(rec);
    const r = currentRound(live.t);
    if (r && mayClose(rec) && !hiddenNow() && !allIn(rec, r.n)) sawOut.add(`${rec.code}:${r.n}`);
    setTimeout(() => { notice(rec); cup.paintMessage(); cup.paintButton(); lookSoon(); }, 0);
    return rec;
  }
  // The server says who this phone is in a Ryder Cup. An answer to a question asked with older keys says nothing about the new ones.
  function seated(rec, { view: v, asked, t }) {
    const now = asked === keysOf(rec);
    delete rec.live.asked;
    if (v.id) rec.me = v.id;
    if (!now) return;
    if (v.asst && !rec.cap && rec.seat) { rec.cap = { team: v.team, key: rec.seat, asst: true }; rec.capNew = true; }
    if (rec.cap?.key && !v.team) { const k = rec.cap.team, asst = rec.cap.asst ? 'an assistant ' : ''; rec.cap = null; delete rec.capNew; rec.watch ||= !rec.me; if (t.status !== 'finished') { say(`You are no longer ${asst}captain of ${t.cup.teams[k].name}`); setTimeout(() => { if (isShown() && onCaptain() && view?.code === rec.code) home(rec); }, 0); } }
    if (rec.seat && !v.id) { rec.seat = null; rec.me = null; rec.watch = true; }
  }
  const own = (rec, o) => {
    if (!rec.live || !editable(rec.live.t, rec.live.t.rounds[o.round - 1])) return;
    const all = (rec.live.scores ??= {})[o.round] ??= {}, was = all[o.group];
    if (!dualOn(rec)) { all[o.group] = { ...o.card, at: Date.now() }; return; }
    // Holes entered with no signal show here at once. What is already known about the others stays.
    if (was && was.thru >= o.card.thru) return;
    const st = Array.from({ length: o.card.count }, (_, i) => was?.dual?.st[i] ?? '-'), first = o.state.start - 1 - holesOf(rec.live.t.rounds[o.round - 1]).offset;
    o.state.log.forEach((_, j) => { const i = (first + j) % st.length; if (st[i] === '-') st[i] = 'w'; });
    all[o.group] = { ...o.card, at: Date.now(), dual: { ...was?.dual, st: st.join('') } };
  };

  // ── Page frame ─────────────────────────────────────────────────
  let drawn = null;              // what page() was last given, to put it back after a visit to the captain's page
  function page(p) { drawn = p; paintPage(p); cup.paintButton(); paintSeen(); lookSoon(); }
  function paintPage({ key, title, meta = '', course = null, step = 0, stepName = '', pill = '', action = '', lead = '', body, foot = '', nav = false, back, on = {}, segs = {}, wire }) {
    const el = $('screen-tourn'), was = beforeDraw(el), same = shown === key && el.classList.contains('active'), top = shown === key ? el.querySelector('.su-body')?.scrollTop ?? 0 : 0;
    shown = key;
    el.innerHTML = `<header class="app-head su-head"><div class="su-head-row"><button type="button" class="head-back" data-a="back" aria-label="Back">‹</button>
        <div class="head-id"><div class="head-title">${esc(title)}</div><div class="head-meta">${esc(meta)}${course ? ` ${teeTag(app.teeOf(course))}` : ''}</div>${LIVE_PAGE.test(key) ? '<div class="tn-seen" id="tn-seen" hidden></div>' : ''}</div>${action}${pill ? `<span class="live-pill${pill === 'LIVE' || pill === 'FINAL' ? '' : ' is-quiet'}">${pill}</span>` : ''}</div>
        ${step ? stepBar(step, stepName) : ''}${lead}</header>
      <div class="su-body${nav ? ' has-nav' : ''}">${body}</div>${foot}`;
    el.onclick = e => {
      const s = e.target.closest('[data-seg] button');
      if (s) { segs[s.closest('[data-seg]').dataset.seg]?.(s.dataset.v); return; }
      const b = e.target.closest('[data-a]');
      if (!b || b.disabled) return;
      if (b.dataset.a === 'back') back(); else on[b.dataset.a]?.(b.dataset.v, b);
    };
    wire?.(el);
    if (!el.classList.contains('active')) app.showScreen('screen-tourn');
    app.showNav(nav);
    el.querySelector('.su-body').scrollTop = top;
    redrawn(el, was, { same });
  }
  const busyPage = (title, back) => page({ key: 'busy', title, back, nav: true, body: '<p class="su-lead tn-wait">Loading…</p>' });
  const failPage = (title, e, retry, back) => page({ key: 'fail', title, back, nav: true, body: `<div class="empty-card"><b>${e.code === 'offline' ? 'No connection' : 'Couldn’t open this'}</b><p>${esc(e.message)}</p><button type="button" class="btn btn-primary btn-full" data-a="retry">Try again</button></div>`, on: { retry } });
  const say = text => app.toast(text);
  const menuRow = (a, title, text) => `<button type="button" class="su-row" data-a="${a}"><span class="su-id"><b>${title}</b><small>${text}</small></span>${chevron}</button>`;
  const prov = c => (app.provisional(c) ? app.badge : '');
  const badge = (n, on = false) => `<span class="tn-no${on ? ' is-on' : ''}">${n}</span>`;
  const tag = (text, kind = '') => `<em class="tn-tag${kind ? ` is-${kind}` : ''}">${text}</em>`;

  const ctx = {
    app, sheet, closeSheet, page, hub: () => (leagueBack && leagueBack.match === view?.code ? leagueBack.back() : hub()), choose: () => choose(), pickCourse, pickClub, leagues: { tablePart: (...a) => leagues.tablePart(...a), open: () => leagues.choices(), get: code => leagues.choice(code), crest: (code, id) => leagues.crestData(code, id) },
    may: k => may(k), startCup: (draft, asClub) => cup.wizard(draft, asClub), startPlain: seed => startWizard(ctx, { seed }),
    askIndex(name, now, done) {
      sheet({
        title: name, html: `<label class="su-field"><span>Handicap index</span><input id="ti-index" type="text" inputmode="decimal" autocomplete="off" value="${esc(now)}"></label><p class="su-why" data-why id="ti-err"></p>`,
        wire: el => { const x = $('ti-index'), say = () => gate(el, app.parseIndex(x.value) == null ? 'Enter an index up to 54, such as 12.4' : ''); x.addEventListener('input', say); say(); },
        buttons: [{ label: 'Save handicap', main: true, stay: true, run: () => { const v = app.parseIndex($('ti-index').value); if (v == null) return; closeSheet(); done(v); } }, { label: 'Cancel', quiet: true }],
      });
    },
    shots({ settings, round, groups, players, back, title }) {
      page({ key: 'shots', title, meta: round.course.name, course: round.course, back, body: `<p class="su-lead">Actual hole numbers, not stroke index.</p>${groups.filter(g => g.players.length).map(g => `${label(`Group ${g.id.slice(1)}`)}${shotsHtml(app, settings, round, g, players)}`).join('')}` });
    },
    // arts: a Club Match's pictures, { blue, red, sponsor } as data URLs
    // league: { code, fixture } for one of a league's fixtures, { code } for a new one in it, or { fresh, name } for a new season
    toLeague: async x => { await shelve(); clearDraft(); leagues.fixture(x); },
    async create(t, me, second, arts = {}, league = null) {
      const secret = randomKey(), who = app.me();
      if (t.cup) {
        // A server that has not been updated would save this as an ordinary tournament
        const notReady = () => new Error(`The ${cupKind(t)} is not ready on the server yet. Your setup is saved, so try again later.`);
        let got; try { got = await api('/cup'); } catch (e) { throw e.code === 'offline' ? e : notReady(); }
        if (!(got.v >= 2) || (isClub(t) && !got.club)) throw notReady();
      }
      const made = readDraft()?.id, { code } = await api('', 'POST', { ...(t.cup ? cup.asSent(t) : t), organiser: who?.name ?? t.players.find(p => p.id === me)?.name ?? '', organiserHash: await sha256(secret), ...(isClub(t) && league && !may('club') ? { inLeague: league.code ? { code: league.code, secret: leagues.secretOf(league.code) } : { fresh: true } } : {}) }, null, { account: !app.hub || !!t.cup });
      clearDraft();
      if (made) await forget({ code: `draft-${made}` });
      const rec = { ...blank(code), me, secret, name: t.name, status: 'open' };
      // Until the server has answered, show what was just sent
      take(rec, { t: { ...t, code, v: 2, status: 'open', organiser: who?.name ?? '' }, players: t.players.map(p => ({ from: 1, adj: p.hcp, ...p })), joined: me ? [me] : [], scores: {}, claims: {}, picks: {} });
      const noDual = () => { if (t.settings.dual && !dualOn(rec)) sheet({ title: 'The dual-scorer check is off', text: DUAL_OLD, buttons: [{ label: 'OK', main: true }] }); };
      if (t.cup) {
        await claim(rec, { fresh: true });
        if (league) await leagues.made(league, code, t, arts);
        await refresh(code).catch(() => {});
        if (Object.keys(arts).length) await cup.pictures(rec, arts).catch(() => sheet({ title: 'The pictures were not sent', text: 'The match is published without all of its crests. Add them in Organiser controls, under Clubs and sponsor.', buttons: [{ label: 'OK', main: true }] }));
        // Assistants who came with a saved team
        const helpers = isClub(t) ? TEAMS.flatMap(k => t.cup.teams[k].players.filter(id => id !== t.cup.teams[k].captain?.id && t.players.find(p => p.id === id)?.asst).map(id => ({ team: k, id, on: true }))) : [];
        try { for (const x of helpers) take(rec, (await api(`/${code}/assist`, 'POST', x, secret, { rec })).live); } catch { sheet({ title: 'The assistant captains were not all set', text: 'The match is published. Choose them in Organiser controls, under Assistant captains.', buttons: [{ label: 'OK', main: true }] }); }
        setTimeout(noDual, 300);
        cup.captains(rec, { fresh: true });
        if (second) secondOrganiser(rec);
        return;
      }
      if (me) api(`/${code}/join`, 'POST', { id: me }).catch(() => {});
      published(code, { fresh: true }).then(noDual);
      if (second) secondOrganiser(rec);
    },
  };

  function pickCourse(done) {
    const home = app.homeCourse()?.id, from = view;
    let q = '';
    const draw = () => page({
      key: 'course', title: 'Choose a course', back: () => done(null, true),
      body: `<div id="tc-list"></div>
        <button type="button" class="su-add" data-a="add">Add a course</button>
        <button type="button" class="tn-link" data-a="ask">Can’t find it? Request a course</button>`,
      on: { ask: () => app.requestCourse(), add: () => app.addCourse(id => { const c = app.courses().find(x => x.id === id); if (c) done(c); else draw(); }) },
      wire: el => app.courseList(el.querySelector('#tc-list'), {
        courses: app.courses, q, onQ: v => { q = v; }, row: (c, _, miles) => courseRow(c, miles, prov(c)), pins: () => ({ home, recent: app.recents?.().courses }), pick: c => app.checkFirst(c, () => done(c)),
      }),
    });
    view = from; draw();
  }

  /**
   * A club, from the same list as a course. clubs: [{ title, list: [{ name, short?, colour? }] }] goes above it, such as the
   * clubs of a league. done({ name, short?, colour?, course? }), with course the id of the one it was picked by.
   */
  function pickClub({ title, meta = '', clubs = [], back, done }) {
    const all = clubsFrom(app.courses()), home = clubNameOf(app.homeCourse()?.name).toLowerCase(), groups = clubs.filter(g => g.list.length);
    const type = () => sheet({
      title: 'Type a name', text: 'For a club that is not in the list, or a side such as Windlesham Ladies.', html: '<label class="su-field"><span>Club name</span><input id="tc-name" type="text" maxlength="24" autocapitalize="words" autocomplete="off"></label><p class="su-why" data-why></p>',
      wire: el => { const i = $('tc-name'), why = () => gate(el, i.value.trim() ? '' : 'Type the club’s name'); i.addEventListener('input', why); why(); },
      buttons: [{ label: 'Use this name', main: true, stay: true, run: () => { const name = $('tc-name').value.trim(); if (!name) return; closeSheet(); done({ name }); } }, { label: 'Cancel', quiet: true }],
    });
    page({
      key: 'pickclub', title, meta, back,
      body: `${groups.map((g, n) => `${label(esc(g.title))}<div class="su-card su-last">${g.list.map((c, i) => `<button type="button" class="su-row" data-a="given" data-v="${n}:${i}"><i class="lg-dot" style="background:${esc(c.colour ?? '#525c66')}" aria-hidden="true"></i><span class="su-id"><b>${esc(c.name)}</b></span>${chevron}</button>`).join('')}</div>`).join('')}
        ${groups.length ? label('Every club') : ''}<div id="tc-list"></div><button type="button" class="su-add" data-a="type">Type a name instead</button><button type="button" class="tn-link" data-a="ask">Can’t find it? Request a course</button>`,
      on: { ask: () => app.requestCourse(), type, given: v => { const [n, i] = v.split(':').map(Number); done({ ...groups[n].list[i] }); } },
      wire: el => app.courseList(el.querySelector('#tc-list'), { courses: () => all, row: (c, _, miles) => courseRow(c, miles, ''), pins: () => ({ home: all.find(c => clubNameOf(c.name).toLowerCase() === home)?.id ?? null, recent: [] }), pick: c => done({ name: clubNameOf(c.name), course: c.id }) }),
    });
  }

  // ================================================================
  // THE LIST
  // ================================================================
  const tabs = () => `<div class="th-tabs">${seg('tab', [['now', 'Current'], ['past', 'History']], tab)}</div>`, tabSegs = { tab: v => hub(v) };
  // ── What this player may start ─────────────────────────────────
  // Given to a player's account in Course Admin. The server refuses the rest, so this only decides what is shown. The last
  // answer is kept for when there is no signal. A golf club's own pages go by its staff's permissions instead, and a
  // society's by what the society may start as well (app.allowed).
  const KINDS = { tournament: ['Tournament', 'a tournament'], ryder: ['Ryder Cup', 'a Ryder Cup'], club: ['Club Match', 'a Club Match'], league: ['League', 'a league'] }, ACCESS = 'lb-access';
  let access = read(ACCESS, null);
  const may = k => (app.hub ? app.allowed?.(k) ?? true : access?.on === false || !!access?.may?.includes(k));
  /** Asks the server. True when the answer is not what was shown. */
  async function lookAccess() {
    if (app.hub) return false;
    let now;
    try { const { on, may: list } = await api('/access', 'GET', null, null, { account: true }); now = { on, may: list }; } catch (e) { if (e.status !== 404) return false; now = { on: false, may: [] }; }   // 404: a server from before this
    const was = JSON.stringify(access); access = now; write(ACCESS, now);
    return was !== JSON.stringify(now);
  }
  // Whoever runs a league can set up its matches, whatever else they may start
  const runs = code => leagues.choices().some(l => l.code === code);
  const mayMake = (kind, { league = null, part = null } = {}) => may(kind) || (kind === 'club' && (league?.code ? runs(league.code) : league?.fresh ? may('league') : part === 'league' && (may('league') || leagues.choices().length > 0)));
  const mayCopy = rec => may('club') || !!(rec.live?.league && leagues.spot(rec.live.league.code, rec.code));
  const madeKind = d => (d?.kind !== 'cup' ? 'tournament' : d.cup?.club ? 'club' : 'ryder');
  const noAccess = kind => sheet({ title: `You can’t start ${KINDS[kind][1]}`, text: 'Ask Leaderboard to switch it on for you. Anything you have already set up is kept.', buttons: [{ label: 'OK', main: true }] });
  function startWizard(c, x = {}) {
    const d = x.resume ? readDraft() : null, kind = d ? madeKind(d) : x.kind === 'cup' ? 'ryder' : x.kind ?? 'tournament';
    if (mayMake(kind, d ?? x.seed)) { openWizard(c, x); return; }
    if (shown !== 'hub' && shown !== 'choose') hub();
    noAccess(kind);
  }

  async function hub(to = tab) {
    if (app.hub) { view = null; backTo = leagueBack = null; dress(null); app.hub(to); return; }   // Club Admin has its own list (club-comps.js)
    tab = to; view = null; backTo = leagueBack = null; dress(null);
    const rows = await loadAll(), own = await teamsOf(app), older = rows.filter(r => r.v !== 2), draft = readDraft();
    if (tab !== to) return;   // the other tab was tapped meanwhile
    if (tab === 'past') { past(older); return; }
    lookMine();
    const mine = () => [...all.values()].filter(r => r.live && !isHidden(r) && (inIt(r) || r.watch)).sort((a, b) => (b.live.t.createdAt ?? b.seenAt) - (a.live.t.createdAt ?? a.seenAt));
    // Only what is open or still to be played. Everything else is in History.
    const begun = r => r.live.t.rounds.some(x => roundStarted(r.live, x)), firstDay = r => currentRound(r.live.t)?.date ?? r.live.t.starts ?? '9999';
    const part = (name, list) => (list.length ? `${label(name)}<div class="su-card">${list.map(row).join('')}</div>` : '');
    const row = r => {
      const t = r.live.t, now = currentRound(t), n = now?.n ?? t.rounds.length, live = Object.values(r.live.scores?.[n] ?? {}).some(c => c.thru > 0), side = isCup(t) ? r.live.view?.sees ?? teamOf(t, r.me) : null, day = now?.date ?? (n === 1 ? t.starts : null);
      const who = isOrg(r) ? 'You are the organiser' : r.cap ? `You are ${r.cap.asst ? 'an assistant captain' : 'a captain'}` : r.me ? (side ? `You are in ${esc(t.cup.teams[side].name)}` : 'You are playing') : 'Watching';
      return `<button type="button" class="su-row" data-a="open" data-v="${r.code}"><span class="su-id"><b>${esc(t.name)}</b><small>${[day ? dayText(day) : '', t.rounds.length > 1 ? `Round ${n} of ${t.rounds.length}` : '', playersOf(r)].filter(Boolean).join(', ')}<br>${who}</small></span>${mayClose(r) && allIn(r, n) ? tag('Ready to approve', 'lime') : live ? tag('LIVE', 'lime') : chevron}</button>`;
    };
    const draw = () => {
      const can = Object.keys(KINDS).filter(may).map(k => KINDS[k][0]), teams = may('club') || may('ryder') || own.length || mine().some(r => r.cap);   // saved teams are a captain's
      const on = mine().filter(r => r.status !== 'finished' && !r.gone), lgs = leagues.listed(), unsent = drafts.filter(d => !d.removedAt).sort((a, b) => b.editedAt - a.editedAt);
      page({
        key: 'hub', title: 'Tournaments and Competitions', meta: 'Play, captain, organise and follow', nav: true, back: () => app.goHome(),
        segs: tabSegs,
        body: `${tabs()}${cup.banners()}${can.length ? `<button type="button" class="tn-big is-lime" data-a="new"><span class="su-id"><b>Start new</b><small>${can.length > 1 ? `${can.slice(0, -1).join(', ')} or ${can.at(-1)}` : can[0]}</small></span>${chevron}</button>` : ''}
          <button type="button" class="tn-big" data-a="join"><span class="su-id"><b>Join a tournament</b><small>Enter a code, scan a QR or open a link</small></span>${chevron}</button>
          ${!teams ? '' : `<button type="button" class="tn-big" data-a="team"><span class="su-id"><b>My teams</b><small>${esc(own.slice(0, 3).map(nameOf).join(', '))}${own.length > 3 ? ` and ${own.length - 3} more` : ''}${own.length ? '' : 'Save the players you choose from as captain'}</small></span>${chevron}</button>`}
          ${unsent.length ? `${label('Not published yet')}<div class="su-card">${unsent.map(d => `<div class="su-row"><button type="button" class="tn-open su-id" data-a="draft" data-v="${d.code}"><b>${esc(d.name || 'New tournament')}</b><small>${['Carry on setting it up', countdown(d)].filter(Boolean).join('. ')}</small></button><button type="button" class="su-pill" data-a="bin" data-v="${d.code}" aria-label="Remove ${esc(d.name || 'New tournament')}">Remove</button></div>`).join('')}</div>` : ''}
          ${part('On now', on.filter(begun))}${part('To be played', on.filter(r => !begun(r)).sort((a, b) => firstDay(a).localeCompare(firstDay(b))))}
          ${lgs}
          ${on.length || unsent.length || lgs ? '' : `<p class="su-lead su-gap">Nothing open at the moment. ${can.length ? 'Matches you set up or are added to' : 'Tournaments and matches you are in'} show here, and finished ones are in History.</p>`}
          <button type="button" class="tn-link" data-a="rules">How tournaments work</button>`,
        on: {
          new: () => { if (draft?.name && mayMake(madeKind(draft), draft)) askDraft(); else choose(); }, draft: v => carryDraft(v), join: () => join(),
          ...leagues.listOn(draw), team: () => teamsPage(ctx, () => hub()), capt: v => enterCaptain(all.get(v)), bin: v => leave(drafts.find(d => d.code === v)), open: v => open(v), older: v => app.older.open(v), rules: () => openRules(TOURNEY_RULES),
        },
      });
    };
    const askDraft = () => sheet({ title: `Finish setting up ${draft.name}?`, text: 'It is saved as far as you got. If you start a different one, this one stays on your list.', buttons: [{ label: 'Carry on', main: true, run: () => startWizard(ctx, { resume: true }) }, { label: 'Start a different one', run: () => { clearDraft(); choose(); } }, { label: 'Cancel', quiet: true }] });
    draw();
    lookAccess().then(news => news && shown === 'hub' && isShown() && draw());
    const live = mine().filter(r => r.status !== 'finished').sort((a, b) => !!a.gone - !!b.gone).slice(0, 6);
    if (live.length) { await Promise.allSettled(live.map(r => refresh(r.code))); if (shown === 'hub' && isShown()) draw(); }
    lookAgain(() => shown === 'hub' && isShown() && draw());
    // The leagues their own matches are in, and news of those that are open
    leagues.lookAll([...new Set([...all.values()].filter(r => r.live?.league && inIt(r) && !isHidden(r) && !r.gone).map(r => r.live.league.code))], () => shown === 'hub' && isShown() && draw());
  }

  // ── History: everything set up or joined, and the removed ones ─
  const STATUS = { draft: ['Draft', 'amber'], live: ['Live', 'lime'], open: ['Not started', ''], finished: ['Finished', ''], removed: ['Removed', 'grey'] };
  const statusTag = rec => tag(...STATUS[statusOf(rec)]);
  const dateText = at => (at ? new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const whoRemoved = rec => (rec.deletedAt ? (isOrg(rec) ? 'Deleted for everyone' : 'Deleted by the organiser') : rec.gone ? 'Taken down' : '');
  const formatOf = t => (isCup(t) ? cupKind(t) : gameName(t.settings) || 'Game not chosen');
  // Back from the first page and then the same one again carries on. Anything else is kept in the list and a new one started.
  const begin = async (kind, seed = {}) => { const d = readDraft(), was = d && (d.kind !== 'cup' ? null : d.cup.club ? 'club' : 'cup'); if (d && was === kind && (!seed.part || d.part === seed.part)) { startWizard(ctx, { resume: true }); return; } await shelve(); clearDraft(); startWizard(ctx, { kind, seed }); };
  const leagueList = () => leagues.listPage(() => choose(), () => begin('club', { part: 'league' }));
  // ── What kind of thing to start ────────────────────────────────
  function choose() {
    view = null; dress(null);
    const card = (a, title, text) => `<button type="button" class="tn-big" data-a="${a}"><span class="su-id"><b>${title}</b><small>${text}</small></span>${chevron}</button>`;
    page({
      key: 'choose', title: 'Choose format', meta: 'Tournaments and Competitions', nav: true, back: () => hub(),
      body: `${!may('tournament') ? '' : card('plain', 'Tournament', 'Several groups, one leaderboard. Stableford, Stroke Play, pairs and teams')}
        ${!may('ryder') ? '' : card('ryder', 'Ryder Cup', 'Blue v Red, captains, blind picks')}
        ${!may('club') ? '' : `<div class="tn-big club-new"><span class="su-id"><b>Club Match ${tag('New', 'lime')}</b><small>Two clubs with their colours and crests, handicap lists, captains, blind picks and a live board. One-off or part of a league</small></span><button type="button" class="su-next" data-a="club">Set up club match</button></div>`}
        ${!may('league') ? '' : card('league', `League ${tag('New', 'lime')}`, 'Your leagues, with their results, player stats and next matches')}`,
      on: { plain: () => begin(null), ryder: () => begin('cup'), club: () => begin('club'), league: () => leagueList() },
    });
  }
  // Someone in a Ryder Cup only sees their own team, so a count would be wrong
  const playersOf = r => (isSquad(r) && !isOrg(r) ? cupKind(r.live.t) : plural(r.live.players.length, 'player'));
  function past(older) {
    let q = '';
    const mine = () => [...[...all.values()].filter(r => r.live && (inIt(r) || r.watch || r.removedAt)), ...drafts];
    const row = r => {
      const t = r.draft ?? r.live.t, n = r.draft?.players.length, name = esc(r.name || t.name || 'New tournament'), left = [whoRemoved(r), countdown(r)].filter(Boolean).join('<br>');
      const words = `<b>${name}</b><span class="th-line">${statusTag(r)}<small>${dateText(dayOf(r))}</small></span><small>${esc(formatOf(t))}, ${plural(t.rounds.length, 'round')}, ${r.draft ? plural(n, 'player') : playersOf(r)}</small>${left ? `<small class="th-left">${left}</small>` : ''}`;
      return canRestore(r) ? `<div class="su-row"><button type="button" class="tn-open su-id" data-a="past" data-v="${r.code}">${words}</button><button type="button" class="su-pill" data-a="restore" data-v="${r.code}" aria-label="Restore ${name}">Restore</button></div>`
        : `<button type="button" class="su-row" data-a="past" data-v="${r.code}"><span class="su-id">${words}</span>${chevron}</button>`;
    };
    const rows = () => {
      const got = historyList(mine(), q), old = older.filter(r => String(r.name ?? r.code).toLowerCase().includes(q.trim().toLowerCase()));
      return `${got.length ? `<div class="su-card">${got.map(row).join('')}</div>` : ''}${old.length ? `${label('From before this version')}<div class="su-card">${old.map(r => `<button type="button" class="su-row" data-a="older" data-v="${esc(r.code)}"><span class="su-id"><b>${esc(r.name ?? r.code)}</b><small>Opens the way it used to</small></span>${chevron}</button>`).join('')}</div>` : ''}${got.length + old.length ? '' : '<p class="su-lead">No tournament with that name.</p>'}`;
    };
    const draw = () => {
      const n = mine().length + older.length, note = `Tournaments you remove will appear here for ${KEEP_REMOVED} days.`;
      page({
        key: 'past', title: 'Tournaments and Competitions', meta: 'Every one you set up or joined', nav: true, back: () => app.goHome(), segs: tabSegs,
        body: `${tabs()}${leagues.past()}${!n && leagues.past() ? '' : !n ? `<div class="empty-card"><b>Nothing here yet</b><p>${note}</p><p>Every tournament you set up or join is listed here too, with its result.</p></div>`
          : `${n > 6 || q ? `<label class="su-field"><input type="search" id="th-q" placeholder="Search by name" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Search tournaments" value="${esc(q)}"></label>` : ''}<div id="th-list">${rows()}</div>
            ${mine().some(isHidden) ? '' : `<p class="su-lead su-gap">${note}</p>`}`}`,
        on: { ...leagues.listOn(draw), past: v => { const d = drafts.find(x => x.code === v); if (d) draftPage(d); else open(v); }, older: v => app.older.open(v), restore: (v, b) => restore(all.get(v) ?? drafts.find(d => d.code === v), b) },
        wire: el => el.querySelector('#th-q')?.addEventListener('input', e => { q = e.target.value; el.querySelector('#th-list').innerHTML = rows(); }),
      });
    };
    draw();
    lookAgain(() => shown === 'past' && isShown() && document.activeElement?.id !== 'th-q' && draw(), true);
  }
  // Has the organiser deleted one of these, or brought one back? Each is asked about once every few minutes at most.
  const looked = new Map();
  async function lookAgain(then, every = false) {
    const due = [...all.values()].filter(r => r.live && !r.gone && (every ? inIt(r) || r.watch || r.removedAt : r.deletedAt && !r.removedAt) && Date.now() - Math.max(looked.get(r.code) ?? 0, r.deletedAt ? 0 : r.seenAt) > 60e3).sort((a, b) => (looked.get(a.code) ?? 0) - (looked.get(b.code) ?? 0) || isHidden(b) - isHidden(a)).slice(0, 8);
    if (!due.length || !navigator.onLine) return;
    due.forEach(r => looked.set(r.code, Date.now()));
    await Promise.allSettled(due.map(r => refresh(r.code)));
    then();
  }

  const removeText = `You can restore it from Tournaments > History for ${KEEP_REMOVED} days.`;
  // Off this phone's list. Nothing is lost: the record keeps everything and says when it was removed.
  function leave(rec) {
    const name = rec.name || 'this setup';
    sheet({ title: `Remove ${name} from this device?`, text: removeText, buttons: [{ label: 'Remove', danger: true, run: async () => {
      rec.removedAt = Date.now();
      if (rec.draft) { if (readDraft()?.id === rec.draft.id) clearDraft(); await app.store.put(rec).catch(() => {}); } else await keep(rec);
      app.changed(); await hub('now'); say('Removed. It is in History');
    } }, { label: 'Cancel', quiet: true }] });
  }
  // For everyone, by an organiser
  function wipe(rec) {
    const n = rec.live.players.length;
    sheet({ title: `Delete ${rec.name} for everyone?`, text: `${n > 1 ? `All ${n} players lose it` : 'Everyone loses it'}: the groups, the scores and the leaderboard. Players can’t bring it back. An organiser can restore it from Tournaments > History for ${KEEP_REMOVED} days, then it is gone for good.`, buttons: [{ label: 'Delete for everyone', danger: true, run: () => run(null, '', async () => {
      let at;
      try { at = (await api(`/${rec.code}`, 'DELETE', null, rec.secret)).deletedAt; } catch (e) { if (e.code === 'server_old') e.message = 'Deleting for everyone is not ready on the server yet. Try again later.'; throw e; }
      if (pop?.code === rec.code) closePop();
      rec.deletedAt = at; await keep(rec);
      app.changed(); await hub('now'); say('Deleted for everyone');
    }) }, { label: 'Cancel', quiet: true }] });
  }
  async function restore(rec, btn) {
    if (!rec || !canRestore(rec)) return;
    if (rec.draft) { delete rec.removedAt; rec.editedAt = Date.now(); await app.store.put(rec).catch(() => {}); }
    else if (rec.deletedAt) {
      const ok = await run(btn, 'Restoring…', async () => {
        let live;
        try { live = await api(`/${rec.code}/restore`, 'POST', {}, rec.secret); } catch (e) { if (e.code === 'not_found') e.message = 'It has been wiped, so it can’t be restored.'; throw e; }
        take(rec, live); if (isSquad(rec)) await refresh(rec.code); return true;
      });
      if (!ok) return;
    } else {
      if (btn) { btn.disabled = true; btn.textContent = 'Restoring…'; }
      // The organiser may have deleted it since. With no signal it comes back as it was, and the next check settles it.
      await Promise.race([refresh(rec.code).catch(() => {}), new Promise(r => setTimeout(r, 2500))]);
      if (rec.deletedAt) { await hub('past'); say('The organiser has deleted this tournament'); return; }
    }
    if (!rec.draft) await wanted(rec);
    app.changed(); await hub('now'); say('Tournament restored'); flush();
  }
  async function wanted(rec) { if (rec.removedAt) looked.delete(rec.code); delete rec.removedAt; rec.backAt = Date.now(); await keep(rec); }
  function forgetNow(rec) {
    sheet({ title: `Delete ${rec.name || 'this setup'} for good?`, text: 'It goes from History now, and you won’t be able to restore it.', buttons: [{ label: 'Delete for good', danger: true, run: async () => { await forget(rec); app.changed(); await hub('past'); say('Deleted for good'); } }, { label: 'Cancel', quiet: true }] });
  }

  function carryDraft(code) {
    const rec = drafts.find(d => d.code === code);
    if (!rec) { hub(); return; }
    saveDraft(rec.draft); startWizard(ctx, { resume: true });
  }
  // What was set up: format, rounds, who is playing and in which group or team
  function setupHtml(t, players) {
    const name = firstNames(players), fact = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`, line = (head, ids) => `<div class="su-row"><span class="su-id"><b>${head}</b><small>${esc(ids.map(name).join(', ')) || 'Nobody yet'}</small></span></div>`;
    const r = t.rounds.find(x => x.groups?.length), groups = (r?.groups ?? []).filter(g => g.players.length);
    return `<dl class="su-card su-gap tn-facts">${fact('Format', esc(formatOf(t)))}${t.rounds.map((x, i) => fact(`Round ${i + 1}`, `${isCup(t) ? `${cupGame(x.game).title}<br>` : ''}${esc(x.course?.name ?? 'Course to be picked')}${x.date ? `, ${dayText(x.date)}` : ''}`)).join('')}${fact('Players', players.length)}</dl>
      ${isCup(t) ? `${label('Teams')}<div class="su-card">${['blue', 'red'].map(k => line(esc(t.cup.teams[k].name), t.cup.teams[k].players)).join('')}</div>`
        : groups.length ? `${label(`Round ${t.rounds.indexOf(r) + 1} groups`)}<div class="su-card">${groups.map(g => line(`Group ${g.id.slice(1)}`, g.players)).join('')}</div>` : players.length ? `${label('Players')}<p class="su-lead">${esc(players.map(p => p.name).join(', '))}</p>` : ''}`;
  }
  const pastTop = rec => `<div class="th-line th-top">${statusTag(rec)}<small>${[whoRemoved(rec), countdown(rec)].filter(Boolean).join('. ')}</small></div>`;
  function draftPage(rec) {
    view = null;
    const d = rec.draft, cupT = d.kind === 'cup', t = { settings: d.settings, cup: cupT ? d.cup : null, rounds: d.rounds.map((r, i) => (i || cupT ? r : { ...r, groups: d.groups ?? [] })) };
    page({
      key: rec.code, title: d.name || 'New tournament', meta: 'Setup, never published', nav: true, back: () => hub(),
      body: `${pastTop(rec)}${setupHtml(t, d.players)}${rec.removedAt ? '<button type="button" class="tn-dark" data-a="restore">Restore</button><button type="button" class="tn-link" data-a="forget">Delete now</button>'
        : '<button type="button" class="tn-dark" data-a="carry">Carry on setting it up</button><button type="button" class="tn-link" data-a="leave">Remove from this device</button>'}`,
      on: { restore: (_, b) => restore(rec, b), forget: () => forgetNow(rec), carry: () => carryDraft(rec.code), leave: () => leave(rec) },
    });
  }
  // A tournament that was removed or deleted. Players see nothing of one the organiser deleted.
  function pastPage(rec) {
    view = { code: rec.code, draw: () => home(all.get(rec.code) ?? rec) };
    const { t, players } = rec.live, can = canRestore(rec), cupT = isCup(t), begun = t.rounds.some(r => roundStarted(rec.live, r)), s = can && begun && !cupT ? standings(rec.live) : null;
    page({
      key: `past-${rec.code}`, title: rec.name, meta: t.status === 'finished' ? 'Finished' : begun ? `Round ${currentRound(t)?.n ?? t.rounds.length} of ${t.rounds.length}` : 'Not started', nav: true, back: () => hub(),
      body: `${pastTop(rec)}${!can ? '<div class="empty-card"><b>The organiser deleted this tournament</b><p>Only the organiser can bring it back. Any rounds you scored on this phone are still in your History.</p></div>'
        : `<button type="button" class="tn-dark tn-first" data-a="restore">${rec.deletedAt ? 'Restore for everyone' : 'Restore'}</button>${rec.deletedAt ? '<p class="su-lead su-gap">It comes back for every player, with the same code.</p>' : ''}
          ${cupT && begun ? cup.top(rec) : ''}${s ? `${label(t.status === 'finished' ? 'Final leaderboard' : 'Leaderboard so far')}${s.rows.map(r => rowHtml(rec, s, r, { sub: esc(r.sub ?? '') })).join('')}` : ''}
          ${begun ? `<button type="button" class="su-second tn-wide" data-a="board">${cupT ? 'See every match' : 'Hole by hole'}</button>` : ''}
          ${setupHtml(t, players)}`}
        <button type="button" class="tn-link" data-a="forget">Delete now</button>`,
      on: { restore: (_, b) => restore(rec, b), forget: () => forgetNow(rec), board: () => board(rec, { from: null }), who: v => player(rec, v, () => pastPage(rec)) },
    });
  }
  const isShown = () => $('screen-tourn').classList.contains('active') && !$('setup-sheet').classList.contains('open');
  const winners = rec => { if (isCup(rec.live.t)) return cup.winner(rec); const top = standings(rec.live).rows.filter(r => r.pos === 1); return top.length ? list(top.map(r => (top.length > 1 ? rowName(rec.live.players)(r) : r.name))) : ''; };

  // ================================================================
  // JOINING
  // ================================================================
  function join(code = '', problem = '') {
    view = null;
    page({
      key: 'join', title: 'Join a tournament', meta: 'Use the code from the organiser', nav: true, back: hub,
      body: `<button type="button" class="su-second tn-wide tn-scan-btn" data-a="scan">Scan QR code</button><div class="su-vs">or</div>
        <label class="su-field"><span>Tournament or league code</span><input id="tj-code" class="tn-code-in" type="text" maxlength="7" autocapitalize="characters" autocomplete="off" spellcheck="false" value="${esc(code)}"></label>
        <button type="button" class="tn-dark" data-a="find">Find tournament</button>
        <p class="su-lead tn-mid">Got a link? Just open it and you will come straight here.</p>
        ${problem ? `<div class="su-note is-red" role="alert"><b>${problem === 'bad' ? 'That code did not work' : 'Couldn’t look that up'}</b><span>${problem === 'bad' ? 'Check the six characters, or ask the organiser for a new one.' : esc(problem)}</span></div>` : ''}`,
      on: {
        find: () => find($('tj-code').value),
        scan: () => app.scan(),
      },
      wire: el => {
        const i = el.querySelector('#tj-code');
        i.addEventListener('input', () => { i.value = i.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); });
        i.addEventListener('keydown', e => { if (e.key === 'Enter') find(i.value); });
      },
    });
  }
  async function find(raw, { auto = false } = {}) {
    const code = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 6) { join(code, 'bad'); return; }
    busyPage('Join a tournament', () => join(code));
    try {
      const rec = await refresh(code);
      if (rec.removedAt) { await wanted(rec); app.changed(); say('Tournament restored'); }
      if (rec.me && rec.live.players.some(p => p.id === rec.me)) { open(code); return; }
      check(rec);
    } catch (e) {
      if (e.code === 'invite') { await invited({ ...e.data, link: code }, { auto }); return; }
      if (e.code === 'league') { await leagues.arrived(code, e.data); return; }
      if (e.code === 'not_found' && await app.older.find(code)) { app.older.open(code, true); return; }
      join(code, e.code === 'not_found' ? 'bad' : e.message);
    }
  }
  // Is there a tournament with this code? When the server can't say, find() explains why.
  const exists = code => refresh(code).then(() => true, e => (e.code === 'not_found' ? app.older.find(code) : true));
  // A link was opened. A second organiser's link also carries the organiser key.
  async function arrive({ code, secret, captain, auto }) {
    if (captain) {
      try {
        const { team } = await api(`/${code}/captain`, 'POST', { key: captain }), rec = (await get(code)) ?? blank(code);
        rec.cap = { team, key: captain }; delete rec.removedAt; all.set(code, rec);
        await refresh(code);
        say(`You are captain of ${rec.live.t.cup.teams[team].name}`);
        // A playing captain is matched to their own name; the rest just see the tournament
        const who = rec.live.t.cup.teams[team].captain?.id, mine = app.me();
        if (!rec.me && who && mine && same(rec.live.players.find(p => p.id === who)?.name) === same(mine.name)) { rec.me = who; api(`/${code}/join`, 'POST', { id: who }).catch(() => {}); await keep(rec); }
        open(code, { quiet: true }); return;
      } catch (e) { if (e.code === 'not_captain') { sheet({ title: 'This captain link has stopped working', text: e.message, buttons: [{ label: 'OK', main: true }] }); find(code); return; } join(code, e.code === 'not_found' ? 'bad' : e.message); return; }
    }
    if (secret) {
      try {
        if ((await api(`/${code}/organiser`, 'GET', null, secret)).league) { await leagues.arrived(code, null, secret); return; }
        const rec = (await get(code)) ?? blank(code);
        rec.secret = secret; delete rec.removedAt; all.set(code, rec);
        await refresh(code);
        if (!rec.me) { say('You are now an organiser'); check(rec); return; }
        open(code); return;
      } catch (e) { if (e.code !== 'not_organiser') { join(code, e.code === 'not_found' ? 'bad' : e.message); return; } }
    }
    find(code, { auto });
  }

  // ── Ryder Cup invites: a captain's own, or a team's ────────────
  const stopped = (title, text) => { join(); sheet({ title, text, buttons: [{ label: 'OK', main: true }] }); };
  async function invited(inv, { auto = false } = {}) {
    const rec = await get(inv.code), x = `${inv.teamName} in ${inv.name}`, live = rec?.live && !isHidden(rec);
    if (inv.finished) { stopped('This tournament has finished', `${inv.name} is over, so nobody can join it now.`); return; }
    if (inv.role === 'captain') {
      if (live && rec.cap?.team === inv.team && !rec.cap.asst) { cup.captain(rec); return; }
      if (live && rec.cap && !rec.cap.asst) { stopped(`You already captain ${rec.live.t.cup.teams[rec.cap.team].name}`, 'Nobody can be captain of both teams.'); return; }
      // Opening your own invite to look at it must not make you the captain
      if (live && isOrg(rec) && !inv.spent) { cup.captains(rec); sheet({ title: `This is ${inv.captain || 'the captain'}’s invite`, text: 'Send it to them. It works once, for the first person to open it.', buttons: [{ label: 'OK', main: true }] }); return; }
      if (inv.spent) { stopped('This captain’s invite has been used', 'It works once. Ask the organiser for a new one.'); return; }
      await accept(inv); return;
    }
    if (live && rec.seat && rec.live.view?.id && rec.live.view.sees === inv.team) { open(inv.code); return; }
    if (inv.locked) { stopped('Recruiting is closed', `The organiser has closed recruiting for ${x}. Ask them to let you in.`); return; }
    // Places the captain made for people who were not in Leaderboard. One with this player's name is chosen already.
    const waiting = inv.waiting ?? [], low = s => String(s ?? '').trim().toLowerCase(), same = () => waiting.find(p => low(p.name) === low(app.me()?.name));
    if (auto && (!waiting.length || same())) { await accept(inv, { claim: same()?.id }); return; }
    let pick = same()?.id ?? '', cdh = '';
    const draw = () => {
      const mine = app.me();
      view = null;
      page({
        key: 'recruit', title: `Join ${inv.teamName}`, meta: inv.name, back: hub,
        body: `<div class="cap-hero is-${inv.team}"${/^#[0-9a-f]{6}$/.test(inv.colour ?? '') ? ` style="background:${inv.colour}"` : ''}>${inv.crest ? picture(`${app.workerUrl}/t/${inv.code}/art/${inv.team}/${encodeURIComponent(inv.crest)}`, 'is-big') : ''}<h2>${esc(inv.captain || inv.organiser || 'Your captain')} wants you in ${esc(inv.teamName)}</h2><p>${esc(inv.name)}, a ${inv.club ? 'Club Match' : 'Ryder Cup'}${inv.organiser ? ` run by ${esc(inv.organiser)}` : ''}</p></div>
          ${label('Joining as')}<div class="su-card"><div class="su-row"><span class="gi-avatar">${esc(initials(mine?.name ?? '?'))}</span><span class="su-id"><b>${esc(mine?.name ?? '')}</b><small>Handicap ${app.fmtIndex(mine?.hcp)}</small></span></div></div>
          ${waiting.length ? `${label('Has your captain added you already?')}<div class="su-card tn-scroll">${[...waiting, { id: '', name: 'No, I’m new to the team' }].map(p => `<button type="button" class="su-row tn-tick" role="radio" aria-checked="${p.id === pick}" data-a="me" data-v="${p.id}"><i></i><span class="su-id"><b>${esc(p.name)}</b>${p.id ? '<small>Keeps their handicap and matches</small>' : ''}</span></button>`).join('')}</div>${pick ? '' : `<label class="su-field"><span>Or your CDH number, if your captain has it</span><input id="cj-cdh" type="text" inputmode="numeric" maxlength="14" autocomplete="off" value="${esc(cdh)}"></label>`}` : ''}
          <p class="su-lead su-gap">You and your captain become friends in Leaderboard, and their messages show here in the app.</p>`,
        foot: footer(`Join ${esc(inv.teamName)}`, { why: mine ? '' : 'Create your player first' }), on: { me: v => { pick = v; draw(); }, next: () => accept(inv, { ...(pick ? { claim: pick } : cdh.trim() ? { cdh: cdh.trim() } : {}) }) },
        wire: () => $('cj-cdh')?.addEventListener('input', e => { cdh = e.target.value; }),
      });
    };
    draw();
  }
  // who: { claim: a waiting place's id } or { cdh }, when a captain had added them as a guest
  async function accept(inv, who = {}) {
    const mine = app.me(), k = inv.role === 'captain';
    busyPage(k ? 'Captain' : `Join ${inv.teamName}`, hub);
    try {
      const had = await get(inv.code), got = await api(`/${inv.link}/accept`, 'POST', { id: had?.me ?? newId(), name: mine?.name, hcp: mine?.hcp, ...who }, null, { account: true });
      const rec = had ?? blank(got.code);
      rec.squads = true; rec.watch = false; delete rec.removedAt; all.set(rec.code, rec);
      if (got.captain) { rec.cap = got.captain; rec.capNew = true; }
      if (got.player) { rec.me = got.player.id; rec.seat = got.player.key; }
      await keep(rec); app.changed(); setTimeout(app.friendsChanged, k ? 0 : 3500);   // one message at a time
      await refresh(rec.code);
      if (k) { from = null; cup.captain(rec); } else { open(rec.code, { quiet: true }); say(`You’re in ${inv.teamName}`); }
    } catch (e) { if (e.code === 'offline') failPage(k ? 'Captain' : `Join ${inv.teamName}`, e, () => accept(inv, who), hub); else if (e.code === 'no_cdh') { await invited(inv); sheet({ title: 'That CDH number wasn’t found', text: e.message, buttons: [{ label: 'OK', main: true }] }); } else stopped('You couldn’t join', e.message); }
  }
  /** What the first-visit page says about an invite, or null when the code is an ordinary tournament's. */
  async function peek(code) {
    const inv = (await api(`/${code}`).catch(() => null))?.invite;
    if (!inv || inv.finished || inv.spent) return null;
    return inv.role === 'captain' ? { title: `You’re captain of ${inv.teamName}`, text: `${inv.organiser || 'The organiser'} chose you for ${inv.name}. Create your player and your captain’s page opens next.` }
      : { title: `${inv.captain || inv.organiser || 'Your captain'} wants you in ${inv.teamName}`, text: `Create your player and you’re in the team for ${inv.name}.` };
  }

  // ── Being put in a Ryder Cup by someone else ───────────────────
  // The organiser's own places: their team if they captain one, and their seat if they play
  async function claim(rec, { fresh = false } = {}) {
    const { t } = rec.live, team = rec.me && ['blue', 'red'].find(k => t.cup.teams[k].captain?.id === rec.me);
    if (!rec.me) return;
    try {
      const got = await api(`/${rec.code}/seat`, 'POST', { id: rec.me, ...(team ? { team } : {}) }, rec.secret, { rec, account: true });
      if (got.captain && team) { rec.cap = got.captain; if (fresh) rec.capNew = true; }
      if (got.player) rec.seat = got.player.key;
      await keep(rec);
    } catch (e) { console.warn('[tournament] no seat yet', e.code); }
  }
  let askedMine = 0;
  const triedMine = new Map();
  async function lookMine() {
    const token = app.me() && navigator.onLine && !hiddenNow() && Date.now() - askedMine > 55e3 ? await app.account(false) : null;
    if (!token) return;
    askedMine = Date.now();
    let got;
    try { got = await api('/mine', 'GET', null, null, { account: true }); } catch (e) { if (e.code !== 'offline') askedMine = Date.now() + 10 * 60e3; return; }
    const gone = read(FORGOTTEN, {});
    for (const [as, x] of [...got.captain.map(q => ['captain', q]), ...got.player.map(q => ['player', q])]) {
      const rec = await get(x.code), id = `${as}:${x.code}`;
      if (as === 'captain' ? rec?.cap?.team === x.team && !rec.cap.asst : rec?.seat) continue;
      if (rec?.deletedAt || rec?.gone || Math.max(rec?.removedAt ?? 0, gone[x.code] ?? 0) > x.at || triedMine.get(id) === x.at) continue;
      triedMine.set(id, x.at);
      try {
        const places = await api(`/${x.code}/seat`, 'POST', {}, null, { account: true }), now = (await get(x.code)) ?? blank(x.code), was = !!now.live && inIt(now);
        now.squads = true; now.watch = false; delete now.removedAt; all.set(now.code, now);
        if (places.captain && (now.cap?.team !== places.captain.team || now.cap.asst)) { now.cap = places.captain; now.capNew = true; }
        if (places.player) { now.me = places.player.id; now.seat = places.player.key; if (!was && !places.captain) now.joinNew = true; }
        await refresh(now.code);
        if (now.status === 'finished' && !was) { all.delete(now.code); await app.store.delete(now.code).catch(() => {}); continue; }
        await keep(now); app.changed();
      } catch (e) { if (e.code === 'offline') triedMine.delete(id); else if (!all.get(x.code)?.live) all.delete(x.code); }
    }
    if (app.homeOn()) paintHome(); else if (shown === 'hub' && isShown()) hub('now');
    cup.paintButton();
  }
  // A captain's messages arrive with everything else while the tournament is followed. This is for opening or coming back to the app.
  async function lookNews() {
    if (hiddenNow() || !navigator.onLine) return;
    const due = [...all.values()].filter(r => r.live && isSquad(r) && (r.seat || r.cap) && r.status !== 'finished' && !r.gone && !isHidden(r) && Date.now() - r.seenAt > 45e3).slice(0, 3);
    await Promise.allSettled(due.map(async r => {
      const got = await api(`/${r.code}/news`, 'GET', null, null, { rec: r }), v = r.live.view ?? {}, last = got.messages.at(-1)?.id;
      if (got.view.team !== v.team || got.view.id !== v.id || got.view.sees !== v.sees || !!got.view.asst !== !!v.asst) { await refresh(r.code); return; }
      if (last === (r.live.messages ?? []).at(-1)?.id && got.log?.at(-1)?.id === r.live.log?.at(-1)?.id) return;
      if (got.log?.at(-1)?.id !== r.live.log?.at(-1)?.id) { await refresh(r.code); return; }   // a swap also changes the matches
      r.live.messages = got.messages; await keep(r); cup.paintMessage();
    }));
  }
  document.addEventListener('visibilitychange', () => { if (!hiddenNow()) { lookNews(); lookMine(); } });

  // ── Going to the captain's page from anywhere, and back ────────
  // Whatever was open stays as it was, half-finished changes too.
  let from = null;
  const screenNow = () => document.querySelector('.screen.active')?.id ?? null;
  const onCaptain = () => /^(capt|pick|invite|add|swap|asst|list|log|clubs|note|files)(-|$)/.test(shown ?? '');
  function mark() {
    const id = screenNow(), nav = $('bottom-nav');
    if (id === 'screen-tourn') { if (!onCaptain()) from = { page: drawn, view, backTo }; return; }
    from = { screen: id, top: window.scrollY, nav: nav.style.display, tab: nav.querySelector('.bottom-nav-btn.active')?.id };
  }
  function enterCaptain(rec) { if (!rec) return; mark(); cup.captain(rec); app.friendsChanged(); }   // whoever joined by invite is a friend by now
  function leaveCaptain() {
    const f = from, rec = all.get(view?.code);
    from = null;
    if (f?.screen === 'screen-home') { app.goHome(); return; }
    if (f?.screen) { app.showScreen(f.screen, f.tab); $('bottom-nav').style.display = f.nav; window.scrollTo(0, f.top); return; }
    if (f?.page && !['busy', 'fail'].includes(f.page.key)) { view = f.view; backTo = f.backTo; page(f.page); view?.draw(); return; }
    if (rec) home(rec); else hub();
  }
  // Away from these pages, club colours only belong on the scoring screen of that match
  const dressScreen = () => { const id = screenNow(); if (id !== 'screen-tourn') dress(id === 'screen-game' ? all.get(app.round()?.tourn?.code)?.live?.t.cup : null); };
  const captainBusy = () => { const id = screenNow(); return !id || (id === 'screen-tourn' && (onCaptain() || shown === 'recruit')); };
  const same = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

  function check(rec, who = null) {
    const { t, players } = rec.live, mine = app.me();
    who ??= mine ? { ...(players.find(p => same(p.name) === same(mine.name)) ?? { id: newId(), name: mine.name, hcp: mine.hcp, isNew: true }) } : null;
    const known = who && !who.isNew, r = currentRound(t), g = known && r ? groupOf(r, who.id) : null, name = firstNames(players);
    const fact = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
    page({
      key: 'check', title: 'Join a tournament', meta: 'Check the details', back: () => join(rec.code),
      body: `<h2 class="tn-name">${esc(t.name)}</h2>${t.desc ? `<p class="su-lead">${esc(t.desc)}</p>` : ''}
        <dl class="su-card tn-facts">${t.organiser ? fact('Organiser', esc(t.organiser)) : ''}${fact('Format', `${esc(gameName(t.settings))}, ${t.settings.pct ? `${t.settings.pct}%` : 'scratch'}`)}
          ${t.rounds.map(x => fact(`Round ${x.n}`, `${isCup(t) ? `${cupGame(x.game).title}<br>` : ''}${esc(x.course?.name ?? 'Course to be picked')}${x.date ? `, ${dayText(x.date)}` : ''}${prov(x.course) && `<br>${prov(x.course)}`}`)).join('')}</dl>
        ${t.status === 'finished' ? '<div class="su-note is-amber"><b>This tournament has finished</b><span>You can still see the result.</span></div>' : `
        ${label('Joining as')}<div class="su-card"><div class="su-row">${who ? `<span class="gi-avatar">${esc(initials(who.name))}</span><span class="su-id"><b>${esc(who.name)}</b><small>Handicap ${app.fmtIndex(who.adj ?? who.hcp)}</small></span>` : '<span class="su-id"><b>Who are you?</b></span>'}<button type="button" class="su-pill" data-a="other">${who ? 'Not me' : 'Choose'}</button></div></div>
        ${who && isCup(t) ? `${label('Your team')}<div class="su-card"><div class="su-row"><span class="su-id"><b>${known && teamOf(t, who.id) ? esc(t.cup.teams[teamOf(t, who.id)].name) : 'To be decided'}</b><small>${known && teamOf(t, who.id) ? 'Your captain picks the pairings' : isSquad(rec) ? 'If your captain sent you an invite, open that instead' : 'The organiser will put you in a team'}</small></span></div></div>` : who ? `${label('Your group')}<div class="su-card"><div class="su-row">${g ? `${badge(g.id.slice(1), true)}<span class="su-id"><b>Group ${g.id.slice(1)}${g.time ? `, tee time ${esc(g.time)}` : ''}</b><small>${g.players.length > 1 ? `With ${esc(list(g.players.filter(i => i !== who.id).map(name)))}` : 'Just you so far'}</small></span>` : '<span class="su-id"><b>Group to be assigned</b><small>The organiser will put you in a group</small></span>'}</div></div>
        ${known ? '<p class="su-lead su-gap">The organiser already added you, so you won’t appear twice.</p>' : ''}` : ''}`}
        <p class="su-err" id="tk-err"></p>
        <button type="button" class="tn-link" data-a="watch">Just see the leaderboard</button>`,
      foot: t.status === 'finished' ? footer('See the result', { a: 'watch' }) : footer('Join tournament', { why: who ? '' : 'Say who you are first' }),
      on: {
        other: () => whoAreYou(rec), watch: async () => { rec.watch = true; await keep(rec); open(rec.code); },
        next: async (_, btn) => {
          btn.disabled = true; btn.textContent = 'Joining…';
          try {
            const { id, key } = await api(`/${rec.code}/join`, 'POST', { id: who.id, name: who.name, hcp: who.adj ?? who.hcp }, null, { account: isSquad(rec) });
            rec.me = id; rec.watch = false;
            if (key) { rec.seat = key; all.set(rec.code, rec); await refresh(rec.code).catch(() => {}); await keep(rec); open(rec.code, { quiet: true }); return; }
            if (!rec.live.players.some(p => p.id === id)) rec.live.players.push({ id, name: who.name, hcp: who.hcp, adj: who.hcp, from: currentRound(t)?.n ?? 1, added: true });
            if (!rec.live.joined.includes(id)) rec.live.joined.push(id);
            await keep(rec); open(rec.code, { quiet: true });
          } catch (e) { btn.disabled = false; btn.textContent = 'Join tournament'; $('tk-err').textContent = e.message; }
        },
      },
    });
  }
  function whoAreYou(rec) {
    const { players, joined } = rec.live;
    sheet({
      title: 'Who are you?',
      html: `<div class="su-card tn-scroll">${players.map((p, i) => `<button type="button" class="su-row" data-i="${i}"><span class="su-id"><b>${esc(p.name)}</b><small>${joined.includes(p.id) ? 'Already joined' : `Handicap ${app.fmtIndex(p.adj ?? p.hcp)}`}</small></span></button>`).join('')}</div>
        <label class="su-field"><span>Not on the list? Your name</span><input id="tw-me" type="text" maxlength="40" autocapitalize="words" autocomplete="off"></label><label class="su-field"><span>Handicap index</span><input id="tw-ix" type="text" inputmode="decimal" autocomplete="off"></label><p class="su-err" id="tw-e"></p>`,
      buttons: [{ label: 'Use this name', main: true, stay: true, run: () => {
        const name = $('tw-me').value.trim().replace(/\s+/g, ' '), hcp = app.parseIndex($('tw-ix').value);
        if (!name) { $('tw-e').textContent = 'Tap your name above, or type it.'; return; }
        if (players.some(p => same(p.name) === same(name))) { $('tw-e').textContent = `${name} is on the list above. Tap it, or add an initial.`; return; }
        if (hcp == null) { $('tw-e').textContent = 'Enter an index up to 54, such as 12.4.'; return; }
        closeSheet(); check(rec, { id: newId(), name, hcp, isNew: true });
      } }, { label: 'Cancel', quiet: true }],
      wire: el => el.querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', () => { closeSheet(); check(rec, { ...players[Number(b.dataset.i)] }); })),
    });
  }

  // ================================================================
  // THE TOURNAMENT PAGE
  // ================================================================
  const linkFor = code => `${app.siteUrl}t/${code}`;
  async function open(code, { quiet = false } = {}) {
    if (leagueBack?.match !== code) leagueBack = null;
    let rec = await get(code);
    if (!rec?.live) busyPage('Tournament', hub);
    else { backTo = null; home(rec); }
    if (quiet) return;
    try { rec = await refresh(code); } catch (e) {
      if (!rec?.live) failPage('Tournament', e, () => open(code), hub);
      else if (e.code === 'not_found' && !rec.gone && view?.code === code) say('This tournament is no longer on the server');
      return;
    }
    // Joined, but the server lost track of it: joining again is harmless
    if (rec.me && !isSquad(rec) && !isHidden(rec) && rec.status !== 'finished' && !rec.live.joined.includes(rec.me)) { const p = rec.live.players.find(x => x.id === rec.me); const u = p ?? app.me(); if (u) api(`/${code}/join`, 'POST', { id: rec.me, name: u.name, hcp: u.adj ?? u.hcp }).catch(() => {}); }
    if (!view) home(rec); else if (view.code === code && isShown()) view.draw();
    flush();
  }
  const seenText = rec => (rec.stale ? `Offline. Last seen ${new Date(rec.seenAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : '');

  function downPage(rec) {
    view = { code: rec.code, draw: () => home(all.get(rec.code)) };
    const scored = Object.values(rec.live.scores ?? {}).some(r => Object.keys(r).length);
    page({
      key: `down-${rec.code}`, title: rec.name, back: hub, nav: true,
      body: `<div class="empty-card"><b>${DOWN}</b><p>Nobody can join it or send scores any more. Any rounds you scored on this phone are still in History.</p></div>
        ${scored ? '<button type="button" class="su-second tn-wide" data-a="board">Last leaderboard seen</button>' : ''}
        <button type="button" class="tn-link" data-a="leave">Remove from this device</button>`,
      on: { board: () => board(rec), leave: () => leave(rec) },
    });
  }
  function home(rec) {
    if (isHidden(rec)) { pastPage(rec); return; }
    if (rec.gone) { downPage(rec); return; }
    if (isCup(rec.live.t)) { cup.home(rec); return; }
    view = { code: rec.code, draw: () => home(all.get(rec.code)) };
    const { t, players } = rec.live, r = currentRound(t), org = isOrg(rec), two = dualOn(rec);
    if (t.status === 'finished') { finalPage(rec); return; }
    const last = t.rounds.filter(roundClosed).pop();
    const states = r ? groupStates(rec.live, r.n) : [], name = firstNames(players), mine = !r ? null : two ? dual.myGroup(rec, r) : groupOf(r, rec.me);
    const here = r ? rec.rounds[r.n] : null, card = here && states.find(g => g.id === here.group), going = states.some(g => g.thru > 0);
    const next = t.rounds.find(x => r && x.n === r.n + 1), g = mine ?? null, no = id => id.slice(1);
    const mySt = g ? states.find(x => x.id === g.id) : null;
    const where = r ? [r.course ? `${teeTag(app.teeOf(r.course))} ${holesText(r.holes)}.` : '', g ? `You are in group ${no(g.id)}${g.time ? `, ${esc(g.time)}` : ''}.` : rec.me ? 'You are not in a group yet.' : ''].filter(Boolean).join(' ') : '';
    let act = '';
    if (r && !r.course) act = org ? '<button type="button" class="su-next" data-a="course">Pick the course</button>' : '<p>The organiser has not picked the course yet.</p>';
    else if (r && !states.length) act = org ? `<button type="button" class="su-next" data-a="setGroups">Set up round ${r.n} groups</button>` : '<p>The organiser is setting up the groups.</p>';
    else if (here && !here.lost && here.roundId) act = here.done ? `<p>Group ${no(here.group)} scores ${pendingFor(rec.code, r.n) ? 'are saved and will be sent when you have signal' : 'are in'}.</p><button type="button" class="su-second tn-wide" data-a="fix">Fix a score</button>` : `<button type="button" class="su-next" data-a="carry">Carry on scoring for group ${no(here.group)}</button>`;
    else if (mySt?.state === 'in') act = `<p>Group ${no(g.id)} is all in.</p>`;
    else if (two && g) act = `${dualAct(rec, r, g)}<button type="button" class="su-second tn-wide" data-a="group" data-v="${g.id}">Scorers and holes</button>`;
    else if (mySt?.scorer) act = `<p>${esc(mySt.scorer)} is scoring for group ${no(g.id)}${mySt.thru ? `, through ${mySt.thru}` : ''}.</p><button type="button" class="su-second tn-wide" data-a="start" data-v="${g.id}">Score it on this phone instead</button>`;
    else if (g) act = `<button type="button" class="su-next" data-a="start" data-v="${g.id}">Start scoring for group ${no(g.id)}</button>`;
    else act = two ? '<p>Tap a group below to see its scorers and holes.</p>' : '<p>To score for a group, tap it below.</p>';
    if (r && org && allIn(rec, r.n)) act = `<p>All scores are in.</p><button type="button" class="su-next" data-a="approve">Review &amp; approve results</button>${here?.done && here.roundId && !here.lost ? '<button type="button" class="su-second tn-wide" data-a="fix">Fix a score</button>' : ''}`;
    const status = x => (here?.done && x.id === here.group && pendingFor(rec.code, r.n) ? tag('Not sent', 'amber') : x.differ?.length ? tag('Provisional', 'amber') : x.state === 'in' ? tag('All in') : x.state === 'waiting' ? '' : tag(x.thru ? `Through ${x.thru}` : 'Playing', 'amber'));
    page({
      key: `home-${rec.code}`, title: t.name, nav: true, back: hub, pill: going ? 'LIVE' : '',
      meta: seenText(rec) || (r ? `Round ${r.n} of ${t.rounds.length}, ${going ? 'in progress' : 'not started'}` : ''),
      body: `${r ? `<div class="tn-hero on-dark">${picture(courseLogoUrl(app, r.course))}<small>Round ${r.n}${r.date ? `, ${dayText(r.date)}` : ''}</small><h2>${esc(r.course?.name ?? 'Course to be picked')}</h2>${prov(r.course)}<p>${where}</p>${act}</div>` : ''}
        <button type="button" class="su-second tn-wide" data-a="board">View leaderboard</button>
        ${last ? `<button type="button" class="su-second tn-wide" data-a="between">Round ${last.n} result</button>` : ''}
        ${states.length ? `${label('Groups')}<div class="su-card">${states.map(x => `<button type="button" class="su-row" data-a="group" data-v="${x.id}">${badge(no(x.id), x.id === g?.id)}<span class="su-id"><b>${esc(x.players.map(name).join(', '))}</b><small>${esc([x.time, x.scorer && x.state !== 'in' ? `${x.scorer} scoring` : ''].filter(Boolean).join(', ')) || (isTeamGame(gameById(t.settings.game)) ? 'Team' : 'No tee time')}</small></span>${status(x) || (x.id === g?.id ? tag('Yours', 'lime') : '')}</button>`).join('')}</div>` : ''}
        ${next ? `${label('Next round')}<div class="su-card"><div class="su-row"><span class="su-id"><b>Round ${next.n}, ${esc(next.course?.name ?? 'course to be picked')}</b><small>${next.date ? `${dayText(next.date)}, opens` : 'Opens'} when round ${r.n} is closed</small>${prov(next.course)}</span></div></div>` : ''}
        ${t.desc ? `<p class="su-lead su-gap">${esc(t.desc)}</p>` : ''}
        <div class="su-two"><button type="button" class="su-pill" data-a="share">Share code</button>${org ? '<button type="button" class="su-pill" data-a="controls">Organiser controls</button>' : '<button type="button" class="su-pill" data-a="rules">Rules</button>'}</div>
        ${!rec.me ? '<button type="button" class="tn-link" data-a="joinNow">Join as a player</button>' : ''}
        <button type="button" class="tn-link" data-a="leave">Remove from this device</button>`,
      on: {
        course: () => editRounds(rec), setGroups: () => nextGroups(rec), carry: () => carryOn(rec, r.n), fix: () => fix(rec, r.n), approve: () => closePage(rec),
        start: v => startPage(rec, v), board: () => board(rec), between: () => between(rec, last.n), share: () => published(rec.code), controls: () => controls(rec),
        rules: () => openRules(gameById(t.settings.game), settingsText(t.settings)), joinNow: () => check(rec), leave: () => leave(rec),
        group: v => {
          const x = states.find(q => q.id === v);
          if (two && r.course) { groupPage(rec, r.n, v); return; }
          if (here?.group === v && here.roundId && !here.lost) { if (here.done) showPop(rec, r.n, kindOf(rec, r.n)); else carryOn(rec, r.n); return; }
          if (!r.course) { say('The course has not been picked yet'); return; }
          if (x.state === 'in') { board(rec); return; }
          startPage(rec, v);
        },
      },
    });
  }
  // What someone in a group with two scorers can do now
  function dualAct(rec, r, g) {
    const p = dual.place(rec, r, g), who = dual.seatNames(rec, r.n, g.id), word = isCup(rec.live.t) ? 'match' : 'group', st = groupStates(rec.live, r.n).find(x => x.id === g.id);
    if (st?.state === 'in') return `<p>${word === 'match' ? 'The result is' : 'All the scores are'} in.</p>`;
    if (p.side) return `${who && !p.self ? `<p>${esc(who)}.</p>` : ''}<button type="button" class="su-next" data-a="start" data-v="${g.id}">${p.self ? 'Carry on scoring on this phone' : `Start scoring for ${esc(isCup(rec.live.t) || isPairsGame(gameById(rec.live.t.settings.game)) ? dual.sideName(rec, r.n, g, p.side) : `group ${g.id.slice(1)}`)}`}</button>`;
    return `<p>${esc(p.why || who || 'Nobody is scoring yet')}. You can follow it here.</p>`;
  }
  // One group with two scorers: who they are, how each hole stands, and what the organiser can settle
  function groupPage(rec, n, id) {
    const redraw = () => groupPage(all.get(rec.code) ?? rec, n, id);
    view = { code: rec.code, draw: redraw };
    const { t, players } = rec.live, r = t.rounds.find(x => x.n === n), g = r?.groups.find(x => x.id === id);
    if (!g || !dualOn(rec)) { home(rec); return; }
    const { offset, count } = holesOf(r), c = rec.live.scores?.[n]?.[id], st = c?.dual?.st ?? '', part = dual.part(rec, r, g, redraw), here = rec.rounds[n], mine = here?.group === id && here.roundId && !here.lost, open = !roundClosed(r) && t.status !== 'finished' && !isHidden(rec), p = dual.place(rec, r, g), org = isOrg(rec) && open;
    page({
      key: `group-${rec.code}-${n}-${id}`, title: `Group ${id.slice(1)}`, meta: `Round ${n}, ${list(g.players.map(firstNames(players)))}`, back: () => home(rec), nav: true,
      body: `${mine ? `<button type="button" class="su-next tn-first" data-a="${here.done ? 'fix' : 'carry'}">${here.done ? 'Fix a score' : 'Carry on scoring'}</button>` : open && p.side ? dualAct(rec, r, g) : ''}${part.html}
        ${label('Hole by hole')}<div class="cup-holes">${Array.from({ length: count }, (_, i) => { const x = `<b>${offset + i + 1}</b><small>${markHtml(st[i])}</small>`; return org && st[i] && st[i] !== '-' ? `<button type="button" data-a="hole" data-v="${i}" class="${st[i] === 'x' ? 'is-unsure' : ''}">${x}</button>` : `<div class="${st[i] === 'x' ? 'is-unsure' : ''}">${x}</div>`; }).join('')}</div>${markKey(st)}
        ${org ? '<p class="su-lead">Tap a hole to correct it.</p>' : ''}
        ${open && !mine && !p.side && p.may.length && !groupStates(rec.live, n).find(x => x.id === id)?.sent ? '<button type="button" class="su-second tn-wide" data-a="start">Score it on this phone</button>' : ''}
        <button type="button" class="su-second tn-wide" data-a="board">View leaderboard</button>`,
      on: { ...part.on, start: () => startPage(rec, id), carry: () => carryOn(rec, n), fix: () => fix(rec, n), board: () => board(rec) },
    });
  }
  const settingsText = s => settingsLine({ ...s, holes: '', game: gameById(s.game) });
  async function fix(rec, n) { if (!await app.openRound(rec.rounds[n].roundId, { fix: true })) gone(rec, n); }
  async function carryOn(rec, n) { if (!await app.openRound(rec.rounds[n].roundId)) gone(rec, n); }
  // The round was deleted from this phone. Starting again picks up the scores already sent.
  async function gone(rec, n) { dropSlots(rec, n); await keep(rec); say('That round is no longer on this phone. Start again to carry on from the scores sent.'); home(rec); }

  // ── Code, link and who has joined ──────────────────────────────
  async function published(code, { fresh = false } = {}) {
    const rec = all.get(code), url = linkFor(code);
    const draw = () => {
      const { t, players, joined } = rec.live, r = currentRound(t), who = players.filter(p => joined.includes(p.id)).length;
      page({
        key: `code-${code}`, title: t.name, meta: fresh ? 'Published, ready for players' : 'Code and invite link', back: () => home(rec),
        body: `<div class="su-card tn-qr"><div id="tn-qr" aria-hidden="true"></div><b>${code}</b><p>Scan the QR or enter this code to join</p><p>Players with the app should scan this from inside Leaderboard (Home → Scan a code) so it opens in their profile.</p></div>
          <div class="su-two"><button type="button" class="su-pill is-dark" data-a="share">Share link</button><button type="button" class="su-pill" data-a="copy">Copy link</button></div>
          ${isCup(t) && isOrg(rec) ? '<button type="button" class="su-second tn-wide" data-a="captains">Captains and their invites</button>' : ''}
          ${label('Who has joined')}<div class="su-card">${players.map(p => { const g = r ? groupOf(r, p.id) : null; return `<div class="su-row"><span class="gi-avatar">${esc(initials(p.name))}</span><span class="su-id"><b>${esc(p.name)}</b><small>${p.id === rec.me && isOrg(rec) ? 'Organiser, ' : ''}${isCup(t) ? esc(t.cup.teams[teamOf(t, p.id)]?.name ?? 'no team yet') : g ? `group ${g.id.slice(1)}` : 'no group yet'}</small></span>${joined.includes(p.id) ? tag('Joined') : tag('Waiting', 'amber')}</div>`; }).join('') || '<p class="su-lead">Nobody yet.</p>'}</div>
          <p class="su-lead su-gap">Players don’t have to join for you to score them.</p>`,
        foot: footer('Go to tournament', { note: `${who} of ${plural(players.length, 'player')} ${players.length === 1 ? 'has' : 'have'} joined` }),
        on: {
          next: () => open(code), captains: () => cup.captains(rec),
          share: () => share({ title: t.name, text: `Join ${t.name} on Leaderboard. Tap the link, or enter code ${code}.`, url }),
          copy: async (_, b) => { try { await navigator.clipboard.writeText(url); b.textContent = 'Copied'; } catch { app.showCopy('Copy this link', url); } },
        },
        wire: async el => { const at = el.querySelector('#tn-qr'); try { at.innerHTML = svg ??= await app.qr(url); } catch { at.textContent = 'QR unavailable. Share the code instead.'; } },
      });
    };
    let svg = null;
    view = { code, draw }; draw();
    try { await refresh(code); if (view?.draw === draw && isShown()) draw(); } catch {}
  }
  /** True unless they closed the share menu without choosing. */
  async function share({ title, text, url }) {
    try { if (navigator.share) { await navigator.share({ title, text, ...(url ? { url } : {}) }); return true; } } catch (e) { if (e?.name === 'AbortError') return false; }
    const full = [text, url].filter(Boolean).join('\n');
    try { await navigator.clipboard.writeText(full); say('Copied. Paste it into a message.'); } catch { app.showCopy('Copy this', full); }
    return true;
  }

  // ================================================================
  // STARTING A GROUP
  // ================================================================
  function startPage(rec, gid) {
    if (app.scoreElsewhere) { app.scoreElsewhere(rec, gid); return; }   // Club Admin: scoring is done in the app
    const two = dualOn(rec), { t, players } = rec.live, r = currentRound(t), cupT = isCup(t), s = cupT ? cupSettings(t, r) : t.settings, game = gameById(s.game), solo = !cupT && !isPairsGame(game) && !isTeamGame(game), word = cupT ? 'Match' : 'Group';
    const group = r.groups.find(g => g.id === gid), mate = mateFor(rec, r, gid), pair = mate ? teeGroup(r, gid) : [group], unit = mate ? 'group' : word.toLowerCase(), byId = new Map(players.map(p => [p.id, p])), { offset, count } = holesOf(r);
    // With two scorers, whoever starts first settles the players and the starting hole for both
    const begun = two ? rec.live.scores?.[r.n]?.[gid]?.players?.map(p => p.id).filter(id => byId.has(id)) : null, lined = begun?.length ? begun : null;
    const st = { list: [...new Set([...(lined ?? []), ...group.players])], on: new Set(lined ?? group.players), hole: offset + 1, side: null };
    const name = firstNames(players);
    const back = () => home(rec), startText = mate ? 'Start group' : cupT ? 'Start match' : 'Start round';
    // One singles match: who plays, and the shots each gets from the other
    const sidesCard = g => {
      const who = g.players.map(id => byId.get(id)), hcps = who.map(p => handicapFor(p, s, r)), flow = { ...s, size: who.length }, h = flowHandicaps(flow, hcps, count), here = shotsByHole(flow, hcps, r.course.tee.si.slice(offset, offset + count), offset);
      return `<div class="su-card">${who.map((p, k) => { const side = k < who.length / 2 ? 'blue' : 'red'; return `<div class="su-row cup-player is-${side}"><span class="su-id"><b>${esc(p?.name ?? 'Player')}</b><small>${esc(t.cup.teams[side].name)}. Playing handicap ${h.playing[k]}${count < 18 ? ' over 18 holes' : ''}</small></span>${tag(plural(here.find(x => x.players.includes(k)).total, 'shot'))}</div>`; }).join('')}</div>`;
    };
    const draw = () => {
      view = { code: rec.code, draw: () => {} };   // choices on this page are not wiped by new scores
      const ids = st.list.filter(id => st.on.has(id) && byId.has(id)), who = ids.map(id => byId.get(id)), min = cupT ? group.players.length : minInGroup(game), wrong = courseProblem(r);
      const others = groupStates(rec.live, r.n).filter(g => !pair.some(x => x.id === g.id) && g.scorer), me = two ? null : groupStates(rec.live, r.n).find(g => g.id === gid), spot = two ? dual.place(rec, r, group) : null;
      if (two) st.side = spot.side ?? st.side ?? spot.may.find(s => !dual.seatsOf(rec, r.n, gid)[s]?.on) ?? spot.may[0] ?? null;
      const seats = two ? dual.seatsOf(rec, r.n, gid) : {}, them = two && st.side ? seats[otherSide(st.side)] : null, held = two && st.side ? seats[st.side] : null;
      const short = ids.length < min || ids.length > MAX_ON_PHONE;
      const hcps = who.map(p => handicapFor(p, s, r)), h = short ? null : flowHandicaps({ ...s, size: ids.length }, hcps, cupT ? count : 18);
      const here = h ? shotsByHole({ ...s, size: ids.length }, hcps, r.course.tee.si.slice(offset, offset + count), offset) : [];
      const elsewhere = id => Object.entries(rec.live.scores?.[r.n] ?? {}).find(([k, c]) => k !== gid && c.players?.some(p => p.id === id))?.[0];
      const other = ![offset + 1, 10].includes(st.hole);
      page({
        key: 'start', title: mate ? `Group ${teeGroupNo(r, gid)}, ${cupGame(r.game).title}` : cupT ? `Match ${gid.slice(1)}, ${cupGame(r.game).title}` : `Start round ${r.n}`, meta: r.course.name, course: r.course, back,
        body: `${me?.scorer ? `<div class="su-note is-amber tn-first"><b>${esc(me.scorer)} is already scoring ${mate ? `match ${gid.slice(1)}` : `this ${word.toLowerCase()}`}</b><span>${me.thru ? `Through ${me.thru}. If you take over, you carry on from there.` : 'If you take over, their phone stops sending scores.'}</span></div>` : ''}
          ${two ? `${!spot.side && spot.may.length > 1 ? dual.sidePick(rec, r, group, st.side) : ''}
            ${held?.on ? `<div class="su-note is-amber"><b>${spot.self ? 'You are scoring this on another phone' : `${esc(held.name)} is scoring for ${esc(dual.sideName(rec, r.n, group, st.side))}`}</b><span>If you take over, you carry on from there and that phone stops.</span></div>`
              : `<div class="su-note is-mint tn-first"><b>${them?.on ? `${esc(them.name)} is scoring too` : 'Two scorers for this ' + unit}</b><span>You each enter every hole on your own phone. A hole locks when both have the same scores. If only one of you scores, play carries on.</span></div>`}` : ''}
          ${prov(r.course) ? `<div class="su-note is-amber"><b>Provisional — awaiting validation</b><span>This course’s card has not been validated yet. The round keeps the card it starts with.</span></div>` : ''}
          ${mate ? `<p class="su-lead su-gap">These two matches go round together, so you score both. Each is won or lost on its own.</p>${pair.map(g => `${label(`Match ${g.id.slice(1)}`)}${sidesCard(g)}`).join('')}` : `${label(cupT ? 'The match' : 'Who is this phone scoring?', `${ids.length} of ${MAX_ON_PHONE}`)}
          <div class="su-card">${st.list.map((id, at0) => {
            const p = byId.get(id), k = ids.indexOf(id), u = h?.units.find(x => x.players.includes(k)), at = elsewhere(id);
            const line = k < 0 ? 'Not playing' : !u ? `Handicap ${app.fmtIndex(p?.adj ?? p?.hcp)}` : h.team ? `${u.players.length > 2 ? 'Team' : 'Pair'} handicap ${u.hcp}` : `Playing handicap ${h.playing[k]}${count < 18 ? ' over 18 holes' : ''}`;
            if (cupT) { const side = at0 < st.list.length / 2 ? 'blue' : 'red'; return `<div class="su-row cup-player is-${side}"><span class="su-id"><b>${esc(p?.name ?? 'Player')}</b><small>${esc(t.cup.teams[side].name)}. ${line}</small></span>${u && (!h.team || u.players[0] === k) ? tag(`${plural(here.find(x => x.players.includes(k)).total, 'shot')}`) : ''}</div>`; }
            return `<button type="button" class="su-row tn-tick" role="checkbox" aria-checked="${k >= 0}" data-a="tick" data-v="${id}"><i></i><span class="su-id"><b>${esc(p?.name ?? 'Player')}</b><small>${line}${at ? `. Also on group ${at.slice(1)}’s card` : ''}</small></span>${u && !h.team ? tag(`${plural(here.find(x => x.players.includes(k)).total, 'shot')}${count < 18 ? ` on these ${count}` : ''}`) : ''}</button>`;
          }).join('')}</div>`}
          ${lined ? '<p class="su-lead su-gap">The players and the starting hole were set by the first scorer.</p>' : ''}
          ${solo && !lined ? (ids.length >= MAX_ON_PHONE ? '<div class="tint-card"><b>This group is full</b><p>Four is the most one phone can score. Take someone out to swap a player in.</p></div>' : '<button type="button" class="su-add" data-a="swap">Add a player from another group</button>') : ''}
          ${cupT || lined ? '' : `${label('Starting hole')}${seg('hole', [[offset + 1, offset + 1], ...(count === 18 ? [[10, 10]] : []), ['other', other ? `Hole ${st.hole}` : 'Other']], other ? 'other' : st.hole)}`}
          ${wrong ? `<div class="su-note is-amber"><b>Check this course</b><span>${esc(wrong.text)}</span></div>` : ''}
          ${others.length ? `${label('Already being scored')}<div class="su-card">${others.map(g => `<div class="su-row">${badge(g.id.slice(1))}<span class="su-id"><b>${word} ${g.id.slice(1)}</b><small>${esc(g.scorer)} is scoring for ${esc(list(g.players.map(name)))}</small></span></div>`).join('')}</div>` : ''}
          <p class="su-err" id="ts-err"></p>`,
        foot: footer(me?.scorer || held?.on ? 'Take over scoring' : startText, { why: two && !st.side ? spot.why || 'Only this group’s players can score it' : wrong?.blocked ? 'This course can’t be scored yet' : short ? (isPairsGame(game) ? 'A pairs game needs four players' : ids.length ? `This game needs at least ${min} players` : 'Tick at least one player') : '', note: s.pct ? `${s.pct}% allowance, set by the organiser` : 'Scratch, no shots' }),
        segs: { side: v => { st.side = v; draw(); }, hole: v => { if (v !== 'other') { st.hole = Number(v); draw(); return; } pickHole(); } },
        on: {
          tick: v => { if (cupT || lined || isPairsGame(game)) return; if (st.on.has(v)) st.on.delete(v); else if (ids.length < MAX_ON_PHONE) st.on.add(v); draw(); },
          swap: () => {
            const free = players.filter(p => !st.list.includes(p.id) && !elsewhere(p.id));
            sheet({ title: 'Add a player', text: free.length ? '' : 'Everyone else is already being scored.', html: free.length ? `<div class="su-card tn-scroll">${free.map((p, i) => `<button type="button" class="su-row" data-i="${i}"><span class="su-id"><b>${esc(p.name)}</b><small>Handicap ${app.fmtIndex(p.adj ?? p.hcp)}${groupOf(r, p.id) ? `, group ${groupOf(r, p.id).id.slice(1)}` : ''}</small></span></button>`).join('')}</div>` : '', buttons: [{ label: 'Cancel', quiet: true }],
              wire: el => el.querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', () => { const id = free[Number(b.dataset.i)].id; st.list = [...st.list.filter(x => st.on.has(x)), id]; st.on.add(id); closeSheet(); draw(); })) });
          },
          next: (_, b) => begin(b, ids, { force: !!me?.scorer || !!held?.on }),
        },
      });
    };
    const pickHole = () => sheet({
      title: 'Which hole do you start on?', html: `<div class="tn-holes">${Array.from({ length: count }, (_, i) => offset + i + 1).map(n => `<button type="button" data-h="${n}" class="${n === st.hole ? 'is-on' : ''}"><b>${n}</b><small>Par ${r.course.tee.par[n - 1]}</small></button>`).join('')}</div>`, buttons: [{ label: 'Cancel', quiet: true }],
      wire: el => el.querySelectorAll('[data-h]').forEach(b => b.addEventListener('click', () => { st.hole = Number(b.dataset.h); closeSheet(); draw(); })),
    });
    /**
     * Take up one match or group, and read what has been sent for it already.
     * { gid, order, hole, state, seen, borrowed }. state is null when there is nothing to carry on from.
     */
    async function takeUp(id, ids, force) {
      const out = { gid: id, order: ids, hole: st.hole, state: null, seen: null, borrowed: null }, me = players.find(p => p.id === rec.me)?.name ?? app.me()?.name ?? 'Someone';
      const got = await api(`/${rec.code}/claim/${r.n}/${id}`, 'POST', { scorer: phoneId(), name: me, force, ...whoAsks(rec, st.side) }, two ? rec.secret : null, { rec }), seen = out.seen = got.dual ?? null;
      // Taking over: carry on from the holes already sent
      const old = 'card' in got ? got.card : await api(`/${rec.code}/card/${r.n}/${id}`).catch(e => { if (e.code === 'no_card') return null; throw e; });
      if (seen?.start) {
        const from = joinLog(seen, count, offset);
        out.hole = from.start; out.borrowed = from.borrowed;
        if (seen.players?.every(q => byId.has(q))) out.order = seen.players;
        if (from.log.length && old) out.state = cleanState({ start: from.start, log: from.log.map(e => ({ ...e })) }, old, count);
      } else if (!seen && old?.state?.log?.length) {
        const order = old.players.map(p => p.id).filter(q => byId.has(q));
        if (order.length === old.players.length) { out.state = cleanState(old.state, old, count); out.order = order; out.hole = out.state.start; }
      }
      return out;
    }
    const offlineOne = (id, ids) => ({ gid: id, order: ids, hole: st.hole, state: null, seen: null, borrowed: null });
    // force: take over from another phone. alone: leave the other singles match in the group to whoever is scoring it
    async function begin(btn, ids, { force = false, alone = false } = {}) {
      btn.disabled = true; btn.textContent = 'Starting…';
      const ready = () => { btn.disabled = false; btn.textContent = startText; };
      try {
        let mine;
        try { mine = await takeUp(gid, ids, force); } catch (e) {
          if (two && (e.code === 'not_scorer' || (e.code === 'taken' && !e.data?.may))) {
            await refresh(rec.code).catch(() => {});
            sheet({ title: e.message, text: `Only one phone scores each side. The organiser${cupT ? ' or your captain' : ''} can change who that is.`, buttons: [{ label: 'OK', main: true }] });
            if (cupT) cup.session(rec, r.n); else groupPage(rec, r.n, gid);
            return;
          }
          if (e.code === 'taken') { sheet({ title: two ? e.message : `${e.data?.name || 'Someone'} is already scoring ${mate ? `match ${gid.slice(1)}` : `this ${word.toLowerCase()}`}`, text: 'If you take over, their phone stops sending scores and you carry on from the last hole they sent.', buttons: [{ label: 'Take over scoring', main: true, run: () => begin(btn, ids, { force: true }) }, { label: 'Leave it with them', quiet: true }] }); ready(); return; }
          if (e.code === 'closed') { await open(rec.code); return; }
          // No signal at the course must not stop a round. Scores go when it is back.
          if (e.code !== 'offline' || force) throw e;
          mine = offlineOne(gid, ids);
        }
        let with_ = null, left = '';
        if (mate && !alone) {
          try { with_ = await takeUp(mate.id, mate.players, force); } catch (e) {
            const no = `match ${mate.id.slice(1)}`;
            if (e.code === 'taken' && (!two || e.data?.may)) {
              sheet({ title: `${e.data?.name || 'Someone'} is already scoring ${no}`, text: `You can score both matches on this phone, carrying on from the last hole they sent. Or leave ${no} with them and score match ${gid.slice(1)}.`,
                buttons: [{ label: 'Score both here', main: true, run: () => begin(btn, ids, { force: true }) }, { label: `Score match ${gid.slice(1)} only`, run: () => begin(btn, ids, { alone: true }) }, { label: 'Cancel', quiet: true }] });
              ready(); return;
            }
            // Never a reason to hold up this match
            if (e.code === 'offline' && slotOf(rec, r.n, mate.id) && !rec.rounds[slotOf(rec, r.n, mate.id)].done) throw new Error(`This phone is scoring ${no} on its own. With signal, both can be scored together.`);
            if (e.code === 'offline') with_ = offlineOne(mate.id, mate.players);
            else left = ['taken', 'not_scorer'].includes(e.code) ? `${e.data?.name ? `${e.data.name} is scoring` : 'Someone else has to score'} ${no}, so this phone scores match ${gid.slice(1)} only` : `Match ${mate.id.slice(1)} could not be added: ${e.message}`;
          }
        }
        if (with_ && onPoints(r.game) && (with_.state?.log.length ?? 0) !== (mine.state?.log.length ?? 0)) { left = `Match ${mate.id.slice(1)} is on a different hole, so this phone scores match ${gid.slice(1)} only`; with_ = null; }
        const cards = with_ ? pair.map(g => (g.id === gid ? mine : with_)) : [mine], was = { ...rec.rounds };
        dropSlots(rec, r.n);
        cards.forEach((c, k) => { rec.rounds[k ? `${r.n}+` : r.n] = { group: c.gid, roundId: null, done: false, ...(two || c.seen ? { side: c.seen?.side ?? st.side, dual: c.seen, borrowed: c.borrowed ?? {} } : {}) }; });   // known before the first card is sent
        try {
          const id = await app.startRound({ ...roundFor(rec, r, ...cards.map(c => [c.gid, c.order])), meId: rec.me, shift: cards[0].hole - offset - 1, date: r.date, state: cards.length > 1 ? bothStates(cards.map(c => c.state), offset + 1) : mine.state });
          slotsOf(rec, r.n).forEach(k => { rec.rounds[k].roundId = id; });
        } catch (e) { rec.rounds = was; throw e; }
        // Matches scored on their own here until now are part of the group's round
        if (with_) Object.values(was).filter(m => cards.some(c => c.gid === m.group) && m.roundId && !m.done && !m.lost && m.roundId !== rec.rounds[r.n].roundId).forEach(m => app.endRound(m.roundId));
        await keep(rec);
        const look = slotsOf(rec, r.n).find(k => Object.keys(rec.rounds[k].borrowed ?? {}).length);
        if (left) say(left);
        if (look) dual.check(rec, look);
      } catch (e) {
        if (btn.isConnected) { ready(); $('ts-err').textContent = e.message; }
      }
    }
    draw();
  }

  // The singles match that goes round with this one, when this phone should score both: not when its result is in
  function mateFor(rec, r, gid) {
    const mate = isCup(rec.live.t) ? teeGroup(r, gid).find(g => g.id !== gid) : null, known = id => rec.live.players.some(p => p.id === id);
    // On points no hole may be missing for one of the two, so they are only put together from the same hole
    const thru = g => rec.live.scores?.[r.n]?.[g]?.thru ?? 0;
    if (mate && onPoints(r.game) && thru(mate.id) !== thru(gid)) return null;
    return mate && !mate.award && mate.players.length && mate.players.every(known) && groupStates(rec.live, r.n).find(g => g.id === mate.id)?.state !== 'in' ? mate : null;
  }
  // What two matches have been sent so far, as one card of four scores. One of them can be further on than the other.
  function bothStates(two, start) {
    const n = Math.max(...two.map(x => x?.log.length ?? 0)), of = (e, k) => (e?.[k] ?? [null, null]).slice(0, 2);
    if (!n) return null;
    return { start, ld: {}, ntp: {}, log: Array.from({ length: n }, (_, j) => { const [a, b] = two.map(x => x?.log[j]); return { g: [...of(a, 'g'), ...of(b, 'g')], p: a?.p || b?.p ? [...of(a, 'p'), ...of(b, 'p')].map(Boolean) : null, pp: null }; }) };
  }
  // Everything the scoring screens need to play a group's round, worked out the same way on every phone.
  // cards: [id, players in order], and for two singles matches scored together a second one
  function roundFor(rec, r, ...cards) {
    const all = cards.map(c => roundOf(rec, r, ...c)), [a, b] = all;
    if (!b) return a;
    const both = k => [...a[k], ...b[k]], state = Object.fromEntries(Object.keys(a.plan.state).map(k => [k, [...a.plan.state[k], ...b.plan.state[k]]]));
    return { ...a, players: both('players'), from: both('from'), plan: { ...a.plan, game: onPoints(r.game) ? a.plan.game : { ...a.plan.game, format: 'singles' }, state }, tourn: { ...a.tourn, ids: [...a.tourn.ids, ...b.tourn.ids], groups: cards.map(c => c[0]), teeGroup: teeGroupNo(r, cards[0][0]) } };
  }
  function roundOf(rec, r, gid, order) {
    const { t, players } = rec.live, cupT = isCup(t), s = cupT ? cupSettings(t, r) : t.settings, game = gameById(s.game), { count } = holesOf(r);
    const who = order.map(id => players.find(p => p.id === id)), from = who.map(p => handicapFor(p, s, r)), flow = { ...s, size: who.length }, most = mostDrives(count, isPairsGame(game) ? 2 : who.length);
    ['drives', 'minDrives'].forEach(k => { if (flow[k] > most) flow[k] = most; });   // set for a smaller team
    return {
      flow, plan: roundPlan(flow, from, cupT ? count : 18), from, players: who, course: r.course, holes: r.holes,
      tourn: { code: rec.code, name: t.name, round: r.n, rounds: t.rounds.length, group: gid, ids: order, settings: s, ...(cupT ? { cup: { game: cupGame(r.game).title, blue: t.cup.teams.blue.name, red: t.cup.teams.red.name } } : {}) },
    };
  }
  // Who this phone is, for the server to choose its side. side: only counts from an organiser or that team's captain
  const whoAsks = (rec, side = null) => ({ id: rec.me, ...(rec.cap?.key ? { key: rec.cap.key } : {}), ...(side ? { side } : {}) });
  // One hole with scores the organiser has typed: what it is worth to everyone, as a scoring phone would send it
  async function scoreHole(rec, r, g, i, values) {
    const { offset } = holesOf(r), order = rec.live.scores[r.n][g.id].players.map(p => p.id), x = roundFor(rec, r, [g.id, order]), gs = await app.tryHole({ ...x, i, start: offset + i + 1, values });
    const card = groupCard(gs, { settings: x.tourn.settings, ids: order, group: g.id }), at = isCup(rec.live.t) ? 0 : i, own = holeStats(gs, x.tourn.settings), e = gs.log[0];
    return { g: e.grosses, k: holeKey(gs, e), u: card.units.map(u => [u.v[at], u.g?.[at] ?? null, 0]), ...(own ? { s: own.map(q => [q.gross[i], q.pts[i]]) } : {}) };
  }

  // A card sent by another phone, checked before it is played through again
  function cleanState(s, card, count) {
    const int = v => (Number.isInteger(v) && v >= -1 && v <= 20 ? v : null), flags = a => (Array.isArray(a) ? a.slice(0, 4).map(Boolean) : null);
    const log = s.log.slice(0, count).map(e => ({ g: (Array.isArray(e?.g) ? e.g.slice(0, 6) : []).map(int), p: flags(e?.p), pp: flags(e?.pp) }));
    // A hole conceded in a Scramble match has no scores, and says which pair conceded
    if (log.some(e => !e.g.length || (e.g.includes(null) && !(e.g.length === 5 && [0, 1].includes(e.g[4]) && !e.g.slice(2).includes(null))))) throw new Error('That card could not be read. Try again.');
    return { start: Number.isInteger(s.start) && s.start >= 1 && s.start <= 18 ? s.start : 1, log, ld: card.ld ?? {}, ntp: card.ntp ?? {} };
  }

  // ================================================================
  // SENDING SCORES
  // ================================================================
  const outbox = () => read(OUTBOX, {});
  // Scores that can still be sent. Those of a deleted tournament wait on the phone without holding anything up.
  const unsent = () => Object.values(outbox()).filter(o => !all.get(o.code)?.deletedAt).length;
  const pendingFor = (code, n) => Object.values(outbox()).find(o => o.code === code && o.round === roundNo(n)) ?? null;
  const boxKey = (rec, n) => `${rec.code}:${roundNo(n)}:${rec.rounds[n].group}`;   // for one card, when a phone sends two
  let sending = null, retry = null, misses = 0;   // misses: tries in a row that did not get through

  // A match that has been won needs no more holes
  const over1 = gs => !onPoints(gs.tourn.settings.cupGame) && matchRun(gs.log.map(e => e.result ?? 0), gs.numHoles ?? 18).over;
  // Called by app.js every time a tournament round is saved. Two singles matches scored together are sent as two cards.
  async function saved(gs, opts) {
    if (!isTwoMatches(gs)) { await savedOne(gs, opts); return; }
    await Promise.all(matchParts(gs).map((part, k) => savedOne(part, { ...opts, key: k ? `${gs.tourn.round}+` : gs.tourn.round, hold: true })));
    await flush();
  }
  // hold: the caller sends it
  async function savedOne(gs, { sent = null, key = gs.tourn?.round, hold = false } = {}) {
    const T = gs.tourn, rec = T && await get(T.code);
    if (!rec) return;
    const mine = rec.rounds[slotOf(rec, T.round, T.group) ?? key] ??= { group: T.group, roundId: null, done: false }, two = dualOn(rec);
    const count = gs.numHoles ?? 18, at = j => (j + (gs.holeShift ?? 0)) % count, had = mine.ks ?? {};
    mine.ks = Object.fromEntries(gs.log.map((e, j) => [at(j), holeKey(gs, e)]));
    // Remembered for when the check is switched on: these were scored without it
    if (!two) Object.entries(mine.ks).forEach(([i, k]) => { if (had[i] !== k) (mine.free ??= {})[i] = k; });
    if (mine.lost) { await keep(rec); return; }
    const card = { ...groupCard(gs, { settings: T.settings, ids: T.ids, group: T.group }), sent: sent ?? (mine.done && (gs.log.length >= (gs.numHoles ?? 18) || (!!T.settings.cup && over1(gs)))) };
    const own_ = holeStats(gs, T.settings);
    if (own_) card.per = own_;
    const state = { start: (gs.holeOffset ?? 0) + (gs.holeShift ?? 0) + 1, log: gs.log.map(e => ({ g: e.grosses, ...(e.pickups ? { p: e.pickups } : {}), ...(e.pairPickups ? { pp: e.pairPickups } : {}), k: holeKey(gs, e) })) };
    if (two) {
      // A borrowed hole that was changed here is this scorer's own entry now
      Object.entries(mine.borrowed ?? {}).forEach(([i, k]) => { if (mine.ks[i] !== k) { delete mine.borrowed[i]; if (isOff(mine.dual, i)) (mine.redo ??= {})[i] = 1; } });
      state.log.forEach((e, j) => { const i = at(j); if (mine.borrowed?.[i] != null) e.o = 0; if (mine.redo?.[i]) e.c = 1; if (mine.free?.[i] === e.k) e.f = 1; });
    }
    const same = JSON.stringify(two ? [card, state] : card);
    if (mine.last === same) { if (!hold) flush(); return; }
    mine.last = same; mine.card = card; mine.state = state;
    await queue(rec, T.round, T.group, card, state, hold);
  }
  async function queue(rec, round, group, card, state, hold = false) {
    const box = outbox(), key = `${rec.code}:${round}:${group}`;
    box[key] = { code: rec.code, round, group, card, state, no: (box[key]?.no ?? 0) + 1 };
    write(OUTBOX, box);
    own(rec, box[key]);
    keep(rec);
    paint();
    if (!hold) await flush();
  }
  // The other scorer's holes have been checked and are right: send this phone's card again as its own
  async function resend(rec, n) {
    const mine = rec.rounds[n];
    if (!mine?.state || mine.lost) return;
    mine.state.log.forEach(e => { delete e.o; }); delete mine.last;
    await queue(rec, roundNo(n), mine.group, mine.card, mine.state);
  }

  function flush() {
    if (!sending) { sending = sendAll().finally(() => { sending = null; paint(); }); if (unsent()) paint(); }
    return sending;
  }
  // keepalive: the phone finishes sending it even if it is locked or the app is closed. Browsers take 64 KB at most.
  const flying = new Map();   // box key → the number of the copy on its way
  function put(key, o, rec) {
    const name = rec.live?.players.find(p => p.id === rec.me)?.name ?? app.me()?.name ?? '', slot = slotOf(rec, o.round, o.group);
    const body = { scorer: phoneId(), name, card: { ...o.card, state: o.state }, ...whoAsks(rec, dualOn(rec) ? rec.rounds[slot]?.side : null) };
    flying.set(key, o.no);
    return api(`/${o.code}/card/${o.round}/${o.group}`, 'PUT', body, dualOn(rec) ? rec.secret : null, { rec, stay: JSON.stringify(body).length < 30000 })
      .finally(() => { if (flying.get(key) === o.no) flying.delete(key); });
  }
  // The phone is being locked or the app left: whatever is not on its way goes now. It stays in the outbox until flush() has had an answer.
  function parting() {
    if (!navigator.onLine) return;
    if (!sending) { flush(); return; }
    Object.entries(outbox()).forEach(([key, o]) => { const rec = all.get(o.code); if (rec && !rec.deletedAt && flying.get(key) !== o.no) put(key, o, rec).catch(() => {}); });
  }
  async function sendAll() {
    clearTimeout(retry);
    let went = null, sure = true;   // sure: nothing else changed that this phone would not be told of
    // Both matches of a tee group go together, once this phone has its place in each. True = try again later.
    const one = async key => {
      const o = outbox()[key], rec = o && await get(o.code);
      if (!o) return false;
      if (!rec) { const b = outbox(); delete b[key]; write(OUTBOX, b); return false; }
      if (rec.deletedAt) return false;   // kept, in case the organiser brings it back
      const slot = slotOf(rec, o.round, o.group);
      try {
        const got = await put(key, o, rec);
        misses = 0;
        const b = outbox(), mine = rec.rounds[slot];
        if (mine) { mine.sentAt = Date.now(); delete mine.err; }
        if (b[key]?.no === o.no) { delete b[key]; write(OUTBOX, b); }
        if (got.dual) { if (!dualOn(rec) && rec.live) rec.live.t.settings.dual = true; if (slot) await dual.heard(rec, slot, got.dual); }
        went = o.code;
      } catch (e) {
        if (e.code === 'deleted' && await markDeleted(rec, e.data.at)) return false;
        if (['taken', 'closed', 'no_group', 'not_found', 'not_scorer', 'line_up'].includes(e.code)) {
          // Trying again won't help. The scores stay on this phone.
          const b = outbox(); delete b[key]; write(OUTBOX, b);
          const mine = rec.rounds[slot];
          if (mine) { mine.err = e.code === 'not_found' ? DOWN : e.message; mine.lost = true; if (dualOn(rec) && ['taken', 'not_scorer'].includes(e.code)) mine.out = true; else if (e.code === 'taken' && mine.side) mine.lostOff = true; await keep(rec); if (mine.out) app.lostScoring(mine.roundId); }
          went = o.code; sure = false;
        } else return true;
      }
      return false;
    };
    const keys = Object.keys(outbox()), placed = key => { const o = outbox()[key], rec = o && all.get(o.code); return !!rec && (!dualOn(rec) || !!rec.rounds[slotOf(rec, o.round, o.group)]?.dual); };
    const now = keys.filter(placed);
    let missed = (await Promise.all(now.map(one))).some(Boolean);
    for (const key of keys) if (!missed && !now.includes(key)) missed = await one(key);
    if (missed) { retry = setTimeout(flush, Math.min(30000, waitFor(misses++, 1000))); return; }
    // While it is followed, the server says what this changed. Waiting for it here would hold up the next hole.
    if (went && !(sure && live.told(went))) { try { await refresh(went); } catch {} }
    if (went) drawSoon(went);
    if (unsent()) retry = setTimeout(flush, 150);
  }
  window.addEventListener('online', () => { misses = 0; clearTimeout(retry); flush(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') { parting(); return; }
    flush();
    if (view && isShown() && shown !== 'start') { const { code } = view; refresh(code).then(() => drawSoon(code)).catch(() => {}); }
    else { const T = app.round()?.tourn; if (T) refresh(T.code).then(paint).catch(() => {}); }
  });

  window.addEventListener('pagehide', parting);

  // ── Following the tournament on screen (js/live.js) ────────────
  // Pages that show it as it stands. Not those where something is being filled in.
  const screenIs = id => $(id)?.classList.contains('active');
  // The one tournament this phone has to keep up with right now. null = nothing live on screen, so nothing is asked.
  function onScreen() {
    if (hiddenNow() || !navigator.onLine) return null;
    const ok = rec => (rec?.live && rec.status !== 'finished' && !rec.gone && !isHidden(rec) ? rec.code : null);
    if (screenIs('screen-tourn')) {
      const rec = view && LIVE_PAGE.test(shown) && all.get(view.code), n = Number(/^(?:sky-\w+|match|group-\w+)-(\d+)/.exec(shown)?.[1]);
      // The round on the page has been approved, or every round has: it won't change
      return rec?.live && currentRound(rec.live.t) && !(n && rec.live.t.rounds[n - 1]?.status === 'closed') ? ok(rec) : null;
    }
    if (screenIs('screen-game') || screenIs('screen-end-round')) return ok(all.get(app.round()?.tourn?.code));
    if (!app.homeOn()) return null;
    const near = following().filter(ok), going = r => { const n = currentRound(r.live.t), here = n && r.rounds[n.n]; return !!n && (!!homeItem(r) || (here?.roundId && !here.done)); };
    return (waitingFor()[0] ?? near.find(going))?.code ?? null;
  }
  const live = createLive({
    want: onScreen, every: () => (screenIs('screen-tourn') ? 2000 : 5000),   // only when the connection does not hold
    rec: code => all.get(code), url: path => `${app.workerUrl}/t${path}`,
    async full(code) { const rec = await refresh(code).catch(e => { lookSoon(); throw e; }); if (rec.stale) throw new Error('offline'); arrived(rec, null); },
    // Only scores: put them into what is already here
    cards(code, news) {
      const rec = all.get(code);
      if (!rec?.live) return false;
      if (news.rev <= rec.rev) return true;
      take(rec, { ...rec.live, scores: withCards(rec.live.scores, news.cards), rev: news.rev });
      arrived(rec, news.cards);
      return true;
    },
    changed: () => paintSeen(),
  });
  let soon = null;
  function lookSoon() { clearTimeout(soon); soon = setTimeout(() => live.check(), 0); }
  function arrived(rec, cards) { drawSoon(rec.code); paint(); dual.news(rec, cards); lookSoon(); }

  // A page is never changed under a finger, while it is still scrolling, or behind a question. It waits for those.
  const glow = createGlow($('screen-tourn'));
  let down = 0, scrolled = 0, owed = null, drawing = null;   // down: when a finger was put on the page. Never waits long for one that was not seen to leave.
  const tourn = $('screen-tourn');
  tourn.addEventListener('touchstart', () => { down = Date.now(); }, { passive: true }); tourn.addEventListener('pointerdown', () => { down = Date.now(); });
  ['touchend', 'touchcancel'].forEach(k => tourn.addEventListener(k, e => { if (!e.touches.length) down = 0; }, { passive: true }));
  ['pointerup', 'pointercancel'].forEach(k => window.addEventListener(k, e => { if (e.pointerType !== 'touch') down = 0; }));
  tourn.addEventListener('scroll', () => { scrolled = Date.now(); }, { passive: true, capture: true });
  function drawSoon(code) { if (view?.code !== code) return; owed = code; clearTimeout(drawing); drawOwed(); }
  function drawOwed() {
    if (!owed || view?.code !== owed || !screenIs('screen-tourn')) { owed = null; return; }
    if (Date.now() - down < 6000 || Date.now() - scrolled < 250 || !isShown()) { drawing = setTimeout(drawOwed, 120); return; }
    owed = null; glow(() => view.draw(), () => shown);
  }
  // "Live. Updated 12s ago", counted on once a second while a live page is open
  function paintSeen() {
    const el = $('tn-seen'), rec = el && view && all.get(view.code);
    if (!el) return;
    const off = !navigator.onLine || rec?.stale, state = off ? 'off' : live.state(rec?.code), text = rec?.live && rec.status !== 'finished' && !isHidden(rec) && (state || off) ? liveText(state, rec.seenAt) : '';
    el.hidden = !text; el.classList.toggle('is-on', state === 'push');
    if (el.textContent !== text) el.textContent = text;
  }
  setInterval(() => { if (!hiddenNow() && screenIs('screen-tourn')) paintSeen(); }, 1000);
  document.addEventListener('visibilitychange', () => { if (hiddenNow()) live.stop(); else live.again(); });
  window.addEventListener('offline', () => { live.stop(); paintSeen(); });
  window.addEventListener('online', () => live.again());

  // With two scorers, how the last hole stands says more than that it was sent
  function withDual(gs, mine, box) {
    // Of two matches, the one with the most to settle speaks for both
    const rank = d => (d.bad ? 3 : d.wait ? 2 : d.sent.startsWith('✓') || !d.sent ? 0 : 1), all = isTwoMatches(gs) ? matchParts(gs).map(p => dual.status(p)).filter(Boolean).sort((a, b) => rank(b) - rank(a)) : [dual.status(gs)];
    const d = all[0] && { ...all[0], bar: all.map(x => x?.bar).filter(Boolean).sort((a, b) => (b.kind === 'bad') - (a.kind === 'bad'))[0] ?? null };
    return !d ? {} : { bar: d.bar, ...(!mine.lost && !sending && !box && d.sent ? { sent: d.sent, wait: d.wait, bad: d.bad } : {}) };
  }

  /** Matches in a singles group that this phone no longer scores: [true, false], with why. None when it is both. */
  function shutMatches(gs) {
    const T = gs?.tourn, rec = T && all.get(T.code), why = !rec?.live || !T.groups ? [] : T.groups.map(gid => { const m = rec.rounds[slotOf(rec, T.round, gid)]; return m?.lost ? m.err : rec.live.t.rounds.find(r => r.n === T.round)?.groups.find(g => g.id === gid)?.award ? `The organiser has settled match ${gid.slice(1)}` : ''; });
    return why.every(Boolean) ? [] : why;
  }
  // The state of play for the scoring screen: { title, sub, sent, bad, place(i) }
  function forRound(gs) {
    const T = gs?.tourn, rec = T && all.get(T.code);
    if (rec?.deletedAt) return { title: 'Tournament deleted', sub: 'The organiser deleted it', sent: 'Scores stay on this phone', bad: true, place: () => '' };
    if (rec?.live && isCup(rec.live.t)) {
      const gone = slotsOf(rec, T.round).map(k => rec.rounds[k]).find(m => m.lost), mine = (allLost(rec, T.round) ? gone : rec.rounds[T.round]) ?? {}, box = pendingFor(T.code, T.round);
      if (T.groups && !allLost(rec, T.round)) return { ...cup.forGroup(rec, T, matchParts(gs)), sent: sending ? 'Sending…' : box ? 'Saved on this phone. Not sent yet' : gs.log?.length ? 'Sent' : '', bad: false, wait: !!box && !sending, place: () => '', ...withDual(gs, {}, box) };
      return { ...cup.forRound(rec, T), sent: mine.lost ? mine.err : sending ? 'Sending…' : box ? 'Saved on this phone. Not sent yet' : gs.log?.length ? 'Sent' : '', bad: !!mine.lost, wait: !!box && !sending, place: () => '', ...withDual(gs, mine, box) };
    }
    if (!rec?.live) return T ? { title: 'Tournament leaderboard', sub: 'Tap to open it', sent: '', place: () => '' } : null;
    const { rows, low } = standings(rec.live), mine = rec.rounds[T.round] ?? {}, box = pendingFor(T.code, T.round);
    const row = i => rows.find(r => r.ids.includes(T.ids[i])), keys = [...new Set(T.ids.map((_, i) => row(i)).filter(r => r?.pos))].sort((a, b) => a.pos - b.pos);
    const short = rowName(rec.live.players), lead = rows.filter(r => r.pos === 1), show = n => (low ? signed(n) : plural(n, 'pt'));
    const waiting = box ? 'Saved on this phone. Not sent yet' : '';
    return {
      title: keys.length ? `${keys.slice(0, 2).map(r => `${short(r)} ${r.tied ? 'joint ' : ''}${ORD(r.pos)}`).join(', ')} overall` : 'Tournament leaderboard',
      sub: lead.length ? `${lead.length > 2 ? `${lead.length} players lead` : `${lead.map(short).join(' and ')} ${leadsWord(lead)}`} on ${show(lead[0].total)}${lead[0].now?.thru ? `, through ${lead[0].now.thru}` : ''}` : 'Nobody has a score yet',
      sent: mine.lost ? mine.err : sending ? 'Sending…' : waiting || (gs.log?.length ? 'Sent' : ''), bad: !!mine.lost, wait: !!box && !sending,
      place: i => { const r = row(i); return r?.pos ? `${r.tied ? 'T' : ''}${ORD(r.pos)}` : ''; }, ...withDual(gs, mine, box),
    };
  }
  // The team a pair plays for while scoring: side 0 is Blue or the home club. null outside a team match.
  function club(gs, side) {
    const T = gs?.tourn, key = TEAMS[side], team = all.get(T?.code)?.live?.t.cup?.teams?.[key], name = team?.name ?? T?.cup?.[key];
    return T?.cup && name ? { key, name, initials: initials(name), url: team?.crest ? `${app.workerUrl}/t/${T.code}/art/${key}/${team.crest}` : '' } : null;
  }
  const worst = ([a, b]) => (a && b ? a.map((x, i) => ['x', 'w', '1', 'p', 'o', '2', '-'].find(s => s === x || s === b[i])) : a ?? b);
  let painter = () => {};
  const paint = () => painter();

  // Results for this group on the finish page
  function finishing(gs) {
    const T = gs.tourn, rec = all.get(T.code), f = forRound(gs);
    if (!rec?.live) return null;
    const own = isTwoMatches(gs) ? [] : prizes({ ...rec.live, scores: { [T.round]: { [T.group]: groupCard(gs, { settings: T.settings, ids: T.ids, group: T.group }) } } }, T.round).filter(p => p.id), nm = firstNames(rec.live.players);
    return { place: f.place, prizes: own.map(p => ({ text: `${p.kind === 'ld' ? 'Longest drive' : 'Nearest the pin'}, hole ${p.hole}`, who: nm(p.id) })), bar: f.bar ?? null, lost: allLost(rec, T.round), err: rec.rounds[T.round]?.err };
  }
  // The scorer pressed Send. Returns the text to show.
  async function send(gs) {
    const T = gs.tourn, rec = await get(T.code);
    if (!rec) return;
    const mine = rec.rounds[T.round] ??= { group: T.group }, fixed = mine.done;
    slotsOf(rec, T.round).forEach(k => { if (rec.rounds[k].roundId === mine.roundId) rec.rounds[k].done = true; });
    mine.done = true; mine.tell = 'new'; hold = Date.now() + 30000;
    await keep(rec);
    await Promise.race([saved(gs, { sent: true }).then(() => (pendingFor(T.code, T.round) && navigator.onLine ? flush() : null)), new Promise(r => setTimeout(r, 9000))]);
    // A fix to a card already sent needs no pop-up, unless it did not get there
    if (fixed && !allLost(rec, T.round) && !pendingFor(T.code, T.round)) { delete mine.tell; await keep(rec); say('Scores sent'); }
  }
  // ================================================================
  // THE END OF A ROUND: are my scores in, is everything in, what happens next?
  // ================================================================
  // rec.rounds[n].tell: 'new' until the pop-up has been answered, 'wait' while the scores are still to be sent.
  // rec.asked[n]: the organiser has been told that every score is in. The Home card stays until the round is approved.
  let pop = null;                 // { code, n, kind, left, mine, el }
  let hold = 0;                   // the finish page is still sending: no pop-up until it has moved on
  const sawOut = new Set();       // rounds seen unfinished while the app was in front, as code:n
  const putOff = new Set();       // Home cards closed with Later on this visit, as code:n
  const hiddenNow = () => document.visibilityState !== 'visible';
  const outOf = (rec, n) => groupStates(rec.live, n).filter(g => g.state !== 'in');
  const over = (rec, n) => { const r = rec.live.t.rounds[n - 1]; return rec.live.t.status === 'finished' || !r || roundClosed(r); };
  const allIn = (rec, n) => !over(rec, n) && groupStates(rec.live, n).length > 0 && !outOf(rec, n).length && !pendingFor(rec.code, n) && !allLost(rec, n);
  function kindOf(rec, n) {
    if (allLost(rec, n)) return 'lost';
    if (pendingFor(rec.code, n)) return 'saved';
    if (over(rec, n)) return null;
    return !mayClose(rec) ? 'player' : allIn(rec, n) ? 'ready' : 'waiting';
  }

  function popText(rec, n, { kind, left }) {
    const { t } = rec.live, name = t.name, final = n === t.rounds.length, plain = final ? 'the final round' : `round ${n}`;
    const watch = main => ({ label: isCup(t) ? 'View the board' : 'View live leaderboard', main, run: () => board(rec, { from: null }) }), out = main => ({ label: 'Back to Home', main, run: goHome });
    const cupT = isCup(t), two = slotsOf(rec, n).length > 1, mine_ = two ? 'Both match results are in' : cupT ? 'Your match result is in' : 'Your group’s scores are in', of = k => (cupT ? matches(k) : plural(k, 'group'));
    return {
      ready: { title: final ? 'All scores are in — tournament complete' : 'All scores are in', text: final ? `The final round of ${name} is complete. Review the final results and approve them when you’re ready.` : `Round ${n} of ${name} is complete. Review the results and approve them when you’re ready.`,
        buttons: [{ label: 'Review & approve results', main: true, run: () => closePage(rec) }, { label: 'Later', run: goHome }] },
      waiting: { title: 'Scores sent', text: `${mine_}. Waiting for ${of(left)} to finish${final ? ' the final round' : ''}. We’ll let you know here when all scores are in.`, buttons: [watch(true), out()] },
      player: { title: 'Scores sent', text: `${dual.alertText(rec, n) ? `${dual.alertText(rec, n)} Settle it with the other scorer. ` : ''}Thanks — ${mine_[0].toLowerCase()}${mine_.slice(1)}. The organiser ${isClub(t) ? 'or a captain ' : ''}will approve the ${final ? 'final ' : ''}results. You can view the tournament any time from Home.${final ? '' : ` Round ${n + 1} will appear on Home once round ${n} has been approved.`}`, buttons: [out(true), watch()] },
      saved: { title: 'Scores saved on this phone', text: `Your ${cupT && !two ? 'match' : 'group’s'} scores for ${plain} have not been sent yet. They’ll send when you’re back online, so there is no need to enter them again.`, buttons: [out(true)] },
      lost: { title: 'Scores not sent', text: `${rec.rounds[n]?.err ?? 'These scores could not be sent.'}. Your card is kept in History on this phone. Speak to the organiser if it should count.`.replace(/([.!?])\./, '$1'), buttons: [out(true), watch()] },
    }[kind];
  }
  // Only a button closes it: no timer, and a tap outside does nothing
  function showPop(rec, n, kind) {
    if (!kind) return;
    const left = kind === 'waiting' ? outOf(rec, n).length : 0, mine = !!rec.rounds[n]?.done;
    if (pop && (pop.code !== rec.code || pop.n !== n)) return;
    if (pop?.kind === kind && pop.left === left) return;
    const el = pop?.el ?? document.body.appendChild(Object.assign(document.createElement('div'), { className: 'su-shade app-ask tn-pop open' }));
    pop = { code: rec.code, n, kind, left, mine, el };
    const { title, text, buttons } = popText(rec, n, pop);
    el.innerHTML = `<div class="sheet su-sheet" role="alertdialog" aria-modal="true" aria-label="${esc(title)}" tabindex="-1"><small class="tn-pop-in">${esc(rec.live.t.name)}, round ${n} of ${rec.live.t.rounds.length}</small><h2>${esc(title)}</h2>
      ${kind === 'ready' && mine ? `<p class="tn-pop-ok">✓ Your ${slotsOf(rec, n).length > 1 ? 'match results were' : isCup(rec.live.t) ? 'match result was' : 'group’s scores were'} sent</p>` : ''}<p>${esc(text)}</p>
      ${buttons.map((b, i) => `<button type="button" data-i="${i}" class="${b.main ? 'su-next' : 'su-second'}">${esc(b.label)}</button>`).join('')}</div>`;
    el.onclick = async e => {
      const b = e.target.closest('[data-i]');
      if (!b) return;
      const now = all.get(rec.code) ?? rec, done = now.rounds[n];
      closePop();
      if (done?.tell) { if (kind === 'saved') done.tell = 'wait'; else delete done.tell; }
      if (kind === 'ready') (now.asked ??= {})[n] = true;
      keep(now);
      buttons[Number(b.dataset.i)].run();
      setTimeout(() => all.forEach(notice), 0);   // another tournament may have been waiting its turn
    };
    el.firstElementChild.focus({ preventScroll: true });
  }
  function closePop() { pop?.el.remove(); pop = null; }
  // Someone in the middle of scoring another game stays there
  function goHome() { if (!$('screen-game').classList.contains('active')) app.goHome(); }

  // Called whenever there is something new about a tournament. Shows, updates or clears the pop-up and the Home card.
  let again = null;
  function notice(rec) {
    if (!rec?.live || !inIt(rec) || isHidden(rec)) return;
    if (app.homeOn()) paintHome();
    if (pop) {
      if (pop.code !== rec.code) return;
      const kind = kindOf(rec, pop.n);
      if (kind) { if (pop.kind !== 'ready' && !(kind === 'saved' && pop.kind !== 'saved')) showPop(rec, pop.n, kind); return; }
      if (pop.kind === 'ready' || (pop.kind === 'waiting')) {   // approved on another phone
        const { n } = pop; closePop();
        if (rec.rounds[n]?.tell) { delete rec.rounds[n].tell; keep(rec); }
        say(`Round ${n} has been approved`);
      } else if (pop.kind === 'saved') showPop(rec, pop.n, 'player');
      return;
    }
    if (hiddenNow() || Date.now() < hold || cup.popOpen()) return;
    const wait = () => { clearTimeout(again); again = setTimeout(() => all.forEach(notice), 1500); };
    const busy = () => !!document.querySelector('.su-shade.open, .modal-overlay.open, #hcp-check-overlay') || (isShown() && shown === 'start');
    for (const [n, r] of Object.entries(rec.rounds)) {
      if (!r.tell) continue;
      const kind = kindOf(rec, Number(n));
      if (!kind) { delete r.tell; keep(rec); continue; }
      if (kind === 'saved' && r.tell === 'wait') continue;
      if (busy()) wait(); else showPop(rec, Number(n), kind);
      return;
    }
    const n = currentRound(rec.live.t)?.n;
    // Ryder Cup pairings have just come out: tell everyone who is not in the middle of scoring
    if (isCup(rec.live.t) && cup.wantsPop(rec) && !$('screen-game').classList.contains('active')) { if (busy()) wait(); else if (cup.notice(rec)) return; }
    if (!n || !mayClose(rec) || rec.asked?.[n] || !allIn(rec, n)) return;
    // Already looking at the approve page, or just back on Home, where the card says it
    if ((isShown() && shown === `close-${rec.code}`) || (app.homeOn() && !sawOut.has(`${rec.code}:${n}`))) { (rec.asked ??= {})[n] = true; keep(rec); return; }
    if (busy()) wait(); else showPop(rec, n, 'ready');
  }
  // The finish page has closed and the tournament page is behind: say what happened
  async function tell({ code, round }) {
    hold = 0;
    const rec = await get(code);
    if (rec && isHidden(rec)) { if (rec.rounds[round]) delete rec.rounds[round].tell; await keep(rec); return; }
    if (rec?.live && rec.rounds[round]?.tell) { const kind = kindOf(rec, round); if (kind) showPop(rec, round, kind); else { delete rec.rounds[round].tell; keep(rec); say('Scores sent'); } }
  }

  // ── Home: what each tournament is waiting for ──────────────────
  const following = () => [...all.values()].filter(r => r.live && inIt(r) && !isHidden(r)).sort((a, b) => (b.live.t.createdAt ?? b.seenAt) - (a.live.t.createdAt ?? a.seenAt));
  function homeItem(rec) {
    const { t } = rec.live, r = currentRound(t), org = isOrg(rec);
    if (rec.gone) return null;
    if (t.status === 'finished') return rec.follow && !rec.seenFinal ? { a: 'open', sub: 'The final results are in', tag: 'Results' } : null;
    if (!r) return null;
    const last = t.rounds.filter(roundClosed).pop(), begun = roundStarted(rec.live, r), here = rec.rounds[r.n];
    if (!begun && !last && !isCup(t)) return null;
    if (!rec.follow) { rec.follow = true; keep(rec); }
    if (allIn(rec, r.n) && mayClose(rec)) return { a: 'approve', n: r.n, ready: true, sub: `Round ${r.n}: all scores are in`, tag: 'Ready to approve' };
    if (allLost(rec, r.n)) return { a: 'open', sub: `Round ${r.n}: this phone’s scores were not sent` };
    if (pendingFor(rec.code, r.n) && here?.done) return { a: 'open', sub: `Round ${r.n}: scores saved here, not sent yet`, tag: 'Not sent', kind: 'amber' };
    if (here?.roundId && !here.done) return null;   // the Continue card at the top is this round
    if (isCup(t)) return cup.homeItem(rec);
    if (!begun) return { a: 'open', sub: `Round ${last.n} results are in. Round ${r.n} is open`, tag: 'Results' };
    if (org) return { a: 'open', sub: `Round ${r.n}: waiting for ${plural(outOf(rec, r.n).length, 'group')} to finish`, tag: 'LIVE' };
    return { a: 'board', sub: here?.done ? `Round ${r.n}: your scores are in. Live leaderboard` : `Round ${r.n}: live leaderboard`, tag: 'LIVE' };
  }
  function paintHome() {
    const el = $('home-tourn'), items = following().map(rec => ({ rec, it: homeItem(rec) })).filter(x => x.it);
    const isCard = x => x.it.ready && !putOff.has(`${x.rec.code}:${x.it.n}`);
    const cards = items.filter(isCard), rows = items.filter(x => !isCard(x)).sort((a, b) => !!(b.it.ready || b.it.first) - !!(a.it.ready || a.it.first)).slice(0, 3);
    const html = cup.banners() + cards.map(({ rec, it }) => `<div class="tn-hero on-dark"><small>${esc(rec.live.t.name)}, round ${it.n}</small><h2>All scores are in${it.n === rec.live.t.rounds.length ? ' — tournament complete' : ''}</h2><button type="button" class="su-next" data-a="approve" data-v="${rec.code}">Review &amp; approve results</button><button type="button" class="tn-later" data-a="later" data-v="${rec.code}:${it.n}">Later</button></div>`).join('')
      + rows.map(({ rec, it }) => `<button type="button" class="home-wide" data-a="${it.a}" data-v="${rec.code}"><span><b>${esc(rec.live.t.name)}</b><small>${it.raw ? it.sub : esc(it.sub)}</small></span>${it.tag ? tag(it.tag, it.kind ?? 'lime') : chevron}</button>`).join('');
    if (el.dataset.html === html) return;
    el.dataset.html = html; el.innerHTML = html; el.hidden = !html;
    el.onclick = e => {
      const b = e.target.closest('[data-a]'), rec = b && all.get(b.dataset.v);
      if (!b) return;
      if (b.dataset.a === 'later') { putOff.add(b.dataset.v); paintHome(); }
      else if (b.dataset.a === 'approve') closePage(rec);
      else if (b.dataset.a === 'board' || b.dataset.a === 'pairs') board(rec, { from: null });
      else if (b.dataset.a === 'capt') enterCaptain(rec);
      else if (b.dataset.a === 'pick') { mark(); cup.pick(rec, rec.cap.team, 'captain'); }
      else open(rec.code);
    };
  }
  // Home is on screen: show what is known, then ask for the latest
  async function atHome() {
    paintHome();   // at once, so an old card is never seen
    await loadAll();
    paintHome(); lookMine(); lookNews();
    const ask = following().filter(r => r.status !== 'finished' && !r.gone && (r.follow || homeItem(r)) && Date.now() - r.seenAt > 5000).slice(0, 5);
    await Promise.allSettled(ask.map(r => refresh(r.code).catch(() => {}).then(() => notice(all.get(r.code)))));
    lookAgain(() => app.homeOn() && paintHome());
    if (app.homeOn()) paintHome();
  }
  // An organiser whose own card is in is told about the last group
  // Everyone in a Ryder Cup is told when the pairings come out
  const waitingFor = () => following().filter(r => {
    if (r.gone) return false;
    if (r.status !== 'finished' && isCup(r.live.t) && cup.waiting(r)) return true;
    const now = mayClose(r) && r.status !== 'finished' ? currentRound(r.live.t) : null, here = now && r.rounds[now.n];
    return now && roundStarted(r.live, now) && (pop?.code === r.code || !allIn(r, now.n)) && !(here?.roundId && !here.done);
  }).slice(0, 3);
  document.addEventListener('visibilitychange', () => {
    if (hiddenNow()) { shelve(); sawOut.clear(); putOff.clear(); cup.clearLater(); return; }
    if (app.homeOn()) atHome(); else waitingFor().forEach(r => refresh(r.code).catch(() => {}));
  });

  // The round was cancelled on this phone: let someone else score the group
  async function dropped(gs) {
    const T = gs?.tourn, rec = T && await get(T.code);
    if (!rec) return;
    const mine = (T.groups ?? [T.group]).filter(gid => !rec.rounds[slotOf(rec, T.round, gid)]?.lost), b = outbox();
    (T.groups ?? [T.group]).forEach(gid => { delete b[`${T.code}:${T.round}:${gid}`]; }); write(OUTBOX, b);
    dropSlots(rec, T.round);
    mine.forEach(gid => { delete rec.live?.scores?.[T.round]?.[gid]; delete rec.live?.claims?.[T.round]?.[gid]; });
    await keep(rec);
    const two = dualOn(rec);
    Promise.all(mine.map(gid => api(`/${T.code}/claim/${T.round}/${gid}`, 'DELETE', { scorer: phoneId(), wipe: true }))).then(() => (two ? refresh(T.code) : null)).catch(() => {});
  }

  // ================================================================
  // THE LEADERBOARD
  // ================================================================
  const leadsWord = rows => (rows.length > 1 || rows[0].name.includes(' & ') ? 'lead' : 'leads');
  const showTotal = (low, n) => (low ? signed(n) : String(n));
  const scoreCell = (p, i, low) => { const v = p?.raw[i]; return v == null ? null : { v, text: low ? signed(v) : String(v), pickup: !!p.up?.[i] }; };

  function rowHtml(rec, s, r, { sub, round = null } = {}) {
    const me = rec.me && r.ids.includes(rec.me);
    return `<button type="button" class="res-row${r.pos === 1 ? ' first' : ''}${me ? ' is-me' : ''}" data-a="who" data-v="${esc(r.key)}"><span class="res-pos">${r.pos ? `${r.tied ? 'T' : ''}${r.pos}` : '–'}</span><span class="res-id"><b>${esc(r.name)}</b><small>${sub ?? ''}</small></span><span class="res-score"><b>${r.started ? showTotal(s.low, r.total) : '–'}</b></span></button>`;
  }
  // Four columns of one round, hole by hole, through the shared board
  function holesModel(rec, s, n, rows) {
    const rd = rec.live.t.rounds.find(r => r.n === n), { offset, count } = holesOf(rd), low = s.low, tee = rd.course?.tee, nm = firstNames(rec.live.players);
    const per = rows.map(r => r.per.find(p => p.n === n)), lines = [];
    let nine = [];
    for (let i = 0; i < count; i++) {
      const h = offset + i, vals = per.map(p => p?.raw[i] ?? null), seen = vals.filter(v => v != null), best = seen.length > 1 ? (low ? Math.min(...seen) : Math.max(...seen)) : null;
      const line = { i, n: h + 1, par: tee?.par[h], si: tee?.si[h], played: seen.length > 0, current: false, edited: false, right: '', cells: per.map((p, k) => { const c = scoreCell(p, i, low); return c && { ...c, win: best != null && vals[k] === best && seen.filter(v => v === best).length === 1 }; }) };
      lines.push(line); nine.push(line);
      if ((h + 1) % 9 === 0) { lines.push({ nine: h < 9 ? 'OUT' : 'IN', par: nine.reduce((t, x) => t + (Number(x.par) || 0), 0), cells: per.map((_, k) => { const got = nine.map(x => x.cells[k]).filter(Boolean); return got.length ? showTotal(low, got.reduce((t, c) => t + c.v, 0)) : null; }) }); nine = []; }
    }
    return { cols: rows.map(r => ({ label: r.ids.length > 1 ? r.name.replace(' & ', '/') : nm(r.ids[0]), total: r.started ? showTotal(low, r.total) : '–', key: r.key })), right: null, rows: lines, legend: `${low ? 'Net score to par' : 'Points'} on each hole. Shaded = best of these on the hole.`, anyEdited: false };
  }

  function board(rec, { from = backTo, tab = 'holes' } = {}) {
    backTo = from === 'close' ? null : from;
    if (isCup(rec.live.t)) { cup.session(rec, null, { from }); return; }
    const st = { tab, n: null, pick: null };
    const draw = () => {
      rec = all.get(rec.code) ?? rec;
      const t = rec.live.t, s = standings(rec.live), going = currentRound(t), begun = t.rounds.filter(r => roundClosed(r) || Object.values(rec.live.scores?.[r.n] ?? {}).some(c => c.thru > 0));
      const n = st.n ?? (begun[begun.length - 1] ?? t.rounds[0]).n, lead = s.rows.filter(r => r.pos === 1), final = t.status === 'finished';
      const top = s.rows.filter(r => r.pos).slice(0, 4), me = s.rows.find(r => r.ids.includes(rec.me));
      const cols = top.length ? top : s.rows.slice(0, 4), thru = Math.max(0, ...s.rows.map(r => r.per.find(p => p.n === n)?.thru ?? 0));
      const live = going && Object.values(rec.live.scores?.[going.n] ?? {}).some(c => c.thru > 0);
      const leadText = !lead.length ? 'No scores yet' : lead.length > 2 ? `${lead.length} level at the top` : `${lead.map(rowName(rec.live.players)).join(' and ')} ${final ? 'won' : leadsWord(lead)}`;
      const sub = r => { const now = r.per.find(p => p.n === going?.n); return [r.sub ? esc(r.sub) : '', r.per.length > 1 ? r.per.map(p => showTotal(s.low, p.total)).join(' and ') : '', now && going.groups.some(g => r.ids.some(id => g.players.includes(id)) && dual.unsureText(rec, going, g.id)) ? '⚠ provisional' : '', now?.thru ? (now.thru >= now.count ? 'finished' : `through ${now.thru}`) : r.started ? '' : 'not started', r.behind ? `${r.behind} behind` : ''].filter(Boolean).join(', '); };
      page({
        key: `board-${rec.code}-${st.tab}`, title: t.name, pill: rec.stale || !navigator.onLine ? 'OFFLINE' : final ? 'FINAL' : live ? 'LIVE' : '',
        meta: seenText(rec) || `${gameName(t.settings)}, ${plural(rec.live.players.length, 'player')}`, back: () => (from === 'round' ? app.toScoring() : from === 'close' && currentRound(rec.live.t) ? closePage(rec) : home(rec)),
        lead: `<div class="tn-now"><div><b>${esc(leadText)}</b>${lead.length ? `${showTotal(s.low, lead[0].total)}${s.low ? '' : ' pts'}` : ''}${thru && !final ? `, through ${thru}` : ''}</div><button type="button" data-a="share">Share</button></div>`,
        body: `${seg('tab', [['holes', 'Hole by hole'], ['all', 'Standings'], ...(prizeList(rec).length ? [['prizes', 'Prizes']] : [])], st.tab)}
          ${doubtNote(rec, going)}
          ${st.tab === 'holes' ? `${t.rounds.length > 1 && begun.length > 1 ? `<div class="su-gap">${seg('n', begun.map(r => [r.n, `Round ${r.n}`]), n)}</div>` : ''}
            <div class="tn-board">${boardHtml(holesModel(rec, s, n, cols))}</div>
            ${me && !cols.includes(me) ? `${label('You')}${rowHtml(rec, s, me, { sub: sub(me) })}` : ''}
            ${s.rows.length > cols.length ? `<button type="button" class="su-second tn-wide" data-a="all">See all ${s.rows.length} ${isTeamGame(gameById(t.settings.game)) ? 'teams' : isPairsGame(gameById(t.settings.game)) ? 'pairs' : 'players'}</button>` : ''}` : ''}
          ${st.tab === 'all' ? `<div class="su-gap">${s.rows.map(r => rowHtml(rec, s, r, { sub: sub(r) })).join('')}</div><p class="su-lead">Tap anyone to see their holes.</p>` : ''}
          ${st.tab === 'prizes' ? `<div class="su-gap">${prizeCard(rec)}</div>` : ''}`,
        foot: from === 'round' ? footer('Back to scoring', { a: 'score' }) : '', nav: from !== 'round',
        segs: { tab: v => { st.tab = v; draw(); }, n: v => { st.n = Number(v); draw(); } },
        on: { all: () => { st.tab = 'all'; draw(); }, score: () => app.toScoring(), who: v => player(rec, v, draw), share: () => shareStandings(rec) },
        wire: el => {
          el.querySelectorAll('.tn-board [data-col]').forEach(b => b.addEventListener('click', () => player(rec, cols[Number(b.dataset.col)].key, draw)));
          el.querySelectorAll('.tn-board [data-hole]').forEach(b => b.addEventListener('click', () => holeSheet(rec, s, n, Number(b.dataset.hole))));
        },
      });
    };
    view = { code: rec.code, draw }; draw();
    refresh(rec.code).then(() => { if (view?.draw === draw && isShown()) draw(); }).catch(() => {});
  }
  // Holes the two scorers of a group have entered differently: the leaderboard could still change
  function doubtNote(rec, r) {
    const got = r ? r.groups.map(g => ({ g, text: dual.unsureText(rec, r, g.id) })).filter(x => x.text) : [];
    return got.length ? `<div class="su-note is-amber tn-first"><b>⚠ Provisional</b><span>${got.map(({ g, text }) => `Group ${g.id.slice(1)}: ${text[0].toLowerCase()}${text.slice(1)} between its two scorers.`).join(' ')}</span></div>` : '';
  }
  // Everyone's score on one hole, best first
  function holeSheet(rec, s, n, i) {
    const rd = rec.live.t.rounds.find(r => r.n === n), h = holesOf(rd).offset + i, dir = s.low ? 1 : -1;
    const got = s.rows.map(r => ({ r, p: r.per.find(p => p.n === n) })).filter(x => x.p?.raw[i] != null).sort((a, b) => (a.p.raw[i] - b.p.raw[i]) * dir);
    const mark = prizes(rec.live, n).filter(p => p.hole === h + 1 && p.id), nm = firstNames(rec.live.players);
    sheet({ title: `Hole ${h + 1}`, text: [rd.course ? `Par ${rd.course.tee.par[h]}, stroke index ${rd.course.tee.si[h]}` : '', ...mark.map(p => `${p.kind === 'ld' ? 'Longest drive' : 'Nearest the pin'}: ${nm(p.id)}, ${prizeText(p)}`)].filter(Boolean).join('. '),
      html: got.length ? `<div class="su-card tn-scroll">${got.map(({ r, p }) => `<div class="su-row"><span class="su-id"><b>${esc(r.name)}</b><small>${p.up?.[i] ? 'Picked up' : typeof p.g?.[i] === 'number' ? `Gross ${p.g[i]}` : esc(r.sub ?? '')}</small></span><b>${s.low ? signed(p.raw[i]) : plural(p.raw[i], 'pt')}</b></div>`).join('')}</div>` : '<p>Nobody has played it yet.</p>', buttons: [{ label: 'Close', quiet: true }] });
  }
  // One player, pair or team: every hole of every round
  function player(rec, key, back, under = view) {
    const s = standings(rec.live), r = s.rows.find(x => x.key === key), t = rec.live.t;
    if (!r) return;
    const p = r.ids.length === 1 ? rec.live.players.find(x => x.id === r.ids[0]) : null, was = under;
    const goBack = () => { view = was; back(); };
    view = { code: rec.code, draw: () => player(all.get(rec.code) ?? rec, key, back, was) };
    page({
      key: `who-${key}`, title: r.name, meta: [r.pos ? `${r.tied ? 'Joint ' : ''}${ORD(r.pos)}` : 'Not started', p ? `index ${app.fmtIndex(p.adj ?? p.hcp)}${p.adj != null && p.adj !== p.hcp ? `, was ${app.fmtIndex(p.hcp)}` : ''}` : r.sub].filter(Boolean).join(', '), back: goBack,
      lead: `<div class="res-top"><div class="res-lbl"><small>${s.low ? 'Net to par' : 'Points'}</small><b>${r.per.length > 1 ? `${plural(r.per.length, 'round')}` : 'Total'}</b></div><div class="res-val"><b>${r.started ? showTotal(s.low, r.total) : '–'}</b></div></div>`,
      body: r.per.length ? [...r.per].reverse().map(x => {
        const rd = t.rounds.find(q => q.n === x.n), m = holesModel(rec, s, x.n, [r]);
        const gross = x.g?.some(v => typeof v === 'number');
        if (gross) { m.cols = [{ label: 'Gross', total: String(x.gross), key: null }, { label: s.low ? 'To par' : 'Points', total: showTotal(s.low, x.total), key: null }]; m.rows.forEach(l => { const k = l.nine ? null : l.i; l.cells = l.nine ? [m.rows.filter(q => !q.nine && (l.nine === 'OUT' ? q.n <= 9 : q.n > 9)).reduce((n, q) => n + (Number(x.g[q.i]) || 0), 0) || null, l.cells[0]] : [typeof x.g[k] === 'number' ? { v: x.g[k], pickup: !!x.up?.[k] } : null, l.cells[0]]; }); }
        m.legend = x.closed && x.thru < x.count ? `Round closed with ${plural(x.count - x.thru, 'hole')} missing${missingHole(t.settings) ? `, each scored as ${signed(missingHole(t.settings))}` : ', scored as no points'}.` : gross ? 'P = picked up.' : `${s.low ? 'Net score to par' : 'Points'} on each hole.`;
        return `${label(`Round ${x.n}${rd.course ? `, ${esc(rd.course.name)}` : ''}`, x.thru < x.count && !x.closed ? `Through ${x.thru}` : '')}<div class="tn-board is-one">${boardHtml(m).replace('<span> Tap a hole for detail.</span>', '')}</div>`;
      }).join('') : '<div class="empty-card"><b>No scores yet</b><p>They appear here hole by hole.</p></div>',
    });
  }
  const prizeText = p => (p.kind === 'ld' ? `${p.value} yds` : `${p.value} cm`);
  const prizeList = rec => { const t = rec.live.t; return prizes(rec.live).filter(p => p.round <= (currentRound(t)?.n ?? t.rounds.length)); };
  function prizeCard(rec) {
    const nm = firstNames(rec.live.players), many = rec.live.t.rounds.length > 1;
    return `<div class="su-card">${prizeList(rec).map(p => `<div class="su-row"><span class="su-id"><b>${p.kind === 'ld' ? 'Longest drive' : 'Nearest the pin'}</b><small>${many ? `Round ${p.round}, hole` : 'Hole'} ${p.hole}</small></span><span class="tn-win">${p.id ? `<b>${esc(nm(p.id))}</b><small>${prizeText(p)}</small>` : '<small>Not marked</small>'}</span></div>`).join('')}</div>`;
  }
  function shareStandings(rec) {
    const s = standings(rec.live), t = rec.live.t, done = t.status === 'finished', rows = s.rows.filter(r => r.pos).slice(0, done ? 5 : 10);
    share({ title: t.name, text: [`${t.name}${done ? ', final result' : ''}`, ...rows.map(r => `${r.tied ? 'T' : ''}${r.pos}. ${r.name} ${showTotal(s.low, r.total)}${s.low ? '' : ' pts'}`)].join('\n'), url: linkFor(rec.code) });
  }

  // ================================================================
  // BETWEEN ROUNDS, AND THE RESULT
  // ================================================================
  function between(rec, n) {
    if (isCup(rec.live.t)) { cup.home(rec); return; }
    view = { code: rec.code, draw: () => between(all.get(rec.code), n) };
    const { t } = rec.live, s = standings(rec.live, { upTo: n }), next = t.rounds.find(r => r.n === n + 1), top = s.rows.filter(r => r.pos === 1), org = isOrg(rec), rd = t.rounds.find(r => r.n === n);
    const mine = editable(t, rd) && rec.rounds[n]?.roundId && !rec.rounds[n].lost;
    const need = next && !roundClosed(next) && !next.groups.some(g => g.players.length);
    page({
      key: `between-${rec.code}`, title: `Round ${n} closed`, meta: t.name, back: () => home(rec),
      lead: `<div class="res-top"><div class="res-lbl"><small>${top.length > 1 ? 'Level' : 'Leads'} after round ${n}</small><b>${esc(list(top.slice(0, 3).map(rowName(rec.live.players))))}</b></div><div class="res-val"><b>${top.length ? showTotal(s.low, top[0].total) : ''}</b><small>${s.low ? 'to par' : 'pts'}</small></div></div>`,
      body: `${s.rows.slice(0, 4).map(r => rowHtml(rec, s, r, { sub: [r.ids.length === 1 && groupOf(rd, r.ids[0]) ? `Group ${groupOf(rd, r.ids[0]).id.slice(1)}` : esc(r.sub ?? ''), r.behind ? `${r.behind} behind` : r.why ? `on ${r.why}` : ''].filter(Boolean).join(', ') })).join('')}
        ${s.rows.length > 4 ? `<button type="button" class="su-second tn-wide" data-a="board">See all ${s.rows.length}</button>` : '<button type="button" class="su-second tn-wide" data-a="board">Hole by hole</button>'}
        ${next ? `${label('Next')}<div class="su-card"><div class="su-row"><span class="su-id"><b>Round ${next.n}, ${esc(next.course?.name ?? 'course to be picked')}</b><small>${[dayText(next.date), next.course ? teeTag(app.teeOf(next.course)) : ''].filter(Boolean).join(' ') || 'No date set'}</small>${prov(next.course)}</span></div></div>` : ''}
        ${changes(rec, n)}
        ${mine ? `<button type="button" class="su-second tn-wide" data-a="fix">Fix a score in round ${n}</button>` : editable(t, rd) ? '' : `<p class="su-lead su-gap">Round ${n} is closed, so its scores can’t be changed.</p>`}
        <button type="button" class="su-second tn-wide" data-a="share">Share standings</button>`,
      foot: need && org ? footer(`Set up round ${next.n} groups`, { note: isTeamGame(gameById(t.settings.game)) ? 'The teams stay the same' : 'Keep the same groups or redraw by position' }) : footer('Go to tournament', { a: 'home' }),
      on: { fix: () => fix(rec, n), next: () => nextGroups(rec), home: () => home(rec), board: () => board(rec, { from: null }), share: () => shareStandings(rec), who: v => player(rec, v, () => between(rec, n)) },
    });
  }
  function changes(rec, n) {
    const got = rec.live.players.map(p => ({ p, c: p.changes?.filter(c => c.n === n).pop() })).filter(x => x.c && x.c.before !== x.c.after);
    return got.length ? `${label(`Handicap changes after round ${n}`)}<div class="su-card">${got.map(({ p, c }) => `<div class="su-row"><span class="su-id"><b>${esc(p.name)}</b></span><span class="tn-win"><b>${app.fmtIndex(c.before)} to ${app.fmtIndex(c.after)}</b></span></div>`).join('')}</div>` : '';
  }

  function finalPage(rec) {
    if (!rec.seenFinal) { rec.seenFinal = true; keep(rec); }
    if (isCup(rec.live.t)) { cup.final(rec); if (rec.mailDue) cup.sendResult(rec); return; }
    view = { code: rec.code, draw: () => finalPage(all.get(rec.code)) };
    const { t } = rec.live, s = standings(rec.live), top = s.rows.filter(r => r.pos === 1), first = rowName(rec.live.players);
    const tie = s.rows.find((r, i) => i === 0 && r.why && s.rows[1]?.total === r.total) ? s.rows.slice(0, 2) : null;
    const scored = top.length > 0;
    page({
      key: `final-${rec.code}`, title: 'Final result', meta: `${t.name}, ${plural(t.rounds.length, 'round')}`, pill: 'FINAL', back: hub,
      lead: scored ? `<div class="res-top"><div class="res-lbl"><small>${top.length > 1 ? 'Shared' : `Winner${tie ? ', on countback' : ''}`}</small><b>${esc(list(top.map(first)))}</b></div><div class="res-val"><b>${showTotal(s.low, top[0].total)}</b><small>${s.low ? 'to par' : 'pts'}</small></div></div>` : '',
      body: `${scored ? s.rows.filter(r => r.pos && r.pos <= 3).slice(0, 6).map(r => rowHtml(rec, s, r, { sub: r.per.length > 1 ? r.per.map(p => showTotal(s.low, p.total)).join(' and ') : esc(r.sub ?? '') })).join('') : '<div class="empty-card"><b>No scores</b><p>This tournament finished before anyone had a score.</p></div>'}
        ${tie ? `<p class="su-lead">${esc(first(tie[0]))} and ${esc(first(tie[1]))} tied. ${esc(first(tie[0]))} ${s.low ? 'scored fewer' : 'scored more'} in ${tie[0].why}, so ${esc(first(tie[0]))} wins on countback.</p>` : ''}
        ${prizeList(rec).length ? `${label('Prizes')}${prizeCard(rec)}` : ''}
        ${scored ? '<button type="button" class="su-second tn-wide" data-a="board">See all players and rounds</button>' : ''}
        <button type="button" class="tn-link" data-a="leave">Remove from this device</button>${isOrg(rec) ? '<button type="button" class="tn-red" data-a="wipe">Delete for everyone</button>' : ''}`,
      foot: scored ? footer('Share result', { note: 'Saved in History for every player who joined' }) : '',
      on: { next: () => shareStandings(rec), board: () => board(rec, { from: null }), who: v => player(rec, v, () => finalPage(rec)), leave: () => leave(rec), wipe: () => wipe(rec) },
    });
  }

  // ================================================================
  // ORGANISER CONTROLS
  // ================================================================
  // Every change starts from the latest copy, so two organisers don't undo each other
  async function change(rec, make) {
    take(rec, await latest(rec));
    const squad = isSquad(rec);
    if (squad && !rec.live.view?.org) throw new Error('You are no longer an organiser of this tournament.');
    const patch = make(rec.live);
    if (!patch) return false;
    take(rec, await api(`/${rec.code}`, 'PUT', squad ? { ...patch, view: 'org' } : patch, rec.secret, { rec, account: squad && JSON.stringify(patch).includes('"cid"') }));
    return true;
  }
  // The same for a captain or an assistant, who can approve a round and nothing else. make() gives { round }
  async function approve(rec, make) {
    take(rec, await latest(rec));
    if (!mayClose(rec)) throw new Error('You are no longer a captain of this match.');
    const body = make(rec.live);
    if (!body) return false;
    take(rec, (await api(`/${rec.code}/approve`, 'POST', { ...body, key: rec.cap.key }, null, { rec })).live);
    return true;
  }
  async function run(btn, busy, fn) {
    const was = btn?.textContent;
    if (btn) { btn.disabled = true; btn.textContent = busy; }
    try { return await fn(); } catch (e) {
      sheet({ title: 'That didn’t save', text: e.message, buttons: [{ label: 'OK', main: true }] });
      if (btn?.isConnected) { btn.disabled = false; btn.textContent = was; }
      return null;
    }
  }
  const roundStarted = (live, r) => roundClosed(r) || Object.keys(live.scores?.[r.n] ?? {}).length > 0 || Object.keys(live.claims?.[r.n] ?? {}).length > 0;
  const startedGroups = (live, r) => new Set([...Object.keys(live.scores?.[r.n] ?? {}), ...Object.keys(live.claims?.[r.n] ?? {})]);
  const stateText = g => (g.state === 'in' ? 'finished' : g.state === 'waiting' ? 'not started' : `through ${g.thru}`);

  function controls(rec) {
    if (isCup(rec.live.t)) { cup.controls(rec); return; }
    view = { code: rec.code, draw: () => controls(all.get(rec.code)) };
    const { t } = rec.live, r = currentRound(t), groups = r ? groupStates(rec.live, r.n) : [], begun = r && roundStarted(rec.live, r), loose = rec.live.players.filter(p => r && !groupOf(r, p.id));
    page({
      key: `ctl-${rec.code}`, title: 'Organiser controls', meta: t.name, back: () => home(rec),
      body: `${label(`Round ${r.n}, ${begun ? 'in progress' : 'not started'}`)}
        <div class="su-card">${groups.map(g => `<div class="su-row">${badge(g.id.slice(1))}<span class="su-id"><b>Group ${g.id.slice(1)}</b><small>${esc(g.scorer ? `${g.scorer} scoring, ` : '')}${stateText(g)}${g.differ.length ? `. ${dual.unsureText(rec, r, g.id)}` : ''}</small></span>${dualOn(rec) ? `<button type="button" class="su-pill" data-a="group" data-v="${g.id}">${g.differ.length ? 'Resolve' : 'Scorers'}</button>` : ''}${g.differ.length ? tag('Provisional', 'amber') : g.state === 'in' ? tag('All in') : g.state === 'waiting' ? tag('Waiting', 'amber') : tag(g.state === 'scored' ? 'Not sent' : 'Playing', 'amber')}</div>`).join('') || '<div class="su-row"><span class="su-id"><b>No groups yet</b></span></div>'}
          ${begun ? `<button type="button" class="tn-dark tn-in" data-a="close">Close round ${r.n}</button>` : groups.length ? '' : `<button type="button" class="tn-dark tn-in" data-a="groups">Set up round ${r.n} groups</button>`}</div>
        ${label('Players and groups')}${loose.length ? `<div class="su-note is-amber tn-first"><b>${plural(loose.length, 'player')} without a group</b><span>${esc(list(loose.slice(0, 4).map(p => p.name)))}${loose.length > 4 ? ' and others' : ''}</span></div>` : ''}
        <div class="su-card">${menuRow('late', begun ? 'Add a late player' : 'Add a player', begun ? 'Joins a group that has not started, or the next round' : 'Then put them in a group')}
          ${menuRow('groups', 'Move players between groups', 'Groups that have not started')}
          ${menuRow('out', 'Take a player out', 'Anyone who has no scores')}
          ${menuRow('hcps', 'Change a handicap', begun ? 'Between rounds only' : 'For round ' + r.n + ' on')}</div>
        ${label('Tournament')}
        <div class="su-card">${menuRow('details', 'Edit details and options', `Name, dates, ties, prizes. Dual-scorer check ${dualOn(rec) ? 'on' : 'off'}`)}${menuRow('rounds', 'Courses and rounds', 'Rounds that have not started')}
          ${menuRow('code', 'Code and invite link', rec.code)}${menuRow('second', 'Second organiser', 'Send them a private link')}</div>
        <button type="button" class="tn-red" data-a="finish">Finish tournament early</button>
        <button type="button" class="tn-red" data-a="wipe">Delete for everyone</button>`,
      on: {
        group: v => groupPage(rec, r.n, v), close: () => closePage(rec), late: () => late(rec), groups: () => (groups.length ? moveGroups(rec) : nextGroups(rec)), details: () => editDetails(rec), out: () => takeOut(rec), rounds: () => editRounds(rec), code: () => published(rec.code), second: () => secondOrganiser(rec), finish: () => finishEarly(rec), wipe: () => wipe(rec),
        hcps: () => { if (begun) say(`Wait until round ${r.n} is closed`); else handicaps(rec); },
      },
    });
    if (Date.now() - rec.seenAt > 5000) refresh(rec.code).then(() => { if (shown === `ctl-${rec.code}` && isShown()) controls(all.get(rec.code)); }).catch(() => {});
  }

  function secondOrganiser(rec) {
    const url = `${app.siteUrl}?t=${rec.code}#org=${rec.secret}`;
    sheet({ title: 'Second organiser', text: 'Send this private link to one person you trust. Whoever opens it can close rounds and change players, the same as you.', buttons: [
      { label: 'Send the private link', main: true, run: () => share({ title: rec.name, text: `You are a second organiser of ${rec.name}. Keep this link to yourself.`, url }) }, { label: 'Not now', quiet: true }] });
  }

  // ── Closing a round ────────────────────────────────────────────
  async function closePage(rec, back = null) {
    if (!currentRound(rec.live.t) || !mayClose(rec)) { home(rec); return; }
    const org = isOrg(rec), leave_ = back ?? (() => (org ? controls(rec) : home(rec)));
    view = { code: rec.code, draw: () => closePage(all.get(rec.code), back) };
    const draw = () => {
      const { t, players } = rec.live, r = currentRound(t), s = t.settings, cupT = isCup(t), word = cupT ? 'Match' : 'Group', groups = groupStates(rec.live, r.n), nm = firstNames(players), next = t.rounds.find(x => x.n === r.n + 1);
      const open = groups.filter(g => g.left > 0), unsent = groups.filter(g => g.state === 'scored' && !g.differ.length), torn = groups.filter(g => g.differ.length), miss = missingHole(s) ? 'a net double bogey each' : 'no points', auto = s.change === 'auto' && next;
      const late = open.length ? open : [...unsent, ...torn];
      page({
        key: `close-${rec.code}`, title: `${late.length ? 'Close' : 'Approve'} round ${r.n}`, meta: t.name, back: leave_, nav: true,
        body: `${torn.map(g => `<div class="su-note is-amber tn-first"><b>⚠ ${word} ${g.id.slice(1)}: ${dual.unsureText(rec, r, g.id)[0].toLowerCase()}${dual.unsureText(rec, r, g.id).slice(1)}</b><span>Its two scorers entered different scores. ${org ? 'Closing now keeps the entry that came in first.' : 'They need to agree before you can approve the round.'} <button type="button" class="cap-inline" data-a="torn" data-v="${g.id}">Resolve it</button></span></div>`).join('')}
          ${open.length ? `<div class="su-note is-amber tn-first"><b>${word}${cupT && open.length > 1 ? 'es' : ''} ${list(open.map(g => g.id.slice(1)))} ${open.length > 1 ? 'have' : 'has'} not finished</b><span>${!org ? 'You can approve the round once every match is in. Only the organiser can close it before that.' : cupT ? cup.closeNote() : `${open.map(g => `${esc(list(g.players.map(nm)))} ${g.players.length > 1 ? 'have' : 'has'} ${plural(g.left, 'hole')} left.`).join(' ')} Closing now scores those holes as ${miss}.`}</span></div>`
          : unsent.length ? `<div class="su-note is-amber tn-first"><b>${word}${cupT && unsent.length > 1 ? 'es' : ''} ${list(unsent.map(g => g.id.slice(1)))} ${unsent.length > 1 ? 'have' : 'has'} not sent the final card</b><span>Every hole is in, but the scorer may still be checking it.</span></div>` : torn.length ? '' : `<div class="su-note is-lime tn-first"><b>Every ${word.toLowerCase()} is in</b><span>Nothing is missing.</span></div>`}
          <div class="su-card su-gap">${groups.map(g => `<div class="su-row">${badge(g.id.slice(1))}<span class="su-id"><b>${word} ${g.id.slice(1)}</b><small>${cupT ? `${esc(sideIds(g, 'blue').map(nm).join(' & '))} v ${esc(sideIds(g, 'red').map(nm).join(' & '))}` : `${plural(g.thru, 'hole')}${g.state === 'in' ? ', card sent' : ''}`}</small></span>${g.state === 'in' ? tag('Ready') : tag(g.differ.length ? 'Provisional' : g.left ? `${g.left} to play` : 'Not sent', 'amber')}</div>`).join('')}</div>
          <button type="button" class="su-second tn-wide" data-a="board">Review the ${cupT ? 'session board' : 'leaderboard'}</button>
          ${label('Closing the round will')}<div class="su-card"><ul class="tn-list"><li>${s.lock === 'closed' ? `lock every score in round ${r.n}` : `end round ${r.n}. Scores can still be fixed until the tournament finishes`}</li>${!cupT && s.ties === 'countback' ? '<li>settle ties by countback</li>' : ''}${auto ? '<li>change handicaps from the round’s points</li>' : ''}<li>${next && cupT ? `let the captains pick for round ${next.n}, ${cupGame(next.game).title}` : next ? `open round ${next.n}${next.course ? ` at ${esc(next.course.name)}` : ''}` : `finish the ${isClub(t) ? 'match' : 'tournament'} and show the result`}</li></ul></div>
          ${late.length ? `<button type="button" class="tn-dark" data-a="wait">Wait for ${word.toLowerCase()}${cupT && late.length > 1 ? 'es' : ''} ${list(late.map(g => g.id.slice(1)))}</button>${org ? `<button type="button" class="tn-red" data-a="go">Close round ${r.n} anyway</button>` : ''}` : `<button type="button" class="tn-dark" data-a="go">Approve and close round ${r.n}</button>`}`,
        on: {
          wait: leave_, board: () => board(rec, { from: 'close' }), torn: v => (cupT ? cup.match(rec, r.n, v, () => closePage(rec, back)) : groupPage(rec, r.n, v)),
          go: (_, b) => run(b, 'Closing…', async () => {
            const seen = groups.map(g => `${g.id}:${g.thru}:${g.sent}:${g.differ}`).join();
            let moved = false;
            const ok = await (org ? change : approve)(rec, live => {
              if (!live.t.rounds[r.n - 1] || roundClosed(live.t.rounds[r.n - 1])) return null;
              // More scores came in since this page was drawn: show them first
              if (groupStates(live, r.n).map(g => `${g.id}:${g.thru}:${g.sent}:${g.differ}`).join() !== seen) { moved = true; return null; }
              if (!org) return { round: r.n };
              const rounds = live.t.rounds.map(x => (x.n === r.n ? { ...x, status: 'closed', closedAt: Date.now() } : x));
              const moves = s.change === 'auto' && next && ownBall(gameById(s.game)) ? new Map(autoHandicaps(live, r.n).map(c => [c.id, c])) : new Map();
              const list2 = moves.size ? { players: live.players.map(p => { const c = moves.get(p.id); return c ? { ...p, adj: c.after, changes: [...(p.changes ?? []), { n: r.n, before: c.before, after: c.after, auto: true }] } : p; }) } : {};
              return { rounds, ...(next ? {} : { status: 'finished' }), ...list2 };
            });
            if (ok && !next && isClub(rec.live.t)) rec.mailDue = true;
            if (moved) { draw(); say('New scores have just come in. Check them, then close.'); return; }
            if (!ok) { home(rec); return; }
            if (next) between(rec, r.n); else finalPage(rec);
          }),
        },
      });
    };
    draw();
    if (Date.now() - rec.seenAt > 3000) refresh(rec.code).then(() => { if (shown === `close-${rec.code}` && isShown() && currentRound(rec.live.t)) draw(); }).catch(() => {});
  }
  function finishEarly(rec) {
    const { t } = rec.live, cupT = isCup(t), hasPoint = r => cupT && r.groups.some(g => g.award), scored = t.rounds.filter(r => hasPoint(r) || Object.values(rec.live.scores?.[r.n] ?? {}).some(c => c.thru > 0) || roundClosed(r)), left = t.rounds.length - scored.length, now = currentRound(t);
    const part = now && scored.includes(now) ? groupStates(rec.live, now.n).filter(g => g.left > 0) : [];
    sheet({
      title: 'Finish the tournament now?',
      text: [scored.length ? '' : 'Nobody has a score yet, so there will be no result.', left && scored.length ? `${plural(left, 'round')} not played will be taken out.` : '', part.length && cupT ? 'Matches still being played count as they stand.' : part.length ? `Group ${list(part.map(g => g.id.slice(1)))} still ${part.length > 1 ? 'have' : 'has'} holes to play. Those holes score ${missingHole(t.settings) ? 'a net double bogey' : 'no points'}.` : '', 'This can’t be undone.'].filter(Boolean).join(' '),
      buttons: [{ label: 'Finish tournament', danger: true, run: () => run(null, '', async () => {
        await change(rec, live => {
          const done = live.t.rounds.filter(r => roundClosed(r) || hasPoint(r) || Object.values(live.scores?.[r.n] ?? {}).some(c => c.thru > 0));
          return { status: 'finished', rounds: (done.length ? done : live.t.rounds.slice(0, 1)).map(r => (done.length ? { ...r, status: 'closed', closedAt: r.closedAt ?? Date.now() } : r)) };
        });
        if (isClub(rec.live.t)) rec.mailDue = true;
        finalPage(rec);
      }) }, { label: 'Keep playing', main: true }],
    });
  }

  // ── Groups ─────────────────────────────────────────────────────
  function nextGroups(rec) {
    const { t } = rec.live, r = currentRound(t), game = gameById(t.settings.game), had = [...t.rounds].reverse().find(x => x.n < r.n && x.groups.length)?.groups;
    const everyone = rec.live.players, keepOld = () => {
      const ids = new Set(everyone.map(p => p.id)), out = had.map(g => ({ ...g, players: g.players.filter(id => ids.has(id)) }));
      // Anyone new goes in the smallest group with room
      if (!isTeamGame(game) && !isPairsGame(game)) everyone.filter(p => !out.some(g => g.players.includes(p.id))).forEach(p => { const to = roomiest(out); if (to) to.players.push(p.id); else addGroup(out, [p.id]); });
      return out;
    };
    const st = { picked: null, how: had ? 'same' : 'new', groups: had ? keepOld() : makeGroups(everyone.map(p => p.id), MAX_ON_PHONE, game) };
    groupEditor(rec, r, st, { title: `Round ${r.n} groups`, pick: had && !isTeamGame(game) });
  }
  function moveGroups(rec) {
    const r = currentRound(rec.live.t);
    groupEditor(rec, r, { picked: null, groups: r.groups.map(g => ({ ...g, players: [...g.players] })) }, { title: 'Move players' });
  }
  function groupEditor(rec, r, st, { title, pick = false }) {
    const { t } = rec.live, game = gameById(t.settings.game), pairs = isPairsGame(game) && r.n > 1 ? 'keep' : '', choosing = isPairsGame(game) && r.n === 1;
    // The same field drawn again keeps to groups no bigger than last time, so threes stay threes
    const last = [...t.rounds].reverse().find(x => x.n < r.n && x.groups.length)?.groups ?? [], sizes = last.map(g => g.players.length);
    const size = sizes.length && sizes.reduce((a, b) => a + b, 0) === rec.live.players.length ? Math.max(...sizes) : MAX_ON_PHONE;
    const locked = startedGroups(rec.live, r);
    // Pairs are picked on a page of their own, after the groups. The ones already out are kept where they can be.
    if (choosing) st.paired = pairsAsTheyAre(r.groups);
    const pairPage = () => {
      const show = () => {
        view = { code: rec.code, draw: () => {} };
        page({ key: 'pairs', title: 'Pick the pairs', meta: `${gameName(t.settings)}, round ${r.n}`, back: () => { st.picked = null; draw(); }, body: pairing.html(), foot: footer('Save pairs', { why: pairing.why() }), on: { next: save }, wire: pairing.wire });
      };
      const pairing = pairsPart(ctx, st, show, { players: rec.live.players, settings: t.settings, round: r, locked });
      show();
    };
    const draw = () => {
      view = { code: rec.code, draw: () => {} };
      const part = groupsPart(ctx, st, draw, { players: rec.live.players, game, pairs, locked, more: true });
      page({
        key: 'groups', title, meta: t.name, back: () => controls(rec),
        body: `${pick ? `${seg('how', [['same', 'Same groups'], ['pos', 'By position'], ...(pairs ? [] : [['mix', 'Mix up']])], st.how)}<p class="su-lead su-gap">${{ same: 'The same people play together again.', pos: 'Drawn from the standings. The leaders go out in the last group.', mix: 'A fresh random draw.' }[st.how] ?? ''}</p>` : `<p class="su-lead">Tap a player, then who to swap with or where to move them. Groups can be different sizes.${locked.size ? ' Groups that have started can’t change.' : ''}</p>`}
          ${part.html}`,
        foot: footer(choosing ? 'Next: pairs' : 'Save groups'),
        segs: { how: v => { st.how = v; st.picked = null; if (v === 'same') { nextGroups(rec); return; } st.groups = v === 'pos' ? redrawGroups(rec.live, size) : makeGroups(shuffle(rec.live.players.map(p => p.id)), size, game, st.groups); draw(); } },
        on: {
          ...part.on,
          next: choosing ? pairPage : save,
        },
        wire: part.wire,
      });
    };
    function save(_, b) {
      return run(b, 'Saving…', async () => {
        let clash = false;
        await change(rec, live => {
          const now = startedGroups(live, r), cur = live.t.rounds[r.n - 1];
          // A group that started while this page was open keeps its players
          if ([...now].some(id => !locked.has(id) && (cur.groups.find(g => g.id === id)?.players.join() !== st.groups.find(g => g.id === id)?.players.join()))) { clash = true; return null; }
          return { rounds: live.t.rounds.map(x => (x.n === r.n ? { ...x, groups: st.groups.filter(g => g.players.length) } : x)) };
        });
        if (clash) { sheet({ title: 'A group has just started', text: 'Its players can’t be moved now. Make your changes again.', buttons: [{ label: 'OK', main: true }] }); moveGroups(rec); return; }
        say(choosing ? 'Pairs saved' : 'Groups saved'); if (pick) home(rec); else controls(rec);
      });
    }
    draw();
  }

  // ── Players and handicaps ──────────────────────────────────────
  function late(rec) {
    addPage(ctx, {
      title: 'Add players', taken: () => rec.live.players.map(p => p.name), back: () => controls(rec),
      done: more => run($('screen-tourn').querySelector('[data-a="next"]'), 'Adding…', async () => {
        await change(rec, live => {
          const r = currentRound(live.t), begun = roundStarted(live, r), full = startedGroups(live, r).size >= r.groups.length && r.groups.length > 0, next = live.t.rounds.find(x => x.n === r.n + 1);
          const add = more.filter(p => !live.players.some(x => same(x.name) === same(p.name))).map(p => ({ id: newId(), name: p.name, hcp: p.hcp, adj: p.hcp, from: begun && full && next ? next.n : r.n }));
          return { players: [...live.players, ...add] };
        });
        const r = currentRound(rec.live.t);
        if (r.groups.length && startedGroups(rec.live, r).size < r.groups.length) moveGroups(rec); else { say('Added. Put them in a group before the next round.'); controls(rec); }
      }),
    });
  }
  function handicaps(rec) {
    const { t, players } = rec.live, r = currentRound(t), now = new Map(players.map(p => [p.id, p.adj ?? p.hcp]));
    const draw = () => {
      view = { code: rec.code, draw: () => {} };
      const moved = players.filter(p => now.get(p.id) !== (p.adj ?? p.hcp));
      page({
        key: 'hcps', title: 'Change a handicap', meta: `For round ${r.n} on`, back: () => controls(rec),
        body: `<p class="su-lead">Tap a player to change their index for this tournament only.</p><div class="su-card">${players.map(p => `<button type="button" class="su-row" data-a="one" data-v="${p.id}"><span class="su-id"><b>${esc(p.name)}</b><small>${now.get(p.id) !== p.hcp ? `Started on ${app.fmtIndex(p.hcp)}` : 'Index'}</small></span><b class="tn-num">${app.fmtIndex(now.get(p.id))}</b>${chevron}</button>`).join('')}</div>
          ${r.course && r.groups.length ? '<button type="button" class="su-second tn-wide" data-a="shots">See shots by hole</button>' : ''}
`,
        foot: footer('Save handicaps', { why: moved.length ? '' : 'Nothing changed yet' }),
        on: {
          one: v => { const p = players.find(x => x.id === v); ctx.askIndex(p.name, app.fmtIndex(now.get(v)), h => { now.set(v, h); draw(); }); },
          shots: () => ctx.shots({ settings: isCup(t) ? cupSettings(t, r) : t.settings, round: r, groups: r.groups, players: players.map(p => ({ ...p, adj: now.get(p.id) })), back: draw, title: `Handicaps, round ${r.n}` }),
          next: (_, b) => run(b, 'Saving…', async () => {
            await change(rec, live => ({ players: live.players.map(p => { const v = now.get(p.id), was = p.adj ?? p.hcp; return !moved.some(m => m.id === p.id) || v === was ? p : r.n === 1 ? { ...p, hcp: v, adj: v } : { ...p, adj: v, changes: [...(p.changes ?? []), { n: r.n - 1, before: was, after: v, auto: false }] }; }) }));
            say('Handicaps saved'); controls(rec);
          }),
        },
      });
    };
    draw();
  }
  function takeOut(rec) {
    const { players, t } = rec.live, scored = new Set(Object.values(rec.live.scores ?? {}).flatMap(r => Object.values(r).filter(c => c.thru > 0).flatMap(c => (c.players ?? []).map(p => p.id))));
    const r = currentRound(t), going = new Set(r ? r.groups.filter(g => startedGroups(rec.live, r).has(g.id)).flatMap(g => g.players) : []);
    const free = players.filter(p => !scored.has(p.id) && !going.has(p.id));
    sheet({ title: 'Take a player out', text: free.length ? 'Only players with no scores, whose group has not started, can be taken out.' : 'Everyone has started or has a score, so nobody can be taken out. Leave them out of the next groups instead.',
      html: free.length ? `<div class="su-card tn-scroll">${free.map((p, i) => `<button type="button" class="su-row" data-i="${i}"><span class="su-id"><b>${esc(p.name)}</b></span></button>`).join('')}</div>` : '', buttons: [{ label: 'Cancel', quiet: true }],
      wire: el => el.querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', () => {
        const id = free[Number(b.dataset.i)].id; closeSheet();
        run(null, '', async () => {
          let begun = false;
          await change(rec, live => {
            const now = live.t.rounds.find(x => !roundClosed(x));
            begun = !!now?.groups.some(g => g.players.includes(id) && startedGroups(live, now).has(g.id));   // they teed off while this was open
            return begun ? null : { players: live.players.filter(p => p.id !== id), removed: [id], rounds: live.t.rounds.map(r => (roundClosed(r) ? r : { ...r, groups: r.groups.map(g => ({ ...g, players: g.players.filter(x => x !== id) })).filter(g => g.players.length) })) };
          });
          say(begun ? 'Their group has just started, so they can’t be taken out' : 'Taken out'); controls(rec);
        });
      })) });
  }

  // ── Details, options, courses ──────────────────────────────────
  function editDetails(rec) {
    const { t } = rec.live, begun = t.rounds.some(r => roundStarted(rec.live, r));
    const d = { name: t.name, desc: t.desc ?? '', starts: t.starts, ends: t.ends, settings: { ...t.settings, ld: [...t.settings.ld], ntp: [...t.settings.ntp] }, rounds: t.rounds };
    const draw = () => {
      view = { code: rec.code, draw: () => {} };
      const part = optionsPart(ctx, d, draw, { scoring: !begun });
      page({
        key: 'details', title: 'Details and options', meta: t.name, back: () => controls(rec),
        body: `<label class="su-field"><span>Tournament name</span><input data-f="name" type="text" maxlength="60" value="${esc(d.name)}"></label><label class="su-field"><span>Description, optional</span><input data-f="desc" type="text" maxlength="300" value="${esc(d.desc)}"></label>
          <div class="su-two"><label class="su-field"><span>Starts, optional</span><input data-f="starts" type="date" value="${esc(d.starts ?? '')}"></label><label class="su-field"><span>Ends, optional</span><input data-f="ends" type="date" value="${esc(d.ends ?? '')}"></label></div>
          ${begun ? `<p class="su-lead su-gap">${esc(gameName(t.settings))}, ${t.settings.pct}%. The format and allowance can’t change once a round has started.</p>` : ''}${part.html}<p class="su-err" id="td-err"></p>`,
        foot: footer('Save changes'), segs: part.segs,
        on: { ...part.on, next: (_, b) => {
          if (!d.name.trim()) { $('td-err').textContent = 'Give the tournament a name.'; return; }
          if (d.starts && d.ends && d.ends < d.starts) { $('td-err').textContent = 'The end date is before the start date.'; return; }
          run(b, 'Saving…', async () => { await change(rec, () => ({ name: d.name, desc: d.desc, starts: d.starts, ends: d.ends, settings: d.settings })); dualSaved(rec, d.settings); controls(rec); });
        } },
        wire: el => el.querySelectorAll('[data-f]').forEach(i => i.addEventListener('input', () => { d[i.dataset.f] = i.type === 'date' ? i.value || null : i.value; })),
      });
    };
    draw();
  }
  // Said as it is: an older server keeps everything else and leaves this out
  function dualSaved(rec, s) { if (s.dual && !dualOn(rec)) sheet({ title: 'The dual-scorer check is still off', text: DUAL_OLD, buttons: [{ label: 'OK', main: true }] }); else say('Saved'); dual.look(true); }
  function editRounds(rec) {
    const { t } = rec.live, d = { same: false, rounds: t.rounds.map(r => ({ ...r })) }, first = currentRound(t).n;
    const shut = r => r.n <= t.rounds.length && roundStarted(rec.live, r);
    const c = { ...ctx, pickCourse: done => pickCourse((course, cancelled) => (cancelled ? draw() : done(course))) };
    const draw = () => {
      view = { code: rec.code, draw: () => {} };
      const part = roundsPart(c, d, draw, { locked: shut });
      const bad = d.rounds.some(r => courseProblem(r)?.blocked) ? 'One of these courses can’t be scored yet' : '';
      page({
        key: 'rounds', title: 'Courses and rounds', meta: t.name, back: () => controls(rec), body: part.html, foot: footer('Save changes', { why: bad }), segs: part.segs,
        on: { ...part.on, dropRound: () => { if (shut(d.rounds[d.rounds.length - 1])) return; part.on.dropRound(); }, next: (_, b) => run(b, 'Saving…', async () => {
          await change(rec, live => ({ rounds: d.rounds.map((r, i) => { const now = live.t.rounds[i]; return now && roundStarted(live, now) ? now : { ...r, groups: now?.groups ?? [], status: 'open' }; }) }));
          say('Saved'); if (first === currentRound(rec.live.t)?.n && !t.rounds[first - 1].course) home(rec); else controls(rec);
        }) },
        wire: part.wire,
      });
    };
    draw();
  }
  // In the wizard, leaving the course list without a choice keeps the one before
  const plainPick = ctx.pickCourse;
  ctx.pickCourse = done => plainPick((course, cancelled) => (cancelled ? openWizard(ctx, { resume: true }) : done(course)));

  const dual = createDual({
    app, sheet, closeSheet, api, keep, take, refresh, say, run, isOrg, tag, all, phoneId, resend, scoreHole, pending: (rec, n) => outbox()[boxKey(rec, n)] ?? null, lostRound: gone,
    drop: (rec, n) => { const b = outbox(); delete b[boxKey(rec, n)]; write(OUTBOX, b); },
    changed: rec => { paint(); app.lostScoring(slotsOf(rec, currentRound(rec.live.t)?.n).map(k => rec.rounds[k]).find(m => m.out)?.roundId ?? null); drawSoon(rec.code); },
    following: () => onScreen(), told: code => live.told(code),
  });
  const cup = createCup({
    dual, dualSaved, dualAct, told: code => live.told(code),
    app, ctx, page, sheet, closeSheet, api, change, run, say, share, badge, tag, menuRow, keep, take, refresh, isOrg, all, sha256, seenText, linkFor, roundStarted, allIn, mayClose, leave, wipe, pastPage, check, fix, carryOn, startPage, mateFor, closePage, published, downPage, leaveCaptain, enterCaptain, captainBusy, mark, claim, secondOrganiser, handicaps, finishEarly, finalPage,
    openLeague: code => leagues.open(code), mayCopy, copyMatch: (...a) => copyMatch(...a), pickCourse: (...a) => pickCourse(...a), pickClub, repaintHome: () => { if (app.homeOn()) paintHome(); }, shownKey: () => (isShown() ? shown : null),
    show: (rec, draw) => { view = { code: rec.code, draw }; dress(rec.live?.t.cup); lookSoon(); }, viewing: draw => view?.draw === draw && isShown(),
  });

  // ── Leagues (js/league-pages.js) ───────────────────────────────
  // A match opened from its fixture goes back there. It is only looked at, so it does not join the list.
  async function openMatch(code, { league, back }) {
    const had = await get(code), to = () => { leagueBack = { match: code, league, back }; };
    if (had?.live && !isHidden(had)) { to(); open(code); return; }
    busyPage('Club Match', back);
    try { const rec = await refresh(code); all.set(code, rec); to(); home(rec); } catch (e) { failPage('Club Match', e, () => openMatch(code, { league, back }), back); }
  }
  // One that was started before carries on, rather than leave two setups for the same fixture
  async function startMatch(x) { await shelve(); await loadAll(); clearDraft(); const had = drafts.find(r => !r.removedAt && r.draft.league?.fixture === x.fixture && r.draft.league?.code === x.code); if (had) { saveDraft(had.draft); startWizard(ctx, { resume: true }); return; } startWizard(ctx, { kind: 'club', seed: !x.fixture ? { part: 'league', league: { code: x.code, from: true } } : { name: x.name, starts: x.date ?? null, league: x } }); }
  const leagues = createLeagues({
    app, page, sheet, closeSheet, api, run, say, share, menuRow, tag, linkFor, sha256, randomKey, pickCourse: (...a) => pickCourse(...a), pickClub, hub: () => hub(), choose: () => choose(), openMatch, startMatch, copyMatch: (...a) => copyMatch(...a),
    // The matches in a league this phone is captain or assistant captain of, for typing in a result
    captainOf: code => [...all.values()].filter(r => r.cap?.key && !r.gone && r.live?.league?.code === code).map(r => ({ code: r.code, key: r.cap.key, team: r.cap.team, name: r.live.t.cup.teams[r.cap.team].name })),
    busy: busyPage, fail: (title, e, retry) => failPage(title, e, retry, hub), left: () => { view = null; dress(null); }, shownKey: () => (isShown() ? shown : null),
    clubMatches: () => [...all.values()].filter(r => r.live && isClub(r.live.t) && !isHidden(r) && !r.gone).map(r => ({ code: r.code, name: r.name })),
  });

  const copyMatch = createCopy({
    app, sheet, get, refresh, spot: leagues.spot, busy: busyPage, fail: (...a) => failPage(...a),
    start: async d => { await shelve(); clearDraft(); saveDraft(d); startWizard(ctx, { resume: true }); },
  });

  // ================================================================
  // STARTING UP
  // ================================================================
  async function start() {
    await loadAll();
    const link = read(PENDING, null);
    if (link?.code && app.me()) { write(PENDING, null); if (Date.now() - link.at < 7 * 864e5) { arrive(link); return true; } }
    if (Object.keys(outbox()).length) flush();
    all.forEach(notice); cup.paintMessage(); cup.paintButton(); lookMine(); lookNews();
    waitingFor().forEach(r => refresh(r.code).catch(() => {}));
    return false;
  }
  const finished = async () => { await loadAll(); return [...all.values()].filter(r => r.live && r.status === 'finished' && inIt(r) && !isHidden(r)).map(r => ({ code: r.code, name: r.name, meta: `${gameName(r.live.t.settings)}, ${plural(r.live.t.rounds.length, 'round')}`, won: winners(r), at: Math.max(0, ...r.live.t.rounds.map(x => x.closedAt ?? 0)), mine: isCup(r.live.t) ? '' : (() => { const s = standings(r.live), m = s.rows.find(x => x.ids.includes(r.me)); return m?.pos ? ORD(m.pos) : ''; })() })); };

  // ── Leaving for an update, and coming back ──────────────────────
  // Where we are, if back() can open it again. null on pages holding changes that are not saved yet.
  function place() {
    if (!isShown() || !shown) return null;
    if (/^(new[\d.]+|cup\d)$/.test(shown)) { ctx.keepDraft?.(); return readDraft() ? { at: 'draft' } : null; }
    if (shown === 'choose') return { at: 'hub', tab: 'now' };
    if (shown === 'myteams') return { at: 'team' };
    if (shown.startsWith('myteam-')) return { at: 'team', id: shown.slice(7) };
    if (shown === 'leagues') return { at: 'leagues' };
    if (shown.startsWith('lg')) return leagues.place(shown);
    if (shown === 'hub' || shown === 'past') return { at: 'hub', tab };
    if (shown.startsWith('draft-')) return { at: 'setup', code: shown };
    const code = view?.code, [kind, of, sub] = shown.split('-');
    if (!code || of !== code) return null;
    if (kind === 'capt') return ['screen-game', 'screen-leaderboard'].includes(from?.screen) ? null : { at: 'capt', code };
    if (['home', 'final', 'down', 'past', 'log', 'asst'].includes(kind)) return { at: 'open', code };
    return ['board', 'sky'].includes(kind) ? { at: 'board', code, tab: kind === 'board' ? sub : undefined, round: backTo === 'round' } : null;
  }
  async function back(p) {
    if (p.at === 'team') { await loadAll(); const list = () => teamsPage(ctx, () => hub()); await (p.id ? teamPage(ctx, list, p.id) : list()); return true; }
    if (p.at === 'hub') { await hub(p.tab ?? 'now'); return true; }
    if (p.at === 'setup') { await loadAll(); const d = drafts.find(x => x.code === p.code); if (!d) return false; tab = 'past'; draftPage(d); return true; }
    if (p.at === 'leagues') { await loadAll(); leagueList(); return true; }
    if (p.at === 'leagueDraft') { leagues.start(); return true; }
    if (p.at === 'league') { await loadAll(); if (!leagues.has(p.code)) return false; await leagues.open(p.code); return true; }
    if (p.at === 'draft') { startWizard(ctx, { resume: true }); return true; }
    const rec = await get(p.code);
    if (!rec?.live) return false;
    if (p.at === 'capt') cup.captain(rec); else if (p.at === 'open') open(p.code); else board(rec, { from: p.round ? 'round' : null, tab: p.tab });
    return true;
  }

  return {
    place, back, hub: () => hub('now'), choose: () => choose(), open, join, arrive, exists, peek, screenChanged: () => { dressScreen(); cup.paintButton(); lookSoon(); }, start, unsent, flush, saved, send, tell, atHome, dropped, forRound, club, finishing, finished, get,
    // A singles group shows the hole that needs the most attention in either match, and is only out of it when both are
    marks: gs => (isTwoMatches(gs) ? worst(matchParts(gs).map(p => dual.marks(p))) : dual.marks(gs)), locked: (gs, j) => { if (!isTwoMatches(gs)) return dual.locked(gs, j); const x = matchParts(gs).map(p => dual.locked(p, j)); return x.every(Boolean) ? x[0] : ''; }, touched: (gs, j) => (isTwoMatches(gs) ? matchParts(gs) : [gs]).forEach(p => dual.touched(p, j)), stopped: shutMatches,
    out: gs => { if (!isTwoMatches(gs)) return dual.out(gs); const x = matchParts(gs).map(p => dual.out(p)); return x.every(Boolean) ? x[0] : ''; },
    boardFor: async code => { const rec = await get(code); if (rec?.live) board(rec, { from: 'round' }); },
    onPaint: fn => { painter = fn; }, watch: code => refresh(code).then(paint).catch(() => {}),
  };
}

export { RYDER_RULES };
// The i page for tournaments, in the shape openRules() takes
const TOURNEY_RULES = { id: 'tournament', title: 'Tournaments', rules: TOURNAMENT_RULES };
