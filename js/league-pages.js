// ================================================================
// LEADERBOARD — js/league-pages.js
// Leagues: setting up a season, the table, players, clubs, fixtures and key moments, and the organiser's controls.
// js/tournament.js passes in T: the page frame, storage, the server and the Club Match pages. What everything adds up
// to is worked out in js/league.js.
//
// A league is kept on the phone beside the tournaments, as { code, v: 2, league, marks, got, secret }. got holds each
// played fixture as digest() left it, with the mark the server gave it, so only matches that have changed are fetched.
// ================================================================

import { esc, plural, chevron, label, seg, footer, gate, num } from './setup-ui.js?v=20270102b';
import { COLOURS, cupGames, cupGame, half, shortOf } from './cup.js?v=20270102b';
import { snapCourse, dayText, newId } from './tourn-setup.js?v=20270102b';
import { picture, courseLogoUrl, clubButton } from './club.js?v=20270102b';
import { shrinkPicture, tablePicture, sharePicture, asData } from './club-picture.js?v=20270102b';
import { clubCourse } from './course-sync.js?v=20270102b';
import { isHidden, KEEP_REMOVED } from './tourn-history.js?v=20270102b';
import { POINTS, MOST_CLUBS, MOST_FIXTURES, MOST_ROUNDS, MOMENT, tidy, clubOf, pts, gamesText, clubsWhy, everyone, inOrder, digest, outcome, homeSide, hasTable, firstBy, table, players, playerKey, bestScores, moments, momentText, clubStats } from './league.js?v=20270102b';

const FORGOT = 'lb-league-forgot', DRAFT = 'lb-league-draft', MADE = 2;   // MADE goes up when digest() changes, so phones work the matches out again
const $ = id => document.getElementById(id);
const shortId = k => `${k}${newId().slice(2)}`;
const readDraft = () => { try { return JSON.parse(localStorage.getItem(DRAFT)); } catch { return null; } };
const clock = at => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export function createLeagues(T) {
  const { app, page, sheet, closeSheet, api, run, say, share, menuRow, tag } = T;
  const all = new Map();
  let listBack = null;  // the way back to the list of leagues, when one was opened from there
  let now = null;       // { code, draw } while a league's page is open, to draw again when matches come in

  // ── Kept on this phone ─────────────────────────────────────────
  const keep = async rec => { rec.updatedAt = Date.now(); all.set(rec.code, rec); await app.store.put(JSON.parse(JSON.stringify(rec))).catch(e => console.warn('[league] not kept', e)); return rec; };
  const loaded = rows => rows.forEach(r => { if (!all.has(r.code)) all.set(r.code, r); });
  const isOrg = rec => !!rec.secret, mine = () => [...all.values()].sort((a, b) => (b.league.createdAt ?? 0) - (a.league.createdAt ?? 0));
  const artUrl = (code, slot, ver) => (ver ? `${app.workerUrl}/t/${code}/art/${slot}/${ver}` : '');
  const crestUrl = (rec, c) => artUrl(rec.code, c?.id, c?.crest), crest = (rec, c, cls = '') => (c?.crest ? picture(crestUrl(rec, c), cls) : `<i class="lg-dot" style="background:${esc(c?.colour ?? '#525c66')}" aria-hidden="true"></i>`);
  const nameOf = (rec, id) => clubOf(rec.league, id)?.name ?? 'Club';
  const title = (rec, f) => `${nameOf(rec, f.home)} v ${nameOf(rec, f.away)}`;

  // ── From the server ────────────────────────────────────────────
  function take(rec, x) { rec.league = x.league; rec.marks = x.marks; rec.name = x.league.name; rec.seenAt = Date.now(); rec.stale = false; delete rec.deletedAt; return rec; }
  const due = rec => rec.league.fixtures.filter(f => { const g = rec.got?.[f.id]; return f.code && (!g || g.code !== f.code || g.made !== MADE || g.mark !== rec.marks[f.id]); });
  async function fetchMatches(rec, then) {
    const list = due(rec); rec.got ??= {};
    Object.keys(rec.got).forEach(id => { if (!rec.league.fixtures.some(f => f.id === id && f.code)) delete rec.got[id]; });
    const next = async () => {
      for (let f = list.shift(); f; f = list.shift()) {
        const x = await api(`/${rec.code}/match/${f.id}`);
        rec.got[f.id] = { ...(x.gone ? { state: 'none', gone: true, matches: [], players: [], moments: [] } : digest(x)), code: f.code, mark: rec.marks[f.id], made: MADE };
        then?.();
      }
    };
    const was = await Promise.allSettled([1, 2, 3, 4].map(next)), bad = was.find(r => r.status === 'rejected');
    if (bad) throw bad.reason;
  }
  async function refresh(rec, then) {
    try { take(rec, await api(`/${rec.code}`)); then?.(); await fetchMatches(rec, then); } catch (e) {
      if (e.code === 'deleted') { rec.deletedAt = e.data.at ?? Date.now(); await keep(rec); }
      if (e.code !== 'offline') throw e;
      rec.stale = true;
    }
    if (all.has(rec.code)) await keep(rec);
    then?.();
  }
  let asking = null;
  const look = rec => asking ??= refresh(rec, () => redraw(rec.code)).catch(e => { if (rec.deletedAt) open(rec.code); else if (T.shownKey()?.startsWith('lg')) say(e.message); }).finally(() => { asking = null; redraw(rec.code); });
  // Leagues someone has through their matches. Those of their own matches join the list by themselves, to look at, unless
  // they were taken off this phone for good. The open ones are then asked for news, at most once a minute each.
  const forgot = () => { try { return JSON.parse(localStorage.getItem(FORGOT)) ?? []; } catch { return []; } }, setForgot = list => { try { localStorage.setItem(FORGOT, JSON.stringify(list.slice(-50))); } catch { /* it may come back */ } };
  const tried = new Map();
  async function lookAll(codes, then) {
    if (!navigator.onLine) return;
    const gone = forgot(), ready = c => Date.now() - Math.max(tried.get(c) ?? 0, all.get(c)?.seenAt ?? 0) > 60e3;
    const list = [...codes.filter(c => !all.has(c) && !gone.includes(c)), ...mine().filter(r => !isHidden(r) && r.league.status !== 'finished').map(r => r.code)].filter(ready).slice(0, 6);
    if (!list.length) return;
    await Promise.allSettled(list.map(async code => { tried.set(code, Date.now()); const rec = all.get(code) ?? { code, v: 2, secret: null, got: {} }; if (!rec.league) { take(rec, await api(`/${code}`)); if (!rec.league || all.has(code)) return; await keep(rec); } await refresh(rec); }));
    then();
  }
  function redraw(code) { if (now?.code === code && T.shownKey() === now.key) now.draw(); }
  const show = (rec, key, draw) => { now = { code: rec.code, key, draw }; T.left(); };
  // Back to a league page after a while: see what has been played since
  document.addEventListener('visibilitychange', () => { const rec = now && all.get(now.code); if (document.visibilityState === 'visible' && rec && T.shownKey() === now.key && Date.now() - rec.seenAt > 30e3) look(rec); });
  const seen = rec => (rec.stale ? `Offline. Last seen ${clock(rec.seenAt)}` : asking ? 'Checking for results…' : `Updated ${clock(rec.seenAt)}`);

  // A change by an organiser. make(league) gives the fields that are different. Arts: { slot: data URL or null }
  async function save(rec, make, arts = {}) {
    try { if (make) take(rec, await api(`/${rec.code}`, 'PUT', { ...rec.league, ...make(rec.league), rev: rec.league.rev }, rec.secret)); } catch (e) {
      if (e.code === 'changed') { take(rec, e.data); await keep(rec); }
      throw e;
    }
    for (const [slot, data] of Object.entries(arts)) take(rec, await api(`/${rec.code}/art/${slot}`, 'PUT', { data }, rec.secret));
    await keep(rec); app.changed();
  }

  // ================================================================
  // THE LEAGUE
  // ================================================================
  async function open(code) {
    const rec = all.get(code);
    if (!rec) { await arrived(code); return; }
    if (isHidden(rec)) { gonePage(rec); return; }
    home(rec); look(rec);
  }
  /** The code of a league was typed, scanned or opened. got = what the server said, if it has been asked. */
  async function arrived(code, got = null, secret = null) {
    listBack = null;
    try {
      got ??= await api(`/${code}`);
      const rec = all.get(code) ?? { code, v: 2, secret: null, got: {} };
      if (secret) rec.secret = secret;
      setForgot(forgot().filter(c => c !== code)); delete rec.removedAt; take(rec, got); await keep(rec); app.changed();
      if (secret) say('You are now an organiser of this league');
      home(rec); look(rec);
    } catch (e) { T.fail('League', e, () => arrived(code, got, secret)); }
  }
  function gonePage(rec) {
    page({
      key: `lgx-${rec.code}`, title: rec.name, meta: rec.deletedAt ? 'Deleted by the organiser' : 'Removed from this device', back: T.hub, nav: true,
      body: `<div class="empty-card"><b>${rec.deletedAt ? 'This league has been deleted' : 'You removed this league'}</b><p>${rec.deletedAt ? (isOrg(rec) ? `You can bring it back for everyone for ${KEEP_REMOVED} days.` : 'Only an organiser can bring it back.') : 'Restore it to see it again.'}</p>${!rec.deletedAt || isOrg(rec) ? '<button type="button" class="btn btn-primary btn-full" data-a="restore">Restore</button>' : ''}</div><button type="button" class="tn-link" data-a="forget">Delete from this device</button>`,
      on: {
        restore: (_, b) => run(b, 'Restoring…', async () => { if (rec.deletedAt) take(rec, await api(`/${rec.code}/restore`, 'POST', {}, rec.secret)); delete rec.removedAt; await keep(rec); app.changed(); home(rec); look(rec); }),
        forget: async () => { setForgot([...forgot(), rec.code]); all.delete(rec.code); await app.store.delete(rec.code).catch(() => {}); app.changed(); T.hub(); },
      },
    });
  }

  const POS = r => `${r.pos}${r.tied ? '=' : ''}`;
  // What the table goes by, in words
  const orderText = lg => (firstBy(lg) === 'match' ? '<b>Match points</b> decide the order. Level clubs are split by league points.' : '<b>League points</b> decide the order. Level clubs are split by match points.');
  const ahead = (lg, r) => (firstBy(lg) === 'match' ? `${half(r.for)} match ${r.for === 1 || r.for === 0.5 ? 'point' : 'points'}` : `${half(r.points)} ${r.points === 1 || r.points === 0.5 ? 'point' : 'points'}`);
  function tableHtml(rec, rows, { on = null, lg = rec.league } = {}) {
    return `<div class="su-card lg-table by-${firstBy(lg)}" role="table" aria-label="League table"><div class="lg-tr is-head" role="row"><span role="columnheader">#</span><span role="columnheader">Club</span>${[['P', 'Played'], ['W', 'Won'], ['D', 'Drawn'], ['L', 'Lost'], ['Match pts', `Match points${firstBy(lg) === 'match' ? ', decides the order' : ''}`], ['League pts', `League points${firstBy(lg) === 'league' ? ', decides the order' : ''}`]].map(([a, b]) => `<span role="columnheader" title="${b}" aria-label="${b}">${a}</span>`).join('')}</div>
      ${rows.map(r => `<button type="button" class="lg-tr${r.pos === 1 && r.played ? ' is-first' : ''}${r.id === on ? ' is-on' : ''}" role="row" data-a="club" data-v="${r.id}" data-flip="lg:${r.id}"><span role="cell">${r.played ? POS(r) : '–'}</span><span class="lg-club" role="cell">${crest(rec, r.club)}<b>${esc(r.club.name)}</b></span>${[r.played, r.won, r.drawn, r.lost].map(n => `<span role="cell">${n}</span>`).join('')}<span class="lg-mp" role="cell">${half(r.for)}</span><span class="lg-lp" role="cell">${half(r.points)}</span></button>`).join('')}</div><p class="su-lead lg-order">${orderText(lg)}</p>`;
  }
  const playerRow = (rec, p, i = null, sub = null) => `<button type="button" class="su-row" data-a="player" data-v="${esc(p.key)}" data-who="${esc(`${p.name} ${nameOf(rec, p.club)}`.toLowerCase())}">${i == null ? '' : `<span class="tn-no">${i}</span>`}<span class="su-id"><b>${esc(p.name)}</b><small>${esc(nameOf(rec, p.club))}. ${sub ?? `${plural(p.played, 'match').replace('matchs', 'matches')}${p.best ? `, best ${p.best.points}pts` : ''}`}</small></span><strong class="tn-num">${half(p.points)}</strong></button>`;
  const momentRow = (rec, m) => `<button type="button" class="su-row lg-moment is-${m.kind}" data-a="fixture" data-v="${m.fixture}"><span class="su-id"><small class="lg-kind">${MOMENT[m.kind]}</small><b>${esc(m.names.join(' & ') || nameOf(rec, m.club))}</b><small>${esc(momentText(m))}. ${m.names.length ? `${esc(nameOf(rec, m.club))} v ${esc(nameOf(rec, m.rival))}` : `v ${esc(nameOf(rec, m.rival))}`}</small></span>${chevron}</button>`;
  function fixtureRow(rec, f) {
    const o = outcome(rec.league, f, rec.got ?? {}), side = (id, n, win) => `<span class="lg-side${win ? ' is-won' : ''}">${crest(rec, clubOf(rec.league, id))}<b>${esc(nameOf(rec, id))}</b>${o.state === 'none' ? '' : `<strong>${half(n)}</strong>`}</span>`, d = rec.got?.[f.id];
    return `<button type="button" class="su-row lg-fixture" data-a="fixture" data-v="${f.id}"><span class="su-id">${side(f.home, o.home, o.state === 'final' && o.home > o.away)}${side(f.away, o.away, o.state === 'final' && o.away > o.home)}<small>${[f.date ? dayText(f.date) : o.state === 'final' ? '' : 'No date yet', esc(f.course?.name ?? d?.course ?? ''), f.hand ? '' : esc(gamesText(f.games)), o.typed ? 'Entered manually' : ''].filter(Boolean).join(', ')}</small></span>${o.state === 'live' ? tag('LIVE', 'lime') : o.state === 'final' ? '' : f.code ? tag('Set up') : ''}${chevron}</button>`;
  }
  const state = (rec, f) => outcome(rec.league, f, rec.got ?? {}).state;
  const on = (rec, back) => ({ club: v => clubPage(rec, v, back), player: v => playerPage(rec, v, back), fixture: v => fixturePage(rec, v, back) });

  function home(rec) {
    const key = `lg-${rec.code}`; show(rec, key, () => home(rec));
    const lg = rec.league, got = rec.got ?? {}, rows = table(lg, got), ps = players(lg, got), ms = moments(lg, got), fx = inOrder(lg.fixtures), live = fx.filter(f => state(rec, f) === 'live'), to = fx.filter(f => state(rec, f) === 'none'), done = fx.length - live.length - to.length, back = () => home(rec);
    const top = bestScores(ps, 1)[0], next = [...live, ...to].slice(0, 3), over = lg.status === 'finished', champs = rows.filter(r => r.pos === 1), tabled = hasTable(lg);
    const last = fx.filter(f => state(rec, f) === 'final').slice(-3).reverse(), played = fx.length ? `${done} of ${plural(fx.length, 'fixture')} played` : '', share_ = text => `<button type="button" class="su-pill su-wide" data-a="picture">${text}</button>`;
    const sponsor = lg.sponsor.name || lg.sponsor.art ? `<div class="sky-sponsor lg-sponsor">${picture(artUrl(rec.code, 'sponsor', lg.sponsor.art))}${lg.sponsor.name ? `<span>Sponsored by <b>${esc(lg.sponsor.name)}</b></span>` : ''}</div>` : '';
    page({
      key, title: lg.name, meta: seen(rec), back: listBack ? () => listBack() : T.hub, nav: true, pill: live.length ? 'LIVE' : over ? 'FINAL' : '',
      body: `${isOrg(rec) && !over ? `<button type="button" class="tn-big is-lime" data-a="newMatch"><span class="su-id"><b>Set up a Club Match</b><small>It goes straight into this league</small></span>${chevron}</button>` : ''}${tabled && over && done ? `<div class="cup-won" style="background:${esc(champs[0].club.colour)};color:#fff"><b>${esc(champs.map(r => r.club.name).join(' and '))} ${champs.length > 1 ? 'share the title' : 'win the league'}</b><span>${ahead(lg, champs[0])}</span></div>` : ''}
        ${tabled ? `${label('Table', played)}${tableHtml(rec, rows)}${sponsor}${share_('Share the table as a picture')}` : ''}
        ${next.length ? `${label(live.length ? 'On now and next' : 'Next')}<div class="su-card">${next.map(f => fixtureRow(rec, f)).join('')}</div>` : ''}
        ${!tabled && last.length ? `${label('Latest results', played)}<div class="su-card">${last.map(f => fixtureRow(rec, f)).join('')}</div>` : ''}
        ${fx.length ? '<button type="button" class="su-second tn-wide" data-a="fixtures">All fixtures and results</button>' : '<p class="su-lead su-gap">No matches yet.</p>'}
        ${tabled ? '' : `${done ? share_('Share the results as a picture') : ''}${sponsor}`}
        ${ps.length ? `${label('Top players', 'Points won')}<div class="su-card">${ps.slice(0, 3).map((p, i) => playerRow(rec, p, i + 1)).join('')}</div>${top ? `<p class="su-lead su-gap">Best score: <b>${esc(top.name)}</b>, ${top.best.points} Stableford points${top.best.holes < 18 ? ` in ${top.best.holes} holes` : ''}.</p>` : ''}<button type="button" class="su-second tn-wide" data-a="players">All players</button>` : ''}
        ${ms.length ? `${label('Key moments')}<div class="su-card">${ms.slice(0, 3).map(m => momentRow(rec, m)).join('')}</div>${ms.length > 3 ? `<button type="button" class="su-second tn-wide" data-a="moments">All ${ms.length} key moments</button>` : ''}` : ''}
        ${!ps.length && !ms.length ? '<p class="su-lead su-gap">Players and key moments show here once the first Club Match has been played.</p>' : ''}
        ${tabled ? '' : `${label('Clubs')}<div class="su-card">${[...lg.clubs].sort((a, b) => a.name.localeCompare(b.name)).map(c => `<button type="button" class="su-row" data-a="club" data-v="${c.id}"><span class="lg-club">${crest(rec, c)}<b>${esc(c.name)}</b></span>${chevron}</button>`).join('')}</div>`}
        <div class="su-two su-gap"><button type="button" class="su-pill" data-a="share">Share code</button>${isOrg(rec) ? '<button type="button" class="su-pill" data-a="manage">Organiser controls</button>' : '<button type="button" class="su-pill" data-a="how">How it works</button>'}</div>
        <button type="button" class="tn-link" data-a="leave">Remove from this device</button>`,
      on: {
        ...on(rec, back), picture: (_, b) => sharePic(rec, b), fixtures: () => fixturesPage(rec, back), players: () => playersPage(rec, back), moments: () => momentsPage(rec, back), share: () => codePage(rec), manage: () => manage(rec), how: () => how(rec), newMatch: () => T.startMatch({ code: rec.code }),
        leave: () => sheet({ title: `Remove ${lg.name} from this device?`, text: `You can restore it from Tournaments > History, or open its code again.`, buttons: [{ label: 'Remove', danger: true, run: async () => { rec.removedAt = Date.now(); await keep(rec); app.changed(); T.hub(); say('Removed. It is in History'); } }, { label: 'Cancel', quiet: true }] }),
      },
    });
    if (tabled || done) makePicture(rec).catch(() => {});   // drawn ahead: a phone only opens its share menu straight after a tap
  }
  const pointsText = p => `${pts(p.win)} for a win, ${half(p.draw)} for a draw${p.loss ? `, ${half(p.loss)} for a defeat` : ''}${p.match ? ', plus every match point won' : ''}`;
  const how = rec => sheet({ title: hasTable(rec.league) ? 'How the table works' : 'How it works', text: `${hasTable(rec.league) ? `${pointsText({ ...POINTS, ...rec.league.points })}. ${firstBy(rec.league) === 'match' ? 'The table goes by match points, which are the individual matches won and halved. Clubs level on those are split by league points' : 'The table goes by league points. Clubs level on those are split by match points, which are the individual matches won and halved'}, then by match points won less lost. ` : ''}A fixture counts once every match in it is finished. Top players are in order of points won: 1 for a win and ½ for a halved match. Best scores are Stableford points off a full handicap, from Singles and Better Ball.`, buttons: [{ label: 'OK', main: true }] });

  function fixturesPage(rec, back) {
    const key = `lgf-${rec.code}`, again = () => fixturesPage(rec, back); show(rec, key, again);
    const fx = inOrder(rec.league.fixtures), months = new Map(), toPlay = fx.filter(f => state(rec, f) === 'none').length;
    fx.forEach(f => { const m = f.date ? new Date(`${f.date}T12:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : 'No date yet'; months.set(m, [...(months.get(m) ?? []), f]); });
    page({
      key, title: 'Fixtures and results', meta: rec.league.name, back, nav: true,
      body: `${fx.length ? `<p class="su-lead">In date order. ${toPlay ? `${toPlay} of ${fx.length} still to play.` : 'All played.'}</p>` : '<p class="su-lead">No fixtures yet.</p>'}${[...months].map(([m, list]) => `${label(m, String(list.length))}<div class="su-card">${list.map(f => fixtureRow(rec, f)).join('')}</div>`).join('')}
        ${canType(rec) ? '<button type="button" class="su-second tn-wide" data-a="hand">Add a result by hand</button>' : ''}${isOrg(rec) ? '<button type="button" class="su-second tn-wide" data-a="add">Add a fixture</button>' : ''}`,
      on: { ...on(rec, again), add: () => fixtureEdit(rec, null, again), hand: () => resultForm(rec, null, again) },
    });
  }
  function playersPage(rec, back, sort = 'points') {
    const key = `lgp-${rec.code}`, again = () => playersPage(rec, back, sort); show(rec, key, () => { if (document.activeElement?.id !== 'lg-q') again(); });
    const ps = players(rec.league, rec.got ?? {}), list = sort === 'best' ? bestScores(ps, ps.length) : sort === 'rate' ? ps.filter(p => p.played > 1).sort((a, b) => b.rate - a.rate || b.played - a.played) : ps;
    const sub = p => (sort === 'best' ? `${p.best.points} points${p.best.holes < 18 ? ` in ${p.best.holes} holes` : ''}` : sort === 'rate' ? `${Math.round(p.rate * 100)}% of points from ${p.played} matches` : null);
    page({
      key, title: 'Players', meta: rec.league.name, back, nav: true, segs: { sort: v => playersPage(rec, back, v) },
      body: `${seg('sort', [['points', 'Points'], ['rate', 'Win rate'], ['best', 'Best score']], sort)}${ps.length > 10 ? '<label class="su-field"><input type="search" id="lg-q" placeholder="Search players or clubs" autocomplete="off" aria-label="Search players or clubs"></label>' : '<div class="su-gap"></div>'}
        ${list.length ? `<div class="su-card">${list.map((p, i) => playerRow(rec, p, i + 1, sub(p))).join('')}</div>` : `<p class="su-lead">${sort === 'rate' ? 'Win rates show for anyone who has played twice.' : 'Nobody has played yet.'}</p>`}
        <p class="su-lead su-gap">${sort === 'best' ? 'Stableford points off a full handicap, on the holes that were played. From Singles and Better Ball.' : 'A win is 1 point and a halved match ½. Partners each get the point.'}</p>`,
      on: on(rec, again), wire: el => el.querySelector('#lg-q')?.addEventListener('input', e => { const q = e.target.value.trim().toLowerCase(); el.querySelectorAll('[data-who]').forEach(r => { r.style.display = r.dataset.who.includes(q) ? '' : 'none'; }); }),
    });
  }
  function momentsPage(rec, back) {
    const key = `lgm-${rec.code}`, again = () => momentsPage(rec, back); show(rec, key, again);
    page({ key, title: 'Key moments', meta: rec.league.name, back, nav: true, body: `<div class="su-card">${moments(rec.league, rec.got ?? {}).map(m => momentRow(rec, m)).join('')}</div><p class="su-lead su-gap">Found in the scores, or added by a captain in their Club Match.</p>`, on: on(rec, again) });
  }
  const stats = list => `<dl class="lg-stats">${list.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  function playerPage(rec, id, back) {
    const key = `lgo-${rec.code}`, again = () => playerPage(rec, id, back); show(rec, key, again);
    const lg = rec.league, p = players(lg, rec.got ?? {}).find(q => q.key === id);
    if (!p) { back(); return; }
    const c = clubOf(lg, p.club), ms = moments(lg, rec.got ?? {}).filter(m => m.club === p.club && m.names.some(n => playerKey(p.club, n) === id));
    page({
      key, title: p.name, meta: `${nameOf(rec, p.club)}, ${lg.name}`, back, nav: true,
      body: `<button type="button" class="lg-hero" data-a="club" data-v="${p.club}" style="background:${esc(c?.colour ?? '#1e3a6e')}">${c?.crest ? picture(crestUrl(rec, c), 'is-big') : ''}<b>${half(p.points)}</b><span>${p.points === 1 || p.points === 0.5 ? 'point' : 'points'} from ${p.played === 1 ? '1 match' : `${p.played} matches`}</span></button>
        ${stats([['Won', p.won], ['Halved', p.halved], ['Lost', p.lost], ['Win rate', `${Math.round(p.rate * 100)}%`], ['Best Stableford', p.best ? `${p.best.points}${p.best.holes < 18 ? `<small> in ${p.best.holes} holes</small>` : ''}` : '–'], ['Best gross', p.gross ?? '–']])}
        ${ms.length ? `${label('Key moments')}<div class="su-card">${ms.map(m => momentRow(rec, m)).join('')}</div>` : ''}
        ${label('Matches')}<div class="su-card">${[...p.games].reverse().map(g => `<button type="button" class="su-row" data-a="fixture" data-v="${g.fixture}"><span class="su-id"><b>${esc(g.against.join(' & '))}</b><small>${cupGame(g.game).title}, ${esc(nameOf(rec, g.rival))}${g.with.length ? `<br>With ${esc(g.with.join(' & '))}` : ''}${g.pts != null ? `<br>${g.pts} Stableford points${g.holes < 18 ? ` in ${g.holes} holes` : ''}` : ''}</small></span><em class="lg-res is-${g.won ? 'w' : g.halved ? 'd' : 'l'}">${g.won ? `Won ${esc(g.text)}`.trim() : g.halved ? 'Halved' : `Lost ${esc(g.text)}`.trim()}</em></button>`).join('')}</div>`,
      on: on(rec, again),
    });
  }
  function clubPage(rec, id, back) {
    const key = `lgc-${rec.code}`, again = () => clubPage(rec, id, back); show(rec, key, again);
    const lg = rec.league, s = clubStats(lg, rec.got ?? {}, id), { row } = s, line = ([w, d, l]) => `${w} won, ${d} drawn, ${l} lost`;
    page({
      key, title: row.club.name, meta: lg.name, back, nav: true,
      body: `<div class="lg-hero" style="background:${esc(row.club.colour)}">${row.club.crest ? picture(crestUrl(rec, row.club), 'is-big') : ''}${hasTable(lg) ? `<b>${half(firstBy(lg) === 'match' ? row.for : row.points)}</b><span>${ahead(lg, row).replace(/^\S+ /, '')}${row.played ? `, ${row.tied ? 'level ' : ''}${['first', 'second', 'third'][row.pos - 1] ?? `${row.pos}th`} of ${lg.clubs.length}` : ''}</span>` : `<b>${row.won}</b><span>${row.played ? `${row.won === 1 ? 'win' : 'wins'} from ${row.played} played` : 'wins, nothing played yet'}</span>`}${row.form.length ? `<div class="lg-form" aria-label="Last results, newest last">${row.form.slice(-6).map(x => `<i class="is-${x.toLowerCase()}">${x}</i>`).join('')}</div>` : ''}</div>
        ${stats([['Played', row.played], ['Won', row.won], ['Drawn', row.drawn], ['Lost', row.lost], ['Match points for', half(row.for)], ['Against', half(row.against)], ...(hasTable(lg) ? [['League points', half(row.points)]] : [])])}
        ${row.played ? `<div class="su-card"><div class="su-row"><span class="su-id"><small>At home</small><b>${line(s.side.home)}</b></span></div><div class="su-row"><span class="su-id"><small>Away</small><b>${line(s.side.away)}</b></span></div>${s.best ? `<button type="button" class="su-row" data-a="fixture" data-v="${s.best.fixture}"><span class="su-id"><small>Biggest win</small><b>${s.best.text} v ${esc(nameOf(rec, (f => (f.home === id ? f.away : f.home))(lg.fixtures.find(f => f.id === s.best.fixture))))}</b></span>${chevron}</button>` : ''}${s.games.map(g => `<div class="su-row"><span class="su-id"><small>${g.title}</small><b>${half(g.points)} of ${pts(g.played).replace('pts', 'points').replace('pt', 'point')}</b></span></div>`).join('')}</div>` : ''}
        ${s.players.length ? `${label('Players', 'Points won')}<div class="su-card">${s.players.map((p, i) => playerRow(rec, p, i + 1)).join('')}</div>` : ''}
        ${s.moments.length ? `${label('Key moments')}<div class="su-card">${s.moments.map(m => momentRow(rec, m)).join('')}</div>` : ''}
        ${s.fixtures.length ? `${label('Fixtures and results')}<div class="su-card">${s.fixtures.map(f => fixtureRow(rec, f)).join('')}</div>` : ''}`,
      on: on(rec, again),
    });
  }

  // ── One fixture ────────────────────────────────────────────────
  function fixturePage(rec, id, back) {
    const key = `lgg-${rec.code}`, again = () => fixturePage(rec, id, back); show(rec, key, again);
    const lg = rec.league, f = lg.fixtures.find(x => x.id === id);
    if (!f) { back(); return; }
    const o = outcome(lg, f, rec.got ?? {}), d = !f.result && f.code ? rec.got?.[f.id] : null, org = isOrg(rec), may = canType(rec, f), locked = f.code && o.state === 'final', first = f.leg && lg.fixtures.find(x => x.id === f.leg), second = returnOf(lg, f), h = d?.clubs ? homeSide(lg, f, d) : 'blue', ms = moments(lg, rec.got ?? {}).filter(m => m.fixture === id);
    const side = (c, n) => `<div style="background:${esc(c.colour)}">${c.crest ? picture(crestUrl(rec, c), 'is-big') : ''}<b>${esc(c.name)}</b>${o.state === 'none' ? '' : `<strong>${half(n)}</strong>`}</div>`;
    const word = o.state === 'none' ? (f.code ? 'Not started' : 'To play') : o.state === 'live' ? 'As it stands' : o.home === o.away ? 'Match drawn' : `${nameOf(rec, o.home > o.away ? f.home : f.away)} win`;
    page({
      key, title: title(rec, f), meta: [f.date ? dayText(f.date) : '', f.course?.name ?? d?.course].filter(Boolean).join(', ') || lg.name, back, nav: true, pill: o.state === 'live' ? 'LIVE' : o.state === 'final' ? 'FINAL' : '',
      body: `<div class="lg-versus">${side(clubOf(lg, f.home), o.home)}${side(clubOf(lg, f.away), o.away)}</div><p class="lg-word">${esc(word)}${o.typed ? `<small>Entered manually${f.result.by ? ` by ${esc(f.result.by)}` : ''}</small>` : ''}</p>${f.result?.note ? `<p class="su-lead lg-note">${esc(f.result.note)}</p>` : ''}
        ${d?.gone ? '<div class="su-note is-amber"><b>This match can’t be found</b><span>It was deleted before it finished. The organiser can set it up again.</span></div>' : ''}
        ${org && d?.clubs && ![d.clubs.blue, d.clubs.red].some(n => [f.home, f.away].some(id => tidy(n).toLowerCase() === tidy(nameOf(rec, id)).toLowerCase())) ? `<div class="su-note is-amber"><b>Is this the right match?</b><span>It is ${esc(d.clubs.blue)} v ${esc(d.clubs.red)}. It counts as ${esc(title(rec, f))}.</span></div>` : ''}
        ${org && !f.code && !f.result ? '<button type="button" class="su-next" data-a="setup">Set up this Club Match</button><button type="button" class="su-second tn-wide" data-a="link">Use a Club Match already set up</button>' : ''}${may && !f.code ? `<button type="button" class="su-second tn-wide" data-a="result">${f.result ? 'Change the result' : 'Enter the result by hand'}</button>` : ''}
        ${f.result?.matches ? `${label('Matches')}<div class="su-card lg-matches">${f.result.matches.map(m => `<div>${['home', 'away'].map(k => `<span class="${m.side === k ? 'is-won' : ''}"${m.side === k ? ` style="background:${esc(clubOf(lg, f[k]).colour)}"` : ''}>${esc(m[k].join(' & '))}</span>`).join(`<b>${m.side ? 'v' : 'Halved'}</b>`)}</div>`).join('')}</div>` : ''}
        ${!org && !may && o.state === 'none' && !f.code ? '<p class="su-lead">The organiser has not set this match up yet.</p>' : ''}
        ${f.code && !d?.gone ? `<button type="button" class="${o.state === 'final' ? 'su-second tn-wide' : 'su-next'}" data-a="match">${o.state === 'live' ? 'Open the live board' : 'Open the Club Match'}</button>` : ''}
        ${d?.matches?.length ? d.matches.reduce((a, m) => { (a[m.round] ??= []).push(m); return a; }, []).filter(Boolean).map((list, i, r) => `${label(`${r.length > 1 ? `Round ${list[0].round}, ` : ''}${cupGame(list[0].game).title}`)}<div class="su-card lg-matches">${list.map(m => { const won = m.side && (m.side === h ? 0 : 1), x = [m[h], m[h === 'blue' ? 'red' : 'blue']]; return `<div>${x.map((n, k) => `<span class="${won === k ? 'is-won' : ''}"${won === k ? ` style="background:${esc(clubOf(lg, k ? f.away : f.home).colour)}"` : ''}>${esc(n.join(' & '))}</span>`).join(`<b>${esc(m.text || '–')}</b>`)}</div>`; }).join('')}</div>`).join('') : ''}
        ${ms.length ? `${label('Key moments')}<div class="su-card">${ms.map(m => momentRow(rec, m).replace('data-a="fixture"', 'disabled').replace(chevron, '')).join('')}</div>` : ''}
        ${first ? `${label('Return of')}<div class="su-card">${fixtureRow(rec, first)}</div>` : ''}${second ? `${label('Return fixture')}<div class="su-card">${fixtureRow(rec, second)}</div>` : ''}
        ${f.hand ? '' : `${label('Format')}<div class="su-card">${f.games.map((g, i) => `<div class="su-row"><span class="su-id"><b>${f.games.length > 1 ? `Round ${i + 1}, ` : ''}${cupGame(g).title}</b><small>${cupGame(g).line}</small></span></div>`).join('')}</div>`}
        ${org ? `<div class="su-two su-gap"><button type="button" class="su-pill" data-a="copy">Duplicate match</button><button type="button" class="su-pill" data-a="reverse">Reverse fixture</button></div>` : ''}
        ${locked ? '<p class="su-lead su-gap">Scored in Leaderboard, so this result is locked.</p>' : ''}${org && locked ? '<button type="button" class="tn-link" data-a="reopen">Reopen this result</button>' : ''}
        ${may && f.result ? '<button type="button" class="tn-link" data-a="unresult">Delete this result</button>' : ''}${org ? '<button type="button" class="tn-link" data-a="edit">Change this fixture</button>' : ''}`,
      on: { setup: () => setUp(rec, f), link: () => link(rec, f, again), result: () => resultForm(rec, f, again), unresult: () => dropResult(rec, f, again, back),
        copy: () => copyFixture(rec, f, false, again), reverse: () => (second ? sheet({ title: 'There is a return fixture already', text: `${title(rec, second)}${second.date ? `, ${dayText(second.date)}` : ', with no date yet'}.`, buttons: [{ label: 'Open it', main: true, run: () => fixturePage(rec, second.id, again) }, { label: 'Make another', run: () => copyFixture(rec, f, true, again) }, { label: 'Cancel', quiet: true }] }) : copyFixture(rec, f, true, again)),
        reopen: () => sheet({ title: 'Reopen this result?', text: 'The match is taken out of the league, and you enter the result by hand. The match itself and its scores stay as they are, but its players no longer count in the league’s stats unless you name them.', buttons: [{ label: 'Reopen it', danger: true, run: () => run(null, '', async () => { await put(rec, f, { code: null, result: null }); again(); resultForm(rec, rec.league.fixtures.find(x => x.id === id), again); }) }, { label: 'Keep it locked', main: true }] }),
        match: () => T.openMatch(f.code, { league: rec.code, back: () => { again(); look(rec); } }), edit: () => fixtureEdit(rec, f, back, again) },
    });
  }
  const put = (rec, f, change) => save(rec, lg => ({ fixtures: lg.fixtures.map(x => (x.id === f.id ? { ...x, ...change } : x)) }));
  // The Club Match setup, with everything the league already knows filled in
  async function setUp(rec, f) {
    const lg = rec.league, [h, a] = [f.home, f.away].map(id => clubOf(lg, id)), pic = url => (url ? asData(url).catch(() => undefined) : undefined), c = f.course && app.courses().find(x => x.id === f.course.id || x.name === f.course.name);
    T.busy(title(rec, f), () => fixturePage(rec, f.id, () => home(rec)));
    const [blue, red, sponsor] = await Promise.all([pic(crestUrl(rec, h)), pic(crestUrl(rec, a)), pic(artUrl(rec.code, 'sponsor', lg.sponsor.art))]);
    T.startMatch({
      code: rec.code, fixture: f.id, name: title(rec, f).slice(0, 60), date: f.date, games: f.games, min: lg.min, sponsor: { name: lg.sponsor.name, art: sponsor }, course: c ? snapCourse(c, c.tees[app.lastTee(c)] ?? c.tees[0]) : undefined,
      teams: { blue: { name: h.name, short: h.short, colour: h.colour, art: blue }, red: { name: a.name, short: a.short, colour: a.colour === h.colour ? COLOURS.find(x => x[1] !== h.colour)[1] : a.colour, art: red } },
    });
  }
  // A new league on the server, and on this phone as its organiser
  async function create(body, arts, sent = () => {}) {
    const old = () => new Error('Leagues are not ready on the server yet. Your setup is saved, so try again later.');
    let ready; try { ready = await api('/cup'); } catch (e) { throw e.code === 'offline' ? e : old(); }
    if (!ready.league) throw old();
    const secret = T.randomKey(), { code } = await api('/league', 'POST', { ...body, organiserHash: await T.sha256(secret) }, null, { account: true });
    sent();
    const rec = { code, v: 2, secret, got: {}, marks: {}, name: body.name, seenAt: Date.now(), league: { ...body, code, rev: 1, status: 'open', createdAt: Date.now() } };
    await keep(rec); app.changed();
    await save(rec, null, arts).catch(() => sheet({ title: 'The pictures were not sent', text: 'The league is published without all of its crests. Add them in Organiser controls, under Clubs.', buttons: [{ label: 'OK', main: true }] }));
    return rec;
  }
  // What a league gains with a new match: a club it has not met before, and the fixture. One that was waiting for a match
  // between the same two is used, rather than have the fixture twice.
  function withMatch(lg, match, t, leg = null) {
    const clubs = [...lg.clubs], added = {}, [home, away] = ['blue', 'red'].map(k => {
      const x = t.cup.teams[k], had = clubs.find(c => tidy(c.name).toLowerCase() === tidy(x.name).toLowerCase());
      if (had) return had.id;
      const id = shortId('c'); clubs.push({ id, name: tidy(x.name), short: x.short || shortOf(x.name), colour: x.colour }); added[k] = id; return id;
    });
    const date = t.rounds[0].date ?? t.starts ?? null, course = t.rounds[0].course, about = { code: match, result: null, date, course: course ? { id: course.id, name: course.name } : null, games: t.rounds.map(r => r.game).slice(0, MOST_ROUNDS), ...(leg && lg.fixtures.some(f => f.id === leg && f.home === away && f.away === home) ? { leg } : {}) };
    const open = lg.fixtures.filter(f => f.home === home && f.away === away && !f.code && !f.result), at = open.find(f => f.date === date) ?? open[0];
    return { added, change: { clubs, fixtures: at ? lg.fixtures.map(f => (f === at ? { ...f, ...about } : f)) : [...lg.fixtures, { id: shortId('f'), home, away, ...about }] } };
  }
  async function putIn(x, match, t, arts) {
    const crests = added => Object.fromEntries(Object.entries(added).filter(([k]) => arts[k]).map(([k, id]) => [id, arts[k]]));
    if (x.fresh) {
      const { added, change } = withMatch({ clubs: [], fixtures: [] }, match, t);
      return create({ name: tidy(x.name), ...change, table: !!x.table, first: firstBy(x), points: { ...POINTS, ...x.points }, games: change.fixtures[0].games, min: t.cup.min, sponsor: { name: tidy(t.cup.sponsor?.name) } }, { ...crests(added), ...(arts.sponsor ? { sponsor: arts.sponsor } : {}) });
    }
    const rec = all.get(x.code); if (!rec) throw new Error('That league is not on this phone any more.');
    let added = {};
    const go = () => save(rec, lg => { if (lg.fixtures.some(f => f.code === match)) { added = {}; return {}; } const w = withMatch(lg, match, t, x.leg); added = w.added; return w.change; });
    try { await go(); } catch (e) { if (e.code !== 'changed') throw e; await go(); }
    await save(rec, null, crests(added)).catch(e => console.warn('[league] crests not sent:', e.message));
    return rec;
  }
  /** A Club Match has just been published for a league: one of its fixtures, a new one in it, or the first of a new season */
  async function made(x, match, t, arts = {}) {
    if (!x.fixture) {
      try { const rec = await putIn(x, match, t, arts); setTimeout(() => say(x.fresh ? `${rec.name} has started` : `Added to ${rec.name}`), 600); } catch (e) {
        const name = x.fresh ? x.name : all.get(x.code)?.name ?? 'the league';
        setTimeout(() => sheet({ title: 'The match is not in the league yet', text: `${match} is published, but ${name} could not be ${x.fresh ? 'started' : 'changed'}. ${e.message}`, buttons: [{ label: 'Try again', main: true, run: () => made(x, match, t, arts) }, { label: 'Not now', quiet: true }] }), 600);
      }
      return;
    }
    const { code, fixture } = x, rec = all.get(code), f = rec?.league.fixtures.find(q => q.id === fixture);
    if (!f) return;
    try { try { await put(rec, f, { code: match, result: null }); } catch (e) { if (e.code !== 'changed') throw e; await put(rec, f, { code: match, result: null }); } } catch (e) {
      sheet({ title: 'The match is not in the league yet', text: `${e.message} Open the fixture in ${rec.name}, choose “Use a Club Match already set up” and enter ${match}.`, buttons: [{ label: 'OK', main: true }] });
    }
  }
  // ── For the Club Match setup ───────────────────────────────────
  const choices = () => mine().filter(r => isOrg(r) && !isHidden(r) && r.league.status !== 'finished').map(r => choice(r.code));
  const secretOf = code => all.get(code)?.secret ?? '';
  const choice = code => { const r = all.get(code); return r ? { code, name: r.name, clubs: r.league.clubs, games: r.league.games, min: r.league.min, sponsor: r.league.sponsor } : null; };
  // A club's crest, or the sponsor's logo, as a data URL. undefined when there is none or it can't be fetched
  const crestData = async (code, id) => { const r = all.get(code), ver = id === 'sponsor' ? r?.league.sponsor.art : clubOf(r?.league ?? { clubs: [] }, id)?.crest; return ver ? asData(artUrl(code, id, ver)).catch(() => undefined) : undefined; };
  function link(rec, f, back) {
    const known = T.clubMatches().filter(m => !rec.league.fixtures.some(x => x.code === m.code)).slice(0, 8), use = (code, btn) => run(btn, 'Adding…', async () => { await put(rec, f, { code, result: null }); closeSheet(); back(); look(rec); say('The match is in the league'); });
    sheet({
      title: 'Which Club Match?', text: 'The first club in it is the home club, unless the names say otherwise.',
      html: `${known.length ? `<div class="su-card tn-scroll">${known.map(m => `<button type="button" class="su-row" data-k="${m.code}"><span class="su-id"><b>${esc(m.name)}</b><small>${m.code}</small></span></button>`).join('')}</div>` : ''}<label class="su-field"><span>${known.length ? 'Or its code' : 'Its code'}</span><input id="lg-code" class="tn-code-in" type="text" maxlength="6" autocapitalize="characters" autocomplete="off" spellcheck="false"></label><p class="su-why" data-why></p>`,
      wire: el => { const i = $('lg-code'), why = () => gate(el, i.value.length === 6 ? '' : 'Enter all six characters'); i.addEventListener('input', () => { i.value = i.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); why(); }); why(); el.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', () => use(b.dataset.k))); },
      buttons: [{ label: 'Use this match', main: true, stay: true, run: () => use($('lg-code').value, null) }, { label: 'Cancel', quiet: true }],
    });
  }
  // ── A result typed in by hand ──────────────────────────────────
  // By an organiser, or by a captain or assistant captain for their own club. The server checks a captain's key from one
  // of this league's Club Matches.
  const clubHeld = (rec, c) => { const f = rec.league.fixtures.find(x => x.code === c.code), named = rec.league.clubs.find(x => tidy(x.name).toLowerCase() === tidy(c.name).toLowerCase()); return f ? named?.id ?? (c.team === 'blue' ? f.home : f.away) : null; };
  const myClubs = rec => [...new Set(T.captainOf(rec.code).map(c => clubHeld(rec, c)).filter(Boolean))];
  /** f = one fixture, or any at all when left out */
  function canType(rec, f = null) { if (isOrg(rec)) return true; if (rec.league.status === 'finished') return false; const own = myClubs(rec); return f ? own.includes(f.home) || own.includes(f.away) : own.length > 0; }
  const returnOf = (lg, f) => lg.fixtures.find(x => x.leg === f.id) ?? null;
  async function sendResult(rec, id, method, fixture) {
    take(rec, await api(`/${rec.code}/result/${id}`, method, { ...(fixture ? { fixture } : {}), by: app.me()?.name ?? '', ...(isOrg(rec) ? {} : { keys: T.captainOf(rec.code).filter(c => clubHeld(rec, c)).slice(0, 6).map(({ code, key }) => ({ code, key })) }) }, rec.secret).catch(e => { throw e.code === 'not_found' || e.message === 'Not found' ? new Error('The server needs its update before this can be saved') : e; }));
    await keep(rec); app.changed();
  }
  const score = v => { const s = String(v ?? '').trim().replace(',', '.').replace('½', '.5'); return /^\d{0,2}(\.5|\.0)?$/.test(s) && s !== '' ? Number(s) : null; };
  const people = v => String(v ?? '').split(/\s*(?:&|,|\/|\band\b)\s*/i).map(tidy).filter(Boolean).slice(0, 2);
  function resultForm(rec, f, back) {
    const lg = rec.league, org = isOrg(rec), own = org ? [] : myClubs(rec), was = f?.result, other_ = lg.clubs.find(c => c.id !== (own[0] ?? lg.clubs[0].id));
    const x = { home: f?.home ?? own[0] ?? lg.clubs[0].id, away: f?.away ?? other_.id, date: f?.date ?? null, h: was ? half(was.home) : '', a: was ? half(was.away) : '', note: was?.note ?? '', matches: (was?.matches ?? []).map(m => ({ home: m.home.join(' & '), away: m.away.join(' & '), side: m.side ?? 'half' })) };
    const opts = on_ => lg.clubs.map(c => `<option value="${c.id}"${c.id === on_ ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
    const why = () => (x.home === x.away ? 'Choose two different clubs' : !org && !own.includes(x.home) && !own.includes(x.away) ? 'One of the clubs has to be yours' : score(x.h) == null || score(x.a) == null ? 'Enter both scores, such as 3 and 1, or 2½ and 1½' : x.matches.some(m => !people(m.home).length !== !people(m.away).length) ? 'Name the players on both sides, or take that match out' : '');
    const draw = () => page({
      key: 'lgedit-result', title: was ? 'Change the result' : 'Add a result', meta: f ? title(rec, f) : lg.name, back,
      body: `<p class="su-lead">For a match that was not scored in Leaderboard. It counts in the table, and is marked as entered manually.</p>
        <div class="su-two"><label class="su-field"><span>Home club</span><select id="lg-h">${opts(x.home)}</select></label><label class="su-field"><span>Away club</span><select id="lg-a">${opts(x.away)}</select></label></div>
        <div class="su-two"><label class="su-field"><span>Home score</span><input id="lg-hs" type="text" inputmode="decimal" maxlength="4" autocomplete="off" placeholder="3" value="${esc(x.h)}"></label><label class="su-field"><span>Away score</span><input id="lg-as" type="text" inputmode="decimal" maxlength="4" autocomplete="off" placeholder="1" value="${esc(x.a)}"></label></div>
        <p class="su-lead">Matches won by each club. A halved match is ½ each, so type 2.5 or 2½.</p>
        <label class="su-field"><span>Date, optional</span><input id="lg-date" type="date" value="${esc(x.date ?? '')}"></label>
        <label class="su-field"><span>Note, optional</span><input id="lg-note" type="text" maxlength="120" autocomplete="off" value="${esc(x.note)}"></label>
        ${label('Who played, optional')}<p class="su-lead">Name the players and they count in the player stats. Type a pair as Ann & Bob.</p>
        ${x.matches.map((m, i) => `<div class="su-card lg-who"><div class="su-two"><label class="su-field"><span>${esc(nameOf(rec, x.home))}</span><input data-who-home="${i}" type="text" maxlength="82" autocapitalize="words" autocomplete="off" value="${esc(m.home)}"></label><label class="su-field"><span>${esc(nameOf(rec, x.away))}</span><input data-who-away="${i}" type="text" maxlength="82" autocapitalize="words" autocomplete="off" value="${esc(m.away)}"></label></div>
          ${seg(`won${i}`, [['home', 'Home won'], ['half', 'Halved'], ['away', 'Away won']], m.side)}<button type="button" class="tn-link" data-a="lessMatch" data-v="${i}">Take match ${i + 1} out</button></div>`).join('')}
        ${x.matches.length < 36 ? '<button type="button" class="su-add" data-a="moreMatch">Add a match</button>' : ''}`,
      foot: footer('Save result', { why: why() }),
      segs: Object.fromEntries(x.matches.map((m, i) => [`won${i}`, v => { m.side = v; draw(); }])),
      on: {
        moreMatch: () => { x.matches.push({ home: '', away: '', side: 'half' }); draw(); }, lessMatch: i => { x.matches.splice(Number(i), 1); draw(); },
        next: (_, b) => { if (why()) return; run(b, 'Saving…', async () => {
          const id = f?.id ?? shortId('f');
          await sendResult(rec, id, 'PUT', { home: x.home, away: x.away, date: x.date, result: { home: score(x.h), away: score(x.a), note: tidy(x.note), matches: x.matches.map(m => ({ home: people(m.home), away: people(m.away), side: m.side === 'half' ? null : m.side })).filter(m => m.home.length && m.away.length) } });
          back(); say('Result saved');
        }); },
      },
      wire: el => {
        const set = (id, ev, fn) => $(id).addEventListener(ev, e => { fn(e.target.value); gate(el, why()); });
        set('lg-h', 'change', v => { x.home = v; draw(); }); set('lg-a', 'change', v => { x.away = v; draw(); }); set('lg-hs', 'input', v => { x.h = v; }); set('lg-as', 'input', v => { x.a = v; }); set('lg-date', 'input', v => { x.date = v || null; }); set('lg-note', 'input', v => { x.note = v; });
        ['home', 'away'].forEach(k => el.querySelectorAll(`[data-who-${k}]`).forEach(i => i.addEventListener('input', () => { x.matches[Number(i.getAttribute(`data-who-${k}`))][k] = i.value; gate(el, why()); })));
      },
    });
    draw();
  }
  const dropResult = (rec, f, again, back) => sheet({ title: 'Delete this result?', text: f.hand ? 'It comes out of the league and the table.' : 'The fixture goes back to being played, and the table changes.', buttons: [{ label: 'Delete the result', danger: true, run: () => run(null, '', async () => { await sendResult(rec, f.id, 'DELETE'); (f.hand ? back : again)(); say('Result deleted'); }) }, { label: 'Cancel', quiet: true }] });
  // The same again, or the return leg. One with a Club Match opens as a new setup, and one without is only a fixture so far.
  function copyFixture(rec, f, reverse, again) {
    if (f.code && !rec.got?.[f.id]?.gone) { T.copyMatch(f.code, { reverse, league: { code: rec.code, ...(reverse ? { leg: f.id } : {}) }, back: again }); return; }
    fixtureEdit(rec, null, again, again, { home: reverse ? f.away : f.home, away: reverse ? f.home : f.away, course: reverse ? null : f.course, games: f.games, ...(reverse ? { leg: f.id } : {}) });
  }
  /** Where a copy of a Club Match goes: the league it is in, when this phone runs that league and the season is open. */
  const spot = (league, match) => { const rec = all.get(league); return rec && isOrg(rec) && !isHidden(rec) && rec.league.status !== 'finished' ? { code: league, leg: rec.league.fixtures.find(f => f.code === match)?.id } : null; };

  // ── Sharing ────────────────────────────────────────────────────
  function codePage(rec) {
    const url = T.linkFor(rec.code);
    page({
      key: `lgq-${rec.code}`, title: rec.name, meta: 'Code and link', back: () => home(rec),
      body: `<div class="su-card tn-qr"><div id="tn-qr" aria-hidden="true"></div><b>${rec.code}</b><p>Scan the QR or enter this code to follow the league</p></div><div class="su-two"><button type="button" class="su-pill is-dark" data-a="share">Share link</button><button type="button" class="su-pill" data-a="copy">Copy link</button></div><p class="su-lead su-gap">Anyone with the code can see the ${hasTable(rec.league) ? 'table, results' : 'fixtures, results'} and stats. Only an organiser can change anything.</p>`,
      foot: footer('Go to the league'),
      on: { next: () => home(rec), share: () => share({ title: rec.name, text: `Follow ${rec.name} on Leaderboard. Tap the link, or enter code ${rec.code}.`, url }), copy: async (_, b) => { try { await navigator.clipboard.writeText(url); b.textContent = 'Copied'; } catch { app.showCopy('Copy this link', url); } } },
      wire: async el => { const at = el.querySelector('#tn-qr'); try { at.innerHTML = await app.qr(url); } catch { at.textContent = 'QR unavailable. Share the code instead.'; } },
    });
  }
  let drawn = null;
  function makePicture(rec) {
    const lg = rec.league, tabled = hasTable(lg), got = rec.got ?? {}, rows = table(lg, got), last = inOrder(lg.fixtures).filter(f => state(rec, f) === 'final').slice(tabled ? -5 : -8).reverse(), id = JSON.stringify([rec.code, lg.rev, tabled, firstBy(lg), rows.map(r => [r.id, r.points, r.for, r.against]), lg.clubs, lg.sponsor, last.map(f => f.id)]);
    if (drawn?.id === id) return drawn.made;
    const done = lg.fixtures.filter(f => state(rec, f) === 'final').length;
    const pic = tablePicture({ first: firstBy(lg),
      title: lg.name, sub: lg.status === 'finished' ? (tabled ? 'Final table' : 'Final results') : done ? `After ${done} of ${plural(lg.fixtures.length, 'fixture')}` : tabled ? 'League table' : 'Results', sponsor: lg.sponsor.name || lg.sponsor.art ? { name: lg.sponsor.name, url: artUrl(rec.code, 'sponsor', lg.sponsor.art) } : null,
      rows: !tabled ? [] : rows.map(r => ({ pos: r.played ? POS(r) : '–', name: r.club.name, colour: r.club.colour, url: crestUrl(rec, r.club), cells: [r.played, r.won, r.drawn, r.lost, half(r.for)], points: half(r.points) })),
      lines: last.map(f => { const o = outcome(lg, f, got); return { home: nameOf(rec, f.home), away: nameOf(rec, f.away), text: `${half(o.home)} – ${half(o.away)}`, side: o.home === o.away ? null : o.home > o.away ? 0 : 1, colours: [f.home, f.away].map(c => clubOf(lg, c).colour) }; }),
    });
    drawn = { id, made: pic }; pic.catch(() => { if (drawn?.made === pic) drawn = null; });
    return pic;
  }
  async function sharePic(rec) {
    const lg = rec.league, got = rec.got ?? {}, lines = hasTable(lg) ? table(lg, got).map(r => `${POS(r)} ${r.club.name}, ${firstBy(lg) === 'match' ? `${half(r.for)} match points, ${half(r.points)} league` : `${half(r.points)} league points, ${half(r.for)} match`}`) : inOrder(lg.fixtures).filter(f => state(rec, f) === 'final').slice(-8).reverse().map(f => { const o = outcome(lg, f, got); return `${nameOf(rec, f.home)} ${half(o.home)} – ${half(o.away)} ${nameOf(rec, f.away)}`; });
    const text = [rec.name, ...lines, ...(rec.league.sponsor.name ? [`Sponsored by ${rec.league.sponsor.name}`] : [])].join('\n'), img = await makePicture(rec).catch(() => null);
    if (!img) { share({ title: rec.name, text, url: T.linkFor(rec.code) }); return; }
    if (await sharePicture(img, `${rec.name}.png`, text) === 'saved') say('Picture saved to this device');
  }

  // ================================================================
  // PARTS FOR SETTING UP AND FOR THE ORGANISER
  // x = the league or a draft of one. url(slot) = the picture to show now
  // ================================================================
  const artBox = (slot, what, now_) => `<div><label class="club-up">${now_ ? picture(now_) : '<i aria-hidden="true">+</i>'}<span>${now_ ? `Change ${what}` : `Add ${what}`}</span><input type="file" accept="image/*" data-art="${slot}"></label>${now_ ? '<button type="button" class="club-off" data-a="noArt">Take off</button>' : ''}</div>`;
  const artWire = (el, done) => el.querySelector('[data-art]')?.addEventListener('change', async e => { const file = e.target.files?.[0]; if (!file) return; try { done(await shrinkPicture(file)); } catch (x) { say(x.message); e.target.value = ''; } });
  /** One club. c: { id, name, short, colour }, art = its picture's address. done(club, art) with art undefined if it was not touched; drop = take it out */
  function clubEdit({ c, others, url = '', back, done, drop = null, dropWhy = '' }) {
    const x = { name: '', short: '', ...c, colour: c?.colour ?? COLOURS.find(k => !others.some(o => o.colour === k[1]))?.[1] ?? COLOURS[0][1] }; let art;
    const why = () => (!tidy(x.name) ? 'Choose the club to continue' : others.some(o => tidy(o.name).toLowerCase() === tidy(x.name).toLowerCase()) ? 'Another club has that name' : '');
    const draw = () => page({
      key: 'lgedit-club', title: c ? c.name : 'Add a club', meta: 'Club, colour and crest', back,
      body: `<section class="su-card club-edit"><header style="background:${x.colour}">${esc(tidy(x.name) || 'New club')}</header><div class="club-who">${artBox('crest', 'crest', art === undefined ? url : art)}<div>
          ${clubButton(x.name)}
          <label class="su-field"><span>On the board, up to 4 letters</span><input id="lg-short" type="text" maxlength="4" autocapitalize="characters" autocomplete="off" value="${esc(x.short)}"></label></div></div>
          <div class="club-swatches" role="group" aria-label="Club colour">${COLOURS.map(([name, hex]) => `<button type="button" data-a="colour" data-v="${hex}" style="background:${hex}" aria-pressed="${x.colour === hex}" aria-label="${name}"></button>`).join('')}</div>
          <p class="club-colour">${COLOURS.find(k => k[1] === x.colour)?.[0] ?? ''}${others.some(o => o.colour === x.colour) ? '. Another club uses this too' : ''}</p></section>
        ${drop ? `<button type="button" class="tn-red" data-a="drop"${dropWhy ? ' disabled' : ''}>Take ${esc(c.name)} out</button>${dropWhy ? `<p class="su-lead">${dropWhy}</p>` : ''}` : ''}`,
      foot: footer(c ? 'Save club' : 'Add club', { why: why() }),
      on: { pickClub: () => T.pickClub({ title: 'Choose a club', back: draw, done: v => { const was = shortOf(x.name); x.name = v.name; x.course = v.course; if (!x.short || x.short === was) x.short = shortOf(v.name); draw(); } }), colour: v => { x.colour = v; draw(); }, noArt: () => { art = null; draw(); }, drop, next: async (_, b) => {
        if (why()) return;
        // Nobody has chosen a logo, so the one on the club's course in the library goes on
        const from = art === undefined && !url && courseLogoUrl(app, clubCourse(x.name, app.courses()) ?? app.courses().find(q => q.id === x.course));
        if (from) { b.disabled = true; art = await asData(from).catch(() => undefined); }
        done({ id: c?.id ?? shortId('c'), ...(c?.crest ? { crest: c.crest } : {}), name: tidy(x.name), short: tidy(x.short).toUpperCase() || shortOf(x.name), colour: x.colour }, art, b); } },
      wire: el => {
        $('lg-short').addEventListener('input', e => { x.short = e.target.value.toUpperCase(); });
        artWire(el, d => { art = d; if (T.shownKey() === 'lgedit-club') draw(); });
      },
    });
    draw();
  }
  const clubList = (clubs, url) => `<div class="su-card">${clubs.map(c => `<button type="button" class="su-row" data-a="club" data-v="${c.id}">${url(c) ? picture(url(c)) : `<i class="lg-dot" style="background:${esc(c.colour)}" aria-hidden="true"></i>`}<span class="su-id"><b>${esc(c.name)}</b><small>${esc(c.short)} on the board</small></span>${chevron}</button>`).join('')}${clubs.length ? '' : '<div class="su-row"><span class="su-id"><small>No clubs yet</small></span></div>'}</div>${clubs.length < MOST_CLUBS ? '<button type="button" class="su-add" data-a="addClub">Add a club</button>' : ''}`;
  /** Whether there is a league table, and its points. x = { table, points }, changed in place. Points are kept while it is off. */
  function tablePart(x, redraw_) {
    x.table = !!x.table; x.first = firstBy(x); x.points = { ...POINTS, ...x.points };
    const p = x.points, step = (k, name, sub) => `<div class="su-row cap-size"><span class="su-id"><b>${name}</b><small>${sub}</small></span><button type="button" data-a="lgLess" data-v="${k}" aria-label="Fewer for ${name.toLowerCase()}"${p[k] > 0 ? '' : ' disabled'}>−</button><strong class="lg-step">${num(`lg:${k}`, half(p[k]))}</strong><button type="button" data-a="lgMore" data-v="${k}" aria-label="More for ${name.toLowerCase()}"${p[k] < 20 ? '' : ' disabled'}>+</button></div>`;
    return {
      html: `<div class="su-card su-gap"><button type="button" class="su-row su-toggle" role="switch" aria-checked="${x.table}" data-a="lgTable"><span class="su-id"><b>Include a league table</b><small>${x.table ? 'Added up from the results' : 'Off. Fixtures, results and player stats still show'}</small></span><i></i></button>
          ${x.table ? `${step('win', 'Points for a win', 'For the club that wins the fixture')}${step('draw', 'Points for a draw', 'For each club')}${p.loss ? step('loss', 'Points for a defeat', 'For the club that loses') : ''}
          <button type="button" class="su-row su-toggle" role="switch" aria-checked="${p.match}" data-a="lgMatch"><span class="su-id"><b>Add match points to the table</b><small>A 4 – 2 win also brings 4 points, and 2 for the other club</small></span><i></i></button>` : ''}</div>
          ${x.table ? `${label('What decides the order?')}<div class="su-card" role="radiogroup" aria-label="What decides the order">${[['league', 'League points first', 'Level clubs are split by match points'], ['match', 'Match points first', 'Every match won or halved counts. Level clubs are split by league points']].map(([v, t, s]) => `<button type="button" class="su-row tn-tick is-one" role="radio" aria-checked="${x.first === v}" data-a="lgFirst" data-v="${v}"><i></i><span class="su-id"><b>${t}</b><small>${s}</small></span></button>`).join('')}</div>` : ''}`,
      on: { lgTable: () => { x.table = !x.table; redraw_(); }, lgLess: k => { p[k] = Math.max(0, p[k] - 1); redraw_(); }, lgMore: k => { p[k] = Math.min(20, p[k] + 1); redraw_(); }, lgFirst: v => { x.first = v; redraw_(); }, lgMatch: () => { p.match = !p.match; redraw_(); } },
    };
  }
  /** The table, and what a fixture usually is. x is changed in place. */
  function rulesPart(x, redraw_, preview = () => '') {
    const part = tablePart(x, redraw_);
    return {
      html: `${part.html}${preview()}
        ${label('A usual fixture')}${gamesPart(x.games)}<div class="su-card su-gap"><div class="su-row cap-size"><span class="su-id"><b>${num('lg:min', plural(x.min, 'player'))}</b><small>From each club. You can change it for any match.</small></span><button type="button" data-a="size" data-v="-1" aria-label="One fewer"${x.min > 1 ? '' : ' disabled'}>−</button><button type="button" data-a="size" data-v="1" aria-label="One more"${x.min < 72 ? '' : ' disabled'}>+</button></div></div>`,
      on: { ...part.on, size: v => { x.min = Math.min(72, Math.max(1, x.min + Number(v))); redraw_(); }, ...gamesOn(x.games, redraw_) },
    };
  }
  const gamesPart = games => `<div class="su-card">${games.map((g, i) => `<div class="su-row"><button type="button" class="tn-open su-id" data-a="game" data-v="${i}"><b>${games.length > 1 ? `Round ${i + 1}, ` : ''}${cupGame(g).title}</b><small>${cupGame(g).line}</small></button><button type="button" class="su-pill" data-a="${games.length > 1 ? 'lessGame' : 'game'}" data-v="${i}">${games.length > 1 ? 'Take out' : 'Change'}</button></div>`).join('')}</div>${games.length < MOST_ROUNDS ? '<button type="button" class="tn-link" data-a="moreGame">Add another round</button>' : ''}`;
  const gamesOn = (games, redraw_) => {
    const choose = (at, now_) => sheet({ title: 'Which format?', text: 'Every match is worth 1 point, in Match Play or on Stableford points.', html: `<div class="su-card tn-scroll">${cupGames(true).map(g => `<button type="button" class="su-row" data-k="${g.id}"><span class="su-id"><b>${g.title}</b><small>${g.line}</small></span>${g.id === now_ ? '<em>Chosen</em>' : ''}</button>`).join('')}</div>`, buttons: [{ label: 'Cancel', quiet: true }], wire: el => el.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', () => { closeSheet(); games[at] = b.dataset.k; redraw_(); })) });
    return { game: v => choose(Number(v), games[v]), moreGame: () => choose(games.length, null), lessGame: v => { games.splice(Number(v), 1); redraw_(); } };
  };
  /** One fixture: who, when, where and what. done(fixture). clear = its match or result is taken off */
  function fixtureForm({ f, like = null, clubs, games, back, done, drop = null, clear = null }) {
    const x = f ? { ...f, games: [...f.games] } : { id: shortId('f'), home: clubs[0].id, away: clubs[1].id, date: null, course: null, ...like, games: [...(like?.games ?? games)], code: null, result: null }, held = !!(f?.code || f?.result);
    const opts = on_ => clubs.map(c => `<option value="${c.id}"${c.id === on_ ? ' selected' : ''}>${esc(c.name)}</option>`).join(''), why = () => (x.home === x.away ? 'Choose two different clubs' : '');
    const draw = () => page({
      key: 'lgedit-fixture', title: f ? 'Change the fixture' : like?.leg ? 'Reverse fixture' : like ? 'Duplicate fixture' : 'Add a fixture', meta: 'Clubs, date, course and format', back,
      body: `${clear ? `<div class="su-note is-amber"><b>This fixture is Club Match ${f.code}</b><span>Taking it out of the league leaves the match itself as it is.</span></div><button type="button" class="su-second tn-wide" data-a="clear">Take that match out of the league</button>` : ''}
        <div class="su-two"><label class="su-field"><span>Home club</span><select id="lg-h"${held ? ' disabled' : ''}>${opts(x.home)}</select></label><label class="su-field"><span>Away club</span><select id="lg-a"${held ? ' disabled' : ''}>${opts(x.away)}</select></label></div>
        <label class="su-field"><span>Date, optional</span><input id="lg-date" type="date" value="${esc(x.date ?? '')}"></label>
        ${label('Course, optional')}<div class="su-card"><div class="su-row"><span class="su-id"><b>${esc(x.course?.name ?? 'Not chosen yet')}</b></span><button type="button" class="su-pill" data-a="${x.course ? 'noCourse' : 'course'}">${x.course ? 'Clear' : 'Choose'}</button></div></div>
        ${f?.code ? '' : `${label('Format')}${gamesPart(x.games)}`}${drop ? '<button type="button" class="tn-red" data-a="drop">Delete this fixture</button>' : ''}`,
      foot: footer(f ? 'Save fixture' : 'Add fixture', { why: why() }),
      on: { ...gamesOn(x.games, draw), course: () => T.pickCourse(c => { if (c) x.course = { id: c.id, name: c.name }; draw(); }), noCourse: () => { x.course = null; draw(); }, clear, drop, next: (_, b) => { if (!why()) done(x, b); } },
      wire: el => { [['lg-h', 'home'], ['lg-a', 'away']].forEach(([id, k]) => $(id).addEventListener('change', e => { x[k] = e.target.value; gate(el, why()); })); $('lg-date').addEventListener('input', e => { x.date = e.target.value || null; }); },
    });
    draw();
  }

  // ── The organiser ──────────────────────────────────────────────
  // like = what a new one starts from
  function fixtureEdit(rec, f, back, stay = back, like = null) {
    const lg = rec.league, go = (b, word, fn, after) => run(b, word, async () => { await fn(); after(); look(rec); });
    fixtureForm({
      f, like, clubs: lg.clubs, games: lg.games, back: stay, done: (x, b) => go(b, 'Saving…', () => save(rec, l => ({ fixtures: f ? l.fixtures.map(q => (q.id === f.id ? { ...q, home: x.home, away: x.away, date: x.date, course: x.course, games: x.games } : q)) : [...l.fixtures, x] })), stay),
      clear: f?.code && state(rec, f) !== 'final' ? (_, b) => go(b, 'Saving…', () => put(rec, f, { code: null, result: null }), stay) : null,
      drop: f ? () => sheet({ title: `Delete ${title(rec, f)}?`, text: f.code || f.result ? 'Its result comes out of the league. The Club Match itself is not deleted.' : 'It comes out of the fixture list.', buttons: [{ label: 'Delete fixture', danger: true, run: () => go(null, '', () => save(rec, l => ({ fixtures: l.fixtures.filter(q => q.id !== f.id) })), back) }, { label: 'Cancel', quiet: true }] }) : null,
    });
  }
  function manage(rec) {
    const key = `lgo2-${rec.code}`, again = () => manage(rec), lg = rec.league, over = lg.status === 'finished', left = lg.fixtures.filter(f => state(rec, f) !== 'final').length; show(rec, key, again);
    page({
      key, title: 'Organiser controls', meta: lg.name, back: () => home(rec), nav: true,
      body: `<div class="su-card">${menuRow('fixtures', 'Fixtures', 'Set up matches, dates and results')}${menuRow('clubs', 'Clubs', `${plural(lg.clubs.length, 'club')}. Names, colours and crests`)}${menuRow('details', 'Name and sponsor', esc(lg.sponsor.name || 'No sponsor yet'))}${menuRow('rules', 'League table and usual fixture', hasTable(lg) ? `${esc(pointsText({ ...POINTS, ...lg.points }))}. ${firstBy(lg) === 'match' ? 'Match' : 'League'} points first` : 'No league table')}${menuRow('second', 'Add a second organiser', 'They get the same controls')}${menuRow('code', 'Share the code', 'For players, clubs and spectators')}</div>
        <button type="button" class="su-second tn-wide" data-a="finish">${over ? 'Open the season again' : 'Finish the season'}</button><button type="button" class="tn-red" data-a="wipe">Delete for everyone</button>`,
      on: {
        fixtures: () => fixturesPage(rec, again), clubs: () => clubsPage(rec), details: () => details(rec), rules: () => rules(rec), code: () => codePage(rec),
        second: () => sheet({ title: 'Second organiser', text: 'Send this private link to one person you trust. Whoever opens it can change fixtures and results, the same as you.', buttons: [{ label: 'Send the private link', main: true, run: () => share({ title: rec.name, text: `You are a second organiser of ${rec.name}. Keep this link to yourself.`, url: `${app.siteUrl}?t=${rec.code}#org=${rec.secret}` }) }, { label: 'Not now', quiet: true }] }),
        finish: (_, b) => { const go = () => run(b, 'Saving…', async () => { await save(rec, () => ({ status: over ? 'open' : 'finished' })); home(rec); }); if (over || !left) go(); else sheet({ title: 'Finish the season?', text: `${plural(left, 'fixture')} ${left > 1 ? 'have' : 'has'} no result, so ${left > 1 ? 'they don’t' : 'it doesn’t'} count. You can open the season again.`, buttons: [{ label: 'Finish the season', main: true, run: go }, { label: 'Not yet', quiet: true }] }); },
        wipe: () => sheet({ title: `Delete ${rec.name} for everyone?`, text: `The fixtures, results and stats go for everyone. The Club Matches are not deleted. You can restore it from Tournaments > History for ${KEEP_REMOVED} days.`, buttons: [{ label: 'Delete for everyone', danger: true, run: () => run(null, '', async () => { rec.deletedAt = (await api(`/${rec.code}`, 'DELETE', null, rec.secret)).deletedAt; await keep(rec); app.changed(); T.hub(); say('Deleted for everyone'); }) }, { label: 'Cancel', quiet: true }] }),
      },
    });
  }
  function clubsPage(rec) {
    const key = `lgk-${rec.code}`, again = () => clubsPage(rec), lg = rec.league; show(rec, key, again);
    const edit = c => clubEdit({
      c, others: lg.clubs.filter(o => o.id !== c?.id), url: crestUrl(rec, c), back: again,
      done: (x, art, b) => run(b, 'Saving…', async () => { await save(rec, l => ({ clubs: c ? l.clubs.map(o => (o.id === c.id ? x : o)) : [...l.clubs, x] }), art !== undefined ? { [x.id]: art } : {}); clubsPage(rec); }),
      drop: c ? (_, b) => run(b, 'Saving…', async () => { await save(rec, l => ({ clubs: l.clubs.filter(o => o.id !== c.id) })); clubsPage(rec); }) : null,
      dropWhy: lg.clubs.length < 3 ? 'A league needs at least two clubs.' : lg.fixtures.some(f => f.home === c?.id || f.away === c?.id) ? 'They have fixtures. Delete or change those first.' : '',
    });
    page({ key, title: 'Clubs', meta: lg.name, back: () => manage(rec), body: clubList(lg.clubs, c => crestUrl(rec, c)), on: { club: v => edit(clubOf(lg, v)), addClub: () => edit(null) } });
  }
  const nameField = x => `<label class="su-field"><span>Name of the league</span><input id="lg-title" type="text" maxlength="60" autocapitalize="words" autocomplete="off" placeholder="Such as Winter League 2027" value="${esc(x.name)}"></label>`;
  const sponsorCard = (x, url) => `${label('Sponsor, optional')}<div class="su-card club-edit"><div class="club-who">${artBox('sponsor', 'logo', url)}<label class="su-field"><span>Sponsor’s name</span><input id="lg-sponsor" type="text" maxlength="40" autocapitalize="words" autocomplete="off" value="${esc(x.sponsor.name)}"></label></div><p class="club-colour">Shown on the league’s page, on the shared picture, and on every match you set up from here.</p></div>`;
  function details(rec) {
    const x = { name: rec.league.name, sponsor: { name: rec.league.sponsor.name } }; let art;
    const why = () => (tidy(x.name) ? '' : 'Give the league a name');
    const draw = () => page({
      key: 'lgedit-details', title: 'Name and sponsor', meta: rec.league.name, back: () => manage(rec), body: `${nameField(x)}${sponsorCard(x, art === undefined ? artUrl(rec.code, 'sponsor', rec.league.sponsor.art) : art)}`, foot: footer('Save changes', { why: why() }),
      on: { noArt: () => { art = null; draw(); }, next: (_, b) => run(b, 'Saving…', async () => { await save(rec, () => ({ name: tidy(x.name), sponsor: { name: tidy(x.sponsor.name) } }), art !== undefined ? { sponsor: art } : {}); manage(rec); say('Saved'); }) },
      wire: el => { $('lg-title').addEventListener('input', e => { x.name = e.target.value; gate(el, why()); }); $('lg-sponsor').addEventListener('input', e => { x.sponsor.name = e.target.value; }); artWire(el, d => { art = d; draw(); }); },
    });
    draw();
  }
  function rules(rec) {
    const lg = rec.league, x = { table: hasTable(lg), first: firstBy(lg), points: { ...POINTS, ...lg.points }, games: [...lg.games], min: lg.min };
    const draw = () => { const part = rulesPart(x, draw, () => { const y = { ...lg, ...x }; return x.table ? `${label('The table as it would be')}<div class="lg-preview" inert>${tableHtml(rec, table(y, rec.got ?? {}), { lg: y })}</div>` : ''; }); page({ key: 'lgedit-rules', title: 'League table and usual fixture', meta: lg.name, back: () => manage(rec), body: `<p class="su-lead">${x.table ? 'The points are used for the whole season, results already in included. ' : ''}A change to the usual fixture is for new ones.</p>${part.html}`, foot: footer('Save changes'), on: { ...part.on, next: (_, b) => run(b, 'Saving…', async () => { await save(rec, () => x); manage(rec); say(x.table && firstBy(rec.league) !== x.first ? 'The server needs its update before the order can change' : 'Saved'); }) } }); };
    draw();
  }

  // ================================================================
  // A NEW SEASON: clubs, points, fixtures
  // ================================================================
  const drafting = () => !!readDraft()?.clubs, clear = () => { try { localStorage.removeItem(DRAFT); } catch {} };
  function start({ fresh = false } = {}) {
    if (fresh) clear();
    const d = readDraft() ?? { step: 1, name: '', clubs: [], fixtures: [], points: { ...POINTS }, games: ['betterball'], min: 12, sponsor: { name: '' }, plan: 'once' }; d.table ??= false;
    const store = () => { try { localStorage.setItem(DRAFT, JSON.stringify(d)); } catch { say('This phone is short of space, so finish setting up now. It may not be kept.'); } };
    const go = step => { d.step = step; draw(); }, head = (title_, step) => ({ key: `lgnew${step}`, title: title_, meta: `New league, step ${step} of 3` });
    // The list is made again when the clubs or the plan change, and left alone once it has been edited
    const made_ = () => `${d.plan}:${d.clubs.map(c => c.id)}`;
    const plan = () => { if (d.plan === 'own') return; const list = everyone(d.clubs.map(c => c.id), d.plan === 'twice').slice(0, MOST_FIXTURES); d.fixtures = list.map(f => ({ id: shortId('f'), ...f, date: null, course: null, games: [...d.games], code: null, result: null })); d.made = made_(); d.edited = false; };
    let sending = false;
    function clubs() {
      const why = () => (tidy(d.name) ? clubsWhy(d.clubs) : 'Give the league a name');
      const edit = c => clubEdit({ c, others: d.clubs.filter(o => o !== c), url: c?.art ?? '', back: draw, done: (x, art) => { const y = { ...x, art: art === undefined ? c?.art : art }; d.clubs = c ? d.clubs.map(o => (o === c ? y : o)) : [...d.clubs, y]; draw(); }, drop: c ? () => { d.clubs = d.clubs.filter(o => o !== c); d.fixtures = d.fixtures.filter(f => f.home !== c.id && f.away !== c.id); draw(); } : null });
      page({
        ...head('New league', 1), back: T.choose,
        body: `<p class="su-lead">A season of Club Matches. Results, player stats and key moments fill themselves in from the scores.</p>${nameField(d)}${label('Clubs', d.clubs.length ? plural(d.clubs.length, 'club') : '')}${clubList(d.clubs, c => c.art)}${sponsorCard(d, d.sponsor.art)}`,
        foot: footer('Next: format', { why: why() }), on: { club: v => edit(d.clubs.find(c => c.id === v)), addClub: () => edit(null), noArt: () => { d.sponsor.art = null; draw(); }, next: () => { if (!why()) go(2); } },
        wire: el => { $('lg-title').addEventListener('input', e => { d.name = e.target.value; store(); gate(el, why()); }); $('lg-sponsor').addEventListener('input', e => { d.sponsor.name = e.target.value; store(); }); artWire(el, x => { d.sponsor.art = x; draw(); }); },
      });
    }
    function points() {
      const was = JSON.stringify(d.games), part = rulesPart(d, () => { if (JSON.stringify(d.games) !== was) d.fixtures.forEach(f => { if (JSON.stringify(f.games) === was) f.games = [...d.games]; }); draw(); });
      page({ ...head('Table and format', 2), back: () => go(1), body: part.html, foot: footer('Next: fixtures'), on: { ...part.on, next: () => go(3) } });
    }
    function fixtures() {
      if (d.plan !== 'own' && d.made !== made_()) plan();
      const name = id => esc(clubOf(d, id)?.name ?? ''), form = f => fixtureForm({ f, clubs: d.clubs, games: d.games, back: draw, done: x => { d.edited = true; d.fixtures = f ? d.fixtures.map(q => (q === f ? x : q)) : [...d.fixtures, x]; draw(); }, drop: f ? () => { d.edited = true; d.fixtures = d.fixtures.filter(q => q !== f); draw(); } : null });
      const swap = v => { const set = () => { d.plan = v; if (v !== 'own') plan(); draw(); }; if (d.edited && v !== 'own' && d.fixtures.length) sheet({ title: 'Make the fixtures again?', text: 'The dates and changes you have made are lost.', buttons: [{ label: 'Make them again', main: true, run: set }, { label: 'Cancel', quiet: true }] }); else set(); };
      page({
        ...head('Fixtures', 3), back: () => go(2), segs: { plan: swap },
        body: `${label('Everyone plays everyone')}${seg('plan', [['once', 'Once'], ['twice', 'Home and away'], ['own', 'My own']], d.plan)}
          <p class="su-lead su-gap">${d.fixtures.length ? `${plural(d.fixtures.length, 'fixture')}. Dates can wait. Tap one to change the clubs, course or format.` : 'Add fixtures now, or as the season goes on.'}</p>
          ${d.fixtures.length ? `<div class="su-card">${d.fixtures.map((f, i) => `<div class="su-row lg-plan"><button type="button" class="tn-open su-id" data-a="fixture" data-v="${i}"><b>${name(f.home)} v ${name(f.away)}</b><small>${[esc(f.course?.name ?? ''), esc(gamesText(f.games))].filter(Boolean).join(', ')}</small></button><input type="date" data-date="${i}" aria-label="Date of ${name(f.home)} v ${name(f.away)}" value="${esc(f.date ?? '')}"></div>`).join('')}</div>` : ''}
          <button type="button" class="su-add" data-a="add">Add a fixture</button><p class="su-err" id="lg-err" role="alert"></p>`,
        foot: footer(sending ? 'Publishing…' : 'Publish league', { note: 'You can change everything later' }),
        on: { fixture: v => form(d.fixtures[Number(v)]), add: () => form(null), next: publish },
        wire: el => el.querySelectorAll('[data-date]').forEach(i => i.addEventListener('change', () => { d.fixtures[Number(i.dataset.date)].date = i.value || null; d.edited = true; store(); })),
      });
    }
    async function publish(_, btn) {
      if (sending) return;
      sending = true; btn.disabled = true; btn.textContent = 'Publishing…';
      try {
        const rec = await create({ name: tidy(d.name), clubs: d.clubs.map(({ art: _a, course: _c, ...c }) => c), fixtures: d.fixtures, table: d.table, first: firstBy(d), points: d.points, games: d.games, min: d.min, sponsor: { name: tidy(d.sponsor.name) } }, Object.fromEntries([...d.clubs.map(c => [c.id, c.art]), ['sponsor', d.sponsor.art]].filter(x => x[1])), clear);
        codePage(rec);
      } catch (e) { const el = $('lg-err'); if (el) el.textContent = e.message; if (btn.isConnected) { btn.disabled = false; btn.textContent = 'Publish league'; } } finally { sending = false; }
    }
    const draw = () => { now = null; T.left(); store(); ({ 1: clubs, 2: points, 3: fixtures })[d.step](); };
    draw();
  }

  // ── What the Tournaments page shows ────────────────────────────
  const row = rec => { const r = table(rec.league, rec.got ?? {}), top = r.filter(x => x.pos === 1); return `<button type="button" class="su-row" data-a="league" data-v="${rec.code}"><span class="su-id"><b>${esc(rec.name)}</b><small>${!hasTable(rec.league) ? `${plural(rec.league.clubs.length, 'club')}, ${rec.league.fixtures.filter(f => state(rec, f) === 'final').length} of ${plural(rec.league.fixtures.length, 'fixture')} played` : r[0]?.played || r.some(x => x.played) ? `${esc(top.map(x => x.club.name).join(' and '))} ${top.length > 1 ? 'level' : rec.league.status === 'finished' ? 'won it' : 'lead'} on ${ahead(rec.league, top[0])}` : `${plural(rec.league.clubs.length, 'club')}, ${plural(rec.league.fixtures.length, 'fixture')}`}<br>${isOrg(rec) ? 'You are the organiser' : 'View only'}</small></span>${rec.league.fixtures.some(f => state(rec, f) === 'live') ? tag('LIVE', 'lime') : chevron}</button>`; };
  const drafted = () => { const d = readDraft(); return d?.clubs && (d.name || d.clubs.length) ? `${label('League not published yet')}<div class="su-card"><div class="su-row"><button type="button" class="tn-open su-id" data-a="leagueDraft"><b>${esc(d.name || 'New league')}</b><small>Carry on setting it up</small></button><button type="button" class="su-pill" data-a="leagueBin" aria-label="Delete this setup">Delete</button></div></div>` : ''; };
  const listed = () => { const list = mine().filter(r => !isHidden(r) && r.league.status !== 'finished'); return `${drafted()}${list.length ? `${label('Leagues')}<div class="su-card">${list.map(row).join('')}</div>` : ''}`; };
  // For History: past seasons, and the ones that were removed
  const past = () => { const list = mine().filter(r => isHidden(r) || r.league.status === 'finished'); return list.length ? `${label('Leagues')}<div class="su-card">${list.map(r => !isHidden(r) ? row(r) : `<button type="button" class="su-row" data-a="league" data-v="${r.code}"><span class="su-id"><b>${esc(r.name)}</b><small>${r.deletedAt ? 'Deleted for everyone' : 'Removed from this device'}</small></span>${chevron}</button>`).join('')}</div>` : ''; };
  /** Every league on this phone: the open ones, then past seasons. begin() sets up a Club Match that goes in one. */
  function listPage(back, begin) {
    const again = () => listPage(back, begin); now = null; T.left();
    const list = mine().filter(r => !isHidden(r)), part = (name, rows) => (rows.length ? `${label(name)}<div class="su-card">${rows.map(row).join('')}</div>` : ''), draft = drafted();
    page({
      key: 'leagues', title: 'Leagues', meta: 'Fixtures, results and stats', back, nav: true,
      body: `${draft}${part('Open', list.filter(r => r.league.status !== 'finished'))}${part('Past seasons', list.filter(r => r.league.status === 'finished'))}
        ${list.length ? '' : '<div class="empty-card"><b>No leagues yet</b><p>A league is a season of Club Matches. Start one as you set up its first match, and the results and player stats fill themselves in.</p></div>'}
        <button type="button" class="tn-big is-lime su-gap" data-a="newMatch"><span class="su-id"><b>Set up a Club Match</b><small>${list.some(isOrg) ? 'In one of your leagues, or to start a new season' : 'The first match of a new season'}</small></span>${chevron}</button>`,
      on: { ...listOn(again), league: v => { listBack = again; open(v); }, newMatch: begin },
    });
  }
  const listOn = again => ({ league: v => { listBack = null; open(v); }, leagueDraft: () => start(), leagueBin: () => sheet({ title: 'Delete this setup?', text: 'It was never published, so nobody else has seen it.', buttons: [{ label: 'Delete', danger: true, run: () => { clear(); again(); } }, { label: 'Cancel', quiet: true }] }) });

  return {
    loaded, listed, past, lookAll, listOn, listPage, choices, choice, secretOf, crestData, open: code => { listBack = null; return open(code); }, arrived, start, drafting, made, tablePart, spot, has: code => all.has(code), fixture: ({ code, fixture }) => { const rec = all.get(code); if (rec && !fixture) home(rec); else if (rec) fixturePage(rec, fixture, () => home(rec)); else T.hub(); },
    // For an update that interrupts: a league's own pages open again at the league, and a setup carries on
    place: key => (/^lgnew/.test(key) ? { at: 'leagueDraft' } : /^lg[a-z0-9]{0,2}-[A-Z0-9]{6}$/.test(key) ? { at: 'league', code: key.slice(-6) } : null),
  };
}
