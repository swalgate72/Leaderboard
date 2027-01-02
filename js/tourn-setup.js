// ================================================================
// LEADERBOARD — js/tourn-setup.js
// Setting up a tournament: details, format, courses, players and groups, options, review.
// js/tournament.js owns the pages and storage and passes in ctx. The parts for courses,
// groups and options are used again by the organiser controls.
// ================================================================

import { ALLOWANCES, DUAL_TITLE, DUAL_TEXT, MODE_LABELS, RELIEF, gameById, isPairsGame, isScramble, isShamble, driveChoices, usualDrives, mostDrives } from './formats.js?v=20270102c';
import { pairStats, gameDefaults, shotsByHole, cardProblem, openRules, courseCard, teeFacts } from './setup.js?v=20270102c';
import { esc, plural, list, label, seg, footer, gate, personRow, answer, gameList, ticked, shotStrip, pairTone, PAIR_NAMES } from './setup-ui.js?v=20270102c';
import { tourneyGames, tourneyModes, makeGroups, groupNotes, addGroup, dropGroup, roomiest, laterBy, MAX_ON_PHONE, isTeamGame, ownBall, holesOf, handicapFor, gameName, pairsOf, minInGroup } from './standings.js?v=20270102c';
import { teePicker, teeTag } from './tee-pill.js?v=20270102c';
import { createPairer, sectionOf, membersOf, whyNot } from './pairs.js?v=20270102c';
import { shortNames } from '../scoring.js?v=20270102c';

export const newId = () => {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789', a = crypto.getRandomValues(new Uint8Array(8));
  return `P-${Array.from(a, b => chars[b % chars.length]).join('')}`;
};
export const dayText = iso => (iso ? new Date(`${iso}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '');
export const holesText = h => ({ front9: 'front 9', back9: 'back 9' }[h] ?? '18 holes');
export const firstNames = players => {
  const short = shortNames(players.map(p => p.name)), out = new Map(players.map((p, i) => [p.id, short[i]]));
  return id => out.get(id) ?? 'Player';
};
// The name for a row of the standings: a pair or team in full, a player as short as is clear
export const rowName = players => { const nm = firstNames(players); return r => (r.ids.length > 1 ? r.name : nm(r.ids[0])); };
// A tee as it is saved with a round, so every phone scores from the same card
export const snapCourse = (c, tee) => (c && tee ? { id: c.id, name: c.name, ...(c.sharedId ? { sharedId: c.sharedId } : {}), version: c.version ?? 1, ...(c.provisional ? { provisional: true } : {}), ...(c.logo ? { logo: c.logo } : {}),
  tee: { name: tee.name, color: tee.color ?? null, par: tee.par.map(Number), si: tee.si.map(Number), yards: tee.yards?.some(y => y) ? tee.yards.map(y => Number(y) || 0) : [], courseRating: tee.courseRating ?? null, slopeRating: tee.slopeRating ?? null } } : null);
export const courseProblem = r => { const { offset, count } = holesOf(r); return r.course ? cardProblem(r.course.tee, offset, count) : null; };

const DRAFT = 'lb-tourn-draft';
export const readDraft  = () => { try { const d = JSON.parse(localStorage.getItem(DRAFT)); return d?.v === 2 ? d : null; } catch { return null; } };
export const clearDraft = () => { try { localStorage.removeItem(DRAFT); } catch {} };
export const saveDraft = d => { try { localStorage.setItem(DRAFT, JSON.stringify(d)); } catch {} };

export { label, seg, footer };
const optRow = (title, text, value, a) => `<div class="su-row"><span class="su-id"><b>${title}</b><small>${text}</small></span><button type="button" class="su-pill" data-a="${a}">${esc(value)}</button></div>`;

// ── Rounds: course, tees, holes and date ─────────────────────────
// Each round is one line that opens. Later rounds follow round 1's course and tees until they are given their own.
// locked(r) → a round that has started can't be changed. title(r) names a round by more than its number.
export function roundsPart(ctx, d, redraw, { locked = () => false, max = 8, extra = () => '', title = () => '' } = {}) {
  const { app } = ctx;
  const live = r => app.courses().find(c => c.id === r.course?.id || (r.course?.sharedId && c.sharedId === r.course.sharedId));
  const teesOf = r => live(r)?.tees ?? (r.course ? [r.course.tee] : []);
  const prov = r => (app.provisional(r.course) ? app.badge : '');
  // The course has been corrected since this round was set up
  const newer = r => r.course && (live(r)?.version ?? 0) > (r.course.version ?? 1) && live(r).tees.some(t => t.name === r.course.tee.name);
  // d.own holds the numbers of the rounds with a course of their own
  d.own ??= d.same ? [] : d.rounds.map(r => r.n).slice(1);
  const follows = i => i > 0 && !locked(d.rounds[i]) && !d.own.includes(d.rounds[i].n);
  const spread = () => d.rounds.forEach((r, i) => { if (follows(i)) r.course = d.rounds[0].course; });
  const change = (i, fn) => { fn(d.rounds[i]); spread(); redraw(); };
  if (d.open === undefined || d.open >= d.rounds.length) { const at = d.rounds.findIndex(r => !locked(r) && !r.course); d.open = at >= 0 ? at : d.rounds.findIndex(r => !locked(r)); }
  const pick = i => ctx.pickCourse(c => change(i, r => { r.course = c ? snapCourse(c, c.tees[app.lastTee(c)] ?? c.tees[0]) : null; }));
  const where = (r, i) => (!r.course ? (i ? 'Course not picked yet' : 'Pick a course to carry on') : follows(i) ? 'Same course and tees as round 1' : `${esc(r.course.name)}, ${esc(r.course.tee.name)} tees`);
  const html = `${d.rounds.map((r, i) => {
      const name = `Round ${i + 1}${title(r) ? `, ${esc(title(r))}` : ''}`;
      if (locked(r)) return `<div class="su-card tn-round" data-flip="r:${r.n}"><div class="su-row"><span class="tn-no">${i + 1}</span><span class="su-id"><b>${name}</b><small>${esc(r.course?.name ?? 'No course')}. ${r.status === 'closed' ? 'Closed' : 'Started, so it can’t be changed'}</small></span></div></div>`;
      const wrong = courseProblem(r), on = d.open === i, { offset, count } = holesOf(r), tees = teesOf(r);
      return `<div class="su-card tn-round${on ? ' is-open' : ''}" data-flip="r:${r.n}" data-out>
        <button type="button" class="su-row" data-a="open" data-v="${i}" aria-expanded="${on}"><span class="tn-no${on ? ' is-on' : ''}">${i + 1}</span><span class="su-id"><b>${name}</b><small>${on ? '' : `${where(r, i)}<br>`}${holesText(r.holes).replace(/^./, x => x.toUpperCase())}${r.date ? `, ${dayText(r.date)}` : ''}</small></span>${!on && (wrong || (!i && !r.course)) ? '<em class="tn-tag is-amber">Check</em>' : ''}<svg class="su-chev" viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg></button>
        ${on ? `<div class="tn-round-in" data-flip="in:${r.n}">
        ${extra(r, i)}
        ${i ? `<button type="button" class="su-row su-toggle" role="switch" aria-checked="${follows(i)}" data-a="follow" data-v="${i}"><span class="su-id"><b>Same course and tees as round 1</b><small>${d.rounds[0].course ? `${esc(d.rounds[0].course.name)}, ${esc(d.rounds[0].course.tee.name)} tees` : 'Not picked yet'}</small></span><i></i></button>` : ''}
        ${follows(i) ? '' : r.course ? `${courseCard(live(r) ?? r.course, { tees: [app.teeOf(r.course)], badge: prov(r), attrs: `data-a="course" data-v="${i}"` })}
          ${teePicker(`tee${i}`, tees, tees.findIndex(t => t.name === r.course.tee.name))}${teeFacts(r.course.tee, offset, count, `r${i}`)}` : `<button type="button" class="su-add" data-a="course" data-v="${i}">Pick a course</button>`}
        ${seg(`holes${i}`, [['18', '18 holes'], ['front9', 'Front 9'], ['back9', 'Back 9']], r.holes)}
        <label class="su-field tn-date"><span>Date, optional</span><input type="date" data-date="${i}" value="${esc(r.date ?? '')}"></label>
        ${wrong ? `<div class="su-note is-amber"><b>Check this course</b><span>${esc(wrong.text)}</span></div>` : ''}
        ${newer(r) ? `<div class="su-note is-mint"><b>This course has been corrected</b><span>This round still has the card from before.</span></div><button type="button" class="su-second tn-wide" data-a="newCard" data-v="${i}">Use the corrected card</button>` : ''}
        ${i > 0 && i === d.rounds.length - 1 ? `<button type="button" class="tn-link" data-a="dropRound" data-v="${i}">Take out round ${i + 1}</button>` : ''}</div>` : ''}
      </div>`;
    }).join('')}
    ${d.rounds.length < max ? '<button type="button" class="su-second tn-wide" data-a="addRound">Add a round</button>' : ''}
    ${d.rounds.length > 1 ? '<p class="su-lead su-gap">You can leave a later course blank and pick it when that round starts.</p>' : ''}`;
  const segs = {};
  d.rounds.forEach((_, i) => {
    segs[`tee${i}`] = v => { const c = live(d.rounds[i]) ?? d.rounds[i].course, t = teesOf(d.rounds[i])[Number(v)]; change(i, r => { r.course = snapCourse(c, t); }); };
    segs[`holes${i}`] = v => change(i, r => { r.holes = v === '18' ? 18 : v; });
  });
  return {
    html, segs,
    on: {
      open: v => { d.open = d.open === Number(v) ? -1 : Number(v); redraw(); },
      follow: v => { const { n } = d.rounds[Number(v)]; d.own = d.own.includes(n) ? d.own.filter(x => x !== n) : [...d.own, n]; spread(); redraw(); },
      course: v => pick(Number(v)),
      newCard: v => { const { course } = d.rounds[Number(v)], c = live({ course }); d.rounds.filter(r => !locked(r) && r.course?.id === course.id).forEach(r => { r.course = snapCourse(c, c.tees.find(t => t.name === r.course.tee.name) ?? c.tees[0]); }); redraw(); },
      addRound: () => { newRound(d); d.open = d.rounds.length - 1; spread(); redraw(); },
      dropRound: () => { const { n } = d.rounds.pop(); d.own = d.own.filter(x => x !== n); d.open = d.rounds.length - 1; redraw(); },
    },
    wire: el => el.querySelectorAll('[data-date]').forEach(x => x.addEventListener('change', () => { d.rounds[Number(x.dataset.date)].date = x.value || null; ctx.saved?.(); })),
    why: !d.rounds[0].course ? 'Pick a course for round 1 to continue' : d.rounds.some(r => courseProblem(r)?.blocked) ? 'One of these courses can’t be scored yet' : '',
  };
}
// One more round, like the last, on round 1's course until it is given its own
const newRound = d => { const last = d.rounds[d.rounds.length - 1]; d.rounds.push({ n: d.rounds.length + 1, status: 'open', holes: last.holes, date: null, course: d.rounds[0].course, groups: [] }); };

/**
 * Set one group's tee time. The groups after it follow ten minutes apart, as long as they are
 * empty or still hold the time this filled in before. A time typed for a group is left alone.
 */
export function fillTimes(groups, at, time) {
  const plus = (from, i) => laterBy(from, i * 10);
  const was = groups[at].time ?? '';
  groups[at].time = time;
  if (!time) return;
  for (let i = at + 1; i < groups.length; i++) {
    if ((groups[i].time ?? '') !== plus(was, i - at)) break;
    groups[i].time = plus(time, i - at);
  }
}

export const notesHtml = notes => (notes.length ? `<div class="su-note is-amber"><b>Check the groups</b><span>${notes.map(n => esc(n.text)).join('<br>')}${notes.some(n => n.block) ? '<br>Add a player, move one, or leave one out of the groups for now.' : ''}</span></div>` : '');
// The most players in any group, for choices that depend on how many share the tee shots
export const biggestGroup = d => Math.max(0, ...(d.groups?.length ? d.groups : d.rounds.flatMap(r => r.groups ?? [])).map(g => g.players.length)) || MAX_ON_PHONE;

// ── Groups: tap a player, then who to swap with, or a space ──────
// Groups can be any size up to four, and different from each other.
// pairs: 'keep' shows partners together and moves whole pairs, once they have played a round
// moved() is called when somebody has changed place; more: groups can be added and empty ones removed
export function groupsPart(ctx, st, redraw, { players, game = null, pairs = '', locked = new Set(), times = true, bar = null, add = false, more = false, quiet = false, moved = () => {} }) {
  const size = MAX_ON_PHONE, notes = quiet ? [] : groupNotes(st.groups, game), tell = notes.filter(n => !n.soft), soft = notes.filter(n => n.soft);
  const name = firstNames(players), byId = new Map(players.map(p => [p.id, p])), g = st.groups;
  const placed = new Set(g.flatMap(x => x.players)), loose = players.filter(p => !placed.has(p.id)).map(p => p.id);
  const whole = pairs === 'keep', unit = id => { if (!whole) return [id]; const at = g.find(x => x.players.includes(id)); return at ? pairsOf(at.players).find(p => p.includes(id)) : [id]; };
  const on = id => st.picked && unit(st.picked).includes(id);
  const chip = id => `<button type="button" class="tn-chip${on(id) ? ' is-on' : ''}" data-flip="p:${esc(byId.get(id)?.name)}" data-a="chip" data-v="${id}" aria-pressed="${!!on(id)}"><b>${esc(name(id))}</b> <small>${ctx.app.fmtIndex(byId.get(id)?.adj ?? byId.get(id)?.hcp)}</small></button>`;
  const space = gid => (st.picked || add ? `<button type="button" class="tn-chip is-space" data-a="space" data-v="${gid}">${st.picked ? 'Move here' : 'Add player'}</button>` : '');
  const html = `
    ${st.picked ? `<div class="su-note is-mint"><b>${esc(list(unit(st.picked).map(name)))} picked. Tap who to swap with.</b><span>Or tap Move here. Groups can be different sizes.</span>
      <div class="tn-bar">${bar ? bar(st.picked) : ''}${placed.has(st.picked) ? '<button type="button" class="su-pill" data-a="out">Leave out of the groups</button>' : ''}</div></div>` : ''}
    ${loose.length ? `${label('Not in a group', st.picked ? '' : 'Tap a player, then Move here')}<div class="su-card tn-group"><div class="tn-chips">${loose.map(chip).join('')}</div></div>${label('Groups')}` : ''}
    ${g.map(x => {
      const shut = locked.has(x.id), left = size - x.players.length, no = x.id.slice(1);
      const cells = pairs ? [0, 1].map(s => `<div class="su-side${pairTone(s)}"><small class="tn-pairname">${PAIR_NAMES[s]}</small>${x.players.slice(s * 2, s * 2 + 2).map(chip).join('')}${!shut && left > 0 && x.players.length < s * 2 + 2 && x.players.length >= s * 2 ? space(x.id) : ''}</div>`).join('') : x.players.map(chip).join('') + (!shut && left > 0 ? space(x.id) : '');
      return `<div class="su-card tn-group${shut ? ' is-shut' : ''}"><div class="tn-group-top"><b>Group ${no}</b>
        ${times && !shut ? `<label><input type="time" data-time="${x.id}" value="${esc(x.time ?? '')}" aria-label="Tee time for group ${no}"></label>` : `<span>${esc(x.time ?? '')}</span>`}
        <em class="tn-tag${tell.some(n => n.id === x.id) ? ' is-amber' : ''}">${shut ? 'Started' : x.players.length ? plural(x.players.length, 'player') : 'Empty'}</em></div>
        ${x.players.length || st.picked || add ? `<div class="tn-chips${pairs ? ' is-pairs' : ''}">${cells}</div>` : ''}
        ${more && !shut && !x.players.length ? `<button type="button" class="tn-link" data-a="dropGroup" data-v="${x.id}">Remove group ${no}</button>` : ''}</div>`;
    }).join('')}
    ${more ? '<button type="button" class="su-second tn-wide" data-a="moreGroup">Add another group</button>' : ''}
    ${notesHtml(tell)}${soft.length ? `<p class="su-lead su-gap">${soft.map(n => n.text).join(' ')}</p>` : ''}`;
  const where = id => { const x = g.find(q => q.players.includes(id)); return x ? { x, i: x.players.indexOf(id) } : null; };
  const lockedId = id => { const w = where(id); return w && locked.has(w.x.id); };
  return {
    html,
    on: {
      chip: id => {
        if (lockedId(id)) return;
        if (!st.picked || on(id)) { st.picked = on(id) ? null : id; redraw(); return; }
        const a = unit(st.picked), b = unit(id), wa = a.map(where), wb = b.map(where);
        a.forEach((x, k) => { if (wb[k]) wb[k].x.players[wb[k].i] = x; });
        b.forEach((x, k) => { if (wa[k]) wa[k].x.players[wa[k].i] = x; });
        st.picked = null; moved(); ctx.saved?.(); redraw();
      },
      moreGroup: () => { addGroup(g); moved(); ctx.saved?.(); redraw(); },
      dropGroup: id => { dropGroup(g, id); moved(); ctx.saved?.(); redraw(); },
      space: gid => {
        const to = g.find(x => x.id === gid);
        if (!st.picked) { if (add) add(gid); return; }
        const move = unit(st.picked);
        if (to.players.filter(x => !move.includes(x)).length + move.length > size) return;
        g.forEach(x => { x.players = x.players.filter(p => !move.includes(p)); });
        to.players.push(...move);
        st.picked = null; moved(); ctx.saved?.(); redraw();
      },
      out: () => { const move = unit(st.picked); g.forEach(x => { x.players = x.players.filter(p => !move.includes(p)); }); st.picked = null; moved(); ctx.saved?.(); redraw(); },
    },
    wire: el => el.querySelectorAll('[data-time]').forEach(x => x.addEventListener('change', () => {
      const at = g.findIndex(q => q.id === x.dataset.time);
      fillTimes(g, at, x.value);
      // Written into the boxes, because drawing the page again would close the time picker
      el.querySelectorAll('[data-time]').forEach(o => { if (o !== x) o.value = g.find(q => q.id === o.dataset.time)?.time ?? ''; });
      ctx.saved?.();
    })),
  };
}

// ── Pairs within the groups ──────────────────────────────────────
// st = { groups, paired }: paired is the pairs made so far, and each group's players are kept pair by pair,
// which is how every phone reads them. changed() is called after each change, to save and draw again.
export const pairsAsTheyAre = groups => groups.flatMap(g => pairsOf(g.players)).filter(p => p.length === 2);
export function pairsPart(ctx, st, changed, { players, settings, round, locked = new Set() }) {
  const secs = () => st.groups.filter(g => g.players.length).map(g => sectionOf(g.id, g.players, st.paired, { title: `Group ${g.id.slice(1)}`, note: locked.has(g.id) ? 'Started' : g.time ?? '', locked: locked.has(g.id) }));
  const name = firstNames(players), byId = new Map(players.map(p => [p.id, p])), hcps = ids => ids.map(id => handicapFor(byId.get(id), settings, round));
  const { offset, count } = holesOf(round), si = round.course?.tee?.si?.slice(offset, offset + count) ?? null;
  const pairer = createPairer({
    get: secs, first: name, sheet: ctx.sheet, pairName: i => PAIR_NAMES[i], tone: i => pairTone(i),
    player: id => ({ name: byId.get(id).name, sub: `Handicap ${ctx.app.fmtIndex(byId.get(id).adj ?? byId.get(id).hcp)}` }),
    stats: () => (p, s) => pairStats(settings, hcps(p), { other: s.pairs.length === 2 ? hcps(s.pairs.find(q => q !== p)) : null, si }),
    set: next => {
      next.forEach(s => { st.groups.find(g => g.id === s.id).players = membersOf(s); });
      st.paired = next.flatMap(s => s.pairs);
      changed();
    },
  });
  return {
    html: () => {
      const placed = new Set(st.groups.flatMap(g => g.players)), out = players.filter(p => !placed.has(p.id));
      return `<div data-pairs></div>${notesHtml(groupNotes(st.groups, gameById(settings.game)).filter(n => !n.soft))}${out.length ? `<p class="su-lead su-gap">${esc(list(out.map(p => name(p.id))))} ${out.length > 1 ? 'are' : 'is'} not in a group.</p>` : ''}`;
    },
    why: () => whyNot(secs(), name),
    wire: el => pairer.mount(el.querySelector('[data-pairs]')),
  };
}

// ── Friends as cards with an Add button, as in a round ───────────
const byPlays = app => [...app.friends()].sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0) || String(a.name).localeCompare(String(b.name)));
const noIndex = x => x.hcp == null || x.hcp === '';
// cid: a friend's Leaderboard account, so a Ryder Cup can tell them
const asPlayer = x => ({ name: x.name.trim().slice(0, 40), hcp: Number(x.hcp) || 0, ...(x.cloudPlayerId ? { cid: x.cloudPlayerId } : {}), ...(x.cdh ? { cdh: x.cdh } : {}) });
const friendRow = (app, x, action) => personRow({ name: x.name, sub: noIndex(x) ? 'Handicap not set' : `Handicap ${app.fmtIndex(x.hcp)}`, action });
/** The friends played with most, to add with one tap. add(player) takes one. */
export function quickAdd(ctx, taken, add) {
  const has = new Set(taken.map(n => n.trim().toLowerCase())), some = byPlays(ctx.app).filter(x => !has.has(String(x.name).trim().toLowerCase())).slice(0, 4);
  return {
    html: some.length ? `${label('Quick add')}<div class="su-card">${some.map((x, i) => friendRow(ctx.app, x, `<button type="button" class="su-pill is-dark" data-a="quick" data-v="${i}" aria-label="Add ${esc(x.name)}">Add</button>`)).join('')}</div>` : '',
    on: { quick: v => { const x = some[Number(v)]; if (noIndex(x)) ctx.askIndex(x.name, '', h => add(asPlayer({ ...x, hcp: h }))); else add(asPlayer(x)); } },
  };
}

// ── Adding players: friends or a guest ───────────────────────────
// done(players) gets the people picked, as { name, hcp, cid? }
export function addPage(ctx, { taken, back, done, title = 'Add players', meta = 'Add everyone who is playing', one = false, guest = false }) {
  const { app } = ctx, st = { tab: app.friends().length && !guest ? 'friends' : 'guest', q: '', name: '', index: '', picked: new Set() };
  const has = n => taken().some(t => t.trim().toLowerCase() === String(n).trim().toLowerCase());
  const friends = byPlays(app);
  const why = () => {
    if (st.tab !== 'guest') return st.picked.size ? '' : 'Add a friend to continue';
    const name = st.name.trim().replace(/\s+/g, ' ');
    return !name ? 'Type the guest’s name to add them' : has(name) ? 'That name is already in. Add an initial.' : app.parseIndex(st.index) == null ? 'Add a handicap index up to 54, such as 12.4' : '';
  };
  const guestLabel = () => (st.name.trim() ? `Add ${st.name.trim().split(' ')[0]}` : 'Add guest');
  const draw = () => {
    const guest = st.tab === 'guest';
    ctx.page({
      key: 'add', title, meta: guest ? 'A guest needs no account' : meta, back,
      body: `${seg('tab', [['friends', 'Friends'], ['guest', 'Guest']], st.tab)}<div class="su-panel" data-flip="tab:${st.tab}">
        ${guest ? `<label class="su-field"><span>Guest name</span><input id="tg-name" type="text" autocomplete="off" autocapitalize="words" maxlength="40" value="${esc(st.name)}"></label>
          <label class="su-field"><span>Handicap index</span><input id="tg-index" type="text" inputmode="decimal" autocomplete="off" value="${esc(st.index)}"></label>`
    : friends.length ? `<label class="su-field"><input id="tg-q" type="search" placeholder="Search friends" autocomplete="off" value="${esc(st.q)}" aria-label="Search friends"></label>
          <div class="su-card" id="tg-list">${friends.map((x, i) => friendRow(app, x, has(x.name) ? '<em>Already in</em>' : `<button type="button" class="su-pill${st.picked.has(i) ? ' is-in' : ' is-dark'}" data-a="tick" data-v="${i}" aria-pressed="${st.picked.has(i)}" aria-label="Add ${esc(x.name)}">${st.picked.has(i) ? 'Added ✓' : 'Add'}</button>`)).join('')}</div>`
      : '<div class="empty-card"><b>No friends yet</b><p>Add a guest, or share the code later and players can add themselves.</p></div>'}</div>`,
      foot: footer(guest ? guestLabel() : st.picked.size ? `Add ${plural(st.picked.size, 'player')}` : 'Add players', { why: why() }),
      segs: { tab: v => { st.tab = v; draw(); } },
      on: {
        tick: v => {
          const i = Number(v), x = friends[i];
          if (st.picked.has(i)) { st.picked.delete(i); draw(); return; }
          const go = () => { if (one) st.picked.clear(); st.picked.add(i); draw(); };
          if (!noIndex(x)) { go(); return; }
          ctx.askIndex(x.name, '', h => { friends[i] = { ...x, hcp: h }; go(); });
        },
        next: () => {
          if (why()) return;
          if (!guest) { done([...st.picked].map(i => asPlayer(friends[i]))); return; }
          const name = st.name.trim().replace(/\s+/g, ' '), hcp = app.parseIndex(st.index);
          app.saveGuest(name, hcp); done([{ name, hcp }]);
        },
      },
      wire: el => {
        const q = el.querySelector('#tg-q'), rows = el.querySelectorAll('#tg-list .su-row');
        const filter = () => rows.forEach((r, i) => { r.style.display = app.nameMatches(friends[i].name, st.q) ? '' : 'none'; });
        q?.addEventListener('input', () => { st.q = q.value; filter(); }); if (q) filter();
        const say = () => { el.querySelector('.su-next').textContent = guestLabel(); gate(el, why()); };
        el.querySelector('#tg-name')?.addEventListener('input', e => { st.name = e.target.value; say(); });
        el.querySelector('#tg-index')?.addEventListener('input', e => { st.index = e.target.value; say(); });
      },
    });
  };
  draw();
}

// ── Options ──────────────────────────────────────────────────────
export function optionsPart(ctx, d, redraw, { scoring = true } = {}) {
  const s = d.settings, g = gameById(s.game), { sheet, closeSheet } = ctx, pairs = isPairsGame(g), size = pairs ? 2 : Math.max(2, biggestGroup(d));
  const count = Math.min(...d.rounds.map(r => holesOf(r).count)), scr = isScramble(g);
  const auto = ownBall(g), team = pairs ? 'pair' : 'team';
  const marks = a => (a.length ? list(a.map(String)) : 'None');
  const choose = (title, text, items, now, set) => sheet({
    title, text, html: `<div class="su-card">${items.map(([v, t, sub]) => `<button type="button" class="su-row" data-k="${v}"><span class="su-id"><b>${t}</b><small>${sub}</small></span>${v === now ? '<em>Chosen</em>' : ''}</button>`).join('')}</div>`,
    buttons: [{ label: 'Cancel', quiet: true }], wire: el => el.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', () => { closeSheet(); set(b.dataset.k); ctx.saved?.(); redraw(); })),
  });
  const holesSheet = (key, title) => {
    const on = new Set(s[key]), played = new Set(d.rounds.flatMap(r => { const { offset, count: c } = holesOf(r); return Array.from({ length: c }, (_, i) => offset + i + 1); }));
    const course = d.rounds.find(r => r.course)?.course;
    sheet({
      title, text: 'The same holes are used in every round. The scorer marks the player and the distance.',
      html: `<div class="tn-holes">${[...played].sort((a, b) => a - b).map(h => `<button type="button" data-h="${h}" class="${on.has(h) ? 'is-on' : ''}" aria-pressed="${on.has(h)}"><b>${h}</b>${course ? `<small>Par ${course.tee.par[h - 1]}</small>` : ''}</button>`).join('')}</div>`,
      buttons: [{ label: 'Done', main: true, run: () => { s[key] = [...on].sort((a, b) => a - b); ctx.saved?.(); redraw(); } }, { label: 'Cancel', quiet: true }],
      wire: el => el.querySelectorAll('[data-h]').forEach(b => b.addEventListener('click', () => { const h = Number(b.dataset.h); on.has(h) ? on.delete(h) : on.add(h); b.classList.toggle('is-on', on.has(h)); b.setAttribute('aria-pressed', on.has(h)); })),
    });
  };
  const drives = scr ? driveChoices(count, size) : [];
  const html = `
    ${scoring ? `${g.modes ? `${label('How do you want to score?')}${seg('mode', tourneyModes(g).map(m => [m, MODE_LABELS[m]]), s.mode)}` : ''}
    ${g.id === 'shamble2' ? `${label('Which scores count in each pair?')}${seg('count', [[1, 'Best 1'], [2, 'Both count']], s.count)}` : ''}
    ${scr ? `${label(`${pairs ? 'Pair' : 'Team'} handicap`)}${seg('method', [['average', 'Average'], ['weighted', 'Weighted']], s.method)}` : ''}
    ${label('Handicap allowance', `Suggested: ${g.allowance}%`)}${seg('pct', ALLOWANCES.map(p => [p, `${p}%`]), s.pct)}
    ${label('Handicaps from')}${seg('basis', [['course', 'Course handicap'], ['index', 'Index']], s.basis)}
    ${drives.length ? `${label('Tee shots used from each player, at least')}${seg('drives', [['', 'No minimum'], ...drives.map(n => [n, n])], s.drives ?? '')}` : ''}
    ${isShamble(g) ? `${label('Drives used from each player, at least')}${seg('minDrives', [['', 'No minimum'], ...[...new Set([usualDrives(count, size) - 1, usualDrives(count, size), usualDrives(count, size) + 1])].filter(n => n > 0 && n <= mostDrives(count, size)).map(n => [n, n])], s.minDrives ?? '')}
      ${label('Drop from the chosen drive, within')}${seg('relief', Object.entries(RELIEF), s.relief)}` : ''}` : ''}
    <div class="su-card su-gap">
      ${d.rounds.length > 1 ? optRow('Change handicaps between rounds', 'Off, by hand, or automatic', { off: 'Off', hand: 'By hand', auto: 'Automatic' }[s.change], 'change') : ''}
      ${optRow('If scores are tied', 'Shown to every player', { countback: 'Countback', share: 'Share the place' }[s.ties], 'ties')}
      ${optRow('Lock results', 'Stops edits once a round is closed', { closed: 'When closed', finished: 'At the end' }[s.lock], 'lock')}
      ${optRow(DUAL_TITLE, 'Two scorers in each group', s.dual ? 'On' : 'Off', 'dual')}
      ${optRow('Longest drive', 'Holes to mark', marks(s.ld), 'ld')}
      ${optRow('Nearest the pin', 'Holes to mark', marks(s.ntp), 'ntp')}
      ${ctx.second ? optRow('Second organiser', 'They get the same controls', ctx.second.value, 'second') : ''}
    </div>`;
  const set = (k, f = x => x) => v => { s[k] = f(v); ctx.saved?.(); redraw(); }, num = v => (v === '' ? null : Number(v));
  return {
    html, segs: { mode: set('mode'), count: set('count', Number), method: set('method'), pct: set('pct', Number), basis: set('basis'), drives: set('drives', num), minDrives: set('minDrives', num), relief: set('relief') },
    on: {
      change: () => choose('Change handicaps between rounds', '', [['off', 'Off', 'Everyone keeps the same index all the way through.'], ['hand', 'By hand', 'You can change any index when a round is closed.'],
        ...(auto ? [['auto', 'Automatic', 'When a round is closed, each index moves by a third of the gap between that player’s points and the average. You can still change it by hand.']] : [])], s.change, v => { s.change = v; }),
      ties: () => choose('If scores are tied', '', [['countback', 'Countback', 'Best last round wins, then its last 9, 6, 3 and 1 holes.'], ['share', 'Share the place', 'Tied players share the position.']], s.ties, v => { s.ties = v; }),
      lock: () => choose('Lock results', '', [['closed', 'When closed', 'Nobody can change a score once its round is closed.'], ['finished', 'At the end', 'Scores in a closed round can be fixed until the tournament finishes.']], s.lock, v => { s.lock = v; }),
      dual: () => choose(DUAL_TITLE, '', [['on', 'On', DUAL_TEXT], ['off', 'Off', 'One phone scores each group.']], s.dual ? 'on' : 'off', v => { s.dual = v === 'on'; }),
      ld: () => holesSheet('ld', 'Longest drive holes'), ntp: () => holesSheet('ntp', 'Nearest the pin holes'), second: () => ctx.second.run(),
    },
    team,
  };
}

// Shots by hole for one group in one round, for the handicaps page
export function shotsHtml(app, s, round, group, players) {
  const name = firstNames(players), who = group.players.map(id => players.find(p => p.id === id)).filter(Boolean), g = gameById(s.game);
  if (!who.length) return '';
  if (isPairsGame(g) && who.length < 4) return '<p class="su-lead">Needs four players before shots can be worked out.</p>';
  const { offset, count } = holesOf(round), units = shotsByHole({ ...s, size: who.length }, who.map(p => handicapFor(p, s, round)), round.course.tee.si.slice(offset, offset + count), offset);
  return `<div class="su-card su-shots">${units.map((u, k) => `<div class="${isPairsGame(g) ? pairTone(units.length > 2 ? Math.floor(k / 2) : k).trim() : ''}"><div class="su-shots-top"><b>${esc(list(u.players.map(i => name(who[i].id))))}</b><b>${plural(u.total, 'shot')}</b></div>
${count < 18 ? `<p>Playing handicap ${u.hcp}, over 18 holes</p>` : ''}${shotStrip(u, offset, count)}</div>`).join('')}</div>`;
}

// A round's course, tee, holes and date, for a review
export function roundText(app, r) {
  if (!r.course) return `Course to be picked${r.date ? `<br>${dayText(r.date)}` : ''}`;
  const tees = app.courses().find(c => c.id === r.course.id)?.tees ?? [];
  return `${esc(r.course.name)}<br>${teeTag(app.teeOf(r.course), { tees })}<br>${holesText(r.holes).replace(/^./, x => x.toUpperCase())}${r.date ? `, ${dayText(r.date)}` : ''}${app.provisional(r.course) ? `<br>${app.badge}` : ''}`;
}

// ================================================================
// THE SIX STEPS
// ================================================================
const STEPS = ['', 'details', 'game', 'rounds', 'players', 'options', 'review'];
const STEP_TITLES = { 1: 'New tournament', 2: 'Choose a game', 3: 'Rounds and courses', 4: 'Who is playing?', 4.5: 'Pick the pairs', 5: 'Game options', 6: 'Ready to publish?' };
// Why the details can't be left yet
export const detailsWhy = d => (!d.name.trim() ? 'Give the tournament a name to continue' : d.starts && d.ends && d.ends < d.starts ? 'The end date is before the start date' : '');

// kind: 'cup' or 'club' for a new one between two teams, which has pages of its own
export function startWizard(ctx, { resume = false, seed = {}, kind = null } = {}) {
  const { app } = ctx;
  let d = resume ? readDraft() : null;
  if (d?.kind === 'cup') { ctx.startCup(d); return; }
  if (!d) {
    const me = app.me(), home = app.homeCourse();
    d = {
      v: 2, step: 1, name: '', desc: '', starts: null, ends: null, same: true, me: null, players: [], groups: [],
      settings: { game: null, change: 'off', ties: 'countback', lock: 'closed', ld: [], ntp: [], size: 4 },
      rounds: [{ n: 1, status: 'open', holes: 18, date: null, course: home ? snapCourse(home, home.tees[app.lastTee(home)] ?? home.tees[0]) : null, groups: [] }],
    };
    Object.assign(d, seed);
    if (me) { d.me = newId(); d.players.push({ id: d.me, name: me.name, hcp: me.hcp }); }
  }
  d.id ??= newId();   // names it in Tournaments, History
  if (kind) { ctx.startCup(d, kind === 'club'); return; }
  // A draft from when every group had one size keeps the groups it has
  if (d.size) { d.moved ||= d.groups.length > 1; delete d.size; d.settings.size = MAX_ON_PHONE; }
  // A draft from before pairs were made by hand has them in the order of each group
  const st = { picked: null, groups: d.groups, paired: d.paired ?? (d.step > 4.5 ? pairsAsTheyAre(d.groups) : []) };
  let pairing = null;
  const save = () => { d.groups = st.groups; d.paired = st.paired; saveDraft(d); };
  ctx.keepDraft = save;
  const wctx = { ...ctx, saved: save };
  const game = () => gameById(d.settings.game), pairs = () => isPairsGame(game());
  // A minimum number of drives each has to fit the biggest team
  const fitDrives = () => { const s = d.settings, most = mostDrives(Math.min(...d.rounds.map(r => holesOf(r).count)), pairs() ? 2 : Math.max(2, biggestGroup({ ...d, groups: st.groups }))); ['drives', 'minDrives'].forEach(k => { if (s[k] > most) s[k] = most; }); };
  const go = step => { if (step > 4) { st.groups.filter(g => !g.players.length).forEach(g => dropGroup(st.groups, g.id)); renumber(); } if (step >= 5) fitDrives(); d.step = step; st.picked = pairing = null; save(); draw(); };
  const regroup = () => { st.groups = makeGroups(d.players.map(p => p.id), MAX_ON_PHONE, game(), st.groups); st.picked = null; save(); };
  const moved = () => { d.moved = true; };
  const page = p => ctx.page({ title: STEP_TITLES[d.step], meta: d.name.trim() || 'New tournament', step: Math.floor(d.step), stepName: d.step === 4.5 ? 'pairs' : STEPS[d.step], ...p, key: `new${d.step}` });
  // After an Edit from the review, the way forward leads straight back there
  const jump = v => { const [step, i] = v.split(':').map(Number); if (i >= 0) d.open = i; d.back = true; go(step); };
  const onward = step => { if (d.back) { d.back = false; go(6); } else go(step); };
  const ahead = text => (d.back ? 'Back to review' : text), backTo = step => () => { d.back = false; go(step); };
  let publishing = false;

  function details() {
    const more = d.rounds.length > 4 || d.more;
    page({
      back: ctx.choose,
      body: `<label class="su-field"><span>Tournament name</span><input id="tw-name" type="text" maxlength="60" autocapitalize="words" autocomplete="off" value="${esc(d.name)}"></label>
        <label class="su-field"><span>Description, optional</span><input id="tw-desc" type="text" maxlength="300" autocomplete="off" placeholder="Anything players should know" value="${esc(d.desc)}"></label>
        <div class="su-two"><label class="su-field"><span>Starts, optional</span><input id="tw-starts" type="date" value="${esc(d.starts ?? '')}"></label><label class="su-field"><span>Ends, optional</span><input id="tw-ends" type="date" value="${esc(d.ends ?? '')}"></label></div>
        ${label('How many rounds?')}${seg('rounds', [[1, 1], [2, 2], [3, 3], [4, 4], ...(more ? [[5, 5], [6, 6], [7, 7], [8, 8]] : [['more', 'More']])], d.rounds.length)}`,
      foot: footer(ahead('Next: game'), { why: detailsWhy(d) }),
      segs: {
        rounds: v => {
          if (v === 'more') { d.more = true; draw(); return; }
          while (d.rounds.length > v) d.rounds.pop();
while (d.rounds.length < v) newRound(d);
          if (d.own) d.own = d.own.filter(n => n <= v);
          delete d.open;
          save(); draw();
        },
      },
      on: {
        next: () => {
          if (detailsWhy(d)) return;
          if (d.starts && !d.rounds[0].date) d.rounds[0].date = d.starts;
          onward(2);
        },
      },
      wire: el => ['name', 'desc', 'starts', 'ends'].forEach(k => el.querySelector(`#tw-${k}`).addEventListener('input', e => { d[k] = k === 'name' || k === 'desc' ? e.target.value : e.target.value || null; save(); gate(el, detailsWhy(d)); })),
    });
  }

  function format() {
    const games = tourneyGames(), last = app.recents?.().games.find(id => games.some(g => g.id === id)) ?? null;
    page({
      back: backTo(1),
      body: `${gameList({ games, tab: d.tab ?? game()?.tab ?? 'solo', on: d.settings.game, last })}
        <p class="su-lead su-gap">Pairs games are played in fours, two pairs to a group. In the others, groups can be different sizes.</p>`,
      foot: footer(ahead('Next: rounds'), { why: game() ? '' : 'Choose a game to continue' }),
      on: {
        info: v => openRules(gameById(v)),
        tab: v => { d.tab = v; draw(); },
        game: (v, b) => ticked(b, () => {
          d.tab = gameById(v).tab;
          if (d.settings.game !== v) {
            const { size: _s, ...def } = gameDefaults(gameById(v)), { game: _g, mode, pct, basis, method, count, minDrives, relief, drives, drives3 } = def;
            Object.assign(d.settings, { game: v, mode: mode ? 'stableford' : null, pct, basis, method, count, minDrives, relief, drives, drives3 });
            if (!ownBall(gameById(v)) && d.settings.change === 'auto') d.settings.change = 'off';
            if (!d.moved) regroup();
          }
          save(); draw();
        }),
        next: () => onward(3),
      },
    });
  }

  function courses() {
    const part = roundsPart(wctx, d, () => { save(); draw(); });
    page({ back: backTo(2), body: part.html, foot: footer(ahead('Next: players'), { why: part.why }), segs: part.segs, on: { ...part.on, next: () => onward(4) }, wire: part.wire });
  }

  const enter = (gid, more) => {
      more.forEach(p => {
        const id = newId(); d.players.push({ id, ...p });
        const to = st.groups.find(x => x.id === gid && x.players.length < MAX_ON_PHONE) ?? roomiest(st.groups);
        if (to) to.players.push(id); else addGroup(st.groups, [id]);
      });
      // Even the groups out while nobody has been moved by hand
      if (!d.moved) regroup();
      save(); draw();
  };
  const addTo = (gid, guest = false) => addPage(ctx, { guest, taken: () => d.players.map(p => p.name), back: draw, done: more => enter(gid, more) });
  // New people in the same shape of groups the organiser made
  const mixUp = () => { const ids = shuffle(st.groups.flatMap(g => g.players)); let at = 0; st.groups.forEach(g => { g.players = ids.slice(at, at += g.players.length); }); st.picked = null; save(); };
  const renumber = () => st.groups.forEach((g, i) => { g.id = `g${i + 1}`; });   // nothing is published yet, so numbers are free to change
  function players() {
    const n = d.players.length, inG = st.groups.filter(g => g.players.length).length;
    if (!st.groups.length && n) regroup();
    const quick = quickAdd(ctx, d.players.map(p => p.name), p => enter(null, [p])), solo = n === 1, least = minInGroup(game()), short = groupNotes(st.groups, game()).filter(x => !x.soft && (x.block || n < least));
    const need = short.map(x => { const has = st.groups.find(g => g.id === x.id).players.length; return `Group ${x.id.slice(1)} needs ${plural(x.block ? 1 : least - has, 'more player')}`; });
    const part = groupsPart(wctx, st, () => { save(); draw(); }, {
      players: d.players, game: game(), add: addTo, more: n > 1, moved, quiet: solo,
      bar: () => '<button type="button" class="su-pill" data-a="hcp">Handicap</button><button type="button" class="su-pill" data-a="remove">Take out</button>',
    });
    page({
      back: backTo(3),
      body: `<div class="su-two tn-first"><button type="button" class="su-pill is-dark" data-a="friends">Add friends</button><button type="button" class="su-pill" data-a="guest">Add guest</button></div>
        ${n ? label(`${plural(n, 'player')} in ${plural(inG, 'group')}`, n > 1 ? 'Tap a player to move them' : '') : ''}
        ${part.html}
        ${quick.html}
        ${inG > 1 ? '<button type="button" class="su-second tn-wide" data-a="mix">Mix up the groups</button>' : ''}
        <p class="su-lead su-gap">${solo ? 'Only you so far? Add players here, or carry on and let them join with the code.' : 'Players can also join later with the code.'}</p>`,
      foot: footer(pairs() && !solo ? 'Next: pairs' : ahead('Next: options'), { why: !n ? 'Add at least one player to continue' : !solo && need.length ? `${need[0]} to continue` : '' }),
      on: {
        ...part.on, ...quick.on, friends: () => addTo(null), guest: () => addTo(null, true),
        mix: () => { if (d.moved) mixUp(); else { d.players = shuffle(d.players); regroup(); } draw(); },
        hcp: () => { const p = d.players.find(x => x.id === st.picked); ctx.askIndex(p.name, app.fmtIndex(p.hcp), h => { p.hcp = h; st.picked = null; save(); draw(); }); },
        remove: () => { const id = st.picked; d.players = d.players.filter(p => p.id !== id); if (id === d.me) d.me = null; const was = st.groups.find(g => g.players.includes(id)); if (was) { was.players = was.players.filter(p => p !== id); if (!was.players.length) { dropGroup(st.groups, was.id); renumber(); } } if (!d.moved) regroup(); st.picked = null; save(); draw(); },
        dropGroup: id => { dropGroup(st.groups, id); moved(); renumber(); save(); draw(); },
        next: () => (pairs() && !solo ? go(4.5) : onward(5)),
      },
      wire: part.wire,
    });
  }

  function pairsPage() {
    pairing ??= pairsPart(wctx, st, () => { moved(); save(); draw(); }, { players: d.players, settings: d.settings, round: d.rounds[0] });
    page({
      meta: gameName(d.settings), back: () => go(4),
      body: `${pairing.html()}${st.groups.length > 1 ? '<p class="su-lead su-gap">Shuffling mixes everyone, across all the groups.</p>' : ''}`,
      foot: footer(ahead('Next: options'), { why: pairing.why() }), on: { next: () => onward(5) }, wire: pairing.wire,
    });
  }

  function options() {
    const part = optionsPart({ ...wctx, second: { value: d.second ? 'Yes' : 'Add', run: () => {
      d.second = !d.second; save(); draw();
      if (d.second) ctx.sheet({ title: 'Second organiser', text: 'After you publish, you get a private link to send them. Anyone with that link has the same controls as you.', buttons: [{ label: 'OK', main: true }] });
    } } }, d, draw);
    page({ back: backTo(pairs() && d.players.length > 1 ? 4.5 : 4), body: part.html, foot: footer(ahead('Next: review')), segs: part.segs, on: { ...part.on, next: () => { d.settings.ld = playable(d.settings.ld); d.settings.ntp = playable(d.settings.ntp); d.back = false; go(6); } } });
  }
  const playable = holes => holes.filter(h => d.rounds.some(r => { const { offset, count } = holesOf(r); return h > offset && h <= offset + count; }));

  function review() {
    const s = d.settings, n = d.players.length, inG = st.groups.filter(g => g.players.length), notes = groupNotes(inG, game()), stop = notes.filter(x => x.block), warn = notes.filter(x => !x.soft), placed = new Set(inG.flatMap(g => g.players)), loose = d.players.filter(p => !placed.has(p.id));
    const prizes = [s.ld.length ? `Longest drive on ${list(s.ld.map(String))}` : '', s.ntp.length ? `Nearest the pin on ${list(s.ntp.map(String))}` : ''].filter(Boolean);
    page({
      back: backTo(5),
      body: `${d.desc ? `<p class="su-lead">${esc(d.desc)}</p>` : ''}<div class="su-card">
          ${answer('Name', esc(d.name) + (d.starts || d.ends ? `<br>${[d.starts, d.ends].filter(Boolean).map(dayText).join(' to ')}` : ''), 1)}
          ${answer('Game', `${esc(gameName(s))}`, 2)}
          ${d.rounds.map((r, i) => answer(`Round ${i + 1}`, roundText(ctx.app, r), `3:${i}`)).join('')}
          ${answer('Players', `${placed.size} in ${plural(inG.length, 'group')}${inG.length > 1 ? ` (${inG.map(g => g.players.length).join(', ')})` : ''}${loose.length ? `<br>${loose.length} not in a group` : ''}`, 4)}
          ${pairs() && d.players.length > 1 ? answer('Pairs', plural(st.paired.length, 'pair'), 4.5) : ''}
          ${answer('Handicaps', `${s.pct}% of ${s.basis === 'index' ? 'index' : 'course handicap'}${d.rounds.length > 1 ? `<br>${{ off: 'Stay the same all through', hand: 'Changed by hand between rounds', auto: 'Changed automatically between rounds' }[s.change]}` : ''}`, 5)}
          ${answer('Ties and results', `${s.ties === 'share' ? 'Tied players share the place' : 'Ties go to countback'}<br>${s.lock === 'closed' ? 'Locked when a round is closed' : 'Locked when the tournament finishes'}`, 5)}
          ${answer(DUAL_TITLE, s.dual ? 'On, two scorers in each group' : 'Off, one phone for each group', 5)}
          ${answer('Prizes', prizes.join('<br>') || 'None', 5)}
        </div>
        ${notesHtml(warn)}${loose.length ? `<div class="su-note is-amber"><b>${plural(loose.length, 'player')} without a group</b><span>${esc(list(loose.map(p => p.name)))}. You can put them in a group after you publish.</span></div>` : ''}
        ${warn.length || loose.length ? '<button type="button" class="su-second tn-wide" data-a="groups">Change the groups</button>' : ''}
        ${d.rounds[0].course ? '<button type="button" class="su-second tn-wide" data-a="shots">See handicaps and shots by hole</button>' : ''}
        <p class="su-err" id="tw-pub"></p>`,
      foot: footer(publishing ? 'Publishing…' : 'Publish tournament', { why: stop.length ? `Group${stop.length > 1 ? 's' : ''} ${list(stop.map(x => x.id.slice(1)))} can’t be scored with an odd number` : '', note: 'You get a code and link to share' }),
      on: { edit: jump, groups: () => jump('4'), shots: () => ctx.shots({ settings: s, round: d.rounds[0], groups: inG, players: d.players, back: draw, title: 'Handicaps, round 1' }), next: publish },
    });
  }
  async function publish(_, btn) {
    if (publishing) return;
    publishing = true; btn.disabled = true; btn.textContent = 'Publishing…';
    try {
      const rounds = d.rounds.map((r, i) => ({ ...r, n: i + 1, groups: i ? [] : st.groups.filter(g => g.players.length) }));
      await ctx.create({ name: d.name.trim(), desc: d.desc.trim(), starts: d.starts, ends: d.ends, settings: { ...d.settings, size: MAX_ON_PHONE }, rounds, players: d.players }, d.me, !!d.second);
      clearDraft();
    } catch (e) {
      const el = document.getElementById('tw-pub');
      if (el) el.textContent = e.message;
      if (btn.isConnected) { btn.disabled = false; btn.textContent = 'Publish tournament'; }
    } finally { publishing = false; }
  }

  function draw() {
    if (d.step > 2 && !game()) d.step = 2;
    if (d.step > 3 && !d.rounds[0].course) d.step = 3;
    // The game or the players were changed from the review, so the pairs are no longer all made
    if (d.step > 4.5 && pairs() && whyNot(st.groups.filter(g => g.players.length).map(g => sectionOf(g.id, g.players, st.paired)), String)) { d.back = d.step === 6; d.step = 4.5; }
    ({ 1: details, 2: format, 3: courses, 4: players, 4.5: pairsPage, 5: options, 6: review }[d.step] ?? details)();
  }
  draw();
}

export function shuffle(a) {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
