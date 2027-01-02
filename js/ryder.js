// ================================================================
// LEADERBOARD — js/ryder.js
// The pages of a Ryder Cup: its home page, captains picking, the reveal, the session board,
// a match, and the organiser's controls. js/tournament.js owns storage, sending scores and
// approving rounds, and passes in what these pages need as T.
//
// What a captain may see is decided by the server: it only ever sends a captain their own picks.
// Blue is on the left on every page.
// ================================================================

import { esc, plural, list, chevron, openRules, pairStats } from './setup.js?v=20270102b';
import { shortNames } from '../scoring.js?v=20270102b';
import { teeTag } from './tee-pill.js?v=20270102b';
import { currentRound, roundClosed, groupStates, groupOf, holesOf, handicapFor, matchRun } from './standings.js?v=20270102b';
import {
  TEAMS, other, onPoints, pointsBoard, cupGame, cupSettings, cupPoints, cupScore, cupWinner, matchState, matchCount, need, teamIds, teamOf, isClub, cupKind, styleOf, shortOf, sideIds, missedTwice, picksIn, pickRound, half, captainKey, matches, teeGroupAt, teeGroup, teeGroupNo,
} from './cup.js?v=20270102b';
import { dualOn, markHtml, markKey, slotOf, slotsOf } from './dual.js?v=20270102b';
import { label, seg, footer, newId, dayText, holesText, firstNames, addPage } from './tourn-setup.js?v=20270102b';
import { createLineup, fitted, membersOf } from './lineup.js?v=20270102b';
import { createClub, picture, courseLogoUrl } from './club.js?v=20270102b';
import { resultPicture, sharePicture } from './club-picture.js?v=20270102b';
import { createCaptain, isSquad } from './captain.js?v=20270102b';
import { isHidden } from './tourn-history.js?v=20270102b';
import { teamsPart, cupRounds, cupOptions, pointsCard, startCupWizard, captBadge, pickCaptain, sizeCard, sizeStep, rulesOf } from './ryder-setup.js?v=20270102b';

export function createCup(T) {
  const { app, ctx, page, sheet, closeSheet, api, change, run, say, share, badge, tag, menuRow, keep, show, isOrg, dual } = T;
  const $ = id => document.getElementById(id);
  const no = g => g.id.slice(1);
  const team = (rec, k) => rec.live.t.cup.teams[k];
  const nameList = (rec, ids) => ids.map(firstNames(rec.live.players)).join(' & ');
  const capOf = rec => rec.cap?.team ?? null;                       // the team this phone is captain of
  const canPick = (rec, k) => capOf(rec) === k || isOrg(rec);

  const club = createClub({ ...T, isSquad, shortOf, sent: (rec, r, k) => sentHere(rec, r, k), isIn: (rec, r, k) => isIn(rec, r, k) });
  const cap = createCaptain({ ...T, club, readyHtml: (...a) => readyHtml(...a), home: rec => home(rec), pick: (...a) => pick(...a), session: (rec, n) => session(rec, n), sent: (rec, r, k) => sentHere(rec, r, k), sync: rec => syncCaptain(rec) });
  // Where a captain goes back to: their own page, when they have one
  const base = rec => (cap.liveCap(rec) ? cap.captain(rec) : home(rec));

  // ── Picks ──────────────────────────────────────────────────────
  // This phone knows what it has just sent before every copy of the server does
  const turnOf = (r, k) => r.turns?.[k] ?? 0;
  const sentHere = (rec, r, k) => { const p = rec.picks?.[r.n]?.[k]; return p?.sent && p.turn >= turnOf(r, k) ? p : null; };
  const isIn = (rec, r, k) => picksIn(rec.live, r.n)[k] || !!sentHere(rec, r, k);
  const bothIn = (rec, r) => TEAMS.every(k => isIn(rec, r, k));
  // What the captain's phone and the server disagree about is settled by asking for this team's own picks
  async function syncCaptain(rec) {
    if (!rec.cap) return;
    try {
      const got = await api(`/${rec.code}/captain`, 'POST', { key: rec.cap.key }), k = got.team;
      rec.cap.team = k;
      rec.live.t.rounds.forEach(r => {
        const mine = got.picks[r.n], held = rec.picks?.[r.n]?.[k];
        if (mine) ((rec.picks ??= {})[r.n] ??= {})[k] = { ids: mine.ids, turn: mine.turn, sent: true };
        else if (held?.sent && held.turn < turnOf(r, k)) held.sent = false;   // unlocked: carry on from what was sent
      });
      await keep(rec);
    } catch (e) { if (e.code === 'not_captain') { rec.cap = null; await keep(rec); say('This phone is no longer a captain'); } }
  }

  // ================================================================
  // THE BOARD
  // ================================================================
  function boardTop(rec, { stands = false } = {}) {
    const { t } = rec.live, { score } = cupScore(rec.live), { toWin } = cupPoints(t), won = cupWinner(rec.live);
    const side = k => `<div class="sky-team is-${k}">${isClub(t) ? club.crest(rec, k) : ''}<span>${esc(team(rec, k).short)}</span></div>`, pts = k => `<div class="sky-pts" aria-label="${esc(team(rec, k).name)} ${score[k]}">${half(score[k])}</div>`;
    return `<div class="sky-top">${side('blue')}${pts('blue')}<div class="sky-mid"><b>${esc(t.name)}</b><small>${won === 'draw' ? 'Match drawn' : won ? `${esc(team(rec, won).name)} win${t.status === 'finished' || isClub(t) ? '' : ' the cup'}` : `${half(toWin)} points to win`}</small></div>${pts('red')}${side('red')}</div>`;
  }
  // The organiser keeps the scores of a round to some people until it is closed, and this phone is not one of theirs
  const shut = (rec, r) => !!rec.live.hidden && !!r && !roundClosed(r);
  const hiddenNote = (rec, r) => (shut(rec, r) ? '<div class="su-note is-amber"><b>Scores are hidden for now</b><span>The organiser shows them to everyone once the round is closed.</span></div>' : '');
  // "Wokingham 3UP", "Wokingham 36–33", "Wokingham 34–34 on the last 9 holes" or "Tied"
  const standText = (rec, m) => (m.side ? `${esc(team(rec, m.side).name)} ${m.award ? 'won' : m.text}${m.how ? ` on ${m.how}` : ''}` : m.pts ? `Level on ${m.pts.blue}` : 'Tied');
  // One row per match, in order of play
  function rowHtml(rec, r, g) {
    const m = matchState(rec.live, r, g), names = firstNames(rec.live.players);
    const cell = k => {
      const lead = m.side === k, text = m.state === 'waiting' ? '' : m.pts ? `${m.pts[k]} PT${m.pts[k] === 1 ? '' : 'S'}` : !m.side ? 'TIED' : lead ? m.text : '';
      return `<span class="sky-side is-${k}${lead ? ' is-up' : ''}${m.state === 'final' && m.side && !lead ? ' is-lost' : ''}"><em>${text}</em><b>${sideIds(g, k).map(id => `<span>${esc(names(id))}${team(rec, k).captain?.id === id ? ` ${captBadge()}` : ''}</span>`).join('')}</b></span>`;
    };
    const mid = m.state === 'final' ? 'F' : m.thru || '–', unsure = m.unsure.length ? dual.unsureText(rec, r, g.id) : '';
    const say = `Match ${no(g)}. ${esc(nameList(rec, sideIds(g, 'blue')))} against ${esc(nameList(rec, sideIds(g, 'red')))}. ${m.state === 'waiting' ? (shut(rec, r) ? 'Scores hidden until the round is closed' : 'Not started') : `${standText(rec, m)}, ${m.state === 'final' ? 'finished' : `through ${m.thru}`}`}${unsure ? `. Provisional: ${unsure}` : ''}`;
    return `<button type="button" class="sky-row" data-a="match" data-v="${g.id}" aria-label="${say}">${cell('blue')}<i>${mid}</i>${cell('red')}${m.how ? `<span class="sky-how">Won on ${m.how}</span>` : ''}${unsure ? `<span class="sky-prov">⚠ Provisional. ${unsure}</span>` : ''}</button>`;
  }
  const standsLine = rec => { const { stands } = cupScore(rec.live); return `${esc(team(rec, 'blue').short)} ${half(stands.blue)} – ${half(stands.red)} ${esc(team(rec, 'red').short)}`; };
  const skyFoot = (rec, r) => { const over = roundClosed(r) || !(r.groups ?? []).some(g => matchState(rec.live, r, g).state === 'live'); return `<div class="sky-foot"><span>ROUND ${r.n}</span><span><b>${esc(r.course?.name ?? 'Course to be picked')}</b></span><span>${cupGame(r.game).title}</span><small>${over ? '' : 'AS IT STANDS '}${standsLine(rec)}</small></div>`; };
  const teeLine = (r, i, cls, count = r.groups.length) => { const tee = teeGroupAt(cupGame(r.game).size, count, i); return tee ? `<div class="${cls}">Group ${tee}</div>` : ''; };
  const sky = (rec, r) => `<div class="sky">${boardTop(rec)}${r.groups.length ? r.groups.map((g, i) => teeLine(r, i, 'sky-tee') + rowHtml(rec, r, g)).join('') : `<div class="sky-none">${bothIn(rec, r) ? 'Both teams are in. The pairings will show here in a moment.' : roundClosed(r) ? 'No matches were played' : 'Pairings are not out yet'}</div>`}${skyFoot(rec, r)}${club.sponsorLine(rec)}</div>`;

  // A round's result so far: "3–2", or what it is waiting for
  function sessionRow(rec, r) {
    const { t } = rec.live, g = cupGame(r.game), c = cupScore(rec.live, r.n), n = matchCount(t, r), now = currentRound(t)?.n === r.n;
    const text = r.groups.length ? `${matches(n)}${c.live ? `, ${c.live} being played` : ''}` : now && n ? (bothIn(rec, r) ? 'Pairings on their way' : 'Pairings to be picked') : matches(n);
    return `<button type="button" class="su-row cup-session" data-a="session" data-v="${r.n}"><span class="su-id"><b>Round ${r.n}, ${g.title}</b><small>${text}</small></span>${c.done || roundClosed(r) ? `<span class="cup-score"><b class="is-blue">${half(c.score.blue)}</b><i>–</i><b class="is-red">${half(c.score.red)}</b></span>` : c.live ? tag('LIVE', 'lime') : chevron}</button>`;
  }

  // Everyone's Stableford points in a round, best first, whichever club they are in
  function pointsTable(rec, r) {
    const rows = pointsBoard(rec.live, r), { count } = holesOf(r), names = firstNames(rec.live.players);
    if (!rows.some(x => x.thru)) return '';
    return `${label('Stableford points', rec.live.t.settings.ties === 'share' ? '' : 'Ties on countback')}<div class="su-card">${rows.map(x => `<button type="button" class="su-row sf-row is-${x.team}" data-a="match" data-v="${x.match}">${badge(x.pos == null ? '–' : `${x.tied ? '=' : ''}${x.pos}`)}<span class="su-id"><b>${esc(x.ids.map(names).join(' & '))}</b><small>${esc(team(rec, x.team).name)}${x.why ? `. Ahead on ${x.why}` : ''}</small></span><em>${x.thru ? `<b>${x.pts}</b><small>${x.thru >= count ? 'F' : `thru ${x.thru}`}</small>` : ''}</em></button>`).join('')}</div>`;
  }
  /** Every match is in, and this person can approve the round: said first on each page they might be on */
  const ready = (rec, r) => !!r && T.mayClose(rec) && T.allIn(rec, r.n);
  const readyHtml = (rec, r) => (ready(rec, r) ? `<div class="tn-hero on-dark cup-ready"><small>${esc(rec.live.t.name)}, round ${r.n}</small><h2>All scores are in</h2><p>Check the results, then approve and close the round.</p><button type="button" class="su-next" data-a="approve">Review &amp; approve results</button></div>` : '');
  // The session board. from: 'round' = opened while scoring, 'close' = from the approve page
  function session(rec, n = null, { from = null } = {}) {
    const draw = () => {
      rec = T.all.get(rec.code) ?? rec;
      const { t } = rec.live, shown = t.rounds.filter(r => r.groups.length), r = t.rounds.find(x => x.n === n) ?? shown[shown.length - 1] ?? currentRound(t) ?? t.rounds[0];
      if (r.groups.length) seen(rec, r.n);
      const live = r.groups.some(g => matchState(rec.live, r, g).state === 'live');
      page({
        key: `sky-${rec.code}-${r.n}`, title: `Round ${r.n}, ${cupGame(r.game).title}`, meta: T.seenText(rec) || (r.groups.length ? 'In order of play. Tap a match for its holes' : t.name), pill: live ? 'LIVE' : '', nav: from !== 'round',
        back: () => (from === 'round' ? app.toScoring() : from === 'close' && currentRound(rec.live.t) ? T.closePage(rec) : home(rec)),
        body: `${from ? '' : readyHtml(rec, r)}${sky(rec, r)}${hiddenNote(rec, r)}
          ${onPoints(r.game) ? pointsTable(rec, r) : ''}
          ${t.rounds.length > 1 ? `${label('Rounds')}${seg('n', t.rounds.map(x => [x.n, `Round ${x.n}`]), r.n)}` : ''}
          ${from ? '' : '<button type="button" class="su-second tn-wide" data-a="home">Overall score</button>'}`,
        segs: { n: v => { n = Number(v); draw(); } },
        on: { home: () => home(rec), match: v => match(rec, r.n, v, draw, from), approve: () => T.closePage(rec, draw) },
      });
      show(rec, draw);
    };
    draw();
    T.refresh(rec.code).then(() => { if (T.viewing(draw)) draw(); }).catch(() => {});
  }

  // One match, hole by hole
  function match(rec, n, id, back, from = null) {
    const draw = () => {
      rec = T.all.get(rec.code) ?? rec;
      const { t } = rec.live, r = t.rounds.find(x => x.n === n), g = r?.groups.find(x => x.id === id);
      if (!g) { back(); return; }
      const m = matchState(rec.live, r, g), st = groupStates(rec.live, n).find(x => x.id === id), { offset, count } = holesOf(r), two = dualOn(rec), how = rec.live.scores?.[n]?.[id]?.dual?.st ?? '', v = rec.live.scores?.[n]?.[id]?.units?.find(u => u.key === 'blue')?.v ?? [], pts = onPoints(r.game), w = rec.live.scores?.[n]?.[id]?.units?.find(u => u.key === 'red')?.v ?? [];
      let up = 0;
      const org = isOrg(rec), open = !roundClosed(r) && t.status !== 'finished' && !isHidden(rec), here = rec.rounds[slotOf(rec, n, id)], fixes = two && org && open && !g.award, part = two ? dual.part(rec, r, g, draw) : null;
      const holes = Array.from({ length: count }, (_, i) => { const x = v[i] == null ? null : pts ? v[i] - (w[i] ?? 0) : v[i], el = fixes && x != null ? 'button' : 'div'; if (x != null) up += x; return `<${el}${el === 'button' ? ` type="button" data-a="hole" data-v="${i}"` : ''} class="${x == null ? '' : x > 0 ? 'is-blue' : x < 0 ? 'is-red' : 'is-half'}${how[i] === 'x' ? ' is-unsure' : ''}"><b>${offset + i + 1}</b><small>${x == null ? '' : pts ? `${v[i]}–${w[i] ?? 0}` : up ? `${Math.abs(up)}UP` : 'AS'}</small>${two ? markHtml(how[i]) : ''}</${el}>`; }).join('');
      const mine = here?.group === id && here.roundId && !here.lost, spot = two ? dual.place(rec, r, g) : null, may = !two || mine || spot.side || spot.may.length;
      page({
        key: `match-${n}-${id}`, title: `Match ${no(g)}`, meta: `Round ${n}, ${cupGame(r.game).title}`, back,
        body: `<div class="sky is-one">${rowHtml(rec, r, g).replace('data-a="match"', 'disabled')}</div>
          ${g.award ? `<div class="su-note is-mint"><b>${g.award.to === 'half' ? 'Awarded as a half' : `Point awarded to ${esc(team(rec, g.award.to).name)}`}</b><span>${esc(g.award.note || 'By the organiser')}</span></div>` : ''}
          ${part ? part.html : ''}
          ${v.length ? `${label('Hole by hole')}<div class="cup-holes">${holes}</div><p class="su-lead su-gap">${dotKey(rec)}</p>${two ? markKey(how) : ''}${fixes ? '<p class="su-lead">Tap a hole to correct it.</p>' : ''}` : hiddenNote(rec, r) || '<p class="su-lead su-gap">No holes played yet.</p>'}
          ${open && !from ? `${!two && st?.scorer && st.state !== 'in' ? `<p class="su-lead su-gap">${esc(st.scorer)} is scoring this match.</p>` : ''}
            ${may && !g.award && (st?.state !== 'in' || org) ? `<button type="button" class="su-second tn-wide" data-a="score">${mine ? (here.done ? 'Fix a score' : 'Carry on scoring') : st?.state === 'in' ? 'Fix a score on this phone' : T.mateFor(rec, r, id) ? `Score group ${teeGroupNo(r, id)}` : 'Score this match'}</button>` : ''}
            ${org ? `<button type="button" class="su-second tn-wide" data-a="award">${g.award ? 'Change the awarded point' : 'Award the point'}</button>` : ''}` : ''}`,
        on: { ...part?.on, score: () => tapMatch(rec, id), award: () => award(rec, n, id, draw) },
      });
      show(rec, draw);
    };
    draw();
  }
  const dotKey = rec => `<span class="cup-dot is-blue"></span>${esc(team(rec, 'blue').name)} won the hole. <span class="cup-dot is-red"></span>${esc(team(rec, 'red').name)} won it. <span class="cup-dot is-half"></span>Halved.`;
  function tapMatch(rec, id) {
    const r = currentRound(rec.live.t), here = rec.rounds[slotOf(rec, r.n, id)];
    if (here?.roundId && !here.lost) { if (here.done) T.fix(rec, r.n); else T.carryOn(rec, r.n); return; }
    if (!r.course) { say('The course has not been picked yet'); return; }
    T.startPage(rec, id);
  }
  // A walkover, a conceded match, or any other point the organiser decides
  function award(rec, n, id, back) {
    const g = rec.live.t.rounds.find(r => r.n === n).groups.find(x => x.id === id), now = g.award?.to;
    const pick = to => {
      const note = $('ca-note').value.trim(); closeSheet();
      run(null, '', async () => { await change(rec, live => ({ rounds: live.t.rounds.map(r => (r.n !== n ? r : { ...r, groups: r.groups.map(x => { if (x.id !== id) return x; const { award: _a, ...rest } = x; return to ? { ...rest, award: { to, note } } : rest; }) })) })); say(to ? 'Point awarded' : 'Award taken away'); back(); });
    };
    sheet({
      title: `Award match ${no(g)}`, text: 'Use this for a walkover or a conceded match. It replaces any scores.',
      html: `<label class="su-field"><span>Reason, shown to everyone</span><input id="ca-note" type="text" maxlength="80" autocomplete="off" placeholder="Walkover, conceded, injury" value="${esc(g.award?.note ?? '')}"></label>
        <div class="cup-names">${TEAMS.map(k => `<button type="button" class="is-${k}" data-t="${k}"><b>${esc(team(rec, k).name)}</b><small>${now === k ? 'Has the point now' : 'Gets the point'}</small></button>`).join('')}</div>`,
      buttons: [{ label: 'Half each', stay: true, run: () => pick('half') }, ...(now ? [{ label: 'Take the award away', danger: true, stay: true, run: () => pick(null) }] : []), { label: 'Cancel', quiet: true }],
      wire: el => el.querySelectorAll('[data-t]').forEach(b => b.addEventListener('click', () => pick(b.dataset.t))),
    });
  }

  // ================================================================
  // THE HOME PAGE: overall score, what to do now, and every round
  // ================================================================
  function home(rec) {
    if (isHidden(rec)) { T.pastPage(rec); return; }
    if (rec.gone) { T.downPage(rec); return; }
    show(rec, () => home(T.all.get(rec.code)));
    const { t, players } = rec.live, r = currentRound(t), org = isOrg(rec), mineCap = capOf(rec);
    if (t.status === 'finished') { T.finalPage(rec); return; }
    const squad = isSquad(rec), sees = rec.live.view?.sees ?? null, two = dualOn(rec), mine = !r ? null : two ? dual.myGroup(rec, r) : groupOf(r, rec.me), here = r ? rec.rounds[r.n] : null, st = mine ? groupStates(rec.live, r.n).find(g => g.id === mine.id) : null, side = teamOf(t, rec.me), name = firstNames(players);
    const live = r?.groups.some(g => matchState(rec.live, r, g).state === 'live'), placed = new Set(TEAMS.flatMap(k => t.cup.teams[k].players)), loose = players.filter(p => !placed.has(p.id) && !t.cup.out.includes(p.id));
    const btn = (a, text, v = '', cls = 'su-next') => `<button type="button" class="${cls}" data-a="${a}"${v ? ` data-v="${v}"` : ''}>${text}</button>`, second = (a, text, v) => btn(a, text, v, 'su-second tn-wide');
    let act = '';
    if (r && !r.groups.length) {
      const n = matchCount(t, r);
      if (!n) act = `<p>There are not enough players for a match yet.</p>${org ? btn('teams', 'Teams and captains') : ''}`;
      else {
        act = `<div class="cup-in">${TEAMS.map(k => `<span class="is-${k}"><b>${esc(team(rec, k).name)}</b><small>${isIn(rec, r, k) ? 'Pairings in' : 'Waiting'}</small></span>`).join('')}</div>`;
        if (bothIn(rec, r)) act += '<p>Both teams are in. The pairings will show here in a moment.</p>';
        else {
          if (mineCap) act += isIn(rec, r, mineCap) ? `<p>Your pairings are locked in. Nobody can see them until ${esc(team(rec, other(mineCap)).name)} are in too.</p>${second('pick', 'See my pairings', mineCap)}` : `<p>You are ${rec.cap.asst ? 'an assistant ' : ''}captain of ${esc(team(rec, mineCap).name)}. Pick ${matches(n)} without seeing the other team’s.</p>${btn('pick', cupGame(r.game).size === 1 ? 'Pick your order' : 'Pick your pairings', mineCap)}`;
          else if (!org) act += '<p>The captains are picking. Everyone sees the pairings at the same moment.</p>';
          if (org) { const wait = TEAMS.filter(k => k !== mineCap && !isIn(rec, r, k)); if (wait.length) act += `<p>Waiting for ${esc(list(wait.map(k => `${team(rec, k).name}${team(rec, k).captain ? ` (${team(rec, k).captain.name})` : ''}`)))}.</p>${second('captains', 'Captains and pairings')}`; }
        }
      }
    } else if (r) {
      if (T.allIn(rec, r.n)) act = `<p>Every match is in.${ready(rec, r) ? '' : ` Waiting for the organiser${isClub(t) ? ' or a captain' : ''} to approve the results.`}</p>`;
      else if (!r.course) act = org ? btn('rounds', 'Pick the course') : '<p>The organiser has not picked the course yet.</p>';
      else if (here?.roundId && !here.lost && !here.done) act = btn('carry', `Carry on scoring ${slotsOf(rec, r.n).length > 1 ? `group ${teeGroupNo(r, here.group)}` : `match ${here.group.slice(1)}`}`);
      else if (mine) {
        const plays = mine.players.includes(rec.me), with_ = !plays ? [] : sideIds(mine, side).filter(i => i !== rec.me).map(name), v = plays ? sideIds(mine, other(side)).map(name) : [];
        act = two ? `<p>${plays ? `You play match ${no(mine)}${with_.length ? ` with ${esc(list(with_))}` : ''}, against ${esc(list(v))}.` : `You are a scorer for match ${no(mine)}.`}</p>${T.dualAct(rec, r, mine)}${second('one', `Match ${no(mine)}, its scorers and holes`, mine.id)}` : `<p>You play match ${no(mine)}${with_.length ? ` with ${esc(list(with_))}` : ''}, against ${esc(list(v))}.</p>${st.state === 'in' ? '<p>The result is in.</p>' : st.scorer ? `<p>${esc(st.scorer)} is scoring it.</p>${second('match', 'Score it on this phone instead', mine.id)}` : btn('start', T.mateFor(rec, r, mine.id) ? `Start scoring group ${teeGroupNo(r, mine.id)}` : `Start scoring match ${no(mine)}`, mine.id)}`;
      } else act = `<p>${side ? 'You are not playing in this round. ' : ''}Tap a match on the board to follow or score it.</p>`;
      act += second('session', 'Session board', String(r.n));
    }
    page({
      key: `home-${rec.code}`, title: t.name, nav: true, back: ctx.hub, pill: live ? 'LIVE' : '',
      meta: T.seenText(rec) || `${cupKind(t)}${r ? `, round ${r.n} of ${t.rounds.length}` : ''}`,
      // A Club Match is mostly one round, so its matches are on the first page
      body: `${readyHtml(rec, r)}${isClub(t) && r?.groups.length ? `<div class="club-board">${sky(rec, r).replaceAll('data-a="match"', 'data-a="one"')}</div>` : `<div class="sky is-top">${boardTop(rec)}${cupScore(rec.live).live ? `<div class="sky-foot is-mid"><span><small>AS IT STANDS ${standsLine(rec)}</small></span></div>` : ''}${club.sponsorLine(rec)}</div>`}${r?.groups.length ? hiddenNote(rec, r) : ''}
        ${r ? `<div class="tn-hero on-dark">${isClub(t) ? '' : picture(courseLogoUrl(app, r.course))}<small>Round ${r.n}${r.date ? `, ${dayText(r.date)}` : ''}</small><h2>${cupGame(r.game).title}</h2><p>${r.course ? `${esc(r.course.name)} ${teeTag(app.teeOf(r.course))} ${holesText(r.holes)}` : 'Course to be picked'}</p>${act}</div>` : ''}
        ${isClub(t) && cap.liveCap(rec) ? `<div class="su-card club-tools"><b>Captain tools</b><p>Swap a player, ${rec.cap.asst ? 'update handicaps' : 'choose assistants'}, message the team.</p>${btn('captain', 'Open tools', '', act.includes('su-next') || ready(rec, r) ? 'su-second' : 'su-next')}</div>` : ''}
        ${org && loose.length ? `<div class="su-note is-amber"><b>${plural(loose.length, 'player')} without a team</b><span>${esc(list(loose.slice(0, 4).map(p => p.name)))}${loose.length > 4 ? ' and others' : ''}</span></div>` : ''}
        ${label('Rounds', `${half(cupPoints(t).total)} points in all`)}<div class="su-card">${t.rounds.map(x => sessionRow(rec, x)).join('')}</div>
        ${label('Teams')}<div class="cup-names">${TEAMS.map(k => `<div class="is-${k}">${isClub(t) ? club.crest(rec, k) : ''}<b>${esc(team(rec, k).name)}</b><small>${squad && !org && sees !== k ? 'Players show here once they are in a match' : esc(teamIds(t, k).map(name).join(', ')) || 'Nobody yet'}${squad && org ? `<br>${teamIds(t, k).length} of minimum ${t.cup.min}` : ''}${team(rec, k).captain ? `<br>${captBadge()} ${esc(team(rec, k).captain.name)}` : ''}</small></div>`).join('')}</div>
        ${cap.inbox(rec)}${cap.liveCap(rec) && !isClub(t) ? second('captain', 'Captain’s page') : ''}
        ${isClub(t) ? club.extras(rec) : ''}
        ${t.desc ? `<p class="su-lead su-gap">${esc(t.desc)}</p>` : ''}
        <div class="su-two"><button type="button" class="su-pill" data-a="share">Share code</button>${org ? '<button type="button" class="su-pill" data-a="controls">Organiser controls</button>' : '<button type="button" class="su-pill" data-a="rules">Rules</button>'}</div>
        ${!rec.me ? '<button type="button" class="tn-link" data-a="joinNow">Join as a player</button>' : ''}<button type="button" class="tn-link" data-a="leave">Remove from this device</button>`,
      on: {
        one: v => match(rec, r.n, v, () => home(rec)), captain: () => T.enterCaptain(rec), teams: () => teams(rec), captains: () => captains(rec), pick: v => { T.mark(); pick(rec, v, 'captain'); }, approve: () => T.closePage(rec, () => home(T.all.get(rec.code) ?? rec)), rounds: () => rounds(rec), carry: () => T.carryOn(rec, r.n), start: v => T.startPage(rec, v), match: v => T.startPage(rec, v),
        session: v => session(rec, Number(v)), share: () => T.published(rec.code), controls: () => controls(rec), rules: () => openRules(rulesOf(t)), joinNow: () => T.check(rec), leave: () => T.leave(rec), league: () => T.openLeague(rec.live.league.code), ...club.extrasOn(rec, () => home(T.all.get(rec.code) ?? rec)),
      },
    });
  }

  // ================================================================
  // PICKING. as = 'captain', or 'organiser' when picking for a captain who can't
  // ================================================================
  function pick(rec, k, as) {
    const n = pickRound(rec.live)?.n;
    if (!n || !canPick(rec, k)) { home(rec); return; }
    const draft = () => ((rec.picks ??= {})[n] ??= {})[k] ??= { ids: [], sent: false, turn: 0 };
    let sending = false, lineup = null, now = null, ask = null;   // ask opens the lock-in question for the latest drawing
    const back = () => (as === 'captain' ? base(rec) : captains(rec));
    const draw = () => {
      rec = T.all.get(rec.code) ?? rec;
      const { t, players } = rec.live, r = t.rounds.find(x => x.n === n);
      ask = null;
      if (r.groups.length || roundClosed(r)) { session(rec, n); return; }
      const theirs = isIn(rec, r, other(k));   // whether the other team were in when this was drawn
      show(rec, () => { const now = T.all.get(rec.code)?.live.t.rounds.find(x => x.n === n); if (now?.groups.length) session(rec, n); else if (now && !sending && (!lineup || lineup.idle()) && isIn(T.all.get(rec.code), now, other(k)) !== theirs) draw(); });
      const g = cupGame(r.game), solo = g.size === 1, own = teamIds(t, k), want = need(t, r), byId = new Map(players.map(p => [p.id, p])), name = firstNames(players), d = draft(), x = team(rec, k), them = team(rec, other(k)), done = isIn(rec, r, k);
      const head = { key: `pick-${k}`, title: done ? `${x.name}, round ${n}` : solo ? 'Pick the order' : 'Pick the pairs', meta: done ? (as === 'captain' ? `You are ${rec.cap?.asst ? 'an assistant ' : ''}captain of ${x.name}` : `Organiser, picking for ${x.name}`) : `${g.title}, round ${n}, ${x.name}`, back };
      const status = `<div class="cup-in">${TEAMS.map(q => `<span class="is-${q}"><b>${esc(team(rec, q).name)}</b><small>${isIn(rec, r, q) ? 'Pairings in' : 'Waiting'}</small></span>`).join('')}</div>`;

      if (done) {
        const ids = sentHere(rec, r, k) && (as === 'captain' || d.by === 'organiser') ? d.ids : null;
        page({ ...head, body: `${status}<div class="su-note is-mint"><b>${esc(x.name)} are in</b><span>Nobody can see these until ${esc(them.name)} are in too. Then everyone sees every match at once.</span></div>
          ${ids ? `${label('Order of play')}<div class="su-card">${Array.from({ length: ids.length / g.size }, (_, i) => `${teeLine(r, i, 'ln-tee', ids.length / g.size)}<div class="su-row">${badge(i + 1, true)}<span class="su-id"><b>${esc(ids.slice(i * g.size, (i + 1) * g.size).map(name).join(' & '))}</b></span></div>`).join('')}</div>` : ''}
          <p class="su-lead su-gap">${isOrg(rec) ? 'To change them, unlock them on Captains and pairings.' : 'To change them, ask the organiser to unlock them.'}</p>` });
        return;
      }
      // Someone who has left the team since this was started is dropped
      d.ids = fitted(d.ids, want, own);
      const chosen = d.ids, left = want - chosen.filter(Boolean).length, again = left ? [] : missedTwice(t, n, k, chosen), lack = want - own.length;
      const settings = cupSettings(t, r), hcp = id => handicapFor(byId.get(id), settings, r), index = id => app.fmtIndex(byId.get(id)?.adj ?? byId.get(id)?.hcp);
      const missed = () => { const before = t.rounds.find(q => q.n === n - 1)?.groups ?? [], in_ = new Set(before.flatMap(m => m.players)); return before.length ? own.filter(id => !in_.has(id)) : []; };
      const keepDraft = () => { keep(rec); draw(); };
      now = { own, name, byId, hcp, index, missed, settings, keepDraft, size: g.size };   // as they stand at the latest drawing
      lineup ??= createLineup({
        colour: k, them: them.name, sheet, get: () => ({ slots: draft().ids, own: now.own, size: now.size }), set: ids => { draft().ids = ids; now.keepDraft(); },
        player: id => ({ name: now.byId.get(id).name, short: now.name(id), hcp: now.index(id) }), stats: p => (now.settings.pct ? pairStats(now.settings, p.map(now.hcp)) : {}), must: () => now.missed(),
      });
      const undone = Array.from({ length: want / g.size }, (_, m) => m + 1).filter(m => membersOf(chosen, g.size, m - 1).includes(null));
      const why = lack > 0 ? `${x.name} need ${plural(lack, 'more player')} for this round` : left ? (undone.length > 3 ? `${matches(undone.length)} still to fill` : `Fill match ${list(undone.map(String))} to continue`) : '';
      page({
        ...head,
        body: `${as === 'organiser' ? `<div class="su-note is-amber tn-first"><b>You are picking for ${esc(x.name)}</b><span>As organiser, in place of ${esc(x.captain?.name ?? 'a captain')}. ${esc(them.name)} can’t see it.</span></div>` : ''}
          <div class="ln-top">${TEAMS.map(q => `<span class="is-${q}"><b>${esc(team(rec, q).name)}</b><small>${q === k ? `${want - left} of ${want} placed` : isIn(rec, r, q) ? 'Pairings in' : 'Still picking'}</small></span>`).join('')}</div>
          ${lack > 0 ? `<div class="su-note is-amber"><b>${plural(lack, 'more player')} needed</b><span>${plural(want, 'player')} play this round and ${esc(x.name)} have ${own.length}.${as === 'captain' && isSquad(rec) ? ' <button type="button" class="cap-inline" data-a="recruit">Recruit players</button>' : ''}</span></div>` : ''}
          <div data-lineup></div>
          ${again.length ? `<div class="su-note is-amber"><b>${esc(list(again.map(name)))} would sit out two rounds running</b><span>You can still send these.</span></div>` : ''}<p class="su-err" id="cp-err"></p>`,
        foot: footer(sending ? 'Sending…' : `Lock in ${esc(x.name)}`, { why, note: 'You can’t change them after this' }),
        on: {
          recruit: () => base(rec),
          next: async (_, b) => {
            // The other captain may have locked theirs since this phone last heard. With no signal, go by what is known.
            b.disabled = true; b.textContent = 'Checking…';
            await Promise.race([T.refresh(rec.code).catch(() => {}), new Promise(done => setTimeout(done, 2500))]);
            if (T.shownKey() !== `pick-${k}`) return;
            draw(); ask?.();   // nothing to ask if that showed the pairings are in, revealed or no longer complete
          },
        },
        wire: el => lineup.mount(el.querySelector('[data-lineup]')),
      });
      ask = why ? null : () => {
        sheet({ title: `Lock in ${x.name}?`, text: theirs ? `${them.name} are already in — locking will reveal both pairings.` : `Nobody sees them until ${them.name} are in.`, buttons: [{ label: 'Lock them in', main: true, run: send }, { label: 'Keep picking', quiet: true }] });
        // Pages wait while a question is open, so this one looks for the other team itself
        const box = $('setup-sheet'), asked = box.firstElementChild, open = () => asked.isConnected && box.classList.contains('open');
        let asked_ = Date.now();
        const look = setInterval(async () => {
          if (!open()) { clearInterval(look); return; }
          if (document.visibilityState !== 'visible') return;
          if (!T.told(rec.code) && Date.now() - asked_ > 3900) { asked_ = Date.now(); await T.refresh(rec.code).catch(() => {}); }
          const got = T.all.get(rec.code) ?? rec;
          if (!open() || (isIn(got, r, other(k)) === theirs && !isIn(got, r, k))) return;
          clearInterval(look); T.closeSheet(); draw(); ask?.();
        }, 1000);
      };
      async function send() {
        const btn = document.querySelector('#screen-tourn .su-next'), ids = chosen.slice();
        sending = true; if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
        try {
          const got = await api(`/${rec.code}/pick/${n}/${k}`, 'PUT', { ids, turn: turnOf(r, k), ...(as === 'captain' ? { key: rec.cap.key } : {}) }, as === 'organiser' ? rec.secret : null, { rec });
          rec.picks[n][k] = { ids, sent: true, turn: got.turn, by: as }; sending = false; await keep(rec);
          await T.refresh(rec.code).catch(() => {});
          draw();
        } catch (e) {
          sending = false;
          if (e.code === 'revealed' || e.code === 'locked') { await T.refresh(rec.code).catch(() => {}); if (as === 'captain') await syncCaptain(rec); draw(); say(e.message); return; }
          if (e.code === 'bad_pick') await T.refresh(rec.code).catch(() => {});
          draw(); const at = $('cp-err'); if (at) at.textContent = e.code === 'offline' ? 'No connection, so nothing was sent. Your picks are kept on this phone.' : e.message;
        }
      }
    };
    draw();
    // Checked with the server once per visit. Only redrawn if that changed something, so a tap or a drag is never lost.
    if (as === 'captain') {
      const was = JSON.stringify(rec.picks?.[n]?.[k] ?? null);
      syncCaptain(rec).then(() => {
        const now = T.all.get(rec.code) ?? rec;
        if (T.shownKey() !== `pick-${k}`) return;
        if (!capOf(now)) home(now); else if (JSON.stringify(now.picks?.[n]?.[k] ?? null) !== was) draw();
      }).catch(() => {});
    }
  }
  // ================================================================
  // THE REVEAL: a pop-up for everyone, and a Home card until it is seen
  // ================================================================
  function seen(rec, n) { if (rec.seenPairs?.[n]) return; (rec.seenPairs ??= {})[n] = true; keep(rec); if (pop?.code === rec.code && pop.n === n) closePop(); }
  const unseen = rec => { const r = currentRound(rec.live.t); return r?.groups.length && !rec.seenPairs?.[r.n] ? r : null; };
  let pop = null;
  function closePop() { pop?.el.remove(); pop = null; }
  // Called with each fresh copy, when no other pop-up is open. True when this one is showing.
  function notice(rec) {
    if (pop) return true;
    const r = rec.live.t.status === 'finished' ? null : unseen(rec);
    if (!r) return false;
    if (r.groups.some(g => matchState(rec.live, r, g).state !== 'waiting')) { (rec.seenPairs ??= {})[r.n] = true; keep(rec); return false; }
    const el = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'su-shade app-ask tn-pop open' })), names = firstNames(rec.live.players);
    pop = { code: rec.code, n: r.n, el };
    el.style.cssText = styleOf(rec.live.t.cup);
    el.innerHTML = `<div class="sheet su-sheet" role="alertdialog" aria-modal="true" aria-label="The pairings are out" tabindex="-1"><small class="tn-pop-in">${esc(rec.live.t.name)}, round ${r.n} of ${rec.live.t.rounds.length}</small><h2>The pairings are out</h2>
      <div class="cup-reveal"><div class="is-head"><b class="is-blue">${esc(team(rec, 'blue').name)}</b><i>${cupGame(r.game).title}</i><b class="is-red">${esc(team(rec, 'red').name)}</b></div>${r.groups.map((g, i) => `${teeLine(r, i, 'is-tee')}<div><b>${esc(sideIds(g, 'blue').map(names).join(' & '))}</b><i>${no(g)}</i><b>${esc(sideIds(g, 'red').map(names).join(' & '))}</b></div>`).join('')}</div>
      <button type="button" data-i="0" class="su-next">See the board</button><button type="button" data-i="1" class="su-second">Later</button></div>`;
    el.onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; closePop(); if (b.dataset.i === '0') session(T.all.get(rec.code) ?? rec, r.n); else { later.add(`${rec.code}:${r.n}`); T.repaintHome(); } };
    el.firstElementChild.focus({ preventScroll: true });
    return true;
  }
  const later = new Set();   // put off on this visit: the Home card still says it
  const wantsPop = rec => { const r = unseen(rec); return !!r && !later.has(`${rec.code}:${r.n}`); };

  // The line on the app's Home screen
  function homeItem(rec) {
    const { t } = rec.live, r = currentRound(t), mineCap = capOf(rec), fresh = unseen(rec);
    if (!r) return null;
    if (fresh) return { a: 'pairs', sub: `Round ${r.n}, ${cupGame(r.game).title}: the pairings are out`, tag: 'See them', first: true };
    if (r.groups.length && shut(rec, r)) return { a: 'board', sub: `Round ${r.n}: scores show once it is closed` };
    if (r.groups.length) { const live = cupScore(rec.live, r.n).live; return { a: 'board', sub: live || cupScore(rec.live).done ? `Round ${r.n}. ${live ? 'As it stands' : 'Score'}: ${standsLine(rec)}` : `Round ${r.n}: ${matches(r.groups.length)} to play`, tag: live ? 'LIVE' : null, raw: true }; }
    if (!matchCount(t, r)) return null;
    if (bothIn(rec, r)) return { a: 'open', sub: `Round ${r.n}: both teams are in` };
    const k = mineCap, ready = k && (!isSquad(rec) || teamIds(t, k).length >= need(t, r));
    if (rec.joinNew && !k && rec.live.view?.sees) return { a: 'open', sub: `You’re in ${team(rec, rec.live.view.sees).name}`, tag: 'New', first: true };
    if (k && !ready) return { a: 'capt', sub: `${team(rec, k).name}: ${teamIds(t, k).length} of minimum ${t.cup.min} players recruited`, tag: 'Recruit', first: true };
    if (k && !isIn(rec, r, k)) return { a: 'pick', sub: `Round ${r.n}: ${team(rec, k).name} are waiting for your ${cupGame(r.game).size === 1 ? 'order' : 'pairings'}`, tag: 'Pick now', first: true };
    const wait = TEAMS.filter(k => !isIn(rec, r, k)).map(k => team(rec, k).name);
    if (isOrg(rec)) return { a: 'open', sub: `Round ${r.n}: waiting for ${list(wait)} to pick`, tag: wait.length === 1 ? 'Waiting' : null, kind: 'amber' };
    return { a: 'open', sub: `Round ${r.n}: waiting for ${list(wait)} to pick` };
  }

  // ================================================================
  // ORGANISER CONTROLS
  // ================================================================
  function controls(rec) {
    show(rec, () => controls(T.all.get(rec.code)));
    const { t } = rec.live, r = currentRound(t), st = groupStates(rec.live, r.n), begun = T.roundStarted(rec.live, r), names = firstNames(rec.live.players);
    page({
      key: `ctl-${rec.code}`, title: 'Organiser controls', meta: t.name, back: () => home(rec),
      body: `${label(`Round ${r.n}, ${cupGame(r.game).title}`, begun ? 'In progress' : r.groups.length ? 'Pairings out' : 'Picking')}
        <div class="su-card">${st.map(g => { const m = matchState(rec.live, r, g); return `<button type="button" class="su-row" data-a="match" data-v="${g.id}">${badge(no(g))}<span class="su-id"><b>${esc(sideIds(g, 'blue').map(names).join(' & '))} v ${esc(sideIds(g, 'red').map(names).join(' & '))}</b><small>${m.state === 'waiting' ? 'Not started' : `${standText(rec, m)}${m.state === 'live' ? `, through ${m.thru}` : ''}`}${g.scorer && g.state !== 'in' ? `. ${esc(g.scorer)} scoring` : ''}</small></span>${m.unsure.length ? tag('Provisional', 'amber') : g.state === 'in' ? tag(g.award ? 'Awarded' : 'In') : m.state === 'final' ? tag('Not sent', 'amber') : chevron}</button>`; }).join('')}
          ${!r.groups.length ? menuRow('captains', 'Captains and pairings', TEAMS.map(k => `${esc(team(rec, k).name)}: ${isIn(rec, r, k) ? 'in' : 'waiting'}`).join('. ')) : ''}
          ${begun ? `<button type="button" class="tn-dark tn-in" data-a="close">${T.allIn(rec, r.n) ? 'Approve' : 'Close'} round ${r.n}</button>` : ''}</div>
        ${r.groups.length && !begun ? '<button type="button" class="tn-link" data-a="again">Have both captains pick again</button>' : ''}
        ${label('Teams')}<div class="su-card">${menuRow('teams', 'Teams and captains', 'Move or withdraw players, change a captain')}${isSquad(rec) ? menuRow('squads', 'Recruiting and team size', `${t.cup.locked ? 'Closed' : 'Open'}. Minimum ${plural(t.cup.min, 'player')}`) : ''}${r.groups.length ? menuRow('captains', isSquad(rec) ? 'Captains' : 'Captain links', isSquad(rec) ? 'Send an invite, or change a captain' : 'Send a captain their private link') : ''}${menuRow('late', 'Add players', 'Then put them in a team')}
          ${menuRow('hcps', 'Change a handicap', begun ? 'Between rounds only' : `For round ${r.n} on`)}</div>
        ${isClub(t) ? `${label('Club Match')}<div class="su-card">${club.orgTools(rec)}</div>` : ''}
        ${label(isClub(t) ? 'Match' : 'Tournament')}<div class="su-card">${menuRow('details', 'Details and options', `Name, dates, allowance. Dual-scorer check ${dualOn(rec) ? 'on' : 'off'}`)}${menuRow('rounds', 'Rounds and formats', 'Until pairings are picked')}${menuRow('code', 'Code and invite link', rec.code)}${menuRow('second', 'Second organiser', 'Send them a private link')}</div>
        <button type="button" class="tn-red" data-a="finish">Finish tournament early</button>
        <button type="button" class="tn-red" data-a="wipe">Delete for everyone</button>`,
      on: {
        ...(isClub(t) ? club.orgOn(rec, () => controls(T.all.get(rec.code) ?? rec)) : {}),
        match: v => match(rec, r.n, v, () => controls(rec)), captains: () => captains(rec), squads: () => squads(rec), close: () => T.closePage(rec), teams: () => teams(rec), late: () => late(rec), details: () => details(rec), rounds: () => rounds(rec), code: () => T.published(rec.code), second: () => T.secondOrganiser(rec), finish: () => T.finishEarly(rec), wipe: () => T.wipe(rec),
        hcps: () => { if (begun) say(`Wait until round ${r.n} is closed`); else T.handicaps(rec); },
        again: () => sheet({ title: 'Pick this round again?', text: 'Everyone has seen these pairings. They are thrown away, and both captains have to pick again.', buttons: [{ label: 'Pick again', danger: true, run: () => unlock(rec, r.n, 'all', () => captains(rec)) }, { label: 'Keep them', main: true }] }),
      },
    });
    if (Date.now() - rec.seenAt > 5000) T.refresh(rec.code).then(() => { if (T.shownKey() === `ctl-${rec.code}`) controls(T.all.get(rec.code)); }).catch(() => {});
  }
  function unlock(rec, n, which, done) {
    return run(null, '', async () => {
      T.take(rec, await api(`/${rec.code}/pick/${n}/${which}`, 'DELETE', {}, rec.secret));
      TEAMS.forEach(k => { const p = rec.picks?.[n]?.[k]; if (p && (which === k || which === 'all')) p.sent = false; });
      if (rec.seenPairs) delete rec.seenPairs[n];
      await keep(rec); say(which === 'all' ? 'Both captains can pick again' : `${team(rec, which).name} unlocked`); done();
    });
  }
  // The fewest players in a team, and whether captains can still recruit
  function squads(rec) {
    const { t } = rec.live, d = { min: t.cup.min, locked: !!t.cup.locked }, r = pickRound(rec.live), some = r && TEAMS.some(k => isIn(rec, r, k));
    const draw = () => {
      show(rec, () => {});
      page({
        key: 'squads', title: 'Recruiting and team size', meta: t.name, back: () => controls(rec),
        body: `${label('Captains can recruit')}${seg('locked', [['open', 'Open'], ['closed', 'Closed']], d.locked ? 'closed' : 'open')}<p class="su-lead su-gap">${d.locked ? 'Captains can’t add anyone, and team invites stop working. You still can.' : 'Captains can add players at any time, also between rounds.'}</p>
          ${label('Minimum team size')}${sizeCard(d.min)}${some && d.min !== t.cup.min ? '<div class="su-note is-amber"><b>Pairings are already in</b><span>A new size changes the number of matches, so that captain has to pick again.</span></div>' : ''}
          ${label('Points')}${pointsCard({ ...t, cup: { ...t.cup, min: d.min } })}`,
        foot: footer('Save changes', { why: d.min === t.cup.min && d.locked === !!t.cup.locked ? 'Nothing changed yet' : '' }), segs: { locked: v => { d.locked = v === 'closed'; draw(); } },
        on: { size: v => { d.min = sizeStep(d.min, Number(v)); draw(); }, next: (_, b) => run(b, 'Saving…', async () => { await change(rec, live => ({ cup: { ...live.t.cup, ...d } })); say('Saved'); controls(rec); }) },
      });
    };
    draw();
  }
  // Choosing a captain straight away, from the captains' page
  function newCaptain(rec, k) {
    const { t, players } = rec.live, had = t.cup.teams[k].captain;
    pickCaptain(ctx, { cup: t.cup, k, players, done: c => run(null, '', async () => {
      await change(rec, () => ({ captains: { [k]: { id: c.id, name: c.name, hcp: c.hcp, cid: c.cid } } }));
      if (rec.cap?.team === k) rec.cap = null;
      if (c.me || (c.id && c.id === rec.me)) { rec.me ??= c.id; await beCaptain(rec, k); rec.capNew = true; }
      await keep(rec); say(had ? `${c.name} is captain now` : 'Captain chosen'); captains(rec);
    }) });
  }
  // Who is in, links, unlocking, and picking for a captain
  function captains(rec, { fresh = false } = {}) {
    show(rec, () => captains(T.all.get(rec.code)));
    const { t } = rec.live, r = pickRound(rec.live);
    page({
      key: `caps-${rec.code}`, title: fresh ? 'Tell the captains' : 'Captains and pairings', meta: fresh ? `${t.name} is published` : r ? `Round ${r.n}, ${cupGame(r.game).title}, ${matches(matchCount(t, r))}` : t.name, back: () => (fresh ? home(rec) : controls(rec)),
      body: `${TEAMS.map(k => {
        if (isSquad(rec)) return squadCaptain(rec, k, r);
        const x = team(rec, k), here = capOf(rec) === k, done = r && isIn(rec, r, k);
        return `<div class="su-card cup-captain is-${k}"><div class="su-row"><span class="su-id"><b>${esc(x.name)}</b><small>${x.captain ? `${captBadge()} ${esc(x.captain.name)}${here ? ', on this phone' : ''}` : 'No captain yet'}</small></span>${r ? tag(done ? 'Pairings in' : 'Waiting', done ? '' : 'amber') : ''}</div>
          <div class="tn-bar">${here && r && !done ? `<button type="button" class="su-pill is-dark" data-a="mine" data-v="${k}">Pick as captain</button>` : ''}${!here ? `<button type="button" class="su-pill is-dark" data-a="link" data-v="${k}">Send captain link</button>` : ''}
            ${r && !done && !here ? `<button type="button" class="su-pill" data-a="for" data-v="${k}">Pick for them</button>` : ''}${done ? `<button type="button" class="su-pill" data-a="unlock" data-v="${k}">Unlock</button>` : ''}${!here ? `<button type="button" class="su-pill" data-a="me" data-v="${k}">I’m this captain</button>` : ''}</div></div>`;
      }).join('')}
        <p class="su-lead su-gap">${isSquad(rec) ? 'You can see who is in, but not what they picked. A captain’s invite works once.' : 'You can see who is in, but not what they picked. Each link is private: whoever opens it can pick for that team.'}</p>`,
      ...(fresh ? { foot: footer('Go to tournament') } : {}),
      on: {
        next: () => home(rec), invite: k => cap.captainInvite(rec, k, () => captains(rec, { fresh })), team: k => cap.teamInvite(rec, k, () => captains(rec, { fresh })), change: k => newCaptain(rec, k),
        mine: k => pick(rec, k, 'captain'), for: k => pick(rec, k, 'organiser'), link: k => sendLink(rec, k),
        unlock: k => sheet({ title: `Unlock ${team(rec, k).name}?`, text: 'Their pairings are cleared on the server and their captain has to send them again.', buttons: [{ label: 'Unlock', danger: true, run: () => unlock(rec, r.n, k, () => captains(rec)) }, { label: 'Leave them', main: true }] }),
        me: k => { const go = async () => { await beCaptain(rec, k); captains(rec); }; if (capOf(rec) && !rec.cap.asst) sheet({ title: `Captain ${team(rec, k).name} instead?`, text: `This phone is captain of ${team(rec, capOf(rec)).name} now. It can only be one.`, buttons: [{ label: `Captain ${team(rec, k).name}`, main: true, run: go }, { label: 'Cancel', quiet: true }] }); else go(); },
      },
    });
  }
  const keyFor = (rec, k) => captainKey(rec.secret, k, team(rec, k).turn ?? 0, T.sha256);
  // One captain on the organiser's page, when captains recruit
  function squadCaptain(rec, k, r) {
    const t = rec.live.t, x = team(rec, k), c = x.captain, here = capOf(rec) === k, done = r && isIn(rec, r, k), n = teamIds(t, k).length, pill = (a, text, dark) => `<button type="button" class="su-pill${dark ? ' is-dark' : ''}" data-a="${a}" data-v="${k}">${text}</button>`;
    return `<div class="su-card cup-captain is-${k}"><div class="su-row"><span class="su-id"><b>${esc(x.name)}</b><small>${c ? `${captBadge()} ${esc(c.name)}${here ? ', on this phone' : c.here ? '' : c.told ? ', told in their app' : ', not opened their invite yet'}` : 'No captain yet'}<br>${n} of minimum ${t.cup.min} players</small></span>${r ? tag(done ? 'Pairings in' : 'Waiting', done ? '' : 'amber') : ''}</div>
      <div class="tn-bar">${!c ? pill('change', 'Choose a captain', true) : here ? (r && !done ? pill('mine', 'Pick as captain', true) : '') : c.here ? '' : pill('invite', 'Send captain’s invite', !c.told)}
        ${t.cup.locked ? '' : pill('team', 'Team invite')}${r && !done && !here ? pill('for', 'Pick for them') : ''}${done ? pill('unlock', 'Unlock') : ''}${c ? pill('change', 'Change captain') : ''}</div></div>`;
  }
  async function beCaptain(rec, k) {
    if (isSquad(rec)) { const got = await api(`/${rec.code}/seat`, 'POST', { team: k, id: rec.me }, rec.secret, { rec, account: true }); rec.cap = got.captain; if (got.player) { rec.me = got.player.id; rec.seat = got.player.key; } } else rec.cap = { team: k, key: await keyFor(rec, k) };
    await keep(rec);
  }
  async function sendLink(rec, k) {
    const x = team(rec, k), url = `${app.siteUrl}?t=${rec.code}#cap=${await keyFor(rec, k)}`;
    share({ title: rec.name, text: `You are captain of ${x.name} in ${rec.name}. Open this to pick your pairings. Keep the link to yourself.`, url });
  }
  // The key hashes the server checks captains against
  const hashes = async (secret, cup) => Object.fromEntries(await Promise.all(TEAMS.map(async k => [k, await T.sha256(await captainKey(secret, k, cup.teams[k].turn ?? 0, T.sha256))])));

  // How a new Ryder Cup goes to the server: who is in which team and who the captains are, apart from the rest
  const asSent = t => ({
    ...t, players: t.players.map(({ id, name, hcp, cid, cdh }) => ({ id, name, hcp, ...(cid ? { cid } : {}), ...(isClub(t) && cdh ? { cdh } : {}) })),
    cup: { min: t.cup.min, locked: false, ...(isClub(t) ? { club: true, sponsor: t.cup.sponsor } : {}), teams: Object.fromEntries(TEAMS.map(k => { const { name, short, colour } = t.cup.teams[k]; return [k, { name, short, ...(isClub(t) ? { colour } : {}) }]; })) },
    seats: Object.fromEntries(TEAMS.flatMap(k => t.cup.teams[k].players.map(id => [id, { team: k }]))),
    captains: Object.fromEntries(TEAMS.map(k => { const c = t.cup.teams[k].captain, p = c && t.players.find(x => x.id === c.id); return [k, c && { id: c.id, name: c.name, hcp: p?.hcp, cid: c.cid ?? p?.cid }]; })),
  });
  function teams(rec) {
    const { t } = rec.live, cup = JSON.parse(JSON.stringify(t.cup)), st = { picked: null }, was = JSON.stringify(cup);
    const played = new Set(t.rounds.flatMap(r => r.groups.flatMap(g => g.players)));
    let removed = [];
    const draw = () => {
      show(rec, () => {});
      const players = rec.live.players.filter(p => !removed.includes(p.id));
      const part = teamsPart(ctx, st, draw, { cup, players, fixed: id => played.has(id), ...(isSquad(rec) ? { choose: k => { if (JSON.stringify(cup) === was && !removed.length) newCaptain(rec, k); else say('Save your changes first'); } } : {}), bar: (id, { out }) => (out ? '<button type="button" class="su-pill" data-a="back2">Bring back</button>' : '<button type="button" class="su-pill" data-a="withdraw">Withdraw</button>') });
      const r = pickRound(rec.live), some = r && TEAMS.some(k => isIn(rec, r, k));
      page({
        key: 'cup-teams', title: 'Teams and captains', meta: t.name, back: () => controls(rec),
        body: `${st.picked ? '' : '<p class="su-lead">Tap a player to move, withdraw or make captain. Matches already made don’t change.</p>'}${some ? '<div class="su-note is-amber"><b>Pairings are already in</b><span>If a change means they no longer fit, that captain has to pick again.</span></div>' : ''}${part.html}`,
        foot: footer('Save teams', { why: JSON.stringify(cup) === was && !removed.length ? 'Nothing changed yet' : '' }),
        on: {
          ...part.on,
          withdraw: () => { const id = st.picked; if (played.has(id)) cup.out.push(id); else { removed.push(id); TEAMS.forEach(k => { const x = cup.teams[k]; x.players = x.players.filter(p => p !== id); if (x.captain?.id === id) x.captain = null; }); } st.picked = null; draw(); },
          back2: () => { cup.out = cup.out.filter(id => id !== st.picked); st.picked = null; draw(); },
          next: (_, b) => run(b, 'Saving…', async () => {
            if (isSquad(rec)) { await saveSquads(rec, cup, removed); say('Teams saved'); controls(rec); return; }
            // A new captain gets a new link, and the old one stops working
            TEAMS.forEach(k => { const a = t.cup.teams[k].captain, c = cup.teams[k].captain; if (a && (a.id !== c?.id || a.name !== c?.name)) cup.teams[k].turn = (cup.teams[k].turn ?? 0) + 1; });
            const h = await hashes(rec.secret, cup);
            await change(rec, live => ({ cup: { ...cup, hashes: h }, ...(removed.length ? { players: live.players.filter(p => !removed.includes(p.id)), removed } : {}) }));
            if (rec.cap) { const k = rec.cap.team; if (cup.teams[k].turn !== t.cup.teams[k].turn) rec.cap = null; }
            const me = TEAMS.find(k => rec.me && cup.teams[k].captain?.id === rec.me);
            if (me) await beCaptain(rec, me); else await keep(rec);
            say('Teams saved'); controls(rec);
          }),
        },
      });
    };
    draw();
  }
  // Only what was changed here is sent, so players recruited in the meantime are not disturbed
  async function saveSquads(rec, cup, removed) {
    const { t } = rec.live, at = (c, id) => TEAMS.find(k => c.teams[k].players.includes(id)) ?? null, seats = {}, captains = {};
    rec.live.players.forEach(({ id }) => { const s = {}; if (at(cup, id) !== at(t.cup, id)) s.team = at(cup, id); if (cup.out.includes(id) !== t.cup.out.includes(id)) s.out = cup.out.includes(id); if (Object.keys(s).length) seats[id] = s; });
    TEAMS.forEach(k => { const a = t.cup.teams[k].captain, c = cup.teams[k].captain; if ((a?.id ?? null) !== (c?.id ?? null) || a?.name !== c?.name) captains[k] = c && { id: c.id, name: c.name }; });
    await change(rec, live => ({ seats, removed, captains, cup: { ...live.t.cup, teams: Object.fromEntries(TEAMS.map(k => [k, { ...live.t.cup.teams[k], name: cup.teams[k].name, short: cup.teams[k].short }])) } }));
    if (rec.cap && rec.cap.team in captains) rec.cap = null;
    const me = TEAMS.find(k => captains[k] && rec.me && captains[k].id === rec.me);
    if (me) await beCaptain(rec, me); else await keep(rec);
  }
  function late(rec) {
    addPage(ctx, { title: 'Add players', taken: () => rec.live.players.map(p => p.name), back: () => controls(rec), done: more => run(null, '', async () => {
      await change(rec, live => ({ players: [...live.players, ...more.filter(p => !live.players.some(x => x.name.trim().toLowerCase() === p.name.trim().toLowerCase())).map(p => ({ id: newId(), name: p.name, hcp: p.hcp, adj: p.hcp, from: currentRound(live.t).n, ...(p.cid ? { cid: p.cid } : {}) }))] }));
      teams(rec);
    }) });
  }
  // Formats can change until a captain has picked
  function rounds(rec) {
    const { t } = rec.live, d = { same: false, rounds: t.rounds.map(r => ({ ...r })) };
    const shutIn = (live, r) => T.roundStarted(live, r) || r.groups.length > 0 || TEAMS.some(k => picksIn(live, r.n)[k]), shut = r => { const now = t.rounds.find(x => x.n === r.n); return !!now && (shutIn(rec.live, now) || TEAMS.some(k => sentHere(rec, now, k))) && !(now.groups.length && !now.course); };
    const c = { ...ctx, pickCourse: done => T.pickCourse((course, cancelled) => (cancelled ? draw() : done(course))) };
    const draw = () => {
      show(rec, () => {});
      const part = cupRounds(c, d, draw, { locked: shut });
      page({
        key: 'rounds', title: 'Rounds and formats', meta: t.name, back: () => controls(rec), body: `${part.html}${label('Points')}${pointsCard({ ...t, rounds: d.rounds })}`, foot: footer('Save changes', { why: part.why === 'Pick a course for round 1' ? '' : part.why }), segs: part.segs,
        on: { ...part.on, dropRound: () => { if (shut(d.rounds[d.rounds.length - 1])) return; part.on.dropRound(); }, next: (_, b) => run(b, 'Saving…', async () => {
          await change(rec, live => ({ rounds: d.rounds.map((r, i) => { const now = live.t.rounds[i]; return !now ? { ...r, groups: [], status: 'open' } : !shutIn(live, now) ? { ...r, groups: [], turns: now.turns, status: 'open' } : now.course ? now : { ...now, course: r.course, holes: r.holes }; }) }));
          say('Saved'); controls(rec);
        }) },
        wire: part.wire,
      });
    };
    draw();
  }
  function details(rec) {
    const { t } = rec.live, begun = t.rounds.some(r => T.roundStarted(rec.live, r)), d = { name: t.name, desc: t.desc ?? '', starts: t.starts, ends: t.ends, settings: { ...t.settings } };
    const draw = () => {
      show(rec, () => {});
      const part = cupOptions(ctx, d.settings, draw, { begun, games: t.rounds.map(r => r.game), see: isSquad(rec), club: isClub(t) });
      page({
        key: 'details', title: 'Details and options', meta: t.name, back: () => controls(rec),
        body: `<label class="su-field"><span>Tournament name</span><input data-f="name" type="text" maxlength="60" value="${esc(d.name)}"></label><label class="su-field"><span>Description, optional</span><input data-f="desc" type="text" maxlength="300" value="${esc(d.desc)}"></label>
          <div class="su-two"><label class="su-field"><span>Starts, optional</span><input data-f="starts" type="date" value="${esc(d.starts ?? '')}"></label><label class="su-field"><span>Ends, optional</span><input data-f="ends" type="date" value="${esc(d.ends ?? '')}"></label></div>
          ${begun ? `<p class="su-lead su-gap">${d.settings.pct ? `Handicaps at ${d.settings.pct}%` : 'Scratch'}. This can’t change once a match has started.</p>` : ''}${part.html}<p class="su-err" id="td-err"></p>`,
        foot: footer('Save changes'), segs: part.segs,
        on: { ...part.on, next: (_, b) => {
          if (!d.name.trim()) { $('td-err').textContent = 'Give the tournament a name.'; return; }
          run(b, 'Saving…', async () => { await change(rec, () => d); T.dualSaved(rec, d.settings); controls(rec); });
        } },
        wire: el => el.querySelectorAll('[data-f]').forEach(i => i.addEventListener('input', () => { d[i.dataset.f] = i.type === 'date' ? i.value || null : i.value; })),
      });
    };
    draw();
  }

  // ================================================================
  // THE RESULT, AND WORDS FOR THE OTHER PAGES
  // ================================================================
  function final(rec) {
    show(rec, () => final(T.all.get(rec.code)));
    const { t } = rec.live, won = cupWinner(rec.live), { score } = cupScore(rec.live);
    page({
      key: `final-${rec.code}`, title: 'Final result', meta: `${t.name}, ${plural(t.rounds.length, 'round')}`, pill: 'FINAL', back: ctx.hub,
      body: `<div class="sky is-top">${boardTop(rec)}${club.sponsorLine(rec)}</div><div class="cup-won is-${won === 'draw' ? 'half' : won}"><b>${won !== 'draw' && isClub(t) ? club.crest(rec, won) : ''}${won === 'draw' ? 'Match drawn' : `${esc(team(rec, won).name)} win`}</b><span>${half(score.blue)} – ${half(score.red)}</span></div>
        ${label('Rounds')}<div class="su-card">${t.rounds.map(x => sessionRow(rec, x)).join('')}</div>${isClub(t) ? `<button type="button" class="su-second tn-wide" data-a="files">PDF and Excel${rec.live.mail?.on ? ', or by email' : ''}</button>${club.extras(rec)}` : ''}${isClub(t) && rec.live.notes && (isOrg(rec) || cap.liveCap(rec) || rec.cap) ? '<button type="button" class="su-second tn-wide" data-a="notes">Add a key moment</button>' : ''}${isClub(t) && rec.live.log?.length ? '<button type="button" class="su-second tn-wide" data-a="log">Record of changes</button>' : ''}<button type="button" class="tn-link" data-a="leave">Remove from this device</button>${isOrg(rec) ? '<button type="button" class="tn-red" data-a="wipe">Delete for everyone</button>' : ''}`,
      foot: footer(isClub(t) ? 'Share the result picture' : 'Share result', { note: 'Saved in History for every player who joined' }),
      on: { ...club.extrasOn(rec, () => final(T.all.get(rec.code) ?? rec)), next: () => shareResult(rec), files: () => club.files(rec, isOrg(rec) ? 'org' : rec.cap ? 'captain' : null, () => final(T.all.get(rec.code) ?? rec)), session: v => session(rec, Number(v)), leave: () => T.leave(rec), wipe: () => T.wipe(rec), log: () => club.record(rec, () => final(rec)), league: () => T.openLeague(rec.live.league.code), notes: () => { const back = () => final(T.all.get(rec.code) ?? rec); if (rec.cap) club.notes(rec, rec.cap.team, 'captain', back); else club.which(rec, 'A key moment for which club?', k => club.notes(rec, k, 'org', back)); } },
    });
    // Drawn ahead, because a phone only opens its share menu straight after a tap
    if (isClub(t)) drawResult(rec).catch(() => {});
  }
  let drawnFor = null;
  function drawResult(rec) {
    const { t } = rec.live, id = JSON.stringify([rec.code, t.name, t.cup, cupScore(rec.live).score]);
    if (drawnFor?.id === id) return drawnFor.made;
    const { score } = cupScore(rec.live), won = cupWinner(rec.live), names = firstNames(rec.live.players), rounds = t.rounds.filter(r => r.groups.length), day = t.rounds[0].date ?? t.starts;
    const lines = rounds.flatMap(r => [{ head: `${rounds.length > 1 ? `Round ${r.n}, ` : ''}${cupGame(r.game).title}` }, ...r.groups.map(g => { const m = matchState(rec.live, r, g); return { home: sideIds(g, 'blue').map(names).join(' & '), away: sideIds(g, 'red').map(names).join(' & '), text: m.state === 'waiting' ? '–' : m.side || m.pts ? m.text : 'Halved', side: m.state === 'waiting' || !m.side ? null : m.side === 'blue' ? 0 : 1 }; })]);
    const made = resultPicture({ title: t.name, sub: [...new Set(rounds.map(r => r.course?.name).filter(Boolean)), day ? dayText(day) : ''].filter(Boolean).slice(-3).join(', ') || 'Club Match', word: won === 'draw' ? 'Match drawn' : won ? `${team(rec, won).name} win` : 'As it stands', clubs: TEAMS.map(k => ({ name: team(rec, k).name, colour: team(rec, k).colour ?? '#1b4fa3', url: club.crestUrl(rec, k), points: half(score[k]) })), lines, sponsor: club.sponsor(rec) });
    drawnFor = { id, made }; made.catch(() => { if (drawnFor?.made === made) drawnFor = null; });
    return made;
  }
  async function shareResult(rec) {
    if (isClub(rec.live.t)) { const img = await drawResult(rec).catch(() => null); if (img) { if (await sharePicture(img, `${rec.live.t.name}.png`, resultText(rec)) === 'saved') say('Picture saved to this device'); return; } }
    share({ title: rec.live.t.name, text: resultText(rec), url: T.linkFor(rec.code) });
  }
  function resultText(rec) {
    const { t } = rec.live, { score } = cupScore(rec.live), won = cupWinner(rec.live);
    return [`${t.name}: ${team(rec, 'blue').name} ${half(score.blue)} – ${half(score.red)} ${team(rec, 'red').name}`, won === 'draw' ? 'Match drawn' : won ? `${team(rec, won).name} win` : '', ...t.rounds.filter(r => r.groups.length).map(r => { const c = cupScore(rec.live, r.n).score; return `Round ${r.n}, ${cupGame(r.game).title}: ${half(c.blue)} – ${half(c.red)}`; }), ...(club.sponsor(rec)?.name ? [`Sponsored by ${club.sponsor(rec).name}`] : [])].filter(Boolean).join('\n');
  }
  // The bar above the scores while a match is being scored
  function forRound(rec, tourn) {
    const r = rec.live.t.rounds.find(x => x.n === tourn.round), g = r?.groups.find(x => x.id === tourn.group);
    if (!g) return { title: 'Session board', sub: 'Tap to open it' };
    const m = matchState(rec.live, r, g), text = m.state === 'waiting' ? 'Match not started' : m.pts ? `${m.side ? `${team(rec, m.side).name} ${m.state === 'final' ? 'won' : 'lead'} ${m.text}${m.how ? ` on ${m.how}` : ''}` : `Level on ${m.pts.blue}`}${m.state === 'final' ? '' : `, ${m.left} to play`}` : !m.side ? (m.state === 'final' ? 'Match halved' : `All square, ${m.left} to play`) : m.state === 'final' ? `${team(rec, m.side).name} won ${m.text.replace('UP', ' up')}` : `${team(rec, m.side).name} ${m.up} up${m.dormie ? ', dormie' : ''}, ${m.left} to play`;
    const s = cupScore(rec.live).stands;
    if (shut(rec, r)) return { title: text, sub: 'Other matches show once the round is closed', side: m.side };
    return { title: text, sub: `As it stands: ${team(rec, 'blue').short} ${half(s.blue)} – ${half(s.red)} ${team(rec, 'red').short}`, side: m.side };
  }

  // Two singles matches scored on this phone: how each stands, from the scores entered here
  function forGroup(rec, tourn, parts) {
    if (parts[0].format === 'stableford') {
      const s = cupScore(rec.live).stands, line = p => { const [a, b] = [0, 1].map(k => p.log.reduce((n, e) => n + (e.holePts?.[k] ?? 0), 0)), who = shortNames(p.names); return `M${p.tourn.group.slice(1)} ${p.log.length ? `${who[0]} ${a}–${b} ${who[1]}` : 'not started'}`; };
      return { title: parts.map(line).join(' · '), sub: rec.live.hidden ? 'Other matches show once the round is closed' : `As it stands: ${team(rec, 'blue').short} ${half(s.blue)} – ${half(s.red)} ${team(rec, 'red').short}`, side: null };
    }
    const { count } = holesOf(rec.live.t.rounds.find(x => x.n === tourn.round)), at = parts.map(p => matchRun(p.log.map(e => e.result), count)), level = at.every(m => m.thru === at[0].thru && !m.over);
    const line = (m, i) => {
      const up = Math.abs(m.up), who = shortNames(parts[i].names)[m.up > 0 ? 0 : 1], no = `M${parts[i].tourn.group.slice(1)}`, thru = level && !i ? '' : ` thru ${m.thru}`;
      if (!m.thru) return `${no} not started`;
      if (m.over) return up ? `${no} ${who} won ${m.left ? `${up}&${m.left}` : `${up}UP`}` : `${no} halved`;
      return `${no} ${up ? `${who} ${up}UP${up === m.left ? ' dormie' : ''}` : 'AS'}${thru}`;
    };
    const s = cupScore(rec.live).stands;
    return { title: at.some(m => m.thru) ? at.map(line).join(' · ') : `Matches ${parts.map(p => p.tourn.group.slice(1)).join(' and ')}, not started`, sub: rec.live.hidden ? 'Other matches show once the round is closed' : `As it stands: ${team(rec, 'blue').short} ${half(s.blue)} – ${half(s.red)} ${team(rec, 'red').short}`, side: null };
  }

  return {
    forGroup,
    top: rec => `<div class="sky is-top">${boardTop(rec)}</div>`,
    home, session, match, controls, captains, captain: cap.captain, liveCap: cap.liveCap, paintMessage: cap.paintMessage, paintButton: cap.paintButton, banners: cap.banners, final, pick, notice, wantsPop, homeItem, syncCaptain, beCaptain, asSent, forRound, unlock, tapMatch,
    popOpen: () => !!pop, clearLater: () => later.clear(), wizard: (draft, asClub) => startCupWizard(ctx, { draft, club: asClub }), pictures: club.pictures, swaps: club.swaps, sendResult: club.sendResult,
    waiting: rec => { const r = pickRound(rec.live); return !!r; },
    winner: rec => { const w = cupWinner(rec.live); return !w ? '' : w === 'draw' ? 'draw' : team(rec, w).name; },
    mySide: rec => teamOf(rec.live.t, rec.me),
    // The approve page
    closeNote() { return 'Closing now counts a match in play as it stands, and gives no point for one not started. You can also award a point.'; },
  };
}
