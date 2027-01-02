// ================================================================
// LEADERBOARD ADMIN — admin-app.js
// The admin app at /admin: Needs you, Tournaments and Courses. It installs beside the player app and is always blue.
//
//   admin-rules.js   what is shown, and when a saved-up action may still be sent. Pure, tested
//   admin-store.js   what is kept on the phone: the last lists, and actions waiting for signal
//   admin-sw.js      keeps the app's own files on the phone
//   js/update.js     automatic updates, shared with the player app
//
// The server is reached through this site's own address (vercel.json passes /admin-api on to the Worker), so the session
// lives in a cookie that no script on the page can read. What each kind of session may do is decided there (ADMIN_ROUTES).
// ================================================================

import * as Tee from './js/tee-pill.js?v=20270102c';
import { courseList } from './js/course-list.js?v=20270102c';
import { agoText } from './js/live.js?v=20270102c';
import { browserKind } from './js/install.js?v=20270102c';
import { createUpdater } from './js/update.js?v=20270102c';
import { shrinkPicture } from './js/club-picture.js?v=20270102c';
import * as store from './admin-store.js?v=20270102c';
import {
  needs, plural, isOpenRequest, hasCard, teeProblems, holeCount, totalYards, oldTee, cardChanges, cardProblems, mergeCourses,
  tournState, byState, board, scoreLine, readyRound, adminMayApprove, flagText, recheck, seenCourse,
} from './admin-rules.js?v=20270102c';
import { createPlayers } from './admin-players.js?v=20270102c';
import { createSocieties } from './admin-societies.js?v=20270102c';

const ADMIN_BUILD = '20270102c';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = v => (v ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const fmtWhen = v => new Date(v).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const fmtTime = v => new Date(v).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const local = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private window */ } } };
/** Only written when it is different, so a live update never disturbs what someone is reading. */
function put(id, html) { const el = $(id); if (el.dataset.was !== html) { el.innerHTML = html; el.dataset.was = html; } }
document.querySelectorAll('[data-logo]').forEach(el => {
  const n = el.dataset.logo;
  el.innerHTML = `<svg width="${n}" height="${n}" viewBox="170 170 670 670" aria-hidden="true"><rect x="250" y="660" width="120" height="170" rx="28" fill="#fff"/><rect x="430" y="560" width="120" height="270" rx="28" fill="#b9deff"/><rect x="610" y="440" width="120" height="390" rx="28" fill="#6fbaff"/><rect x="313" y="180" width="34" height="490" rx="17" fill="#fff"/><path d="M347 205L760 302 347 405z" fill="#6fbaff"/></svg>`;
});

// ── Talking to the server ────────────────────────────────────────
let SESSION = null;
const isAssistant = () => SESSION?.role === 'assistant', isAdmin = () => SESSION?.role === 'admin';

/** A call to the server. A session that has ended brings the sign-in screen back, over whatever was open. */
async function adminFetch(path, method = 'GET', body) {
  const r = await fetch('/admin-api' + path, { method, credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout?.(25000),
    headers: { 'X-Admin-Request': '1', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  if (r.status === 401 && SESSION && !path.startsWith('/auth/')) { SESSION = null; showGate('login', 'Your sign-in has ended. Please sign in again.'); }
  return r;
}
/** The words in an error answer: { error: 'text' } or { error: { message } }. */
const errText = (j, r) => j?.error?.message ?? (typeof j?.error === 'string' ? j.error : null) ?? 'Server error ' + r.status;
/** The answer's data, or an error with { code, status, problems }. noAnswer = the server was not reached, so it may or may not have happened. */
async function api(path, method, body) {
  let r;
  try { r = await adminFetch(path, method, body); }
  catch { throw Object.assign(new Error('Could not reach the server.'), { noAnswer: true }); }
  const j = await r.json().catch(() => null);
  if (!j && r.status >= 500) throw Object.assign(new Error('Could not reach the server.'), { noAnswer: true });
  if (!r.ok || !j || j.ok === false) throw Object.assign(new Error(errText(j, r)), { code: j?.error?.code, status: r.status, problems: j?.error?.problems });
  return j.data ?? j;
}

// ── What is on this phone ────────────────────────────────────────
const empty = () => ({ clubs: null, requests: [], pending: [], approved: [], tourns: [], flags: [], notRead: 0, at: 0 });
let data = empty(), loaded = false, offline = false, faults = {};
const gone = {};                 // courses removed here: id → when
let outbox = [];
const FLAGS_READ = 'lb-admin-flags-read', CLUBS_READ = 'lb-admin-clubs-read';
const course = id => data.approved.find(c => c.id === id) ?? data.pending.find(c => c.id === id);
const request = id => data.requests.find(r => r.id === id);
const keptFor = id => outbox.find(x => x.target === id && x.who === SESSION?.name);
/** What is still going to be sent for this course or request. One that is stuck needs a person first, so it doesn't count. */
const waitingFor = id => { const x = keptFor(id); return x?.stuck ? null : x; };
const keepData = () => store.write('data', { ...data, who: SESSION?.name, role: SESSION?.role, expiresAt: SESSION?.expiresAt }).catch(() => {});
const keepOutbox = () => store.write('outbox', outbox);

const LOADERS = {
  requests: async () => { data.requests = (await api('/course-requests')).requests; },
  courses: async () => {
    const [a, p] = await Promise.all([api('/courses?limit=200'), api('/courses/pending?limit=200')]);
    data.approved = mergeCourses(a.courses, data.approved, gone);
    data.pending = mergeCourses(p.courses, data.pending, gone).sort((x, y) => (x.submittedAt < y.submittedAt ? 1 : -1));
  },
  // What golf clubs changed on their own courses comes with the flags: both are in the audit list, so both are asked for when it grows
  flags: async () => { const [f, c] = await Promise.all([api('/flags'), api('/clubs').catch(e => { if (e.noAnswer) throw e; return null; })]); data.flags = f.flags; data.clubs = c; },
  tourns: async () => {
    const { tournaments, total, read } = await api('/tournaments'), was = new Map(data.tourns.map(t => [t.row.code, t.live]));
    data.notRead = total - read;
    data.tourns = tournaments.map(row => ({ row, live: was.get(row.code) ?? null }));
    await Promise.all(data.tourns.filter(t => t.row.v === 2 && t.row.status === 'open').slice(0, 20).map(t => loadTourn(t.row.code)));
  },
};
/** One tournament with its scores. One this phone hasn't heard of is added. */
async function loadTourn(code) {
  if (oldServer) return;   // it has no route for one tournament, which must not look like a deleted one
  const i = () => data.tourns.findIndex(t => t.row.code === code);
  try {
    const one = await api('/tournaments/' + code);
    if (i() < 0) data.tourns.unshift(one); else data.tourns[i()] = one;
  } catch (e) { if (e.status !== 404) throw e; if (i() >= 0 && data.tourns[i()].row.v === 2 && data.tourns[i()].row.status !== 'leftover') data.tourns.splice(i(), 1); }
}
const FAULT_NAMES = { requests: 'course requests', courses: 'courses', flags: 'security flags', tourns: 'tournaments' };
async function load(...parts) {
  await Promise.all(parts.filter(p => isAdmin() || !['flags', 'tourns'].includes(p)).map(async p => {
    try { await LOADERS[p](); delete faults[p]; } catch (e) { faults[p] = e.message; if (e.noAnswer) offline = true; }
  }));
  if (!SESSION) return;
  render(); keepData();
}

// ── Staying up to date ───────────────────────────────────────────
// The server is asked what has moved every few seconds, only while the app is on screen (adminLive in cloudflare-worker.js).
let marks = null, pulseTimer = null, pulsing = false, fails = 0, lastTouch = Date.now(), oldServer = false;
['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, () => { lastTouch = Date.now(); }, { capture: true, passive: true }));
const later = () => { clearTimeout(pulseTimer); if (SESSION && !document.hidden) pulseTimer = setTimeout(pulse, fails ? Math.min(60000, 5000 * 2 ** fails) : oldServer ? 45000 : Date.now() - lastTouch > 180000 ? 15000 : 5000); };
async function pulse() {
  if (pulsing || !SESSION) return;
  pulsing = true;
  try {
    const m = await api('/live?t=' + (marks?.tourns?.rev ?? 0)), was = marks, back = offline;
    marks = m; fails = 0; offline = false; oldServer = false; data.at = Date.now();
    const parts = !was || !loaded || back ? ['requests', 'courses', 'flags', 'tourns'] : ['requests', 'courses'].filter(p => m[p] !== was[p]).concat(m.audit !== was.audit ? ['flags'] : []);
    const before = new Set(listNeeds().map(n => n.kind + n.id)), first = !loaded;
    if (parts.length) await load(...parts);
    // The server's course lists can be a minute behind the change it has just told us of
    if (was && parts.includes('courses') && !back) [20000, 65000].forEach(ms => setTimeout(() => SESSION && !document.hidden && load('courses'), ms));
    if (!parts.includes('tourns') && m.tourns?.codes.length) { await Promise.all(m.tourns.codes.map(c => loadTourn(c).catch(() => { marks = { ...marks, tourns: was.tourns }; }))); render(); keepData(); }
    loaded = true; render();
    const fresh = listNeeds().filter(n => !before.has(n.kind + n.id));
    if (!first && fresh.length) toast(`New: ${needTitle(fresh[0])}${fresh.length > 1 ? ` and ${fresh.length - 1} more` : ''}`);
    flush();
  } catch (e) {
    if (e.status === 404) { oldServer = true; offline = false; data.at = Date.now(); await load(...(loaded ? ['requests'] : ['requests', 'courses', 'tourns'])); loaded = true; delete faults.flags; render(); }
    else if (SESSION) { fails++; if (e.noAnswer) offline = true; else faults.live = e.message; render(); }
  }
  pulsing = false; later();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { fails = 0; pulse(); } else clearTimeout(pulseTimer); });
window.addEventListener('online', () => { fails = 0; pulse(); });
window.addEventListener('offline', () => { offline = true; renderHead(); });
setInterval(() => SESSION && !document.hidden && renderHead(), 5000);
$('head-refresh').addEventListener('click', async e => {
  const b = e.currentTarget; b.disabled = true; fails = 0;
  marks = null; await pulse(); b.disabled = false;
  toast(offline ? 'No answer from the server. Showing what was here before.' : 'Up to date');
});

// ── Doing things ─────────────────────────────────────────────────
/**
 * item: { kind, target, label, path, method, body, seen }. Sent now, or kept on this phone when the server can't be reached
 * and sent later, after a look at whether anything has changed (recheck). Resolves { data } or { waiting: true }.
 */
async function act(item) {
  const old = keptFor(item.target), held = waitingFor(item.target);
  if (navigator.onLine && !held) {
    try {
      const got = await api(item.path, item.method, item.body);
      if (old) { outbox = outbox.filter(x => x !== old); await keepOutbox().catch(() => {}); }   // looked at again and done, so the stuck one goes
      return { data: got };
    }
    catch (e) { if (!e.noAnswer && e.status !== 401) throw e; offline = !!e.noAnswer; }
  }
  // A second change to the same thing replaces the first, and is still checked against what was there before either
  const kept = { ...item, id: held?.id ?? crypto.randomUUID(), who: SESSION?.name ?? data.who, at: Date.now(), ...(held && held.kind === item.kind ? { seen: held.seen } : {}) };
  outbox = [...outbox.filter(x => x !== old), kept];
  try { await keepOutbox(); }
  catch { outbox = outbox.filter(x => x !== kept); throw new Error('There is no signal, and this phone could not save the change. Nothing has been sent.'); }
  render(); later();
  toast('Saved on this phone. It will be sent when there is signal.');
  return { waiting: true };
}
let flushing = false;
async function flush() {
  const todo = () => outbox.find(x => x.who === SESSION?.name && !x.stuck);
  if (flushing || !todo()) return;
  flushing = true;
  let lists = null;
  const parts = new Set();
  try {
    for (let item; (item = todo());) {
      let fresh = null;
      if (/request/.test(item.kind)) fresh = await api('/course-requests/' + item.target).then(d => d.request, e => { if (e.status === 404) return null; throw e; });
      else {
        lists ??= await Promise.all([api('/courses?limit=200'), api('/courses/pending?limit=200')]);
        const [approved, pending] = lists.map(l => l.courses.find(c => c.id === item.target));
        fresh = item.kind === 'approve-pending' ? pending ?? approved : item.path.includes('/pending/') ? pending : approved;
      }
      const verdict = recheck(item, fresh ?? null);
      if (verdict === 'send') {
        try { await api(item.path, item.method, item.body); toast(`Sent: ${item.label}`); }
        catch (e) { if (e.noAnswer || e.status === 401) throw e; item.stuck = e.message + (e.problems ? ` ${e.problems.join('. ')}` : ''); }
      } else if (verdict === 'changed') item.stuck = fresh ? 'It has changed on the server since then. Look again before you send it.' : 'It is no longer there.';
      if (!item.stuck) outbox = outbox.filter(x => x !== item);
      await keepOutbox();
      parts.add(/request/.test(item.kind) ? 'requests' : 'courses'); if (item.kind === 'approve-request') parts.add('courses');
    }
  } catch { /* still no signal, or signed out: they stay where they are */ }
  flushing = false;
  if (parts.size) await load(...parts);
}

/** Asks a question over the page. Resolves the value of the button pressed, or null. */
function ask({ title, text = '', html = '', buttons, wire }) {
  return new Promise(done => {
    const el = document.createElement('div'), before = document.activeElement;
    el.className = 'sheet';
    el.innerHTML = `<div role="dialog" aria-modal="true" aria-labelledby="sheet-title" tabindex="-1"><h2 id="sheet-title">${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}${html}
      ${buttons.map((b, i) => `<button type="button" class="${b.danger ? 'btn-danger' : b.main ? 'btn-main' : 'btn-second'} wide" data-i="${i}">${esc(b.label)}</button>`).join('')}<button type="button" class="btn-quiet wide" data-i="x">${buttons.length ? 'Cancel' : 'Close'}</button></div>`;
    const close = v => { el.remove(); before?.focus?.({ preventScroll: true }); done(v); };
    el.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) close(b.dataset.i === 'x' ? null : buttons[b.dataset.i].value ?? true); else if (e.target === el) close(null); });
    el.addEventListener('keydown', e => { if (e.key === 'Escape') close(null); });
    document.body.appendChild(el);
    wire?.(el, close);
    el.firstElementChild.focus({ preventScroll: true });
  });
}
const tell = (title, text) => ask({ title, text, buttons: [] });
let toastTimer;
function toast(text) { $('toast').textContent = text; $('toast').classList.add('is-on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('is-on'), 3800); }
const noSignal = what => tell('Not done', `The server didn’t answer. ${what} can’t be undone, so it isn’t saved up for later. When you have signal, check whether it went through before trying again.`);

// ── Pages ────────────────────────────────────────────────────────
const TABS = ['needs', 'tourns', 'societies', 'players', 'courses'], TAB_KEY = 'lb-admin-tab';
let tab = 'needs', page = 'needs', editing = null, detail = null, tournCode = null;
const TITLES = { needs: 'ADMIN', tourns: 'ADMIN', societies: 'ADMIN', players: 'ADMIN', courses: 'ADMIN', submit: 'Add a course', settings: 'Settings' };
function show(name) {
  const same = page === name;
  page = name;
  if (TABS.includes(name)) { tab = name; try { sessionStorage.setItem(TAB_KEY, tab); } catch { /* private window */ } }
  document.querySelectorAll('[data-page]').forEach(s => { s.hidden = s.dataset.page !== name; });
  document.querySelectorAll('[data-tab]').forEach(b => { b.classList.toggle('active', b.dataset.tab === tab); b.toggleAttribute('aria-current', b.dataset.tab === tab); });
  $('app').classList.toggle('is-sub', !TABS.includes(name));
  $('head-back').hidden = TABS.includes(name); $('head-logo').hidden = !TABS.includes(name);
  $('head-settings').hidden = name === 'settings';
  if (!same) window.scrollTo(0, 0);
  render(); updater?.screenChanged();
  if (name === 'players') players.open();
  if (name === 'societies') societies.open();
}
/** A page on top of a tab. The phone's own Back goes back from it. */
function openPage(name) { if (TABS.includes(page)) history.pushState({ page: name }, ''); show(name); }
const goBack = () => (history.state?.page ? history.back() : leavePage());
async function leavePage() {
  if (editing && dirty() && !await ask({ title: 'Leave without saving?', text: 'The changes you have made to this card will be lost.', buttons: [{ label: 'Leave', danger: true }] })) { history.pushState({ page }, ''); return; }
  editing = null; detail = null;
  $('new-token').style.display = 'none'; $('new-token-value').textContent = '';
  show(tab);
}
window.addEventListener('popstate', () => { if (!TABS.includes(page)) leavePage(); });
window.addEventListener('beforeunload', e => { if (editing && dirty()) e.preventDefault(); });
$('head-back').addEventListener('click', goBack);
$('head-settings').addEventListener('click', () => { if (editing) { toast('Save or cancel your changes first'); return; } openPage('settings'); loadSettings(); });
document.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) { if (page === b.dataset.tab) window.scrollTo({ top: 0, behavior: 'smooth' }); show(b.dataset.tab); } });

const listNeeds = () => needs({ ...data, flagsRead: local.get(FLAGS_READ) ?? '', clubsRead: Number(local.get(CLUBS_READ)) || 0 }, isAdmin()).filter(n => !keptFor(n.id));
const stuck = () => outbox.filter(x => x.who === SESSION?.name && x.stuck).length;

function renderHead() {
  if (!SESSION) return;
  $('head-title').textContent = page === 'course' ? detail?.card.name ?? 'Course' : page === 'tourn' ? data.tourns.find(t => t.row.code === tournCode)?.row.name || 'Tournament' : TITLES[page];
  const el = $('head-meta'), who = isAssistant() ? `Assistant session: ${safeName(SESSION.name)}. ` : '';
  el.classList.toggle('is-off', offline);
  el.textContent = who + (offline ? `Offline. ${data.at ? `Showing ${new Date(data.at).toDateString() === new Date().toDateString() ? fmtTime(data.at) : fmtWhen(data.at)}` : 'Nothing saved yet'}` : !loaded ? 'Loading…' : `Updated ${agoText(Date.now() - data.at)}`);
}
function render() {
  if (!SESSION) return;
  renderHead();
  const n = listNeeds().length + stuck();
  $('needs-badge').hidden = !n; $('needs-badge').textContent = n > 99 ? '99+' : n;
  document.querySelector('[data-tab=needs]').setAttribute('aria-label', n ? `Needs you, ${n}` : 'Needs you');
  document.title = `${n ? `(${n}) ` : ''}Leaderboard Admin`;
  if (loaded || data.at) (n ? navigator.setAppBadge?.(n) : navigator.clearAppBadge?.())?.catch?.(() => {});
  const bad = Object.keys(faults).filter(k => FAULT_NAMES[k]);
  put('notice', bad.length && !offline ? `<div class="card is-red"><b>Could not load ${bad.map(k => FAULT_NAMES[k]).join(', ')}</b><p>${esc(faults[bad[0]])} What is shown may be out of date.</p></div>` : oldServer && isAdmin() ? '<div class="card is-amber"><b>The server needs its update</b><p>Paste the new cloudflare-worker.js into Cloudflare. Until then this app refreshes slowly, and shows no scores or security flags.</p></div>' : '');
  if (page === 'needs') renderNeeds();
  if (page === 'tourns') renderTourns();
  if (page === 'courses') renderCourses();
  if (page === 'tourn') renderTourn();
  // A course that is only being read follows changes made elsewhere
  const now = page === 'course' && !editing && detail && !detail.request && course(detail.card.id);
  if (now && seenCourse(now).stamp !== seenCourse(detail.card).stamp) { detail.card = now; detail.open = openTees(); renderCourse(); delete detail.open; }
}
const pill = (text, tone = '') => `<span class="pill${tone && tone !== 'blue' ? ` is-${tone}` : ''}">${esc(text)}</span>`;
const btn = (what, label, id = '', cls = 'btn-second') => `<button type="button" class="${cls}" data-do="${what}"${id ? ` data-id="${esc(id)}"` : ''}>${label}</button>`;
const topRow = (title, meta, tag) => `<div class="top"><h2>${esc(title)}</h2>${tag}</div>${meta ? `<p class="meta">${meta}</p>` : ''}`;

// ── Needs you ────────────────────────────────────────────────────
const needTitle = n => ({ flags: 'a security flag', reported: `a problem with ${n.r?.course?.name}`, approve: `${n.r?.course?.name} is ready to approve`, request: `${n.r?.courseName} was requested`, pending: `${n.c?.name} is pending`, round: `${n.row?.name}, all scores are in`, tees: 'tee colours to check', clubs: `${n.changes?.[0].club} changed its course` })[n.kind];
function needCard(n) {
  if (n.kind === 'flags') return `<div class="card is-red">${topRow(n.flags.length === 1 ? flagText(n.flags[0]).title : `${n.flags.length} security flags`, '', pill('Security', 'red'))}
    <ul class="changes">${n.flags.slice(0, 4).map(f => { const t = flagText(f); return `<li>${n.flags.length > 1 ? `<b>${esc(safeWords(t.title))}.</b> ` : ''}${esc(t.text)}<br><span class="small">${esc(fmtWhen(f.at))}</span></li>`; }).join('')}${n.flags.length > 4 ? `<li>And ${n.flags.length - 4} more</li>` : ''}</ul>
    <div class="acts">${btn('audit', 'See the audit list')}${btn('flags-read', 'Mark as read', '', 'btn-main')}</div></div>`;
  if (n.kind === 'clubs') return `<div class="card">${topRow(`${plural(n.changes.length, 'course change')} by golf clubs`, 'Live already. There is nothing to approve.', pill('Club Admin', 'blue'))}
    <ul class="changes">${n.changes.slice(0, 5).map(x => `<li><b>${esc(x.club)}</b>, ${esc(x.who)}, ${esc(fmtWhen(x.at))}${x.kind === 'restore' ? '. Went back to an earlier version' : ''}<br><span class="small">${esc(x.lines.slice(0, 3).join('; '))}${x.lines.length > 3 ? ` and ${x.lines.length - 3} more` : ''}</span></li>`).join('')}${n.changes.length > 5 ? `<li>And ${n.changes.length - 5} more</li>` : ''}</ul>
    <div class="acts">${btn('club-open', 'See or undo it', `${n.changes[0].courseId}/history`)}${btn('clubs-read', 'Mark as read', '', 'btn-main')}</div></div>`;
  if (['reported', 'approve', 'request'].includes(n.kind)) return requestCard(n.r);
  if (n.kind === 'pending') return pendingCard(n.c);
  if (n.kind === 'round') return `<div class="card is-now">${topRow(n.row.name, `Round ${n.r.n}: all scores are in${n.row.organiser ? `. Organiser ${esc(n.row.organiser)}` : ''}`, pill('Ready to approve', 'amber'))}${scoreHtml(n.live)}
    <div class="acts">${btn('tourn', 'See the board', n.row.code)}${adminMayApprove(n.live, n.r) ? btn('approve-round', `Approve round ${n.r.n}`, n.row.code, 'btn-main') : ''}</div>
    ${adminMayApprove(n.live, n.r) ? '' : '<p class="small">Only the organiser can approve this one, because handicaps change before the next round.</p>'}</div>`;
  return `<div class="card is-amber">${topRow(`${plural(n.courses.length, 'course')} with tee colours to check`, 'Without a colour, the app shows a plain grey tee.', pill('Tee colours', 'amber'))}
    <ul class="changes">${n.courses.slice(0, 3).map(c => `<li><b>${esc(c.name)}</b><br>${esc(teeProblems(c).slice(0, 3).join(', '))}${teeProblems(c).length > 3 ? ` and ${teeProblems(c).length - 3} more` : ''}</li>`).join('')}</ul>
    <div class="acts">${n.courses.length === 1 ? btn('course', 'Open it', n.courses[0].id, 'btn-main') : btn('tee-list', 'Show them', '', 'btn-main')}</div></div>`;
}
const outboxHtml = () => {
  const mine = outbox.filter(x => x.who === SESSION?.name);
  if (!mine.length) return '';
  return `<div class="label"><span>Not sent yet</span></div><div class="cards">${mine.map(x => `<div class="card ${x.stuck ? 'is-red' : 'is-amber'}">${topRow(x.label, `Saved on this phone ${esc(fmtWhen(x.at))}`, pill(x.stuck ? 'Not sent' : 'Waiting for signal', x.stuck ? 'red' : 'amber'))}
    ${x.stuck ? `<p>${esc(x.stuck)}</p>` : ''}<div class="acts">${btn('outbox-look', 'Look at it', x.id)}${btn('outbox-drop', 'Don’t send it', x.id, 'btn-danger')}</div></div>`).join('')}</div>`;
};
function renderNeeds() {
  const list = listNeeds();
  put('outbox', outboxHtml());
  put('needs', `${installHint()}${list.length ? `<div class="label"><span>${plural(list.length, 'thing')} waiting</span></div><div class="cards">${list.map(needCard).join('')}</div>`
    : stuck() ? '' : `<div class="empty"><b>${loaded ? 'Nothing needs you' : offline ? 'No signal' : 'Loading…'}</b>${loaded ? 'New requests and approvals appear here by themselves.' : offline ? 'Nothing has been saved on this phone yet.' : ''}</div>`}`);
}

// ── Course requests ──────────────────────────────────────────────
const REQ_LABELS = { new: ['New', 'blue'], researching: ['Researching', 'grey'], provisional: ['Provisional', 'amber'], 'awaiting-validation': ['Checked by player', 'green'], approved: ['In the library', 'green'], rejected: ['Turned down', 'grey'], duplicate: ['Joined to another', 'grey'] };
const reportHtml = (r, x) => `<div class="quote" style="margin-top:9px;"><b>Something’s wrong${x.tee ? `, ${esc(x.tee)}` : ''}${x.hole ? `, hole ${esc(x.hole)}` : ''}</b><br>“${esc(x.note)}”<br><span class="small">Version ${esc(x.version)}, ${fmtDate(x.createdAt)}</span>
  ${x.hasPhoto ? `<br><button type="button" class="btn-second" style="margin-top:8px;" data-photo="${esc(x.id)}" data-request="${esc(r.id)}">Show the photo</button>` : ''}</div>`;
const checkText = c => (c.checkedAt ? `${c.checkedBy ? esc(c.checkedBy) : 'The player'} checked version ${esc(c.version)} on ${fmtDate(c.checkedAt)}: looks right` : 'Not checked by a player yet');
const queuedPill = id => { const x = keptFor(id); return x ? pill(x.stuck ? 'Not sent' : 'Waiting for signal', x.stuck ? 'red' : 'amber') : ''; };
function requestCard(r) {
  const c = r.course, live = hasCard(r), wrong = live && c.reports.length > 0, held = waitingFor(r.id);
  const joined = r.duplicateOf ? request(r.duplicateOf)?.courseName ?? 'another request' : '', inLibrary = r.status === 'approved' ? course(r.courseId)?.name ?? c?.name : '';
  const email = r.readyEmailSentAt ? `Ready email sent ${fmtDate(r.readyEmailSentAt)}` : r.wantsReadyEmail ? 'Wants emails' : '';
  const acts = held ? '' : [live ? btn('review', 'Review', r.id, isAssistant() || wrong ? 'btn-main' : 'btn-second') : '', ...(isAdmin() ? [
    live ? btn('approve-request', 'Approve', r.id, wrong ? 'btn-second' : 'btn-main') : '',
    isOpenRequest(r) ? btn('request-more', 'More', r.id) : '', r.status === 'rejected' ? btn('request-new', 'Back to new', r.id) : '',
    r.status === 'approved' && r.wantsReadyEmail && !r.readyEmailSentAt ? btn('ready-email', 'Send ready email again', r.id) : ''] : [])].join('');
  return `<div class="card${wrong || r.status === 'new' || live ? ' is-now' : ''}">${topRow(live ? c.name : r.courseName, [esc(r.location), fmtDate(r.createdAt), r.requesterName && `from ${esc(r.requesterName)}`, email].filter(Boolean).join(' · '), held ? queuedPill(r.id) : wrong ? pill('Problem reported', 'red') : pill(...REQ_LABELS[r.status] ?? [r.status]))}
    ${r.tees ? `<p>Tees: ${esc(r.tees)}</p>` : ''}${r.notes ? `<p>“${esc(r.notes)}”</p>` : ''}${r.handlerNotes ? `<p class="small">Handling note: ${esc(r.handlerNotes)}</p>` : ''}
    ${live ? `<p>Version ${esc(c.version)}. ${checkText(c)}.${r.canCheck ? '' : ' The player wasn’t signed in, so nobody can check it but you.'}</p>${c.reports.map(x => reportHtml(r, x)).join('')}` : ''}
    ${r.status === 'new' && !live ? '<p class="small">No card yet. It moves on when somebody adds one.</p>' : ''}
    ${joined ? `<p>Joined to <b>${esc(joined)}</b></p>` : inLibrary ? `<p>Course: <b>${esc(inLibrary)}</b></p>` : ''}${acts ? `<div class="acts">${acts}</div>` : ''}</div>`;
}
const pendingCard = c => `<div class="card is-now">${topRow(c.name, [esc([c.location, c.town].filter(Boolean).join(', ')), `${holeCount(c)} holes`, fmtDate(c.submittedAt)].filter(Boolean).join(' · '), queuedPill(c.id) || pill(c.editOf ? 'Suggested change' : 'Pending', 'amber'))}
  <p>${Tee.teeDots(c.tees)}</p>${waitingFor(c.id) ? '' : `<div class="acts">${btn('course', 'Review', c.id)}${isAdmin() ? btn('approve-pending', 'Approve', c.id, 'btn-main') : ''}</div>`}</div>`;

const seenRequest = r => ({ status: r.status, version: r.course?.version ?? 0, reports: r.course?.reports?.length ?? 0 });
async function approveRequest(r, seen = seenRequest(r)) {
  const name = r.course?.name ?? r.courseName;
  if (r.course?.reports?.length && !await ask({ title: `Approve ${name}?`, text: 'A player has said something is wrong with this card, and it has not been corrected since.', buttons: [{ label: 'Approve it anyway', main: true }] })) return false;
  const got = await act({ kind: 'approve-request', target: r.id, label: `Approve ${name}`, path: `/course-requests/${r.id}/approve`, method: 'POST', seen });
  if (got.data) { const e = got.data.readyEmails; toast(`${name} is in the library for everyone.${e.sent ? ` Ready emails sent: ${e.sent}.` : ''}${e.notSent ? ` Emails not sent: ${e.notSent}.` : ''}`); await load('requests', 'courses'); }
  return true;
}
async function setStatus(r, status, label) {
  const got = await act({ kind: 'request-status', target: r.id, label, path: '/course-requests/' + r.id, method: 'PATCH', body: { status }, seen: seenRequest(r) });
  if (got.data) { toast('Saved'); await load('requests'); }
}
async function moreFor(r) {
  const act_ = await ask({ title: r.courseName, buttons: [...(r.status === 'new' ? [{ label: 'Mark as being researched', value: 'researching' }] : []), ...(r.status === 'researching' && !hasCard(r) ? [{ label: 'Back to new', value: 'new' }] : []), { label: 'Join to a course or request', value: 'join' }, { label: 'Turn down', value: 'rejected', danger: true }] });
  if (act_ === 'researching' || act_ === 'new') return setStatus(r, act_, `Mark ${r.courseName} as ${act_ === 'new' ? 'new' : 'being researched'}`);
  if (act_ === 'rejected' && await ask({ title: `Turn down ${r.courseName}?`, text: [r.course ? 'The provisional course is taken off the phones of the people who asked for it. Rounds already played on it keep their card.' : '', r.wantsReadyEmail ? 'Email addresses left with the request are deleted, so they will not hear from us.' : ''].filter(Boolean).join(' '), buttons: [{ label: 'Turn it down', danger: true }] })) return setStatus(r, 'rejected', `Turn down ${r.courseName}`);
  if (act_ !== 'join') return;
  let to = '';
  const others = data.requests.filter(x => isOpenRequest(x) && x.id !== r.id), option = (v, t) => `<option value="${esc(v)}">${esc(t)}</option>`;
  const yes = await ask({ title: `Join ${r.courseName} to…`, text: r.course ? 'Its own provisional course is replaced by the one you choose.' : 'Everyone waiting for it gets the one you choose.', buttons: [{ label: 'Join them', main: true }],
    html: `<select aria-label="Course or request"><option value="">Choose…</option><optgroup label="In the library">${[...data.approved].sort((a, b) => a.name.localeCompare(b.name)).map(c => option('course:' + c.id, c.name)).join('')}</optgroup><optgroup label="Another request">${others.map(x => option('request:' + x.id, `${x.courseName}, ${x.location}`)).join('')}</optgroup></select>`,
    wire: el => el.querySelector('select').addEventListener('change', e => { to = e.target.value; }) });
  if (!yes || !to) return;
  const [kind, id] = to.split(':');
  try { await api('/course-requests/' + r.id, 'PATCH', kind === 'course' ? { courseId: id } : { duplicateOf: id }); toast('Joined'); await load('requests'); }
  catch (e) { if (e.noAnswer) noSignal('Joining requests'); else throw e; }
}
// Photos need the session, so they are fetched when asked for
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-photo]');
  if (!b) return;
  b.disabled = true;
  try {
    const r = await adminFetch(`/course-requests/${b.dataset.request}/reports/${b.dataset.photo}/photo`);
    if (!r.ok) throw new Error('Server error ' + r.status);
    b.replaceWith(Object.assign(new Image(), { alt: 'Photo of the scorecard sent by the player', src: URL.createObjectURL(await r.blob()) }));
  } catch { b.disabled = false; b.textContent = 'Could not load the photo. Try again'; }
});

// ── Tournaments ──────────────────────────────────────────────────
let showPast = false;
const isPast = t => ['finished', 'deleted'].includes(t.row.status);
const tournName = row => row.name || 'Leftover scores';
function scoreHtml(live) {
  if (!live) return '';
  const s = scoreLine(live);
  if (!s.cup) return s.text ? `<p><b>${esc(s.text)}</b></p>` : '';
  const [b, r] = s.cup, cap = x => (x.captain ? `Captain ${esc(x.captain)}${x.here ? '' : ' (not joined yet)'}` : 'No captain yet');
  return `<div class="cup"><span>${esc(b.name)}<small>${cap(b)}</small></span><b class="is-blue">${b.points}</b><b class="is-red">${r.points}</b><span>${esc(r.name)}<small>${cap(r)}</small></span></div>`;
}
function tournMeta({ row, live }) {
  const dates = [...new Set([row.starts, row.ends].filter(Boolean).map(fmtDate))].join(' to ');
  return [row.organiser && `Organiser ${esc(row.organiser)}`, row.players != null && plural(row.players, 'player'), row.status === 'open' && row.round && row.rounds > 1 ? `Round ${esc(row.round)} of ${esc(row.rounds)}` : row.rounds && plural(row.rounds, 'round'), live && live.t.cup ? (live.t.cup.club ? 'Club Match' : 'Ryder Cup') : '', dates].filter(Boolean).join(' · ');
}
const ago = at => (!at ? 'not known' : Date.now() - at < 172800e3 ? agoText(Date.now() - at) : fmtDate(at));
function tournCard(t) {
  const { row, live, state } = t;
  return `<div class="card${state.key === 'ready' ? ' is-now' : ''}">${topRow(tournName(row), `<span class="code">${esc(row.code)}</span>${row.v === 1 ? '' : ` · ${tournMeta(t)}`}`, pill(state.label, state.tone))}${scoreHtml(live)}
    ${row.status === 'leftover' ? '<p>A phone sent scores after this tournament was deleted. Safe to delete.</p>' : row.status === 'deleted' ? `<p class="small">Deleted ${fmtDate(row.deletedAt)}. Its organiser can restore it for 60 days, unless you delete it here.</p>` : `<p class="small">Last activity ${esc(ago(row.lastActivity))}</p>`}
    ${row.v === 1 ? '<p class="small">Made in an older version of the app, so it can only be deleted.</p>' : ''}
    <div class="acts">${row.v === 2 && !['leftover', 'deleted'].includes(row.status) ? btn('tourn', 'Open board', row.code, 'btn-main') : btn('tourn-delete', 'Delete', row.code, 'btn-danger')}</div></div>`;
}
function renderTourns() {
  const all = data.tourns.map(t => ({ ...t, state: tournState(t.row, t.live) })).sort(byState), open = all.filter(t => !isPast(t)), past = all.filter(isPast);
  put('tourns', `<div class="label"><span>Open tournaments</span><span>${open.filter(t => t.row.status === 'open').length}</span></div>${open.length ? `<div class="cards">${open.map(tournCard).join('')}</div>` : `<div class="empty"><b>${loaded ? 'No open tournaments' : 'Loading…'}</b></div>`}
    ${past.length ? `${btn('past', showPast ? 'Hide finished and deleted' : `Show ${past.length} finished or deleted`, '', 'btn-quiet wide')}${showPast ? `<div class="cards">${past.map(tournCard).join('')}</div>` : ''}` : ''}
    ${data.notRead > 0 ? `<p class="lead">${data.notRead} more are not shown. Delete some, then refresh.</p>` : ''}
    <p class="lead" style="margin-top:14px;">Setups an organiser hasn’t published yet are only on their own phone, so they can’t show here.</p>`);
}
function renderTourn() {
  const t = data.tourns.find(x => x.row.code === tournCode);
  if (!t) { put('tourn', '<div class="empty"><b>This tournament has gone</b>It has been deleted.</div>'); return; }
  const { row, live } = t, state = tournState(row, live), b = live && board(live), ready = readyRound(live);
  const match = m => `<div class="match"><span>${m.blue.map(esc).join('<br>')}</span><i class="${m.side ? `is-${m.side}` : ''}">${esc(m.text)}<small>${esc(m.mid)}</small></i><span>${m.red.map(esc).join('<br>')}</span>${m.unsure ? '<span class="warn small" style="grid-column:1/-1;text-align:left;">Provisional: its two scorers have entered different scores</span>' : ''}</div>`;
  const body = !b ? `<div class="empty"><b>${offline ? 'No signal' : oldServer ? 'The board needs the server’s update' : 'Loading the board…'}</b></div>` : b.cup
    ? `<div class="card">${scoreHtml(live)}<p class="small">${[esc(b.cup.line), esc(b.cup.stands)].filter(Boolean).join('. ')}${b.cup.teams.some(x => x.min) ? `. Players: ${b.cup.teams.map(x => `${x.players} of ${x.min}`).join(' and ')}` : ''}</p></div>
      ${b.rounds.map(r => `<div class="label"><span>Round ${r.n}, ${esc(r.title)}</span><span>${r.closed ? 'Closed' : ''}</span></div><div class="card"><p class="small">${esc(r.course)}</p>${r.matches.map(match).join('') || `<p>${r.picks ? `Pairings: ${b.cup.teams.map(x => `${esc(x.name)} ${r.picks[x.key] ? 'in' : 'waiting'}`).join(', ')}` : 'No matches'}</p>`}</div>`).join('')}`
    : `<div class="card"><p class="small">${esc(b.game)}</p>${b.rows.map(r => `<div class="place"><b>${esc(r.pos)}</b><span>${esc(r.name)}${r.sub || r.thru ? `<small>${esc([r.sub, r.thru].filter(Boolean).join('. '))}</small>` : ''}</span><strong>${esc(r.score)}</strong></div>`).join('') || '<p>No scores yet.</p>'}${b.waiting && b.rows.length ? `<p class="small">${plural(b.waiting, 'player')} not started</p>` : ''}</div>`;
  put('tourn', `<div class="card">${topRow(tournName(row), `<span class="code">${esc(row.code)}</span> · ${tournMeta(t)}`, pill(state.label, state.tone))}<p class="small">Last activity ${esc(ago(row.lastActivity))}</p>
      ${ready ? adminMayApprove(live, ready) ? `<div class="acts">${btn('approve-round', `Approve round ${ready.n}`, row.code, 'btn-main')}</div>` : '<p>Every score is in. Only the organiser can approve this round, because handicaps change before the next one.</p>' : ''}</div>
    <div class="label"><span>${b?.cup ? 'Score' : 'Leaderboard'}</span></div>${body}
    <div class="label"><span>Controls</span></div><div class="card"><div class="acts" style="margin-top:0;"><a class="btn-second" href="/t/${esc(row.code)}" target="_blank" rel="noopener">Open in Leaderboard</a>
      ${row.status === 'open' ? btn('tourn-close', 'Close tournament', row.code) : ''}${btn('tourn-delete', 'Delete', row.code, 'btn-danger')}</div></div>`);
}
async function tournAction(code, what) {
  const t = data.tourns.find(x => x.row.code === code);
  if (!t) return;
  const name = `${tournName(t.row)} (${code})`, r = readyRound(t.live), last = r && !t.live.t.rounds.some(x => x.n > r.n);
  const Q = {
    approve: { title: `Approve round ${r?.n} of ${tournName(t.row)}?`, text: `Its scores are final once it is closed.${last ? ' This is the last round, so the tournament finishes and the result is shown to everyone.' : ' The next round can then start.'}`, buttons: [{ label: `Approve round ${r?.n}`, main: true }] },
    close: { title: `Close ${name}?`, text: 'Nobody else can join or send scores. The results so far stay, and rounds not played are taken out. This cannot be undone.', buttons: [{ label: 'Close tournament', danger: true }] },
    delete: { title: `Delete ${name}?`, text: `${t.row.status === 'open' ? `Last activity ${ago(t.row.lastActivity)}. ` : ''}Its players, scores and results are removed for everyone, and the code is freed. This cannot be undone.`, buttons: [{ label: 'Delete for everyone', danger: true }] },
  }[what];
  const rev = t.live?.rev ?? 0;
  if (!await ask(Q)) return;
  try {
    const got = await api(`/tournaments/${code}${what === 'delete' ? '' : '/' + what}`, what === 'delete' ? 'DELETE' : 'POST', what === 'approve' ? { round: r.n, rev } : undefined);
    if (what === 'delete' && !got.left) { data.tourns = data.tourns.filter(x => x.row.code !== code); if (page === 'tourn') goBack(); }
    else if (what !== 'delete') await loadTourn(code);
    toast(what === 'approve' ? `Round ${r.n} is approved` : what === 'close' ? `${name} is closed` : got.left ? `Part of ${name} is deleted. Press Delete again for the rest.` : `${name} is deleted`);
  } catch (e) {
    if (e.noAnswer) return void noSignal({ approve: 'Approving a round', close: 'Closing a tournament', delete: 'Deleting a tournament' }[what]);
    if (e.status === 409) await loadTourn(code).catch(() => {});
    if (e.status !== 401) tell('Not done', e.message);
  }
  render(); keepData();
}

// ── The course list ──────────────────────────────────────────────
let seg = 'approved', teeOnly = false, showClosed = false, list = null, listKey = '';
function renderCourses() {
  const waiting = data.requests.filter(hasCard).length + data.pending.length, open = data.requests.filter(isOpenRequest).length;
  put('course-seg', [['approved', `Approved ${data.approved.length}`], ['waiting', `Provisional ${waiting}`], ['requests', `Requests ${open}`]].map(([k, t]) => `<button type="button" data-do="seg" data-id="${k}" class="${seg === k ? 'active' : ''}" aria-pressed="${seg === k}">${t}</button>`).join(''));
  const bad = data.approved.filter(c => teeProblems(c).length);
  if (!bad.length) teeOnly = false;
  put('tee-note', seg !== 'approved' || !bad.length ? '' : `<div class="card is-amber" style="margin-bottom:10px;">${teeOnly ? `Showing the ${plural(bad.length, 'course')} with tee colours to check.` : `${plural(bad.length, 'course')} ${bad.length === 1 ? 'has' : 'have'} tee colours to check.`} ${btn('tee-only', teeOnly ? 'Show all' : 'Show them', '', 'btn-quiet')}</div>`);
  $('courses-approved').hidden = seg !== 'approved'; $('courses-other').hidden = seg === 'approved';
  if (seg === 'approved') {
    list ??= courseList($('courses-approved'), {
      courses: () => (teeOnly ? data.approved.filter(c => teeProblems(c).length) : data.approved), card: 'cards', none: 'No courses found.',
      row: (c, name) => `<button type="button" class="row" data-course="${esc(c.id)}"><span><b>${name}</b><small>${esc([c.town ?? c.location, `${holeCount(c)} holes`, `v${c.version ?? 1}`, fmtDate(c.updatedAt ?? c.approvedAt)].filter(Boolean).join(' · '))}</small>${teeProblems(c).length ? `<small class="warn">${esc(teeProblems(c).join(', '))}</small>` : ''}${queuedPill(c.id)}</span>${Tee.teeDots(c.tees)}</button>`,
      pick: c => openCourse(c.id),
    });
    const key = JSON.stringify([teeOnly, data.approved, outbox.map(x => [x.target, x.stuck])]);
    if (key !== listKey) { listKey = key; list.draw(); }
  } else if (seg === 'waiting') put('courses-other', `<div class="cards">${data.pending.map(pendingCard).join('')}${data.requests.filter(hasCard).map(requestCard).join('')}</div>${waiting ? '' : '<div class="empty"><b>No provisional courses</b></div>'}`);
  else {
    const shown = data.requests.filter(r => showClosed || isOpenRequest(r)), closed = data.requests.length - open;
    put('courses-other', `<div class="cards">${shown.map(requestCard).join('')}</div>${shown.length ? '' : '<div class="empty"><b>No open requests</b></div>'}${closed ? btn('closed', showClosed ? 'Hide closed requests' : `Show ${closed} closed requests`, '', 'btn-quiet wide') : ''}`);
  }
}

// ── One course: reading, approving and editing ───────────────────
// detail: { card, old (the version before), state: 'approved' | 'pending' | 'request', request }
function openCourse(id) {
  const approved = data.approved.find(c => c.id === id), card = approved ?? data.pending.find(c => c.id === id);
  if (!card) { toast('That course has gone. Refresh the list.'); return; }
  const old = approved ? null : data.approved.find(c => c.id === card.editOf) ?? data.approved.find(c => c.name?.toLowerCase() === card.name?.toLowerCase()) ?? null;
  detail = { card, old, state: approved ? 'approved' : 'pending', request: null };
  editing = null; openPage('course'); renderCourse();
  if (approved) loadClub(id);
}
async function openRequest(id) {
  let r;
  try { r = (await api('/course-requests/' + id)).request; }
  catch (e) { if (e.status !== 401) tell('Couldn’t open it', e.noAnswer ? 'Provisional cards are fetched when you open them, so this one needs signal.' : e.message); return; }
  if (!hasCard(r)) { toast('This request has moved on'); load('requests'); return; }
  const c = r.course;
  detail = { card: { ...c.card, id: c.id, version: c.version, updatedAt: c.updatedAt }, old: c.previous?.card ?? null, from: c.previous?.version, state: 'request', request: r };
  editing = null; openPage('course'); renderCourse();
}
const teeFill = t => { const [a, b] = Tee.readColour(t.color, t.name).hexes; return b ? `linear-gradient(120deg, ${a} 50%, ${b} 50%)` : a ?? ''; };
const dot = t => { const f = teeFill(t); return `<i class="dot${f ? '' : ' is-none'}" style="${f ? `background:${f}` : ''}"></i>`; };
const teeEdge = t => { const [a] = Tee.readColour(t.color, t.name).hexes; return !a ? '#bccbe0' : Tee.contrast(a, '#FFFFFF') < 1.3 ? '#8795a8' : a; };
// The one or two colours a tee is saved with: names where they have one, else the shade itself
const splitColour = t => Tee.readColour(t.color, t.name).hexes.map(hex => Object.keys(Tee.TEE_COLOURS).find(k => Tee.TEE_COLOURS[k] === hex) ?? hex);
const teeLine = t => [t.courseRating != null && `CR ${t.courseRating}`, t.slopeRating != null && `Slope ${t.slopeRating}`, totalYards(t.yards) && `${totalYards(t.yards).toLocaleString('en-GB')} yds`].filter(Boolean).join(' · ') || 'No ratings';

function nine(tee, old, from, to, i) {
  const ROWS = [['yards', 'Yards'], ['par', 'Par'], ['si', 'SI']], val = (t, k, h) => (Array.isArray(t?.[k]) ? t[k][h] : null) ?? '';
  const cell = (k, h) => {
    const v = val(tee, k, h);
    if (editing) return `<td><input type="text" inputmode="numeric" maxlength="3" autocomplete="off" data-t="${i}" data-k="${k}" data-h="${h}" value="${esc(v)}" aria-label="${esc(tee.name)} hole ${h + 1} ${k === 'si' ? 'stroke index' : k}"></td>`;
    const was = old && String(val(old, k, h)) !== String(v);
    return `<td class="${was ? 'changed' : ''}">${v === '' ? '–' : esc(v)}${was ? `<small>was ${esc(val(old, k, h) === '' ? 'blank' : val(old, k, h))}</small>` : ''}</td>`;
  };
  const sum = k => { let n = 0; for (let h = from; h < to; h++) n += Number(val(tee, k, h)) || 0; return n || '–'; };
  return `<table class="holes"><thead><tr><th>Hole</th>${ROWS.map(r => `<th>${r[1]}</th>`).join('')}</tr></thead><tbody>
    ${Array.from({ length: to - from }, (_, x) => `<tr><td>${from + x + 1}</td>${ROWS.map(([k]) => cell(k, from + x)).join('')}</tr>`).join('')}
    ${editing ? '' : `<tr class="sum"><td>${from ? 'In' : 'Out'}</td><td>${sum('yards')}</td><td>${sum('par')}</td><td></td></tr>`}</tbody></table>`;
}
function teeHtml(t, i, card) {
  const old = detail.old && !editing ? oldTee(detail.old, card, i) : null, holes = holeCount(card), problem = Tee.colourProblem(t), [one = '', two = ''] = splitColour(t);
  const open = detail.open ? detail.open.has(i) : editing ? i === 0 : window.innerWidth >= 800 && card.tees.length < 5;
  const fields = !editing ? '' : `<div class="fields">
      <label class="field is-wide">Tee name<input type="text" data-t="${i}" data-f="name" maxlength="40" autocomplete="off" value="${esc(t.name ?? '')}"></label>
      <label class="field">Course rating<input type="text" inputmode="decimal" data-t="${i}" data-f="courseRating" autocomplete="off" value="${esc(t.courseRating ?? '')}"></label>
      <label class="field">Slope<input type="text" inputmode="numeric" data-t="${i}" data-f="slopeRating" autocomplete="off" value="${esc(t.slopeRating ?? '')}"></label>
      <div class="field is-wide">Colour<div class="swatches" role="group" aria-label="Colour of ${esc(t.name)}">${['', ...Object.keys(Tee.TEE_COLOURS), ...(one.startsWith('#') ? [one] : [])].map(k => `<button type="button" data-do="colour" data-t="${i}" data-id="${esc(k)}" class="${k === one ? 'active' : ''}" aria-pressed="${k === one}">${dot({ color: k })}${k ? esc(Tee.colourLabel(k)) : 'None'}</button>`).join('')}</div></div>
      <label class="field is-wide">Second colour, for a mixed tee<select data-t="${i}" data-f="second"><option value="">None</option>${Object.keys(Tee.TEE_COLOURS).map(k => `<option value="${k}"${k === two ? ' selected' : ''}>${esc(Tee.colourLabel(k))}</option>`).join('')}</select></label></div>`;
  return `<details class="tee" data-tee="${i}" style="--edge:${teeEdge(t)}"${open ? ' open' : ''}><summary>${dot(t)}<span><b>${esc(t.name || 'Tee')}</b><small>${esc(teeLine(t))}</small>${problem ? `<small class="warn">${esc(problem[0].toUpperCase() + problem.slice(1))}</small>` : ''}${detail.old && !editing && !old ? '<small class="warn">New tee</small>' : ''}</span></summary>
    <div class="tee-in">${fields}<div class="nines">${nine(t, old, 0, 9, i)}${holes === 18 ? nine(t, old, 9, 18, i) : ''}</div></div></details>`;
}
// A club's logo is sent as soon as it is chosen, and belongs to the course once the card is saved
const LOGOS = 'https://leaderboardsync.sw-77d.workers.dev/courses/logo/', fresh = new Map();
const logoImg = c => `<img class="logo" src="${esc(fresh.get(c.logo) ?? LOGOS + c.logo)}" alt="Logo of ${esc(c.name)}">`;
const logoEdit = c => `<div class="card logo-card">${c.logo ? logoImg(c) : ''}<div><b>Club logo</b><p class="small">Goes on every new competition here. Captains can change it for one match.</p>
  <div class="acts"><label class="btn-second logo-pick">${c.logo ? 'Change logo' : 'Add a logo'}<input type="file" id="logo-file" accept="image/*"></label>${c.logo ? btn('logo-off', 'Take off') : ''}</div></div></div>`;
async function pickLogo(e) {
  const file = e.target.files?.[0]; if (!file) return;
  let data;
  try {
    data = await shrinkPicture(file); toast('Sending the logo…');
    const { logo } = await api('/courses/logo', 'PUT', { data });
    fresh.set(logo, data); if (editing) redrawEdit(() => { editing.logo = logo; }); toast('Save the course to keep it');
  } catch (x) { e.target.value = ''; if (SESSION) tell('The logo was not added', x.noAnswer ? 'Adding a logo needs signal. Try again when there is some.' : x.code === 'not_found' || x.status === 404 ? 'The server needs its new version first. Paste the latest Worker in Cloudflare, then try again.' : x.message); }
}
// The golf club on a course: its Club Admin, or setting one up. What it has is asked for when the course is opened.
const clubs = new Map();   // course id → the last answer
const hasClub = id => (clubs.has(id) ? clubs.get(id).staff?.length > 0 : data.clubs?.clubs.find(x => x.courseId === id)?.staff > 0);
async function loadClub(id) {
  if (!isAdmin() || !data.clubs) return;
  try { clubs.set(id, await api('/clubs/course/' + id)); } catch { return; }   // no signal, or an older server: the button still works
  if (page === 'course' && !editing && detail?.card.id === id) put('club-card', clubCard(id));
}
const ACCESS_NAMES = { tournament: 'Tournaments', ryder: 'Ryder Cups', club: 'Club Matches', league: 'Leagues' };
function clubCard(id) {
  const c = clubs.get(id);
  if (!hasClub(id)) return `<h2>Golf club</h2><p class="meta">This club has not signed up yet. Invite its first admin by email. They choose a password, and sign in with a code we email them each time.</p><div class="acts">${btn('club-setup', 'Set up Club Admin', id, 'btn-main')}${btn('club-open', 'Open it without inviting anyone', id, 'btn-quiet')}</div>`;
  const line = (name, text) => `<div class="fact"><dt>${name}</dt><dd>${text}</dd></div>`, waiting = c?.staff?.filter(s => !s.ready) ?? [], unread = c?.changes?.filter(x => x.id > (Number(local.get(CLUBS_READ)) || 0)) ?? [];
  return `<h2>Golf club</h2><div class="acts" style="margin-top:10px">${btn('club-open', 'Club Admin', id, 'btn-main')}</div>${!c?.club ? '' : `<dl class="facts">
    ${line('Admins', c.staff.map(s => `<b>${esc(s.name)}</b>${s.title ? `, ${esc(s.title)}` : ''}<br><small>${esc(s.email)}. ${s.ready ? (s.lastIn ? `Last signed in ${fmtDate(s.lastIn)}` : 'Has not signed in yet') : `Invited${s.invitedAt ? ` ${fmtDate(s.invitedAt)}` : ''}, has not chosen a password yet`}</small>`).join('<br>'))}
    ${line('Access', c.access.length ? c.access.map(a => `${ACCESS_NAMES[a.kind] ?? esc(a.kind)}${a.endsAt ? ` until ${fmtDate(a.endsAt)}` : ''}`).join(', ') : 'No club access for members. Each player’s own ticks are in Players')}
    ${line('Members list', c.imported ? `Last uploaded ${fmtWhen(c.imported.at)} by ${esc(c.imported.who)}. ${plural(c.members, 'active member')}` : `No CSV uploaded yet${c.members ? `. ${plural(c.members, 'active member')}` : ''}`)}
    ${line('Competitions', c.comps ? plural(c.comps, 'competition') : 'None yet')}
    ${line('Waiting', [waiting.length && `${plural(waiting.length, 'invitation')} not taken up`, unread.length && `${plural(unread.length, 'course change')} you haven’t marked as read. ${btn('club-open', 'See or undo', `${unread[0].courseId}/history`, 'btn-quiet')}`].filter(Boolean).join('<br>') || 'Nothing')}</dl>`}`;
}
/** Invites the first person. The server makes the club, and sends the email. */
async function setUpClub(id) {
  const c = course(id), box = (k, name, type, more = '') => `<label class="field" style="margin-top:12px">${name}<input id="club-${k}" type="${type}" autocomplete="off" ${more}></label>`;
  const who = await ask({ title: `Set up Club Admin for ${c.name}`, text: 'The person you invite can do everything in their club, and can add others.', html: `${box('name', 'Name', 'text', 'maxlength="40" autocapitalize="words"')}${box('title', 'Title, such as Club Manager', 'text', 'maxlength="60"')}${box('email', 'Email', 'email', 'maxlength="200" autocapitalize="off"')}<p class="warn" id="club-err" role="alert"></p>`, buttons: [{ label: 'Send the invitation', main: true }],
    wire: (el, close) => el.addEventListener('click', e => {
      const b = e.target.closest('[data-i="0"]'); if (!b) return;
      e.stopImmediatePropagation();
      const v = Object.fromEntries(['name', 'title', 'email'].map(k => [k, el.querySelector(`#club-${k}`).value.trim()])), bad = !v.name ? 'Enter their name.' : !/^\S+@\S+\.\S+$/.test(v.email) ? 'Enter their email address.' : '';
      if (bad) el.querySelector('#club-err').textContent = bad; else close(v);
    }, true) });
  if (!who) return;
  try {
    const { invited } = await api('/clubs/invite', 'POST', { courseId: id, ...who });
    if (invited === false) tell('The email was not sent', `${who.name} is added, but the invitation could not be emailed. Open Club Admin, then Captains & admins, to send it again.`);
    else toast(invited ? `Invitation sent to ${who.name}` : `${who.name} can sign in already, with the password they have`);
  } catch (e) { if (e.noAnswer) { noSignal('Sending an invitation'); return; } throw e; }
  await Promise.all([loadClub(id), load('flags')]);
}
// Opens the club's own pages as support. The server writes it in both lists: this one's and the club's
async function openClub(id) {
  const [courseId, page] = id.split('/');
  try { const c = await api('/clubs/open', 'POST', { courseId }); location.assign(`/club?support=${c.id}${page ? `#course/${courseId}/${page}` : ''}`); }
  catch (e) { if (e.noAnswer) noSignal('Opening a club'); else throw e; }
}
function renderCourse() {
  const { card: saved, old, state, request: r } = detail, card = editing ?? saved, where = [card.location, card.town, card.country].filter(Boolean).join(', '), has = card.latitude != null && card.longitude != null;
  const held = waitingFor(r?.id ?? card.id), changes = editing ? [] : cardChanges(old, card), key = r?.id ?? card.id;
  const tag = held ? queuedPill(key) : state === 'approved' ? pill('Approved', 'green') : state === 'request' ? pill('Provisional', 'amber') : pill(card.editOf ? 'Suggested change' : 'Pending', 'amber');
  const position = editing ? `<div class="card" style="margin-top:10px;"><div class="fields" style="margin-bottom:0;"><label class="field">Latitude<input type="text" id="pos-lat" autocomplete="off" placeholder="51.3712" value="${esc(card.latitude ?? '')}"></label><label class="field">Longitude<input type="text" id="pos-lng" autocomplete="off" placeholder="-0.8183" value="${esc(card.longitude ?? '')}"></label></div><p class="small">The clubhouse, for sorting by nearest. You can paste both into the first box as copied from a map.</p></div>` : '';
  $('course').innerHTML = `
    ${editing ? '' : `<div class="card">${topRow(card.name ?? 'Course', esc([where, `version ${card.version ?? 1}`, fmtDate(card.updatedAt ?? card.approvedAt ?? card.submittedAt)].filter(Boolean).join(' · ')), tag)}
      ${card.logo ? logoImg(card) : '<p class="small">No club logo yet. Edit the course to add one.</p>'}
      <p class="small">Position: ${has ? `${esc(card.latitude)}, ${esc(card.longitude)}. <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${card.latitude},${card.longitude}`)}" target="_blank" rel="noopener noreferrer">See it on the map</a>` : 'not set, so it is listed last under Nearest'}</p>
      ${r ? `<p>${checkText(r.course)}.</p>${r.course.sourceNotes ? `<p class="small">Sources: ${esc(r.course.sourceNotes)}</p>` : ''}${r.course.reports.map(x => reportHtml(r, x)).join('')}` : ''}
      ${state === 'approved' ? '' : `<p>${state === 'request' ? 'Only the people who asked for it can see it.' : 'Nobody can see it until it is approved.'}${isAssistant() ? ' You can correct it. Only an admin can approve it.' : ''}</p>`}
      ${held && !held.stuck ? `<p class="warn">Waiting for signal: ${esc(held.label)}</p>` : ''}
      <div class="acts">${state !== 'approved' && isAdmin() && !held ? btn('approve-open', 'Approve', '', 'btn-main') : ''}${held && !/^save/.test(held.kind) ? '' : btn('edit', state === 'approved' ? 'Edit this course' : 'Correct it')}</div></div>
    ${state === 'approved' && isAdmin() && data.clubs ? '<div class="card" id="club-card"></div>' : ''}
    ${old ? `<div class="label"><span>${state === 'request' ? `Changed since version ${esc(detail.from)}` : 'Different from the approved course'}</span><span>${changes.length || ''}</span></div><div class="card is-amber"><ul class="changes">${changes.slice(0, 40).map(x => `<li>${esc(x)}</li>`).join('') || '<li>Nothing</li>'}${changes.length > 40 ? `<li>And ${changes.length - 40} more, shown in amber below</li>` : ''}</ul></div>` : ''}`}
    ${position}${editing ? logoEdit(card) : ''}<div id="tees">${(card.tees ?? []).map((t, i) => teeHtml(t, i, card)).join('')}</div>
    ${editing ? `${btn('add-tee', 'Add a tee', '', 'btn-quiet wide')}<div class="save-bar">${btn('cancel-edit', 'Cancel')}${btn('save', 'Save changes', '', 'btn-main')}</div>` : isAdmin() && !r ? `<div class="acts">${btn('delete-course', state === 'pending' ? 'Discard this submission' : 'Delete course', '', 'btn-danger')}</div>` : ''}`;
  if ($('club-card')) put('club-card', clubCard(card.id));
  $('logo-file')?.addEventListener('change', pickLogo);
  const lat = $('pos-lat');
  lat?.addEventListener('input', () => { const m = lat.value.match(/^\s*\(?(-?[\d.]+)\s*,\s*(-?[\d.]+)\)?\s*$/); if (m) { lat.value = m[1]; $('pos-lng').value = m[2]; } });
  renderHead();
}
/** The card as it stands in the boxes. bad: the boxes that don't hold a number. */
function readEdit() {
  const card = structuredClone(editing), bad = [], holes = holeCount(editing);
  const num = el => { const s = el.value.trim().replace(',', '.'), n = s === '' ? null : Number(s); el.classList.toggle('is-bad', Number.isNaN(n)); if (Number.isNaN(n)) bad.push(el); return n; };
  $('course').querySelectorAll('input[data-k]').forEach(el => { const t = card.tees[el.dataset.t]; if (!Array.isArray(t[el.dataset.k])) t[el.dataset.k] = Array(holes).fill(null); t[el.dataset.k][el.dataset.h] = num(el); });
  $('course').querySelectorAll('[data-f]').forEach(el => {
    const t = card.tees[el.dataset.t], f = el.dataset.f;
    if (f === 'name') t.name = el.value.trim() || editing.tees[el.dataset.t].name;
    else if (f === 'second') { const was = splitColour(editing.tees[el.dataset.t]); if (el.value !== (was[1] ?? '')) t.color = [was[0], el.value].filter(Boolean).join('/'); }   // untouched colours stay exactly as they were saved
    else { const n = num(el); if (n !== (t[f] ?? null)) t[f] = n; }
  });
  card.latitude = num($('pos-lat')); card.longitude = num($('pos-lng'));
  return { card, bad };
}
const plain = c => JSON.stringify([c.latitude ?? null, c.longitude ?? null, c.logo ?? null, c.tees]);
const dirty = () => { const { card } = readEdit(); return plain(card) !== editing_was; };
let editing_was = '';
const openTees = () => new Set([...$('course').querySelectorAll('details[open]')].map(d => Number(d.dataset.tee)));
function startEdit() {
  const held = keptFor(detail.request?.id ?? detail.card.id);
  // What is still waiting to be sent is what gets edited again, not the card before it
  editing = structuredClone(held && /^save/.test(held.kind) ? held.body.course ?? held.body : detail.card);
  const at = detail.card.tees.findIndex(t => Tee.colourProblem(t));
  detail.open = new Set([Math.max(0, at)]);
  renderCourse(); editing_was = plain(readEdit().card);
  window.scrollTo(0, 0);
}
function redrawEdit(change) { const open = openTees(), y = window.scrollY; editing = readEdit().card; change(open); detail.open = open; renderCourse(); window.scrollTo(0, y); }
async function saveEdit(b) {
  const { card, bad } = readEdit();
  if (bad.length) { bad[0].closest('details')?.setAttribute('open', ''); bad[0].focus(); toast('That box needs a number'); return; }
  const wrong = cardProblems(card), r = detail.request;
  // The server refuses a card with mistakes from an assistant, and for a request. An older library card may still be saved with them
  if (wrong.length && (r || isAssistant() || (card.latitude == null) !== (card.longitude == null))) { tell('Not saved yet', wrong.join('\n')); return; }
  if (wrong.length && !await ask({ title: 'Save it with mistakes?', text: `The app may not be able to play this card:\n\n${wrong.join('\n')}`, buttons: [{ label: 'Save anyway', danger: true }] })) return;
  const now = r ? null : course(card.id);
  if (now && detail.card.at !== now.at && seenCourse(now).stamp !== seenCourse(detail.card).stamp && !await ask({ title: 'Somebody else has changed this card', text: 'It was changed while you were editing. Saving puts your card in place of theirs.', buttons: [{ label: 'Save mine', danger: true }] })) return;
  b.disabled = true; b.textContent = 'Saving…';
  try {
    const { name, location, town, country, latitude, longitude, logo = null, tees } = card, { at: _a, ...body } = card;
    const got = r ? await act({ kind: 'save-request', target: r.id, label: `Correct ${name}`, path: `/course-requests/${r.id}/course`, method: 'POST', body: { course: { name, location, town, country, latitude, longitude, logo, tees } }, seen: seenRequest(r) })
      : await act({ kind: 'save-course', target: card.id, label: `Save ${name}`, path: `/courses/${detail.state === 'pending' ? 'pending/' : ''}${card.id}`, method: 'PUT', body, seen: seenCourse(now ?? detail.card) });
    editing = null; delete detail.open;
    if (got.waiting) { renderCourse(); return; }
    toast('Saved');
    if (r) { await openRequest(r.id); load('requests'); return; }
    const mine = { ...body, version: got.data.version ?? card.version, updatedAt: new Date().toISOString(), at: Date.now() }, key = detail.state === 'pending' ? 'pending' : 'approved';
    data[key] = data[key].map(c => (c.id === mine.id ? mine : c));
    detail.card = mine; renderCourse(); render(); keepData(); window.scrollTo(0, 0);
  } catch (e) { if (SESSION) tell('Not saved', e.message + (e.problems ? '\n\n' + e.problems.join('\n') : '')); }
  if (b.isConnected) { b.disabled = false; b.textContent = 'Save changes'; }
}
async function approvePending(c) {
  const got = await act({ kind: 'approve-pending', target: c.id, label: `Approve ${c.name}`, path: `/courses/approve/${c.id}`, method: 'POST', body: {}, seen: seenCourse(c) });
  if (!got.data) return null;
  // A suggested change is approved into the course it was made to, so the id can differ
  const { editOf: _e, ...rest } = c, now = new Date().toISOString(), mine = { ...rest, id: got.data.id, version: got.data.version ?? c.version, status: 'approved', approvedAt: now, updatedAt: now, at: Date.now() };
  if (got.data.id !== c.id) gone[c.id] = Date.now();
  data.pending = data.pending.filter(x => x.id !== c.id);
  data.approved = [...data.approved.filter(x => x.id !== mine.id), mine];
  toast(`${c.name} is in the library for everyone`); render(); keepData();
  return mine;
}
async function deleteCourse() {
  const { card, state } = detail, pending = state === 'pending';
  if (!await ask({ title: pending ? `Discard ${card.name}?` : `Delete ${card.name}?`, text: pending ? 'This submission is removed. This cannot be undone.' : 'It is taken out of the library for everyone. This cannot be undone.', buttons: [{ label: pending ? 'Discard' : 'Delete course', danger: true }] })) return;
  try { await api(`/courses/${pending ? 'pending/' : ''}${card.id}`, 'DELETE'); }
  catch (e) { if (e.noAnswer) noSignal('Deleting a course'); else if (e.status !== 401) tell('Not deleted', e.message); return; }
  gone[card.id] = Date.now();
  data.approved = data.approved.filter(c => c.id !== card.id || pending); data.pending = data.pending.filter(c => c.id !== card.id);
  toast(`${card.name} is ${pending ? 'discarded' : 'deleted'}`); keepData(); goBack();
}
async function submitJson() {
  const msg = $('submit-msg'), say = (text, bad = true) => { msg.textContent = text; msg.classList.toggle('is-bad', bad); };
  let c;
  try { c = JSON.parse($('course-json').value.trim() || 'x'); } catch (e) { say($('course-json').value.trim() ? 'Invalid JSON: ' + e.message : 'Paste the course JSON first.'); return; }
  const problems = cardProblems(c);
  if (problems.length) { say('Not sent. Please fix:\n' + problems.join('\n')); return; }
  // A tee with no colour takes it from the first word of its name
  c.tees = c.tees.map(t => { const w = String(t.name).toLowerCase().trim().split(/[\s(]/)[0]; return !t.color && w in Tee.TEE_COLOURS ? { ...t, color: w } : t; });
  say('Submitting…', false);
  try { await api('/courses/submit', 'POST', c); $('course-json').value = ''; say(`${c.name} is pending. You will find it under Needs you.`, false); await load('courses'); }
  catch (e) { say(e.noAnswer ? 'Not sent: the server didn’t answer. The JSON is still in the box. Check the Provisional list before trying again.' : e.message); }
}

// ── Every button on the pages ────────────────────────────────────
const players = createPlayers({ api, ask, tell, toast, esc, btn, plural, fmtDate, put });
const societies = createSocieties({ api, ask, tell, toast, esc, btn, pill, plural, fmtDate, put, noSignal });
const DO = {
  review: id => openRequest(id), 'approve-request': id => approveRequest(request(id)), 
  'ready-email': async id => {
    try { const { readyEmails: e } = await api(`/course-requests/${id}/approve`, 'POST'); toast(e.sent ? `Ready emails sent: ${e.sent}` : `Emails not sent: ${e.notSent}`); await load('requests'); }
    catch (e) { if (e.noAnswer) noSignal('Sending an email'); else throw e; }
  },
  'request-more': id => moreFor(request(id)), 'request-new': id => setStatus(request(id), 'new', `Put ${request(id).courseName} back to new`),
  course: id => openCourse(id), 'approve-pending': id => approvePending(data.pending.find(c => c.id === id)),
  tourn: async id => { tournCode = id; openPage('tourn'); await loadTourn(id).catch(e => { if (e.noAnswer) offline = true; }); render(); },
  'approve-round': id => tournAction(id, 'approve'), 'tourn-close': id => tournAction(id, 'close'), 'tourn-delete': id => tournAction(id, 'delete'),
  past: () => { showPast = !showPast; render(); }, closed: () => { showClosed = !showClosed; render(); }, seg: id => { seg = id; render(); },
  'tee-list': () => { seg = 'approved'; teeOnly = true; show('courses'); }, 'tee-only': () => { teeOnly = !teeOnly; render(); },
  audit: () => { openPage('settings'); loadSettings().then(() => $('audit').scrollIntoView()); },
  'flags-read': () => { local.set(FLAGS_READ, data.flags[0]?.at ?? ''); render(); },
  'club-open': openClub, 'clubs-read': () => { local.set(CLUBS_READ, String(data.clubs?.changes[0]?.id ?? 0)); render(); },
  'outbox-drop': async id => { const x = outbox.find(o => o.id === id); if (x && await ask({ title: 'Don’t send it?', text: `“${x.label}” is taken off this phone and is not sent.`, buttons: [{ label: 'Don’t send it', danger: true }] })) { outbox = outbox.filter(o => o !== x); await keepOutbox().catch(() => {}); render(); } },
  'outbox-look': id => { const x = outbox.find(o => o.id === id); if (!x) return; if (/request/.test(x.kind)) return hasCard(request(x.target) ?? {}) ? openRequest(x.target) : (seg = 'requests', show('courses')); return openCourse(x.target); },
  'approve-open': async () => {
    if (detail.request) { if (await approveRequest(detail.request)) goBack(); return; }
    const mine = await approvePending(detail.card);
    if (mine) { detail = { card: mine, old: null, state: 'approved', request: null }; renderCourse(); } else goBack();
  },
  edit: startEdit, 'cancel-edit': async () => { if (dirty() && !await ask({ title: 'Lose your changes?', buttons: [{ label: 'Lose them', danger: true }] })) return; editing = null; delete detail.open; renderCourse(); window.scrollTo(0, 0); },
  save: (_, b) => saveEdit(b), 'delete-course': deleteCourse,
  'logo-off': () => redrawEdit(() => { editing.logo = null; }),
  colour: (k, b) => redrawEdit(() => { const t = editing.tees[b.dataset.t], two = splitColour(t)[1]; t.color = [k, k && two !== k ? two : ''].filter(Boolean).join('/'); }),
  'add-tee': () => redrawEdit(open => { const none = () => Array(holeCount(editing)).fill(null); open.clear(); open.add(editing.tees.length); editing.tees.push({ name: 'New Tee', color: '', par: none(), si: none(), yards: none(), courseRating: null, slopeRating: null }); }),
  'submit-page': () => openPage('submit'), 'submit-json': submitJson, 'clear-json': () => { $('course-json').value = ''; $('submit-msg').textContent = ''; },
  ...players.DO, ...societies.DO, 'club-setup': setUpClub,
  install: () => installHelp(), 'install-later': () => { local.set(INSTALL_KEY, String(Date.now())); render(); }, badge: allowBadge, 'sign-out': logout,
};
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-do]');
  if (!b || b.disabled) return;
  b.disabled = true;
  try { await DO[b.dataset.do](b.dataset.id ?? '', b); }
  catch (err) { if (SESSION) { tell('Not done', err.message); load('requests', 'courses'); } }
  b.disabled = false;
});

// ── Signing in ───────────────────────────────────────────────────
const GATES = {
  login: 'Sign in to continue.', code: 'We have emailed you a 6-digit code. It works for 10 minutes.', assistant: 'For an assistant with a token from Settings.',
  forgot: 'We will email you a link to choose a new password.', setup: 'There is no admin account yet. The set-up link goes to the admin email address saved on the server.',
  password: 'Choose a password of at least 12 characters.', stop: '',
};
let gateLink = null;   // a set-up or reset link's token
// The sign-in waiting for its code. Kept for as long as the server keeps it, because a phone may close the app while the email is read
const PENDING = 'lb-admin-login', PENDING_MS = 30 * 60000;
const pendingLogin = () => { try { const p = JSON.parse(local.get(PENDING)); return p && Date.now() - p.at < PENDING_MS ? p : {}; } catch { return {}; } };

function showGate(which, error = '', note = '') {
  clearTimeout(pulseTimer);
  $('app').style.display = 'none'; $('app').classList.remove('is-shown'); $('auth-gate').style.display = 'flex';
  $('auth-intro').textContent = GATES[which];
  for (const k of Object.keys(GATES)) if ($('f-' + k)) $('f-' + k).style.display = k === which ? 'block' : 'none';
  $('auth-error').textContent = error; $('auth-note').textContent = note;
  if (which === 'login') local.set(PENDING, null);
  if (which === 'code') waitToResend();
  $('f-' + which)?.querySelector('input')?.focus();
}
let lastWho = null;
async function enter(session) {
  SESSION = session;
  local.set(PENDING, null);
  document.querySelectorAll('#auth-box form').forEach(f => f.reset());
  document.body.classList.toggle('is-assistant', isAssistant());
  const same = lastWho === session.role + session.name;
  if (!same) {   // someone else's lists must not show, but an edit survives signing in again
    editing = null; detail = null; marks = null; loaded = false; players.forget(); societies.forget(); clubs.clear();
    const kept = await store.read('data').catch(() => null);
    data = kept?.who === session.name && kept.role === session.role ? { ...empty(), ...kept } : empty();
    outbox = await store.read('outbox').catch(() => null) ?? [];
  }
  lastWho = session.role + session.name;
  $('auth-gate').style.display = 'none'; $('app').style.display = 'block'; $('app').classList.add('is-shown');
  if (!same) { let t = tab; try { t = sessionStorage.getItem(TAB_KEY) ?? 'needs'; } catch { /* private window */ } if (/^#requests/.test(location.hash)) t = 'needs'; show(isAssistant() && ['tourns', 'societies', 'players'].includes(t) || !TABS.includes(t) ? 'needs' : t); }
  render(); pulse();
}
/** Runs one of the sign-in forms, with its button off until the answer is back. */
function onGate(which, run) {
  $('f-' + which).addEventListener('submit', async e => {
    e.preventDefault();
    const b = e.target.querySelector('.btn-main');
    b.disabled = true; $('auth-error').textContent = ''; $('auth-note').textContent = '';
    try { await run(); } catch (err) { if (err.code === 'start_again') showGate('login', err.message); else $('auth-error').textContent = err.noAnswer ? 'Could not reach the server. Please try again.' : err.message; }
    b.disabled = false;
  });
}
onGate('login', async () => {
  const { login } = await api('/auth/login', 'POST', { email: $('auth-email').value, password: $('auth-password').value });
  $('auth-password').value = '';
  local.set(PENDING, JSON.stringify({ login, sentAt: Date.now(), at: Date.now() }));
  showGate('code');
});
onGate('code', async () => { const code = $('auth-code').value; $('auth-code').value = ''; await enter((await api('/auth/code', 'POST', { login: pendingLogin().login, code })).session); });
onGate('assistant', async () => { await enter((await api('/auth/assistant', 'POST', { token: $('auth-token').value })).session); });
onGate('forgot', async () => { await api('/auth/forgot', 'POST', { email: $('forgot-email').value }); showGate('login', '', 'If that is an admin account, a reset link is on its way. It works once, for 30 minutes.'); });
onGate('setup', async () => { const { hint } = await api('/auth/setup', 'POST', {}); $('auth-note').textContent = `Sent to ${hint}. The link works once, for 30 minutes.`; });
onGate('password', async () => {
  const password = $('new-password').value;
  if (password !== $('new-password-2').value) throw new Error('The two passwords are not the same.');
  try { const { email } = await api('/auth/password', 'POST', { token: gateLink, password }); gateLink = null; $('auth-email').value = email; showGate('login', '', 'Password saved. Sign in with it now.'); }
  catch (e) { if (e.code === 'link_expired') { gateLink = null; start(e.message); } else throw e; }
});
document.querySelectorAll('[data-gate]').forEach(b => b.addEventListener('click', () => showGate(b.dataset.gate)));
let resendTimer;
function waitToResend() {
  clearInterval(resendTimer);
  const tick = () => { const left = Math.ceil((pendingLogin().sentAt + 61000 - Date.now()) / 1000); $('auth-resend').disabled = left > 0; $('auth-resend').textContent = left > 0 ? `Resend code (${left}s)` : 'Resend code'; if (!(left > 0)) clearInterval(resendTimer); };
  resendTimer = setInterval(tick, 1000); tick();
}
$('auth-resend').addEventListener('click', async () => {
  $('auth-resend').disabled = true; $('auth-error').textContent = '';
  const p = pendingLogin();
  try { await api('/auth/resend', 'POST', { login: p.login }); local.set(PENDING, JSON.stringify({ ...p, sentAt: Date.now() })); $('auth-note').textContent = 'A new code is on its way. The old one no longer works.'; waitToResend(); }
  catch (e) { if (e.code === 'start_again') return showGate('login', e.message); $('auth-error').textContent = e.message; $('auth-resend').disabled = false; }
});
async function logout() {
  const mine = outbox.filter(x => x.who === SESSION?.name).length;
  if (mine && !await ask({ title: 'Sign out and lose them?', text: `${plural(mine, 'change')} on this phone ${mine === 1 ? 'has' : 'have'} not been sent. Signing out deletes ${mine === 1 ? 'it' : 'them'}.`, buttons: [{ label: 'Sign out', danger: true }] })) return;
  try { await api('/auth/logout', 'POST', {}); } catch { tell('You are still signed in', 'The server could not be reached. Please try again.'); return; }
  await leaveClean();
}
async function leaveClean() { SESSION = null; editing = null; await store.wipe().catch(() => {}); navigator.clearAppBadge?.()?.catch?.(() => {}); location.reload(); }

async function start(error = '') {
  let j = null;
  try { const r = await adminFetch('/auth/state'); j = await r.json(); } catch { /* no signal, or no server */ }
  if (!j?.ok) {
    // Without signal the last lists can be read for as long as the sign-in lasts
    const kept = j ? null : await store.read('data').catch(() => null);
    if (kept?.who && kept.expiresAt > new Date().toISOString() && !gateLink) { offline = true; return enter({ role: kept.role, name: kept.who, expiresAt: kept.expiresAt }); }
    window.addEventListener('online', () => { if (!SESSION) start(); }, { once: true });
    return showGate('stop', !j ? 'Could not reach the server. Check your signal, then open this page again.' : j.error?.code ? j.error.message : 'The server needs its update. Paste the new cloudflare-worker.js into Cloudflare.');
  }
  if (gateLink) return showGate('password');
  if (j.data.session) return enter(j.data.session);
  if (j.data.setupNeeded) return j.data.setupEmail ? showGate('setup', error) : showGate('stop', 'Add the secret ADMIN_EMAIL to the Worker in Cloudflare, then open this page again.');
  showGate(pendingLogin().login && !error ? 'code' : 'login', error);
}

// ── Settings ─────────────────────────────────────────────────────
// A token pasted in as a name must never be on show, whole or in part
const looksSecret = s => /lba_|\S{20,}/i.test(s ?? ''), safeName = s => (looksSecret(s) ? 'name hidden' : s), safeWords = s => (/lba_/i.test(s) ? 'An assistant was refused' : s);
function say(id, text, bad = false) { $(id).textContent = text; $(id).classList.toggle('is-bad', bad); }
async function loadSettings() {
  for (const id of ['pw-msg', 'token-msg', 'set-error']) $(id).textContent = '';
  $('set-session').textContent = `${isAssistant() ? `Assistant session: ${safeName(SESSION.name)}` : 'Signed in'} until ${fmtWhen(SESSION.expiresAt)}.`;
  $('set-build').textContent = `Build ${ADMIN_BUILD}`;
  $('set-install').hidden = installed(); $('set-badge').hidden = !badgeNeedsAsking();
  if (!isAdmin()) return;
  try {
    const a = await api('/account');
    $('set-account').textContent = `Signed in as ${a.email}, on ${plural(a.sessions, 'browser')}.`;
    $('token-list').innerHTML = a.tokens.map(t => `<div class="set-row"><span><b>${esc(safeName(t.label))}</b><br><span class="small">Made ${fmtDate(t.createdAt)}. ${t.lastUsedAt ? `Last signed in ${esc(fmtWhen(t.lastUsedAt))}` : 'Not used yet'}</span></span>
      <button type="button" class="btn-danger" data-revoke="${esc(t.id)}" data-label="${esc(safeName(t.label))}">Revoke</button></div>`).join('') || '<p class="small">No tokens yet.</p>';
    await loadAudit();
  } catch (e) { $('set-error').textContent = 'Could not load settings: ' + e.message; }
}
let auditLast = '';
async function loadAudit(more = false) {
  const { entries } = await api(`/account/audit?kind=${$('audit-kind').value}${more ? '&before=' + encodeURIComponent(auditLast) : ''}`);
  const rows = entries.map(x => `<div class="audit-row">${esc(x.action)}${x.target ? `: <b>${esc(/token/.test(x.action) ? safeName(x.target) : x.target)}</b>` : ''}${x.result === 'ok' || (!x.result && x.kind === 'signin') ? '' : ` <span class="bad">${esc(x.result ?? 'not finished')}</span>`}
    <small>${esc(fmtWhen(x.at))}${x.who ? ` · ${x.kind === 'assistant' ? 'Assistant ' : ''}${esc(x.kind === 'assistant' ? safeName(x.who) : x.who)}` : ''}${x.ip ? ` · ${esc(x.ip)}` : ''}</small></div>`).join('');
  if (more) $('audit-list').insertAdjacentHTML('beforeend', rows); else $('audit-list').innerHTML = rows || '<p class="small">Nothing yet.</p>';
  auditLast = entries.at(-1)?.at ?? auditLast;
  $('audit-more').hidden = entries.length !== 100;
}
const auditAgain = more => loadAudit(more).catch(e => { $('set-error').textContent = e.message; });
$('audit-kind').addEventListener('change', () => auditAgain(false));
$('audit-more').addEventListener('click', () => auditAgain(true));
$('set-password').addEventListener('submit', async e => {
  e.preventDefault();
  try { await api('/account/password', 'POST', { current: $('pw-current').value, password: $('pw-new').value }); e.target.reset(); await loadSettings(); say('pw-msg', 'Password changed. Everywhere else is signed out.'); }
  catch (err) { say('pw-msg', err.message, true); }
});
$('set-signout-all').addEventListener('click', async () => {
  if (!await ask({ title: 'Sign out every browser?', text: `Including this one.${outbox.length ? ' Changes on this phone that have not been sent are deleted.' : ''}`, buttons: [{ label: 'Sign out everywhere', danger: true }] })) return;
  try { await api('/account/sign-out-everywhere', 'POST', {}); await leaveClean(); } catch (e) { $('set-error').textContent = e.message; window.scrollTo(0, 0); }
});
$('token-form').addEventListener('submit', async e => {
  e.preventDefault();
  if (looksSecret($('token-label').value)) { e.target.reset(); return say('token-msg', 'That looks like a token or password. Type a short name, such as Muse. The name is shown on the page.', true); }
  try {
    const t = await api('/account/tokens', 'POST', { label: $('token-label').value });
    e.target.reset(); await loadSettings();
    $('new-token-value').textContent = t.token; $('new-token').style.display = 'block'; $('new-token-copy').textContent = 'Copy token';
    say('token-msg', `${t.label} can sign in with this token.`);
  } catch (err) { say('token-msg', err.message, true); }
});
$('new-token-copy').addEventListener('click', async e => { try { await navigator.clipboard.writeText($('new-token-value').textContent); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Press and hold the token to copy it'; } });
$('token-list').addEventListener('click', async e => {
  const b = e.target.closest('[data-revoke]');
  if (!b || !await ask({ title: `Revoke ${b.dataset.label}?`, text: 'It is signed out straight away and its token stops working.', buttons: [{ label: 'Revoke', danger: true }] })) return;
  try { await api('/account/tokens/' + b.dataset.revoke, 'DELETE'); $('new-token').style.display = 'none'; await loadSettings(); say('token-msg', `${b.dataset.label} is revoked.`); } catch (err) { say('token-msg', err.message, true); }
});

// ── Add to Home Screen, and the count on the icon ────────────────
const INSTALL_KEY = 'lb-admin-install-later';
let offer = null;
const kind = () => browserKind({ ua: navigator.userAgent, platform: navigator.platform, touch: navigator.maxTouchPoints, standalone: navigator.standalone === true || matchMedia('(display-mode: standalone)').matches });
const installed = () => kind().kind === 'installed';
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); offer = e; render(); });
window.addEventListener('appinstalled', () => { offer = null; local.set(INSTALL_KEY, String(Date.now())); render(); });
// iPhone shows a count on an icon only for an app allowed to send notifications. Android has no way for a web app to show one
const badgeNeedsAsking = () => installed() && kind().ios && 'setAppBadge' in navigator && 'Notification' in window && Notification.permission === 'default';
async function allowBadge() { const p = await Notification.requestPermission(); toast(p === 'granted' ? 'The icon now shows how many things need you' : 'Not allowed. You can change it in your phone’s settings.'); render(); $('set-badge').hidden = !badgeNeedsAsking(); }
function installHint() {
  if (badgeNeedsAsking()) return `<div class="card" style="margin-bottom:10px;"><b>Show the count on the app icon?</b><p class="small">Your iPhone asks about notifications for this. The count changes while the app is open.</p><div class="acts">${btn('badge', 'Show the count', '', 'btn-main')}</div></div>`;
  const at = kind();
  if (at.kind === 'installed' || at.kind === 'desktop' || Date.now() - Number(local.get(INSTALL_KEY) ?? 0) < 30 * 864e5) return '';
  return `<div class="card" style="margin-bottom:10px;"><b>Add Admin to your Home Screen</b><p class="small">It has its own blue icon and opens full screen.</p><div class="acts">${btn('install-later', 'Not now')}${btn('install', offer ? 'Install' : 'Show me how', '', 'btn-main')}</div></div>`;
}
async function installHelp() {
  if (offer) { const o = offer; offer = null; try { await o.prompt(); await o.userChoice; } catch { /* closed */ } render(); return; }
  const at = kind(), steps = at.kind === 'in-app' ? [`Copy this address: <b>www.ldrbd.app/admin</b>`, `Open ${at.ios ? 'Safari' : 'Chrome'} and paste it into the address bar`]
    : at.ios ? [at.dots ? 'Tap <b>•••</b> beside the address bar, then <b>Share</b>' : 'Tap <b>Share</b> in the browser’s bar', 'Scroll to <b>Add to Home Screen</b>', 'Tap <b>Add</b>, then open it from its blue icon and sign in once more']
      : at.android ? ['Open the browser’s menu, <b>⋮</b>', 'Tap <b>Add to Home screen</b> or <b>Install app</b>', 'If it only offers to open Leaderboard, choose <b>Create shortcut</b>'] : ['Open the browser’s menu', 'Look for <b>Install</b> or <b>Add to Dock</b>'];
  await ask({ title: 'Add Admin to your Home Screen', html: `<ol>${steps.map((s, i) => `<li>${i + 1}. ${s}</li>`).join('')}</ol>`, buttons: [] });
}

// ── Updates ──────────────────────────────────────────────────────
// The registration is asked for by this app's own scope: the player app's worker must never be told to switch from here
const ownWorker = async () => { const r = await navigator.serviceWorker?.getRegistration('/admin'); return r && new URL(r.scope).pathname === '/admin' ? r : null; };
const updater = createUpdater({
  build: ADMIN_BUILD, triesKey: 'lb-admin-update-tries', page: '/admin-courses.html', script: '/admin-app.js', registration: ownWorker,
  words: { title: 'Updating admin', text: 'This takes a moment.', failed: 'The app couldn’t finish updating. It still works.' },
  canLeave: () => !!SESSION && TABS.includes(page) && !flushing, barHere: () => !!SESSION && TABS.includes(page), kept: () => false,
  leave: async () => { await keepOutbox(); return true; },
});

(async function init() {
  const link = location.hash.match(/^#(setup|reset)=([\w-]{43})$/);
  if (link) { gateLink = link[2]; history.replaceState(null, '', location.pathname); }   // keep the link out of history and screenshots
  else if (history.state?.page) history.replaceState(null, '');
  try { await navigator.serviceWorker?.register('/admin-sw.js', { scope: '/admin' }); } catch (e) { console.warn('[admin-sw]', e); }
  await start();
  updater.check();
})();
