// ================================================================
// LEADERBOARD CLUB ADMIN — club-admin.js
// The desktop pages for golf clubs at /club: members, captains and admins, the course, competitions, reports and settings.
//
//   club-rules.js    what is worked out here. Pure, tested
//   club-comps.html  a competition, run by the same code as the app (js/tournament.js), in a frame beside the menu
//   club-sw.js       makes it an app that can be installed. Nothing about members is kept on the computer
//
// The server is reached through this site's own address (vercel.json passes /club-api on to the Worker), so the session is
// in a cookie that no script can read. What each person may do is decided there (CLUB ADMIN in cloudflare-worker.js). The
// pages only hide what would be refused. Steve opens a club with ?support=<club>, using the Course Admin session.
//
// /society is the same page for a golf society, as Society Admin. It has no course, and its words are in W below.
// ================================================================
import { readList, canRead, peopleIn } from './js/handicap-file.js?v=20270102c';
import { shrinkPicture } from './js/club-picture.js?v=20270102c';
import * as Tee from './js/tee-pill.js?v=20270102c';
import { cardChanges, cardProblems } from './admin-rules.js?v=20270102c';
import { PERMS as CLUB_PERMS, SOCIETY_PERMS, STARTS, fmtIndex, plural, gameTitle, KIND, STATUS, toCsv, textOf, report, staleIn, organiserLink } from './club-rules.js?v=20270102c';

const $ = id => document.getElementById(id), LOGOS = 'https://leaderboardsync.sw-77d.workers.dev/courses/logo/', MINE = 'lbclub:';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const day = v => (v ? new Date(v.length === 10 ? v + 'T12:00' : v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '–');
const when = v => new Date(v).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const LOGO = '<svg viewBox="170 170 670 670" aria-hidden="true"><rect x="250" y="660" width="120" height="170" rx="28" fill="#fff"/><rect x="430" y="560" width="120" height="270" rx="28" fill="#b9deff"/><rect x="610" y="440" width="120" height="390" rx="28" fill="#6fbaff"/><rect x="313" y="180" width="34" height="490" rx="17" fill="#fff"/><path d="M347 205L760 302 347 405z" fill="#6fbaff"/></svg>';
document.querySelectorAll('[data-logo]').forEach(el => { el.innerHTML = LOGO; el.firstChild.setAttribute('width', el.dataset.logo); el.firstChild.setAttribute('height', el.dataset.logo); });

// ── A club or a society ──────────────────────────────────────────
const SOC = /^\/society\b/i.test(location.pathname), PERMS = SOC ? SOCIETY_PERMS : CLUB_PERMS;
const W = SOC ? { admin: 'Society Admin', path: '/society', one: 'society', Crest: 'Society logo' } : { admin: 'Club Admin', path: '/club', one: 'club', Crest: 'Club crest' };
const ofKind = list => list.filter(c => (c.kind === 'society') === SOC);
if (SOC) {
  document.title = `${W.admin} · Leaderboard`; $('gate').querySelector('h1').textContent = W.admin; $('side').setAttribute('aria-label', W.admin);
  document.querySelector('link[rel=manifest]').href = '/society-manifest.json'; document.querySelector('meta[name=apple-mobile-web-app-title]').content = W.admin;
}

// ── The server ───────────────────────────────────────────────────
const support = /^k_[a-z0-9]{10}$/.test(new URLSearchParams(location.search).get('support') ?? '') ? new URLSearchParams(location.search).get('support') : null;
let CLUB = null, ME = null, COUNTS = {}, ACCESS = null, courseIds = [], myClubs = [], inside = false;
const may = (...p) => p.some(x => ME?.perms.includes(x));
async function ask(path, method = 'GET', body) {
  let r;
  try { r = await fetch('/club-api' + path, { method, credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout?.(30000), headers: { 'X-Club-Request': '1', ...(support ? { 'X-Club-Support': '1' } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) }); } catch { throw new Error('Could not reach the server. Check the connection and try again.'); }
  const j = await r.json().catch(() => null);
  if (r.ok && j) return j.data ?? j;
  if (r.status === 401 && inside) signedOut();
  const e = j?.error;
  throw Object.assign(new Error(e?.message ?? (typeof e === 'string' ? e : r.status === 404 ? `${W.admin} is not on the server yet.` : 'Something went wrong. Please try again.')), { status: r.status, code: e?.code ?? j?.code, problems: e?.problems });
}
const api = (path = '', method, body) => ask(`/clubs/${CLUB?.id ?? support}${path}`, method, body);
const signedOut = () => { inside = false; if ($('ask').open) $('ask').close(); $('comps').removeAttribute('src'); loadedFrame = null; if (support) gate('stop', 'Your Course Admin sign-in has ended.'); else gate('login', 'Your sign-in has ended. Please sign in again.'); };

// ── Small things every page uses ─────────────────────────────────
let toastTimer;
const toast = text => { const t = $('toast'); t.textContent = text; t.classList.add('is-on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('is-on'), 3500); };
/** A question in a box. run(form values) keeps it open and shows the words when it throws. Answers what run gave, or null. */
function dialog({ title, text = '', html = '', yes = 'OK', no = 'Cancel', danger = false, run = () => true, wire }) {
  return new Promise(done => {
    const d = $('ask'); let out = null;
    d.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}${html}<p class="bad" role="alert"></p><div class="acts">${no ? `<button type="button" class="second" data-no>${esc(no)}</button>` : ''}<button class="${danger ? 'danger' : 'main'}">${esc(yes)}</button></div></form>`;
    const f = d.querySelector('form');
    d.querySelector('[data-no]')?.addEventListener('click', () => d.close());
    f.addEventListener('submit', async e => {
      e.preventDefault(); const b = f.querySelector('.acts button:last-child'); b.disabled = true; d.querySelector('.bad').textContent = '';
      try { out = await run(Object.fromEntries(new FormData(f)), f) ?? true; d.close(); } catch (x) { d.querySelector('.bad').textContent = x.message; }
      b.disabled = false;
    });
    d.onclose = () => done(out);
    wire?.(f); d.showModal();
  });
}
const tell = (title, text) => dialog({ title, text, yes: 'OK', no: '' });
const box = (title, text, body = '') => `<section class="box"><h2>${title}</h2>${text ? `<p class="small">${text}</p>` : ''}${body}</section>`;
const top = (title, lead = '', acts = '') => `<div class="page-top"><div><h1>${title}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}</div>${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;
const btn = (act, text, cls = 'second', id = '') => `<button type="button" class="${cls}" data-act="${act}" data-id="${esc(id)}">${text}</button>`;
const pill = (text, kind = '') => `<span class="pill${kind ? ` is-${kind}` : ''}">${esc(text)}</span>`;
const table = (head, rows, none = 'Nothing here yet.') => (rows.length ? `<div class="table"><table><thead><tr>${head.map(h => { const [t, c] = Array.isArray(h) ? h : [h, '']; return `<th${c ? ` class="${c}"` : ''}>${t}</th>`; }).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : `<div class="empty">${none}</div>`);
const logoOf = (ver, alt = '') => `<img src="${LOGOS}${esc(ver)}" alt="${esc(alt)}">`;
function save(name, data, type) { const url = URL.createObjectURL(new Blob([data], { type })), a = Object.assign(document.createElement('a'), { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30e3); }
const slug = () => CLUB.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, ''), today = () => new Date().toLocaleDateString('sv-SE');
const saveCsv = (what, rows) => { save(`${slug()}-${what}-${today()}.csv`, toCsv(rows), 'text/csv;charset=utf-8'); api('/exported', 'POST', { what: `${what}.csv` }).catch(() => {}); };

// ── Pages ────────────────────────────────────────────────────────
// Each draws itself into #main. acts: what its buttons do. leave() answers false to stay, when something is not saved.
const PAGES = [['home', 'Overview'], ['comps', 'Competitions'], ['members', 'Members'], ['course', 'Course'], ['staff', 'Captains & admins'], ['reports', 'Reports', 'reports'], ['scores', 'Scores for handicap'], ['settings', SOC ? 'Society settings' : 'Club settings'], ['activity', 'Activity', 'staff']].filter(p => !SOC || !['course', 'scores'].includes(p[0]));
const draws = {}; let now = null, acts = {}, dirty = () => false, turn = 0;
const show = (html, a = {}) => { $('main').innerHTML = html; acts = a; };
function menu() {
  $('links').innerHTML = PAGES.filter(p => !p[2] || may(p[2])).map(([k, t]) => `<a href="#${k}"${now === k ? ' aria-current="page"' : ''}${k === 'scores' ? ' class="is-off"' : ''}>${esc(k === 'course' && courseIds.length > 1 ? 'Courses' : t)}${k === 'scores' ? '<small>Soon</small>' : ''}</a>`).join('');
  $('club-name').innerHTML = `${CLUB.crest ? logoOf(CLUB.crest) : ''}<span>${esc(CLUB.name)}</span>`;
  $('who').innerHTML = support ? '<b>Leaderboard support</b><a href="/admin">Back to Course Admin</a>' : `<b>${esc(ME.name)}</b>${esc(ME.title ?? '')}${myClubs.length > 1 ? '<button type="button" data-out="clubs">Change ${W.one}</button>' : ''}<button type="button" data-out="out">Sign out</button>`;
}
async function go() {
  const [page, ...rest] = (location.hash.slice(1) || 'home').split('/'), known = PAGES.find(p => p[0] === page && (!p[2] || may(p[2]))) ? page : 'home', mine = ++turn;
  now = known; dirty = () => false; document.body.classList.remove('menu-open'); $('menu').setAttribute('aria-expanded', 'false');
  menu(); $('bar-title').textContent = PAGES.find(p => p[0] === known)[1]; document.title = `${PAGES.find(p => p[0] === known)[1]} · ${CLUB.name}`;
  const framed = known === 'comps' && rest.length > 0; $('comps').hidden = !framed; $('main').hidden = framed;
  if (framed) { openComp(rest); return; }
  const wait = setTimeout(() => mine === turn && show('<p class="lead">Loading…</p>'), 250);
  try { await draws[known](rest, () => mine === turn); } catch (e) { if (mine === turn && inside) show(`${top(PAGES.find(p => p[0] === known)[1])}<div class="note is-red">${esc(e.message)}</div><p style="margin-top:14px">${btn('again', 'Try again')}</p>`, { again: go }); }
  clearTimeout(wait);
  if (mine === turn) { window.scrollTo(0, 0); $('main').focus({ preventScroll: true }); }
}
const to = hash => { if (location.hash === '#' + hash) go(); else location.hash = hash; };
let last = location.hash, putBack = false;
window.addEventListener('hashchange', async () => {
  if (putBack) { putBack = false; return; }
  if (!inside) return;
  if (dirty() && !await dialog({ title: 'Leave without saving?', text: 'The changes on this page will be lost.', yes: 'Leave', no: 'Stay', danger: true })) { putBack = true; location.hash = last || '#home'; return; }
  last = location.hash; go();
});
window.addEventListener('beforeunload', e => { if (inside && dirty()) e.preventDefault(); });
$('main').addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'), row = b ? null : e.target.closest('[data-go]');
  if (row && !e.target.closest('a, button, input')) { to(row.dataset.go); return; }
  if (!b || b.disabled || !acts[b.dataset.act]) return;
  b.disabled = true;
  try { await acts[b.dataset.act](b.dataset.id, b); } catch (x) { if (inside) tell('That was not done', [x.message, ...(x.problems ?? [])].join('\n')); }
  if (b.isConnected) b.disabled = false;
});
$('menu').addEventListener('click', () => { const on = document.body.classList.toggle('menu-open'); $('menu').setAttribute('aria-expanded', on); if (on) $('side').querySelector('a')?.focus(); });
document.addEventListener('click', e => { if (document.body.classList.contains('menu-open') && !e.target.closest('#side, #menu')) document.body.classList.remove('menu-open'); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') document.body.classList.remove('menu-open'); });

// ── Overview ─────────────────────────────────────────────────────
draws.home = async (_, still) => {
  const [home, { comps }] = await Promise.all([api(), api('/comps')]); if (!still()) return;
  CLUB = home.club; COUNTS = home.counts; ACCESS = home.access; menu();
  const open = comps.filter(c => c.status === 'open'), todo = [];
  if (may('members') && !COUNTS.members) todo.push('<a href="#members/upload">Upload your members</a> from a CSV file, so you can pick them for competitions.');
  if (may('brand') && !CLUB.crest) todo.push(SOC ? '<a href="#settings">Add the society’s logo</a>. It goes on your side in every new Club Match.' : '<a href="#settings">Add the club’s crest</a>. It goes on the course and on every new competition.');
  if (may('staff') && COUNTS.staff < 2) todo.push('<a href="#staff">Add your captains and admins</a>, and choose what each may do.');
  show(`${top(esc(CLUB.name))}
    <div class="stats"><a href="#members"><b>${(COUNTS.members ?? 0).toLocaleString('en-GB')}</b>active members</a><a href="#comps"><b>${open.length}</b>open competitions</a><a href="#staff"><b>${COUNTS.staff}</b>captains and admins</a></div>
    ${COUNTS.imported ? `<p class="small" style="margin-bottom:16px">Handicap indexes last uploaded ${when(COUNTS.imported)}.</p>` : ''}
    ${todo.length ? box('To get started', '', `<ul class="lines">${todo.map(t => `<li>${t}</li>`).join('')}</ul>`) : ''}
    ${ACCESS ? box('What your members can start', '', accessText()) : ''}
    <h2 style="margin:26px 0 10px">Open competitions</h2>${compTable(open.slice(0, 8), 'No competitions are open.')}`);
};

/** What the society's access covers. Nothing here says which members have it: that would tell one person about another's account. */
function accessText() {
  const has = Object.keys(STARTS).filter(k => ACCESS.may.includes(k)).map(k => STARTS[k]), names = has.length > 1 ? `${has.slice(0, -1).join(', ')} and ${has.at(-1)}` : has[0];
  return `<p style="margin-top:6px">${has.length ? `Your society’s access covers <b>${names}</b>. You can set them up here, and your active members can start them in the app.` : 'Your society has no access to start competitions yet. Ask Leaderboard to switch it on.'}${ACCESS.on ? '' : ' For now everyone on Leaderboard can start any competition, so nothing is held back.'}</p>
    ${has.length ? '<p class="small" style="margin-top:8px">A member gets this when the email on your members list is the recovery email they have confirmed in the app. It stops when you make them inactive.</p>' : ''}`;
}

// ── Competitions ─────────────────────────────────────────────────
const teamsLine = c => (c.teams?.[0] && c.teams?.[1] ? `${c.teams[0]} v ${c.teams[1]}` : ''), progress = c => (c.kind === 'league' ? plural(c.fixtures ?? 0, 'fixture') : c.status !== 'open' ? plural(c.rounds ?? 0, 'round') : `${c.closed ?? 0} of ${plural(c.rounds ?? 0, 'round')} closed`);
const compTable = (list, none) => table(['Name', 'Type', ['Starts', 'wide-only'], ['Players', 'n wide-only'], 'Progress', 'Status'], list.map(c => { const path = `comps/${c.kind === 'league' ? 'league' : 'open'}/${c.code}`, can = !['gone', 'deleted'].includes(c.status), back = c.status === 'deleted' && may('comps'); return `<tr${can ? ` class="go" data-go="${path}"` : ' class="is-off"'}><td>${can ? `<a href="#${path}">${esc(c.name)}</a>` : esc(c.name)}<small>${esc([teamsLine(c) === c.name ? '' : teamsLine(c), `Code ${c.code}`].filter(Boolean).join(', '))}</small></td><td>${KIND[c.kind]}${c.kind === 't' && c.game ? `<small>${esc(gameTitle(c.game))}</small>` : ''}</td><td class="wide-only">${day(c.starts)}</td><td class="n wide-only">${c.kind === 'league' ? plural(c.clubs ?? 0, 'club') : c.players}</td><td>${progress(c)}</td><td>${pill(STATUS[c.status] ?? c.status, c.status === 'open' ? 'green' : 'grey')}${back ? ` ${btn('restore', 'Bring back', 'link', c.code)}` : ''}</td></tr>`; }), `<b>${none}</b>`);
const draftKey = () => `${MINE}${CLUB.id}:drafts`, drafts = () => { try { return Object.values(JSON.parse(localStorage.getItem(draftKey())) ?? {}).filter(d => !d.removedAt); } catch { return []; } };
draws.comps = async (_, still) => {
  if (loadedFrame) $('comps').contentWindow.keepDraft?.();
  const { comps } = await api('/comps'); if (!still()) return;
  const open = comps.filter(c => c.status === 'open'), past = comps.filter(c => c.status !== 'open'), mine = may('comps') ? drafts() : [];
  show(`${top('Competitions', 'Club Matches, leagues and tournaments. Scores go in on a phone, and everything else can be done here.', may('comps') ? `${btn('leagues', 'Leagues')}${btn('teams', 'Saved teams')}${btn('adopt', 'Add one made on a phone')}${btn('new', 'New competition', 'main')}` : '')}
    ${mine.length ? `<h2 style="margin-bottom:10px">Not published yet</h2>${table(['Name', 'Last changed', ''], mine.sort((a, b) => b.editedAt - a.editedAt).map(d => `<tr><td>${esc(d.name || 'No name yet')}</td><td>${when(d.editedAt)}</td><td class="to">${btn('draft', 'Carry on', 'link', d.code)} &nbsp; ${btn('drop', 'Delete', 'link', d.code)}</td></tr>`))}<h2 style="margin:26px 0 10px">Open</h2>` : ''}
    ${compTable(open, 'No competitions are open.')}
    ${past.length ? `<h2 style="margin:26px 0 10px">Past</h2>${compTable(past, '')}` : ''}`, {
    restore: async code => { await api(`/t/${code}/restore`, 'POST', {}); resetFrame(); toast('It is back for everyone'); go(); },
    new: () => to('comps/new'), leagues: () => to('comps/leagues'), teams: () => to('comps/teams'), draft: id => to(`comps/draft/${id}`),
    drop: async id => { if (!await dialog({ title: 'Delete this setup?', text: 'It was never published, so nobody else has seen it.', yes: 'Delete', danger: true })) return; const all = JSON.parse(localStorage.getItem(draftKey()) ?? '{}'); delete all[id]; localStorage.setItem(draftKey(), JSON.stringify(all)); const now_ = `${MINE}${CLUB.id}:lb-tourn-draft`; try { if (`draft-${JSON.parse(localStorage.getItem(now_)).id}` === id) localStorage.removeItem(now_); } catch { /* none open */ } resetFrame(); go(); },
    adopt: async () => {
      const got = await dialog({ title: 'Add a competition made on a phone', text: 'In the app, the organiser opens Organiser controls, then Second organiser, and sends you the private link. Paste it here.', html: '<label class="f">Organiser’s link<input name="link" autocomplete="off" placeholder="https://ldrbd.app/?t=ABC123#org=…"></label>', yes: 'Add it', run: async v => { const x = organiserLink(v.link); if (!x) throw new Error('That is not an organiser’s link. It has #org= in it.'); return api('/comps/adopt', 'POST', x); } });
      if (got) { resetFrame(); toast(`${got.name} added`); go(); }
    },
  });
};
// The competition pages are the app's own, in a frame that stays loaded, so going back and forth is quick
let loadedFrame = null, want = null;
const resetFrame = () => { loadedFrame = null; $('comps').removeAttribute('src'); };
function openComp(path) {
  want = path;
  if (loadedFrame === CLUB.id) { $('comps').contentWindow.openPage?.(path); return; }
  loadedFrame = CLUB.id; $('comps').src = `/club-comps.html#${CLUB.id}${support ? '!support' : ''}`;
}
window.clubHost = { want: () => want, club: () => CLUB, me: () => ME, courses: () => courseIds, access: () => ACCESS, home: W.path, signedOut, list: () => to('comps'), title: t => { document.title = `${t} · ${CLUB.name}`; }, opened: path => { const h = '#comps/' + path; if (location.hash !== h) { history.replaceState(null, '', h); last = h; } } };

// ── Members ──────────────────────────────────────────────────────
let people = [], find = { q: '', cat: '', off: false };
async function getMembers() { const got = await api('/members'); people = got.members; CLUB.membersRev = got.rev; return people; }
draws.members = async ([sub], still) => {
  if (sub === 'upload' && may('members')) return upload();
  if (sub === 'uploads' && may('members')) return uploads(still);
  await getMembers(); if (!still()) return;
  const cats = [...new Set(people.map(m => m.category).filter(Boolean))].sort(), full = may('members');
  const row = m => `<tr${m.status === 'active' ? '' : ' class="is-off"'}><td>${full ? btn('edit', esc(m.name), 'link', m.id) : esc(m.name)}${m.status === 'active' ? '' : `<small>Inactive since ${day(m.leftAt)}</small>`}</td><td class="n">${fmtIndex(m.hcp)}</td><td>${esc(m.category ?? '–')}</td>${full ? `<td class="wide-only">${esc(m.cdh ?? '–')}</td><td class="wide-only">${esc(m.email ?? '–')}</td>` : ''}<td class="wide-only">${day(m.hcpAt)}</td></tr>`;
  let most = 200;
  const list = () => {
    const q = find.q.trim().toLowerCase(), hit = people.filter(m => (find.off || m.status === 'active') && (!find.cat || m.category === find.cat) && (!q || [m.name, m.cdh, m.email].some(v => String(v ?? '').toLowerCase().includes(q))));
    $('m-list').innerHTML = `${table(['Name', ['Index', 'n'], 'Category', ...(full ? [['CDH', 'wide-only'], ['Email', 'wide-only']] : []), ['Index from', 'wide-only']], hit.slice(0, most).map(row), people.length ? '<b>Nobody matches</b>' : `<b>No members yet</b>${full ? 'Upload a CSV file from your handicap system.' : 'An admin can upload them.'}`)}${hit.length > most ? `<p class="more">${btn('more', `Show more of ${hit.length.toLocaleString('en-GB')}`)}</p>` : ''}`;
  };
  const off = people.filter(m => m.status !== 'active').length;
  show(`${top('Members', `${plural(people.length - off, 'active member')}${off ? ` and ${off.toLocaleString('en-GB')} inactive` : ''}. Their indexes are used when you pick players for a competition.`, full ? `${btn('add', 'Add a member')}<a class="second" href="#members/uploads">Past uploads</a><a class="main" href="#members/upload">Upload a list</a>` : '')}
    <div class="tools"><input type="search" id="m-q" placeholder="Search by name${full ? ', CDH or email' : ''}" aria-label="Search members" value="${esc(find.q)}">
      ${cats.length ? `<select id="m-cat" aria-label="Category" style="width:auto"><option value="">All categories</option>${cats.map(c => `<option${find.cat === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>` : ''}
      ${off ? `<label class="ticks" style="margin:0"><span style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="m-off"${find.off ? ' checked' : ''}>Show inactive</span></label>` : ''}
      ${full && people.length ? btn('csv', 'Download CSV') : ''}${may('comps') && people.length ? btn('push', 'Update open competitions') : ''}</div><div id="m-list" style="margin-top:16px"></div>`, {
    more: () => { most += 500; list(); }, add: () => editMember(null), edit: id => editMember(people.find(m => m.id === id)), push: () => pushIndexes(),
    csv: () => saveCsv('members', memberRows()),
  });
  $('m-q').addEventListener('input', e => { find.q = e.target.value; most = 200; list(); }); $('m-cat')?.addEventListener('change', e => { find.cat = e.target.value; list(); }); $('m-off')?.addEventListener('change', e => { find.off = e.target.checked; list(); });
  list();
};
const memberRows = () => [['Name', 'Handicap Index', 'CDH', 'Email', 'Category', 'Status', 'Index from'], ...people.map(m => [m.name, fmtIndex(m.hcp).replace('–', ''), m.cdh, m.email, m.category, m.status, m.hcpAt?.slice(0, 10)])];
const readIndex = v => { const s = String(v ?? '').trim().replace(',', '.'); if (!s) return null; const n = Number(s.replace(/^\+/, '')); if (!Number.isFinite(n)) throw new Error('A handicap index is a number, such as 12.4'); return s.startsWith('+') ? -n : n; };
async function editMember(m) {
  const on = !m || m.status === 'active', f = (k, t, v, more = '') => `<label class="f">${t}<input name="${k}" value="${esc(v ?? '')}" autocomplete="off" ${more}></label>`;
  const got = await dialog({ title: m ? m.name : 'Add a member', html: `${f('name', 'Name', m?.name, 'maxlength="40" required')}<div class="grid">${f('hcp', 'Handicap index', m?.hcp == null ? '' : fmtIndex(m.hcp), 'inputmode="decimal"')}${f('category', 'Category', m?.category, 'maxlength="40"')}</div><div class="grid">${f('cdh', 'CDH number, optional', m?.cdh, 'inputmode="numeric"')}${f('email', 'Email, optional', m?.email, 'type="email"')}</div>${m ? `<div class="ticks"><label><input type="checkbox" name="active"${on ? ' checked' : ''}><span><b>Active</b><small>An inactive member is kept with their history, but can’t be picked.</small></span></label></div>` : ''}`, yes: m ? 'Save' : 'Add',
    run: v => api(`/members${m ? `/${m.id}` : ''}`, m ? 'PATCH' : 'POST', { name: v.name, hcp: readIndex(v.hcp), category: v.category, cdh: v.cdh, email: v.email, ...(m ? { status: v.active ? 'active' : 'inactive' } : {}) }) });
  if (got) { toast('Saved'); resetFrame(); go(); }
}

// Uploading a list: choose, check, apply. Nothing changes before Apply.
const COLS = [['name', 'Name'], ['first', 'First name'], ['last', 'Last name'], ['hcp', 'Handicap index'], ['cdh', 'CDH number'], ['email', 'Email'], ['category', 'Category']];
function upload() {
  let list = null, file = '', got = null, keep = false, tab = 'index';
  const pick = () => {
    show(`${top('Upload a list', 'A CSV file from your handicap or membership system, with a name and a handicap index for each member. CDH number, email and category are optional. You see every change before anything is saved.')}
      <label class="drop pick" id="u-drop"><b>Drop a CSV file here</b><span class="second" style="pointer-events:none;display:inline-flex;align-items:center;min-height:42px;padding:8px 17px;border-radius:10px;font-weight:700">Choose a file</span><input type="file" id="u-file" accept=".csv,.txt,.tsv,text/csv" aria-label="Choose a CSV file"></label>
      <p class="small" style="margin-top:14px">First time? ${btn('sample', 'Download an example file', 'link')}</p>`, { sample: () => save('members-example.csv', toCsv([['Name', 'Handicap Index', 'CDH', 'Email', 'Category'], ['Alex Example', '12.4', '1000000001', 'alex@example.com', '7 day'], ['Sam Sample', '+1.2', '1000000002', '', '5 day']]), 'text/csv') });
    const take = async f => { if (!f) return; const bytes = new Uint8Array(await f.arrayBuffer()); if (bytes[0] === 0x50 && bytes[1] === 0x4b) { tell('That is an Excel workbook', 'In Excel choose File, Save As, then CSV, and upload that file.'); return; } file = f.name; list = readList(textOf(bytes)); await check(); };
    const d = $('u-drop'); $('u-file').addEventListener('change', e => take(e.target.files[0]));
    ['dragover', 'dragleave', 'drop'].forEach(k => d.addEventListener(k, e => { e.preventDefault(); d.classList.toggle('is-over', k === 'dragover'); if (k === 'drop') take(e.dataTransfer.files[0]); }));
  };
  const rows = () => peopleIn(list).map(({ line: _l, ...p }) => p);
  const columns = () => { const wide = Math.max(0, ...list.rows.slice(0, 50).map(r => r.length), list.head?.length ?? 0), names = Array.from({ length: wide }, (_, i) => list.head?.[i] || `Column ${i + 1}${list.rows[0]?.[i] ? ` (${list.rows[0][i].slice(0, 18)})` : ''}`);
    return `<details class="box"${canRead(list) ? '' : ' open'}><summary style="cursor:pointer;font-weight:700">Columns we read</summary><div class="grid" style="margin-top:12px">${COLS.map(([k, t]) => `<label class="f">${t}<select data-col="${k}"><option value="-1">Not in the file</option>${names.map((n, i) => `<option value="${i}"${list.cols[k] === i ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`).join('')}</div></details>`; };
  const wireCols = () => document.querySelectorAll('[data-col]').forEach(s => s.addEventListener('change', () => { list.cols[s.dataset.col] = Number(s.value); if (s.dataset.col === 'first' || s.dataset.col === 'last') list.cols.name = -1; check(); }));
  async function check() {
    got = null; const all = canRead(list) ? rows() : [];
    if (!all.length) { show(`${top('Upload a list', esc(file))}<div class="note">We couldn’t tell which columns hold the names and handicap indexes. Choose them here.</div><div style="margin-top:16px">${columns()}</div><p style="margin-top:16px">${btn('pick', 'Choose another file')}</p>`, { pick }); wireCols(); return; }
    show('<p class="lead">Comparing with your members…</p>');
    try { got = await api('/members/import', 'POST', { rows: all, keep }); } catch (e) { show(`${top('Upload a list', esc(file))}<div class="note is-red">${esc(e.message)}</div><p style="margin-top:16px">${btn('pick', 'Choose another file')}</p>`, { pick }); return; }
    if (!got.counts[tab]) tab = ['index', 'new', 'gone', 'back', 'detail', 'check'].find(k => got.counts[k]) ?? 'index';
    draw();
  }
  const KINDS = [['new', 'New'], ['index', 'Index changed'], ['gone', 'Will be inactive'], ['back', 'Active again'], ['detail', 'Other details'], ['check', 'Need checking']];
  const WHAT = { name: 'name', cdh: 'CDH number', email: 'email', category: 'category' };
  const line = r => `<tr><td>${esc(r.name)}${r.wasName ? `<small>was ${esc(r.wasName)}</small>` : ''}</td><td class="n">${'was' in r ? `<span class="was">${fmtIndex(r.was)}</span> <b>${fmtIndex(r.hcp)}</b>` : fmtIndex(r.hcp)}</td><td>${esc(r.category ?? '–')}</td><td>${r.note ? esc(r.note) : r.what?.length ? `New ${r.what.map(w => WHAT[w]).join(', ')}` : r.kind === 'gone' ? 'Not in this list' : ''}</td></tr>`;
  function draw() {
    const c = got.counts, n = c.new + c.index + c.gone + c.back + c.detail, shown = got.rows.filter(r => r.kind === tab);
    show(`${top('Check the changes', `${esc(file)}, ${plural(rows().length, 'member')}. ${c.same ? `${plural(c.same, 'is', 'are')} the same as before.` : ''} Nothing is saved yet.`)}
      ${got.many ? `<div class="note is-red"><b>${c.gone.toLocaleString('en-GB')} of your ${got.active.toLocaleString('en-GB')} active members are not in this list.</b> If it is only part of the membership, tick the box below.</div>` : ''}
      <div class="box ticks"${got.many ? '' : ' style="margin-top:0"'}><label><input type="checkbox" id="u-keep"${keep ? ' checked' : ''}><span><b>This list is only part of the membership</b><small>Members who are not in it stay active.</small></span></label></div>
      ${n || c.check ? `<div class="chips" role="group" aria-label="Show">${KINDS.filter(([k]) => c[k]).map(([k, t]) => `<button type="button" data-act="tab" data-id="${k}" aria-pressed="${tab === k}">${t} <b>${c[k].toLocaleString('en-GB')}</b></button>`).join('')}</div>
        ${tab === 'check' ? '<p class="small" style="margin-bottom:10px">These are left as they are. Correct them in the file, or by hand afterwards.</p>' : tab === 'gone' ? '<p class="small" style="margin-bottom:10px">They are kept with their history and can be made active again. Nobody is deleted.</p>' : ''}
        ${table(['Name', ['Index', 'n'], 'Category', ''], shown.slice(0, 500).map(line))}${shown.length > 500 ? `<p class="more small">And ${plural(shown.length - 500, 'more', 'more')}.</p>` : ''}` : '<div class="empty" style="margin-top:16px"><b>Nothing has changed</b>Your members already match this list.</div>'}
      <div style="margin-top:16px">${columns()}</div>
      <div class="save-bar">${btn('pick', 'Choose another file')}${n ? btn('apply', `Apply ${plural(n, 'change')}`, 'main') : ''}</div>`, {
      pick, tab: k => { tab = k; draw(); },
      apply: async () => {
        if (got.many && !await dialog({ title: `Make ${c.gone.toLocaleString('en-GB')} members inactive?`, text: 'They are not in this list. You can make them active again with another upload.', yes: 'Make them inactive', danger: true })) return;
        try { await api('/members/import', 'POST', { rows: rows(), keep, apply: true, rev: got.rev, file, sure: got.many }); } catch (e) { if (e.code === 'changed') { await check(); tell('The members have just changed', 'Someone else changed them while you were looking. These are the changes now.'); return; } throw e; }
        resetFrame(); toast(`${plural(n, 'change')} saved`); to('members'); if (may('comps') && c.index) await pushIndexes(true);
      },
    });
    $('u-keep').addEventListener('change', e => { keep = e.target.checked; check(); }); wireCols();
  }
  pick();
}
async function uploads(still) {
  const { imports } = await api('/members/imports'); if (!still()) return;
  const sum = c => [[c.new, 'new'], [c.index, 'index changed'], [c.gone, 'made inactive'], [c.back, 'active again'], [c.detail, 'other details']].filter(x => x[0]).map(x => `${x[0].toLocaleString('en-GB')} ${x[1]}`).join(', ') || 'No changes';
  show(`${top('Past uploads', '', '<a class="second" href="#members">Back to members</a>')}${table(['When', 'By', ['File', 'wide-only'], 'What changed', ''], imports.map(x => `<tr><td>${when(x.at)}</td><td>${esc(x.who)}</td><td class="wide-only">${esc(x.file ?? '–')}</td><td>${sum(x.counts)}</td><td class="to">${btn('see', 'See it', 'link', x.id)}</td></tr>`), '<b>No uploads yet</b>')}`, {
    see: async id => { const x = await api(`/members/imports/${id}`), KIND_ = { new: 'New', index: 'Index', gone: 'Made inactive', back: 'Active again', detail: 'Details' }; await dialog({ title: `Upload of ${when(x.at)}`, no: '', html: x.lines.length ? `<div style="max-height:55vh;overflow:auto">${table(['Name', 'Change', ['Index', 'n']], x.lines.map(l => `<tr><td>${esc(l.name)}</td><td>${KIND_[l.kind]}${l.what ? `<small>${l.what.map(esc).join(', ')}</small>` : ''}</td><td class="n">${'was' in l ? `${fmtIndex(l.was)} to ${fmtIndex(l.hcp)}` : 'hcp' in l ? fmtIndex(l.hcp) : ''}</td></tr>`))}</div>` : '<p>Nothing was different.</p>' }); },
  });
}
/** New indexes into competitions that have not begun. Each is changed in the same way as in the app. */
async function pushIndexes(quiet = false) {
  const { comps } = await api('/comps'), open = comps.filter(c => c.status === 'open' && c.kind !== 'league' && !c.closed).slice(0, 30), found = [];
  await getMembers();
  for (const c of open) { const live = await api(`/t/${c.code}`).catch(() => null), list = live && staleIn(live, people, CLUB.name); if (list?.length) found.push({ c, live, list }); }
  if (!found.length) { if (!quiet) tell('Already up to date', 'Every open competition that has not begun has its members’ latest indexes. Once play has started, handicaps stay as they are.'); return; }
  const n = await dialog({ title: 'Update handicaps in open competitions?', text: 'These have not begun. An index you changed by hand for one competition is left alone.', html: found.map(({ c, list }, i) => `<div class="ticks"><label><input type="checkbox" name="c${i}" checked><span><b>${esc(c.name)}</b><small>${list.slice(0, 8).map(x => `${esc(x.name)} ${fmtIndex(x.was)} to ${fmtIndex(x.hcp)}`).join(', ')}${list.length > 8 ? ` and ${list.length - 8} more` : ''}</small></span></label></div>`).join(''), yes: 'Update them', no: 'Not now',
    run: async v => { let done = 0; for (const [i, { c, live, list }] of found.entries()) { if (!v[`c${i}`]) continue; const by = new Map(list.map(x => [x.id, x.hcp]));
      if (live.t.cup?.club) for (const k of ['blue', 'red']) { const rows = list.filter(x => live.t.cup.teams[k].players.includes(x.id)).map(x => ({ id: x.id, name: x.name, hcp: x.hcp })); if (rows.length) await api(`/t/${c.code}/roster`, 'POST', { team: k, how: 'file', rows }); }
      else await api(`/t/${c.code}`, 'PUT', { players: live.players.map(p => (by.has(p.id) ? { ...p, hcp: by.get(p.id), adj: by.get(p.id) } : p)), view: 'org' });
      done++; } return done || null; } });
  if (n) { resetFrame(); toast(`${plural(n, 'competition')} updated`); }
}

// ── The course ───────────────────────────────────────────────────
const edge = t => { const [a] = Tee.readColour(t.color, t.name).hexes; return !a ? '#aebfd6' : Tee.contrast(a, '#FFFFFF') < 1.3 ? '#8795a8' : a; };
const ROWS = [['yards', 'Yards'], ['par', 'Par'], ['si', 'Stroke index']];
/** One tee's card, across the page. i = being edited. old = the same tee before, to mark what is different. */
function teeCard(t, i = null, old = null) {
  const n = t.par?.length || 18, sum = (k, a, b) => (t[k] ?? []).slice(a, b).reduce((s, v) => s + (Number(v) || 0), 0) || '–', heads = [], cells = (k, label) => { const out = []; for (let h = 0; h < n; h++) { const v = t[k]?.[h] ?? ''; out.push(i == null ? `<td${old && (old[k]?.[h] ?? '') !== v ? ' class="is-new"' : ''}>${v === '' ? '–' : esc(v)}</td>` : `<td><input inputmode="numeric" maxlength="3" autocomplete="off" data-t="${i}" data-k="${k}" data-h="${h}" value="${esc(v)}" aria-label="${esc(t.name)}, hole ${h + 1}, ${label}"></td>`); if (h === 8 && n === 18) out.push(`<td class="sum">${k === 'si' || i != null ? '' : sum(k, 0, 9)}</td>`); } out.push(`<td class="sum">${k === 'si' || i != null ? '' : n === 18 ? `${sum(k, 9, 18)}` : sum(k, 0, 9)}</td>${n === 18 ? `<td class="sum">${k === 'si' || i != null ? '' : sum(k, 0, 18)}</td>` : ''}`); return out.join(''); };
  for (let h = 0; h < n; h++) { heads.push(`<th scope="col">${h + 1}</th>`); if (h === 8 && n === 18) heads.push('<th>Out</th>'); } heads.push(n === 18 ? '<th>In</th><th>Total</th>' : '<th>Total</th>');
  const colours = Object.keys(Tee.TEE_COLOURS), own = t.color && !colours.includes(t.color);
  const head = i == null ? `<h2>${esc(t.name)}</h2><span class="small">${[t.courseRating != null && `Course rating ${t.courseRating}`, t.slopeRating != null && `Slope ${t.slopeRating}`].filter(Boolean).join(', ') || 'No ratings'}</span>`
    : `<label class="f" style="flex:2 1 200px;max-width:none">Tee name<input data-t="${i}" data-f="name" maxlength="40" value="${esc(t.name)}"></label><label class="f">Course rating<input data-t="${i}" data-f="courseRating" inputmode="decimal" value="${esc(t.courseRating ?? '')}"></label><label class="f">Slope<input data-t="${i}" data-f="slopeRating" inputmode="numeric" value="${esc(t.slopeRating ?? '')}"></label><label class="f">Colour<select data-t="${i}" data-f="color"><option value="">None</option>${[...colours, ...(own ? [t.color] : [])].map(c => `<option value="${esc(c)}"${c === t.color ? ' selected' : ''}>${esc(Tee.colourLabel(c))}</option>`).join('')}</select></label>${btn('drop-tee', 'Take out', 'danger', i)}`;
  return `<section class="box tee-box"><header style="--edge:${edge(t)}">${head}</header><div style="overflow-x:auto"><table class="card"><thead><tr><th scope="row">Hole</th>${heads.join('')}</tr></thead><tbody>${ROWS.map(([k, l]) => `<tr><th scope="row">${l}</th>${cells(k, l)}</tr>`).join('')}</tbody></table></div></section>`;
}
draws.course = async ([id, sub], still) => {
  const { courses } = await api('/courses'); if (!still()) return;
  courseIds = courses.map(c => c.id);
  const c = courses.find(x => x.id === id) ?? (courses.length === 1 && !id ? courses[0] : null), can = may('course');
  if (!c) { show(`${top('Courses', 'Changes you make go to every phone straight away.', support ? btn('give', 'Add a course to this club') : '')}${table(['Course', 'Tees', 'Last changed'], courses.map(x => `<tr class="go" data-go="course/${x.id}"><td><a href="#course/${x.id}">${esc(x.name)}</a></td><td>${x.tees?.length ?? 0}</td><td>${day(x.updatedAt)}</td></tr>`), '<b>No course</b>Ask Leaderboard to add yours.')}`, { give: giveCourse }); return; }
  const where = [c.location, c.town, c.country].filter(Boolean).join(', ');
  if (sub === 'history') return history_(c, can, still);
  if (sub === 'edit' && can) return editCourse(c);
  show(`${top(esc(c.name), `${esc(where)}${where ? '. ' : ''}${can ? 'You look after this card. What you save goes to every phone straight away, and you can go back to any earlier version.' : ''}`, `${support ? btn('give', 'Add another course') : ''}<a class="second" href="#course/${c.id}/history">History</a>${can ? `<a class="main" href="#course/${c.id}/edit">Edit the card</a>` : ''}`)}${(c.tees ?? []).map(t => teeCard(t)).join('')}`, { give: giveCourse });
};
function editCourse(c) {
  const was = JSON.stringify(c), card = structuredClone(c); let logo = c.logo;
  const read = () => {
    let bad = null; const num = el => { const s = el.value.trim().replace(',', '.'), n = s === '' ? null : Number(s); el.classList.toggle('is-bad', Number.isNaN(n)); if (Number.isNaN(n)) bad ??= el; return n; };
    document.querySelectorAll('#main [data-c]').forEach(el => { card[el.dataset.c] = el.type === 'text' && /tude$/.test(el.dataset.c) ? num(el) : el.value.trim() || null; });
    document.querySelectorAll('#main [data-k]').forEach(el => { const t = card.tees[el.dataset.t]; (t[el.dataset.k] ??= Array(t.par.length).fill(null))[el.dataset.h] = num(el); });
    document.querySelectorAll('#main [data-f]').forEach(el => { const t = card.tees[el.dataset.t], f = el.dataset.f; t[f] = f === 'name' ? el.value.trim() : f === 'color' ? el.value || null : num(el); });
    card.logo = logo; return bad;
  };
  const draw = () => {
    const f = (k, t, more = '') => `<label class="f">${t}<input type="text" data-c="${k}" value="${esc(card[k] ?? '')}" autocomplete="off" ${more}></label>`;
    show(`${top(`Edit ${esc(c.name)}`, 'Yardages can be left blank for a hole. Par and stroke index are needed on every hole.')}
      <section class="box"><div class="grid">${f('name', 'Course name', 'maxlength="100"')}${f('location', 'Address or village', 'maxlength="100"')}${f('town', 'Town', 'maxlength="60"')}${f('country', 'Country', 'maxlength="60"')}${f('latitude', 'Latitude, such as 51.3712')}${f('longitude', 'Longitude, such as -0.8183')}</div>
        <div class="look" style="margin-top:16px">${logo ? (fresh.has(logo) ? `<img src="${fresh.get(logo)}" alt="">` : logoOf(logo)) : '<span class="none">No logo</span>'}<div><b>Logo</b><p class="small">On every new competition here.</p><div class="acts" style="margin-top:8px"><label class="second pick">${logo ? 'Change' : 'Add'}<input type="file" accept="image/*" id="c-logo" aria-label="Choose a logo"></label>${logo ? btn('no-logo', 'Take off') : ''}</div></div></div></section>
      ${card.tees.map((t, i) => teeCard(t, i)).join('')}<p style="margin-top:16px">${btn('add-tee', 'Add a tee')}</p>
      <div id="c-wrong" class="note is-red" hidden role="alert"></div><div class="save-bar"><a class="second" href="#course/${c.id}">Cancel</a>${btn('save', 'Save and publish', 'main')}</div>`, {
      'add-tee': () => { read(); const n = card.tees[0]?.par.length ?? 18, from = card.tees.at(-1); card.tees.push({ name: 'New tee', color: null, par: [...(from?.par ?? Array(n).fill(4))], si: [...(from?.si ?? Array.from({ length: n }, (_, i) => i + 1))], yards: Array(n).fill(null), courseRating: null, slopeRating: null }); draw(); },
      'drop-tee': async i => { if (card.tees.length < 2) { tell('A course needs at least one tee'); return; } read(); if (await dialog({ title: `Take out ${card.tees[i].name}?`, text: 'It goes when you save. Rounds already played on it are not changed.', yes: 'Take it out', danger: true })) { card.tees.splice(i, 1); draw(); } },
      'no-logo': () => { read(); logo = null; draw(); },
      save: async () => {
        const bad = read(); if (bad) { bad.focus(); toast('That box needs a number'); return; }
        const wrong = cardProblems(card), w = $('c-wrong'); w.hidden = !wrong.length;
        if (wrong.length) { w.innerHTML = `<b>Not saved yet</b><ul>${wrong.map(x => `<li>${esc(x[0].toUpperCase() + x.slice(1))}</li>`).join('')}</ul>`; w.scrollIntoView({ block: 'center' }); return; }
        const ch = cardChanges(c, card); if (!ch.length) { dirty = () => false; to(`course/${c.id}`); return; }
        if (!await dialog({ title: 'Publish these changes?', text: 'They go to every phone straight away.', html: `<ul class="lines">${ch.slice(0, 20).map(x => `<li>${esc(x)}</li>`).join('')}${ch.length > 20 ? `<li>And ${ch.length - 20} more</li>` : ''}</ul>`, yes: 'Publish', run: async () => { const { id: _i, version: _v, versions: _n, updatedAt: _u, entry, ...course } = card; try { await api(`/courses/${c.id}`, 'PUT', { course, entry }); } catch (e) { throw e.problems ? new Error(e.problems.join('. ')) : e; } } })) return;
        dirty = () => false; resetFrame(); toast('Published'); to(`course/${c.id}`);
      },
    });
    $('c-logo').addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return; try { const data = await shrinkPicture(f); read(); const got = await api('/courses/' + c.id + '/logo', 'POST', { data }); logo = got.logo; fresh.set(logo, data); draw(); } catch (x) { tell('The logo was not added', x.message); } });
  };
  draw(); dirty = () => { read(); return JSON.stringify(card) !== was && JSON.stringify(normal(card)) !== JSON.stringify(normal(JSON.parse(was))); };
}
const fresh = new Map(), normal = c => [c.name, c.location ?? null, c.town ?? null, c.country ?? null, c.latitude ?? null, c.longitude ?? null, c.logo ?? null, c.tees.map(t => [t.name, t.color || null, t.courseRating ?? null, t.slopeRating ?? null, t.par, t.si, t.yards ?? null])];
async function history_(c, can, still) {
  const { history } = await api(`/courses/${c.id}/history`); if (!still()) return;
  const KINDS = { admin: 'by Leaderboard', support: 'by Leaderboard', before: 'before Club Admin' };
  show(`${top('History', `Every version of ${esc(c.name)}, newest first.`, `<a class="second" href="#course/${c.id}">Back to the course</a>`)}<section class="box time">${history.map((h, i) => `<div><div><b>${when(h.at)}</b><div class="small">${esc(h.who)}${KINDS[h.kind] && h.who.indexOf('Leaderboard') < 0 ? `, ${KINDS[h.kind]}` : ''}</div></div><div>${h.lines.slice(0, 6).map(l => `<div>${esc(l)}</div>`).join('')}${h.lines.length > 6 ? `<div class="small">And ${h.lines.length - 6} more</div>` : ''}</div><div class="acts">${i ? `${btn('see', 'Look', 'second', h.id)}${can ? btn('back', 'Go back to this', 'second', h.id) : ''}` : pill('Live now', 'green')}</div></div>`).join('')}</section>`, {
    see: id => look(id), back: id => look(id, true),
  });
  async function look(id, back = false) {
    const h = await api(`/courses/${c.id}/history/${id}`), card = { ...h.card, logo: 'logo' in h.card ? h.card.logo : c.logo, latitude: 'latitude' in h.card ? h.card.latitude : c.latitude, longitude: 'longitude' in h.card ? h.card.longitude : c.longitude }, ch = cardChanges(c, card);
    if (!back) { show(`${top(`${esc(card.name)} on ${when(h.at)}`, 'What is different from the live card is marked.', `<a class="second" href="#course/${c.id}/history" data-back>Back to history</a>${can && ch.length ? btn('back', 'Go back to this version', 'main', id) : ''}`)}${card.tees.map(t => teeCard(t, null, c.tees.find(x => x.name === t.name) ?? {})).join('')}`, { back: () => look(id, true) }); $('main').querySelector('[data-back]').addEventListener('click', e => { e.preventDefault(); go(); }); return; }
    if (!ch.length) { tell('Nothing would change', 'That version is the same as the live card.'); return; }
    if (await dialog({ title: `Go back to ${when(h.at)}?`, text: 'This goes to every phone straight away. The version that is live now stays in the history.', html: `<ul class="lines">${ch.slice(0, 20).map(x => `<li>${esc(x)}</li>`).join('')}${ch.length > 20 ? `<li>And ${ch.length - 20} more</li>` : ''}</ul>`, yes: 'Go back to it', run: () => api(`/courses/${c.id}/restore`, 'POST', { id: h.id, entry: history[0].id }) })) { resetFrame(); toast('That version is live again'); if (location.hash === `#course/${c.id}/history`) go(); else to(`course/${c.id}/history`); }
  }
}
async function giveCourse() {
  const all = (await fetch(LOGOS.replace('/logo/', '/catalogue')).then(r => r.json())).courses ?? [];
  const got = await dialog({ title: 'Add a course to this club', text: 'The club’s admins will be able to change its card.', html: `<label class="f">Course<select name="id">${all.filter(c => !courseIds.includes(c.id)).sort((a, b) => a.name.localeCompare(b.name)).map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label>`, yes: 'Add it', run: v => api('/courses', 'POST', { courseId: v.id }) });
  if (got) { toast('Added'); go(); }
}

// ── Captains and admins ──────────────────────────────────────────
draws.staff = async (_, still) => {
  const { staff } = await api('/staff'); if (!still()) return;
  const full = may('staff'), name = Object.fromEntries(PERMS), state = s => (!s.perms.length ? '' : s.ready ? pill('Can sign in', 'green') : s.invitedAt ? pill('Invited', 'amber') : pill('Not invited', 'grey'));
  const row = s => `<tr data-find="${esc(`${s.name} ${s.title ?? ''} ${s.email ?? ''} ${s.perms.map(p => name[p]).join(' ')}`.toLowerCase())}"><td>${full ? btn('edit', esc(s.name), 'link', s.id) : `<b>${esc(s.name)}</b>`}${s.you ? ' <span class="small">(you)</span>' : ''}<small>${esc(s.title ?? '')}</small></td>${full ? `<td class="wide-only">${esc(s.email ?? '–')}</td>` : ''}<td>${s.perms.length === PERMS.length ? 'Everything' : s.perms.map(p => name[p]).join(', ') || '<span class="small">In the directory only</span>'}</td>${full ? `<td>${state(s)}</td>` : ''}</tr>`;
  show(`${top('Captains & admins', `Who does what at the ${W.one}. People with a tick can sign in here with their email, a password and a code we email them.`, full ? btn('add', 'Add someone', 'main') : '')}
    <div class="tools"><input type="search" id="s-q" placeholder="Search by name or title" aria-label="Search captains and admins"></div>${table(['Name', ...(full ? [['Email', 'wide-only']] : []), 'May do', ...(full ? ['Sign-in'] : [])], staff.map(row), `<b>Nobody yet</b>Add the people who run the ${W.one}’s golf.`)}`, { add: () => edit(null), edit: id => edit(staff.find(s => s.id === id)) });
  $('s-q').addEventListener('input', e => { const q = e.target.value.trim().toLowerCase(); $('main').querySelectorAll('[data-find]').forEach(r => { r.hidden = !!q && !r.dataset.find.includes(q); }); });
  async function edit(s) {
    const above = s?.perms.some(p => !may(p)), lock = p => !may(p) || (s?.you && p === 'staff') || (above && !may(p));
    const known = may('members') || true ? await getMembers().catch(() => []) : [];
    const out = await dialog({ title: s ? s.name : 'Add someone', yes: s ? 'Save' : 'Add',
      html: `<label class="f">Name<input name="name" maxlength="40" required autocomplete="off" list="s-people" value="${esc(s?.name ?? '')}"></label><datalist id="s-people">${s ? '' : known.filter(m => m.status === 'active').slice(0, 3000).map(m => `<option value="${esc(m.name)}">`).join('')}</datalist>
        <label class="f">Title, in your own words<input name="title" maxlength="60" autocomplete="off" placeholder="Men’s Captain, A-Team Captain, Secretary" value="${esc(s?.title ?? '')}"></label>
        <label class="f">Email, to sign in with<input name="email" type="email" autocomplete="off" value="${esc(s?.email ?? '')}"${s?.you || above ? ' disabled' : ''}></label>
        <fieldset style="border:0"><legend class="small" style="font-weight:600">May do</legend><div class="ticks">${PERMS.map(([p, t, d]) => `<label><input type="checkbox" name="p_${p}"${s?.perms.includes(p) ? ' checked' : ''}${lock(p) ? ' disabled' : ''}><span><b>${t}</b><small>${d}</small></span></label>`).join('')}</div></fieldset>
        ${s && !s.you && !above ? `<p>${s.perms.length && !s.ready ? '<button type="button" class="link" data-x="invite">Send the invitation again</button><br>' : ''}<button type="button" class="link" data-x="remove" style="color:var(--red)">Take ${esc(s.name)} off the staff</button></p>` : ''}`,
      wire: f => {
        if (!s && may('members')) f.elements.name.addEventListener('change', () => { const hit = known.filter(m => m.name === f.elements.name.value && m.email); if (hit.length === 1 && !f.elements.email.value) f.elements.email.value = hit[0].email; });
        f.querySelectorAll('[data-x]').forEach(b => b.addEventListener('click', async () => { $('ask').close(); try { if (b.dataset.x === 'invite') { const got = await api(`/staff/${s.id}/invite`, 'POST', {}); toast(got.ready ? 'They already have a sign-in' : 'Invitation sent'); } else if (await dialog({ title: `Take ${s.name} off the staff?`, text: `They can’t open ${W.admin} from this moment. What they did stays in the history.`, yes: 'Take them off', danger: true })) { await api(`/staff/${s.id}`, 'DELETE'); toast('Done'); } go(); } catch (e) { tell('That was not done', e.message); } }));
      },
      run: v => api(`/staff${s ? `/${s.id}` : ''}`, s ? 'PATCH' : 'POST', { name: v.name, title: v.title, ...(s?.you || above ? {} : { email: v.email }), perms: PERMS.map(p => p[0]).filter(p => (lock(p) ? s?.perms.includes(p) : v[`p_${p}`])) }) });
    if (!out) return;
    toast(out.invited ? 'Saved, and an invitation has been emailed' : out.invited === false ? 'Saved, but the invitation could not be emailed. Try again later.' : 'Saved'); go();
  }
};

// ── Reports and downloads ────────────────────────────────────────
let span = 'year';
draws.reports = async (_, still) => {
  const [raw] = await Promise.all([api('/reports'), getMembers()]); if (!still()) return;
  const d = new Date(), FROM = { year: [`${d.getFullYear()}-01-01`, 'This year'], twelve: [new Date(d.getFullYear() - 1, d.getMonth(), d.getDate()).toLocaleDateString('sv-SE'), 'Last 12 months'], all: ['', 'All time'] };
  const draw = () => {
    const r = report(raw, people, FROM[span][0]), part = r.active ? Math.round((r.played / r.active) * 100) : 0, most = Math.max(1, ...r.games.map(g => g.rounds));
    show(`${top('Reports', `From rounds that have been closed in the ${W.one}’s own competitions.`)}
      <div class="chips" role="group" aria-label="Period" style="margin-top:0">${Object.entries(FROM).map(([k, [, t]]) => `<button type="button" data-act="span" data-id="${k}" aria-pressed="${span === k}">${t}</button>`).join('')}</div>
      <p style="margin-bottom:16px">${r.rounds ? `<b>${r.played.toLocaleString('en-GB')} of ${plural(r.active, 'active member')}</b> (${part}%) played in ${plural(r.comps, 'competition')} over ${plural(r.rounds, 'round')}.${r.others ? ` ${plural(r.others, 'other player')}, such as visitors, ${r.others === 1 ? 'is' : 'are'} not counted.` : ''}` : 'No rounds have been closed in this period.'}</p>
      ${r.rounds ? `<div class="split"><div><h2 style="margin-bottom:10px">Participation</h2>${table(['Member', ['Competitions', 'n'], ['Rounds', 'n'], ['Last played', 'wide-only']], r.players.slice(0, 100).map(p => `<tr><td>${esc(p.name)}</td><td class="n">${p.comps}</td><td class="n">${p.rounds}</td><td class="wide-only">${day(p.last)}</td></tr>`), '<b>No members have played</b>')}${r.players.length > 100 ? `<p class="more small">The first 100 of ${r.players.length}. The download has them all.</p>` : ''}<p style="margin-top:12px">${btn('part', 'Download CSV')}</p></div>
      <div><h2 style="margin-bottom:10px">Formats played</h2>${table(['Format', ['Rounds', 'n'], ['Players', 'n'], ['', 'wide-only']], r.games.map(g => `<tr><td>${esc(g.game)}</td><td class="n">${g.rounds}</td><td class="n">${g.players}</td><td class="wide-only" style="width:34%"><div aria-hidden="true" style="height:10px;margin-top:6px;border-radius:5px;background:var(--accent);width:${Math.max(3, (g.rounds / most) * 100)}%"></div></td></tr>`))}<p style="margin-top:12px">${btn('games', 'Download CSV')}</p></div></div>` : ''}
      <h2 style="margin:32px 0 10px">Your ${W.one}’s data</h2><section class="box"><p>Everything here is the ${W.one}’s, and you can download it whenever you like. What you get depends on what you may see.</p><div class="acts" style="margin-top:14px">${btn('members', 'Members (CSV)')}${btn('comps', 'Competitions (CSV)')}${btn('everything', 'Everything (JSON)', 'main')}</div><p class="small" id="r-note" role="status" style="margin-top:10px"></p></section>`, {
      span: k => { span = k; draw(); },
      part: () => saveCsv('participation', [['Member', 'Category', 'Competitions', 'Rounds', 'Last played'], ...r.players.map(p => [p.name, p.category, p.comps, p.rounds, p.last]), ...people.filter(m => m.status === 'active' && !r.players.some(p => p.id === m.id)).map(m => [m.name, m.category, 0, 0, ''])]),
      games: () => saveCsv('formats', [['Format', 'Rounds', 'Players'], ...r.games.map(g => [g.game, g.rounds, g.players])]),
      members: () => saveCsv('members', memberRows()),
      comps: async () => { const { comps } = await api('/comps'); saveCsv('competitions', [['Name', 'Type', 'Code', 'Starts', 'Status', 'Rounds', 'Rounds closed', 'Players', 'Teams'], ...comps.map(c => [c.name, KIND[c.kind], c.code, c.starts, STATUS[c.status], c.rounds, c.closed, c.players, teamsLine(c)])]); },
      everything: async () => {
        const note = t => { const n = $('r-note'); if (n) n.textContent = t; }; note('Collecting…');
        const [{ comps }, { courses }, { staff }] = await Promise.all([api('/comps'), SOC ? { courses: [] } : api('/courses'), api('/staff')]), out = { [W.one]: CLUB, downloadedAt: new Date().toISOString(), members: people, staff, ...(SOC ? {} : { courses }), competitions: [], notRead: [] };
        for (const c of courses) c.history = (await api(`/courses/${c.id}/history`)).history;
        if (may('members')) out.uploads = (await api('/members/imports')).imports;
        if (may('comps')) out.teams = (await api('/teams')).teams;
        for (const [i, c] of comps.entries()) { note(`Competition ${i + 1} of ${comps.length}…`); if (!['gone', 'deleted'].includes(c.status)) try { c.data = await api(`/t/${c.code}`); } catch { out.notRead.push(c.code); } out.competitions.push(c); }
        save(`${slug()}-everything-${today()}.json`, JSON.stringify(out, null, 1), 'application/json'); api('/exported', 'POST', { what: 'Everything' }).catch(() => {});
        note(out.notRead.length ? `Downloaded, but ${plural(out.notRead.length, 'competition')} could not be read: ${out.notRead.join(', ')}. Try again later.` : 'Downloaded.');
      },
    });
  };
  draw();
};

// ── Scores for handicap: shown, and not open yet ─────────────────
draws.scores = async () => show(`${top('Scores for handicap', 'Coming soon. This is how it will work.')}
  <div class="note is-blue"><b>Submit scores for handicap — coming soon.</b> Nothing on this page sends anything yet.</div>
  <section class="box soon" aria-disabled="true"><h2>Submit scores for handicap</h2><p class="small">Today’s attested cards, ready for the club to send as one daily batch.</p>
    <div style="margin-top:14px" inert>${table(['Player', 'Course and tee', ['Adjusted gross', 'n'], 'Marked by', 'Status'], [['Alex Example', 'White, 18 holes', 84, 'Sam Sample', 'Both agree'], ['Sam Sample', 'White, 18 holes', 79, 'Alex Example', 'Both agree'], ['Jo Instance', 'Yellow, 18 holes', 91, '–', 'Needs a marker']].map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td><td class="n">${r[2]}</td><td>${r[3]}</td><td>${r[4]}</td></tr>`))}</div>
    <div class="acts" style="margin-top:14px"><button type="button" class="main" disabled>Submit scores for handicap</button><button type="button" class="second" disabled>Export scorecards (CSV)</button></div></section>
  <div class="split" style="margin-top:16px">${box('1. Two members agree each card', '', '<p style="margin-top:6px">Two or more members in the group each enter the scores on their own phones. A card counts only when the player and a marker have the same score on every hole.</p>')}${box('2. The club checks the day', '', '<p style="margin-top:6px">Agreed cards collect here. Someone at the club looks through them and sends them together, once a day.</p>')}${box('3. Out as a CSV file', '', '<p style="margin-top:6px">To begin with, the scorecards download as a CSV file that the club loads into its own handicap system, which already has its WHS link. A direct link may follow later.</p>')}</div>
  <h2 style="margin:28px 0 10px">What the CSV file will hold</h2>${table(['Column', 'What it is'], [['CDH, Name', 'Who played'], ['Date, Tee time', 'When'], ['Course, Tee, Course rating, Slope', 'What they played, with the ratings on the day'], ['Holes', '18, front 9 or back 9'], ['Format, Index, Playing handicap', 'What they were playing and off what'], ['H1 to H18', 'The gross score on each hole. A hole not finished is left blank'], ['Gross, Adjusted gross', 'The total, and the total with each hole capped at net double bogey'], ['Marker name, Marker CDH, Attested at', 'Who agreed it and when']].map(r => `<tr><td><b>${r[0]}</b></td><td>${r[1]}</td></tr>`))}`);

// ── Club settings ────────────────────────────────────────────────
draws.settings = async (_, still) => {
  const home = await api(); if (!still()) return; CLUB = home.club; menu();
  const can = may('brand'), pic = (slot, ver, title, text) => `<section class="box"><h2>${title}</h2><p class="small">${text}</p><div class="look" style="margin-top:14px">${ver ? logoOf(ver, title) : '<span class="none">None yet</span>'}${can ? `<div class="acts"><label class="second pick">${ver ? 'Change' : 'Add a picture'}<input type="file" accept="image/*" data-pic="${slot}" aria-label="${title}"></label>${ver ? btn('off', 'Take off', 'second', slot) : ''}</div>` : ''}</div></section>`;
  const was = { name: CLUB.name, colour: CLUB.colour ?? '#1e3a5f', colour2: CLUB.colour2 ?? '#ffffff', sponsor: CLUB.sponsor ?? '' };
  show(`${top(SOC ? 'Society settings' : 'Club settings', `How the ${W.one} looks in its competitions.`)}<div class="split">${pic('crest', CLUB.crest, W.Crest, SOC ? 'On these pages, and filled in for your side in every new Club Match.' : 'Goes on the course and on every new competition.')}${pic('sponsor', CLUB.sponsorArt, 'Sponsor’s logo', 'Filled in on new Club Matches. You can change it for one match.')}</div>
    <section class="box" style="margin-top:16px"><form id="b-form" class="grid"><label class="f" style="grid-column:1/-1">${SOC ? 'Society' : 'Club'} name<input name="name" maxlength="60" required value="${esc(was.name)}"${can ? '' : ' disabled'}></label><label class="f">Main colour<input type="color" name="colour" value="${was.colour}"${can ? '' : ' disabled'}></label><label class="f">Second colour<input type="color" name="colour2" value="${was.colour2}"${can ? '' : ' disabled'}></label><label class="f">Sponsor’s name<input name="sponsor" maxlength="40" value="${esc(was.sponsor)}"${can ? '' : ' disabled'}></label>${can ? '<div style="grid-column:1/-1"><button class="main">Save</button></div>' : ''}</form></section>
    ${support ? '' : `<h2 style="margin:28px 0 10px">Your sign-in</h2><section class="box"><p>You sign in with your email, your password and a code we email you. A sign-in lasts a day.</p><div class="acts" style="margin-top:12px">${btn('reset', 'Change my password')}${btn('everywhere', 'Sign out everywhere', 'danger')}</div></section>`}`, {
    off: async slot => { await api(`/brand/${slot}`, 'PUT', { data: null }); resetFrame(); toast('Taken off'); go(); },
    reset: async () => { const { session } = await ask('/auth/state'); await ask('/auth/forgot', 'POST', { email: session.email, society: SOC }); tell('Check your email', 'We have sent you a link to choose a new password. It works for 30 minutes.'); },
    everywhere: async () => { if (await dialog({ title: 'Sign out everywhere?', text: 'Every browser you are signed in on is signed out, including this one.', yes: 'Sign out', danger: true })) { await ask('/auth/sign-out-everywhere', 'POST', {}); leave(); } },
  });
  const form = $('b-form'), vals = () => Object.fromEntries(new FormData(form));
  dirty = () => can && form.isConnected && JSON.stringify(vals()) !== JSON.stringify(was);
  form.addEventListener('submit', async e => { e.preventDefault(); const v = vals(); try { await api('/brand', 'PATCH', v); dirty = () => false; resetFrame(); toast('Saved'); go(); } catch (x) { tell('Not saved', x.message); } });
  $('main').querySelectorAll('[data-pic]').forEach(i => i.addEventListener('change', async () => { const f = i.files[0]; if (!f) return; try { await api(`/brand/${i.dataset.pic}`, 'PUT', { data: await shrinkPicture(f) }); resetFrame(); toast('Saved'); go(); } catch (x) { tell('The picture was not added', x.message); } }));
};
draws.activity = async (_, still) => {
  let list = (await api('/activity')).entries; if (!still()) return;
  const draw = () => show(`${top('Activity', 'Who did what, for the last year.')}${table(['When', 'Who', 'What'], list.map(a => `<tr><td style="white-space:nowrap">${when(a.at)}</td><td>${esc(a.who)}</td><td>${esc(a.action)}${a.target ? `<small>${esc(a.target)}</small>` : ''}</td></tr>`))}${list.length % 100 === 0 && list.length ? `<p class="more">${btn('more', 'Show older')}</p>` : ''}`, { more: async () => { list = list.concat((await api(`/activity?before=${list.at(-1).id}`)).entries); draw(); } });
  draw();
};

// ── Signing in ───────────────────────────────────────────────────
const GATES = { login: `Sign in to run your ${W.one}’s golf.`, code: 'We have emailed you a 6-digit code. It works for 10 minutes.', forgot: 'We will email you a link to choose a password.', password: `Choose a password for ${W.admin}.`, clubs: `Which ${W.one}?`, stop: '' };
let login = null, link = null;
const LOGIN = 'lbclub-login';
function gate(which, error = '', note = '') {
  $('gate').hidden = false; $('app').hidden = true; $('gate-intro').textContent = GATES[which];
  for (const k of ['login', 'code', 'forgot', 'password']) $('f-' + k).hidden = k !== which;
  $('gate-clubs').hidden = which !== 'clubs'; $('gate-error').textContent = error; $('gate-note').textContent = note;
  if (which === 'stop') $('gate-note').innerHTML = '<a href="/admin">Open Course Admin</a>';
  if (which === 'clubs') $('gate-clubs').innerHTML = myClubs.map(c => `<button type="button" data-club="${c.id}">${esc(c.name)}<small>${esc(c.title ?? '')}</small></button>`).join('');
  $('f-' + which)?.querySelector('input')?.focus();
}
const onGate = (which, run) => $('f-' + which).addEventListener('submit', async e => { e.preventDefault(); const b = e.target.querySelector('.main'); b.disabled = true; $('gate-error').textContent = ''; try { await run(); } catch (x) { if (x.code === 'start_again') gate('login', x.message); else $('gate-error').textContent = x.message; } b.disabled = false; });
document.querySelectorAll('[data-gate]').forEach(b => b.addEventListener('click', () => gate(b.dataset.gate)));
onGate('login', async () => { const got = await ask('/auth/login', 'POST', { email: $('g-email').value, password: $('g-password').value, society: SOC }); login = got.login; try { sessionStorage.setItem(LOGIN, login); } catch { /* private window */ } $('g-password').value = ''; $('g-code').value = ''; gate('code'); });
onGate('code', async () => { const got = await ask('/auth/code', 'POST', { login, code: $('g-code').value }); try { sessionStorage.removeItem(LOGIN); } catch { /* private window */ } await choose(got.clubs); });
onGate('forgot', async () => { await ask('/auth/forgot', 'POST', { email: $('g-forgot').value, society: SOC }); gate('login', '', `If that address has ${W.admin}, a link is on its way. Check your email.`); });
onGate('password', async () => { if ($('g-new').value !== $('g-new2').value) throw new Error('The two passwords are not the same.'); const got = await ask('/auth/password', 'POST', { token: link, password: $('g-new').value }); $('f-password').reset(); $('g-email').value = got.email; gate('login', '', 'Password saved. Now sign in with it.'); $('g-password').focus(); });
$('g-resend').addEventListener('click', async () => { try { await ask('/auth/resend', 'POST', { login, society: SOC }); $('gate-error').textContent = ''; $('gate-note').textContent = 'Another code is on its way.'; } catch (x) { if (x.code === 'start_again') gate('login', x.message); else $('gate-error').textContent = x.message; } });
$('gate-clubs').addEventListener('click', e => { const b = e.target.closest('[data-club]'); if (b) enter(b.dataset.club).catch(x => { $('gate-error').textContent = x.message; }); });
$('who').addEventListener('click', async e => { const k = e.target.dataset?.out; if (!k || (dirty() && !await dialog({ title: 'Leave without saving?', yes: 'Leave', no: 'Stay', danger: true }))) return; if (k === 'clubs') { inside = false; resetFrame(); gate('clubs'); } else { await ask('/auth/logout', 'POST', {}).catch(() => {}); leave(); } });
/** Nothing a club typed stays on a shared computer. */
function leave() { inside = false; try { Object.keys(localStorage).filter(k => k.startsWith(MINE)).forEach(k => localStorage.removeItem(k)); } catch { /* private window */ } dirty = () => false; location.replace(W.path); location.reload(); }
async function choose(clubs) {
  myClubs = ofKind(clubs);
  // One sign-in opens both kinds, so someone who only has the other goes there
  if (!myClubs.length && clubs.length) { location.replace(SOC ? '/club' : '/society'); return; }
  clubs = myClubs; if (!clubs.length) { gate('login', `Your email is not on any ${W.one}’s staff any more. Ask the ${W.one}.`); return; }
  let was = null; try { was = localStorage.getItem('lbclub-last'); } catch { /* private window */ }
  const c = clubs.length === 1 ? clubs[0] : clubs.find(x => x.id === was);
  if (c) await enter(c.id); else gate('clubs');
}
async function enter(id) {
  if (CLUB?.id !== id) { people = []; find = { q: '', cat: '', off: false }; resetFrame(); }
  CLUB = { id }; const home = await api(); CLUB = home.club; ME = home.me; COUNTS = home.counts; ACCESS = home.access; courseIds = home.courses; inside = true;
  try { if (!support) localStorage.setItem('lbclub-last', id); } catch { /* private window */ }
  $('gate').hidden = true; $('app').hidden = false; document.body.classList.toggle('has-support', !!support); $('support').hidden = !support;
  if (support) $('support').innerHTML = `<span><b>Viewing as ${W.admin}: ${esc(CLUB.name)}</b> — via system admin<i>. The ${W.one} can see what you do here.</i></span><a href="/admin">Back<i> to Course Admin</i></a>`;
  last = location.hash; await go();
}
async function start() {
  navigator.serviceWorker?.register('/club-sw.js', { scope: W.path }).catch(() => {});
  const m = /^#(join|reset)=([\w-]+)$/.exec(location.hash);
  if (m) { link = m[2]; history.replaceState(null, '', W.path); gate('password'); if (m[1] === 'join') $('gate-intro').textContent = `Welcome. Choose a password for ${W.admin}.`; return; }
  try {
    if (support) { await enter(support); return; }
    const s = await ask('/auth/state');
    if (s.session) { await choose(s.clubs); return; }
    try { login = sessionStorage.getItem(LOGIN); } catch { /* private window */ }
    gate(login ? 'code' : 'login');
  } catch (e) { gate(support ? 'stop' : 'login', support && e.status === 401 ? (SOC ? 'Sign in to Course Admin first, then open the society from Societies.' : 'Sign in to Course Admin first, then open the club from its course.') : e.message); }
}
start();
