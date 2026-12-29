// ================================================================
// LEADERBOARD — js/ryder-setup.js
// Setting up a Ryder Cup: details, rounds and formats, players, teams, handicaps, review.
// The parts for teams, formats and handicaps are used again by the organiser controls in js/ryder.js.
// ================================================================

import { ALLOWANCES } from './formats.js?v=20261229a';
import { esc, plural, list, openRules } from './setup.js?v=20261229a';
import { teeTag } from './tee-pill.js?v=20261229a';
import { holesOf } from './standings.js?v=20261229a';
import { TEAMS, CUP_GAMES, cupGame, teamIds, matchCount, sitting, cupPoints, half, balance, averageHcp, shortOf, matches } from './cup.js?v=20261229a';
import { label, seg, footer, newId, dayText, holesText, firstNames, snapCourse, roundsPart, addPage, clearDraft } from './tourn-setup.js?v=20261229a';

const DRAFT = 'lb-tourn-draft';
export const RYDER_RULES = { id: 'ryder', title: 'Ryder Cup', rules: {
  lead: 'Two teams, one point for every match.',
  chips: ['Two teams', 'Match Play', 'Captains pick'],
  aim: 'Win more points than the other team. Every match is worth 1 point, and a halved match gives each side ½.',
  how: ['Each player is in Blue or Red. Each team has a captain, who can play or not.', 'Before each round, both captains choose their pairings in order of play without seeing the other team’s.', 'When both are in, everyone sees the matches at the same moment.', 'Each match is scored on one phone, hole by hole.'],
  scoring: ['The side that wins more holes wins the match and 1 point.', 'A match level after the last hole gives each side ½.', 'A match ends as soon as one side is further ahead than the holes left. 3&2 means three up with two to play.', 'The target is half the points on offer plus ½. If the teams finish level, the match is drawn.'],
  handicaps: 'The lowest handicap in each match plays off zero and the others get the difference, at the allowance the organiser chose. Pairs playing one ball use a pair handicap.',
  example: 'Ten players a side play five Foursomes, five Better Ball and ten Singles. That is 20 points, so 10½ wins.',
  choices: ['Foursomes, Better Ball, Greensomes, Scramble, Shamble or Singles for each round', 'Handicap allowance, or scratch'],
  note: 'If one team has more players, some sit out each round. The captain chooses who.',
} };

// ── Team names and scores, always Blue on the left ───────────────
export const dot = team => `<i class="cup-dot is-${team}" aria-hidden="true"></i>`;

/**
 * Putting players in teams: tap a player, then a team.
 * st = { picked }, cup = the draft's or tournament's cup. fixed(id) = already has a match, so can't change team.
 */
export function teamsPart(ctx, st, redraw, { cup, players, fixed = () => false, changed = () => {}, bar = null }) {
  const name = firstNames(players), byId = new Map(players.map(p => [p.id, p])), out = new Set(cup.out ?? []);
  const has = k => cup.teams[k].players.filter(id => byId.has(id) && !out.has(id)), placed = new Set(TEAMS.flatMap(k => cup.teams[k].players));
  const loose = players.filter(p => !placed.has(p.id)).map(p => p.id), gone = [...out].filter(id => byId.has(id));
  const capt = id => TEAMS.find(k => cup.teams[k].captain?.id === id);
  const chip = id => `<button type="button" class="tn-chip${st.picked === id ? ' is-on' : ''}" data-a="chip" data-v="${id}" aria-pressed="${st.picked === id}"><b>${esc(name(id))}</b> <small>${ctx.app.fmtIndex(byId.get(id).adj ?? byId.get(id).hcp)}${capt(id) ? ' · Captain' : ''}</small></button>`;
  const at = st.picked && TEAMS.find(k => cup.teams[k].players.includes(st.picked)), moving = st.picked && !fixed(st.picked) && !out.has(st.picked);
  const col = k => {
    const ids = has(k), x = cup.teams[k], avg = averageHcp(ids, players);
    return `<section class="cup-col is-${k}"><button type="button" class="cup-col-top" data-a="${moving && at !== k ? 'to' : 'team'}" data-v="${k}"><b>${esc(x.name)}</b><small>${moving && at !== k ? 'Put here' : `${plural(ids.length, 'player')}${avg == null ? '' : `, average ${ctx.app.fmtIndex(Math.round(avg * 10) / 10)}`}`}</small></button>
      <button type="button" class="cup-capt" data-a="capt" data-v="${k}">${x.captain ? `Captain: <b>${esc(x.captain.id && byId.has(x.captain.id) ? name(x.captain.id) : x.captain.name)}</b>` : '<b>Choose a captain</b>'}</button>${ids.map(chip).join('')}</section>`;
  };
  const html = `
    ${st.picked ? `<div class="su-note is-lime"><b>${esc(name(st.picked))} picked</b><span>${out.has(st.picked) ? 'Has withdrawn.' : fixed(st.picked) ? 'Has already been in a match, so stays in this team.' : 'Tap a team to put them in it.'}</span>
      <div class="tn-bar">${at && !out.has(st.picked) && capt(st.picked) !== at ? '<button type="button" class="su-pill" data-a="makeCapt">Make captain</button>' : ''}${at && moving ? '<button type="button" class="su-pill" data-a="nobody">Out of the team</button>' : ''}${bar ? bar(st.picked, { out: out.has(st.picked) }) : ''}</div></div>` : ''}
    ${loose.length ? `${label('Not in a team', st.picked ? '' : 'Tap a player, then a team')}<div class="su-card tn-group"><div class="tn-chips">${loose.map(chip).join('')}</div></div>` : ''}
    <div class="cup-cols">${TEAMS.map(col).join('')}</div>
    ${gone.length ? `${label('Withdrawn')}<div class="su-card tn-group"><div class="tn-chips">${gone.map(chip).join('')}</div></div>` : ''}`;
  const done = () => { st.picked = null; changed(); redraw(); };
  const place = (id, k) => { TEAMS.forEach(q => { const x = cup.teams[q]; x.players = x.players.filter(p => p !== id); if (q !== k && x.captain?.id === id) x.captain = null; }); if (k) cup.teams[k].players.push(id); };
  const setCaptain = (k, c) => { TEAMS.forEach(q => { if (c.id && cup.teams[q].captain?.id === c.id) cup.teams[q].captain = null; }); cup.teams[k].captain = c; };
  return {
    html,
    on: {
      chip: id => { st.picked = st.picked === id ? null : id; redraw(); },
      to: k => { place(st.picked, k); done(); },
      nobody: () => { place(st.picked, null); done(); },
      makeCapt: () => { setCaptain(at, { id: st.picked, name: byId.get(st.picked).name }); done(); },
      team: k => renameTeam(ctx, cup, k, () => { changed(); redraw(); }),
      capt: k => {
        const ids = has(k), x = cup.teams[k];
        ctx.sheet({
          title: `Captain of ${x.name}`, text: 'The captain picks the pairings for each round. They can play or not.',
          html: `${ids.length ? `<div class="su-card tn-scroll">${ids.map((id, i) => `<button type="button" class="su-row" data-i="${i}"><span class="su-id"><b>${esc(byId.get(id).name)}</b></span>${x.captain?.id === id ? '<em>Captain</em>' : ''}</button>`).join('')}</div>` : ''}
            <label class="su-field"><span>Or a captain who is not playing</span><input id="cc-name" type="text" maxlength="40" autocapitalize="words" autocomplete="off" value="${esc(x.captain && !x.captain.id ? x.captain.name : '')}"></label>`,
          buttons: [{ label: 'Use this name', main: true, stay: true, run: () => { const v = document.getElementById('cc-name').value.trim().replace(/\s+/g, ' '); if (!v) return; ctx.closeSheet(); setCaptain(k, { id: null, name: v }); done(); } }, { label: 'Cancel', quiet: true }],
          wire: el => el.querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', () => { const p = byId.get(ids[Number(b.dataset.i)]); ctx.closeSheet(); setCaptain(k, { id: p.id, name: p.name }); done(); })),
        });
      },
    },
  };
}
export function renameTeam(ctx, cup, k, done) {
  const x = cup.teams[k];
  ctx.sheet({
    title: k === 'blue' ? 'Blue team' : 'Red team',
    html: `<label class="su-field"><span>Team name</span><input id="ct-name" type="text" maxlength="24" autocapitalize="words" autocomplete="off" value="${esc(x.name)}"></label>
      <label class="su-field"><span>Short name for the board, up to 4 letters</span><input id="ct-short" type="text" maxlength="4" autocapitalize="characters" autocomplete="off" value="${esc(x.short)}"></label>`,
    buttons: [{ label: 'Save', main: true, stay: true, run: () => { const v = document.getElementById('ct-name').value.trim().replace(/\s+/g, ' '); if (!v) return; const short = document.getElementById('ct-short').value.trim().toUpperCase(); ctx.closeSheet(); x.short = short && short !== x.short ? short : v !== x.name && x.short === shortOf(x.name) ? shortOf(v) : short || shortOf(v); x.name = v; done(); } }, { label: 'Cancel', quiet: true }],
  });
}

// ── Rounds: a format on top of the course, tees, holes and date ──
export function cupRounds(ctx, d, redraw, { locked = () => false } = {}) {
  d.rounds.forEach(r => { r.game ??= 'singles'; r.turns ??= { blue: 0, red: 0 }; });
  const part = roundsPart(ctx, d, redraw, { locked, extra: (r, i) => `<button type="button" class="cup-format" data-a="format" data-v="${i}"><span><b>${cupGame(r.game).title}</b><small>${cupGame(r.game).line}</small></span><em>Change</em></button>` });
  return {
    ...part,
    on: { ...part.on, format: v => {
      const r = d.rounds[Number(v)];
      ctx.sheet({ title: `Round ${Number(v) + 1} format`, text: 'All Match Play. Every match is worth 1 point.', html: `<div class="su-card tn-scroll">${CUP_GAMES.map(g => `<button type="button" class="su-row" data-k="${g.id}"><span class="su-id"><b>${g.title}</b><small>${g.line}</small></span>${g.id === r.game ? '<em>Chosen</em>' : ''}</button>`).join('')}</div>`,
        buttons: [{ label: 'Cancel', quiet: true }], wire: el => el.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', () => { ctx.closeSheet(); r.game = b.dataset.k; ctx.saved?.(); redraw(); })) });
    } },
  };
}

// ── Handicaps ────────────────────────────────────────────────────
export function cupOptions(ctx, s, redraw) {
  const set = (k, f = x => x) => v => { s[k] = f(v); ctx.saved?.(); redraw(); };
  return {
    html: `${label('Handicap allowance')}${seg('pct', [...ALLOWANCES.map(p => [p, `${p}%`]), [0, 'Scratch']], s.pct)}
      <p class="su-lead su-gap">${s.pct ? 'The lowest handicap in each match plays off zero. The others get the difference.' : 'Nobody gets any shots.'}</p>
      ${s.pct ? `${label('Handicaps from')}${seg('basis', [['course', 'Course handicap'], ['index', 'Index']], s.basis)}
      ${label('Change handicaps between rounds')}${seg('change', [['off', 'Off'], ['hand', 'By hand']], s.change)}` : ''}`,
    segs: { pct: set('pct', Number), basis: set('basis'), change: set('change') },
  };
}

// Points on offer, in words
export function pointsCard(t) {
  const p = cupPoints(t);
  return `<div class="cup-points"><div><b>${half(p.total)}</b><small>points available</small></div><div><b>${half(p.toWin)}</b><small>points to win</small></div></div>
    <div class="su-card">${t.rounds.map((r, i) => {
      const out = TEAMS.map(k => [k, sitting(t, r, k)]).filter(([, n]) => n > 0);
      return `<div class="su-row"><span class="su-id"><b>Round ${i + 1}, ${cupGame(r.game).title}</b><small>${p.per[i] ? matches(p.per[i]) : 'Not enough players for a match'}${p.per[i] && out.length ? `. ${out.map(([k, n]) => `${n} ${esc(t.cup.teams[k].name)}`).join(' and ')} to sit out` : ''}</small></span><b class="tn-num">${p.per[i]}</b></div>`;
    }).join('')}</div>`;
}

// ================================================================
// THE SIX STEPS
// ================================================================
const STEPS = ['', 'details', 'rounds and formats', 'players', 'teams and captains', 'handicaps', 'review'];

export function startCupWizard(ctx, { draft }) {
  const { app } = ctx, d = draft, st = { picked: null };
  if (d.kind !== 'cup') {
    const first = d.rounds[0], team = (name, short) => ({ name, short, players: [], captain: null, turn: 0 });
    Object.assign(d, {
      kind: 'cup', step: 1, cup: { teams: { blue: team('Blue', 'BLU'), red: team('Red', 'RED') }, out: [] },
      settings: { game: 'ryder', pct: 100, basis: 'course', change: 'off', ties: 'share', lock: 'closed', ld: [], ntp: [], size: 4, relief: 'club1' },
      rounds: ['foursomes', 'betterball', 'singles'].map((game, i) => ({ ...first, n: i + 1, game, turns: { blue: 0, red: 0 }, date: null, groups: [] })),
    });
  }
  const save = () => { try { localStorage.setItem(DRAFT, JSON.stringify(d)); } catch {} };
  ctx.keepDraft = save;
  const wctx = { ...ctx, saved: save };
  const redraw = () => { save(); draw(); }, go = step => { d.step = step; st.picked = null; redraw(); };
  const page = p => ctx.page({ title: 'New Ryder Cup', meta: `Step ${d.step} of 6, ${STEPS[d.step]}`, step: d.step, ...p, key: `cup${d.step}` });
  const asT = () => ({ status: 'open', cup: d.cup, rounds: d.rounds, settings: d.settings });
  let publishing = false;

  function details() {
    page({
      back: ctx.hub,
      body: `${label('What kind of tournament?')}${seg('kind', [['points', 'Leaderboard'], ['cup', 'Ryder Cup']], 'cup')}
        <p class="su-lead su-gap">Two teams. Captains pick their pairings in secret, and every match is worth a point.</p>
        <label class="su-field"><span>Tournament name</span><input id="tw-name" type="text" maxlength="60" autocapitalize="words" autocomplete="off" value="${esc(d.name)}"></label>
        <label class="su-field"><span>Description, optional</span><input id="tw-desc" type="text" maxlength="300" autocomplete="off" placeholder="Anything players should know" value="${esc(d.desc)}"></label>
        <div class="su-two"><label class="su-field"><span>Starts, optional</span><input id="tw-starts" type="date" value="${esc(d.starts ?? '')}"></label><label class="su-field"><span>Ends, optional</span><input id="tw-ends" type="date" value="${esc(d.ends ?? '')}"></label></div>
        <p class="su-err" id="tw-err"></p>
        ${label('Teams', 'Tap to rename')}<div class="cup-names">${TEAMS.map(k => `<button type="button" class="is-${k}" data-a="team" data-v="${k}"><b>${esc(d.cup.teams[k].name)}</b><small>${esc(d.cup.teams[k].short)} on the board</small></button>`).join('')}</div>
        <button type="button" class="tn-link" data-a="rules">How a Ryder Cup works</button>`,
      foot: footer('Next: rounds'),
      segs: { kind: v => { if (v === 'points') { clearDraft(); ctx.startPlain({ name: d.name, desc: d.desc, starts: d.starts, ends: d.ends }); } } },
      on: {
        rules: () => openRules(RYDER_RULES), team: k => renameTeam(ctx, d.cup, k, redraw),
        next: () => {
          const err = document.getElementById('tw-err');
          if (!d.name.trim()) { err.textContent = 'Give the tournament a name.'; document.getElementById('tw-name').focus(); return; }
          if (d.starts && d.ends && d.ends < d.starts) { err.textContent = 'The end date is before the start date.'; return; }
          if (d.starts && !d.rounds[0].date) d.rounds[0].date = d.starts;
          go(2);
        },
      },
      wire: el => ['name', 'desc', 'starts', 'ends'].forEach(k => el.querySelector(`#tw-${k}`).addEventListener('input', e => { d[k] = k === 'name' || k === 'desc' ? e.target.value : e.target.value || null; save(); })),
    });
  }
  function rounds() {
    const part = cupRounds(wctx, d, redraw);
    page({ back: () => go(1), body: part.html, foot: footer('Next: players', { why: part.why }), segs: part.segs, on: { ...part.on, next: () => go(3) }, wire: part.wire });
  }
  const addMore = guest => addPage(ctx, { guest, taken: () => d.players.map(p => p.name), back: draw, done: more => { more.forEach(p => d.players.push({ id: newId(), ...p })); redraw(); } });
  function players() {
    page({
      back: () => go(2),
      body: `<div class="su-two tn-first"><button type="button" class="su-pill is-dark" data-a="friends">Add friends</button><button type="button" class="su-pill" data-a="guest">Add guest</button></div>
        ${d.players.length ? `${label(plural(d.players.length, 'player'), 'Tap to change')}<div class="su-card">${d.players.map(p => `<button type="button" class="su-row" data-a="one" data-v="${p.id}"><span class="su-id"><b>${esc(p.name)}</b></span><b class="tn-num">${app.fmtIndex(p.hcp)}</b></button>`).join('')}</div>` : ''}
        <p class="su-lead su-gap">Players can also join later with the code. You then put them in a team.</p>`,
      foot: footer('Next: teams', { why: d.players.length > 1 ? '' : 'Add at least two players' }),
      on: {
        friends: () => addMore(false), guest: () => addMore(true), next: () => go(4),
        one: id => { const p = d.players.find(x => x.id === id); ctx.sheet({ title: p.name, buttons: [
          { label: 'Change handicap', main: true, stay: true, run: () => { ctx.closeSheet(); ctx.askIndex(p.name, app.fmtIndex(p.hcp), h => { p.hcp = h; redraw(); }); } },
          { label: 'Take out', danger: true, run: () => { d.players = d.players.filter(x => x !== p); if (id === d.me) d.me = null; TEAMS.forEach(k => { const x = d.cup.teams[k]; x.players = x.players.filter(i => i !== id); if (x.captain?.id === id) x.captain = null; }); redraw(); } }, { label: 'Cancel', quiet: true }] }); },
      },
    });
  }
  function teams() {
    const part = teamsPart(ctx, st, redraw, { cup: d.cup, players: d.players }), n = k => d.cup.teams[k].players.length;
    page({
      back: () => go(3),
      body: `${st.picked ? '' : '<p class="su-lead">Tap a player, then a team. Teams can be different sizes.</p>'}${part.html}
        <button type="button" class="su-second tn-wide" data-a="balance">Balance the teams by handicap</button>
        ${n('blue') !== n('red') && n('blue') && n('red') ? `<p class="su-lead su-gap">${esc(d.cup.teams[n('blue') > n('red') ? 'blue' : 'red'].name)} have ${Math.abs(n('blue') - n('red'))} more. The captain chooses who sits out.</p>` : ''}`,
      foot: footer('Next: handicaps', { why: TEAMS.every(n) ? '' : 'Put players in both teams' }),
      on: { ...part.on, balance: () => { const b = balance(d.players); TEAMS.forEach(k => { const x = d.cup.teams[k]; x.players = b[k]; }); TEAMS.forEach(k => { const x = d.cup.teams[k]; if (x.captain?.id && !x.players.includes(x.captain.id)) x.captain = null; }); st.picked = null; redraw(); }, next: () => go(5) },
    });
  }
  function options() {
    const part = cupOptions(wctx, d.settings, draw);
    page({ back: () => go(4), body: `${part.html}<div class="su-card su-gap"><div class="su-row"><span class="su-id"><b>Second organiser</b><small>They get the same controls</small></span><button type="button" class="su-pill" data-a="second">${d.second ? 'Yes' : 'Add'}</button></div></div>`, foot: footer('Next: review'), segs: part.segs, on: { second: () => { d.second = !d.second; redraw(); }, next: () => go(6) } });
  }
  function review() {
    const t = asT(), s = d.settings, row = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`, no = t.rounds.findIndex(r => !matchCount(t, r));
    const placed = new Set(TEAMS.flatMap(k => d.cup.teams[k].players)), loose = d.players.filter(p => !placed.has(p.id)), noCap = TEAMS.filter(k => !d.cup.teams[k].captain);
    page({
      back: () => go(5),
      body: `<h2 class="tn-name">${esc(d.name)}</h2>${d.desc ? `<p class="su-lead">${esc(d.desc)}</p>` : ''}
        <div class="cup-names">${TEAMS.map(k => { const x = d.cup.teams[k]; return `<div class="is-${k}"><b>${esc(x.name)}</b><small>${plural(x.players.length, 'player')}<br>${x.captain ? `Captain: ${esc(x.captain.name)}` : 'No captain yet'}</small></div>`; }).join('')}</div>
        ${pointsCard(t)}
        <dl class="su-card tn-facts su-gap">${d.rounds.map((r, i) => row(`Round ${i + 1}`, `${r.course ? `${esc(r.course.name)}<br>${teeTag(ctx.app.teeOf(r.course))}<br>${holesText(r.holes)}` : 'Course to be picked'}${r.date ? `<br>${dayText(r.date)}` : ''}`)).join('')}
          ${row('Handicaps', s.pct ? `${s.pct}% of ${s.basis === 'index' ? 'index' : 'course handicap'}, off the lowest in the match` : 'Scratch, no shots')}</dl>
        ${loose.length ? `<div class="su-note is-amber"><b>${plural(loose.length, 'player')} without a team</b><span>${esc(list(loose.map(p => p.name)))}. You can put them in a team after you publish.</span></div>` : ''}
        ${noCap.length ? `<div class="su-note is-amber"><b>${esc(list(noCap.map(k => d.cup.teams[k].name)))} ${noCap.length > 1 ? 'have' : 'has'} no captain</b><span>You can choose one later, or pick the pairings yourself.</span></div>` : ''}
        ${loose.length || noCap.length ? '<button type="button" class="su-second tn-wide" data-a="teams">Change the teams</button>' : ''}<p class="su-err" id="tw-pub"></p>`,
      foot: footer(publishing ? 'Publishing…' : 'Publish Ryder Cup', { why: no >= 0 ? `Round ${no + 1} needs at least ${cupGame(d.rounds[no].game).size} players in each team` : '', note: 'You get a code for players and a link for each captain' }),
      on: { teams: () => go(4), next: publish },
    });
  }
  async function publish(_, btn) {
    if (publishing) return;
    publishing = true; btn.disabled = true; btn.textContent = 'Publishing…';
    try {
      await ctx.create({ name: d.name.trim(), desc: d.desc.trim(), starts: d.starts, ends: d.ends, settings: d.settings, rounds: d.rounds.map((r, i) => ({ ...r, n: i + 1, groups: [] })), players: d.players, cup: d.cup }, d.me, !!d.second);
      clearDraft();
    } catch (e) {
      const el = document.getElementById('tw-pub');
      if (el) el.textContent = e.message;
      if (btn.isConnected) { btn.disabled = false; btn.textContent = 'Publish Ryder Cup'; }
    } finally { publishing = false; }
  }
  function draw() {
    if (d.step > 2 && !d.rounds[0].course) d.step = 2;
    ({ 1: details, 2: rounds, 3: players, 4: teams, 5: options, 6: review }[d.step] ?? details)();
  }
  redraw();
}
