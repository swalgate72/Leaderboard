// ================================================================
// LEADERBOARD — js/tourn-setup.js
// Setting up a tournament: details, format, courses, players and groups, options, review.
// js/tournament.js owns the pages and storage and passes in ctx. The parts for courses,
// groups and options are used again by the organiser controls.
// ================================================================

import { ALLOWANCES, MODE_LABELS, RELIEF, gameById, isPairsGame, isScramble, isShamble, driveChoices, usualDrives, mostDrives } from './formats.js?v=20261226b';
import { esc, plural, list, gameDefaults, shotsByHole, cardProblem, openRules } from './setup.js?v=20261226b';
import { tourneyGames, tourneyModes, makeGroups, isTeamGame, ownBall, holesOf, handicapFor, gameName, pairsOf } from './standings.js?v=20261226b';
import { shortNames } from '../scoring.js?v=20261226b';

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
export const snapCourse = (c, tee) => (c && tee ? { id: c.id, name: c.name, ...(c.sharedId ? { sharedId: c.sharedId } : {}), version: c.version ?? 1, ...(c.provisional ? { provisional: true } : {}),
  tee: { name: tee.name, par: tee.par.map(Number), si: tee.si.map(Number), yards: tee.yards?.some(y => y) ? tee.yards.map(y => Number(y) || 0) : [], courseRating: tee.courseRating ?? null, slopeRating: tee.slopeRating ?? null } } : null);
export const courseProblem = r => { const { offset, count } = holesOf(r); return r.course ? cardProblem(r.course.tee, offset, count) : null; };

const DRAFT = 'lb-tourn-draft';
export const readDraft  = () => { try { const d = JSON.parse(localStorage.getItem(DRAFT)); return d?.v === 2 ? d : null; } catch { return null; } };
export const clearDraft = () => { try { localStorage.removeItem(DRAFT); } catch {} };
const saveDraft = d => { try { localStorage.setItem(DRAFT, JSON.stringify(d)); } catch {} };

export const label = (text, right = '') => `<div class="su-label"><span>${text}</span>${right ? `<span>${right}</span>` : ''}</div>`;
export const seg = (key, items, value, extra = '') => `<div class="su-seg" data-seg="${key}"${extra}>${items.map(([v, t]) => `<button type="button" data-v="${esc(v)}" class="${String(v) === String(value) ? 'active' : ''}" aria-pressed="${String(v) === String(value)}">${esc(t)}</button>`).join('')}</div>`;
export const footer = (text, { why = '', note = '', a = 'next' } = {}) => `<footer class="su-foot"><button type="button" class="su-next" data-a="${a}"${why ? ' disabled' : ''}>${esc(text)}</button>${why || note ? `<small>${esc(why || note)}</small>` : ''}</footer>`;
const optRow = (title, text, value, a) => `<div class="su-row"><span class="su-id"><b>${title}</b><small>${text}</small></span><button type="button" class="su-pill" data-a="${a}">${esc(value)}</button></div>`;

// ── Rounds: course, tees, holes and date ─────────────────────────
// locked(r) → a round that has started can't be changed
export function roundsPart(ctx, d, redraw, { locked = () => false, max = 8 } = {}) {
  const { app, sheet, closeSheet } = ctx;
  const live = r => app.courses().find(c => c.id === r.course?.id || (r.course?.sharedId && c.sharedId === r.course.sharedId));
  const teesOf = r => live(r)?.tees ?? (r.course ? [r.course.tee] : []);
  const prov = r => (app.provisional(r.course) ? app.badge : '');
  // The course has been corrected since this round was set up
  const newer = r => r.course && (live(r)?.version ?? 0) > (r.course.version ?? 1) && live(r).tees.some(t => t.name === r.course.tee.name);
  const pick = i => ctx.pickCourse(c => {
    const set = r => { r.course = c ? snapCourse(c, c.tees[app.lastTee(c)] ?? c.tees[0]) : null; };
    if (d.same) d.rounds.filter(r => !locked(r)).forEach(set); else set(d.rounds[i]);
    redraw();
  });
  const each = (i, fn) => { (d.same ? d.rounds.filter(r => !locked(r)) : [d.rounds[i]]).forEach(fn); redraw(); };
  const html = `
    ${d.rounds.length > 1 ? `${seg('same', [['1', 'Same course'], ['', 'Different courses']], d.same ? '1' : '')}` : ''}
    ${d.rounds.map((r, i) => {
      if (locked(r)) return `<div class="su-card tn-round"><div class="su-row"><span class="su-id"><b>Round ${i + 1}, ${esc(r.course?.name ?? 'no course')}</b><small>${r.status === 'closed' ? 'Closed' : 'Started, so it can’t be changed'}</small></span></div></div>`;
      const wrong = courseProblem(r);
      return `<div class="su-card tn-round">
        <div class="su-row"><span class="su-id"><b>Round ${i + 1}${r.course ? `, ${esc(r.course.name)}` : ''}</b><small>${r.course ? '' : i ? 'Course not picked yet' : 'Pick a course to carry on'}</small>${prov(r)}</span>
          <button type="button" class="su-pill${r.course ? '' : ' is-dark'}" data-a="course" data-v="${i}">${r.course ? 'Change' : 'Pick course'}</button></div>
        ${r.course ? seg(`tee${i}`, teesOf(r).map((t, k) => [k, t.name]), teesOf(r).findIndex(t => t.name === r.course.tee.name)) : ''}
        ${seg(`holes${i}`, [['18', '18 holes'], ['front9', 'Front 9'], ['back9', 'Back 9']], r.holes)}
        <label class="su-field tn-date"><span>Date, optional</span><input type="date" data-date="${i}" value="${esc(r.date ?? '')}"></label>
        ${wrong ? `<div class="su-note is-amber"><b>Check this course</b><span>${esc(wrong.text)}</span></div>` : ''}
        ${newer(r) ? `<div class="su-note is-lime"><b>This course has been corrected</b><span>This round still has the card from before.</span></div><button type="button" class="su-second tn-wide" data-a="newCard" data-v="${i}">Use the corrected card</button>` : ''}
        ${i > 0 && i === d.rounds.length - 1 ? `<button type="button" class="tn-link" data-a="dropRound" data-v="${i}">Take out round ${i + 1}</button>` : ''}
      </div>`;
    }).join('')}
    ${d.rounds.length < max ? '<button type="button" class="su-second tn-wide" data-a="addRound">Add a round</button>' : ''}
    ${d.rounds.length > 1 ? '<p class="su-lead su-gap">You can leave a later course blank and pick it when that round starts.</p>' : ''}`;
  const segs = { same: v => { d.same = !!v; if (d.same) { const a = d.rounds.find(r => !locked(r)); d.rounds.filter(r => !locked(r)).forEach(r => { r.course = a.course; r.holes = a.holes; }); } redraw(); } };
  d.rounds.forEach((_, i) => {
    segs[`tee${i}`] = v => { const c = live(d.rounds[i]) ?? d.rounds[i].course, t = teesOf(d.rounds[i])[Number(v)]; each(i, r => { r.course = snapCourse(c, t); }); };
    segs[`holes${i}`] = v => each(i, r => { r.holes = v === '18' ? 18 : v; });
  });
  return {
    html, segs,
    on: {
      course: v => pick(Number(v)),
      newCard: v => { const { course } = d.rounds[Number(v)], c = live({ course }); each(Number(v), r => { if (r.course?.id === course.id) r.course = snapCourse(c, c.tees.find(t => t.name === r.course.tee.name) ?? c.tees[0]); }); },
      addRound: () => { const last = d.rounds[d.rounds.length - 1]; d.rounds.push({ n: d.rounds.length + 1, status: 'open', holes: last.holes, date: null, course: d.same ? last.course : null, groups: [] }); redraw(); },
      dropRound: () => { d.rounds.pop(); redraw(); },
    },
    wire: el => el.querySelectorAll('[data-date]').forEach(x => x.addEventListener('change', () => { d.rounds[Number(x.dataset.date)].date = x.value || null; ctx.saved?.(); })),
    why: !d.rounds[0].course ? 'Pick a course for round 1' : d.rounds.some(r => courseProblem(r)?.blocked) ? 'One of these courses can’t be scored yet' : '',
  };
}

/**
 * Set one group's tee time. The groups after it follow ten minutes apart, as long as they are
 * empty or still hold the time this filled in before. A time typed for a group is left alone.
 */
export function fillTimes(groups, at, time) {
  const plus = (from, i) => {
    if (!from) return '';
    const [h, m] = from.split(':').map(Number), t = (h * 60 + m + i * 10) % 1440;
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  };
  const was = groups[at].time ?? '';
  groups[at].time = time;
  if (!time) return;
  for (let i = at + 1; i < groups.length; i++) {
    if ((groups[i].time ?? '') !== plus(was, i - at)) break;
    groups[i].time = plus(time, i - at);
  }
}

// ── Groups: tap a player, then who to swap with, or a space ──────
// pairs: 'show' puts partners together; 'keep' moves whole pairs, once they have played a round
export function groupsPart(ctx, st, redraw, { players, size, pairs = '', locked = new Set(), times = true, bar = null, add = false }) {
  const name = firstNames(players), byId = new Map(players.map(p => [p.id, p])), g = st.groups;
  const placed = new Set(g.flatMap(x => x.players)), loose = players.filter(p => !placed.has(p.id)).map(p => p.id);
  const whole = pairs === 'keep', unit = id => { if (!whole) return [id]; const at = g.find(x => x.players.includes(id)); return at ? pairsOf(at.players).find(p => p.includes(id)) : [id]; };
  const on = id => st.picked && unit(st.picked).includes(id);
  const chip = id => `<button type="button" class="tn-chip${on(id) ? ' is-on' : ''}" data-a="chip" data-v="${id}" aria-pressed="${!!on(id)}"><b>${esc(name(id))}</b> <small>${ctx.app.fmtIndex(byId.get(id)?.adj ?? byId.get(id)?.hcp)}</small></button>`;
  const space = (gid, n) => `<button type="button" class="tn-chip is-space" data-a="space" data-v="${gid}">${st.picked ? 'Move here' : add ? 'Add player' : n > 1 ? `${n} spaces` : '1 space'}</button>`;
  const used = g.filter(x => x.players.length || !x.fixed);
  const html = `
    ${st.picked ? `<div class="su-note is-lime"><b>${esc(list(unit(st.picked).map(name)))} picked. Tap who to swap with.</b><span>Swaps can be inside a group or across groups.</span>
      <div class="tn-bar">${bar ? bar(st.picked) : ''}${placed.has(st.picked) ? '<button type="button" class="su-pill" data-a="out">Leave out of the groups</button>' : ''}</div></div>` : ''}
    ${used.map(x => {
      const shut = locked.has(x.id), left = size - x.players.length, no = x.id.slice(1);
      const cells = pairs ? [0, 1].map(s => `<div><small class="tn-pairname">Pair ${s + 1}</small>${x.players.slice(s * 2, s * 2 + 2).map(chip).join('')}${!shut && left > 0 && x.players.length < s * 2 + 2 && x.players.length >= s * 2 ? space(x.id, left) : ''}</div>`).join('') : x.players.map(chip).join('') + (!shut && left > 0 ? space(x.id, left) : '');
      return `<div class="su-card tn-group${shut ? ' is-shut' : ''}"><div class="tn-group-top"><b>Group ${no}</b>
        ${times && !shut ? `<label><input type="time" data-time="${x.id}" value="${esc(x.time ?? '')}" aria-label="Tee time for group ${no}"></label>` : `<span>${esc(x.time ?? '')}</span>`}
        <em class="tn-tag${left > 0 ? ' is-amber' : ''}">${shut ? 'Started' : `${x.players.length} of ${size}`}</em></div>
        <div class="tn-chips${pairs ? ' is-pairs' : ''}">${cells}</div></div>`;
    }).join('')}
    ${loose.length ? `${label('Not in a group')}<div class="su-card tn-group"><div class="tn-chips">${loose.map(chip).join('')}</div></div>` : ''}`;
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
        st.picked = null; ctx.saved?.(); redraw();
      },
      space: gid => {
        const to = g.find(x => x.id === gid);
        if (!st.picked) { if (add) add(gid); return; }
        const move = unit(st.picked);
        if (to.players.filter(x => !move.includes(x)).length + move.length > size) return;
        g.forEach(x => { x.players = x.players.filter(p => !move.includes(p)); });
        to.players.push(...move);
        st.picked = null; ctx.saved?.(); redraw();
      },
      out: () => { const move = unit(st.picked); g.forEach(x => { x.players = x.players.filter(p => !move.includes(p)); }); st.picked = null; ctx.saved?.(); redraw(); },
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

// ── Adding players: friends or a guest ───────────────────────────
// done(players) gets the people picked, as { name, hcp }
export function addPage(ctx, { taken, back, done, title = 'Add players', one = false, guest = false }) {
  const { app } = ctx, st = { tab: app.friends().length && !guest ? 'friends' : 'guest', q: '', name: '', index: '', picked: new Set() };
  const has = n => taken().some(t => t.trim().toLowerCase() === String(n).trim().toLowerCase());
  const friends = [...app.friends()].sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0) || String(a.name).localeCompare(String(b.name)));
  const missing = x => x.hcp == null || x.hcp === '';
  const draw = () => {
    const guest = st.tab === 'guest';
    ctx.page({
      key: `add-${st.tab}`, title, meta: guest ? 'A guest needs no account' : 'Tap everyone who is playing', back,
      body: `${seg('tab', [['friends', 'Friends'], ['guest', 'Guest']], st.tab)}
        ${guest ? `<label class="su-field"><span>Guest name</span><input id="tg-name" type="text" autocomplete="off" autocapitalize="words" maxlength="40" value="${esc(st.name)}"></label>
          <label class="su-field"><span>Handicap index</span><input id="tg-index" type="text" inputmode="decimal" autocomplete="off" value="${esc(st.index)}"></label><p class="su-err" id="tg-err"></p>`
    : friends.length ? `<label class="su-field"><input id="tg-q" type="search" placeholder="Search friends" autocomplete="off" value="${esc(st.q)}" aria-label="Search friends"></label>
          <div class="su-card" id="tg-list">${friends.map((x, i) => (has(x.name) ? `<div class="su-row"><span class="su-id"><b>${esc(x.name)}</b><small>Already added</small></span></div>`
      : `<button type="button" class="su-row tn-tick" role="checkbox" aria-checked="${st.picked.has(i)}" data-a="tick" data-v="${i}"><i></i><span class="su-id"><b>${esc(x.name)}</b><small>${missing(x) ? 'Handicap not set' : `Handicap ${app.fmtIndex(x.hcp)}`}</small></span></button>`)).join('')}</div>`
      : '<div class="empty-card"><b>No friends yet</b><p>Add a guest, or share the code later and players can add themselves.</p></div>'}`,
      foot: guest ? footer('Add guest') : footer(st.picked.size ? `Add ${plural(st.picked.size, 'player')}` : 'Add players', { why: st.picked.size ? '' : 'Tap a friend first' }),
      segs: { tab: v => { st.tab = v; draw(); } },
      on: {
        tick: v => {
          const i = Number(v), x = friends[i];
          if (st.picked.has(i)) { st.picked.delete(i); draw(); return; }
          const go = () => { if (one) st.picked.clear(); st.picked.add(i); draw(); };
          if (!missing(x)) { go(); return; }
          ctx.askIndex(x.name, '', h => { friends[i] = { ...x, hcp: h }; go(); });
        },
        next: () => {
          if (!guest) { done([...st.picked].map(i => ({ name: friends[i].name.trim().slice(0, 40), hcp: Number(friends[i].hcp) || 0 }))); return; }
          const name = st.name.trim().replace(/\s+/g, ' '), hcp = app.parseIndex(st.index), err = document.getElementById('tg-err');
          if (!name) { err.textContent = 'Enter a name.'; return; }
          if (has(name)) { err.textContent = `${name} is already in. Add an initial to tell them apart.`; return; }
          if (hcp == null) { err.textContent = 'Enter an index up to 54, such as 12.4.'; return; }
          app.saveGuest(name, hcp); done([{ name, hcp }]);
        },
      },
      wire: el => {
        const q = el.querySelector('#tg-q'), rows = el.querySelectorAll('#tg-list .su-row');
        const filter = () => rows.forEach((r, i) => { r.style.display = app.nameMatches(friends[i].name, st.q) ? '' : 'none'; });
        q?.addEventListener('input', () => { st.q = q.value; filter(); }); if (q) filter();
        el.querySelector('#tg-name')?.addEventListener('input', e => { st.name = e.target.value; });
        el.querySelector('#tg-index')?.addEventListener('input', e => { st.index = e.target.value; });
      },
    });
  };
  draw();
}

// ── Options ──────────────────────────────────────────────────────
export function optionsPart(ctx, d, redraw, { scoring = true } = {}) {
  const s = d.settings, g = gameById(s.game), { sheet, closeSheet } = ctx, pairs = isPairsGame(g), size = pairs ? 2 : s.size;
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
  return `<div class="su-card su-shots">${units.map(u => `<div><div class="su-shots-top"><b>${esc(list(u.players.map(i => name(who[i].id))))}</b><b>${plural(u.total, 'shot')}</b></div>
    ${count < 18 ? `<p>Playing handicap ${u.hcp}, over 18 holes</p>` : ''}    ${Object.entries(u.on).sort((a, b) => b[0] - a[0]).map(([n, h]) => `<p class="is-got"><b>${plural(Number(n), 'shot')}</b> on ${h.join(', ')}</p>`).join('') || '<p>No shots on any hole</p>'}</div>`).join('')}</div>`;
}

// ================================================================
// THE SIX STEPS
// ================================================================
const STEPS = ['', 'details', 'format', 'courses and rounds', 'players and groups', 'options', 'review'];

export function startWizard(ctx, { resume = false } = {}) {
  const { app } = ctx;
  let d = resume ? readDraft() : null;
  if (!d) {
    const me = app.me(), home = app.homeCourse();
    d = {
      v: 2, step: 1, name: '', desc: '', starts: null, ends: null, same: true, size: 4, me: null, players: [], groups: [],
      settings: { game: null, change: 'off', ties: 'countback', lock: 'closed', ld: [], ntp: [], size: 4 },
      rounds: [{ n: 1, status: 'open', holes: 18, date: null, course: home ? snapCourse(home, home.tees[app.lastTee(home)] ?? home.tees[0]) : null, groups: [] }],
    };
    if (me) { d.me = newId(); d.players.push({ id: d.me, name: me.name, hcp: me.hcp }); }
  }
  const st = { picked: null, groups: d.groups };
  const save = () => { d.groups = st.groups; saveDraft(d); };
  const wctx = { ...ctx, saved: save };
  const game = () => gameById(d.settings.game), pairs = () => isPairsGame(game());
  const go = step => { d.step = step; st.picked = null; save(); draw(); };
  const regroup = () => { st.groups = makeGroups(d.players.map(p => p.id), d.size, game(), st.groups); st.picked = null; save(); };
  const page = p => ctx.page({ title: 'New tournament', meta: `Step ${Math.floor(d.step)} of 6, ${d.step === 4.5 ? 'pairs' : STEPS[Math.floor(d.step)]}`, step: Math.floor(d.step), ...p, key: `new${d.step}` });
  let publishing = false;

  function details() {
    const more = d.rounds.length > 4 || d.more;
    page({
      back: ctx.hub,
      body: `<label class="su-field"><span>Tournament name</span><input id="tw-name" type="text" maxlength="60" autocapitalize="words" autocomplete="off" value="${esc(d.name)}"></label>
        <label class="su-field"><span>Description, optional</span><input id="tw-desc" type="text" maxlength="300" autocomplete="off" placeholder="Anything players should know" value="${esc(d.desc)}"></label>
        <div class="su-two"><label class="su-field"><span>Starts, optional</span><input id="tw-starts" type="date" value="${esc(d.starts ?? '')}"></label><label class="su-field"><span>Ends, optional</span><input id="tw-ends" type="date" value="${esc(d.ends ?? '')}"></label></div>
        <p class="su-err" id="tw-err"></p>
        ${label('How many rounds?')}${seg('rounds', [[1, 1], [2, 2], [3, 3], [4, 4], ...(more ? [[5, 5], [6, 6], [7, 7], [8, 8]] : [['more', 'More']])], d.rounds.length)}
        ${label('Players in each group')}${seg('size', [[2, 2], [3, 3], [4, 4]], d.size)}
        <p class="su-lead su-gap">Each phone scores one group, so four players is the most.</p>`,
      foot: footer('Next: format'),
      segs: {
        rounds: v => {
          if (v === 'more') { d.more = true; draw(); return; }
          while (d.rounds.length > v) d.rounds.pop();
          while (d.rounds.length < v) d.rounds.push({ n: d.rounds.length + 1, status: 'open', holes: d.rounds[0].holes, date: null, course: d.same ? d.rounds[0].course : null, groups: [] });
          save(); draw();
        },
        size: v => {
          d.size = Number(v); d.settings.size = d.size;
          if (game() && !tourneyGames(d.size).includes(game())) d.settings.game = null;
          regroup(); draw();
        },
      },
      on: {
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

  function format() {
    const games = tourneyGames(d.size), tabs = [['solo', 'Individual'], ['pairs', 'Pairs'], ['teams', 'Teams']];
    page({
      back: () => go(1),
      body: `${tabs.map(([id, title]) => {
        const some = games.filter(g => g.tab === id);
        return some.length ? `${label(title)}${some.map(g => `<div class="game-card${g.id === d.settings.game ? ' is-on' : ''}"><button type="button" class="game-go" data-a="game" data-v="${g.id}"><span class="game-top"><b>${g.title}</b></span><span class="game-line">${g.line}</span></button>
          <button type="button" class="info-btn" data-a="info" data-v="${g.id}" aria-label="${g.title} rules">i</button></div>`).join('')}` : '';
      }).join('')}
        ${d.size !== 4 ? '<p class="su-lead su-gap">Pairs games need groups of four.</p>' : ''}`,
      foot: footer('Next: courses', { why: game() ? '' : 'Pick a format' }),
      on: {
        info: v => openRules(gameById(v)),
        game: v => {
          if (d.settings.game !== v) {
            const { size: _s, ...def } = gameDefaults(gameById(v)), { game: _g, mode, pct, basis, method, count, minDrives, relief, drives, drives3 } = def;
            Object.assign(d.settings, { game: v, mode: mode ? 'stableford' : null, pct, basis, method, count, minDrives, relief, drives, drives3 });
            if (!ownBall(gameById(v)) && d.settings.change === 'auto') d.settings.change = 'off';
            regroup();
          }
          draw();
        },
        next: () => go(3),
      },
    });
  }

  function courses() {
    const part = roundsPart(wctx, d, () => { save(); draw(); });
    page({ back: () => go(2), body: part.html, foot: footer('Next: players', { why: part.why }), segs: part.segs, on: { ...part.on, next: () => go(4) }, wire: part.wire });
  }

  const addTo = (gid, guest = false) => addPage(ctx, {
    guest,
    taken: () => d.players.map(p => p.name), back: draw,
    done: more => {
      more.forEach(p => {
        const id = newId(); d.players.push({ id, ...p });
        const to = st.groups.find(x => x.id === gid && x.players.length < d.size) ?? st.groups.find(x => x.players.length < d.size);
        if (to) to.players.push(id); else st.groups.push({ id: `g${st.groups.length + 1}`, time: '', players: [id] });
      });
      // Even the groups out while nobody has been moved by hand
      if (!d.moved) regroup();
      save(); draw();
    },
  });
  function players() {
    const n = d.players.length, inG = st.groups.filter(g => g.players.length).length;
    if (!st.groups.length && n) regroup();
    const part = groupsPart(wctx, st, () => { d.moved = true; save(); draw(); }, {
      players: d.players, size: d.size, add: addTo,
      bar: () => '<button type="button" class="su-pill" data-a="hcp">Handicap</button><button type="button" class="su-pill" data-a="remove">Take out</button>',
    });
    page({
      back: () => go(3),
      body: `<div class="su-two tn-first"><button type="button" class="su-pill is-dark" data-a="friends">Add friends</button><button type="button" class="su-pill" data-a="guest">Add guest</button></div>
        ${n ? label(`${plural(n, 'player')} in ${plural(inG, 'group')}`, n > 1 ? 'Tap a player to move them' : '') : ''}
        ${part.html}
        ${n > d.size ? '<button type="button" class="su-second tn-wide" data-a="mix">Mix up the groups</button>' : ''}
        <p class="su-lead su-gap">Players can also join later with the code.</p>`,
      foot: footer(pairs() ? 'Next: pairs' : 'Next: options', { why: n ? '' : 'Add at least one player' }),
      on: {
        ...part.on, friends: () => addTo(null), guest: () => addTo(null, true),
        mix: () => { d.players = shuffle(d.players); regroup(); draw(); },
        hcp: () => { const p = d.players.find(x => x.id === st.picked); ctx.askIndex(p.name, app.fmtIndex(p.hcp), h => { p.hcp = h; st.picked = null; save(); draw(); }); },
        remove: () => { const id = st.picked; d.players = d.players.filter(p => p.id !== id); if (id === d.me) d.me = null; st.groups.forEach(g => { g.players = g.players.filter(p => p !== id); }); st.groups = st.groups.filter(g => g.players.length).map((g, i) => ({ ...g, id: `g${i + 1}` })); st.picked = null; save(); draw(); },
        next: () => go(pairs() ? 4.5 : 5),
      },
      wire: part.wire,
    });
  }

  function pairsPage() {
    const part = groupsPart(wctx, st, () => { d.moved = true; save(); draw(); }, { players: d.players, size: 4, pairs: 'show', times: false });
    const short = st.groups.filter(g => g.players.length && g.players.length < 4).map(g => g.id.slice(1));
    page({
      back: () => go(4),
      body: `${st.picked ? '' : '<p class="su-lead">Tap a player, then tap who to swap with.</p>'}${part.html}
        <button type="button" class="su-second tn-wide" data-a="mix">Shuffle all pairs</button>
        ${short.length ? `<p class="su-lead su-gap">Group ${list(short)} need${short.length > 1 ? '' : 's'} four players before a pairs game can start.</p>` : ''}`,
      foot: footer('Next: options'),
      on: { ...part.on, mix: () => { const ids = shuffle(st.groups.flatMap(g => g.players)); let at = 0; st.groups.forEach(g => { g.players = ids.slice(at, at += g.players.length); }); d.moved = true; st.picked = null; save(); draw(); }, next: () => go(5) },
    });
  }

  function options() {
    const part = optionsPart({ ...wctx, second: { value: d.second ? 'Yes' : 'Add', run: () => {
      d.second = !d.second; save(); draw();
      if (d.second) ctx.sheet({ title: 'Second organiser', text: 'After you publish, you get a private link to send them. Anyone with that link has the same controls as you.', buttons: [{ label: 'OK', main: true }] });
    } } }, d, draw);
    page({ back: () => go(pairs() ? 4.5 : 4), body: part.html, foot: footer('Next: review'), segs: part.segs, on: { ...part.on, next: () => { d.settings.ld = playable(d.settings.ld); d.settings.ntp = playable(d.settings.ntp); go(6); } } });
  }
  const playable = holes => holes.filter(h => d.rounds.some(r => { const { offset, count } = holesOf(r); return h > offset && h <= offset + count; }));

  function review() {
    const s = d.settings, n = d.players.length, inG = st.groups.filter(g => g.players.length), short = inG.filter(g => g.players.length < d.size);
    const row = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
    const prizes = [s.ld.length ? `Longest drive on ${list(s.ld.map(String))}` : '', s.ntp.length ? `Nearest the pin on ${list(s.ntp.map(String))}` : ''].filter(Boolean);
    page({
      back: () => go(5),
      body: `<h2 class="tn-name">${esc(d.name)}</h2>${d.desc ? `<p class="su-lead">${esc(d.desc)}</p>` : ''}
        <dl class="su-card tn-facts">
          ${row('Format', `${esc(gameName(s))}, ${s.pct}% of ${s.basis === 'index' ? 'index' : 'course handicap'}`)}
          ${d.rounds.map((r, i) => row(`Round ${i + 1}`, `${r.course ? `${esc(r.course.name)}, ${esc(r.course.tee.name)}, ${holesText(r.holes)}${ctx.app.provisional(r.course) ? `<br>${ctx.app.badge}` : ''}` : 'Course to be picked'}${r.date ? `<br>${dayText(r.date)}` : ''}`)).join('')}
          ${row('Players', `${n} in ${plural(inG.length, 'group')} of up to ${d.size}`)}
          ${d.rounds.length > 1 ? row('Handicaps', { off: 'Stay the same all through', hand: 'Changed by hand between rounds', auto: 'Changed automatically between rounds' }[s.change]) : ''}
          ${row('Ties', s.ties === 'share' ? 'Share the place' : 'Countback')}
          ${row('Results', s.lock === 'closed' ? 'Locked when a round is closed' : 'Locked when the tournament finishes')}
          ${prizes.length ? row('Prizes', prizes.join('<br>')) : ''}
        </dl>
        ${short.length ? `<div class="su-note is-amber"><b>Group ${list(short.map(g => g.id.slice(1)))} ${short.length > 1 ? 'have spaces' : 'has a space'}</b><span>You can publish now and fill ${short.length > 1 ? 'them' : 'it'} later.</span></div>` : ''}
        ${d.rounds[0].course ? '<button type="button" class="su-second tn-wide" data-a="shots">See handicaps and shots by hole</button>' : ''}
        <p class="su-err" id="tw-pub"></p>`,
      foot: footer(publishing ? 'Publishing…' : 'Publish tournament', { note: 'You get a code and link to share' }),
      on: { shots: () => ctx.shots({ settings: s, round: d.rounds[0], groups: inG, players: d.players, back: draw, title: 'Handicaps, round 1' }), next: publish },
    });
  }
  async function publish(_, btn) {
    if (publishing) return;
    publishing = true; btn.disabled = true; btn.textContent = 'Publishing…';
    try {
      const rounds = d.rounds.map((r, i) => ({ ...r, n: i + 1, groups: i ? [] : st.groups.filter(g => g.players.length) }));
      await ctx.create({ name: d.name.trim(), desc: d.desc.trim(), starts: d.starts, ends: d.ends, settings: { ...d.settings, size: d.size }, rounds, players: d.players }, d.me, !!d.second);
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
    ({ 1: details, 2: format, 3: courses, 4: players, 4.5: pairsPage, 5: options, 6: review }[d.step] ?? details)();
  }
  draw();
}

export function shuffle(a) {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
