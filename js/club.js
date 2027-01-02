// ================================================================
// LEADERBOARD — js/club.js
// What a Club Match has on top of a Ryder Cup: clubs with a colour and a crest, a sponsor, handicaps from a club's own
// list, swapping a player before they tee off, assistant captains, and a record of who changed what.
// The parts at the top are also used by the setup pages in js/ryder-setup.js. createClub() is the live pages, and is
// given what it needs as T by js/ryder.js. The server decides who may do what: see Club Match in cloudflare-worker.js.
// ================================================================

import { esc, plural, list, gate } from './setup-ui.js?v=20270102b';
import { TEAMS, COLOURS, isClub, coloursOf, other, cupGame, teamIds, sideIds, pickRound, matchState, teeGroupAt } from './cup.js?v=20270102b';
import { currentRound, roundClosed } from './standings.js?v=20270102b';
import { label, seg, footer, newId, firstNames } from './tourn-setup.js?v=20270102b';
import { resultFiles, giveFile, base64 } from './club-file.js?v=20270102b';
import { readList, canRead, peopleIn, matchList, cdhOf, emailOf } from './handicap-file.js?v=20270102b';
import { shrinkPicture, asData } from './club-picture.js?v=20270102b';
import { clubCourse } from './course-sync.js?v=20270102b';
import { logoOf, keepLogo, teamsOf, teamNamed, sameName } from './team-store.js?v=20270102b';

const $ = id => document.getElementById(id);
const tidy = s => String(s ?? '').trim().replace(/\s+/g, ' ');
const dayTime = at => new Date(at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** A crest or logo. Nothing is shown while there is none, or if it can't be fetched. */
export const picture = (url, cls = '') => (url ? `<img class="club-crest${cls ? ` ${cls}` : ''}" src="${esc(url)}" alt="" decoding="async">` : '');
if (typeof document !== 'undefined') document.addEventListener('error', e => { if (e.target?.classList?.contains('club-crest')) { e.target.hidden = true; e.target.parentElement?.classList.remove('is-in'); } }, true);

/** A team's logo on its card while scoring. Its initials on the team's colour show until the logo is in, or if there is none. */
const loaded = new Set();   // so that a logo already seen does not blink at each new hole
export const teamBadge = (url, letters, side) => `<span class="team-badge is-${side}${url && loaded.has(url) ? ' is-in' : ''}" aria-hidden="true"><i>${esc(letters)}</i>${picture(url)}</span>`;
if (typeof document !== 'undefined') document.addEventListener('load', e => {
  const at = e.target?.classList?.contains('club-crest') && e.target.parentElement;
  if (at && at.classList.contains('team-badge')) { loaded.add(e.target.getAttribute('src')); at.classList.add('is-in'); }
}, true);

/** Shows two clubs in their own colours on every page, or puts Blue and Red back. */
export function dress(cup) {
  const at = document.documentElement.style, set = coloursOf(cup);
  ['--cup-blue', '--cup-red', '--cup-blue-tint', '--cup-red-tint'].forEach(k => { if (set[k]) at.setProperty(k, set[k]); else at.removeProperty(k); });
}

// ── Logos that fill themselves in ────────────────────────────────
// A club's logo comes from its course in the library. Where that has none, a captain's own club gets the last logo they
// uploaded, or the one saved with their team of that name (js/team-store.js), which also goes before the logo of a course
// that is only where the match is played. Any of them can be changed or taken off for one match.
export const courseLogoUrl = (app, c) => (/^[0-9a-f]{12}$/.test(c?.logo ?? '') ? `${app.workerUrl}/courses/logo/${c.logo}` : '');
/** The library course of a team: the one it was picked from the club list with, or the one its name says. */
const courseOf = (t, courses) => { const c = t.course && courses.find(x => x.id === t.course); return c?.logo ? c : clubCourse(t.name, courses) ?? c ?? null; };
/** The team whose logo is this person's own: the one they captain, otherwise the home club. */
export const ownTeam = (teams, me) => TEAMS.find(k => me && teams[k].captain?.id === me) ?? 'blue';
/** The library logo of each club: the one on the course with its name or, for the home club, the one on the first round's course. */
export function courseLogos(teams, course, courses) {
  const named = TEAMS.map(k => courseOf(teams[k], courses)), [home, away] = named.map(c => c?.logo ?? null);
  const here = named[0] ? null : courses.find(c => c.id === course?.id)?.logo ?? course?.logo ?? null;
  return { blue: home ?? (here === away ? null : here), red: away };
}
/**
 * Fills in the logos that nobody has chosen, and moves the ones filled in before when the course or the captain changes.
 * Says whether anything changed. A picture that was uploaded, or taken off, is left alone.
 */
export async function fillLogos(app, teams, { course = null, me = null, own = true } = {}) {
  const from = courseLogos(teams, course, app.courses()), free = k => teams[k].art === undefined || (teams[k].art && teams[k].auto), mine = ownTeam(teams, me), saved = own ? await logoOf(app, teams[mine].name) : null;
  const ofTeam = own && !!teamNamed(await teamsOf(app), teams[mine].name)?.logo && !courseOf(teams[mine], app.courses())?.logo;
  let changed = false;
  for (const k of TEAMS) {
    const auto = k === mine && ofTeam ? 'mine' : from[k] ?? (k === mine && saved ? 'mine' : null);
    if (!free(k) || (teams[k].auto ?? null) === auto && (auto !== 'mine' || teams[k].art === saved)) continue;
    const art = auto === 'mine' ? saved : auto && await asData(courseLogoUrl(app, { logo: auto })).catch(() => null);
    if (auto && !art || !free(k)) continue;   // no signal: tried again on the next page. Or they chose one meanwhile
    if (auto) Object.assign(teams[k], { art, auto }); else { delete teams[k].art; delete teams[k].auto; }
    changed = true;
  }
  return changed;
}

// ── The clubs themselves: names, colours, crests, sponsor ────────
// A team's art is undefined until it is touched and null once taken off. up = uploaded here.
// auto = it was filled in: 'mine' for the saved logo, or the version of a library one.
/** What opens the club list, showing the club chosen. */
export const clubButton = (name, k = '') => `<div class="su-field"><span>Club</span><button type="button" class="club-pick" data-a="pickClub" data-v="${k}"><b${tidy(name) ? '' : ' class="is-empty"'}>${esc(tidy(name) || 'Choose a club')}</b><i aria-hidden="true"></i></button></div>`;
// x = { teams: { blue, red: { name, short, colour, art } }, sponsor: { name, art } }. url(slot) = the picture to show now.
export const clubsWhy = x => { const [a, b] = TEAMS.map(k => tidy(x.teams[k].name).toLowerCase()); return !a ? 'Choose the home club to continue' : !b ? 'Choose the away club to continue' : a === b ? 'Choose two different clubs' : ''; };
/** A club has been chosen for a team. v: { name, short?, colour?, course? }. A logo that went with the club before goes too. */
export function setClub(t, v, short) {
  if (tidy(t.name) && !sameName(t.name, v.name)) { delete t.art; delete t.up; delete t.auto; }
  t.name = tidy(v.name).slice(0, 24); t.short = v.short || short(t.name); if (v.colour) t.colour = v.colour;
  if (v.course) t.course = v.course; else delete t.course;
}
// pick(k) opens the club list for one of them
export function clubsPart({ x, url, saved, redraw, pick, forget = null, fail, ready = () => {} }) {
  const shown = k => tidy(x.teams[k].name) || (k === 'blue' ? 'Home club' : 'Away club');
  const art = (slot, what) => { const now = url(slot); return `<label class="club-up">${now ? picture(now) : '<i aria-hidden="true">+</i>'}<span>${now ? `Change ${what}` : `Add ${what}`}</span><input type="file" accept="image/*" data-art="${slot}"></label>${now ? `<button type="button" class="club-off" data-a="noArt" data-v="${slot}">Take off</button>` : ''}`; };
  return {
    html: `${TEAMS.map(k => `<section class="su-card club-edit is-${k}"><header>${k === 'blue' ? 'Home club' : 'Away club'}</header><div class="club-who"><div>${art(k, 'crest')}</div><div>
        ${clubButton(x.teams[k].name, k)}
        <label class="su-field"><span>On the board, up to 4 letters</span><input data-short="${k}" type="text" maxlength="4" autocapitalize="characters" autocomplete="off" value="${esc(x.teams[k].short)}"></label></div></div>
        <div class="club-swatches" role="group" aria-label="Team colour">${COLOURS.map(([name, hex]) => { const on = x.teams[k].colour === hex, theirs = x.teams[other(k)].colour === hex; return `<button type="button" data-a="colour" data-v="${k}:${hex}" style="background:${hex}" aria-pressed="${on}" aria-label="${name}${theirs ? `, used by ${esc(shown(other(k)))}` : ''}"${theirs ? ' disabled' : ''}></button>`; }).join('')}</div>
        <p class="club-colour">${COLOURS.find(c => c[1] === x.teams[k].colour)?.[0] ?? ''}. Crossed out means the other club has it.</p>${x.teams[k].auto ? `<p class="club-colour club-mine">${x.teams[k].art ? (x.teams[k].auto === 'mine' ? 'This is your saved logo. Changing it here changes it for your next match too.' : 'This logo comes with the course. You can change it for this match.') : x.teams[k].auto !== 'mine' ? 'Taken off this match only.' : 'Taken off this match only. <button type="button" class="tn-link" data-a="forgetLogo">Don’t use it next time either</button>'}</p>` : ''}</section>`).join('')}`,
    sponsor: `${label('Sponsor, optional')}<div class="su-card club-edit"><div class="club-who"><div>${art('sponsor', 'logo')}</div><label class="su-field"><span>Sponsor’s name</span><input data-sponsor type="text" maxlength="40" autocapitalize="words" autocomplete="off" value="${esc(x.sponsor.name)}"></label></div><p class="club-colour">Shown on the live board and the shared result.</p></div>`,
    on: {
      pickClub: pick,
      colour: v => { const [k, hex] = v.split(':'); x.teams[k].colour = hex; dress({ club: true, teams: x.teams }); saved(); redraw(); },
      noArt: slot => { const o = slot === 'sponsor' ? x.sponsor : x.teams[slot]; o.art = null; delete o.up; saved(); redraw(); },
      forgetLogo: () => forget?.(),
    },
    wire: el => {
      el.querySelectorAll('[data-short]').forEach(i => i.addEventListener('input', () => { x.teams[i.dataset.short].short = i.value.trim().toUpperCase(); saved(); }));
      el.querySelector('[data-sponsor]')?.addEventListener('input', e => { x.sponsor.name = e.target.value; saved(); ready(el); });
      el.querySelectorAll('[data-art]').forEach(i => i.addEventListener('change', async () => {
        const file = i.files?.[0]; if (!file) return;
        try { const data = await shrinkPicture(file); const o = i.dataset.art === 'sponsor' ? x.sponsor : x.teams[i.dataset.art]; o.art = data; if (o !== x.sponsor) { o.up = true; delete o.auto; } saved(); if (i.isConnected) redraw(); } catch (e) { fail(e.message); i.value = ''; }
      }));
    },
  };
}

// ── A handicap, CDH number and email by hand ─────────────────────
const MAIL_WHY = 'Or their email. When they join Leaderboard with it, this place becomes theirs. Nobody can see it here.';
// mail: they have not joined yet, so their email can be added for them to claim their place with
export function editPerson(ctx, p, done, { mail = false, who = 'Only this club’s captains and the organiser see it.' } = {}) {
  const { app } = ctx;
  ctx.sheet({
    title: p.name, html: `<label class="su-field"><span>Handicap index</span><input id="cb-hcp" type="text" inputmode="decimal" autocomplete="off" value="${esc(app.fmtIndex(p.adj ?? p.hcp))}"></label>
      <label class="su-field"><span>CDH number, optional</span><input id="cb-cdh" type="text" inputmode="numeric" maxlength="14" autocomplete="off" value="${esc(p.cdh ?? '')}"></label><p class="su-lead">${who}</p>${mail ? `<label class="su-field"><span>Email, optional${p.mail ? '. One is saved' : ''}</span><input id="cb-mail" type="email" inputmode="email" maxlength="120" autocomplete="off"></label><p class="su-lead">${MAIL_WHY}</p>` : ''}<p class="su-why" data-why></p>`,
    wire: el => { const a = $('cb-hcp'), b = $('cb-cdh'), c = $('cb-mail'), why = () => gate(el, app.parseIndex(a.value) == null ? 'Enter an index up to 54, such as 12.4' : b.value.trim() && !cdhOf(b.value) ? 'A CDH number is 10 digits' : c?.value.trim() && !emailOf(c.value) ? 'Check the email address' : ''); [a, b, c].filter(Boolean).forEach(i => i.addEventListener('input', why)); why(); },
    buttons: [{ label: 'Save', main: true, stay: true, run: () => { const hcp = app.parseIndex($('cb-hcp').value), cdh = cdhOf($('cb-cdh').value), email = emailOf($('cb-mail')?.value); if (hcp == null) return; ctx.closeSheet(); done({ hcp, ...(cdh ? { cdh } : {}), ...(email ? { email } : {}) }); } }, { label: 'Cancel', quiet: true }],
  });
}
// Someone who is not in Leaderboard: a guest until they join. taken = names already in the match
export function addGuest(ctx, taken, done) {
  const { app } = ctx, field = (id, title, more) => `<label class="su-field"><span>${title}</span><input id="${id}" autocomplete="off" ${more}></label>`, have = new Set(taken.map(n => tidy(n).toLowerCase()));
  ctx.sheet({
    title: 'Add a guest', text: 'For a player who is not in Leaderboard yet. They can take their place later.',
    html: `${field('cg-name', 'Name', 'type="text" maxlength="40" autocapitalize="words"')}${field('cg-hcp', 'Handicap index', 'type="text" inputmode="decimal"')}${field('cg-cdh', 'CDH number, optional', 'type="text" inputmode="numeric" maxlength="14"')}${field('cg-mail', 'Email, optional', 'type="email" inputmode="email" maxlength="120"')}<p class="su-lead">${MAIL_WHY.replace('Or their email. When', 'When').replace('with it', 'with this email or CDH number')}</p><p class="su-why" data-why></p>`,
    wire: el => { const v = id => $(id).value.trim(), why = () => gate(el, !v('cg-name') ? 'Enter their name' : have.has(tidy(v('cg-name')).toLowerCase()) ? 'Someone with this name is already in' : app.parseIndex(v('cg-hcp')) == null ? 'Enter an index up to 54, such as 12.4' : v('cg-cdh') && !cdhOf(v('cg-cdh')) ? 'A CDH number is 10 digits' : v('cg-mail') && !emailOf(v('cg-mail')) ? 'Check the email address' : ''); el.querySelectorAll('input').forEach(i => i.addEventListener('input', why)); why(); },
    buttons: [{ label: 'Add to the team', main: true, stay: true, run: () => { const cdh = cdhOf($('cg-cdh').value), email = emailOf($('cg-mail').value), row = { name: tidy($('cg-name').value), hcp: app.parseIndex($('cg-hcp').value), ...(cdh ? { cdh } : {}), ...(email ? { email } : {}) }; if (!row.name || row.hcp == null) return; ctx.closeSheet(); done(row); } }, { label: 'Cancel', quiet: true }],
  });
}

// ================================================================
// A CLUB'S LIST: choose it, see what it would change, confirm
// squad = this club's players, others = the other club's names. done(rows) gets only what was ticked: [{ id?, name, hcp, cdh? }]
// ================================================================
export function listPage(ctx, { key = 'list', team, squad, others = [], note = '', back, done }) {
  const { app } = ctx, st = { text: '', read: null, rows: null, q: '', cols: false, err: '', from: '' };
  const WORDS = { change: ['Changes', 'Tick the ones to make'], check: ['Check these', 'Tick only if it is the right person'], new: ['Not in the squad yet', 'Tick to add them'] };
  const index = h => app.fmtIndex(h);
  function use(text, from) {
    st.text = text; st.from = from; st.err = ''; st.read = readList(text);
    if (!st.read.rows.length) { st.read = null; st.err = 'There is nothing in that list.'; return; }
    settle();
  }
  function settle() {
    st.rows = null; st.q = '';
    if (!canRead(st.read)) { st.cols = true; return; }
    const people = peopleIn(st.read);
    if (!people.some(p => p.hcp != null)) { st.cols = true; st.err = people.length ? 'No handicap index could be read. Check which column it is in.' : 'No names could be read. Check which column they are in.'; return; }
    st.cols = false; st.err = ''; st.rows = matchList(people, squad, others);
  }
  const begin = () => ctx.page({
    key: `${key}-start`, title: 'Handicap list', meta: team, back,
    body: `${app.membersList ? '<button type="button" class="tn-dark" data-a="members">Pick from our members</button><div class="su-vs">or</div>' : ''}<p class="su-lead">Export your players from Intelligent Golf or your handicap system as a CSV file, then choose it here. Nothing changes until you have checked it.</p>
      ${st.err ? `<div class="su-note is-red" role="alert"><b>That list can’t be used</b><span>${esc(st.err)}</span></div>` : ''}
      <label class="su-field"><span>CSV file</span><input id="cb-file" type="file" accept=".csv,.txt,.tsv,text/csv,text/plain,text/tab-separated-values"></label>
      <div class="su-vs">or</div>
      <label class="su-field"><span>Paste the rows from your spreadsheet</span><textarea id="cb-text" rows="6" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="Name, CDH number, Handicap index">${esc(st.text && st.from === 'paste' ? st.text : '')}</textarea></label>
      <p class="su-lead">It needs a name and a handicap index. CDH numbers help to match the right person.</p>`,
    foot: footer('Check the list', { why: st.from === 'paste' && st.text.trim() ? '' : 'Choose a file, or paste your rows' }),
    on: { next: () => { use($('cb-text').value, 'paste'); draw(); }, members: () => { use(app.membersList(), 'members'); draw(); } },   // in Club Admin the club's list is already there
    wire: el => {
      el.querySelector('#cb-text').addEventListener('input', e => { st.text = e.target.value; st.from = 'paste'; gate(el, e.target.value.trim() ? '' : 'Choose a file, or paste your rows'); });
      el.querySelector('#cb-file').addEventListener('change', async e => {
        const file = e.target.files?.[0]; if (!file) return;
        if (/\.(xlsx?|numbers|ods|pdf)$/i.test(file.name)) st.err = 'That is not a CSV file. Open it in your spreadsheet, choose Save as or Export, then CSV.';
        else if (file.size > 2e6) st.err = 'That file is too big. Export only the players you need.';
        else { try { const b = new Uint8Array(await file.arrayBuffer()); let s; try { s = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { s = new TextDecoder('windows-1252').decode(b); } if (s.includes('\0')) st.err = 'That is not a CSV file. Save it as CSV and try again.'; else use(s, 'file'); } catch { st.err = 'That file could not be opened. Try again, or paste the rows.'; } }
        if (el.querySelector('#cb-file')?.isConnected) draw();
      });
    },
  });
  // When the headings can't be told apart, or to put right a wrong guess
  const columns = () => {
    const { head, rows, cols } = st.read, wide = Math.max(...rows.slice(0, 50).map(r => r.length), head?.length ?? 0), sample = i => rows.slice(0, 4).map(r => r[i]).filter(Boolean).slice(0, 2).join(', ');
    const pick = (k, title) => `<label class="su-field"><span>${title}</span><select data-col="${k}"><option value="-1">None</option>${Array.from({ length: wide }, (_, i) => `<option value="${i}"${cols[k] === i ? ' selected' : ''}>${esc([head?.[i] || `Column ${i + 1}`, sample(i)].filter(Boolean).join(': ').slice(0, 60))}</option>`).join('')}</select></label>`;
    const why = () => (cols.hcp < 0 ? 'Choose the handicap index column' : cols.name < 0 && cols.last < 0 ? 'Choose the name column' : '');
    ctx.page({
      key: `${key}-cols`, title: 'Which column is which?', meta: team, back: () => { st.read = null; st.cols = false; st.err = ''; draw(); },
      body: `${st.err ? `<div class="su-note is-amber"><b>Check the columns</b><span>${esc(st.err)}</span></div>` : '<p class="su-lead">Each choice shows the first names or numbers in it.</p>'}${pick('name', 'Full name')}${pick('first', 'First name, if separate')}${pick('last', 'Surname, if separate')}${pick('hcp', 'Handicap index')}${pick('cdh', 'CDH number, optional')}${pick('email', 'Email, optional')}`,
      foot: footer('Check the list', { why: why() }), on: { next: () => { settle(); draw(); } },
      wire: el => el.querySelectorAll('[data-col]').forEach(s => s.addEventListener('change', () => { cols[s.dataset.col] = Number(s.value); if (s.dataset.col === 'name' && cols.name >= 0) cols.first = cols.last = -1; if (s.dataset.col === 'last' && cols.last >= 0) cols.name = -1; draw(); })),
    });
  };
  const line = r => [r.now != null && Math.abs(r.now - r.hcp) >= 0.05 ? `Handicap ${index(r.now)} to ${index(r.hcp)}` : r.hcp != null ? `Handicap ${index(r.hcp)}` : '', r.kind === 'change' && r.cdh && squad.find(p => p.id === r.id)?.cdh !== r.cdh ? 'CDH number added' : r.cdh && r.kind !== 'change' ? `CDH ${r.cdh}` : '', r.email ? 'Email to claim their place' : '', r.note ?? ''].filter(Boolean).join('. ');
  const preview = () => {
    const of = kind => st.rows.map((r, i) => ({ r, i })).filter(x => x.r.kind === kind), same = of('same').length, bad = [...of('bad'), ...of('skip')], on = st.rows.filter(r => r.on), many = st.rows.length > 14;
    const count = ['change', 'new', 'check'].map(k => of(k).length), nothing = !count.some(Boolean);
    const rows = k => `<div class="su-card">${of(k).map(({ r, i }) => `<button type="button" class="su-row tn-tick" role="checkbox" aria-checked="${r.on}" data-a="tick" data-v="${i}" data-who="${esc(r.name.toLowerCase())}"><i></i><span class="su-id"><b>${esc(r.known ?? r.name)}</b><small>${esc(line(r))}</small></span></button>`).join('')}</div>`;
    ctx.page({
      key: `${key}-check`, title: 'Check the changes', meta: `${team}, ${plural(st.rows.length, 'name')} in the list`, back: () => { st.rows = st.read = null; draw(); },
      body: `${nothing ? `<div class="su-note is-mint"><b>Everything is up to date</b><span>${same ? `${plural(same, 'player')} already have these handicaps.` : 'Nobody in this list can be used.'}</span></div>` : ''}
        ${many ? `<label class="su-field"><input type="search" id="cb-q" placeholder="Search the list" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Search the list" value="${esc(st.q)}"></label>` : ''}
        ${['change', 'check', 'new'].filter(k => of(k).length).map(k => `${label(WORDS[k][0], WORDS[k][1])}${k === 'new' && of(k).length > 24 ? '<p class="su-lead">This looks like a whole membership, so nobody new is ticked. Tick the ones who are playing.</p>' : ''}${rows(k)}`).join('')}
        ${same && !nothing ? `<p class="su-lead su-gap">${plural(same, 'player')} already have the handicap in the list.</p>` : ''}
        ${bad.length ? `${label('Left out')}<div class="su-card">${bad.slice(0, 30).map(({ r }) => `<div class="su-row"><span class="su-id"><b>${esc(r.name)}</b><small>${esc(r.note)}</small></span></div>`).join('')}</div>${bad.length > 30 ? `<p class="su-lead">And ${bad.length - 30} more.</p>` : ''}` : ''}
        <button type="button" class="tn-link" data-a="cols">Wrong names or numbers? Choose the columns</button>`,
      foot: nothing ? footer('Done', { a: 'close' }) : footer(on.length ? `Confirm ${plural(on.length, 'player')}` : 'Confirm', { why: on.length ? '' : 'Tick at least one player', note }),
      on: {
        tick: v => { const r = st.rows[Number(v)]; r.on = !r.on; preview(); }, cols: () => { st.cols = true; draw(); }, close: back,
        next: (_, b) => { b.disabled = true; done(on.map(r => ({ ...(r.id ? { id: r.id } : {}), name: r.known ?? r.name, hcp: r.hcp, ...(r.cdh ? { cdh: r.cdh } : {}), ...(r.email ? { email: r.email } : {}) }))); },
      },
      wire: el => { const q = el.querySelector('#cb-q'), sift = () => el.querySelectorAll('[data-who]').forEach(r => { r.style.display = r.dataset.who.includes(st.q.trim().toLowerCase()) ? '' : 'none'; }); q?.addEventListener('input', () => { st.q = q.value; sift(); }); if (q) sift(); },
    });
  };
  const draw = () => (st.cols && st.read ? columns() : st.rows ? preview() : begin());
  draw();
}

// ================================================================
// THE LIVE PAGES. as = 'captain' (assistants too) or 'org'
// ================================================================
export function createClub(T) {
  const { app, ctx, page, sheet, api, run, say, keep, take, show, menuRow, tag } = T;
  const addresses = n => `${n} address${n === 1 ? '' : 'es'}`;
  const team = (rec, k) => rec.live.t.cup.teams[k], now = rec => T.all.get(rec.code) ?? rec;
  const artUrl = (code, slot, ver) => (ver ? `${app.workerUrl}/t/${code}/art/${slot}/${ver}` : '');
  const crestUrl = (rec, k) => artUrl(rec.code, k, team(rec, k).crest), crest = (rec, k, cls) => picture(crestUrl(rec, k), cls);
  const sponsor = rec => { const s = rec.live.t.cup.sponsor; return s?.name || s?.art ? { name: s.name, url: artUrl(rec.code, 'sponsor', s.art) } : null; };
  const sponsorLine = rec => { const s = isClub(rec.live.t) && sponsor(rec); return s ? `<div class="sky-sponsor">${picture(s.url)}${s.name ? `<span>Sponsored by <b>${esc(s.name)}</b></span>` : ''}</div>` : ''; };
  // The organiser's key goes too, so that the answer is the one an organiser sees
  const send = (rec, k, as, path, body) => api(`/${rec.code}/${path}`, 'POST', { ...body, ...(as === 'org' ? { team: k } : { key: rec.cap?.key }) }, rec.secret, { rec });
  const lastLog = rec => rec.live?.log?.at(-1)?.id ?? 0;

  // ── Handicaps and players from a list, or by hand ──────────────
  async function roster(rec, k, as, rows, how, back) {
    const ok = await run(null, '', async () => {
      const got = await send(rec, k, as, 'roster', { how, rows: rows.map(r => ({ ...r, id: r.id ?? newId() })) });
      take(rec, got.live); back();
      if (got.refused.length) sheet({ title: `${list(got.refused)} ${got.refused.length > 1 ? 'were' : 'was'} left out`, text: 'They are in the other club, or recruiting is closed. Everyone else was saved.', buttons: [{ label: 'OK', main: true }] });
      else say(got.changed ? `${plural(got.changed, 'change')} saved` : 'Nothing needed changing');
      return true;
    });
    if (!ok && how === 'file') back();
  }
  function handicapList(rec, k, as, back) {
    const { t, players } = rec.live, own = new Set(t.cup.teams[k].players);
    show(rec, () => {});
    listPage(ctx, { note: 'Kept in the record of changes', team: team(rec, k).name, squad: players.filter(p => own.has(p.id)).map(p => ({ ...p, hcp: p.adj ?? p.hcp })), others: players.filter(p => t.cup.teams[other(k)].players.includes(p.id)).map(p => p.name), back, done: rows => roster(rec, k, as, rows, 'file', back) });
  }
  const edit = (rec, k, as, id, back) => { const p = rec.live.players.find(q => q.id === id); editPerson(ctx, p, x => roster(rec, k, as, [{ id, name: p.name, ...x }], 'hand', back), { mail: !rec.live.joined?.includes(id) }); };
  const guest = (rec, k, as, back) => addGuest(ctx, rec.live.players.map(p => p.name), row => roster(rec, k, as, [row], 'hand', back));

  // ── Swapping a player ──────────────────────────────────────────
  function swap(rec, k, as, back) {
    const st = { out: null, in: null, err: '' }, turnOf = r => r.turns?.[k] ?? 0;
    const draw = () => {
      rec = now(rec);
      const { t, players } = rec.live, r = currentRound(t), x = team(rec, k), name = firstNames(players), index = id => { const p = players.find(q => q.id === id); return app.fmtIndex(p?.adj ?? p?.hcp); };
      const mine = r && !r.groups.length ? T.sent(rec, r, k) : null, g = r && cupGame(r.game), head = { key: 'swap', title: 'Swap a player', meta: r ? `${x.name}, round ${r.n}, ${g.title}` : x.name, back };
      show(rec, () => {});
      if (!r || (!r.groups.length && !mine?.ids?.length)) {
        const sent = r && pickRound(rec.live) && T.isIn(rec, r, k);
        page({ ...head, body: `<div class="empty-card"><b>${sent ? 'These picks are secret' : 'No pairings to change yet'}</b><p>${sent ? (as === 'org' ? `Nobody else can see what ${esc(x.name)} picked until both clubs are in. Their captain can swap a player, or you can unlock their picks.` : 'Your picks were sent from another phone. Open your pairings first, then try again.') : `Once your ${g?.size === 1 ? 'order' : 'pairings'} for the round ${as === 'org' ? 'are' : 'is'} sent, a player who drops out can be swapped here. Until then, just change the picks.`}</p></div>` });
        return;
      }
      const slots = mine ? Array.from({ length: mine.ids.length / g.size }, (_, i) => ({ no: i + 1, ids: mine.ids.slice(i * g.size, (i + 1) * g.size), why: '' }))
        : r.groups.map(q => { const m = matchState(rec.live, r, q), card = rec.live.scores?.[r.n]?.[q.id]; return { no: Number(q.id.slice(1)), ids: sideIds(q, k), why: q.award ? 'Already decided' : m.state !== 'waiting' || card?.thru ? 'Scores are in, so it can’t change' : as !== 'org' && rec.live.claims?.[r.n]?.[q.id] ? 'Scoring is open. Ask the organiser' : '' }; });
      const playing = new Set(slots.flatMap(s => s.ids)), spare = teamIds(t, k).filter(id => !playing.has(id)), at = slots.find(s => s.ids.includes(st.out));
      if (st.out && (!at || at.why)) st.out = null;
      if (st.in && !spare.includes(st.in)) st.in = null;
      const row = (a, id, on, extra, off = false) => `<button type="button" class="su-row tn-tick is-one" role="radio" aria-checked="${on}" data-a="${a}" data-v="${id}"${off ? ' disabled' : ''}><i></i><span class="su-id"><b>${esc(players.find(p => p.id === id)?.name ?? 'Player')}</b><small>${extra}</small></span></button>`;
      page({
        ...head,
        body: `<p class="su-lead">${mine ? 'Your picks are still secret, so the other club is not told.' : 'Everyone has seen these pairings, so both clubs are told.'} It can be done until the match tees off.</p>
          ${label('Who can’t play?')}<div class="su-card" role="radiogroup">${slots.map((s, i) => `${teeGroupAt(g.size, slots.length, i) ? `<div class="ln-tee">Group ${teeGroupAt(g.size, slots.length, i)}</div>` : ''}${s.ids.map(id => row('out', id, st.out === id, `Match ${s.no}, handicap ${index(id)}${s.why ? `. ${s.why}` : ''}`, !!s.why)).join('')}`).join('')}</div>
          ${label('Who plays instead?', spare.length ? 'The rest of your squad' : '')}${spare.length ? `<div class="su-card" role="radiogroup">${spare.map(id => row('in', id, st.in === id, `Handicap ${index(id)}`)).join('')}</div>` : '<div class="su-note is-amber"><b>Nobody is spare</b><span>Add another player to the squad first, then come back here.</span></div>'}
          <p class="su-err" id="cb-err" role="alert">${esc(st.err)}</p>`,
        foot: footer(st.out && st.in ? `${name(st.in)} plays for ${name(st.out)}` : 'Swap', { why: !spare.length ? 'Nobody is spare' : !st.out ? 'Choose who can’t play' : !st.in ? 'Choose who plays instead' : '' }),
        on: {
          out: v => { st.out = v; st.err = ''; draw(); }, in: v => { st.in = v; st.err = ''; draw(); },
          next: async (_, b) => {
            b.disabled = true; b.textContent = 'Swapping…';
            try {
              const text = `${name(st.in)} plays instead of ${name(st.out)}`, got = await send(rec, k, as, 'swap', { round: r.n, out: st.out, in: st.in });
              if (got.ids) ((rec.picks ??= {})[r.n] ??= {})[k] = { ...rec.picks[r.n][k], ids: got.ids, turn: got.turn ?? turnOf(r), sent: true };
              take(rec, got.live); rec.logSeen = lastLog(rec); await keep(rec);
              back(); say(text);
            } catch (e) { st.err = e.message; if (e.code !== 'offline') await T.refresh(rec.code).catch(() => {}); if (T.shownKey() === 'swap') draw(); }
          },
        },
      });
    };
    draw();
  }

  // ── Assistant captains ─────────────────────────────────────────
  function assistants(rec, k, as, back) {
    let busy = null;
    const draw = () => {
      rec = now(rec);
      const { t, players, joined } = rec.live, x = team(rec, k), ids = teamIds(t, k).filter(id => id !== x.captain?.id), by = new Map(players.map(p => [p.id, p]));
      page({
        key: `asst-${rec.code}`, title: 'Assistant captains', meta: x.name, back,
        body: `<p class="su-lead">Tick anyone who helps to run the team. They can pick, swap, recruit, update handicaps and message, the same as the captain. Untick them and it stops at once.</p>
          ${ids.length ? `<div class="su-card">${ids.map(id => `<button type="button" class="su-row tn-tick" role="checkbox" aria-checked="${!!by.get(id)?.asst}" data-a="tick" data-v="${id}"${busy ? ' disabled' : ''}><i></i><span class="su-id"><b>${esc(by.get(id)?.name)}</b><small>${busy === id ? 'Saving…' : `${by.get(id)?.asst ? 'Assistant captain' : 'Player'}${joined.includes(id) ? '' : '. Has not opened the match yet, so send them the invite'}`}</small></span></button>`).join('')}</div>` : '<div class="empty-card"><b>Nobody to choose from yet</b><p>Add players to the squad first.</p></div>'}
          <p class="su-lead su-gap">Everything they do is in the record of changes under their own name.</p>`,
        on: { tick: id => { busy = id; draw(); run(null, '', async () => { const on = !by.get(id)?.asst, got = await send(rec, k, as, 'assist', { id, on }); take(rec, got.live); say(`${by.get(id).name} is ${on ? 'an' : 'no longer an'} assistant captain`); }).finally(() => { busy = null; if (T.shownKey() === `asst-${rec.code}`) draw(); }); } },
      });
      show(rec, () => { if (!busy) draw(); });
    };
    draw();
  }

  // ── Key moments a captain adds ─────────────────────────────────
  // Holes-in-one, eagles, comebacks and big wins are found in the scores. This is for everything else.
  function notes(rec, k, as, back) {
    let who = '', text = '';
    const draw = () => {
      rec = now(rec);
      const { t, players } = rec.live, mine = players.filter(p => teamIds(t, k).includes(p.id)), got = (rec.live.notes ?? []).filter(n => n.team === k), why = () => (text.trim() ? '' : 'Say what happened');
      show(rec, () => {});
      page({
        key: `note-${rec.code}`, title: 'Key moments', meta: team(rec, k).name, back,
        body: `<p class="su-lead">Holes-in-one, eagles, comebacks and big wins are found in the scores. Add anything else worth remembering${rec.live.league ? `, and it shows in ${esc(rec.live.league.name)}` : ''}.</p>
          <label class="su-field"><span>What happened</span><input id="cb-note" type="text" maxlength="80" autocomplete="off" placeholder="Holed a bunker shot to win on the 18th" value="${esc(text)}"></label>
          <label class="su-field"><span>Who, optional</span><select id="cb-who"><option value="">The team</option>${mine.map(p => `<option value="${p.id}"${p.id === who ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
          ${got.length ? `${label('Added so far')}<div class="su-card">${got.map(n => `<div class="su-row"><span class="su-id"><b>${esc(n.text)}</b><small>${esc([n.player, `added by ${n.by}`].filter(Boolean).join(', '))}</small></span><button type="button" class="su-pill" data-a="drop" data-v="${n.id}">Delete</button></div>`).join('')}</div>` : ''}`,
        foot: footer('Add key moment', { why: why() }),
        on: {
          next: (_, b) => run(b, 'Adding…', async () => { take(rec, (await send(rec, k, as, 'note', { text, player: who || null })).live); text = who = ''; draw(); say('Added'); }),
          drop: (id, b) => run(b, 'Deleting…', async () => { take(rec, (await api(`/${rec.code}/note/${id}`, 'DELETE', as === 'org' ? { team: k } : { key: rec.cap?.key }, rec.secret, { rec })).live); draw(); }),
        },
        wire: el => { $('cb-note').addEventListener('input', e => { text = e.target.value; gate(el, why()); }); $('cb-who').addEventListener('change', e => { who = e.target.value; }); },
      });
    };
    draw();
  }
  // Shown under a match: what has been added, and the way to its league
  const extras = rec => `${rec.live.notes?.length ? `${label('Key moments')}<div class="su-card">${rec.live.notes.map(n => `<div class="su-row"><span class="su-id"><b>${esc(n.text)}</b><small>${esc([n.player, team(rec, n.team).name].filter(Boolean).join(', '))}</small></span></div>`).join('')}</div>` : ''}${rec.live.league ? `<button type="button" class="su-second tn-wide" data-a="league">${esc(rec.live.league.name)}</button>` : ''}${(rec.secret || rec.cap) && T.mayCopy(rec) ? '<div class="su-two su-gap"><button type="button" class="su-pill" data-a="copy">Duplicate match</button><button type="button" class="su-pill" data-a="reverse">Reverse fixture</button></div>' : ''}`;
  const extrasOn = (rec, back) => ({ copy: () => T.copyMatch(rec.code, { back }), reverse: () => T.copyMatch(rec.code, { reverse: true, back }) });
  const noteRow = rec => (rec.live.notes ? menuRow('notes', 'Key moments', 'Add one from the match') : '');

  // ── The result as files, to keep or to have by email ───────────
  const PROOF = 'lb-mail';   // this phone's own address, once it has been confirmed, so that it is only asked once
  const proof = () => { try { return JSON.parse(localStorage.getItem(PROOF)) ?? null; } catch { return null; } };
  const overYet = t => t.status === 'finished' || t.rounds.some(roundClosed);
  async function made(rec) {
    const got = await api(`/${rec.code}/sheet`, 'GET', null, rec.secret, { rec });
    return resultFiles({ ...rec.live, scores: got.scores }, TEAMS.map(k => crestUrl(rec, k)));
  }
  const post = (rec, as, path, body, method = 'POST') => api(`/${rec.code}/${path}`, method, { ...body, ...(as === 'org' ? {} : { key: rec.cap?.key }) }, rec.secret, { rec });
  const sendTo = async (rec, as, auto) => { const f = await made(rec); return post(rec, as, 'result', { pdf: base64(f.pdf), xlsx: base64(f.xlsx), ...(auto ? { auto: true } : {}) }); };
  // Once the match is over, the phone that approved it sends the result by itself. Without signal it tries again the next time the match is opened.
  async function sendResult(rec) {
    if (!rec.mailDue || rec.live?.t.status !== 'finished' || !rec.live.mail?.on) return;
    rec.mailDue = false; await keep(rec);
    try { const got = await sendTo(rec, rec.secret ? 'org' : 'captain', true); await T.refresh(rec.code).catch(() => {}); if (got.sent) say(`Result emailed to ${addresses(got.sent)}`); } catch (e) { if (e.code === 'offline' || e.status >= 500 && e.code !== 'not_configured') { rec.mailDue = true; await keep(rec); } }
  }
  function files(rec, as, back) {
    const st = { email: proof()?.email ?? '', pin: '', step: null, files: null, busy: false }, slot = () => (as === 'org' ? 'org' : rec.cap?.asst ? rec.me : rec.cap?.team);
    const ready = () => { if (!st.files) { st.files = made(rec); st.files.catch(() => { st.files = null; }); } return st.files; };
    const draw = () => {
      rec = now(rec);
      const { t } = rec.live, mail = as ? rec.live.mail : null, over = overYet(t), mine = mail?.list.find(x => x.who === slot()), others = as === 'org' ? (mail?.list ?? []).filter(x => x !== mine) : [], s = t.settings, ask = st.step === 'pin' || (mine && !mine.ok && st.step !== 'new');
      const nameOf = who => (who === 'org' ? 'Organiser' : TEAMS.includes(who) ? `${team(rec, who).name} captain` : `${rec.live.players.find(p => p.id === who)?.name ?? 'Assistant'}, assistant`), tick = (a, on, title, sub) => `<button type="button" class="su-row tn-tick" role="checkbox" aria-checked="${on}" data-a="${a}"><i></i><span class="su-id"><b>${title}</b><small>${sub}</small></span></button>`;
      const mineHtml = !mail ? '' : !mail.on ? '<p class="su-lead">Email is not set up yet, so download the files instead.</p>'
        : mine?.ok && st.step !== 'new' ? `<div class="su-card"><div class="su-row"><span class="su-id"><b>${esc(mine.hint)}</b><small>Your email. You get the result when the match finishes.</small></span><button type="button" class="su-pill" data-a="forget">Remove</button></div></div>`
          : ask ? `<p class="su-lead">A code is on its way to ${esc(mine?.hint ?? st.email)}. Enter it here.</p><label class="su-field"><span>Code from the email</span><input id="cf-pin" type="text" autocomplete="one-time-code" autocapitalize="characters" maxlength="9" value="${esc(st.pin)}"></label><button type="button" class="su-second tn-wide" data-a="confirm">Confirm</button><button type="button" class="tn-link" data-a="anew">Use another address, or send a new code</button>`
            : `<label class="su-field"><span>Your email</span><input id="cf-mail" type="email" inputmode="email" autocomplete="email" maxlength="120" value="${esc(st.email)}"></label><button type="button" class="su-second tn-wide" data-a="add">Email me the result</button><p class="su-lead su-gap">Only used for this match’s result. Nobody else sees it. It is deleted with the match, or after 180 days.</p>`;
      page({
        key: `files-${rec.code}`, title: 'Result files', meta: t.name, back,
        body: `<p class="su-lead">Every match, the points, each hole and the handicaps used.${over ? '' : ' Until a round is closed, the files show the match as it stands.'}</p>
          <div class="su-two"><button type="button" class="su-pill" data-a="pdf">Download PDF</button><button type="button" class="su-pill" data-a="xlsx">Download Excel</button></div><p class="su-err" id="cf-err"></p>
          ${mail ? `${label('By email')}${mineHtml}` : ''}
          ${as === 'org' && mail?.on ? `${label('Who else gets it')}<div class="su-card">${tick('caps', s.mailCaps !== false, 'Both captains', 'Once they have added their email')}${tick('helpers', s.mailAsst !== false, 'Assistant captains', 'Once they have added their email')}${others.map(x => `<div class="su-row"><span class="su-id"><b>${esc(nameOf(x.who))}</b><small>${esc(x.hint)}</small></span>${tag(x.ok ? 'Ready' : 'Not confirmed', x.ok ? undefined : 'amber')}</div>`).join('')}</div>${others.length ? '' : '<p class="su-lead su-gap">No captain has added an email yet. It is under Result files on their captain’s page.</p>'}` : ''}
          ${mail?.sent ? `<p class="su-lead su-gap">Last sent ${dayTime(mail.sent)}.</p>` : ''}`,
        foot: mail?.on && mail.list.some(x => x.ok) ? footer(as !== 'org' ? 'Email me the result now' : mail.sent ? 'Email the result again' : 'Email the result now', { why: over ? '' : 'Ready once a round is closed', note: as === 'org' ? '' : 'Only to your own address' }) : '',
        on: {
          ...Object.fromEntries(['pdf', 'xlsx'].map(k => [k, async (_, b) => { const was = b.textContent; b.disabled = true; b.textContent = 'Making it…'; try { const f = await ready(); if (await giveFile(f[k], f.name, k) === 'saved') say('Saved to this device'); } catch (e) { const el = $('cf-err'); if (el) el.textContent = e.message || 'The file could not be made. Try again.'; } if (b.isConnected) { b.disabled = false; b.textContent = was; } }])),
          add: (_, b) => run(b, 'Checking…', async () => { const p = proof(), got = await post(rec, as, 'mail', { email: st.email, ...(p?.email === st.email.trim().toLowerCase() ? { proof: p.proof } : {}) }); take(rec, got.live); st.step = got.asked ? 'pin' : null; draw(); if (got.ok) say('Saved'); }),
          confirm: (_, b) => run(b, 'Checking…', async () => { const got = await post(rec, as, 'mail', { pin: st.pin }); take(rec, got.live); if (st.email && got.proof) try { localStorage.setItem(PROOF, JSON.stringify({ email: st.email.trim().toLowerCase(), proof: got.proof })); } catch { /* asked again next time */ } st.step = null; st.pin = ''; draw(); say('Confirmed'); }),
          anew: () => { st.step = 'new'; draw(); }, forget: (_, b) => run(b, 'Removing…', async () => { take(rec, (await post(rec, as, 'mail', {}, 'DELETE')).live); st.step = null; draw(); }),
          caps: (_, b) => run(null, '', async () => { b.disabled = true; await T.change(rec, live => ({ settings: { ...live.t.settings, mailCaps: live.t.settings.mailCaps === false } })); draw(); }), helpers: (_, b) => run(null, '', async () => { b.disabled = true; await T.change(rec, live => ({ settings: { ...live.t.settings, mailAsst: live.t.settings.mailAsst === false } })); draw(); }),
          next: (_, b) => run(b, 'Sending…', async () => { const got = await sendTo(rec, as, false); await T.refresh(rec.code); rec = now(rec); draw(); say(got.sent ? `Sent to ${addresses(got.sent)}${got.missed ? `. ${got.missed} could not be sent` : ''}` : 'Nobody has confirmed an email yet'); }),
        },
        wire: () => { $('cf-mail')?.addEventListener('input', e => { st.email = e.target.value; }); $('cf-pin')?.addEventListener('input', e => { st.pin = e.target.value; }); },
      });
      show(rec, () => {});
      if (over) ready().catch(() => {});   // made ahead, because a phone only opens its share menu straight after a tap
    };
    draw();
  }
  const filesRow = rec => menuRow('files', 'Result files', rec.live.mail?.on ? 'PDF and Excel, to download or by email' : 'PDF and Excel, to download');

  // ── The record of changes ──────────────────────────────────────
  const KINDS = { file: 'Handicap list', hcp: 'Handicaps', swap: 'Swap', assist: 'Assistant captains', pick: 'Pairings', team: 'Squad', close: 'Result' };
  function record(rec, back) {
    let only = 'all';
    const draw = () => {
      rec = now(rec);
      const log = [...(rec.live.log ?? [])].reverse(), both = new Set(log.map(e => e.team).filter(Boolean)).size > 1, got = log.filter(e => only === 'all' || e.team === only);
      page({
        key: `log-${rec.code}`, title: 'Record of changes', meta: rec.live.t.name, back,
        body: `${both ? `${seg('only', [['all', 'Both'], ...TEAMS.map(k => [k, esc(team(rec, k).short)])], only)}<div class="su-gap"></div>` : ''}${got.length ? `<div class="su-card">${got.map(e => `<div class="su-row cap-msg-row${e.team ? ` cup-player is-${e.team}` : ''}"><span class="su-id"><b>${e.lines.map(esc).join('\n')}</b><small>${KINDS[e.kind] ?? 'Change'}${e.team ? `, ${esc(team(rec, e.team).name)}` : ''}. ${esc(e.by)}, ${dayTime(e.at)}</small></span></div>`).join('')}</div>` : '<div class="empty-card"><b>No changes yet</b><p>Swaps, handicaps, pairings and assistants are kept here, with who made each one.</p></div>'}`,
        segs: { only: v => { only = v; draw(); } },
      });
      show(rec, draw);
    };
    draw();
  }

  // ── Clubs, colours, crests and sponsor, after publishing ───────
  function clubs(rec, back) {
    const c = rec.live.t.cup, x = { teams: Object.fromEntries(TEAMS.map(k => [k, { name: c.teams[k].name, short: c.teams[k].short, colour: c.teams[k].colour }])), sponsor: { name: c.sponsor?.name ?? '' } }, was = JSON.stringify(x);
    const held = { blue: c.teams.blue.crest, red: c.teams.red.crest, sponsor: c.sponsor?.art }, art = slot => (slot === 'sponsor' ? x.sponsor : x.teams[slot]).art, leave = () => { dress(c); back(); };
    const why = () => clubsWhy(x) || (JSON.stringify(x) === was ? 'Nothing changed yet' : '');
    const draw = () => {
      show(rec, () => {}); dress({ club: true, teams: x.teams });
      const part = clubsPart({ x, url: slot => (art(slot) === undefined ? artUrl(rec.code, slot, held[slot]) : art(slot)), saved: () => {}, redraw: draw, ready: el => gate(el, why()), fail: say, pick: k => T.pickClub({ title: k === 'blue' ? 'Home club' : 'Away club', meta: rec.live.t.name, back: draw, done: v => { setClub(x.teams[k], v, T.shortOf); draw(); } }) });
      page({
        key: 'clubs', title: 'Clubs and sponsor', meta: rec.live.t.name, back: leave, body: `${part.html}${part.sponsor}`, foot: footer('Save changes', { why: why() }), wire: part.wire,
        on: { ...part.on, next: (_, b) => run(b, 'Saving…', async () => {
          await T.change(rec, live => ({ cup: { ...live.t.cup, sponsor: { ...live.t.cup.sponsor, name: tidy(x.sponsor.name) }, teams: Object.fromEntries(TEAMS.map(k => [k, { ...live.t.cup.teams[k], name: tidy(x.teams[k].name), short: x.teams[k].short || T.shortOf(x.teams[k].name), colour: x.teams[k].colour }])) } }));
          await pictures(rec, Object.fromEntries(['blue', 'red', 'sponsor'].filter(s => art(s) !== undefined && (art(s) || held[s])).map(s => [s, art(s)])));
          const own = x.teams[rec.cap?.team ?? ownTeam(c.teams, rec.me)]; if (own.up && !rec.cap?.asst) await keepLogo(app, own.art, own.name);
          say('Saved'); back();
        }) },
      });
    };
    draw();
  }
  // ── The captain's own crest ────────────────────────────────────
  // Saved as soon as it is chosen. An assistant can change the team's crest too, but it is not theirs to keep.
  const sendLogo = async (rec, data) => take(rec, (await api(`/${rec.code}/art/${rec.cap.team}`, 'PUT', { data, key: rec.cap.key }, rec.secret, { rec })).live);
  async function logo(rec, back) {
    const k = rec.cap.team, side = team(rec, k).name, mine = await logoOf(app, side), keeps = !rec.cap.asst, again = () => logo(now(rec), back);
    const set = (data, text) => run(null, '', async () => { await sendLogo(rec, data); if (data && keeps) await keepLogo(app, data, side); say(text); again(); });
    const url = crestUrl(rec, k);
    show(rec, () => {});
    page({
      key: 'crest', title: 'Club logo', meta: team(rec, k).name, back,
      body: `<section class="su-card club-edit is-${k}"><header>${esc(team(rec, k).name)}</header><div class="club-who"><div><label class="club-up">${url ? picture(url) : '<i aria-hidden="true">+</i>'}<span>${url ? 'Change logo' : 'Add logo'}</span><input type="file" accept="image/*" data-mylogo></label>${url ? '<button type="button" class="club-off" data-a="off">Take off</button>' : ''}</div>
          <p class="su-lead">Everyone sees it on the board and the result.${keeps ? ' It is kept for the next match you captain, where you can still change it.' : ''}</p></div></section>
        ${keeps && mine && !url ? '<button type="button" class="su-second tn-wide" data-a="use">Use my saved logo</button>' : ''}
        ${keeps && mine ? '<button type="button" class="tn-link" data-a="forget">Don’t fill it in for new matches</button>' : ''}`,
      on: { off: () => set(null, 'Logo taken off'), use: () => set(mine, 'Logo added'), forget: async () => { if (await keepLogo(app, null, side)) say('New matches will start without it'); again(); } },
      wire: el => el.querySelector('[data-mylogo]').addEventListener('change', async e => { const file = e.target.files?.[0]; if (!file) return; let data; try { data = await shrinkPicture(file); } catch (x) { say(x.message); e.target.value = ''; return; } set(data, 'Logo saved'); }),
    });
  }
  /** Someone has just become captain: their saved logo goes on, unless the team has one. An organiser chose theirs in the setup. */
  async function bringLogo(rec) {
    if (rec.secret || rec.cap?.asst || team(rec, rec.cap.team).crest) return;
    const data = await logoOf(app, team(rec, rec.cap.team).name);
    if (data) await sendLogo(rec, data).then(() => say('Your saved logo is on. Change it under Club logo'), e => console.warn('[club] logo not sent:', e.code));
  }
  /** Sends pictures, one after the other: { slot: data URL, or null to take it off } */
  async function pictures(rec, arts) { for (const [slot, data] of Object.entries(arts)) take(rec, (await api(`/${rec.code}/art/${slot}`, 'PUT', { data }, rec.secret, { rec })).live); }

  // ── What the captain's and organiser's pages show of this ──────
  const tools = rec => `${menuRow('crest', 'Club logo', team(rec, rec.cap.team).crest ? 'Change it or take it off' : 'Add your club’s logo')}${menuRow('swap', 'Swap a player', 'When someone can’t play')}${noteRow(rec)}${rec.cap?.asst ? '' : menuRow('assts', 'Assistant captains', esc(list(rec.live.players.filter(p => p.asst && team(rec, rec.cap.team).players.includes(p.id)).map(p => p.name))) || 'Tick anyone who helps you')}${menuRow('hlist', 'Handicap list', 'Update or add players from a CSV file')}${filesRow(rec)}${menuRow('log', 'Record of changes', 'Who changed what, and when')}`;
  const toolsOn = (rec, back) => { const k = rec.cap?.team; return { crest: () => logo(rec, back), files: () => files(rec, 'captain', back), swap: () => swap(rec, k, 'captain', back), assts: () => assistants(rec, k, 'captain', back), hlist: () => handicapList(rec, k, 'captain', back), log: () => record(rec, back), notes: () => notes(rec, k, 'captain', back) }; };
  const which = (rec, title, go) => sheet({ title, buttons: [...TEAMS.map(k => ({ label: team(rec, k).name, run: () => go(k) })), { label: 'Cancel', quiet: true }] });
  const orgTools = rec => `${T.isSquad(rec) ? menuRow('captains', 'Opposition captain', 'Send their link. They add their own players') : ''}${menuRow('clubs', 'Clubs and sponsor', 'Names, colours, crests, sponsor')}${noteRow(rec)}${menuRow('swap', 'Swap a player', 'Until the match has a score')}${menuRow('assts', 'Assistant captains', 'For either club')}${menuRow('hlist', 'Handicap list', 'Update or add players from a CSV file')}${filesRow(rec)}${menuRow('log', 'Record of changes', 'Who changed what, and when')}`;
  const orgOn = (rec, back) => ({ files: () => files(rec, 'org', back), clubs: () => clubs(rec, back), swap: () => which(rec, 'Swap a player in which club?', k => swap(rec, k, 'org', back)), assts: () => which(rec, 'Assistant captains of which club?', k => assistants(rec, k, 'org', back)), hlist: () => which(rec, 'Whose handicap list?', k => handicapList(rec, k, 'org', back)), log: () => record(rec, back), notes: () => which(rec, 'A key moment for which club?', k => notes(rec, k, 'org', back)) });

  // Swaps this person should hear of: not their own, not old ones, and not in a round that is over
  const swaps = rec => (isClub(rec.live?.t) && rec.live.t.status !== 'finished' ? (rec.live.log ?? []).filter(e => e.tell && e.id > (rec.logSeen ?? 0) && Date.now() - e.at < 2 * 864e5) : []);

  return { files, sendResult, crest, crestUrl, sponsor, sponsorLine, tools, toolsOn, orgTools, orgOn, notes, which, extras, extrasOn, record, edit, guest, pictures, bringLogo, swaps };
}
