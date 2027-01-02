// ================================================================
// LEADERBOARD ADMIN — admin-societies.js
// The Societies tab: every golf society, who runs it, what it may start, and its Society Admin. A new one starts with an
// invitation to its first admin. The server side is under "Societies, from Course Admin" in cloudflare-worker.js.
// ================================================================
import { KINDS } from './admin-players.js?v=20270102c';
const STATUS = { active: ['Active', 'green'], invited: ['Invited', 'amber'], empty: ['No admin', 'grey'] };

/** what it needs from admin-app.js: { api, ask, tell, toast, esc, btn, pill, plural, fmtDate, put, noSignal } */
export function createSocieties({ api, ask, tell, toast, esc, btn, pill, plural, fmtDate, put, noSignal }) {
  const $ = id => document.getElementById(id);
  let got = null, fault = '', asked = 0;
  const open = new Set(), find = id => got.societies.find(s => s.id === id);

  async function load() {
    const mine = ++asked;
    try { const d = await api('/societies'); if (mine !== asked) return; got = d; fault = ''; } catch (e) {
      if (mine !== asked) return;
      fault = e.noAnswer ? 'Societies need signal. Try again when there is some.' : e.status === 404 ? 'Paste the new cloudflare-worker.js into Cloudflare to use this page.' : e.message;
    }
    draw();
  }

  const ticks = (has, name = 'kind') => `<div class="ticks">${KINDS.map(([k, , , title]) => `<label><input type="checkbox" data-${name}="${k}"${has.includes(k) ? ' checked' : ''}><span><b>${title}</b></span></label>`).join('')}</div>`;
  const person = a => `<b>${esc(a.name)}</b>${a.title ? `, ${esc(a.title)}` : ''}<br><small>${esc(a.email)}. ${a.ready ? (a.lastIn ? `Last signed in ${fmtDate(a.lastIn)}` : 'Has not signed in yet') : a.invitedAt ? `Invited ${fmtDate(a.invitedAt)}, has not chosen a password yet` : 'The invitation has not been emailed yet'}</small>`;
  const card = s => `<div class="card society" data-society="${esc(s.id)}"><div class="top"><h2><a href="/society?support=${esc(s.id)}">${esc(s.name)}</a></h2>${pill(...STATUS[s.status])}</div>
    <p class="meta">${[plural(s.members, 'active member'), plural(s.admins.length, 'admin'), plural(s.comps, 'competition')].join(', ')}</p><p class="meta">${s.lastAt ? `Last activity ${fmtDate(s.lastAt)}` : `No activity yet. Made ${fmtDate(s.createdAt)}`}</p>
    <div class="acts"><a class="btn-main" href="/society?support=${esc(s.id)}">Open Society Admin</a></div>
    <details${open.has(s.id) ? ' open' : ''}><summary>Access and admins</summary>
      <p class="small">What this society can start, and its members in the app. ${s.members ? `${plural(s.linked, 'member')} of ${s.members} ${s.linked === 1 ? 'has' : 'have'} this email confirmed in the app.` : ''}</p>${ticks(s.access)}
      <dl class="facts"><div class="fact"><dt>Admins</dt><dd>${s.admins.map(person).join('<br>') || 'Nobody can sign in yet'}</dd></div></dl>
      <div class="acts">${btn('society-invite', 'Invite an admin', s.id)}</div></details></div>`;
  function draw() {
    put('societies-list', `${fault ? `<div class="card is-amber"><b>${esc(fault)}</b></div>` : ''}${!got ? (fault ? '' : '<p class="meta">Loading…</p>') : `<div class="acts" style="margin-bottom:12px">${btn('society-new', 'Create a society', '', 'btn-main')}</div>
      <div class="label"><span>Societies</span><span>${got.societies.length || ''}</span></div>${got.on ? '' : '<div class="card is-amber" style="margin-bottom:10px"><p>Access is not switched on yet, so the ticks here hold nobody back. The switch is in Players.</p></div>'}
      <div class="cards">${got.societies.map(card).join('')}</div>${got.societies.length ? '' : '<div class="empty"><b>No societies yet</b><p>Create one and its first admin gets an email to set up their sign-in.</p></div>'}`}`);
  }
  const redraw = () => { $('societies-list').dataset.was = ''; draw(); };

  const box = (k, name, type, more = '') => `<label class="field" style="margin-top:12px">${name}<input id="soc-${k}" type="${type}" autocomplete="off" ${more}></label>`;
  const PERSON = `${box('name', 'Name', 'text', 'maxlength="40" autocapitalize="words"')}${box('title', 'Title, such as Secretary. Optional', 'text', 'maxlength="60"')}${box('email', 'Email', 'email', 'maxlength="200" autocapitalize="off"')}<p class="warn" id="soc-err" role="alert"></p>`;
  /** Asks, and keeps the box open with the words in it until the server has said yes. */
  const form = ({ title, text, html, yes, read, send }) => ask({ title, text, html, buttons: [{ label: yes, main: true }], wire: (el, close) => { el.addEventListener('input', () => { el.querySelector('#soc-err').textContent = ''; }); el.addEventListener('click', async e => {
    const b = e.target.closest('[data-i="0"]'); if (!b) return;
    e.stopImmediatePropagation();
    const val = k => el.querySelector(`#soc-${k}`).value.trim(), say = t => { el.querySelector('#soc-err').textContent = t; }, who = { name: val('name'), title: val('title'), email: val('email') }, v = read(el, val);
    const bad = v.wrong ?? (!who.name ? 'Enter the admin’s name.' : !/^\S+@\S+\.\S+$/.test(who.email) ? 'Enter the admin’s email address.' : '');
    if (bad) { say(bad); return; }
    b.disabled = true; say('');
    try { close({ who, ...await send(v, who) }); } catch (x) { if (x.noAnswer) { close(null); noSignal('Sending an invitation'); load(); } else { say(x.message); b.disabled = false; } }
  }, true); } });
  const told = r => {
    if (r.invited === false) tell('The email was not sent', `${r.who.name} could not be emailed. Open Society Admin, then Captains & admins, to send the invitation again.`);
    else toast(r.invited ? `Invitation sent to ${r.who.name}` : `${r.who.name} can sign in already, with the password they have`);
    load();
  };
  async function create() {
    const r = await form({ title: 'Create a society', text: 'Its first admin is emailed a link to choose a password. They can do everything in the society, and can add others.', yes: 'Create and send the invitation',
      html: `${box('society', 'Society name', 'text', 'maxlength="60" autocapitalize="words"')}<p class="small" style="margin-top:14px"><b>What it can start.</b> Its members get the same in the app.</p>${ticks(KINDS.map(k => k[0]), 'may')}<h3 style="margin-top:18px;font-size:16px">First admin</h3>${PERSON}`,
      read: (el, val) => ({ society: val('society'), may: [...el.querySelectorAll('[data-may]:checked')].map(x => x.dataset.may), ...(val('society') ? {} : { wrong: 'Enter the society’s name.' }) }),
      send: (v, admin) => api('/societies', 'POST', { name: v.society, may: v.may, admin }) });
    if (r) { open.add(r.club.id); told(r); }
  }
  async function invite(id) {
    const r = await form({ title: `Invite an admin to ${find(id).name}`, text: 'They can do everything in the society, and can add others.', yes: 'Send the invitation', html: PERSON, read: () => ({}), send: (_, who) => api(`/societies/${id}/invite`, 'POST', who) });
    if (r) told(r);
  }
  async function tick(el) {
    const s = find(el.closest('[data-society]').dataset.society), kind = el.dataset.kind, on = el.checked, title = KINDS.find(k => k[0] === kind)[3];
    el.disabled = true;
    try { s.access = (await api(`/societies/${s.id}/access`, 'PUT', { kind, on })).access; toast(`${s.name}: ${title} ${on ? 'on' : 'off'}`); }
    catch (e) { tell('Not saved', e.noAnswer ? 'The server didn’t answer. Check your signal and tick it again.' : e.message); }
    redraw(); $('societies-list').querySelector(`[data-society="${s.id}"] [data-kind="${kind}"]`)?.focus({ preventScroll: true });
  }

  $('societies-list').addEventListener('change', e => { if (e.target.matches('[data-kind]')) tick(e.target); });
  $('societies-list').addEventListener('toggle', e => { const id = e.target.closest('[data-society]')?.dataset.society; if (id) open[e.target.open ? 'add' : 'delete'](id); }, true);
  return { open: () => { draw(); load(); }, DO: { 'society-new': create, 'society-invite': invite }, forget: () => { got = null; fault = ''; asked++; open.clear(); } };
}
