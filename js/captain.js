// ================================================================
// LEADERBOARD — js/captain.js
// A Ryder Cup or Club Match captain's own page, and an assistant's: their squad, recruiting, the next picks and messages to the team.
// Also the captain button on every screen, the notice of being made captain, a captain's message as players see it,
// and the page an invite is sent from. js/tournament.js owns storage and the server, and passes in what is needed as T.
//
// For a Ryder Cup with t.cup.min, where the captains recruit. The server only sends a captain their own team.
// ================================================================

import { esc, plural, list, avatar, chevron, gate } from './setup-ui.js?v=20270101o';
import { TEAMS, isClub, styleOf, cupGame, teamIds, need, matchCount, matches, pickRound, picksIn, sideIds } from './cup.js?v=20270101o';
import { currentRound } from './standings.js?v=20270101o';
import { label, seg, addPage, newId } from './tourn-setup.js?v=20270101o';
import { pickFromTeam, mergeTeam, spread, mailTo } from './my-team.js?v=20270101o';
import { teamsOf, keepTeams, nameOf, teamNamed, sameName, logoOf, MOST_TEAMS } from './team-store.js?v=20270101o';
import { captBadge } from './ryder-setup.js?v=20270101o';

export const isSquad = rec => !!(rec?.squads || rec?.live?.t.cup?.min);
const TEXT = 500;
const STRIPES = '<svg class="cap-stripes" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.500l8-4.500 8 4.500M4 14l8-4.500 8 4.500M4 19.500L12 15l8 4.500"/></svg>';
const dayTime = at => new Date(at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function createCaptain(T) {
  const { app, ctx, page, sheet, closeSheet, api, run, say, share, tag, keep, show, take } = T;
  const $ = id => document.getElementById(id);
  const team = (rec, k) => rec.live.t.cup.teams[k];
  const liveCap = rec => !!(rec.cap && rec.live?.t.cup && isSquad(rec) && rec.live.t.status !== 'finished' && !rec.gone && !rec.removedAt && !rec.deletedAt);

  // ================================================================
  // THE PAGE
  // ================================================================
  let synced = '';
  function captain(rec) {
    if (!liveCap(rec)) { T.home(rec); return; }
    if (rec.capNew) { delete rec.capNew; keep(rec); if (isClub(rec.live.t)) T.club.bringLogo(rec); }
    show(rec, () => captain(T.all.get(rec.code) ?? rec));
    const { t, players, joined } = rec.live, k = rec.cap.team, x = team(rec, k), ids = teamIds(t, k), byId = new Map(players.map(p => [p.id, p])), min = t.cup.min, r = currentRound(t);
    const picking = pickRound(rec.live), here = picking && (picksIn(rec.live, picking.n)[k] || T.sent(rec, picking, k)), rested = (t.cup.out ?? []).filter(id => x.players.includes(id)), me = x.captain?.id ?? null, plays = me && ids.includes(me);
    const short = Math.max(0, min - ids.length), playing = r ? need(t, r) : 0, msgs = (rec.live.messages ?? []).filter(m => m.mine);
    const row = id => { const p = byId.get(id); return `<button type="button" class="su-row" data-a="one" data-v="${id}">${avatar(p.name)}<span class="su-id"><b>${esc(p.name)}${id === me ? ` ${captBadge()}` : ''}</b><small>${p.asst ? 'Assistant captain. ' : ''}Handicap ${app.fmtIndex(p.adj ?? p.hcp)}</small></span>${joined.includes(id) ? tag('In the app') : isClub(t) ? tag('Guest') : ''}${chevron}</button>`; };
    const asst = !!rec.cap.asst, more = playing - ids.length, solo = cupGame(r?.game).size === 1;
    const act = !r ? '' : !picking ? `<h2>Round ${r.n}, ${cupGame(r.game).title}</h2><p>The pairings are out.</p><button type="button" class="su-second tn-wide" data-a="board">Session board</button>`
      : here ? `<h2>Round ${r.n} is locked in</h2><p>Nobody can see your ${cupGame(r.game).size === 1 ? 'order' : 'pairings'} until the other team is in too.</p><button type="button" class="su-second tn-wide" data-a="pick">See what I picked</button>`
        : more > 0 ? `<h2>Recruit ${plural(more, 'more player')}</h2><p>Round ${r.n} is ${cupGame(r.game).title}: ${matches(matchCount(t, r))}, ${plural(playing, 'player')} from each team.</p>${t.cup.locked ? '' : '<button type="button" class="su-next" data-a="invite">Invite players</button>'}<button type="button" class="su-second tn-wide" data-a="pick">Start picking</button>`
          : `<h2>Pick round ${r.n}, ${cupGame(r.game).title}</h2><p>${matches(matchCount(t, r))}, ${plural(playing, 'player')}. The other team can’t see it.</p><button type="button" class="su-next" data-a="pick">${solo ? 'Pick your order' : 'Pick your pairings'}</button>`;
    page({
      key: `capt-${rec.code}`, title: asst ? `Assistant, ${x.name}` : `Captain of ${x.name}`, meta: T.seenText(rec) || t.name, back: T.leaveCaptain, nav: true,
      body: `${T.readyHtml(rec, r)}<div class="cap-hero is-${k}">${STRIPES}${act}</div>
        ${label('Your team')}
        <div class="su-card cap-count is-${k}"><p><b>${ids.length}</b> of minimum ${min} players recruited</p><div class="cap-bar" role="img" aria-label="${ids.length} of ${min}"><i style="width:${Math.min(100, Math.round(ids.length / min * 100))}%"></i></div>
          <small>${short ? `${plural(short, 'more player')} needed.` : `Squad of ${ids.length}. ${ids.length > playing && playing ? `${playing} play in round ${r?.n ?? t.rounds.length}, so ${ids.length - playing} ${ids.length - playing === 1 ? 'sits' : 'sit'} out.` : 'You can still add more.'}`}</small></div>
        ${t.cup.locked ? '<div class="su-note is-amber"><b>Recruiting is closed</b><span>The organiser has closed it. Ask them if you need another player.</span></div>'
          : '<div class="su-two"><button type="button" class="su-pill is-dark" data-a="mine">Pick from my teams</button><button type="button" class="su-pill" data-a="invite">Send the invites</button></div>'}
        ${t.cup.locked ? '' : `<div class="${isClub(t) ? 'su-three' : 'su-two'} su-gap"><button type="button" class="su-pill" data-a="friends">Add friends</button>${isClub(t) ? '<button type="button" class="su-pill" data-a="guest">Add a guest</button><button type="button" class="su-pill" data-a="hlist">From a list</button>' : '<button type="button" class="su-pill" data-a="one1">Add a guest</button>'}</div>`}
        <div class="su-card su-gap">${ids.map(row).join('') || '<p class="su-lead cap-none">Nobody yet. Add friends, or send your team’s invite.</p>'}</div>
        ${ids.length > 1 ? '<button type="button" class="tn-link" data-a="keepTeam">Save these players to one of my teams</button>' : ''}
        ${rested.length ? `${label('Withdrawn')}<div class="su-card">${rested.map(row).join('')}</div>` : ''}
        ${asst || (me && !plays) ? '' : `<button type="button" class="tn-link" data-a="play">${plays ? 'I’m not playing, only captaining' : 'I’m playing too'}</button>`}
        ${isClub(t) ? `${label('Captain tools')}<div class="su-card">${T.club.tools(rec)}</div>` : ''}
        ${label('Messages to your team')}<button type="button" class="su-second tn-wide" data-a="write">Write a message</button>
        ${msgs.length ? `<div class="su-card su-gap">${[...msgs].reverse().map(m => `<div class="su-row cap-msg-row"><span class="su-id"><b>${esc(m.text)}</b><small>${dayTime(m.at)}. To ${m.to === 'field' ? `the ${m.n} playing round ${m.round}` : `the whole team, ${m.n}`}</small></span></div>`).join('')}</div>` : ''}
        <button type="button" class="su-second tn-wide" data-a="home">Go to the tournament</button>`,
      on: {
        ...(isClub(t) ? T.club.toolsOn(rec, () => captain(T.all.get(rec.code) ?? rec)) : {}),
        approve: () => T.closePage(rec, () => captain(T.all.get(rec.code) ?? rec)),
        pick: () => T.pick(rec, k, 'captain'), board: () => T.session(rec, r.n), home: () => T.home(rec), write: () => write(rec),
        invite: () => teamInvite(rec, k, () => captain(T.all.get(rec.code) ?? rec)),
        guest: () => T.club.guest(rec, k, 'captain', () => captain(T.all.get(rec.code) ?? rec)),
        mine: () => fromTeam(rec), keepTeam: () => saveSquad(rec), one1: () => addPage(ctx, { guest: true, title: `Add to ${x.name}`, taken: () => rec.live.players.filter(p => x.players.includes(p.id)).map(p => p.name), back: () => captain(rec), done: more => squad(rec, { add: more.map(p => ({ id: newId(), ...p })) }, n => (n ? `${plural(n, 'player')} added` : '')) }),
        friends: () => addPage(ctx, { title: `Add to ${x.name}`, taken: () => rec.live.players.filter(p => x.players.includes(p.id)).map(p => p.name), back: () => captain(rec), done: more => squad(rec, { add: more.map(p => ({ id: newId(), ...p })) }, n => (n ? `${plural(n, 'player')} added` : '')) }),
        one: id => person(rec, id),
        play: () => { const mine = app.me(); if (plays) squad(rec, { remove: [me] }, () => 'You are captain, and not playing'); else if (mine) squad(rec, { add: [{ id: newId(), name: mine.name, hcp: mine.hcp, me: true }] }, () => 'You are in the squad'); },
      },
    });
    // Picks sent from another phone, or by the organiser: ask what they were, once for each visit
    if (here && !T.sent(rec, picking, k) && synced !== `${rec.code}:${picking.n}:${rec.live.at}`) { synced = `${rec.code}:${picking.n}:${rec.live.at}`; T.sync(rec).then(() => { if (T.shownKey() === `capt-${rec.code}` && T.sent(T.all.get(rec.code) ?? rec, picking, k)) captain(T.all.get(rec.code) ?? rec); }).catch(() => {}); }
    if (Date.now() - rec.seenAt > 5000) T.refresh(rec.code).then(() => { if (T.shownKey() === `capt-${rec.code}`) captain(T.all.get(rec.code)); }).catch(() => {});
  }
  // Every change to the squad: sent, answered with the team as it now is, and shown
  const squad = (rec, change, done) => run(null, '', async () => {
    const { live, refused } = await api(`/${rec.code}/squad`, 'POST', { key: rec.cap.key, ...change }, null, { rec, account: !!change.add?.some(p => p.cid) });
    take(rec, live); captain(T.all.get(rec.code) ?? rec);
    const text = done((change.add?.length ?? 0) - refused.length);
    if (refused.length) sheet({ title: `${list(refused)} can’t be added`, text: 'They are already in this tournament. Ask the organiser if that is wrong.', buttons: [{ label: 'OK', main: true }] }); else if (text) say(text);
  });
  // ── The captain's own teams (js/my-team.js) ─────────────────────
  const fresh = rec => T.all.get(rec.code) ?? rec;
  function fromTeam(rec) {
    const x = team(rec, rec.cap.team), back = () => captain(fresh(rec)), out = rec.live.t.cup.out ?? [];
    show(rec, () => {});
    pickFromTeam(ctx, { club: isClub(rec.live.t) && !rec.cap.asst, title: `Players for ${x.name}`, taken: () => rec.live.players.filter(p => x.players.includes(p.id) && !out.includes(p.id)).map(p => p.name), back, want: x.name, save: x.players.length > 1 ? () => saveSquad(rec) : null, done: async picked => {
      const ok = await run(null, '', async () => {
        const key = rec.cap.key, got = await api(`/${rec.code}/squad`, 'POST', { key, add: picked.map(({ name, hcp, cid }) => ({ id: newId(), name, hcp, ...(cid ? { cid } : {}) })) }, null, { rec, account: picked.some(p => p.cid) });
        take(rec, got.live);
        // What a Club Match can hold as well, so that they can claim their place with it
        const more = isClub(rec.live.t) ? picked.filter(p => (p.cdh || p.email) && !got.refused.includes(p.name)) : [];
        let missed = false;
        if (more.length) await api(`/${rec.code}/roster`, 'POST', { key, how: 'hand', rows: more.map(p => ({ id: rec.live.players.find(q => sameName(q.name, p.name))?.id, name: p.name, ...(p.cdh ? { cdh: p.cdh } : {}), ...(p.email ? { email: p.email } : {}) })) }, rec.secret, { rec }).then(r => take(rec, r.live), e => { missed = true; console.warn('[team] CDH and email not added:', e.code); });
        // Their saved team's assistants are assistants here too. Only the captain or the organiser can choose them.
        let helpers = true;
        if (isClub(rec.live.t) && !rec.cap.asst) for (const p of picked.filter(q => q.asst && !got.refused.includes(q.name))) {
          const at = rec.live.players.find(q => sameName(q.name, p.name));
          if (at && !at.asst && at.id !== team(rec, rec.cap.team).captain?.id) await api(`/${rec.code}/assist`, 'POST', { key, id: at.id, on: true }, rec.secret, { rec }).then(r => take(rec, r.live), e => { helpers = false; console.warn('[team] assistant not set:', e.code); });
        }
        const n = picked.length - got.refused.length;
        if (n && picked.some(p => !p.cid)) teamInvite(rec, rec.cap.team, back); else back();
        if (got.refused.length) sheet({ title: `${list(got.refused)} can’t be added`, text: 'They are already in this tournament. Ask the organiser if that is wrong.', buttons: [{ label: 'OK', main: true }] });
        else say(!helpers ? 'Added. Choose the assistant captains again in Captain tools' : missed ? 'Added, but not their CDH numbers and emails' : `${plural(n, 'player')} added`);
        return true;
      });
      if (!ok) back();
    } });
  }
  // Into the team they choose, or a new one named after this side
  async function saveSquad(rec) {
    const teams = await teamsOf(app), own = new Set(teamIds(rec.live.t, rec.cap.team)), me = app.me()?.name, side = (isClub(rec.live.t) ? team(rec, rec.cap.team).name : rec.live.t.name).trim().slice(0, 24);
    const people = rec.live.players.filter(p => own.has(p.id) && !sameName(p.name, me)).map(p => ({ name: p.name, hcp: p.adj ?? p.hcp, cdh: p.cdh, cid: app.friends().find(f => sameName(f.name, p.name))?.cloudPlayerId }));
    const into = async to => {
      const n = mergeTeam(to, people); spread(teams, to, people);
      try { await keepTeams(app, teams); say(n ? `${plural(n, 'player')} saved to ${nameOf(to)}` : `They are all in ${nameOf(to)} already`); } catch { say('That could not be saved on this phone. Try again'); }
    };
    const create = async () => { const to = { id: newId(), name: side, players: [], logo: teams.length || !isClub(rec.live.t) ? null : await logoOf(app) }; teams.push(to); await into(to); };
    if (!teams.length) { await create(); return; }
    const like = teamNamed(teams, side), order = like ? [like, ...teams.filter(t => t !== like)] : teams;
    sheet({ title: 'Which team?', text: 'Anyone already in it is kept, with their handicap brought up to date.', buttons: [...order.map((t, i) => ({ label: nameOf(t), main: i === 0, run: () => into(t) })), ...(like || teams.length >= MOST_TEAMS ? [] : [{ label: `New team, ${side}`, run: create }]), { label: 'Cancel', quiet: true }] });
  }
  function person(rec, id) {
    const p = rec.live.players.find(q => q.id === id), t = rec.live.t, out = t.cup.out.includes(id), k = rec.cap.team, picked = pickRound(rec.live), locked = picked && T.sent(rec, picked, k)?.ids.includes(id);
    sheet({ title: p.name, text: out ? 'Withdrawn, so not in your picks.' : rec.live.joined.includes(id) ? 'They have opened the tournament, so they get your messages.' : 'They have not opened the tournament yet. Send them your team’s invite so they get your messages.' + (isClub(t) ? ' Their place, handicap and matches stay as they are.' : ''), buttons: [
      ...(out ? [{ label: 'Bring back', main: true, run: () => squad(rec, { add: [{ id, name: p.name, hcp: p.hcp }] }, () => `${p.name} is back`) }] : []),
      ...(!out && !rec.live.joined.includes(id) && !t.cup.locked ? [{ label: 'Send the invite', main: true, run: () => teamInvite(rec, k, () => captain(rec)) }] : []),
      ...(isClub(t) && !out ? [{ label: rec.live.joined.includes(id) ? 'Handicap and CDH number' : 'Handicap, CDH number and email', stay: true, run: () => { closeSheet(); T.club.edit(rec, k, 'captain', id, () => captain(T.all.get(rec.code) ?? rec)); } }] : []),
      ...(!out ? [{ label: 'Take out of the team', danger: true, run: () => (locked ? sheet({ title: `${p.name} is in your picks`, text: `Your picks for round ${picked.n} are locked in. Taking ${p.name} out opens them again, and you send them once more.`, buttons: [{ label: 'Take out', danger: true, run: () => squad(rec, { remove: [id] }, () => 'Taken out. Pick again') }, { label: 'Cancel', quiet: true }] }) : squad(rec, { remove: [id] }, () => `${p.name} is out of the team`)) }] : []),
      { label: 'Cancel', quiet: true }] });
  }

  // ── Messages: one way ──────────────────────────────────────────
  function write(rec) {
    const { t } = rec.live, k = rec.cap.team, r = currentRound(t), own = new Set(teamIds(t, k)), mine = r && T.sent(rec, r, k);
    const field = (r?.groups.length ? r.groups.flatMap(g => sideIds(g, k)) : mine ? mine.ids : []).filter(id => own.has(id)).length;
    let to = 'team';
    const choices = () => seg('to', [['team', `Whole team (${own.size})`], ['field', `Playing round ${r?.n ?? ''} (${field})`]], to);
    sheet({
      title: 'Message your team', text: 'It shows in their app. They can’t reply.',
      html: `<div id="cm-to">${choices()}</div><label class="su-field"><span>Message</span><textarea id="cm-text" rows="5" maxlength="${TEXT}" autocapitalize="sentences">${esc(rec.msgDraft ?? '')}</textarea></label><p class="su-why" data-why></p>`,
      buttons: [{ label: 'Send message', main: true, stay: true, run: async () => {
        const text = $('cm-text').value.trim(), btn = $('setup-sheet').querySelector('.su-next');
        btn.disabled = true; btn.textContent = 'Sending…';
        try {
          const got = await api(`/${rec.code}/message`, 'POST', { key: rec.cap.key, to, text }, null, { rec });
          const now = T.all.get(rec.code) ?? rec;
          now.live.messages = [...(now.live.messages ?? []).filter(m => !m.mine), ...got.messages]; now.msgSeen = Math.max(now.msgSeen ?? 0, ...got.messages.map(m => m.id)); delete now.msgDraft; await keep(now);
          closeSheet(); captain(now); say(`Sent to ${plural(got.n, 'player')}`);
        } catch (e) { btn.disabled = false; btn.textContent = 'Send message'; $('setup-sheet').querySelector('[data-why]').textContent = e.message; }
      } }, { label: 'Cancel', quiet: true }],
      wire: el => {
        const box = $('cm-text'), why = () => gate(el, !box.value.trim() ? 'Type a message to send' : to === 'field' && !field ? `Lock in your picks for round ${r?.n ?? ''} first` : !own.size ? 'There is nobody in your team yet' : '');
        box.addEventListener('input', () => { rec.msgDraft = box.value; why(); });
        $('cm-to').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { to = b.dataset.v; $('cm-to').innerHTML = choices(); why(); } });
        why();
      },
    });
  }
  // What players see: over whatever they are doing, until they press OK
  let note = null;
  // An assistant gets the messages their captain sends to the team as well (me). Swaps come the same way in a Club Match.
  const toMe = m => !m.mine || m.me;
  const unread = rec => [...(rec.live?.messages ?? []).filter(m => toMe(m) && m.id > (rec.msgSeen ?? 0)), ...(T.club?.swaps(rec) ?? []).map(e => ({ swap: true, id: e.id, team: e.team, text: e.lines.join('\n') }))];
  // A message from an assistant is signed by them
  const SIGNED = /\n– (.+), assistant captain$/;
  function paintMessage() {
    const rec = [...T.all.values()].find(q => isSquad(q) && !q.removedAt && !q.deletedAt && !q.gone && unread(q).length);
    if (!rec) { note?.el.remove(); note = null; return; }
    const [m] = unread(rec), more = unread(rec).length - 1;
    if (note?.code === rec.code && note.id === m.id && note.swap === !!m.swap && note.more === more) return;
    note?.el.remove();
    const el = document.body.appendChild(Object.assign(document.createElement('div'), { className: `cap-note is-${m.team}` }));
    note = { code: rec.code, id: m.id, swap: !!m.swap, more, el };
    const by = SIGNED.exec(m.text)?.[1];
    el.style.cssText = styleOf(rec.live.t.cup);
    el.setAttribute('role', 'alert');
    el.innerHTML = `<small>${STRIPES}${m.swap ? `${esc(team(rec, m.team).name)} changed a player` : `${esc(by ?? team(rec, m.team).captain?.name ?? 'Your captain')}, ${by ? 'assistant ' : ''}captain of ${esc(team(rec, m.team).name)}`}</small><p>${esc(m.text.replace(SIGNED, ''))}</p><button type="button">${more ? `OK, next of ${more}` : 'OK'}</button>`;
    el.querySelector('button').onclick = () => { const now = T.all.get(rec.code) ?? rec; now[m.swap ? 'logSeen' : 'msgSeen'] = m.id; keep(now); paintMessage(); };
  }
  /** The messages a player has had, on the tournament's page. */
  const inbox = rec => { const got = (rec.live.messages ?? []).filter(toMe); return got.length ? `${label('From your captain')}<div class="su-card">${[...got].reverse().slice(0, 10).map(m => `<div class="su-row cap-msg-row"><span class="su-id"><b>${esc(m.text)}</b><small>${dayTime(m.at)}</small></span></div>`).join('')}</div>` : ''; };

  // ── The captain button, and being told ─────────────────────────
  const fab = document.body.appendChild(Object.assign(document.createElement('button'), { type: 'button', className: 'cap-fab', hidden: true }));
  const mine = () => [...T.all.values()].filter(liveCap).sort((a, b) => (b.live.t.createdAt ?? 0) - (a.live.t.createdAt ?? 0));
  fab.addEventListener('click', () => {
    const all = mine();
    if (all.length < 2) { if (all[0]) T.enterCaptain(all[0]); return; }
    sheet({ title: 'Which team?', buttons: [...all.map(rec => ({ label: `${team(rec, rec.cap.team).name}, ${rec.live.t.name}`, run: () => T.enterCaptain(rec) })), { label: 'Cancel', quiet: true }] });
  });
  // Just above whatever is fixed to the bottom of this screen, so it never covers the way forward
  function placeButton() {
    if (fab.hidden) return;
    const at = document.querySelector('.screen.active')?.getBoundingClientRect(), bars = [...document.querySelectorAll('#bottom-nav, #game-bottom-bar, .screen.active .su-foot')].map(el => el.getBoundingClientRect()).filter(r => r.height && r.top > innerHeight / 2 && r.top < innerHeight);
    fab.style.bottom = `${innerHeight - Math.min(innerHeight - 8, ...bars.map(r => r.top)) + 10}px`;
    fab.style.right = `${Math.max(0, innerWidth - (at?.right || innerWidth)) + 12}px`;
  }
  const placeSoon = () => { requestAnimationFrame(placeButton); setTimeout(placeButton, 350); };
  window.addEventListener('resize', placeSoon); document.addEventListener('click', () => { if (!fab.hidden) placeSoon(); }, true);
  function paintButton() {
    const all = app.me() ? mine() : [], rec = all[0], busy = !rec || T.captainBusy(), k = rec?.cap.team;
    fab.hidden = busy; document.body.classList.toggle('has-cap', !busy);
    if (busy) return;
    placeSoon();
    const html = `${STRIPES}<span>Captain</span>`;
    fab.style.cssText = styleOf(rec.live.t.cup);
    fab.className = `cap-fab is-${all.length > 1 && all.some(q => q.cap.team !== k) ? 'both' : k}`; fab.setAttribute('aria-label', `Captain’s page, ${team(rec, k).name}`);
    if (fab.dataset.html !== html) { fab.dataset.html = html; fab.innerHTML = html; }
  }
  /** On Home and in Tournaments until the captain's page has been opened. */
  const banners = () => mine().filter(r => r.capNew).map(rec => `<button type="button" class="cap-banner is-${rec.cap.team}" data-a="capt" data-v="${rec.code}" style="${styleOf(rec.live.t.cup)}">${STRIPES}<span><b>You’ve been made ${rec.cap.asst ? 'assistant ' : ''}captain of ${esc(team(rec, rec.cap.team).name)}</b><small>in ${esc(rec.live.t.name)}. Tap to ${rec.cap.asst ? 'help run the team' : 'open your captain’s page'}</small></span>${chevron}</button>`).join('');

  // ================================================================
  // INVITES
  // ================================================================
  // Who has not opened the match yet, so the same invite can go to each by name. Sent marks stay on this phone.
  function waiting(rec, k, mineNow) {
    const { t, players, joined } = rec.live, own = new Set(teamIds(t, k)), cap = t.cup.teams[k].captain?.id;
    return players.filter(p => own.has(p.id) && p.id !== cap && p.id !== rec.me && !joined.includes(p.id)).map(p => { const known = mineNow.flatMap(x => x.players).filter(q => sameName(q.name, p.name)), s = { email: known.find(q => q.email)?.email, cid: known.find(q => q.cid)?.cid }; return { id: p.id, name: p.name, email: s.email, told: !!(s.cid ?? app.friends().find(f => sameName(f.name, p.name))?.cloudPlayerId) }; });
  }
  async function invitePage(rec, { k, role, title, meta, words, lead, back }) {
    let got;
    const mineNow = role === 'player' ? await teamsOf(app) : null;
    const ok = await run(null, '', async () => { got = await api(`/${rec.code}/invite/${k}`, 'POST', { role, ...(role === 'player' && rec.cap?.team === k ? { key: rec.cap.key } : {}) }, rec.secret, { rec }); return true; });
    if (!ok) return;
    const url = T.linkFor(got.invite), text = words(got.invite);
    show(rec, () => {});
    const sent = ids => { const now = fresh(rec); now.invited = { ...now.invited, ...Object.fromEntries(ids.map(id => [id, Date.now()])) }; keep(now); draw(); };
    const draw = () => { const wait = mineNow ? waiting(fresh(rec), k, mineNow) : [], mail = wait.filter(p => p.email), at = fresh(rec).invited ?? {}; page({
      key: `invite-${got.invite}`, title, meta, back,
      body: `${wait.length ? `${label('Not in the match on their phone yet', String(wait.length))}${mail.length ? `<button type="button" class="su-second tn-wide" data-a="mail">Email ${mail.length > 1 ? `the ${mail.length} with an address` : esc(mail[0].name)}</button>` : ''}<div class="su-card su-gap">${wait.map(p => `<div class="su-row">${avatar(p.name)}<span class="su-id"><b>${esc(p.name)}</b><small>${at[p.id] ? `Sent ${dayTime(at[p.id])}` : p.told ? 'Told in their app' : 'Not sent yet'}</small></span><button type="button" class="su-pill${at[p.id] || p.told ? '' : ' is-dark'}" data-a="to" data-v="${p.id}" aria-label="Send the invite to ${esc(p.name)}">${at[p.id] ? 'Send again' : 'Send'}</button></div>`).join('')}</div>` : ''}${wait.length ? label('Or one invite for everyone') : ''}<div class="su-card tn-qr">${isClub(rec.live.t) ? T.club.crest(rec, k, 'is-big') : ''}<div id="tn-qr" aria-hidden="true"></div><b>${got.invite}</b><p>${lead}</p></div>
        <button type="button" class="tn-dark" data-a="share">${mineNow ? 'Send to a group chat' : 'Send the invite'}</button><button type="button" class="su-second tn-wide" data-a="copy">Copy the message</button>
        ${label('What they get')}<div class="su-card cap-words">${esc(text)}<br>${esc(url)}</div>`,
      on: {
        to: async id => { const p = wait.find(q => q.id === id); if (await share({ title: rec.name, text: `${p.name.split(' ')[0]}, ${text[0].toLowerCase()}${text.slice(1)}`, url })) sent([id]); },
        mail: () => { location.href = mailTo(mail.map(p => p.email), `${rec.name}: ${title}`, `${text}\n\n${url}`); sent(mail.map(p => p.id)); },
        share: () => share({ title: rec.name, text, url }), copy: async (_, b) => { const all = `${text}\n${url}`; try { await navigator.clipboard.writeText(all); b.textContent = 'Copied'; } catch { app.showCopy('Copy this message', all); } } },
      wire: async el => { const at = el.querySelector('#tn-qr'); try { at.innerHTML = await app.qr(url); } catch { at.textContent = 'QR unavailable. Send the link or code instead.'; } },
    }); };
    draw();
  }
  const WHO = 'Only the captains and scorers need the app. We need a scorer for each group that goes out.';
  const teamInvite = (rec, k, back) => { const x = team(rec, k); return invitePage(rec, { k, role: 'player', title: `Join ${x.name}`, meta: rec.live.t.name, back, lead: `Players scan this, or type the code. The same invite works for the whole team.${isClub(rec.live.t) ? ` ${WHO}` : ''}`, words: code => `You’re wanted for ${x.name} in ${rec.live.t.name}. Tap the link to join my team on Leaderboard, or enter code ${code} in the app.` }); };
  const captainInvite = (rec, k, back) => { const x = team(rec, k), who = x.captain?.name ?? 'the captain', first = who.split(' ')[0]; return invitePage(rec, { k, role: 'captain', title: `Invite ${first}`, meta: `Captain of ${x.name}`, back, lead: `For ${esc(first)} only. It works once, and makes whoever opens it captain.`, words: code => `${x.captain ? `${first}, you’re` : 'You’re'} captain of ${x.name} in ${rec.live.t.name}! Tap the link to get Leaderboard, or enter code ${code} in the app. Then set up your player and ${isClub(rec.live.t) ? `add your players, by typing them in or from a handicap list. ${WHO}` : 'pick your team.'}` }); };

  return { captain, liveCap, paintMessage, paintButton, banners, inbox, unread, teamInvite, captainInvite, TEAMS };
}
