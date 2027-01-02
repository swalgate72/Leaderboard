// ================================================================
// LEADERBOARD — js/ryder-setup.js
// Setting up a Ryder Cup: details, rounds and formats, handicaps, captains, any players already known, review.
// The parts for teams, formats and handicaps are used again by the organiser controls in js/ryder.js.
// ================================================================

import { ALLOWANCES, DUAL_TITLE, DUAL_TEXT } from './formats.js?v=20270102c';
import { openRules } from './setup.js?v=20270102c';
import { esc, plural, list, avatar, answer, num, gate, shuffleMotion } from './setup-ui.js?v=20270102c';
import { holesOf } from './standings.js?v=20270102c';
import { TEAMS, COLOURS, cupGames, onPoints, cupGame, teamIds, matchCount, sitting, cupPoints, half, balance, averageHcp, shortOf, matches } from './cup.js?v=20270102c';
import { pickFromTeam, teamButtons } from './my-team.js?v=20270102c';
import { teamsOf, teamNamed, keepLogo, sameName, captainOf } from './team-store.js?v=20270102c';
import { clubsPart, clubsWhy, setClub, fillLogos, ownTeam, listPage, editPerson, dress, picture } from './club.js?v=20270102c';
import { clubCourse } from './course-sync.js?v=20270102c';
import { swapSides, venueOf } from './club-copy.js?v=20270102c';
import { snapCourse, label, seg, footer, newId, firstNames, roundsPart, addPage, roundText, detailsWhy, shuffle, clearDraft } from './tourn-setup.js?v=20270102c';

const DRAFT = 'lb-tourn-draft';
export const RYDER_RULES = { id: 'ryder', title: 'Ryder Cup', rules: {
  lead: 'Two teams, one point for every match.',
  chips: ['Two teams', 'Match Play', 'Captains pick'],
  aim: 'Win more points than the other team. Every match is worth 1 point, and a halved match gives each side ½.',
  how: ['Each player is in Blue or Red. Each team has a captain, who can play or not.', 'Captains recruit their own players. The organiser sets the fewest a team can have, and a team can have more.', 'Before each round, both captains choose their pairings in order of play without seeing the other team’s.', 'When both are in, everyone sees the matches at the same moment.', 'Each team has one scorer in a match, and both enter every hole. A hole locks when they agree. With the dual-scorer check off, one phone scores each match.'],
  scoring: ['The side that wins more holes wins the match and 1 point.', 'A match level after the last hole gives each side ½.', 'A match ends as soon as one side is further ahead than the holes left. 3&2 means three up with two to play.', 'The target is half the points on offer plus ½. If the teams finish level, the match is drawn.'],
  handicaps: 'The lowest handicap in each match plays off zero and the others get the difference, at the allowance the organiser chose. Pairs playing one ball use a pair handicap.',
  example: 'Ten players a side play five Foursomes, five Better Ball and ten Singles. That is 20 points, so 10½ wins.',
  choices: ['Foursomes, Better Ball, Greensomes, Scramble, Shamble or Singles for each round', 'Handicap allowance, or scratch', 'Dual-scorer check, on or off at any time'],
  note: 'A team can have more players than play in a round. The captain chooses who sits out.',
} };

export const CLUB_RULES = { id: 'club', title: 'Club Match', rules: {
  lead: 'Two clubs, one point for every match.',
  chips: ['Two clubs', 'Match Play or Stableford', 'Captains pick'],
  aim: 'Win more points than the other club. Every match is worth 1 point, and a halved match gives each side ½.',
  how: ['Each club has a captain, who can play or not. A captain can tick assistants, who can do the same things.', 'Captains bring in their own players: from the club’s handicap list, from friends, or with an invite link.', 'Before each round, both captains choose their pairings in order of play without seeing the other club’s.', 'When both are in, everyone sees the matches at the same moment.', 'If someone can’t play, their captain can swap in another player until the match tees off. Both clubs are told.', 'Each club has one scorer in a match, and both enter every hole. With the dual-scorer check off, one phone scores each match.', 'Only captains and scorers need the app, with a scorer for each group that goes out.'],
  scoring: ['The side that wins more holes wins the match and 1 point.', 'A match level after the last hole gives each side ½.', 'A match ends as soon as one side is further ahead than the holes left. 3&2 means three up with two to play.', 'In Stableford every hole is played, and the side with more points wins the match. In pairs, the better points on each hole count.', 'Level on Stableford points, the last 9, 6, 3 and 1 holes settle it, unless the organiser chose half each.', 'The target is half the points on offer plus ½. If the clubs finish level, the match is drawn.'],
  handicaps: 'The lowest handicap in each match plays off zero and the others get the difference, at the allowance the organiser chose. Pairs playing one ball use a pair handicap. In Stableford everyone plays off their own handicap.',
  example: 'Twelve players a side play six Better Ball matches. That is 6 points, so 3½ wins.',
  choices: ['Better Ball, Foursomes, Greensomes, Scramble, Shamble, Singles or Stableford for each round', 'Who sees the scores during a round', 'Club colours, crests and a sponsor', 'Handicap allowance, or scratch', 'Dual-scorer check, on or off at any time'],
  note: 'Every swap, handicap change and assistant is kept in the record of changes.',
} };
export const rulesOf = t => (t?.cup?.club ? CLUB_RULES : RYDER_RULES);

// ── Team names and scores, always Blue on the left ───────────────
/** The captain's badge, beside their name wherever they are shown. */
export const captBadge = (id = '') => `<span class="cup-c"${id ? ` data-flip="capt:${esc(id)}"` : ''} title="Captain" role="img" aria-label="Captain">C</span>`;
export const dot = team => `<i class="cup-dot is-${team}" aria-hidden="true"></i>`;

/**
 * Putting players in teams: tap a player, then a team.
 * st = { picked }, cup = the draft's or tournament's cup. fixed(id) = already has a match, so can't change team.
 * choose(k) = the page's own way to choose a captain.
 */
export function teamsPart(ctx, st, redraw, { cup, players, fixed = () => false, changed = () => {}, bar = null, choose = null }) {
  const name = firstNames(players), byId = new Map(players.map(p => [p.id, p])), out = new Set(cup.out ?? []);
  const has = k => cup.teams[k].players.filter(id => byId.has(id) && !out.has(id)), placed = new Set(TEAMS.flatMap(k => cup.teams[k].players));
  const loose = players.filter(p => !placed.has(p.id)).map(p => p.id), gone = [...out].filter(id => byId.has(id));
  const capt = id => TEAMS.find(k => cup.teams[k].captain?.id === id);
  const chip = id => `<button type="button" class="tn-chip${st.picked === id ? ' is-on' : ''}" data-flip="p:${esc(byId.get(id).name)}" data-a="chip" data-v="${id}" aria-pressed="${st.picked === id}"><b>${esc(name(id))}</b> <small>${ctx.app.fmtIndex(byId.get(id).adj ?? byId.get(id).hcp)}</small>${capt(id) ? captBadge(id) : ''}</button>`;
  const at = st.picked && TEAMS.find(k => cup.teams[k].players.includes(st.picked)), moving = st.picked && !fixed(st.picked) && !out.has(st.picked);
  const col = k => {
    const ids = has(k), x = cup.teams[k], avg = averageHcp(ids, players);
    return `<section class="cup-col is-${k}"><button type="button" class="cup-col-top" data-a="${moving && at !== k ? 'to' : 'team'}" data-v="${k}"><b>${esc(x.name)}</b><small>${moving && at !== k ? 'Put here' : `${plural(ids.length, 'player')}${avg == null ? '' : `, average ${num(`avg:${k}`, ctx.app.fmtIndex(Math.round(avg * 10) / 10))}`}`}</small></button>
      <button type="button" class="cup-capt" data-a="capt" data-v="${k}">${x.captain ? `Captain: <b>${esc(x.captain.id && byId.has(x.captain.id) ? name(x.captain.id) : x.captain.name)}</b>` : '<b>Choose a captain</b>'}</button>${ids.map(chip).join('')}</section>`;
  };
  const html = `
    ${st.picked ? `<div class="su-note is-mint"><b>${esc(name(st.picked))} picked</b><span>${out.has(st.picked) ? 'Has withdrawn.' : fixed(st.picked) ? 'Has already been in a match, so stays in this team.' : 'Tap a team to put them in it.'}</span>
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
      makeCapt: () => { const p = byId.get(st.picked); setCaptain(at, { id: p.id, name: p.name, ...(p.cid ? { cid: p.cid } : {}) }); done(); },
      team: k => renameTeam(ctx, cup, k, () => { changed(); redraw(); }),
      capt: k => {
        if (choose) { choose(k); return; }
        const ids = has(k), x = cup.teams[k];
        ctx.sheet({
          title: `Captain of ${x.name}`, text: 'The captain picks the pairings for each round. They can play or not.',
          html: `<div class="cup-sheet is-${k}">${ids.length ? `<div class="su-card tn-scroll">${ids.map((id, i) => { const p = byId.get(id), on = x.captain?.id === id; return `<button type="button" class="su-row" data-i="${i}" aria-pressed="${on}">${avatar(p.name)}<span class="su-id"><b>${esc(p.name)}</b><small>Handicap ${ctx.app.fmtIndex(p.adj ?? p.hcp)}</small></span>${on ? captBadge() : ''}</button>`; }).join('')}</div>` : '<p>Put players in this team to choose one of them, or name someone else.</p>'}
            <label class="su-field"><span>Or a captain who is not playing</span><input id="cc-name" type="text" maxlength="40" autocapitalize="words" autocomplete="off" value="${esc(x.captain && !x.captain.id ? x.captain.name : '')}"></label><p class="su-why" data-why></p></div>`,
          buttons: [{ label: 'Use this name', main: true, stay: true, run: () => { const v = document.getElementById('cc-name').value.trim().replace(/\s+/g, ' '); if (!v) return; ctx.closeSheet(); setCaptain(k, { id: null, name: v }); done(); } }, { label: 'Cancel', quiet: true }],
          wire: el => {
            const box = el.querySelector('#cc-name'), say = () => gate(el, box.value.trim() ? '' : ids.length ? 'Tap a player above, or type a name' : 'Type a name to use it');
            box.addEventListener('input', say); say();
            el.querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', () => { const p = byId.get(ids[Number(b.dataset.i)]); ctx.closeSheet(); setCaptain(k, { id: p.id, name: p.name }); done(); }));
          },
        });
      },
    },
  };
}
/**
 * Choosing a captain when captains recruit: you, a friend, someone already in the team, or anyone by name.
 * done(c): c = { id, name, hcp?, cid? }, with id null for someone who has to be invited.
 */
export function pickCaptain(ctx, { cup, k, players = [], done }) {
  const { app } = ctx, me = app.me(), low = s => String(s ?? '').trim().toLowerCase(), x = cup.teams[k], other_ = cup.teams[k === 'blue' ? 'red' : 'blue'];
  const friends = [...app.friends()].sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0) || String(a.name).localeCompare(String(b.name)));
  const people = [...(me ? [{ ...me, sub: 'You', here: true, me: true }] : []), ...x.players.map(id => players.find(p => p.id === id)).filter(Boolean).map(p => ({ name: p.name, hcp: p.hcp, id: p.id, cid: p.cid, sub: 'In the team' })), ...friends.map(f => ({ name: f.name, hcp: f.hcp, cid: f.cloudPlayerId ?? null, sub: f.cloudPlayerId ? 'Told in their app' : 'You send them an invite' }))]
    .filter((p, i, all) => all.findIndex(q => low(q.name) === low(p.name)) === i && low(p.name) !== low(other_.captain?.name) && !other_.players.some(id => low(players.find(q => q.id === id)?.name) === low(p.name)));
  ctx.sheet({
    title: `Captain of ${x.name}`, text: 'They recruit the team and pick who plays in each round.',
    html: `<div class="cup-sheet is-${k}">${people.length > 6 ? '<label class="su-field"><input id="cc-q" type="search" placeholder="Search" autocomplete="off" aria-label="Search friends"></label>' : ''}<div class="su-card tn-scroll">${people.map((p, i) => `<button type="button" class="su-row" data-i="${i}">${avatar(p.name)}<span class="su-id"><b>${esc(p.name)}</b><small>${p.sub}</small></span>${low(x.captain?.name) === low(p.name) ? captBadge() : ''}</button>`).join('')}</div>
      <label class="su-field"><span>Not on the list? Type their name, then send them an invite</span><input id="cc-name" type="text" maxlength="40" autocapitalize="words" autocomplete="off" value=""></label><p class="su-why" data-why></p></div>`,
    buttons: [{ label: 'Use this name', main: true, stay: true, run: () => { const v = document.getElementById('cc-name').value.trim().replace(/\s+/g, ' '); if (!v) return; ctx.closeSheet(); done({ id: null, name: v }); } }, { label: 'Cancel', quiet: true }],
    wire: el => {
      const box = el.querySelector('#cc-name'), say = () => gate(el, !box.value.trim() ? 'Tap someone above, or type a name' : low(box.value) === low(other_.captain?.name) ? 'They are captain of the other team' : ''), rows = el.querySelectorAll('[data-i]');
      box.addEventListener('input', say); say();
      el.querySelector('#cc-q')?.addEventListener('input', e => rows.forEach((r, i) => { r.style.display = app.nameMatches(people[i].name, e.target.value) ? '' : 'none'; }));
      rows.forEach(b => b.addEventListener('click', () => {
        const p = people[Number(b.dataset.i)], had = players.find(q => low(q.name) === low(p.name));
        ctx.closeSheet();
        // Someone without the app plays once they have opened their invite
        done(p.id || had ? { id: p.id ?? had.id, name: p.name, hcp: p.hcp, cid: p.cid ?? had?.cid } : p.me || p.cid ? { id: newId(), name: p.name, hcp: Number(p.hcp) || 0, cid: p.cid, isNew: true, me: p.me } : { id: null, name: p.name });
      }));
    },
  });
}
export function renameTeam(ctx, cup, k, done) {
  const x = cup.teams[k];
  ctx.sheet({
    title: cup.club ? (k === 'blue' ? 'Home club' : 'Away club') : k === 'blue' ? 'Blue team' : 'Red team',
    html: `<label class="su-field"><span>Team name</span><input id="ct-name" type="text" maxlength="24" autocapitalize="words" autocomplete="off" value="${esc(x.name)}"></label>
      <label class="su-field"><span>Short name for the board, up to 4 letters</span><input id="ct-short" type="text" maxlength="4" autocapitalize="characters" autocomplete="off" value="${esc(x.short)}"></label><p class="su-why" data-why></p>`,
    wire: el => el.querySelector('#ct-name').addEventListener('input', e => gate(el, e.target.value.trim() ? '' : 'Type a name for the team')),
    buttons: [{ label: 'Save', main: true, stay: true, run: () => { const v = document.getElementById('ct-name').value.trim().replace(/\s+/g, ' '); if (!v) return; const short = document.getElementById('ct-short').value.trim().toUpperCase(); ctx.closeSheet(); x.short = short && short !== x.short ? short : v !== x.name && x.short === shortOf(x.name) ? shortOf(v) : short || shortOf(v); x.name = v; done(); } }, { label: 'Cancel', quiet: true }],
  });
}

/** Putting everyone in teams at once: as level as can be, or by chance. The chips shuffle first, as in Pick the pairs. */
export function dealTeams(cup, players, redraw, say = () => {}) {
  const both = TEAMS.every(k => cup.teams[k].players.length);
  let busy = false;
  const deal = async make => {
    if (busy) return;
    busy = true;
    const el = document.getElementById('screen-tourn'), chips = [...el.querySelectorAll('.tn-chip[data-flip]')];
    el.querySelectorAll('.cup-deal button, .su-next').forEach(b => { b.disabled = true; });
    await shuffleMotion(chips);
    if (!el.querySelector('.cup-deal')?.isConnected || (chips.length && !chips[0].isConnected)) return;   // they left the page: nothing changes
    const to = make();
    TEAMS.forEach(k => { cup.teams[k].players = to[k]; });
    TEAMS.forEach(k => { const x = cup.teams[k]; if (x.captain?.id && !x.players.includes(x.captain.id)) x.captain = null; });
    redraw();
  };
  return {
    html: `<div class="su-two cup-deal"><button type="button" class="su-pill${both ? '' : ' is-dark'}" data-a="balance">${both ? 'Balance again' : 'Balance teams'}</button><button type="button" class="su-pill" data-a="draw">${both ? 'Draw again' : 'Random draw'}</button></div>`,
    on: {
      balance: () => {
        const to = balance(players, { blue: cup.teams.blue.players, red: cup.teams.red.players });
        if (to.same) say(`Already evenly matched${to.gap >= 0.05 ? `. ${to.gap.toFixed(1)} apart is as close as it gets` : ''}.`); else deal(() => to);
      },
      draw: () => deal(() => { const ids = shuffle(players.map(p => p.id)), n = Math.ceil(ids.length / 2); return { blue: ids.slice(0, n), red: ids.slice(n) }; }),
    },
  };
}

// ── Rounds: a format on top of the course, tees, holes and date ──
export function cupRounds(ctx, d, redraw, { locked = () => false } = {}) {
  d.rounds.forEach(r => { r.game ??= 'singles'; r.turns ??= { blue: 0, red: 0 }; });
  const part = roundsPart(ctx, d, redraw, { locked, title: r => cupGame(r.game).title, extra: (r, i) => `<button type="button" class="cup-format" data-a="format" data-v="${i}"><span><b>${cupGame(r.game).title}</b><small>${cupGame(r.game).line}</small></span><em>Change</em></button>` });
  return {
    ...part,
    on: { ...part.on, format: v => {
      const r = d.rounds[Number(v)];
      ctx.sheet({ title: `Round ${Number(v) + 1} format`, text: d.cup?.club ? 'Every match is worth 1 point, in Match Play or on Stableford points.' : 'All Match Play. Every match is worth 1 point.', html: `<div class="su-card tn-scroll">${cupGames(!!d.cup?.club).map(g => `<button type="button" class="su-row" data-k="${g.id}"><span class="su-id"><b>${g.title}</b><small>${g.line}</small></span>${g.id === r.game ? '<em>Chosen</em>' : ''}</button>`).join('')}</div>`,
        buttons: [{ label: 'Cancel', quiet: true }], wire: el => el.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', () => { ctx.closeSheet(); r.game = b.dataset.k; ctx.saved?.(); redraw(); })) });
    } },
  };
}

// ── The fewest players a team can have ───────────────────────────
export const sizeStep = (n, by) => Math.min(MOST, Math.max(2, n + by));
export const sizeCard = n => `<div class="su-card"><div class="su-row cap-size"><span class="su-id"><b>${num('min', plural(n, 'player'))}</b><small>This many play in each round. A team can have more, and rest some.</small></span><button type="button" data-a="size" data-v="-1" aria-label="One fewer"${n > 2 ? '' : ' disabled'}>−</button><button type="button" data-a="size" data-v="1" aria-label="One more"${n < MOST ? '' : ' disabled'}>+</button></div></div>`;

// ── Handicaps ────────────────────────────────────────────────────
// Who sees the scores of a round before it is closed. Each level includes the ones above it. s.see is left out for everyone.
export const SEE = [['org', 'Organisers'], ['captain', 'Captains and assistants'], ['scorer', 'Scorers'], ['player', 'Everyone', 'Players, and anyone with the link or code']];
export const seeText = s => ({ org: 'Organisers only', captain: 'Organisers and captains', scorer: 'Organisers, captains and scorers' })[s.see] ?? 'Everyone';
const seePart = s => { const at = SEE.findIndex(x => x[0] === (s.see ?? 'player')); return `${label('Who sees the scores during a round')}<div class="su-card">${SEE.map(([k, name, more], i) => `<button type="button" class="su-row tn-tick" role="checkbox" aria-checked="${i <= at}" data-a="see" data-v="${k}"${i ? '' : ' disabled'}><i></i><span class="su-id"><b>${name}</b><small>${more ?? (i ? '' : 'Always')}</small></span></button>`).join('')}</div><p class="su-lead su-gap">${at === 3 ? 'The live board is open to everyone.' : 'Nobody else sees a score until the round is closed, whichever link they use. Then everyone does.'}</p>`; };
// club: a Club Match, where handicaps stay as they are between rounds. games: the formats being played, for the choices only some of them have
export function cupOptions(ctx, s, redraw, { begun = false, games = [], see = true, club = false } = {}) {
  const points = games.some(onPoints), holes = !games.length || games.some(g => !onPoints(g));
  const set = (k, f = x => x) => v => { s[k] = f(v); ctx.saved?.(); redraw(); };
  return {
    html: `${begun ? '' : `${label('Handicap allowance')}${seg('pct', [...ALLOWANCES.map(p => [p, `${p}%`]), [0, 'Scratch']], s.pct)}
      <p class="su-lead su-gap">${!s.pct ? 'Nobody gets any shots.' : [holes ? 'The lowest handicap in each match plays off zero. The others get the difference.' : '', points ? 'In Stableford everyone gets their own shots.' : ''].filter(Boolean).join(' ')}</p>
      ${s.pct ? `${label('Handicaps from')}${seg('basis', [['course', 'Course handicap'], ['index', 'Index']], s.basis)}${club ? '' : `
      ${label('Change handicaps between rounds')}${seg('change', [['off', 'Off'], ['hand', 'By hand']], s.change)}`}` : ''}`}
      ${points && !begun ? `${label('Level on Stableford points')}${seg('ties', [['countback', 'Countback'], ['share', 'Half each']], s.ties ?? 'countback')}<p class="su-lead su-gap">${s.ties === 'share' ? 'A match level on points gives each side ½.' : 'The better last 9, 6, 3 or 1 holes win it. Half each if they are all the same.'}</p>` : ''}
      ${see ? seePart(s) : ''}
      ${label(DUAL_TITLE, 'Suggested: On')}${seg('dual', [['on', 'On'], ['off', 'Off']], s.dual ? 'on' : 'off')}<p class="su-lead su-gap">${s.dual ? DUAL_TEXT : 'Each match is scored on one phone.'}</p>`,
    segs: { pct: set('pct', Number), basis: set('basis'), change: set('change'), dual: set('dual', v => v === 'on'), ties: set('ties') },
    // Ticking a level ticks the ones above it, and taking a tick away takes the ones below
    on: { see: v => { const i = SEE.findIndex(x => x[0] === v), at = SEE.findIndex(x => x[0] === (s.see ?? 'player')); s.see = SEE[i <= at ? i - 1 : i][0]; ctx.saved?.(); redraw(); } },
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
const STEPS = ['', 'details', 'rounds', 'handicaps', 'captains', 'players', 'review'];
const STEP_TITLES = ['', 'New Ryder Cup', 'Rounds and formats', 'Handicaps', 'Choose the captains', 'Players, optional', 'Ready to publish?'];
const MIN_TEAM = 12, MOST = 72;   // the size it starts at, and the most the server takes

export function startCupWizard(ctx, { draft, club = false }) {
  const { app } = ctx, d = draft, st = { picked: null };
  if (d.kind !== 'cup') {
    const first = d.rounds[0], team = (name, short) => ({ name, short, players: [], captain: null, turn: 0 });
    Object.assign(d, {
      kind: 'cup', step: 1, cup: { min: MIN_TEAM, teams: { blue: team('Blue', 'BLU'), red: team('Red', 'RED') }, out: [] },
      settings: { game: 'ryder', pct: 100, basis: 'course', change: 'off', ties: 'share', lock: 'closed', ld: [], ntp: [], size: 4, relief: 'club1', dual: true },
      rounds: ['foursomes', 'betterball', 'singles'].map((game, i) => ({ ...first, n: i + 1, game, turns: { blue: 0, red: 0 }, date: null, groups: [] })),
      own: [], open: 0, back: false,
    });
    if (club) {
      d.settings.ties = 'countback';
      const side = colour => ({ ...team('', ''), colour: COLOURS.find(c => c[0] === colour)[1] }), look = app.club?.();   // in Club Admin, the club's own colour and sponsor
      Object.assign(d, { auto: d.name || '', cup: { ...d.cup, club: true, teams: { blue: { ...side('Navy'), ...(look?.colour ? { colour: look.colour } : {}), ...(look?.name ? { name: look.name, short: shortOf(look.name), ...(look.crest ? { art: look.crest } : {}) } : {}) }, red: side(look?.colour === side('Maroon').colour ? 'Navy' : 'Maroon') }, sponsor: { name: look?.sponsor ?? '', ...(look?.sponsorArt ? { art: look.sponsorArt } : {}) } }, rounds: [{ ...d.rounds[0], game: 'betterball' }] });
      d.settings.game = 'club';
      // A league's fixture comes with its clubs, format, course and date
      if (d.league?.fixture) {
        const x = d.league, r = { ...d.rounds[0], ...(x.course ? { course: x.course } : {}), date: x.date ?? null };
        Object.assign(d, { auto: null, cup: { ...d.cup, min: Math.max(2, x.min), teams: Object.fromEntries(TEAMS.map(k => [k, { ...d.cup.teams[k], ...x.teams[k] }])), sponsor: x.sponsor }, rounds: x.games.map((game, i) => ({ ...r, n: i + 1, game, turns: { blue: 0, red: 0 } })), league: { code: x.code, fixture: x.fixture } });
      }
    }
  }
  const isClub = !!d.cup.club, NEW = isClub ? 'New Club Match' : 'New Ryder Cup', PUBLISH = isClub ? 'Publish Club Match' : 'Publish Ryder Cup';
  // A setup from before captains recruited: the pages are in a different order now
  if (!d.cup.min) { d.cup.min = Math.max(2, Math.min(...TEAMS.map(k => d.cup.teams[k].players.length)) || MIN_TEAM); d.step = 1; }
  if (isClub) d.settings.change = 'off';
  d.id ??= newId();
  const save = () => { try { localStorage.setItem(DRAFT, JSON.stringify(d)); } catch {} };
  ctx.keepDraft = save;
  const wctx = { ...ctx, saved: save };
  const redraw = () => { save(); draw(); }, go = step => { d.step = step; st.picked = null; redraw(); if (isClub) fill(); };
  const page = p => ctx.page({ title: d.step === 1 ? NEW : STEP_TITLES[d.step], meta: d.name.trim() || NEW, step: d.step, stepName: STEPS[d.step], ...p, key: `cup${d.step}` });
  // After an Edit from the review, the way forward leads straight back there
  const jump = v => { const [step, i] = String(v).split(':').map(Number); if (i >= 0) d.open = i; d.back = true; go(step); };
  const onward = step => { if (d.back) { d.back = false; go(6); } else go(step); };
  const ahead = text => (d.back ? 'Back to review' : text), backTo = step => () => { d.back = false; go(step); };
  const asT = () => ({ status: 'open', cup: d.cup, rounds: d.rounds, settings: d.settings });
  let publishing = false;

  // The logos nobody has chosen. In a league the clubs bring their own, so a saved one waits until this person is captain
  let filling = null, myTeams = [], saved = [];
  const fill = () => (filling = (async () => {
    // A captain's only team gives the home club its name, once. Where there are more, each is a button
    const fixed = !!d.league?.fixture, before = myTeams.length; saved = (await teamsOf(app)).filter(t => t.name); if (!fixed) myTeams = saved;
    if (d.step > 3 && lead()) { save(); draw(); }
    if (myTeams.length > 1 && myTeams.length !== before && d.step === 1 && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) draw();
    if (!d.named && !fixed) {
      const name = myTeams.length === 1 ? myTeams[0].name : '', x = d.cup.teams.blue; d.named = true;
      if (name && !x.name && !d.name) { setClub(x, asLeague({ name }), shortOf); d.name = d.auto = x.name; save(); if (d.step === 1 && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) draw(); }
    }
    const teams = d.cup.teams, mine = TEAMS.some(k => d.me && teams[k].captain?.id === d.me);
    if (!await fillLogos(app, teams, { course: d.rounds[0].course, me: d.me, own: !fixed || mine })) return;
    save();
    // Not under somebody's fingers while they type
    if ([1, 6].includes(d.step) && document.querySelector('#screen-tourn [data-art], #screen-tourn #tw-pub') && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) draw();
  })().catch(e => console.warn('[club] logos:', e.message)));
  // A side with the name of a saved team starts with that team's main captain. Once for each, so a change here stays.
  function lead() {
    let any = false; d.led ??= {};
    for (const k of TEAMS) {
      const t = teamNamed(saved, d.cup.teams[k].name), c = captainOf(t), me = app.me(), mine = !c || sameName(c.name, me?.name), key = t ? `${t.id}:${c?.id ?? 'me'}` : '', was = d.led[k], now = d.cup.teams[k].captain, other = d.cup.teams[k === 'blue' ? 'red' : 'blue'];
      if ((was?.key ?? '') === key) continue;
      if (now && now.id !== was?.id) { d.led[k] = { key }; continue; }   // chosen here
      if (now) { putCaptain(k, null); any = true; }
      const p = mine ? me : c, had = p && d.players.find(x => sameName(x.name, p.name));
      d.led[k] = { key };
      if (!t || !p || sameName(other.captain?.name, p.name) || (had && other.players.includes(had.id))) continue;
      const id = had?.id ?? newId(), cid = p.cid ?? had?.cid;
      putCaptain(k, { id, name: p.name, hcp: Number(p.hcp) || 0, ...(cid ? { cid } : {}), ...(!mine && c.cdh ? { cdh: c.cdh } : {}), ...(had ? {} : { isNew: true }), ...(mine ? { me: true } : {}) });
      d.led[k].id = id; any = true;
    }
    return any;
  }
  // ── A league, and the clubs ────────────────────────────────────
  // d.part: 'one' or 'league'. d.league: { code } for one already going, { fresh, name } for a new season, and { code, fixture }
  // for a fixture that was there already, which can't be changed here.
  const going = () => (d.league?.code ? ctx.leagues.get(d.league.code) : null);
  /** A club as the league has it, so that its results are counted together however it was chosen */
  function asLeague(v) {
    const clubs = going()?.clubs ?? [], home = v.course ?? clubCourse(v.name, app.courses())?.id, near = home ? clubs.filter(c => clubCourse(c.name, app.courses())?.id === home) : [];
    const c = clubs.find(x => sameName(x.name, v.name)) ?? (v.course && near.length === 1 ? near[0] : null);
    return c ? { ...v, name: c.name, short: c.short, colour: c.colour, club: c } : v;
  }
  const nameIt = () => { const now = TEAMS.map(k => d.cup.teams[k].name.trim()).filter(Boolean).join(' v ').slice(0, 60); if (!d.name || d.name === d.auto) d.name = now; d.auto = now; };
  function useClub(k, v) {
    const t = d.cup.teams[k], them = d.cup.teams[k === 'blue' ? 'red' : 'blue'], x = asLeague(v), { code } = d.league ?? {}, was = t.colour;
    setClub(t, x, shortOf);
    // A club that is new to a league starts in a colour nobody there has
    const worn = (going()?.clubs ?? []).map(c => c.colour); if (!x.club && worn.includes(t.colour)) t.colour = COLOURS.find(c => c[1] !== them.colour && !worn.includes(c[1]))?.[1] ?? t.colour;
    if (t.colour === them.colour) t.colour = was !== them.colour ? was : COLOURS.find(c => c[1] !== them.colour)[1];
    // The home club's own course, until another is chosen
    const c = k === 'blue' && (app.courses().find(q => q.id === v.course) ?? clubCourse(x.name, app.courses()));
    if (c && !app.provisional(c)) { const own = d.home ?? d.rounds[0].course?.id; d.rounds.forEach(r => { if (r.course?.id === own || !r.course) r.course = snapCourse(c, c.tees[app.lastTee(c)] ?? c.tees[0]); }); d.home = c.id; }
    nameIt(); redraw();
    if (x.club?.crest && !t.up) ctx.leagues.crest(code, x.club.id).then(art => { if (art && !t.up && t.name === x.name) { t.art = art; delete t.auto; save(); if (d.step === 1) draw(); } });
    fill();
  }
  const pickClub = k => { const lg = going(); ctx.pickClub({ title: k === 'blue' ? 'Home club' : 'Away club', meta: d.name.trim() || NEW, clubs: lg ? [{ title: `In ${lg.name}`, list: lg.clubs }] : [], back: redraw, done: v => useClub(k, v) }); };
  // The league's usual format and size, unless those have been changed here
  function join(code) {
    const lg = ctx.leagues.get(code); if (!lg) return;
    const games = d.rounds.map(r => r.game).join(), from = d.league?.from;
    d.league = { code, ...(from ? { from } : {}) };
    if (games === (d.usual?.games ?? 'betterball')) d.rounds = lg.games.map((game, i) => ({ ...(d.rounds[i] ?? d.rounds[0]), n: i + 1, game }));
    if (d.cup.min === (d.usual?.min ?? MIN_TEAM)) d.cup.min = Math.max(2, lg.min);
    d.usual = { games: d.rounds.map(r => r.game).join(), min: d.cup.min };
    if (!d.cup.sponsor.name && !d.cup.sponsor.art) { d.cup.sponsor.name = lg.sponsor?.name ?? ''; ctx.leagues.crest(code, 'sponsor').then(art => { if (art && d.league?.code === code && !d.cup.sponsor.art) { d.cup.sponsor.art = art; save(); } }); }
    TEAMS.forEach(k => { const t = d.cup.teams[k]; if (t.name) { setClub(t, asLeague({ name: t.name, short: t.short, colour: t.colour, course: t.course }), shortOf); } });
    if (d.cup.teams.red.colour === d.cup.teams.blue.colour) d.cup.teams.red.colour = COLOURS.find(c => c[1] !== d.cup.teams.blue.colour)[1];
    nameIt(); redraw();
  }
  function setPart(v) {
    d.part = v;
    if (v === 'one') { d.league = null; redraw(); return; }
    const open = ctx.leagues.open();
    if (open.length === 1) join(open[0].code); else { d.league = open.length || !ctx.may('league') ? null : { fresh: true, name: '' }; redraw(); }
  }
  function leaguePart() {
    if (d.league?.fixture) return { html: `<div class="su-note"><b>Part of ${esc(going()?.name ?? 'a league')}</b><span>The result goes into the league.</span></div>`, why: () => '', on: {}, segs: {} };
    const open = ctx.leagues.open(), on = d.part === 'league', tabled = on && d.league?.fresh ? ctx.leagues.tablePart(d.league, () => { save(); redraw(); }) : null, row = (v, yes, title, text) => `<button type="button" class="su-row tn-tick" role="radio" aria-checked="${yes}" data-a="inLeague" data-v="${v}"><i></i><span class="su-id"><b>${esc(title)}</b><small>${text}</small></span></button>`;
    if (!on && !open.length && !ctx.may('league')) return { html: '', why: () => '', on: {}, segs: {} };   // nothing to choose
    return {
      html: `${ctx.may('club') ? `${label('One-off, or part of a league?')}${seg('part', [['one', 'One-off'], ['league', 'Part of a league']], on ? 'league' : 'one')}` : label('Part of a league')}
        ${on ? `<div class="su-card su-gap" role="radiogroup" aria-label="Which league">${open.map(l => row(l.code, d.league?.code === l.code, l.name, `${plural(l.clubs.length, 'club')}. Add this match to it`)).join('')}${ctx.may('league') ? row('new', !!d.league?.fresh, 'Start a new league season', 'This is its first match') : ''}</div>
          ${d.league?.fresh ? `<label class="su-field"><span>Name of the league</span><input id="tw-lg" type="text" maxlength="60" autocapitalize="words" autocomplete="off" placeholder="Such as Winter League 2027" value="${esc(d.league.name)}"></label>${tabled.html}<p class="su-lead su-gap">Its clubs join as you add matches. You can change any of this in the league.</p>` : ''}` : ''}<div class="su-gap"></div>`,
      why: () => (!on ? '' : !d.league ? 'Choose which league' : d.league.fresh && !d.league.name.trim() ? 'Name the new league' : ''),
      on: { ...tabled?.on, inLeague: v => { if (v !== 'new') join(v); else if (!d.league?.fresh) { d.league = { fresh: true, name: '' }; redraw(); } } },
      segs: { part: setPart },
    };
  }
  // Two clubs: names, colours and crests come first, and name the match
  function clubs() {
    const x = d.cup, lg = leaguePart(), why = () => clubsWhy(x) || lg.why() || detailsWhy(d);
    const part = clubsPart({
      x, url: slot => (slot === 'sponsor' ? x.sponsor : x.teams[slot]).art, saved: save, redraw, fail: app.toast, forget: () => keepLogo(app, null, x.teams[ownTeam(x.teams, d.me)].name).then(() => { TEAMS.forEach(k => { if (x.teams[k].auto === 'mine') delete x.teams[k].auto; }); redraw(); app.toast('New matches will start without it'); }), ready: el => gate(el, why()),
      pick: k => pickClub(k),
    });
    // One of the captain's teams becomes the home club, with its logo
    const useTeam = id => {
      ['art', 'auto', 'up'].forEach(k => delete x.teams.blue[k]); useClub('blue', { name: myTeams.find(t => t.id === id).name });
    };
    page({
      back: d.league?.fixture || d.league?.from ? () => ctx.toLeague(d.league) : ctx.choose, segs: lg.segs,
      body: `<p class="su-lead">Two clubs. Captains bring in their own players and pick in secret, and every match is worth a point.</p>${d.copied ? `<div class="su-note"><b>${d.copied.reverse ? 'Return fixture of' : 'Copied from'} ${esc(d.copied.name)}</b><span>${d.copied.people ? 'Players and captains came too. ' : ''}No scores were copied. Set the date and change anything else you need.</span></div>` : ''}${lg.html}${myTeams.length > 1 ? `${label('Use one of my teams')}${teamButtons(myTeams, teamNamed(myTeams, x.teams.blue.name)?.id, 'useTeam')}` : ''}${part.html}${!d.league?.fixture && TEAMS.every(k => x.teams[k].name.trim()) ? '<button type="button" class="su-second tn-wide" data-a="swapSides">Swap home and away</button>' : ''}
        <label class="su-field"><span>Name of the match</span><input id="tw-name" type="text" maxlength="60" autocapitalize="words" autocomplete="off" value="${esc(d.name)}"></label>
        <label class="su-field"><span>Date, optional</span><input id="tw-starts" type="date" value="${esc(d.starts ?? '')}"></label>
        <label class="su-field"><span>Description, optional</span><input id="tw-desc" type="text" maxlength="300" autocomplete="off" placeholder="Anything players should know" value="${esc(d.desc)}"></label>
        ${label('Players for each club')}${sizeCard(d.cup.min)}${part.sponsor}
        <button type="button" class="tn-link" data-a="rules">How a Club Match works</button>`,
      foot: footer(ahead('Next: course and format'), { why: why() }),
      on: { ...part.on, ...lg.on, useTeam, swapSides: () => { swapSides(d, venueOf(app, x.teams.red.name)); redraw(); app.toast(`${x.teams.blue.name} are at home${d.rounds[0].course ? `, at ${d.rounds[0].course.name}` : ''}`); fill(); }, rules: () => openRules(CLUB_RULES), size: v => { d.cup.min = sizeStep(d.cup.min, Number(v)); redraw(); },
        next: () => { if (why()) return; if (d.starts) d.rounds[0].date ??= d.starts; TEAMS.forEach(k => { const t = x.teams[k]; t.name = t.name.trim(); t.short ||= shortOf(t.name); }); onward(2); } },
      wire: el => { part.wire(el); el.querySelector('#tw-lg')?.addEventListener('input', e => { d.league.name = e.target.value; save(); gate(el, why()); }); ['name', 'desc', 'starts'].forEach(k => el.querySelector(`#tw-${k}`).addEventListener('input', e => { d[k] = k === 'starts' ? e.target.value || null : e.target.value; if (k === 'starts') d.rounds[0].date = d[k]; save(); gate(el, why()); })); },
    });
  }
  function details() {
    if (isClub) { clubs(); return; }
    page({
      back: ctx.choose,
      body: `<p class="su-lead">Two teams. Captains recruit their players and pick their pairings in secret, and every match is worth a point.</p>
        <label class="su-field"><span>Tournament name</span><input id="tw-name" type="text" maxlength="60" autocapitalize="words" autocomplete="off" value="${esc(d.name)}"></label>
        <label class="su-field"><span>Description, optional</span><input id="tw-desc" type="text" maxlength="300" autocomplete="off" placeholder="Anything players should know" value="${esc(d.desc)}"></label>
        <div class="su-two"><label class="su-field"><span>Starts, optional</span><input id="tw-starts" type="date" value="${esc(d.starts ?? '')}"></label><label class="su-field"><span>Ends, optional</span><input id="tw-ends" type="date" value="${esc(d.ends ?? '')}"></label></div>
        ${label('Teams', 'Tap to rename')}<div class="cup-names">${TEAMS.map(k => `<button type="button" class="is-${k}" data-a="team" data-v="${k}"><b>${esc(d.cup.teams[k].name)}</b><small>${esc(d.cup.teams[k].short)} on the board</small></button>`).join('')}</div>
        ${label('Minimum team size')}${sizeCard(d.cup.min)}
        <button type="button" class="tn-link" data-a="rules">How a Ryder Cup works</button>`,
      foot: footer(ahead('Next: rounds'), { why: detailsWhy(d) }),
      on: {
        rules: () => openRules(RYDER_RULES), team: k => renameTeam(ctx, d.cup, k, redraw), size: v => { d.cup.min = sizeStep(d.cup.min, Number(v)); redraw(); },
        next: () => {
          if (detailsWhy(d)) return;
          if (d.starts && !d.rounds[0].date) d.rounds[0].date = d.starts;
          onward(2);
        },
      },
      wire: el => ['name', 'desc', 'starts', 'ends'].forEach(k => el.querySelector(`#tw-${k}`).addEventListener('input', e => { d[k] = k === 'name' || k === 'desc' ? e.target.value : e.target.value || null; save(); gate(el, detailsWhy(d)); })),
    });
  }
  function rounds() {
    const part = cupRounds(wctx, d, redraw);
    page({ back: backTo(1), body: part.html, foot: footer(ahead('Next: handicaps'), { why: part.why }), segs: part.segs, on: { ...part.on, next: () => onward(3) }, wire: part.wire });
  }
  // A captain chosen from friends is in the team from the start. They can say they are not playing on their own page.
  function putCaptain(k, c) {
    const x = d.cup.teams[k], was = x.captain;
    if (was?.id && was.own) { d.players = d.players.filter(p => p.id !== was.id); x.players = x.players.filter(i => i !== was.id); if (was.id === d.me) d.me = null; }
    if (c?.id) {
      if (c.isNew) { d.players.push({ id: c.id, name: c.name, hcp: c.hcp, ...(c.cid ? { cid: c.cid } : {}), ...(c.cdh ? { cdh: c.cdh } : {}) }); if (c.me) d.me = c.id; }
      TEAMS.forEach(q => { d.cup.teams[q].players = d.cup.teams[q].players.filter(i => i !== c.id); if (q !== k && d.cup.teams[q].captain?.id === c.id) d.cup.teams[q].captain = null; });
      x.players.unshift(c.id);
    }
    x.captain = c && { id: c.id, name: c.name, ...(c.cid ? { cid: c.cid } : {}), ...(c.isNew ? { own: true } : {}) };
  }
  function setCaptain(k, c) { putCaptain(k, c); redraw(); if (isClub) fill(); }
  const choose = k => pickCaptain(ctx, { cup: d.cup, k, players: d.players, done: c => setCaptain(k, c) });
  function captains() {
    page({
      back: backTo(3),
      body: `<p class="su-lead">Each captain recruits their own team, picks the pairings and can message their players.</p>
        ${TEAMS.map(k => { const x = d.cup.teams[k], c = x.captain, from = isClub && c?.id && d.led?.[k]?.id === c.id ? 'From your saved team. ' : '', how = !c ? 'Recruits and picks for this team' : c.id && c.id === d.me ? 'You' : c.cid ? 'Told in their app when you publish' : 'You send them an invite after you publish';
          return `<button type="button" class="cap-choose is-${k}" data-a="choose" data-v="${k}"><small>${esc(x.name)}</small><b>${c ? `${captBadge()} ${esc(c.name)}` : 'Choose a captain'}</b><span>${from}${how}</span></button>`; }).join('')}`,
      foot: footer(ahead('Next: players'), { note: TEAMS.every(k => d.cup.teams[k].captain) ? '' : 'You can choose a captain later' }),
      on: { choose, next: () => onward(5) },
    });
  }
  // A club's list goes straight into its team
  const fromList = k => listPage(ctx, { team: d.cup.teams[k].name, squad: d.players.filter(p => d.cup.teams[k].players.includes(p.id)), others: d.players.filter(p => d.cup.teams[k === 'blue' ? 'red' : 'blue'].players.includes(p.id)).map(p => p.name), back: redraw, done: rows => {
    rows.forEach(r => {
      const had = d.players.find(p => p.id === r.id || p.name.trim().toLowerCase() === r.name.trim().toLowerCase()), p = had ?? { id: newId(), name: r.name };
      Object.assign(p, { hcp: r.hcp, ...(r.cdh ? { cdh: r.cdh } : {}) });
      if (!had) d.players.push(p);
      if (!TEAMS.some(q => d.cup.teams[q].players.includes(p.id))) d.cup.teams[k].players.push(p.id);
    });
    redraw(); app.toast(`${plural(rows.length, 'player')} saved`);
  } });
  // The captain is setting this up, so their own team can go straight in
  const mySide = () => TEAMS.find(k => d.me && d.cup.teams[k].captain?.id === d.me) ?? (isClub ? TEAMS.find(k => teamNamed(saved, d.cup.teams[k].name)) : undefined);
  const fromMine = () => { const k = mySide(); pickFromTeam(ctx, { club: isClub, title: `Players for ${d.cup.teams[k].name}`, want: d.cup.teams[k].name, taken: () => d.players.map(p => p.name), back: draw, done: more => { more.forEach(({ name, hcp, cid, cdh, asst }) => { const id = newId(); d.players.push({ id, name, hcp, ...(cid ? { cid } : {}), ...(isClub && cdh ? { cdh } : {}), ...(isClub && asst ? { asst: true } : {}) }); d.cup.teams[k].players.push(id); }); redraw(); app.toast(`${plural(more.length, 'player')} added`); } }); };
  const addMore = guest => addPage(ctx, { guest, taken: () => d.players.map(p => p.name), back: draw, done: more => { more.forEach(p => d.players.push({ id: newId(), ...p })); redraw(); } });
  function players() {
    const part = teamsPart(ctx, st, redraw, { cup: d.cup, players: d.players, choose, bar: () => `<button type="button" class="su-pill" data-a="one">${isClub ? 'Change this player' : 'Handicap or take out'}</button>` });
    const deal = d.players.length > 3 && !isClub ? dealTeams(d.cup, d.players, () => { st.picked = null; redraw(); }, app.toast) : { html: '', on: {} };
    page({
      back: backTo(4),
      body: `${st.picked ? '' : '<p class="su-lead">Your captains recruit their own players, so you can skip this. Or add anyone you already know is playing.</p>'}
        ${mySide() ? `<button type="button" class="su-pill is-dark su-wide" data-a="mine">Pick from my teams</button>` : ''}
        ${isClub ? `${label('From a handicap list')}<div class="su-two">${TEAMS.map(k => `<button type="button" class="su-pill is-dark" data-a="list" data-v="${k}">${esc(d.cup.teams[k].name)}</button>`).join('')}</div>${label('Or one at a time')}` : ''}
        <div class="su-two"><button type="button" class="su-pill${isClub ? '' : ' is-dark'}" data-a="friends">Add friends</button><button type="button" class="su-pill" data-a="guest">Add guest</button></div>
        ${d.players.length ? `<div class="su-gap">${deal.html}${part.html}</div>` : ''}`,
      foot: footer(ahead('Next: review')),
      on: {
        ...part.on, ...deal.on, mine: fromMine, list: fromList, friends: () => addMore(false), guest: () => addMore(true), next: () => { d.back = false; go(6); },
        one: () => { const id = st.picked, p = d.players.find(x => x.id === id); ctx.sheet({ title: p.name, buttons: [
          { label: isClub ? 'Handicap and CDH number' : 'Change handicap', main: true, stay: true, run: () => { ctx.closeSheet(); if (isClub) { editPerson(ctx, p, x => { Object.assign(p, x); redraw(); }); return; } ctx.askIndex(p.name, app.fmtIndex(p.hcp), h => { p.hcp = h; redraw(); }); } },
          ...(isClub && TEAMS.some(k => d.cup.teams[k].players.includes(id) && d.cup.teams[k].captain?.id !== id) ? [{ label: p.asst ? 'Stop being assistant captain' : 'Make assistant captain', run: () => { if (p.asst) delete p.asst; else p.asst = true; redraw(); app.toast(`${p.name} is ${p.asst ? 'an' : 'no longer an'} assistant captain`); } }] : []),
          { label: 'Take out', danger: true, run: () => { d.players = d.players.filter(x => x !== p); if (id === d.me) d.me = null; st.picked = null; TEAMS.forEach(k => { const x = d.cup.teams[k]; x.players = x.players.filter(i => i !== id); if (x.captain?.id === id) x.captain = null; }); redraw(); } }, { label: 'Cancel', quiet: true }] }); },
      },
    });
  }
  function options() {
    const part = cupOptions(wctx, d.settings, draw, { games: d.rounds.map(r => r.game), club: isClub });
    page({ back: backTo(2), body: `${part.html}<div class="su-card su-gap"><div class="su-row"><span class="su-id"><b>Second organiser</b><small>They get the same controls</small></span><button type="button" class="su-pill" data-a="second">${d.second ? 'Yes' : 'Add'}</button></div></div>`, foot: footer(ahead('Next: captains')), segs: part.segs, on: { ...part.on, second: () => { d.second = !d.second; redraw(); }, next: () => onward(4) } });
  }
  function review() {
    const t = asT(), s = d.settings, no = t.rounds.findIndex(r => !matchCount(t, r));
    const placed = new Set(TEAMS.flatMap(k => d.cup.teams[k].players)), loose = d.players.filter(p => !placed.has(p.id)), noCap = TEAMS.filter(k => !d.cup.teams[k].captain), helpers = d.players.filter(p => p.asst && placed.has(p.id) && !TEAMS.some(k => d.cup.teams[k].captain?.id === p.id));
    page({
      back: backTo(5),
      body: `${d.desc ? `<p class="su-lead">${esc(d.desc)}</p>` : ''}
        <div class="cup-names">${TEAMS.map(k => { const x = d.cup.teams[k]; return `<div class="is-${k}">${picture(x.art)}<b>${esc(x.name)}</b><small>${plural(x.players.length, 'player')} so far<br>${x.captain ? `${captBadge()} ${esc(x.captain.name)}` : 'No captain yet'}</small></div>`; }).join('')}</div>
        ${pointsCard(t)}
        ${label('Your choices')}<div class="su-card">
          ${answer('Name', esc(d.name), 1)}${isClub ? answer('League', d.league ? esc(d.league.fresh ? `${d.league.name.trim()}, a new season${d.league.table ? ' with a table' : ''}` : going()?.name ?? '') : 'One-off match', 1) : ''}
          ${d.rounds.map((r, i) => answer(`Round ${i + 1}, ${cupGame(r.game).title}`, roundText(ctx.app, r), `2:${i}`)).join('')}
          ${answer('Minimum team size', plural(d.cup.min, 'player'), 1)}${isClub ? answer('Sponsor', esc(d.cup.sponsor.name.trim()) || (d.cup.sponsor.art ? 'Logo only' : 'None'), 1) : ''}
          ${answer('Captains', TEAMS.map(k => `${esc(d.cup.teams[k].name)}: ${esc(d.cup.teams[k].captain?.name ?? 'not chosen')}`).join('<br>'), 4)}
          ${helpers.length ? answer('Assistant captains', esc(list(helpers.map(p => p.name))), 5) : ''}
          ${answer('Players so far', d.players.length ? TEAMS.map(k => `${esc(d.cup.teams[k].name)}, ${d.cup.teams[k].players.length}`).join('<br>') : 'The captains recruit them', 5)}
          ${answer('Handicaps', s.pct ? `${s.pct}% of ${s.basis === 'index' ? 'index' : 'course handicap'}${d.rounds.some(r => !onPoints(r.game)) ? ', off the lowest in the match' : ''}` : 'Scratch, no shots', 3)}
          ${d.rounds.some(r => onPoints(r.game)) ? answer('Level on points', s.ties === 'share' ? 'Half each' : 'Countback', 3) : ''}
          ${answer('Scores during a round', seeText(s), 3)}
          ${answer(DUAL_TITLE, s.dual ? 'On, a scorer for each team' : 'Off, one phone for each match', 3)}</div>
        ${loose.length ? `<div class="su-note is-amber"><b>${plural(loose.length, 'player')} without a team</b><span>${esc(list(loose.map(p => p.name)))}. You can put them in a team after you publish.</span></div>` : ''}
        ${noCap.length ? `<div class="su-note is-amber"><b>${esc(list(noCap.map(k => d.cup.teams[k].name)))} ${noCap.length > 1 ? 'have' : 'has'} no captain</b><span>You can choose one later. Until then you recruit and pick for them.</span></div>` : ''}
        ${loose.length ? '<button type="button" class="su-second tn-wide" data-a="teams">Change the teams</button>' : ''}<p class="su-err" id="tw-pub"></p>`,
      foot: footer(publishing ? 'Publishing…' : PUBLISH, { why: no >= 0 ? `Round ${no + 1} needs at least ${cupGame(d.rounds[no].game).size} players in each team` : '', note: 'Your captains are told, or you send them their invite' }),
      on: { edit: jump, teams: () => jump(5), next: publish },
    });
  }
  async function publish(_, btn) {
    if (publishing) return;
    publishing = true; btn.disabled = true; btn.textContent = 'Publishing…';
    await filling;
    // The pictures follow once the match is there to hold them
    const arts = isClub ? Object.fromEntries([...TEAMS.map(k => [k, d.cup.teams[k].art]), ['sponsor', d.cup.sponsor.art]].filter(x => x[1])) : {};
    const bare = !isClub ? d.cup : { ...d.cup, sponsor: { name: d.cup.sponsor.name.trim() }, teams: Object.fromEntries(TEAMS.map(k => { const { art: _a, up: _u, auto: _o, course: _c, ...x } = d.cup.teams[k]; return [k, x]; })) };
    try {
      await ctx.create({ name: d.name.trim(), desc: d.desc.trim(), starts: d.starts, ends: d.ends, settings: d.settings, rounds: d.rounds.map((r, i) => ({ ...r, n: i + 1, groups: [] })), players: d.players, cup: bare }, d.me, !!d.second, arts, d.league ?? null);
      clearDraft();
      const own = d.cup.teams[ownTeam(d.cup.teams, d.me)];
      if (isClub && own.up && own.art) await keepLogo(app, own.art, own.name);
    } catch (e) {
      const el = document.getElementById('tw-pub');
      if (el) el.textContent = e.message;
      if (btn.isConnected) { btn.disabled = false; btn.textContent = PUBLISH; }
    } finally { publishing = false; }
  }
  function draw() {
    dress(d.cup);
    if (d.step > 2 && !d.rounds[0].course) { d.step = 2; if (d.copied) d.back = true; }
    ({ 1: details, 2: rounds, 3: options, 4: captains, 5: players, 6: review }[d.step] ?? details)();
  }
  // Started from a league, or from the leagues page
  if (isClub && d.part === 'league' && !d.joined) { d.joined = true; if (d.league?.code) join(d.league.code); else setPart('league'); } else redraw();
  if (isClub) fill();
}
