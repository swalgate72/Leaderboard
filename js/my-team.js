// ================================================================
// LEADERBOARD — js/my-team.js
// A captain's own team: a name, a logo and the players they usually choose from. It belongs to the person, not to a
// match, so it is there for every Club Match and Ryder Cup they captain. Kept in IndexedDB, and so in the cloud backup:
// { name, players: [{ id, name, hcp, cid?, cdh?, email? }], at }. Nothing here goes to a match until they add it.
// ================================================================

import { esc, plural, avatar, chevron } from './setup-ui.js?v=20270101e';
import { label, footer, newId, addPage } from './tourn-setup.js?v=20270101e';
import { addGuest, editPerson, listPage, logoOf, keepLogo, picture } from './club.js?v=20270101e';
import { shrinkPicture } from './club-picture.js?v=20270101e';

const MOST = 200, tidy = s => String(s ?? '').trim().replace(/\s+/g, ' ');
export const sameName = (a, b) => tidy(a).toLowerCase() === tidy(b).toLowerCase();
const friendOf = (app, p) => app.friends().find(f => (p.cid ? f.cloudPlayerId === p.cid : sameName(f.name, p.name)));

/** The saved team, or an empty one. A friend's handicap is the one they have now. */
export async function teamOf(app) {
  const got = await app.team.get().catch(() => null), players = (got?.players ?? []).map(p => {
    const f = friendOf(app, p), cid = p.cid ?? f?.cloudPlayerId;
    return { ...p, ...(cid ? { cid } : {}), ...(f && f.hcp != null && f.hcp !== '' ? { hcp: Number(f.hcp) } : {}) };
  });
  return { name: got?.name ?? '', players: players.sort((a, b) => a.name.localeCompare(b.name)) };
}
/** Adds people, or fills in what is new about those already there. Says how many were new. */
export function mergeTeam(team, people) {
  let added = 0;
  for (const x of people) {
    const name = tidy(x.name), had = team.players.find(p => (x.id && p.id === x.id) || (x.cdh && p.cdh === x.cdh) || sameName(p.name, name)), more = Object.fromEntries(['cid', 'cdh', 'email'].filter(k => x[k]).map(k => [k, x[k]]));
    if (had) Object.assign(had, more, Number.isFinite(x.hcp) ? { hcp: x.hcp } : {});
    else if (name && team.players.length < MOST) { team.players.push({ id: newId(), name, hcp: Number(x.hcp) || 0, ...more }); added++; }
  }
  team.players.sort((a, b) => a.name.localeCompare(b.name));
  return added;
}
export async function keepTeam(app, team) { await app.team.set({ name: tidy(team.name), players: team.players, at: Date.now() }); app.changed(); }
/** An email to everyone at once from the person's own mail app, with the addresses hidden from each other. */
export const mailTo = (emails, subject, body) => `mailto:?bcc=${emails.map(encodeURIComponent).join(',')}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

/** The team's own page. */
export async function teamPage(ctx, back) {
  const { app } = ctx, team = await teamOf(app);
  let logo = await logoOf(app);
  const say = t => app.toast(t), save = () => keepTeam(app, team).catch(e => { console.warn('[team] not kept:', e.message); say('That could not be saved on this phone. Try again'); });
  const add = (people, word = '') => { const n = mergeTeam(team, people); save(); draw(); say(n ? `${plural(n, 'player')} added${word}` : 'Nobody new to add'); };
  const names = () => team.players.map(p => p.name);
  const line = p => [`Handicap ${app.fmtIndex(p.hcp)}`, p.cid ? 'Told in their app' : p.email ? 'Has an email' : ''].filter(Boolean).join('. ');
  const one = p => ctx.sheet({ title: p.name, text: line(p), buttons: [
    { label: p.cid ? 'CDH number' : 'Handicap, CDH number and email', main: true, stay: true, run: () => { ctx.closeSheet(); editPerson(ctx, { ...p, mail: !!p.email }, x => { Object.assign(p, x); save(); draw(); }, { mail: !p.cid, who: 'Only you see it, until you add them to a match.' }); } },
    { label: 'Take out of my team', danger: true, run: () => { team.players = team.players.filter(q => q !== p); save(); draw(); } }, { label: 'Cancel', quiet: true }] });
  function draw() {
    const empty = !team.players.length;
    ctx.page({
      key: 'myteam', title: 'My team', meta: 'For every match you captain', nav: true, back,
      body: `<div class="su-card club-edit"><div class="club-who"><div><label class="club-up">${logo ? picture(logo) : '<i aria-hidden="true">+</i>'}<span>${logo ? 'Change logo' : 'Add logo'}</span><input type="file" accept="image/*" data-mylogo></label>${logo ? '<button type="button" class="club-off" data-a="off">Take off</button>' : ''}</div>
          <label class="su-field"><span>Team name</span><input id="mt-name" type="text" maxlength="24" autocapitalize="words" autocomplete="off" placeholder="Such as your club" value="${esc(team.name)}"></label></div>
          <p class="club-colour">Both are filled in when you set up a Club Match, and can be changed there.</p></div>
        ${label('Players', empty ? '' : plural(team.players.length, 'player'))}
        <div class="su-two"><button type="button" class="su-pill is-dark" data-a="friends">Add friends</button><button type="button" class="su-pill" data-a="guest">Add someone else</button></div>
        <button type="button" class="su-pill su-wide" data-a="list">Add from a handicap list</button>
        <div class="su-card su-gap">${team.players.map(p => `<button type="button" class="su-row" data-a="one" data-v="${p.id}">${avatar(p.name)}<span class="su-id"><b>${esc(p.name)}</b><small>${esc(line(p))}</small></span>${chevron}</button>`).join('') || '<p class="su-lead cap-none">Nobody yet. Add everyone you choose from, and pick from them each time you are captain.</p>'}</div>`,
      on: {
        one: id => one(team.players.find(p => p.id === id)),
        friends: () => addPage(ctx, { title: 'Add to my team', meta: 'Everyone you choose from', taken: names, back: draw, done: add }),
        guest: () => addGuest(ctx, names(), x => add([x])),
        list: () => listPage(ctx, { team: tidy(team.name) || 'My team', squad: team.players, back: draw, done: rows => { mergeTeam(team, rows); save(); draw(); say(`${plural(rows.length, 'player')} saved`); } }),
        off: async () => { if (await keepLogo(app, null)) logo = null; draw(); },
      },
      wire: el => {
        const n = el.querySelector('#mt-name'); n.addEventListener('input', () => { team.name = n.value; save(); });
        el.querySelector('[data-mylogo]').addEventListener('change', async e => { const file = e.target.files?.[0]; if (!file) return; try { const d = await shrinkPicture(file); if (await keepLogo(app, d)) logo = d; if (n.isConnected) draw(); } catch (x) { say(x.message); e.target.value = ''; } });
      },
    });
  }
  draw();
}

/** Ticking who from the team is in a match. taken = names already in it. done(players). */
export async function pickFromTeam(ctx, { title, taken, back, done, save = null }) {
  const { app } = ctx, team = await teamOf(app), on = new Set(), again = () => pickFromTeam(ctx, { title, taken, back, done, save });
  if (!team.players.length) {
    ctx.sheet({ title: 'Your team is empty', text: 'Add the players you choose from once, and pick from them each time you are captain.', buttons: [{ label: 'Set up my team', main: true, run: () => teamPage(ctx, back) }, ...(save ? [{ label: 'Save the players in this match', run: save }] : []), { label: 'Cancel', quiet: true }] });
    return;
  }
  const have = new Set(taken().map(n => tidy(n).toLowerCase())), isIn = p => have.has(p.name.toLowerCase()), free = team.players.filter(p => !isIn(p));
  let q = '';
  const draw = () => {
    const all = free.length > 0 && on.size === free.length, many = team.players.length > 12;
    ctx.page({
      key: 'mypick', title, meta: tidy(team.name) || 'My team', back,
      body: `${many ? `<label class="su-field"><input type="search" id="mt-q" placeholder="Search my team" autocomplete="off" aria-label="Search my team" value="${esc(q)}"></label>` : ''}
        ${label('Tick who is in', on.size ? `${on.size} ticked` : '')}${free.length > 1 ? `<button type="button" class="su-pill su-wide mt-all" data-a="all">${all ? 'Untick all' : `Tick all ${free.length}`}</button>` : ''}
        <div class="su-card">${team.players.map(p => (isIn(p) ? `<div class="su-row" data-who="${esc(p.name.toLowerCase())}">${avatar(p.name)}<span class="su-id"><b>${esc(p.name)}</b><small>Already in</small></span></div>`
    : `<button type="button" class="su-row tn-tick" role="checkbox" aria-checked="${on.has(p.id)}" data-a="tick" data-v="${p.id}" data-who="${esc(p.name.toLowerCase())}"><i></i><span class="su-id"><b>${esc(p.name)}</b><small>Handicap ${app.fmtIndex(p.hcp)}${p.cid ? '. Told in their app' : ''}</small></span></button>`)).join('')}</div>
        <button type="button" class="tn-link" data-a="edit">Change my team</button>`,
      foot: footer(on.size ? `Add ${plural(on.size, 'player')}` : 'Add players', { why: on.size ? '' : free.length ? 'Tick at least one player' : 'Everyone in your team is already in' }),
      on: {
        tick: id => { if (!on.delete(id)) on.add(id); draw(); }, all: () => { if (all) on.clear(); else free.forEach(p => on.add(p.id)); draw(); }, edit: () => teamPage(ctx, again),
        next: (_, b) => { b.disabled = true; done(free.filter(p => on.has(p.id))); },
      },
      wire: el => { const box = el.querySelector('#mt-q'), sift = () => el.querySelectorAll('[data-who]').forEach(r => { r.style.display = r.dataset.who.includes(q.trim().toLowerCase()) ? '' : 'none'; }); box?.addEventListener('input', () => { q = box.value; sift(); }); if (box) sift(); },
    });
  };
  draw();
}
