// ================================================================
// LEADERBOARD ADMIN — admin-players.js
// The Players tab: who may start a tournament, Ryder Cup, Club Match or league. Each tick is saved as it is made.
// The rule itself is on the server (WHO MAY START WHAT in cloudflare-worker.js). Names are never kept on this phone.
// ================================================================
export const KINDS = [['tournament', 'Tournament Admin', '', 'Tournaments'], ['ryder', 'Ryder Cup Admin', '', 'Ryder Cups'], ['club', 'Club Match Admin', 'Captain', 'Club Matches'], ['league', 'League Admin', '', 'Leagues']];
const FROM = { paid: 'a purchase' };

/** what it needs from admin-app.js: { api, ask, tell, toast, esc, btn, plural, fmtDate, put } */
export function createPlayers({ api, ask, tell, toast, esc, btn, plural, fmtDate, put }) {
  const $ = id => document.getElementById(id);
  let got = null, q = '', ticked = false, fault = '', asked = 0, timer = null;

  async function load(more = false) {
    const mine = ++asked, from = more ? got.list.length : 0;
    try {
      const d = await api(`/players?q=${encodeURIComponent(q)}${ticked ? '&ticked=1' : ''}&from=${from}`);
      if (mine !== asked) return;
      got = more ? { ...d, list: [...got.list, ...d.list.filter(p => !got.list.some(x => x.id === p.id))] } : d; fault = '';
    } catch (e) {
      if (mine !== asked) return;
      fault = e.noAnswer ? 'Players need signal. Try again when there is some.' : e.status === 404 ? 'Paste the new cloudflare-worker.js into Cloudflare to use this page.' : e.message;
    }
    draw();
  }

  const has = (p, kind) => p.access.some(a => a.kind === kind && a.source === 'manual');
  const card = p => {
    const other = p.access.filter(a => a.source !== 'manual');
    return `<div class="card player" data-player="${esc(p.id)}"><h2>${esc(p.name)}</h2><p class="meta">${esc([p.hcp == null ? 'No index' : `Index ${p.hcp < 0 ? `+${-p.hcp}` : p.hcp}`, p.seen ? `last used ${fmtDate(p.seen)}` : `joined ${fmtDate(p.since)}`].join(', '))}</p>
      <div class="ticks">${KINDS.map(([k, title, what]) => `<label><input type="checkbox" data-kind="${k}"${has(p, k) ? ' checked' : ''}><span><b>${title}</b>${what ? `<small>${what}</small>` : ''}</span></label>`).join('')}</div>
      ${other.length ? `<p class="small">${other.map(a => `${KINDS.find(k => k[0] === a.kind)?.[1] ?? esc(a.kind)} also comes from ${a.from ? `their society, ${esc(a.from)}` : FROM[a.source] ?? esc(a.source)}${a.endsAt ? `, until ${fmtDate(a.endsAt)}` : ''}.`).join(' ')}</p>` : ''}</div>`;
  };
  function draw() {
    if (!got) { put('players-rule', ''); put('players-list', fault ? `<div class="card is-amber"><b>${esc(fault)}</b></div>` : '<p class="meta">Loading…</p>'); return; }
    put('players-rule', got.on
      ? `<div class="card"><h2>Access is switched on</h2><p class="meta">Only players with a tick, and members of societies that have one, can start a competition. Everyone else only sees “Join a tournament”.</p><div class="acts">${btn('players-rule', 'Switch off')}</div></div>`
      : `<div class="card is-amber"><h2>Access is not switched on yet</h2><p>Anyone can still start any competition. Tick yourself and your organisers first, then switch it on.</p><div class="acts">${btn('players-rule', 'Switch on', '', 'btn-main')}</div></div>`);
    put('players-count', `<span>${q ? 'Found' : ticked ? 'With access' : 'Players'}</span><span>${q ? '' : `${got.ticked} of ${got.players} ${got.ticked === 1 ? 'has' : 'have'} access`}</span>`);
    put('players-list', `${fault ? `<div class="card is-amber"><b>${esc(fault)}</b></div>` : ''}<div class="cards">${got.list.map(card).join('')}</div>${got.list.length ? '' : `<div class="empty"><b>${q ? 'Nobody found' : 'Nobody yet'}</b><p>${q ? 'Players show here once they have made their profile in the app.' : ticked ? 'Nobody has a tick.' : ''}</p></div>`}${got.more ? btn('players-more', 'Show more', '', 'btn-quiet wide') : ''}`);
  }

  async function tick(box) {
    const id = box.closest('[data-player]').dataset.player, p = got.list.find(x => x.id === id), kind = box.dataset.kind, on = box.checked, held = document.activeElement === box, title = KINDS.find(k => k[0] === kind)[1];
    box.disabled = true;
    try {
      const had = p.access.length > 0;
      p.access = (await api(`/players/${id}/access`, 'PUT', { kind, on })).access;
      got.ticked += (p.access.length > 0) - had; toast(`${p.name}: ${title} ${on ? 'on' : 'off'}`);
    } catch (e) {
      box.checked = !on;
      tell('Not saved', e.noAnswer ? 'The server didn’t answer. Check your signal and tick it again.' : e.message);
    }
    box.disabled = false; if (held) box.focus({ preventScroll: true });
    // The boxes already show it. Only the rest is drawn again, so that the page doesn't move and the box keeps the focus
    const at = $('players-list'), count = $('players-count').lastElementChild;
    at.dataset.was = ''; if (count && !q) count.textContent = `${got.ticked} of ${got.players} ${got.ticked === 1 ? 'has' : 'have'} access`; $('players-count').dataset.was = '';
  }
  async function rule() {
    const on = !got.on;
    const yes = await ask(on ? { title: 'Switch access on?', text: `${got.ticked ? `${plural(got.ticked, 'player')} ${got.ticked === 1 ? 'has' : 'have'} a tick` : 'Nobody has a tick yet, not even you'}. Everyone else will only see “Join a tournament”. Competitions already set up carry on, with the same organisers and captains.`, buttons: [{ label: 'Switch on', main: true }] }
      : { title: 'Switch access off?', text: 'Anyone will be able to start any competition again. The ticks are kept.', buttons: [{ label: 'Switch off', danger: true }] });
    if (!yes) return;
    got.on = (await api('/players/rule', 'PUT', { on })).on; draw(); toast(`Access is ${got.on ? 'on' : 'off'}`);
  }

  $('players-q').addEventListener('input', e => { q = e.target.value.trim(); clearTimeout(timer); timer = setTimeout(() => load(), 250); });
  $('players-ticked').addEventListener('click', () => { ticked = !ticked; $('players-ticked').setAttribute('aria-pressed', ticked); load(); });
  $('players-list').addEventListener('change', e => { if (e.target.matches('[data-kind]')) tick(e.target); });
  return { open: () => { draw(); load(); }, DO: { 'players-rule': rule, 'players-more': () => load(true) }, forget: () => { got = null; fault = ''; asked++; } };
}
