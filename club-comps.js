// ================================================================
// LEADERBOARD CLUB ADMIN — club-comps.js
// The competition pages of Club Admin: the app's own pages (js/tournament.js), run in a frame by club-admin.js.
//
// What is different from the app is all here. The club is the organiser, so no phone holds a key: requests go to
// /club-api/clubs/<club>/t/… with the session's cookie, and the server decides what this person may do. Players are
// picked from the club's members. Setups not yet published stay in this browser, under the club's own name.
// ================================================================
const host = parent.clubHost;
if (!host || parent === window) { location.replace(host?.home ?? '/club'); throw new Error('Opened by itself'); }
const WORKER = 'https://leaderboardsync.sw-77d.workers.dev', SITE = 'https://ldrbd.app/', V = '20270102c';
const [CLUB, asSupport] = location.hash.slice(1).split('!'), KEEP = `lbclub:${CLUB}:`, $ = id => document.getElementById(id);

// ── This club's own storage ──────────────────────────────────────
// The app's pages keep things in localStorage. Here each club has its own, and never the player app's in this browser.
const disk = window.localStorage;
Object.defineProperty(window, 'localStorage', { configurable: true, value: { getItem: k => disk.getItem(KEEP + k), setItem: (k, v) => disk.setItem(KEEP + k, v), removeItem: k => disk.removeItem(KEEP + k) } });
const DRAFTS = 'drafts', drafts = () => { try { return JSON.parse(localStorage.getItem(DRAFTS)) ?? {}; } catch { return {}; } }, setDrafts = d => localStorage.setItem(DRAFTS, JSON.stringify(d));

// ── The server ───────────────────────────────────────────────────
const plainFetch = window.fetch.bind(window), headers = { 'X-Club-Request': '1', ...(asSupport ? { 'X-Club-Support': '1' } : {}) };
const club = async (path, method = 'GET', body) => {
  const r = await plainFetch(`/club-api/clubs/${CLUB}${path}`, { method, cache: 'no-store', credentials: 'same-origin', headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) }), j = await r.json().catch(() => ({}));
  if (!r.ok) { if (j.error?.code === 'signed_out') host.signedOut(); throw new Error(j.error?.message ?? 'Could not reach the server.'); }
  return j.data ?? j;
};
window.fetch = async (url, opts = {}) => {
  const path = typeof url === 'string' && url.startsWith(`${WORKER}/t`) ? url.slice(WORKER.length) : null, method = opts.method ?? 'GET';
  if (path == null || /^\/t\/\w+\/live/.test(path) || (method === 'GET' && path.includes('/art/'))) return plainFetch(url, opts);
  const r = await plainFetch(`/club-api/clubs/${CLUB}${path}`, { ...opts, credentials: 'same-origin', headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...headers } });
  const j = await r.clone().json().catch(() => null);
  if (j?.error?.code === 'signed_out') host.signedOut();
  if (path === '/t' && method === 'POST' && j?.code) host.opened(`open/${j.code}`);   // so a reload opens it again
  // Club Admin's own answers say { error: { code, message } }; the app's pages expect { error, code }
  return j?.error?.message ? new Response(JSON.stringify({ error: j.error.message, code: j.error.code }), { status: r.status, headers: { 'Content-Type': 'application/json' } }) : r;
};

// ── The blue look ────────────────────────────────────────────────
// The app's stylesheet with its greens turned blue, each just as light or dark as it was, so text stays as easy to read.
const lin = v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const fromHsl = (h, s, l) => { const a = s * Math.min(l, 1 - l), f = n => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return [f(0), f(8), f(4)]; };
const seen = new Map();
function blue(rgb) {
  const id = rgb.join(); if (seen.has(id)) return seen.get(id);
  const [r, g, b] = rgb.map(v => v / 255), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2, s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const h = !d ? 0 : 60 * (hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4);
  let out = rgb;
  if (d && h >= 64 && h <= 178) { const want = lum([r, g, b]); let a = 0, z = 1; for (let i = 0; i < 14; i++) { const m = (a + z) / 2; if (lum(fromHsl(212, s, m)) < want) a = m; else z = m; } out = fromHsl(212, s, (a + z) / 2).map(v => Math.round(v * 255)); }
  seen.set(id, out); return out;
}
const hex = x => { const full = x.length < 5 ? [...x].map(c => c + c).join('') : x; return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16)); };
const toBlue = css => css.replace(/#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi, (_, x) => `#${blue(hex(x)).map(v => v.toString(16).padStart(2, '0')).join('')}${x.length === 8 ? x.slice(6) : x.length === 4 ? x[3] + x[3] : ''}`)
  .replace(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g, (m, ...c) => `${m.slice(0, m.indexOf('(') + 1)}${blue(c.slice(0, 3).map(Number)).join(', ')}`);
// On a computer the app draws itself inside a phone. Here it has the page beside the menu
const noPhone = css => { const at = css.indexOf('/* On a computer these pages sit in a phone'); if (at < 0) return css; const end = css.indexOf('\n}\n', at); return css.slice(0, at) + css.slice(end + 3); };
const OURS = `
  :root { --bg: #eef4fb; } body { background: var(--bg); }
  #screen-tourn .su-field input { background: #fff; } #screen-tourn input::placeholder, .sheet input::placeholder { color: #5d7391; opacity: 1; }
  .su-next:not(:disabled) { background: #1557b8; color: #fff; }
  #screen-tourn .su-body, #screen-tourn .su-body.has-nav { padding-bottom: 40px; }
  #screen-tourn .su-body, .su-head > *, .su-foot > * { max-width: 760px; margin-left: auto; margin-right: auto; }
  .sheet.su-sheet { max-width: 520px; }
  @media (min-width: 700px) { .su-shade.open, .su-shade.app-ask.open { align-items: center; } .sheet.su-sheet { border-radius: 24px; } #screen-tourn .su-body, .su-head > * { padding-left: 24px; padding-right: 24px; } .club-new .su-next { width: auto; flex: none; padding: 0 22px; } .club-new .su-id { flex: 1; } .su-foot .su-next { display: block; width: auto; min-width: 280px; } }
  /* Not for a club: joining, and taking it off this device. Another organiser is added under Captains & admins */
  #screen-tourn :is([data-a="second"], [data-a="leave"], [data-a="joinNow"], [data-a="join"]) { display: none !important; }
  .cap-fab, .cap-note { display: none !important; }`;

async function start() {
  const css = plainFetch(`/styles.css?v=${V}`).then(r => r.text());
  const load = p => import(`/js/${p}.js?v=${V}`);
  const [{ createTournaments }, { planCourses }, { courseList }, { teeOfCard }, { saveDraft, readDraft }, { esc }, { COLOURS }] = await Promise.all(['tournament', 'course-sync', 'course-list', 'tee-pill', 'tourn-setup', 'setup', 'cup'].map(load));
  const [people, lib, list, style] = await Promise.all([club('/members'), plainFetch(`${WORKER}/courses/catalogue`).then(r => r.json()), club('/comps'), css]);
  document.head.append(Object.assign(document.createElement('style'), { textContent: toBlue(noPhone(style)) + OURS }));

  const friends = people.members.filter(m => m.status === 'active').map(m => ({ id: m.id, name: m.name, hcp: m.hcp, ...(m.cdh ? { cdh: m.cdh } : {}), ...(m.email ? { email: m.email } : {}) }));
  const courses = planCourses({ local: [], library: lib.courses ?? [] }).put, mine = host.courses().map(id => courses.find(c => c.sharedId === id)).filter(Boolean), can = ['comps', 'results'].some(p => host.me().perms.includes(p));
  const recs = new Map(list.comps.filter(c => c.kind !== 'league' && c.status !== 'gone').map(c => [c.code, { code: c.code, v: 2, me: null, secret: can ? 'club' : null, watch: true, live: null, rounds: {}, seenAt: 0, name: c.name, status: c.status }]));
  const leagues = list.comps.filter(c => c.kind === 'league' && !['gone', 'deleted'].includes(c.status)), matches = list.comps.filter(c => c.kind === 'club' && ['open', 'finished'].includes(c.status));

  // ── Sheets and messages, as in the app ─────────────────────────
  function closeSheet() { $('setup-sheet').classList.remove('open'); }
  function sheet({ title, text = '', html = '', buttons = [], wire, cancel }) {
    const el = $('setup-sheet'), from = document.activeElement;
    el.innerHTML = `<div class="sheet su-sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}${html}
      ${buttons.map((b, i) => `<button type="button" data-b="${i}"${b.id ? ` id="${b.id}"` : ''} class="${b.main ? 'su-next' : b.danger ? 'btn-text-danger' : b.quiet ? 'su-quiet' : 'su-second'}">${esc(b.label)}</button>`).join('')}</div>`;
    el.classList.add('open');
    el.querySelectorAll('[data-b]').forEach(b => b.addEventListener('click', () => { const it = buttons[Number(b.dataset.b)]; if (!it.stay) closeSheet(); it.run?.(); }));
    const off = () => { closeSheet(); cancel?.(); from?.focus?.({ preventScroll: true }); };
    el.onclick = e => { if (e.target === el) off(); };
    el.onkeydown = e => { if (e.key === 'Escape') off(); };
    wire?.(el);
    if (!el.contains(document.activeElement)) (el.querySelector('input, select') ?? el.querySelector('[data-b]'))?.focus({ preventScroll: true });
  }
  let old;
  const toast = text => { old?.remove(); const t = old = Object.assign(document.createElement('div'), { className: 'app-toast', textContent: text }); t.setAttribute('role', 'status'); document.body.append(t); setTimeout(() => t.remove(), 2600); };
  const nowhere = () => sheet({ title: 'A course that isn’t listed', text: 'Ask for it in the Leaderboard app, under Courses. It is usually ready in 5 to 15 minutes, and then it shows here too.', buttons: [{ label: 'OK', main: true }] });
  const qr = async url => (await load('qr')).default.toSVG(url, { errorCorrectionLevel: 'M', margin: 1, width: 190, color: { dark: '#061a38', light: '#ffffff' } });
  // Scores go in on a phone, or on the app's own page on this computer
  async function scoreElsewhere(rec) {
    const url = `${SITE}t/${rec.code}`, pic = await qr(url).catch(() => '');
    sheet({ title: 'Scores go in on a phone', text: `Scan this with the phone that will score, or open Leaderboard and join with the code ${rec.code}.`, html: `<div style="display:grid;place-items:center;margin:14px 0">${pic}</div>`, buttons: [{ label: 'Open the scoring page on this computer', run: () => window.open(url, '_blank', 'noopener') }, { label: 'Done', main: true }] });
  }

  // ── What the pages need from an app ────────────────────────────
  const C = host.club(), index = s => { const t = String(s ?? '').trim().replace(',', '.'); if (!t) return null; const plus = t.startsWith('+'), n = parseFloat(plus ? t.slice(1) : t); return Number.isNaN(n) || n > 54 || n < -10 ? null : plus ? -Math.abs(n) : n; };
  const art = async ver => { if (!ver) return null; try { const b = await (await plainFetch(`${WORKER}/courses/logo/${ver}`)).blob(); return await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b); }); } catch { return null; } };
  const [crest, sponsorArt] = await Promise.all([art(C.crest), art(C.sponsorArt)]);
  // The team colour nearest to the club's own. The boards are drawn for these, and white can be read on all of them
  const teamColour = C.colour && COLOURS.map(([, x]) => ({ x, far: hex(x.slice(1)).reduce((n, v, i) => n + (v - hex(C.colour.slice(1))[i]) ** 2, 0) })).sort((a, b) => a.far - b.far)[0].x;
  const putDraft = r => { try { setDrafts({ ...drafts(), [r.code]: r }); } catch { toast('This browser is short of space, so finish setting up now.'); } };
  const store = {
    getAll: async () => [...recs.values(), ...Object.values(drafts())], get: async code => recs.get(code) ?? drafts()[code] ?? null,
    put: async r => { if (r.draft) putDraft(r); else recs.set(r.code, r); }, delete: async code => { recs.delete(code); const d = drafts(); if (code in d) { delete d[code]; setDrafts(d); } },
  };
  const flow = createTournaments({
    courses: () => courses, friends: () => friends, me: () => null, homeCourse: () => mine[0] ?? null, lastTee: () => 0, saveGuest: async () => {}, recents: () => ({ courses: mine.map(c => c.id), games: [], size: 4 }),
    fmtIndex: n => (n == null || Number.isNaN(Number(n)) ? '--' : Number(n) < 0 ? `+${Math.abs(n).toFixed(1)}` : Number(n).toFixed(1)), parseIndex: index,
    nameMatches: (name, q) => { const low = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' '), w = low(name).split(' '), f = low(q); return !f || w.some((_, i) => w.slice(i).join(' ').startsWith(f)); },
    addCourse: nowhere, requestCourse: nowhere, provisional: () => false, badge: '', checkFirst: (_, use) => use(), courseList, teeOf: c => teeOfCard(courses, c, c.tee.name),
    showScreen: id => document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id)), showNav: () => {}, goHome: () => host.list(), homeOn: () => false,
    sheet, closeSheet, store, logo: { get: async () => (crest ? { data: crest } : null), set: async () => {}, delete: async () => {} },
    team: { get: () => club('/teams'), set: v => club('/teams', 'PUT', { teams: v.teams }).catch(e => { toast(e.message); throw e; }) },
    membersList: () => ['Name,Handicap Index,CDH', ...friends.filter(m => m.hcp != null).map(m => [m.name, m.hcp < 0 ? `+${-m.hcp}` : m.hcp, m.cdh ?? ''].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))].join('\n'),
    club: () => ({ colour: teamColour, sponsor: C.sponsor, sponsorArt, ...(C.kind === 'society' ? { name: C.name, crest } : {}) }),   // a golf club's name and crest come from its course
    allowed: k => { const a = host.access(); return !a || !a.on || a.may.includes(k); },   // a society's own access. The server refuses the rest
    workerUrl: WORKER, siteUrl: SITE, qr, scan: () => {}, toast, showCopy: (title, copy) => sheet({ title, html: `<label class="su-field"><input type="text" readonly value="${esc(copy)}" aria-label="${esc(title)}"></label>`, wire: el => el.querySelector('input').select(), buttons: [{ label: 'Done', main: true }] }),
    changed: () => {}, account: async () => null, friendsChanged: () => {}, round: () => null, startRound: async () => null, openRound: async () => false, endRound: () => false, adoptHoles: async () => false, editHoleOf: () => {}, tryHole: async () => null, lostScoring: () => {}, toScoring: () => {},
    older: { open: () => {}, find: async () => false }, hub: () => { keepDraft(); host.list(); }, scoreElsewhere,
  });
  // The setup being worked on, kept with the others so the list of competitions can show it
  const keepDraft = () => { try { flow.place(); } catch { /* nothing open */ } const d = readDraft(); if (d?.id && (d.name || d.step > 1)) putDraft({ code: `draft-${d.id}`, v: 2, draft: d, name: d.name, editedAt: Date.now() }); };
  window.keepDraft = keepDraft;

  const each = async (items, run) => { const todo = [...items]; await Promise.all([1, 2, 3, 4, 5].map(async () => { for (let x = todo.shift(); x; x = todo.shift()) await run(x).catch(() => {}); })); };
  const getLeague = async code => { if (recs.has(code)) return; const x = await club(`/t/${code}`); if (x.league) recs.set(code, { code, v: 2, secret: can ? 'club' : null, got: {}, league: x.league, marks: x.marks ?? {}, name: x.league.name, seenAt: Date.now() }); };
  const getMatches = () => each(matches.filter(c => !recs.get(c.code)?.live).slice(0, 40), async c => { const live = await club(`/t/${c.code}`), r = recs.get(c.code); if (live.t && r) { r.live = live; r.seenAt = Date.now(); r.squads = !!live.t.cup?.min; } });
  await each(leagues.filter(c => c.status === 'open'), c => getLeague(c.code));

  window.openPage = async ([what, id]) => {
    closeSheet(); keepDraft();
    try {
      if (what === 'new') flow.choose();
      else if (what === 'teams') await flow.back({ at: 'team' });
      else if (what === 'draft') { const d = drafts()[id]; if (!d) { host.list(); return; } saveDraft(d.draft); await flow.back({ at: 'draft' }); }
      else if (what === 'leagues' || what === 'league') { await Promise.all([each(leagues, c => getLeague(c.code)), getMatches()]); if (what === 'leagues' || !await flow.back({ at: 'league', code: id })) await flow.back({ at: 'leagues' }); }
      else if (what === 'open') flow.open(id);
      else host.list();
    } catch (e) { console.error(e); $('wait').hidden = false; $('wait').textContent = e.message; return; }
    $('wait').hidden = true;
  };
  await window.openPage(host.want());
}
// "Friends" are the club's members here. Only the pages' own words change, never anything typed by a person.
const WORDS = { 'Add friends': 'Add members', Friends: 'Members', 'No friends yet': 'No members yet', 'Search friends': 'Search members', 'Add a friend to continue': 'Add a member to continue', 'Nobody yet. Add friends, or send your team’s invite.': 'Nobody yet. Add members, or send the team’s invite.' };
new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n => {
  if (n.nodeType !== 1) return;
  for (const el of [n, ...n.querySelectorAll('button, b, p, small, input')]) { if (el.placeholder && WORDS[el.placeholder]) { el.placeholder = WORDS[el.placeholder]; el.setAttribute('aria-label', el.placeholder); } else if (!el.children.length && WORDS[el.textContent]) el.textContent = WORDS[el.textContent]; }
}))).observe(document.body, { childList: true, subtree: true });
start().catch(e => { console.error(e); $('wait').textContent = `This could not be opened. ${e.message}`; });
