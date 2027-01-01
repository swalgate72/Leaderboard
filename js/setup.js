// ================================================================
// LEADERBOARD — js/setup.js
// Starting a casual round: choose a game, then players, course, options, review.
// app.js owns the data and storage and passes in what this file needs (see createSetup).
// Everything chosen lives in the shared `setup` object, under setup.flow, so the
// existing draft and resume code saves it like any other setup.
// ================================================================

import {
  GAMES, TABS, MODE_LABELS, ALLOWANCES, RULES,
  gameById, gamesFor, isPairsGame, isScramble, isShamble, driveChoices,
  usualDrives, mostDrives, gameChoices, canBeGross, DAYTONA_CAP, RELIEF,
} from './formats.js?v=20270101h';
import { teePill, teeTag, teePicker, teeDots, teeBand } from './tee-pill.js?v=20270101h';
import { createPairer, sectionOf, membersOf, unpaired, whyNot } from './pairs.js?v=20270101h';
import { roundHandicaps, handicapState, strokesOnHole, spreadShots, indivStrokesOnHole, usesFullHandicap, wolfHoles, closingHoles, shortNames } from '../scoring.js?v=20270101h';

import {
  esc, plural, list, initials, chevron, PAIR_NAMES, pairTone, stepBar, stepText, label, seg, footer, gate, avatar, personRow, answer, num, gameList, ticked, shotStrip,
  beforeDraw, redrawn, carry, teeOffCheer, dragOrder,
} from './setup-ui.js?v=20270101h';
import { townOf, milesText } from './course-list.js?v=20270101h';

export { esc, plural, list, initials, chevron };
const WORDS = ['no', 'one', 'two', 'three', 'four'];
const GROUP_NAMES = { 1: 'solo round', 2: 'twoball', 3: 'threeball', 4: 'fourball' };
const lineIcon = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="${d}"/></svg>`;
// The Wolf's head: the face takes the text colour, the eyes and nose show what is behind it
export const WOLF_LOGO = '<svg class="wolf-logo" viewBox="0 0 32 32" role="img" aria-label="Wolf"><path fill="currentColor" fill-rule="evenodd" d="M4 2l7 7 5-1 5 1 7-7v14l-5 7-7 8-7-8-5-7zM8.5 14.5l5 2.2-3.6 1.6zM23.5 14.5l-5 2.2 3.6 1.6zM13.2 23.5h5.6L16 27z"/></svg>';

/** One course in a picker: its name, where it is, how far, and the tees it has. */
export const courseRow = (c, miles = null, badge = '') => `<button type="button" class="su-row su-course" data-course="${esc(c.id)}" data-flip="c:${esc(c.id)}">
  <span class="su-id"><b>${esc(c.name)}</b><small>${[esc(townOf(c)), miles == null ? '' : `<span class="cl-mi">${milesText(miles)}</span>`].filter(Boolean).join(' · ')}</small>${badge}</span>${teeDots(c.tees)}${chevron}</button>`;
/** The course a round is on, once it is chosen. */
export const courseCard = (c, { tees = [], badge = '', attrs = 'data-course' } = {}) => `<div class="su-card su-where" data-flip="c:${esc(c.id)}">${teeBand(tees)}<div class="su-row"><span class="su-id"><b>${esc(c.name)}</b><small>${esc(townOf(c))}</small>${badge}</span>
  <button type="button" class="su-pill" ${attrs}>Change</button></div></div>`;
/** The card for a tee: how long, the par and the slope, over the holes being played. */
export function teeFacts(tee, offset = 0, count = 18, key = 'tee') {
  const add = a => (a ?? []).slice(offset, offset + count).reduce((x, y) => x + (Number(y) || 0), 0), yards = add(tee?.yards);
  return `<div class="tee-facts">${[['Yards', yards ? yards.toLocaleString('en-GB') : ''], ['Par', add(tee?.par) || ''], ['Slope', tee?.slopeRating || '']].filter(x => x[1]).map(([k, v]) => `<div><small>${k}</small><b>${num(`${key}:${k}`, v)}</b></div>`).join('')}</div>`;
}

// ── Pure parts, tested in tests/formats.test.mjs ─────────────────

// The settings a round starts with for a game.
export function gameDefaults(game) {
  return {
    game: game.id, mode: game.modes?.[0] ?? null, pct: game.allowance, basis: 'course', method: 'average',
    carry: true, last: 'none', drives: null, drives3: null,
    flip: true, cap: false, gross: false,              // Daytona
    count: 1, minDrives: null, relief: 'club1',        // Shamble
    twoUp: false,                                      // Rowan
    catchUp: true, blind: false, randomOrder: true, drawnFor: null,  // Wolf; drawnFor = the players the random order was drawn for
  };
}

// Handicaps for the choices made so far, exactly as the round will be scored.
export function flowHandicaps(flow, from, holes = 18) {
  const game = gameById(flow.game);
  return roundHandicaps({ format: game.format, mode: flow.mode, from, pct: flow.pct, method: flow.method, twoTeams: game.id === 'scramble2', gross: isGross(flow), holes });
}
const isMatchScramble = flow => flow.game === 'scramble2' && flow.mode === 'match';
const isGross = flow => canBeGross(gameById(flow.game)) && !!flow.gross;

// What the round is started with: the engine's options and the handicap fields of its state.
export function roundPlan(flow, from, holes = 18) {
  const game = gameById(flow.game), h = flowHandicaps(flow, from, holes), pairs = isPairsGame(game), totals = flow.mode !== 'match';
  const options = { allowancePct: flow.pct };
  if (['betterball', 'csm'].includes(game.format)) Object.assign(options, { teamScoringMode: flow.mode, ...(totals ? { pairTotals: true } : {}) });
  else if (pairs && !isScramble(game)) options.teamScoringMode = flow.mode;
  if (isScramble(game)) Object.assign(options, { texasScoringFmt: flow.mode, ...(pairs && totals ? { scramblePairs: true } : {}) });
  if (isMatchScramble(flow)) Object.assign(options, { pairHcps: h.units.map(u => u.hcp), relief: flow.relief, ...(h.nine ? { nineHoleShots: true } : {}) });
  if (game.id === 'skins') Object.assign(options, { skinsCarry: flow.carry, skinsLast: flow.last });
  if (game.id === 'daytona') Object.assign(options, { daytonaFlip: flow.flip, daytonaGross: flow.gross, daytonaCap: flow.cap ? DAYTONA_CAP : null });
  if (game.id === 'wolf') Object.assign(options, { wolfGross: flow.gross, wolfBlind: !!flow.blind, wolfCatchUp: from.length === 4 ? flow.catchUp : null });
  if (game.id === 'rowan') Object.assign(options, { rowanTwoUp: flow.twoUp, rowanGross: flow.gross });
  if (isShamble(game)) Object.assign(options, { shamblePairs: pairs, shambleCount: pairs ? flow.count : 2, minDrives: flow.minDrives, relief: flow.relief });
  return { game, h, pairs, options, state: handicapState(h, { format: game.format, twoTeams: game.id === 'scramble2' }) };
}

// Shots each player or side gets on each hole played: [{ players, total, on: { 1: [holes], 2: [holes] }, none: [holes] }]
export function shotsByHole(flow, from, si, offset = 0) {
  const game = gameById(flow.game), h = flowHandicaps(flow, from, si.length);
  const full = usesFullHandicap(game.format);
  return h.units.map(u => {
    const on = {}, none = [];
    let total = 0;
    const nine = h.nine ? spreadShots(u.shots, si) : null;
    si.forEach((s, i) => {
      const n = nine ? nine[i] : full ? indivStrokesOnHole(u.hcp, s) : strokesOnHole(u.shots, s);
      total += n;
      if (n) (on[n] ??= []).push(offset + i + 1); else none.push(offset + i + 1);
    });
    return { players: u.players, hcp: u.hcp, shots: u.shots, total, on, none };
  });
}

/**
 * What to show on a pair while pairs are being picked: { badge, subs: [one for each player] }.
 * two = the pair's handicaps. other = the pair they play, once known, and si the holes: then shots can be shown too.
 */
export function pairStats(flow, two, { other = null, si = null } = {}) {
  if (isGross(flow)) return {};
  const f = { ...flow, size: 4 }, all = [...two, ...(other ?? two)], h = flowHandicaps(f, all, si?.length ?? 18);
  const got = other && si && h.relative ? shotsByHole(f, all, si).map(u => (u.total ? plural(u.total, 'shot') : 'no shots')) : null;
  const more = i => (got ? `, ${got[i]}` : '');
  if (h.team) return { badge: `Pair handicap ${h.units[0].hcp}${more(0)}` };
  // How even the pairs are, to help pick them. It plays no part in the scoring.
  const sum = h.playing[0] + h.playing[1], gap = other ? sum - h.playing[2] - h.playing[3] : null;
  return { badge: `Combined ${sum}${gap == null ? '' : gap ? `, ${Math.abs(gap)} ${gap > 0 ? 'higher' : 'lower'}` : ', level'}`, subs: [0, 1].map(i => `Plays off ${h.playing[i]}${more(i)}`) };
}

// What is wrong with a tee's card, in words, or ''. blocked = cannot be scored at all.
export function cardProblem(tee, offset, count) {
  const par = (tee?.par ?? []).slice(offset, offset + count), si = (tee?.si ?? []).slice(offset, offset + count);
  const bad = a => a.length < count || a.some(v => !Number.isFinite(Number(v)) || Number(v) < 1);
  if (bad(par) || bad(si)) return { blocked: true, text: 'This course has no par or stroke index for some of these holes. Edit the course, or choose another.' };
  const twice = si.find((v, i) => si.indexOf(v) !== i);
  return twice ? { blocked: false, text: `Two holes on this card share stroke index ${twice}, so players may get more or fewer shots than their handicap.` } : null;
}

// ── The rules page ───────────────────────────────────────────────
export function rulesHtml(game, settings) {
  const r = game.rules ?? RULES[game.id];
  const sec  = (title, body) => `<section><h3>${title}</h3>${body}</section>`;
  const para = t => `<p>${esc(t)}</p>`;
  const bullets = (a, tag = 'ul') => `<${tag}>${a.map(t => `<li>${esc(t)}</li>`).join('')}</${tag}>`;
  return `
    <header class="app-head rules-head"><div class="head-id"><div class="head-title">${esc(game.title)}</div><div class="head-meta">${esc(r.lead)}</div>
      <div class="rules-chips">${r.chips.map(c => `<span>${esc(c)}</span>`).join('')}</div></div></header>
    <div class="rules-body" tabindex="0">
      ${settings ? `<div class="su-note is-mint"><b>Your settings</b><span>${esc(settings)}</span></div>` : ''}
      ${sec('The aim', para(r.aim))}${sec('How it works', bullets(r.how, 'ol'))}${sec('Scoring', bullets(r.scoring))}${r.match ? sec('Match Play', bullets(r.match)) : ''}
      ${sec('Handicaps', para(r.handicaps))}${sec('Example', para(r.example))}${sec('Setup choices', bullets(r.choices))}
      <div class="tint-card"><b>Good to know</b><p>${esc(r.note)}</p></div>
    </div>
    <footer class="su-foot"><button type="button" class="su-second tn-wide" data-rules-close>Return</button></footer>`;
}

let _rulesFrom = null;
// at: the heading to open the page at
export function openRules(game, settings, at) {
  if (!game) return;
  const el = document.getElementById('rules-page');
  _rulesFrom = document.activeElement;
  el.innerHTML = rulesHtml(game, settings);
  el.setAttribute('aria-label', `${game.title} rules`);
  el.classList.add('open');
  el.querySelector('[data-rules-close]').addEventListener('click', closeRules);
  el.querySelector('[data-rules-close]').focus({ preventScroll: true });
  const h = at && [...el.querySelectorAll('h3')].find(x => x.textContent === at), body = el.querySelector('.rules-body');
  body.scrollTop = h ? h.getBoundingClientRect().top - body.getBoundingClientRect().top - 12 : 0;
}
export function closeRules() {
  document.getElementById('rules-page').classList.remove('open');
  _rulesFrom?.focus?.({ preventScroll: true });
}

// A round's choices in one line, for the "Your settings" strip.
export function settingsLine({ holes, mode, pct, basis, game, carry, last, method, ...own }) {
  return [
    holes, mode ? MODE_LABELS[mode] : '',
    ...gameChoices(game, { ...own, mode }),
    pct != null && !(canBeGross(game) && own.gross) ? `${pct}% of ${basis === 'index' ? 'index' : 'course handicap'}` : '',
    isScramble(game) && method ? `${method === 'weighted' ? 'weighted' : 'average'} ${isPairsGame(game) ? 'pair' : 'team'} handicap` : '',
    isScramble(game) && own.drives ? `at least ${plural(own.drives, 'drive')} each` : '', isScramble(game) && own.drives3 ? `${own.drives3} on par 3s` : '',
    game?.id === 'skins' ? (carry === false ? 'no carry-over' : 'carry-over on') : '',
    game?.id === 'skins' && last === 'split' ? 'last hole shared' : '',
  ].filter(Boolean).join(', ');
}

// ── The setup flow ───────────────────────────────────────────────
const STEPS = {
  players: { n: 3, title: 'Who is playing?',        name: 'players' },
  pairs:   { n: 3, title: 'Pick the pairs',         name: 'pairs' },
  wolf:    { n: 3, title: 'Who is Wolf first?',     name: 'Wolf order' },
  course:  { n: 4, title: 'Where are you playing?', name: 'course' },
  options: { n: 5, title: 'Game options',           name: 'options' },
  review:  { n: 6, title: 'Ready to tee off?',      name: 'review' },
};

// app: { setup, courses(), friends(), profile(), user(), exactHandicap(p, teeIdx), holeRange(holes),
//        fmtIndex(n), parseIndex(text), showScreen(id), goHome(), save(), clear(), draft(),
//        saveGuest(name, index), inviteFriend(onAdded), addCourse(onSaved), nameMatches(name, q),
//        lastTee(course), start(plan), provisional(course), badge, checkFirst(course, use), requestCourse(), courseList,
//        recents(): { courses, games }, codeOk(text), useCode(code, statusEl, onAdded), scanFriend(statusEl, onAdded) }
export function createSetup(app) {
  const { setup } = app;
  const $ = id => document.getElementById(id);
  let add = null;       // the add-a-player page: { replace: index | null, tab, name, index, q }
  let pairer = null;    // the pairs being picked
  let coursePick = false, courseQ = '';
  let starting = false, drawn = null;

  const flow   = () => setup.flow;
  const game   = () => gameById(flow()?.game);
  const first  = i => shortNames(setup.players.map(p => p.name))[i] ?? '';
  const course = () => app.courses().find(c => c.id === setup.courseId) ?? null;
  const teeOf  = p => (p.teeIdx != null && p.teeCourseId === setup.courseId ? p.teeIdx : setup.teeIdx ?? 0);
  const teePar = t => (t?.par ?? []).reduce((a, b) => a + Number(b), 0);
  const courseHcp = p => app.exactHandicap(p, teeOf(p));
  const from   = () => setup.players.map(p => Math.max(0, flow().basis === 'index' ? Number(p.hcpIndex) || 0 : courseHcp(p)));
  const whole  = n => Math.round(n + 1e-9) || 0;
  const full   = () => setup.players.length === flow().size;
  const gameName = () => (game().modes && flow().mode ? `${game().title}, ${MODE_LABELS[flow().mode]}` : game().title);
  const isWolf = () => game()?.id === 'wolf';
  // The page between players and course, for games that need one
  const orderStep = () => (isPairsGame(game()) ? 'pairs' : isWolf() ? 'wolf' : null);
  const paired = () => isPairsGame(game()) && allPaired();
  const tone   = i => (paired() ? pairTone(Math.floor(i / 2)) : '');
  const tees   = () => course()?.tees ?? [];
  const swap   = (a, b) => { const p = setup.players; [p[a], p[b]] = [p[b], p[a]]; };
  const mix    = () => { for (let i = setup.players.length - 1; i > 0; i--) swap(i, Math.floor(Math.random() * (i + 1))); };
  const holesTxt = () => ({ front9: 'Front 9', back9: 'Back 9' }[setup.holes] ?? '18 holes');
  const mySettings = () => settingsLine({ ...flow(), holes: holesTxt(), game: game() });
  const isoToday = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

  // Shamble's minimum drives, back to the usual number when the players or holes change
  const teamSize = () => (isPairsGame(game()) ? 2 : flow().size);
  function refitDrives() {
    const f = flow();
    if (f.minDrives != null) f.minDrives = usualDrives(app.holeRange(setup.holes).count, teamSize());
  }

  // Keep the fields the rest of the app reads in step with the flow
  function mirror() {
    const g = game(), f = flow();
    setup.scoring = g?.format ?? null;
    setup.numPlayers = f.size; setup.numGroups = 1; setup.playersPerGroup = null;
    setup.teamScoringMode = f.mode ?? 'match';
    setup.texasScoringFmt = isScramble(g) ? f.mode : 'stableford';
    setup.texasMode = f.method; setup.texasTeamSize = isPairsGame(g) ? 2 : f.size;
    setup.texasDrivesTotal = isScramble(g) ? f.drives : null;
    setup.texasDrivesPar3  = isScramble(g) ? f.drives3 : null;
    setup.players.forEach((p, i) => { p.groupNumber = 1; p.isScorer = i === 0; });
    setup.pairs = isPairsGame(g) && allPaired() ? [0, 1].map(s => ({ name: list([first(s * 2), first(s * 2 + 1)]), playerIndices: [s * 2, s * 2 + 1], groupNumber: 1 })) : [];
  }
  function save() { if (game()) { mirror(); app.save('screen-setup'); } }

  function me() {
    const p = app.profile(); if (!p) return null;
    return {
      name: `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || 'Me', hcpIndex: Number(p.hcp) || 0, profileId: app.user()?.id ?? null, kind: 'you',
      home_course_id: p.home_course_id ?? null, home_course_handicaps: p.home_course_handicaps ?? {}, groupNumber: 1, isGuest: false,
    };
  }

  // Start again with this many players: nothing carried over from an earlier setup or round
  function begin(size) {
    ['tournamentId', 'tournRoundNumber', '_hubTournamentCode', '_hubTournRound', 'groupName'].forEach(k => { setup[k] = null; });
    const p = me(), home = app.courses().find(c => c.id === app.profile()?.home_course_id);
    Object.assign(setup, { category: null, players: p ? [p] : [], pairs: [], holes: 18, gameDate: null, weather: '', courseId: home?.id ?? null, teeIdx: 0, gsHcpMode: null });
    setup.flow = { size, step: 'players', game: null, tab: 'solo' };
    if (home) setup.teeIdx = app.lastTee(home);
  }

  // ── Home: a player count was tapped ─────────────────────────────
  function choose(size) {
    const d = app.draft(), saved = d?.setup?.flow;
    if (!saved?.game || !gameById(saved.game)) { begin(size); showGames(); return; }
    const g = gameById(saved.game), at = app.courses().find(c => c.id === d.setup.courseId)?.name;
    sheet({
      title: `Finish setting up your ${GROUP_NAMES[saved.size]}?`,
      text: `You started a ${g.title} game for ${plural(saved.size, 'player')}${at ? ` at ${at}` : ''}. It is saved up to step ${STEPS[saved.step]?.n ?? 3}.`,
      buttons: [
        { label: `Carry on with ${plural(saved.size, 'player')}`, main: true, run: () => resume(d.setup) },
        { label: `Start again with ${plural(size, 'player')}`, run: () => { app.clear(); begin(size); showGames(); } },
        { label: 'Cancel', quiet: true },
      ],
    });
  }

  // Open a saved setup at the step it had reached. False if it can't be opened.
  function resume(saved) {
    if (saved && saved !== setup) { const { format, ...rest } = saved; Object.assign(setup, rest); }
    if (!setup.flow || !game()) return false;
    if (setup.courseId && !course()) setup.courseId = null;
    add = pairer = null; coursePick = false;
    render();
    return true;
  }

  // After an update: the game list as it was, and whether the step showing is all in the saved setup
  function resumeGames(saved) {
    const { format, ...rest } = saved ?? {};
    if (!rest.flow) return false;
    Object.assign(setup, rest); showGames(); return true;
  }
  const settled = () => !starting && !add && !coursePick && (pairer?.idle() ?? true);

  // ── Changing how many are playing ───────────────────────────────
  function askSize() {
    sheet({
      title: 'How many are playing?',
      html: `<div class="su-seg">${[1, 2, 3, 4].map(n => `<button type="button" data-n="${n}" class="${n === flow().size ? 'active' : ''}">${n}</button>`).join('')}</div>`,
      buttons: [{ label: 'Cancel', quiet: true }],
      wire: el => el.querySelectorAll('[data-n]').forEach(b => b.addEventListener('click', () => { closeSheet(); askChange(Number(b.dataset.n)); })),
    });
  }
  function askChange(size) {
    const f = flow(), was = f.size, g = game();
    if (size === was) return;
    const over = setup.players.length - size;
    const stays = !g || g.sizes.includes(size);
    if (over <= 0 && stays) { setSize(size, []); return; }
    const out = setup.players.slice(size).map((_, i) => first(size + i));
    const text = [
      over > 0 ? `${list(out)} will be taken out.` : '',
      stays ? '' : `${g.title} needs ${g.sizes.length > 1 ? `${g.sizes[0]} to ${g.sizes[g.sizes.length - 1]}` : g.sizes[0]} players, so you will choose the game again.`,
      'Your course, date and holes stay as they are.',
    ].filter(Boolean).join(' ');
    sheet({
      title: `Change to ${plural(size, 'player')}?`, text,
      buttons: [
        { label: `Change to ${plural(size, 'player')}`, main: true, run: () => setSize(size, setup.players.map((_, i) => i).slice(size)) },
        ...(over > 0 ? [{ label: 'Take out someone else', run: () => askWho(size) }] : []),
        { label: `Keep ${plural(was, 'player')}`, quiet: true },
      ],
    });
  }
  function askWho(size) {
    const over = setup.players.length - size, out = new Set();
    sheet({
      title: `Who is not playing?`, text: `Choose ${WORDS[over]} to take out.`,
      html: `<div class="su-card">${setup.players.map((p, i) => `<label class="su-row"><span class="su-id"><b>${esc(p.name)}</b></span><input type="checkbox" data-i="${i}"></label>`).join('')}</div>`,
      buttons: [{ label: `Change to ${plural(size, 'player')}`, main: true, id: 'who-go', run: () => setSize(size, [...out]) }, { label: 'Cancel', quiet: true }],
      wire: el => {
        const go = el.querySelector('#who-go'), tick = () => { go.disabled = out.size !== over; };
        el.querySelectorAll('input').forEach(c => c.addEventListener('change', () => { const i = Number(c.dataset.i); c.checked ? out.add(i) : out.delete(i); tick(); }));
        tick();
      },
    });
  }
  function setSize(size, remove) {
    const f = flow(), onList = $('screen-games').classList.contains('active');
    setup.players = setup.players.filter((_, i) => !remove.includes(i));
    f.size = size; f.back = null; pairer = null; add = null;
    const g = game();
    if (g && !g.sizes.includes(size)) { f.game = null; f.tab = 'solo'; app.clear(); showGames(); return; }
    if (g && ['pairs', 'wolf', 'course', 'options', 'review'].includes(f.step)) f.step = 'players';
    f.drives = f.drives3 = null;
    refitDrives();
    save();
    if (onList || !g) showGames(); else render();
  }

  // ── Step 2: the game list ───────────────────────────────────────
  function showGames() {
    const n = flow().size, icon = $('screen-home').classList.contains('active') ? document.querySelector(`.home-count[data-count="${n}"] svg`) : null, from = icon?.getBoundingClientRect();
    renderGames(); app.showScreen('screen-games'); $('screen-games').scrollTop = 0;
    if (icon) carry(icon, from, $('screen-games').querySelector('.head-meta'));
  }
  function renderGames() {
    const f = flow(), games = gamesFor(f.size), last = app.recents?.().games.find(id => games.some(g => g.id === id)) ?? null;
    if (!games.some(g => g.tab === f.tab)) f.tab = games[0].tab;
    const el = $('screen-games'), was = beforeDraw(el), same = !!el.querySelector('.game-card');
    el.innerHTML = `
      ${head({ title: 'Choose a game', meta: plural(f.size, 'player'), step: 2, name: 'game', action: '<button type="button" class="head-pill" data-size>Change</button>' })}
      <div class="su-body">${gameList({ games, tab: f.tab, on: f.game, last })}</div>`;
    on(el, '[data-back]', app.goHome);
    on(el, '[data-size]', askSize);
    on(el, '[data-tab]', b => { f.tab = b.dataset.tab; renderGames(); });
    on(el, '[data-info]', b => openRules(gameById(b.dataset.info)));
    on(el, '[data-game]', b => ticked(b, () => pickGame(gameById(b.dataset.game))));
    redrawn(el, was, { same });
  }
  function pickGame(g) {
    const f = flow();
    if (f.game !== g.id) Object.assign(f, gameDefaults(g));
    f.step = 'players'; f.tab = g.tab; f.back = null;
    add = pairer = null; coursePick = false;
    render();
  }

  // ── Shared page parts ───────────────────────────────────────────
  function head({ title, meta, step, name, action = '' }) {
    return `<header class="app-head su-head">
      <div class="su-head-row"><button type="button" class="head-back" data-back aria-label="Back">‹</button>
        <div class="head-id"><div class="head-title">${esc(title)}</div><div class="head-meta">${esc(meta)}</div></div>${action}</div>
      ${stepBar(step, name)}</header>`;
  }
  const foot = (text, why = '', note = '', start = false) => footer(text, { why, note, start });
  function on(el, sel, fn) { el.querySelectorAll(sel).forEach(b => b.addEventListener('click', () => fn(b))); }

  function render({ keepScroll = false } = {}) {
    const f = flow(), el = $('screen-setup');
    // A setup saved before pairs were made by hand has them in the order of its players
    if (isPairsGame(game()) && !f.paired) f.paired = full() && !['players', 'pairs'].includes(f.step) ? [everyone().slice(0, 2), everyone().slice(2, 4)] : [];
    // Never show a step whose earlier answers are missing
    if (!STEPS[f.step] || (f.step !== 'players' && !full())) f.step = 'players';
    else if (isPairsGame(game()) && f.step !== 'players' && !allPaired()) f.step = 'pairs';
    else if (['options', 'review'].includes(f.step)) {
      const { offset, count } = app.holeRange(setup.holes);
      if (cardProblem(course()?.tees?.[setup.teeIdx], offset, count)?.blocked) f.step = 'course';
    }
    const st = STEPS[f.step];
    save();
    const page = { players: add ? addPage : playersPage, pairs: pairsPage, wolf: wolfPage, course: coursePick ? coursePage : whereWhen, options: optionsPage, review: reviewPage }[f.step] ?? playersPage;
    shown = [];
    const p = page(), was = beforeDraw(el), key = `${f.step}${add ? ' add' : ''}${coursePick ? ' pick' : ''}`, same = drawn === key;
    drawn = key;
    const top = keepScroll ? el.querySelector('.su-body')?.scrollTop ?? 0 : 0;
    el.innerHTML = `
      ${head({ title: p.title ?? st.title, meta: p.meta ?? `${plural(f.size, 'player')}, ${game().title}`, step: st.n, name: st.name, action: `<button type="button" class="info-btn is-ghost" data-info aria-label="${game().title} rules">i</button>` })}
      <div class="su-body">${p.body}</div>
      ${p.foot ?? ''}`;
    on(el, '[data-info]', () => openRules(game(), mySettings()));
    on(el, '[data-back]', p.back);
    on(el, '[data-next]', p.next ?? (() => {}));
    p.wire?.(el);
    if (!el.classList.contains('active')) app.showScreen('screen-setup');
    el.querySelector('.su-body').scrollTop = top;
    redrawn(el, was, { same });
  }
  const redraw = () => render({ keepScroll: true });

  // Go to a step. After an Edit from Review, Next leads straight back there.
  function go(step) { flow().step = step; pairer = null; render(); }
  function next(step) { const f = flow(); if (f.back) { f.back = null; go('review'); } else go(step); }
  const nextLabel = text => (flow().back ? 'Back to review' : text);
  const back = step => () => { flow().back = null; go(step); };

  // ── Step 3: players ─────────────────────────────────────────────
  const kindOf = p => (p.kind === 'you' ? 'you' : p.isGuest && !p.connected ? 'guest' : 'friend');
  const inGame = f => setup.players.some(p => (f.profileId && p.profileId === f.profileId) || p.name.trim().toLowerCase() === String(f.name ?? '').trim().toLowerCase());
  const byPlays = () => [...app.friends()].sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0) || String(a.name).localeCompare(String(b.name)));

  function playersPage() {
    const f = flow(), n = setup.players.length, short = f.size - n, then = orderStep();
    const quick = short > 0 ? byPlays().filter(x => !inGame(x)).slice(0, 4) : [];
    // Pairs and Wolf put the players in order on a page of their own
    const order = !then && n > 1;
    return {
      back: showGames,
      body: `
        <p class="su-lead">${f.size === 1 ? 'Just you on the card.' : short > 0 ? `Fill ${WORDS[f.size]} places.${setup.players[0]?.kind === 'you' ? ' You are already in.' : ''}` : `Everyone is in.${order ? ' Drag to change the order on the card.' : ''}`}</p>
        <div class="su-card su-places">${setup.players.map((p, i) => personRow({
          name: p.name, sub: `Handicap ${app.fmtIndex(p.hcpIndex)}, ${kindOf(p)}`,
          lead: order ? `<button type="button" class="su-grip" aria-label="Move ${esc(first(i))}. Use the up and down arrow keys.">≡</button>` : '',
          action: `<button type="button" class="su-pill" data-change="${i}">Change</button><button type="button" class="su-x" data-out-player="${i}" aria-label="Take out ${esc(p.name)}">${lineIcon('6 6 18 18')}${lineIcon('18 6 6 18')}</button>`,
        })).join('')}${Array.from({ length: Math.max(0, short) }, (_, i) => `<button type="button" class="su-row su-place" data-add data-flip="place:${n + i + 1}"><span class="gi-avatar">+</span><span class="su-id"><b>Add player ${n + i + 1}</b></span></button>`).join('')}</div>
        ${short > 0 && n ? `<p class="su-lead su-gap">Fewer of you today? <button type="button" class="su-link" data-size>Change to ${plural(n, 'player')}</button></p>` : ''}
        ${quick.length ? `${label('Quick add')}<div class="su-card">${quick.map(x => friendRow(x)).join('')}</div>` : ''}`,
      foot: foot({ pairs: 'Next: pairs', wolf: 'Next: Wolf order' }[then] ?? nextLabel('Next: course'), short > 0 ? `Add ${short === f.size ? '' : `${short} more `}${short === 1 ? 'player' : 'players'} to continue` : ''),
      next: () => (then ? go(then) : next('course')),
      wire: el => {
        on(el, '[data-change]', b => changePlayer(Number(b.dataset.change)));
        on(el, '[data-out-player]', b => { setup.players.splice(Number(b.dataset.outPlayer), 1); redraw(); });
        on(el, '[data-add]', () => openAdd(null));
        on(el, '[data-size]', () => askChange(n));
        dragOrder(el.querySelector('.su-places'), (a, b) => { if (a !== b) setup.players.splice(b, 0, ...setup.players.splice(a, 1)); redraw(); }, { row: '.su-row:not(.su-place)', grip: '.su-grip', gap: 0 });
        wireFriends(el);
      },
    };
  }
  // The people behind the Add buttons on this page. Saving a guest reorders the
  // friends list, so a place in that list can't be used to find them again.
  let shown = [];
  const friendRow = x => personRow({ name: x.name, flip: !inGame(x), sub: inGame(x) ? 'Already playing' : `Handicap ${x.hcp == null || x.hcp === '' ? 'not set' : app.fmtIndex(x.hcp)}`,
    action: inGame(x) ? '' : `<button type="button" class="su-pill is-dark" data-friend="${shown.push(x) - 1}" aria-label="Add ${esc(x.name)}">Add</button>` });
  function wireFriends(el) {
    on(el, '[data-friend]', b => {
      const x = shown[Number(b.dataset.friend)];
      if (!x || inGame(x)) return;
      put({ name: x.name, hcpIndex: Number(x.hcp) || 0, profileId: x.isGuestTable || x.is_guest ? null : x.profileId ?? null, isGuest: !!(x.isGuestTable || x.is_guest), connected: !!(x.cloudPlayerId || x.cfProfileId),
        mobile: x.mobile ?? null, home_course_id: x.home_course_id ?? null, home_course_handicaps: x.home_course_handicaps ?? {}, groupNumber: 1 });
    });
  }
  // Put a player in the next place, or in place of the one being swapped
  function put(p) {
    if (add?.replace != null) setup.players[add.replace] = p;
    else if (setup.players.length < flow().size) setup.players.push(p);
    const more = add && add.replace == null && setup.players.length < flow().size;
    add = more ? { ...add, name: '', index: '', q: '' } : null;
    render({ keepScroll: true });
  }
  function changePlayer(i) {
    const p = setup.players[i];
    sheet({
      title: p.name,
      html: `<label class="su-field"><span>Handicap index for this round</span><input id="cp-index" type="text" inputmode="decimal" autocomplete="off" value="${esc(app.fmtIndex(p.hcpIndex))}"></label><p class="su-why" data-why id="cp-err"></p>`,
      wire: el => $('cp-index').addEventListener('input', e => gate(el, app.parseIndex(e.target.value) == null ? 'Enter an index up to 54, such as 12.4' : '')),
      buttons: [
        { label: 'Save handicap', main: true, stay: true, run: () => {
          const v = app.parseIndex($('cp-index').value);
          if (v == null) return;
          // A changed index makes any stored course handicap out of date
          if (v !== Number(p.hcpIndex)) Object.assign(p, { hcpIndex: v, home_course_handicaps: {} });
          closeSheet(); render();
        } },
        { label: 'Swap for someone else', run: () => openAdd(i) },
        { label: 'Take out', danger: true, run: () => { setup.players.splice(i, 1); render(); } },
      ],
    });
  }

  function openAdd(replace) { add = { replace, tab: app.friends().length ? 'friends' : 'guest', name: '', index: '', q: '' }; render(); }
  // What a guest still needs, in words
  const guestWhy = () => (!add.name.trim() ? 'Type the guest’s name to add them' : inGame({ name: add.name.trim().replace(/\s+/g, ' ') }) ? 'That name is already playing. Add an initial.'
    : app.parseIndex(add.index) == null ? 'Add a handicap index up to 54, such as 12.4' : '');
  const addLabel = () => (add.name.trim() ? `Add ${add.name.trim().split(' ')[0]}` : 'Add guest');
  function addPage() {
    const n = add.replace != null ? add.replace + 1 : setup.players.length + 1;
    const guest = add.tab === 'guest', friends = byPlays(), joined = () => { if (add) { add.tab = 'friends'; render(); } };
    return {
      title: add.replace != null ? `Swap player ${n}` : `Add player ${n}`,
      back: () => { add = null; render(); },
      body: `<div class="su-in" aria-label="Playing so far">${Array.from({ length: flow().size }, (_, i) => { const p = setup.players[i]; return p ? `<div data-flip="p:${esc(p.name)}"${add.replace === i ? ' class="is-now"' : ''}>${avatar(p.name)}<small>${esc(first(i))}</small></div>` : `<div class="is-free${i === setup.players.length && add.replace == null ? ' is-now' : ''}"><span class="gi-avatar">${i + 1}</span><small>${i === setup.players.length ? 'Next' : 'Free'}</small></div>`; }).join('')}</div>
        ${seg('addtab', [['friends', 'Friends'], ['guest', 'Guest'], ['code', 'QR or code']], add.tab)}
        <div class="su-panel" data-flip="tab:${add.tab}">
        ${guest ? `
          <label class="su-field"><span>Guest name</span><input id="ag-name" type="text" autocomplete="off" autocapitalize="words" maxlength="40" value="${esc(add.name)}"></label>
          <label class="su-field"><span>Handicap index</span><input id="ag-index" type="text" inputmode="decimal" autocomplete="off" value="${esc(add.index)}"></label>
          <p class="su-lead su-gap">A guest needs no account. They are kept in your friends list for next time.</p>` : ''}
        ${add.tab === 'code' ? `<div class="su-code"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z"/></svg><p><b>Connect once, play any time</b><span>A friend’s code adds them to your list here.</span></p></div>
          <div class="su-code-in"><label class="su-field"><span>Friend’s code</span><input id="ac-code" type="text" maxlength="9" placeholder="K7P4QX" autocomplete="off" autocapitalize="characters" spellcheck="false"></label><button type="button" class="su-pill is-dark" data-code-go disabled>Connect</button></div>
          <p class="su-why" id="ac-say" role="status">Codes are 6 letters and numbers</p>
          <div class="su-two"><button type="button" class="su-pill" data-scan>Scan their code</button><button type="button" class="su-pill" data-invite>Show my code</button></div>` : ''}
        ${add.tab === 'friends' ? (friends.length ? `<label class="su-field"><input id="af-q" type="search" placeholder="Search friends" autocomplete="off" value="${esc(add.q)}" aria-label="Search friends"></label>
          <div class="su-card" id="af-list">${friends.map(x => friendRow(x)).join('')}</div>` : '<div class="empty-card"><b>No friends yet</b><p>Add a guest, or connect with a code.</p></div>') : ''}</div>`,
      foot: guest ? foot(addLabel(), guestWhy()) : '',
      next: () => {
        if (guestWhy()) return;
        const name = add.name.trim().replace(/\s+/g, ' '), hcp = app.parseIndex(add.index);
        put({ name, hcpIndex: hcp, profileId: null, isGuest: true, mobile: null, home_course_id: null, home_course_handicaps: {}, groupNumber: 1 });
        app.saveGuest(name, hcp);
      },
      wire: el => {
        wireSeg(el, { addtab: v => { add.tab = v; render(); } });
        wireFriends(el);
        const nm = el.querySelector('#ag-name'), ix = el.querySelector('#ag-index'), btn = el.querySelector('[data-next]');
        const say = () => { btn.textContent = addLabel(); gate(el, guestWhy()); };
        nm?.addEventListener('input', () => { add.name = nm.value; say(); });
        ix?.addEventListener('input', () => { add.index = ix.value; say(); });
        [nm, ix].forEach(x => x?.addEventListener('keydown', e => { if (e.key === 'Enter') (x === nm ? ix.focus() : btn.click()); }));
        const q = el.querySelector('#af-q');
        const filter = () => el.querySelectorAll('#af-list .su-row').forEach((r, i) => { r.style.display = app.nameMatches(friends[i].name, add.q) ? '' : 'none'; });
        q?.addEventListener('input', () => { add.q = q.value; filter(); });
        if (q) filter();
        const code = el.querySelector('#ac-code'), go = el.querySelector('[data-code-go]'), st = el.querySelector('#ac-say');
        code?.addEventListener('input', () => { code.value = code.value.toUpperCase().replace(/[^A-Z0-9 \-]/g, ''); go.disabled = !app.codeOk(code.value); st.textContent = go.disabled ? 'Codes are 6 letters and numbers' : ''; });
        code?.addEventListener('keydown', e => { if (e.key === 'Enter') go.click(); });
        go?.addEventListener('click', async () => { go.disabled = true; await app.useCode(code.value, st, joined); go.disabled = !app.codeOk(code.value); });
        on(el, '[data-scan]', () => app.scanFriend(st, joined));
        on(el, '[data-invite]', () => app.inviteFriend(joined));
      },
    };
  }

  // ── Step 3: pairs ───────────────────────────────────────────────
  // f.paired holds the pairs made so far, by name. The players are kept in that order, pair by pair,
  // because that is how a round reads them. Swapping a player or going back leaves the other pair alone.
  const everyone = () => setup.players.map(p => p.name);
  const pairSecs = () => [sectionOf('all', everyone(), flow().paired)];
  const allPaired = () => full() && !unpaired(pairSecs()).length;
  function pairsPage() {
    const f = flow(), g = game(), at = n => setup.players.findIndex(p => p.name === n);
    pairer ??= createPairer({
      get: pairSecs, first: n => first(at(n)), sheet, pairName: i => PAIR_NAMES[i], tone: i => pairTone(i),
      player: n => ({ name: n, sub: `Handicap ${app.fmtIndex(setup.players[at(n)].hcpIndex)}` }),
      stats: ([{ pairs }]) => {
        const { offset, count } = app.holeRange(setup.holes), tee = course()?.tees?.[setup.teeIdx], h = from(), hcp = p => p.map(n => h[at(n)]);
        const si = tee && !cardProblem(tee, offset, count) ? tee.si.slice(offset, offset + count) : null;
        return p => pairStats(flow(), hcp(p), { other: pairs.length === 2 ? hcp(pairs.find(q => q !== p)) : null, si });
      },
      set: ([s]) => { flow().paired = s.pairs; const order = membersOf(s); setup.players.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name)); redraw(); },
    });
    return {
      back: back('players'), meta: gameName(),
      body: `<div data-pairs></div>
        <button type="button" class="su-second tn-wide" data-players>Change players</button>
        <p class="su-lead su-gap">${isScramble(g) ? `Pair handicaps are ${f.method === 'weighted' ? '35% of the lower plus 15% of the higher' : 'the average of the two'}, at ${f.pct}%` : isGross(f) ? 'Gross scores are compared, so nobody gets a shot' : `Playing handicaps are at ${f.pct}%`}${course() || isGross(f) ? '' : ', from the index until you choose a course'}. You can change this in options.</p>`,
      foot: foot(nextLabel('Next: course'), whyNot(pairSecs(), n => first(at(n)))),
      next: () => next('course'),
      wire: el => { pairer.mount(el.querySelector('[data-pairs]')); on(el, '[data-players]', () => go('players')); },
    };
  }

  // ── Step 3: Wolf order. The order of the players is the order they are Wolf in. ──
  const inOrder = () => setup.players.map(p => p.name).join('|');
  const whoPlays = () => setup.players.map(p => p.name).sort().join('|');
  // A fresh random order. Shuffle again never hands back the order it was asked to change.
  function drawOrder(again = false) {
    const was = inOrder();
    do mix(); while (again && inOrder() === was);
    flow().randomOrder = true; flow().drawnFor = whoPlays();
  }
  function catchUpHoles() {
    const { offset, count } = app.holeRange(setup.holes), n = closingHoles(count);
    return Array.from({ length: n }, (_, i) => offset + count - n + 1 + i);
  }
  const catchUpOn = () => flow().size === 4 && flow().catchUp;
  function wolfPage() {
    const f = flow(), { offset, count } = app.holeRange(setup.holes), last = catchUpHoles();
    if (f.randomOrder && f.drawnFor !== whoPlays()) { drawOrder(); save(); }
    const holes = wolfHoles(f.size, count, offset, catchUpOn());
    // Shown in tee order for the first hole, like the scoring screen: the first Wolf is at the bottom
    const tee = setup.players.map((_, i) => (i + 1) % setup.players.length), end = tee.length - 1;
    return {
      back: back('players'),
      body: `${seg('order', [['random', 'Random order'], ['chosen', 'Choose order']], f.randomOrder ? 'random' : 'chosen')}
        <p class="su-lead su-gap">${f.randomOrder ? `This is the tee order on hole ${offset + 1}, with the Wolf last. The others change places each time someone is Wolf again. Shuffle until you start the round.` : `Move players up or down. The bottom player is Wolf on hole ${offset + 1}. The others change places each time someone is Wolf again.`}</p>
        ${tee.map((i, at) => `<div class="su-wolf${i ? '' : ' is-first'}" data-flip="w:${esc(setup.players[i].name)}"><em>${at + 1}</em><span class="su-id"><b>${esc(setup.players[i].name)}</b><small>Wolf on ${holes[i].join(', ')}</small></span>
          ${f.randomOrder ? (i ? '' : `<span class="wolf-badge">${WOLF_LOGO}</span>`) : `<button type="button" data-up="${at}" aria-label="Move ${esc(first(i))} up"${at ? '' : ' disabled'}>${lineIcon('6 15 12 9 18 15')}</button>
          <button type="button" data-up="${at + 1}" aria-label="Move ${esc(first(i))} down"${at < end ? '' : ' disabled'}>${lineIcon('6 9 12 15 18 9')}</button>`}</div>`).join('')}
        ${f.randomOrder ? '<button type="button" class="su-second tn-wide" data-shuffle>Shuffle again</button>' : ''}
        ${catchUpOn() ? `<p class="su-lead su-gap">Hole${last.length > 1 ? 's' : ''} ${last.join(' and ')} go${last.length > 1 ? '' : 'es'} to the player with fewest points. You can turn that off in options.</p>` : ''}
        <button type="button" class="su-pill su-wide" data-players>Change players</button>`,
      foot: foot(nextLabel('Next: course')),
      next: () => next('course'),
      wire: el => {
        wireSeg(el, { order: v => { if (v === 'random') { if (!f.randomOrder) drawOrder(); } else f.randomOrder = false; redraw(); } });
        on(el, '[data-up]', b => { const at = Number(b.dataset.up); swap(tee[at - 1], tee[at]); redraw(); });
        on(el, '[data-shuffle]', () => { drawOrder(true); redraw(); });
        on(el, '[data-players]', () => go('players'));
      },
    };
  }

  // ── Step 4: course, holes, date, tees ───────────────────────────
  function whereWhen() {
    const c = course();
    if (!c) return coursePage();
    if (!c.tees?.[setup.teeIdx]) setup.teeIdx = 0;
    const tees = c.tees ?? [], today = isoToday(), other = !!setup.gameDate && setup.gameDate !== today;
    const { offset, count } = app.holeRange(setup.holes), wrong = cardProblem(tees[setup.teeIdx], offset, count), mixed = new Set(setup.players.map(teeOf)).size > 1;
    return {
      back: back(orderStep() ?? 'players'),
      body: `
        ${courseCard(c, { tees: inPlay(), badge: prov(c) })}
        ${wrong ? warning(wrong) : ''}
        ${label('Holes')}${seg('holes', [[18, '18 holes'], ['front9', 'Front 9'], ['back9', 'Back 9']], setup.holes)}
        ${label('Date')}${seg('date', [['today', 'Today'], ['other', other ? longDate(setup.gameDate) : 'Another day']], other || flow().otherDay ? 'other' : 'today')}
        ${other || flow().otherDay ? `<label class="su-field"><input id="wd-date" type="date" value="${esc(setup.gameDate ?? today)}" aria-label="Date of the round"></label>` : ''}
        ${label('Tees for everyone', mixed ? 'Players are on different tees' : '')}${teePicker('tee', tees, mixed ? null : setup.teeIdx)}
        ${mixed ? '' : teeFacts(tees[setup.teeIdx], offset, count)}
        ${tees.length > 1 && setup.players.length > 1 ? `${label('Or set tees for one player')}` : label('Course handicap')}
        ${sides().map(({ side, who }) => `<div class="su-card${side == null ? '' : ` su-side${pairTone(side)}`}">${side == null ? '' : `<div class="su-side-top">${PAIR_NAMES[side]}</div>`}${who.map(i => { const p = setup.players[i]; return `<div class="su-row">${avatar(p.name, tone(i))}<span class="su-id"><b>${esc(p.name)}</b><small>Course handicap <b>${num(`ch:${p.name}`, whole(courseHcp(p)))}</b></small></span>
          ${tees.length > 1 && setup.players.length > 1 ? teePill(tees[teeOf(p)], { tees, attrs: `data-tee="${i}" aria-label="${esc(p.name)}: ${esc(tees[teeOf(p)]?.name)} tees, change"` }) : ''}</div>`; }).join('')}</div>`).join('')}
        ${setup.players.some(p => teePar(tees[teeOf(p)]) !== teePar(tees[setup.teeIdx])) ? `<p class="su-lead">Everyone is scored to par ${teePar(tees[setup.teeIdx])}. Players on a tee with a different par have the difference added to, or taken off, their course handicap.</p>` : ''}
        ${!tees[setup.teeIdx]?.slopeRating ? '<p class="su-lead">These tees have no slope or rating saved, so course handicaps are the index rounded.</p>' : ''}
`,
      foot: foot(nextLabel('Next: options'), wrong?.blocked ? 'This course can’t be scored yet' : ''),
      next: () => next('options'),
      wire: el => {
        on(el, '[data-course]', () => { coursePick = true; courseQ = ''; render(); });
        on(el, '[data-tee]', b => pickTee(Number(b.dataset.tee)));
        el.querySelector('#wd-date')?.addEventListener('change', e => { setup.gameDate = e.target.value || null; redraw(); });
        wireSeg(el, {
          holes: v => { setup.holes = v === '18' ? 18 : v; flow().drives = flow().drives3 = null; refitDrives(); redraw(); },
          date: v => { flow().otherDay = v === 'other'; if (v === 'today') setup.gameDate = null; redraw(); },
          tee: v => { setup.teeIdx = Number(v); setup.players.forEach(p => { p.teeIdx = null; }); redraw(); },
        });
      },
    };
  }
  // The players in the order they are shown: pair by pair once there are pairs
  const sides = () => (paired() ? [0, 1].map(side => ({ side, who: [side * 2, side * 2 + 1] })) : [{ side: null, who: setup.players.map((_, i) => i) }]);
  // The tees somebody is playing from
  const inPlay = () => [...new Set(setup.players.map(teeOf))].sort((a, b) => a - b).map(k => tees()[k]).filter(Boolean);
  const prov = c => (app.provisional(c) ? app.badge : '');
  const warning = w => `<div class="su-note is-amber"><b>Check this course</b><span>${esc(w.text)}</span></div>`;
  const longDate = iso => new Date(`${iso}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  function pickTee(i) {
    const p = setup.players[i], c = course(), { offset, count } = app.holeRange(setup.holes), over = a => (a ?? []).slice(offset, offset + count).reduce((x, y) => x + (Number(y) || 0), 0);
    // As on the course page: the length and par of the holes being played
    const teeLine = t => { const y = over(t.yards), par = over(t.par); return [y ? `${y.toLocaleString('en-GB')} yards` : '', par ? `par ${par}` : ''].filter(Boolean).join(', ').replace(/^p/, 'P'); };
    sheet({
      title: `Tees for ${first(i)}`,
      html: `<div class="su-card">${c.tees.map((t, k) => `<button type="button" class="su-row" data-k="${k}" aria-pressed="${teeOf(p) === k}"><span class="su-id"><b>${teeTag(t, { on: teeOf(p) === k, tees: c.tees })}</b><small>${teeLine(t) ? `${teeLine(t)}<br>` : ''}Course handicap ${whole(app.exactHandicap(p, k))}</small></span>${teeOf(p) === k ? '<em>Chosen</em>' : ''}</button>`).join('')}</div>`,
      buttons: [{ label: 'Cancel', quiet: true }],
      wire: el => on(el, '[data-k]', b => {
        const k = Number(b.dataset.k);
        Object.assign(p, k === setup.teeIdx ? { teeIdx: null } : { teeIdx: k, teeCourseId: setup.courseId, teeName: c.tees[k].name });
        closeSheet(); redraw();
      }),
    });
  }
  function coursePage() {
    return {
      title: 'Choose a course',
      back: () => { if (course()) { coursePick = false; render(); } else back(orderStep() ?? 'players')(); },
      body: `<div id="cp-list"></div>
        <button type="button" class="su-add" data-new>Add a course</button>
        <button type="button" class="tn-link" data-ask>Can’t find it? Request a course</button>`,
      wire: el => {
        const choose = id => {
          setup.courseId = id; coursePick = false;
          setup.teeIdx = app.lastTee(course());
          setup.players.forEach(p => { p.teeIdx = null; });
          render();
        };
        app.courseList(el.querySelector('#cp-list'), {
          courses: app.courses, q: courseQ, onQ: q => { courseQ = q; }, row: (c, _, miles) => courseRow(c, miles, prov(c)),
          pins: () => ({ home: app.profile()?.home_course_id, recent: app.recents?.().courses }),
          pick: c => app.checkFirst(c, () => choose(c.id)),
        });
        on(el, '[data-ask]', () => app.requestCourse());
        on(el, '[data-new]', () => app.addCourse(choose));
      },
    };
  }

  // ── Step 5: options ─────────────────────────────────────────────
  function optionsPage() {
    const f = flow(), g = game(), { offset, count } = app.holeRange(setup.holes), h = flowHandicaps(f, from(), count), scr = isScramble(g);
    const tee = course()?.tees?.[setup.teeIdx];
    const size = isPairsGame(g) ? 2 : f.size, three = (tee?.par ?? []).slice(offset, offset + count).filter(p => Number(p) === 3).length;
    const drives = scr ? driveChoices(count, size) : [], drives3 = scr ? [1, 2].filter(n => n * size <= three) : [];
    const hcp = p => (f.basis === 'index' ? '–' : whole(courseHcp(p)));
    const here = shotsByHole(f, from(), tee.si.slice(offset, offset + count), offset);   // only the shots on the holes played
    const low = h.relative ? h.units.filter(u => u.shots === 0) : [];
    const who = u => list(u.players.map(first));
    const toggle = (key, title, text, onNow, inCard = false) => `<button type="button" class="${inCard ? '' : 'su-card '}su-row su-toggle" role="switch" aria-checked="${onNow}" data-toggle="${key}"><span class="su-id"><b>${title}</b><small>${text}</small></span><i></i></button>`;
    return {
      back: back('course'),
      body: `
        ${g.id === 'scramble2' ? `${label('How do you want to score?')}${modeCards(f)}` : g.modes ? `${label('How do you want to score?')}${seg('mode', g.modes.map(m => [m, MODE_LABELS[m]]), f.mode)}` : ''}
        ${g.id === 'skins' ? `${label('Tied holes')}${toggle('carry', 'Carry-over', f.carry ? 'A tied skin is added to the next hole' : 'A tied hole awards no skin', f.carry)}
          ${label('If the last hole is tied')}${seg('last', [['none', 'Nobody wins'], ['split', 'Share the skins']], f.last)}` : ''}
        ${g.id === 'daytona' ? `<div class="su-card">
          ${toggle('flip', 'Birdie flip', 'If one pair makes a gross birdie and the other doesn’t, the other pair’s number is reversed. 56 becomes 65.', f.flip, true)}
          ${toggle('cap', 'Maximum score', f.cap ? `On: no ${f.gross ? 'gross' : 'net'} score counts as more than ${DAYTONA_CAP}.` : 'Off: a ten or more goes first, so 10 and 4 is 104.', f.cap, true)}</div>
          ` : ''}
        ${g.id === 'wolf' && f.size === 4 ? toggle('catchUp', 'Catch-up Wolf', f.catchUp ? `The player with fewest points is Wolf on hole${count >= 18 ? 's' : ''} ${catchUpHoles().join(' and ')}.` : 'Off: the Wolf order carries on to the end.', f.catchUp) : ''}
        ${g.id === 'wolf' ? toggle('blind', 'Blind Wolf', 'The Wolf can go alone before anyone tees off, for more points. Win: 3 points. Lose: 2 points to each of the others.', f.blind) : ''}
        ${g.id === 'rowan' ? `${label('When does 1 vs 2 start?')}<div data-seg="twoUp">${[
          ['', 'Standard', 'The first player to win a hole outright goes 1 up and plays the other two.'],
          ['1', 'Two-up', 'Play as individuals until someone leads by two points.'],
        ].map(([v, title, text]) => `<button type="button" class="su-choice${!!v === !!f.twoUp ? ' active' : ''}" data-v="${v}" aria-pressed="${!!v === !!f.twoUp}"><b>${title}</b><small>${text}</small></button>`).join('')}</div>` : ''}
        ${canBeGross(g) ? `${label('Scores compared')}${seg('gross', [['', 'Net'], ['1', 'Gross']], f.gross ? '1' : '')}` : ''}
        ${g.id === 'shamble2' ? `${label('Which scores count in each pair?')}${seg('count', [[1, 'Best 1'], [2, 'Both count']], f.count)}` : ''}
        ${isShamble(g) ? `<div class="su-card su-gap">
          ${toggle('minDrives', 'Minimum drives', 'Each player must have some of their drives used.', f.minDrives != null, true)}
          ${f.minDrives != null ? `<div class="su-row"><span class="su-id"><b>Drives each</b><small>${usualDrives(count, size)} is usual for ${size === 2 ? 'two' : WORDS[size]} players over ${count} holes</small></span>
            <div class="su-count"><button type="button" data-drives="-1" aria-label="One less"${f.minDrives <= 1 ? ' disabled' : ''}>−</button><b aria-live="polite">${f.minDrives}</b><button type="button" data-drives="1" aria-label="One more"${f.minDrives >= mostDrives(count, size) ? ' disabled' : ''}>+</button></div></div>` : ''}</div>` : ''}
        ${scr ? `${label(isPairsGame(g) ? 'Pair handicap' : 'Team handicap')}${seg('method', [['average', 'Average'], ['weighted', 'Weighted']], f.method)}` : ''}
        ${isGross(f) ? '<p class="su-lead su-gap">Gross scores are compared, so nobody gets a shot.</p>' : `
        ${label('Handicap allowance', `Suggested: ${g.allowance}%${canBeGross(g) ? ' of difference' : ''}`)}${seg('pct', ALLOWANCES.map(p => [p, `${p}%`]), f.pct)}
        ${label('Handicaps from')}${seg('basis', [['course', 'Course handicap'], ['index', 'Index']], f.basis)}
        ${drives.length ? `${label('Tee shots used from each player, at least')}${seg('drives', [['', 'No minimum'], ...drives.map(n => [n, n])], f.drives ?? '')}` : ''}
        ${drives3.length ? `${label('Of those, on par 3s')}${seg('drives3', [['', 'No minimum'], ...drives3.map(n => [n, n])], f.drives3 ?? '')}` : ''}
        ${label('Handicaps for this game')}
        <div class="su-card"><table class="su-table"><thead><tr><th>Player</th><th>Index</th><th>Course handicap</th>${h.team ? '' : '<th>Plays off</th><th>Gets shots on</th>'}</tr></thead>
          ${sides().map(({ side, who: ids }) => `<tbody${side == null ? '' : ` class="su-side${pairTone(side)}"`}>${side == null ? '' : `<tr class="su-side-top"><th colspan="5" scope="rowgroup">${PAIR_NAMES[side]}</th></tr>`}${ids.map(i => { const nm = setup.players[i].name; return `<tr><th>${esc(first(i))}</th><td>${app.fmtIndex(setup.players[i].hcpIndex)}</td><td>${hcp(setup.players[i])}</td>${h.team ? '' : `<td>${num(`off:${nm}`, h.playing[i])}</td><td><b>${num(`on:${nm}`, holesOn(here[i]))}</b></td>`}</tr>`; }).join('')}</tbody>`).join('')}</table>
        ${h.team ? `<table class="su-table su-table2"><thead><tr><th>${isPairsGame(g) ? 'Pair' : 'Team'}</th><th>Plays off</th><th>Gets shots on</th></tr></thead><tbody>
          ${h.units.map((u, k) => `<tr${isPairsGame(g) ? ` class="su-side${pairTone(k)}"` : ''}><th>${esc(u.players.length > 2 ? 'Everyone' : who(u))}</th><td>${num(`uoff:${k}`, u.hcp)}</td><td><b>${num(`uon:${k}`, holesOn(here[k]))}</b></td></tr>`).join('')}</tbody></table>` : ''}</div>
        <p class="su-lead">${esc(handicapNote(g, f, h, low.map(who)))}</p>`}
        ${isMatchScramble(f) ? `${label('Drop from the chosen ball, within')}${seg('relief', Object.entries(RELIEF), f.relief)}
        <p class="su-lead su-gap">Always no nearer the hole.</p>` : ''}
        ${isShamble(g) ? `${label('Drop from the chosen drive, within')}${seg('relief', Object.entries(RELIEF), f.relief)}
        <p class="su-lead su-gap">Always no nearer the hole.${f.minDrives != null ? ' The app shows how many drives each player still needs.' : ''}</p>` : ''}`,
      foot: foot(nextLabel('Next: review')),
      next: () => next('review'),
      wire: el => {
        on(el, '[data-mode-info]', b => openRules(g, mySettings(), b.dataset.modeInfo === 'match' ? 'Match Play' : 'Scoring'));
        on(el, '[data-toggle]', b => {
          const k = b.dataset.toggle;
          if (k === 'minDrives') f.minDrives = f.minDrives == null ? usualDrives(count, size) : null; else f[k] = !f[k];
          redraw();
        });
        on(el, '[data-drives]', b => { f.minDrives += Number(b.dataset.drives); redraw(); });
        const num = v => (v === '' ? null : Number(v));
        wireSeg(el, {
          mode: v => { f.mode = v; redraw(); }, last: v => { f.last = v; redraw(); }, method: v => { f.method = v; redraw(); },
          pct: v => { f.pct = Number(v); redraw(); }, basis: v => { f.basis = v; redraw(); },
          gross: v => { f.gross = !!v; redraw(); }, twoUp: v => { f.twoUp = !!v; redraw(); }, count: v => { f.count = Number(v); redraw(); }, relief: v => { f.relief = v; redraw(); },
          drives: v => { f.drives = num(v); redraw(); }, drives3: v => { f.drives3 = num(v); redraw(); },
        });
      },
    };
  }
  // "11 holes", or "18 holes, 3 twice" for someone with more than one shot on a hole
  const holesOn = u => {
    const n = Object.values(u.on).flat().length, more = Object.entries(u.on).filter(([k]) => Number(k) > 1).map(([k, a]) => `${a.length} ${k === '2' ? 'twice' : `${k} times`}`);
    return n ? `${plural(n, 'hole')}${more.length ? `, ${more.join(', ')}` : ''}` : 'None';
  };
  // Scramble 2 vs 2: a card for each way to score, with its own i button
  const MODE_LINES = { stableford: 'Points on every hole, most points wins', stroke: 'Lowest net total wins', match: 'Hole by hole, pair against pair' };
  const modeCards = f => `<div data-seg="mode">${game().modes.map(m => `<div class="su-mode${m === f.mode ? ' active' : ''}">
    <button type="button" data-v="${m}" aria-pressed="${m === f.mode}"><b>${MODE_LABELS[m]}</b><small>${MODE_LINES[m]}</small></button>
    <button type="button" class="info-btn is-ghost" data-mode-info="${m}" aria-label="${MODE_LABELS[m]} rules">i</button></div>`).join('')}</div>`;
  function handicapNote(g, f, h, low) {
    const nine = setup.holes === 18 ? '' : h.nine ? ' Over 9 holes the difference is halved, with a half rounded up, and the shots fall on the hardest of those 9.' : ' Handicaps are for 18 holes. Shots are the ones that fall on the 9 you are playing.';
    const team = isPairsGame(g) ? 'pair' : 'team';
    const how = !h.team ? '' : g.id === 'foursomes' ? 'Half of the two handicaps added together. ' : g.id === 'greensomes' ? '60% of the lower handicap plus 40% of the higher. '
      : f.method === 'average' ? `The average of the ${team}’s handicaps, rounded up. `
      : `${{ 2: '35% and 15%', 3: '30%, 20% and 10%', 4: '25%, 20%, 15% and 10%' }[isPairsGame(g) ? 2 : f.size]}, lowest handicap first, rounded up. `;
    if (isMatchScramble(f)) return `${how}Net scores decide each hole. ${low.length === h.units.length ? 'The pairs are level, so nobody gets a shot.' : `The pair with the higher handicap gets the difference as shots.${nine}`}`;
    if (!h.relative) return `${how}${h.team ? `The ${team} gets` : setup.players.length > 1 ? 'Everyone gets' : 'You get'} ${h.team ? 'its' : 'their'} full playing handicap.`.replace('You get their', 'You get your') + nine;
    if (low.length === h.units.length) return `${how}Handicaps are level, so nobody gets a shot.`;
    return `${how}Shots are worked out from ${list(low)}, who ${low.length > 1 || h.team ? 'have' : 'has'} the lowest handicap.${nine}`;
  }
  function wireSeg(el, handlers) {
    el.querySelectorAll('[data-seg]').forEach(s => on(s, '[data-v]', b => handlers[s.dataset.seg]?.(b.dataset.v)));
  }

  // ── Step 6: review ──────────────────────────────────────────────
  function reviewPage() {
    const f = flow(), g = game(), c = course(), tee = c?.tees?.[setup.teeIdx], pairs = isPairsGame(g);
    const { offset, count } = app.holeRange(setup.holes);
    const wrong = cardProblem(tee, offset, count), h = flowHandicaps(f, from(), count), match = isMatchScramble(f), low = Math.min(...h.units.map(u => u.hcp));
    const units = shotsByHole(f, from(), tee.si.slice(offset, offset + count), offset);
    const playing = u => {
      if (match) return `<p>Pair handicap ${u.hcp}${u.hcp > low ? `, a difference of ${u.hcp - low}${h.nine ? `, halved for 9 holes${(u.hcp - low) % 2 ? ' and rounded up' : ''}` : ''}` : ''}</p>`;
      return count < 18 ? `<p>Playing handicap ${u.hcp}${h.relative ? `, ${u.shots} more than the lowest` : ''}, over 18 holes</p>` : '';
    };
    const wolfOn = isWolf(), inUse = inPlay(), when = setup.gameDate && setup.gameDate !== isoToday() ? longDate(setup.gameDate) : 'today';
    const teeTxt = inUse.length > 1 ? setup.players.map((p, i) => `<span class="su-who-tee">${esc(first(i))} ${teeTag(c.tees[teeOf(p)], { tees: c.tees })}</span>`).join(' ') : teeTag(inUse[0], { tees: c.tees });
    const face = (ids, cls, title) => `<div class="su-face${cls}">${title ? `<small>${title}</small>` : ''}${ids.map(i => `<div>${avatar(setup.players[i].name)}<b>${esc(first(i))}</b></div>`).join('')}</div>`;
    const lineup = pairs ? `<div class="su-faces">${face([0, 1], ' is-a', 'Pair A')}<em>vs</em>${face([2, 3], ' is-b', 'Pair B')}</div>`
      : g.id === 'match' ? `<div class="su-faces">${face([0], '')}<em>vs</em>${face([1], '')}</div>` : f.size > 1 && !wolfOn ? `<div class="su-faces is-all">${face(setup.players.map((_, i) => i), '')}</div>` : '';
    const wolf = wolfOn, last = catchUpHoles();
    const extra = [
      ...(wolf || match ? [] : gameChoices(g, f)),
      isScramble(g) ? `${f.method === 'weighted' ? 'Weighted' : 'Average'} ${pairs ? 'pair' : 'team'} handicap` : '',
      isScramble(g) && f.drives ? `at least ${plural(f.drives, 'tee shot')} each` : '', isScramble(g) && f.drives3 ? `${f.drives3} on par 3s` : '', ...(match ? gameChoices(g, f) : []),
      g.id === 'skins' ? (f.carry ? 'Carry-over on' : 'No carry-over') : '', g.id === 'skins' ? (f.last === 'split' ? 'last hole shared if tied' : 'last hole not shared') : '',
    ].filter(Boolean).join(', ');
    return {
      back: back('options'),
      body: `<div class="su-hero">${teeBand(inUse)}<h2>${esc(c.name)}</h2><p>${[townOf(c) && esc(townOf(c)), holesTxt(), when].filter(Boolean).join(' · ')}</p><div>${teeTxt}</div>${prov(c)}</div>
        ${lineup}
        ${isGross(f) ? '' : `${label('Shots', 'A dot is a shot on that hole')}
        <div class="su-card su-shots">${units.map((u, k) => `<div class="${pairs ? pairTone(h.team ? k : Math.floor(k / 2)).trim() : ''}"><div class="su-shots-top"><b>${esc(u.players.length > 2 ? 'Everyone' : list(u.players.map(first)))}</b><b>${u.total ? plural(u.total, 'shot') : 'No shots'}</b></div>${playing(u)}${shotStrip(u, offset, count)}</div>`).join('')}</div>`}
        ${wolf ? `<div class="su-wolf-first"><div><span class="wolf-badge">${WOLF_LOGO}</span><span class="su-id"><b>${esc(first(0))} is Wolf first</b><small>Then ${esc(setup.players.slice(1).map((_, i) => first(i + 1)).join(', '))}</small></span></div>
          <div><button type="button" class="su-pill" data-shuffle>Shuffle again</button><button type="button" class="su-pill" data-choose>Choose order</button></div></div>` : ''}
        ${label('Your choices')}<div class="su-card">
          ${answer('Game', esc(wolf ? `Wolf, ${plural(f.size, 'player')}, ${f.gross ? 'gross' : 'net'} scores${f.blind ? ', Blind Wolf on' : ''}` : gameName()), 'game')}
          ${wolf ? (f.size === 4 ? answer(last.length > 1 ? 'Last two holes' : 'Last hole', f.catchUp ? `Fewest points is Wolf on ${last.join(' and ')}` : 'Wolf order carries on', 'options') : '') : pairs ? answer('Pairs', `${esc(list([first(0), first(1)]))}<br>vs ${esc(list([first(2), first(3)]))}`, 'pairs') : answer(f.size === 1 ? 'Player' : 'Players', esc(list(setup.players.map((_, i) => first(i)))), 'players')}
          ${answer('Course', `${esc(c.name)}<br>${holesTxt()}, ${when}`, 'course')}
          ${answer(extra ? 'Handicaps and options' : 'Handicaps', `${isGross(f) ? 'No handicap shots' : `${f.pct}% of ${f.basis === 'index' ? 'index' : 'course handicap'}`}${extra ? `<br>${esc(extra[0].toUpperCase() + extra.slice(1))}` : ''}`, 'options')}
        </div>
        ${wrong ? warning(wrong) : ''}`,
      foot: foot(starting ? 'Starting…' : startLabel(), '', wolf ? 'The Wolf order locks when you start' : '', true),
      next: start,
      wire: el => {
        on(el, '[data-edit]', b => {
          const to = b.dataset.edit;
          if (to === 'game') { showGames(); return; }
          f.back = 'review'; go(to);
        });
        on(el, '[data-shuffle]', () => { drawOrder(true); redraw(); });
        on(el, '[data-choose]', () => { f.randomOrder = false; f.back = 'review'; go('wolf'); });
      },
    };
  }
  const startLabel = () => (isMatchScramble(flow()) ? 'Start match' : 'Start round');
  async function start() {
    if (starting) return;
    starting = true;
    const btn = $('screen-setup').querySelector('[data-next]');
    btn.disabled = true; btn.lastChild.textContent = 'Starting…';
    teeOffCheer(isPairsGame(game()) ? ['#5a3ea6', '#b3470f', '#d9ff62', '#ffffff'] : ['#d9ff62', '#067a45', '#ffffff', '#f2a63b']);
    try {
      mirror();
      setup.players.forEach((p, i) => { p.courseHandicap = whole(courseHcp(p)); p.gameHandicap = whole(from()[i]); p.hcpSource = flow().basis; });
      await app.start(roundPlan(flow(), from(), app.holeRange(setup.holes).count));
    } finally {
      starting = false;
      if (btn.isConnected) { btn.disabled = false; btn.lastChild.textContent = startLabel(); }
      // They went back and returned to Review while it was starting
      else if (flow()?.step === 'review' && $('screen-setup').classList.contains('active')) redraw();
    }
  }

  // ── Bottom sheet ────────────────────────────────────────────────
  // cancel runs when the sheet is dismissed by tapping outside it
  function sheet({ title, text = '', html = '', buttons = [], wire, cancel }) {
    const el = $('setup-sheet');
    el.innerHTML = `<div class="sheet su-sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}${html}
      ${buttons.map((b, i) => `<button type="button" data-b="${i}"${b.id ? ` id="${b.id}"` : ''} class="${b.main ? 'su-next' : b.danger ? 'btn-text-danger' : b.quiet ? 'su-quiet' : 'su-second'}">${esc(b.label)}</button>`).join('')}</div>`;
    el.classList.add('open');
    on(el, '[data-b]', b => { const it = buttons[Number(b.dataset.b)]; if (!it.stay) closeSheet(); it.run?.(); });
    el.onclick = e => { if (e.target === el) { closeSheet(); cancel?.(); } };
    wire?.(el);
  }
  function closeSheet() { $('setup-sheet').classList.remove('open'); }

  // The course list changed underneath: show it, unless someone is typing or starting
  function coursesChanged() {
    if (game() && !starting && !add && $('screen-setup').classList.contains('active') && !$('screen-setup').querySelector('input:focus')) redraw();
  }

  return { choose, resume, resumeGames, settled, sheet, coursesChanged, closeSheet, stepLabel: s => (STEPS[s] ? stepText(STEPS[s].n, STEPS[s].name) : 'Setup in progress') };
}
