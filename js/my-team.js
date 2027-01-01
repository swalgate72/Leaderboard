// ================================================================
// LEADERBOARD — js/my-team.js
// A captain's own teams: the list, one team's page, and picking from them for a match. They are there for every Club
// Match and Ryder Cup this person captains. What is kept, and how, is in js/team-store.js. Nothing here goes to a match
// until they add it.
// ================================================================

import { esc, plural, list, avatar, chevron } from './setup-ui.js?v=20270101n';
import { label, footer, newId, addPage } from './tourn-setup.js?v=20270101n';
import { addGuest, editPerson, listPage, picture } from './club.js?v=20270101n';
import { shrinkPicture } from './club-picture.js?v=20270101n';
import { teamsOf, keepTeams, nameOf, teamNamed, logoOf, keepLogo, sameName, tidy, captainOf, assistantsOf, setCaptainOf, setAssistant, MOST_TEAMS } from './team-store.js?v=20270101n';

const MOST = 200;
const same = (p, x) => (x.id && p.id === x.id) || (x.cdh && p.cdh === x.cdh) || sameName(p.name, x.name);
const extras = x => Object.fromEntries(['cid', 'cdh', 'email'].filter(k => x[k]).map(k => [k, x[k]]));

/** Adds people to a team, or fills in what is new about those already there. Says how many were new. */
export function mergeTeam(team, people) {
  let added = 0;
  for (const x of people) {
    const name = tidy(x.name), had = team.players.find(p => same(p, { ...x, name }));
    if (had) Object.assign(had, extras(x), Number.isFinite(x.hcp) ? { hcp: x.hcp } : {});
    else if (name && team.players.length < MOST) { team.players.push({ id: newId(), name, hcp: Number(x.hcp) || 0, ...extras(x) }); added++; }
  }
  team.players.sort((a, b) => a.name.localeCompare(b.name));
  return added;
}
/** Somebody in two teams has one handicap: what was learnt in one team is filled in where else they are. */
export function spread(teams, from, people) {
  for (const x of people) for (const t of teams) if (t !== from) t.players.filter(p => sameName(p.name, x.name) && !(p.cdh && x.cdh && p.cdh !== x.cdh)).forEach(p => Object.assign(p, extras(x), Number.isFinite(x.hcp) ? { hcp: x.hcp } : {}));
}
/** An email to everyone at once from the person's own mail app, with the addresses hidden from each other. */
export const mailTo = (emails, subject, body) => `mailto:?bcc=${emails.map(encodeURIComponent).join(',')}&subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
/** The teams as buttons, the chosen one dark. */
export const teamButtons = (teams, on, a = 'team') => `<div class="mt-teams" role="group" aria-label="My teams">${teams.map(t => `<button type="button" data-a="${a}" data-v="${esc(t.id)}" aria-pressed="${t.id === on}"><b>${esc(nameOf(t))}</b><small>${plural(t.players.length, 'player')}</small></button>`).join('')}</div>`;

/** Every team this person has. */
export async function teamsPage(ctx, back) {
  const teams = await teamsOf(ctx.app), again = () => teamsPage(ctx, back), full = teams.length >= MOST_TEAMS;
  ctx.page({
    key: 'myteams', title: 'My teams', meta: 'For every match you captain', nav: true, back,
    body: `<p class="su-lead">${teams.length ? 'Tap a team to change it. They are all there to pick from each time you are captain.' : 'Make a team for each side you captain, such as Seniors or Winter League, and pick from them each time.'}</p>
      <button type="button" class="tn-big is-lime" data-a="make"${full ? ' disabled' : ''}><span class="su-id"><b>${teams.length ? 'Create another team' : 'Create a team'}</b><small>${full ? `${MOST_TEAMS} teams is the most you can have` : 'Give it a name, and add who you choose from'}</small></span>${chevron}</button>
      ${teams.map(t => `<button type="button" class="tn-big" data-a="one" data-v="${esc(t.id)}">${t.logo ? picture(t.logo) : ''}<span class="su-id"><b>${esc(nameOf(t))}</b><small>${t.players.length ? plural(t.players.length, 'player') : 'Nobody in it yet'}</small></span>${chevron}</button>`).join('')}`,
    on: { one: id => teamPage(ctx, again, id), make: () => teamPage(ctx, again) },
  });
}

/** One team's own page. With no id it is a new one, kept once it has a name or a player. */
export async function teamPage(ctx, back, id = null) {
  const { app } = ctx, teams = await teamsOf(app);
  let team = teams.find(t => t.id === id);
  if (!team) { if (id) { teamsPage(ctx, back); return; } team = { id: newId(), name: '', players: [], logo: teams.length ? null : await logoOf(app) }; teams.push(team); }
  const say = t => app.toast(t), save = () => keepTeams(app, teams).catch(e => { console.warn('[team] not kept:', e.message); say('That could not be saved on this phone. Try again'); });
  const add = people => { const n = mergeTeam(team, people); spread(teams, team, people.filter(p => p.cdh || p.email)); save(); draw(); say(n ? `${plural(n, 'player')} added` : 'Nobody new to add'); };
  const names = () => team.players.map(p => p.name), others = () => teams.filter(t => t !== team && t.players.length);
  const line = p => [team.captain === p.id ? 'Main captain' : p.asst ? 'Assistant captain' : '', `Handicap ${app.fmtIndex(p.hcp)}`, p.cid ? 'Told in their app' : p.email ? 'Has an email' : ''].filter(Boolean).join('. ');
  const setLogo = async d => { const was = team.logo; team.logo = d; save(); if (d || was === await logoOf(app)) await keepLogo(app, d); draw(); };
  const one = p => ctx.sheet({ title: p.name, text: line(p), buttons: [
    { label: p.cid ? 'CDH number' : 'Handicap, CDH number and email', main: true, stay: true, run: () => { ctx.closeSheet(); editPerson(ctx, { ...p, mail: !!p.email }, x => { Object.assign(p, x); spread(teams, team, [p]); save(); draw(); }, { mail: !p.cid, who: 'Only you see it, until you add them to a match.' }); } },
    { label: team.captain === p.id ? 'Make me main captain' : 'Make main captain', run: () => { setCaptainOf(team, team.captain === p.id ? null : p.id); save(); draw(); say(team.captain ? `${p.name} is main captain` : 'You are main captain'); } },
    ...(team.captain === p.id ? [] : [{ label: p.asst ? 'Stop being assistant captain' : 'Make assistant captain', run: () => { setAssistant(team, p.id, !p.asst); save(); draw(); say(`${p.name} is ${p.asst ? 'an' : 'no longer an'} assistant captain`); } }]),
    { label: 'Take out of this team', danger: true, run: () => { team.players = team.players.filter(q => q !== p); if (team.captain === p.id) delete team.captain; save(); draw(); } }, { label: 'Cancel', quiet: true }] });
  // Who runs the team: one main captain, and anyone who helps. as = 'main' or 'asst'
  function roles(as) {
    const main = as === 'main', row = (v, on, name, text) => `<button type="button" class="su-row tn-tick${main ? ' is-one' : ''}" role="${main ? 'radio' : 'checkbox'}" aria-checked="${on}" data-a="set" data-v="${esc(v)}"><i></i><span class="su-id"><b>${esc(name)}</b><small>${text}</small></span></button>`;
    const reach = p => (p.cid ? 'Told in their app' : 'You send them an invite');
    const rows = main ? [row('', !captainOf(team), 'You', 'Your own team'), ...team.players.map(p => row(p.id, team.captain === p.id, p.name, reach(p)))] : team.players.filter(p => p.id !== team.captain).map(p => row(p.id, !!p.asst, p.name, reach(p)));
    ctx.page({
      key: 'myroles', title: main ? 'Main captain' : 'Assistant captains', meta: nameOf(team), back: draw,
      body: `<p class="su-lead">${main ? 'They run the team in each new Club Match you set up with it. You can still choose someone else for one match.' : 'Tick anyone who helps to run the team. When you add them to a Club Match they can pick, swap, recruit, message and approve results, the same as the captain.'}</p>
        ${rows.length ? `<div class="su-card"${main ? ' role="radiogroup" aria-label="Main captain"' : ''}>${rows.join('')}</div>` : ''}${team.players.length ? '' : '<p class="su-lead su-gap">Add players to the team first, and choose from them here.</p>'}
        <p class="su-lead su-gap">Matches already made stay as they are.</p>`,
      foot: footer('Done'),
      on: { next: draw, set: v => { if (main) setCaptainOf(team, v || null); else setAssistant(team, v, !team.players.find(p => p.id === v)?.asst); save(); roles(as); } },
    });
  }
  function draw() {
    const empty = !team.players.length;
    ctx.page({
      key: `myteam-${team.id}`, title: nameOf(team) === 'My team' ? (id ? 'My team' : 'New team') : nameOf(team), meta: 'For every match you captain', nav: true, back,
      body: `<div class="su-card club-edit"><div class="club-who"><div><label class="club-up">${team.logo ? picture(team.logo) : '<i aria-hidden="true">+</i>'}<span>${team.logo ? 'Change logo' : 'Add logo'}</span><input type="file" accept="image/*" data-mylogo></label>${team.logo ? '<button type="button" class="club-off" data-a="off">Take off</button>' : ''}</div>
          <label class="su-field"><span>Team name</span><input id="mt-name" type="text" maxlength="24" autocapitalize="words" autocomplete="off" placeholder="Such as Seniors" value="${esc(team.name)}"></label></div>
          <p class="club-colour">Both can be filled in when you set up a Club Match, and changed there.</p></div>
        ${label('Who runs it')}<div class="su-card"><button type="button" class="su-row" data-a="main"><span class="su-id"><b>Main captain</b><small>${esc(captainOf(team)?.name ?? 'You')}</small></span>${chevron}</button><button type="button" class="su-row" data-a="assts"><span class="su-id"><b>Assistant captains</b><small>${esc(list(assistantsOf(team).map(p => p.name))) || 'Choose who helps you'}</small></span>${chevron}</button></div>
        ${label('Players', empty ? '' : plural(team.players.length, 'player'))}
        <div class="su-two"><button type="button" class="su-pill is-dark" data-a="friends">Add friends</button><button type="button" class="su-pill" data-a="guest">Add someone else</button></div>
        ${others().length ? '<button type="button" class="su-pill su-wide" data-a="copy">Add from another of my teams</button>' : ''}
        <button type="button" class="su-pill su-wide" data-a="list">Add from a handicap list</button>
        <div class="su-card su-gap">${team.players.map(p => `<button type="button" class="su-row" data-a="one" data-v="${p.id}">${avatar(p.name)}<span class="su-id"><b>${esc(p.name)}</b><small>${esc(line(p))}</small></span>${chevron}</button>`).join('') || '<p class="su-lead cap-none">Nobody yet. Add everyone you choose from, and pick from them each time you are captain.</p>'}</div>
        ${empty && !tidy(team.name) ? '' : '<button type="button" class="tn-link" data-a="drop">Delete this team</button>'}`,
      on: {
        main: () => roles('main'), assts: () => roles('asst'),
        one: v => one(team.players.find(p => p.id === v)),
        friends: () => addPage(ctx, { title: `Add to ${nameOf(team)}`, meta: 'Everyone you choose from', taken: names, back: draw, done: add }),
        guest: () => addGuest(ctx, names(), x => add([x])),
        copy: () => pickFromTeam(ctx, { title: `Add to ${nameOf(team)}`, taken: names, back: draw, done: people => add(people.map(({ id: _id, ...p }) => p)), skip: team.id }),
        list: () => listPage(ctx, { team: nameOf(team), squad: team.players, back: draw, done: rows => { mergeTeam(team, rows); spread(teams, team, rows); save(); draw(); say(`${plural(rows.length, 'player')} saved`); } }),
        off: () => setLogo(null),
        drop: () => ctx.sheet({ title: `Delete ${nameOf(team)}?`, text: 'Its players go from this list. Matches they are already in stay as they are, and so do your other teams.', buttons: [{ label: 'Delete the team', danger: true, run: async () => { teams.splice(teams.indexOf(team), 1); await save(); back(); } }, { label: 'Cancel', quiet: true }] }),
      },
      wire: el => {
        const n = el.querySelector('#mt-name'); n.addEventListener('input', () => { team.name = n.value; save(); });
        el.querySelector('[data-mylogo]').addEventListener('change', async e => { const file = e.target.files?.[0]; if (!file) return; try { await setLogo(await shrinkPicture(file)); } catch (x) { say(x.message); e.target.value = ''; } });
      },
    });
  }
  draw();
}

/**
 * Ticking who from the teams is in a match. Each team is a button, and ticks are kept when another is tapped.
 * taken = names already in it. want = the name of the side, so a team called the same comes up first. done(players).
 */
export async function pickFromTeam(ctx, { title, taken, back, done, want = '', save = null, skip = null, start = null, club = false }) {
  const { app } = ctx, every = await teamsOf(app), teams = every.filter(t => t.id !== skip && t.players.length), on = new Map(), low = p => tidy(p.name).toLowerCase();
  const again = id => pickFromTeam(ctx, { title, taken, back, done, want, save, skip, start: id, club });
  if (!teams.length) {
    ctx.sheet({ title: every.length ? 'Nobody in your teams yet' : 'You have no teams yet', text: 'Add the players you choose from once, and pick from them each time you are captain.', buttons: [{ label: every.length ? 'Open my teams' : 'Create a team', main: true, run: () => (every.length ? teamsPage(ctx, back) : teamPage(ctx, back)) }, ...(save ? [{ label: 'Save the players in this match', run: save }] : []), { label: 'Cancel', quiet: true }] });
    return;
  }
  const have = new Set(taken().map(n => tidy(n).toLowerCase())), isIn = p => have.has(low(p));
  let team = teams.find(t => t.id === start) ?? teamNamed(teams, want) ?? teams[0], q = '';
  const draw = () => {
    const free = team.players.filter(p => !isIn(p)), all = free.length > 0 && free.every(p => on.has(low(p))), many = team.players.length > 12, here = new Set(team.players.map(low)), away = [...on.keys()].filter(n => !here.has(n)).length;
    ctx.page({
      key: 'mypick', title, meta: teams.length > 1 ? 'Pick from my teams' : nameOf(team), back,
      body: `${teams.length > 1 ? teamButtons(teams, team.id) : ''}${many ? `<label class="su-field"><input type="search" id="mt-q" placeholder="Search ${esc(nameOf(team))}" autocomplete="off" aria-label="Search ${esc(nameOf(team))}" value="${esc(q)}"></label>` : ''}
        ${label('Tick who is in', on.size ? `${on.size} ticked` : '')}${free.length > 1 ? `<button type="button" class="su-pill su-wide mt-all" data-a="all">${all ? 'Untick all' : `Tick all ${free.length}`}</button>` : ''}
        <div class="su-card">${team.players.map(p => (isIn(p) ? `<div class="su-row" data-who="${esc(low(p))}">${avatar(p.name)}<span class="su-id"><b>${esc(p.name)}</b><small>Already in</small></span></div>`
    : `<button type="button" class="su-row tn-tick" role="checkbox" aria-checked="${on.has(low(p))}" data-a="tick" data-v="${p.id}" data-who="${esc(low(p))}"><i></i><span class="su-id"><b>${esc(p.name)}</b><small>${club && p.asst && p.id !== team.captain ? 'Assistant captain. ' : ''}Handicap ${app.fmtIndex(p.hcp)}${p.cid ? '. Told in their app' : ''}</small></span></button>`)).join('')}</div>
        ${skip ? '' : `<button type="button" class="tn-link" data-a="edit">Change ${esc(nameOf(team))}</button>`}`,
      foot: footer(on.size ? `Add ${plural(on.size, 'player')}` : 'Add players', { why: on.size ? '' : free.length ? 'Tick at least one player' : 'Everyone in this team is already in', note: away ? `${away === on.size ? 'All' : away} ticked in another team` : '' }),
      on: {
        team: id => { team = teams.find(t => t.id === id); q = ''; draw(); },
        tick: id => { const p = team.players.find(x => x.id === id); if (!on.delete(low(p))) on.set(low(p), p); draw(); }, all: () => { free.forEach(p => (all ? on.delete(low(p)) : on.set(low(p), p))); draw(); }, edit: () => teamPage(ctx, () => again(team.id), team.id),
        next: (_, b) => { b.disabled = true; done([...on.values()]); },
      },
      wire: el => { const box = el.querySelector('#mt-q'), sift = () => el.querySelectorAll('[data-who]').forEach(r => { r.style.display = r.dataset.who.includes(q.trim().toLowerCase()) ? '' : 'none'; }); box?.addEventListener('input', () => { q = box.value; sift(); }); if (box) sift(); },
    });
  };
  draw();
}
