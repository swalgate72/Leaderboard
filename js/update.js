// ================================================================
// LEADERBOARD — js/update.js
// Keeps every phone on the newest build. There is no Later button.
//
// 1. Look:  /version.json at launch, on coming back to the app, on reconnecting and every hour.
// 2. Fetch: the new service worker downloads the whole new build in the background. Nothing is
//           shown, and with no signal the app simply carries on and tries again later.
// 3. Apply: once it is all on the phone, at the next safe moment, "Updating app…" covers the
//           screen, the new worker takes over and the page reloads once.
//
// Safe means: a screen app.js can bring back (canLeave), nothing open over it, nobody typing and
// nothing typed but not saved. A build is only ever reloaded for twice, and the second time its
// files are fetched again first. After that a Refresh bar is shown. Profiles and rounds are never touched.
// ================================================================

const HOUR = 3600000, RETRY = 120000, SHOWN_FOR = 1200;

const wait = ms => new Promise(r => setTimeout(r, ms));

async function get(url, ms = 10000) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), ms);
  try {
    const res = await fetch(`${url}${url.includes('?') ? '&' : '?'}_=${Date.now()}`, { cache: 'no-store', signal: stop.signal });
    return { ok: res.ok, text: await res.text() };
  } finally { clearTimeout(timer); }
}

// Ask a service worker something. null if it doesn't answer (workers from before this file don't).
function ask(worker, msg, ms = 1500) {
  return new Promise(done => {
    if (!worker) { done(null); return; }
    const line = new MessageChannel(), timer = setTimeout(() => done(null), ms);
    line.port1.onmessage = e => { clearTimeout(timer); done(e.data); };
    try { worker.postMessage(msg, [line.port2]); } catch { clearTimeout(timer); done(null); }
  });
}

// ── Is anything in the way? ─────────────────────────────────────────
// Whatever is drawn over the middle of the screen counts, so a new pop-up needs no entry here.
// The first-visit page is a page of its own, not a pop-up.
export function covered(doc = document) {
  const x = window.innerWidth / 2, screen = doc.querySelector('.screen.active');
  return [0.35, 0.5, 0.65].some(part => {
    let el = doc.elementFromPoint(x, window.innerHeight * part);
    if (!el) return true;
    for (; el && el !== doc.body; el = el.parentElement) {
      if (el === screen || el.classList.contains('no-profile-modal')) return false;
      if (getComputedStyle(el).position === 'fixed') return true;
    }
    return false;
  });
}

const NOT_TEXT = ['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file', 'color'];
const isText = el => el?.isContentEditable || el?.tagName === 'TEXTAREA' || (el?.tagName === 'INPUT' && !NOT_TEXT.includes(el.type));
const valueOf = el => (['checkbox', 'radio'].includes(el.type) ? String(el.checked) : el.value);

/**
 * app.build      the build now running
 * app.canLeave() true if the screen showing can be brought back after a reload
 * app.barHere()  true on pages where the Refresh bar hides nothing that matters
 * app.kept(el)   true for a field that is put back after a reload
 * app.leave()    save everything needed to come back; resolves false if that failed
 * The admin app (admin-app.js) is a second app on the same site, so it also gives its own words, tries, page, script and registration.
 */
const PLAYER_APP = {
  triesKey: 'lb-update-tries', page: '/index.html', script: '/js/app.js',
  registration: () => navigator.serviceWorker?.getRegistration(),
  words: { title: 'Updating app', text: 'Your scores are safe. This takes a moment.', failed: 'The app couldn’t finish updating. Your scores are safe.' },
};
export function createUpdater(given) {
  const app = { ...PLAYER_APP, ...given }, TRIES = app.triesKey;
  let target = null;      // the newer build, once one is known
  let ready = false;      // it is fully on this phone
  let bad = 0;            // downloads the server refused (files missing), not lost signal
  let looking = null, applying = false, checkedAt = 0, retry = null, lastTouch = 0, brokenBuild = null;
  const was = new WeakMap(), touched = new Set();

  const tries = () => { try { const t = JSON.parse(localStorage.getItem(TRIES)); return t?.build === target ? t.n : 0; } catch { return 0; } };
  const setTries = n => { try { n ? localStorage.setItem(TRIES, JSON.stringify({ build: target, n })) : localStorage.removeItem(TRIES); } catch {} };
  const registration = async () => { try { return await app.registration(); } catch { return null; } };

  // ── Watching for unsaved typing ──────────────────────────────────
  document.addEventListener('focusin', e => { if ('value' in e.target && !was.has(e.target)) was.set(e.target, valueOf(e.target)); }, true);
  const typed = e => { if (e.target instanceof Element && 'value' in e.target && e.target.type !== 'search' && !app.kept(e.target)) touched.add(e.target); };
  document.addEventListener('input', typed, true);
  document.addEventListener('change', typed, true);
  ['pointerdown', 'keydown', 'touchmove'].forEach(ev => document.addEventListener(ev, () => { lastTouch = Date.now(); }, { capture: true, passive: true }));

  function unsaved() {
    if (isText(document.activeElement)) return true;
    for (const el of touched) {
      if (!el.isConnected) touched.delete(el);
      else if (el.getClientRects().length && was.get(el) !== valueOf(el)) return true;
    }
    return false;
  }
  // "Saving…", "Starting…": a button switched off while its work is done
  const working = () => [...document.querySelectorAll('button:disabled')].some(b => /…$/.test(b.textContent.trim()) && b.getClientRects().length);
  const safe = () => !document.hidden && app.canLeave() && !unsaved() && !working() && !covered();

  // ── 1. Look ──────────────────────────────────────────────────────
  function check() { return looking ??= look().finally(() => { looking = null; }); }
  async function look() {
    if (applying) return;
    checkedAt = Date.now();
    let build = null;
    try { const v = await get('/version.json'); build = v.ok ? JSON.parse(v.text).build : null; } catch {}
    if (!build) { if (target && !ready) later(); return; }
    if (build === app.build) { target = null; ready = false; bad = 0; bar(false); try { localStorage.removeItem(TRIES); } catch {} return; }
    if (build !== target) { target = build; ready = false; bad = 0; }
    await fetchBuild();
  }
  function later(ms = RETRY) { clearTimeout(retry); retry = setTimeout(check, ms); }

  // ── 2. Fetch ─────────────────────────────────────────────────────
  async function fetchBuild() {
    const got = await download();
    if (got === 'ready') { ready = true; bad = 0; setTimeout(tick, 0); return; }
    ready = false;
    if (got === 'broken') { bad++; later(bad < 2 ? 5000 : HOUR); } else later();
    tick();
  }
  // 'ready', 'later' (no signal, or not there yet) or 'broken' (the server says files are missing)
  async function download() {
    const reg = await registration();
    if (!reg) return downloadPlain();
    if (await hasBuild(reg)) return 'ready';
    brokenBuild = null;
    try { await reg.update(); } catch { return 'later'; }
    const w = reg.installing;
    if (w) await new Promise(done => {
      const over = () => { if (w.state !== 'installing') done(); };
      w.addEventListener('statechange', over); over(); setTimeout(done, HOUR / 20);
    });
    if (await hasBuild(reg)) return 'ready';
    await wait(300);   // the worker's own word on why it failed may still be on its way
    return brokenBuild === target ? 'broken' : 'later';
  }
  const isTarget = async w => !!w && await ask(w, { type: 'BUILD' }) === target;
  const hasBuild = async reg => await isTarget(reg.waiting) || await isTarget(reg.active);
  // No service worker here (some private windows): the reload itself fetches the new build
  async function downloadPlain() {
    try {
      const page = await get(app.page);
      if (!page.ok || !page.text.includes(`${app.script}?v=${target}`)) return 'later';
      return (await get(`${app.script}?v=${target}`, 60000)).ok ? 'ready' : 'broken';
    } catch { return 'later'; }
  }

  // ── 3. Apply ─────────────────────────────────────────────────────
  // moment = true just after a hole is saved or a screen opens. Otherwise wait for a quiet second.
  function tick(moment = false) {
    if (applying || !target) return;
    const stuck = ready ? tries() >= 2 : bad >= 2;
    bar(stuck && !document.hidden && app.barHere() && !covered());
    if (!ready || stuck || !safe() || (moment !== true && Date.now() - lastTouch < 1000)) return;
    apply();
  }
  async function apply() {
    applying = true;
    let left = false;
    try { left = await app.leave(); } catch (e) { console.warn('[update] not saved, waiting', e); }
    if (!left || !safe()) { applying = false; return; }
    const n = tries() + 1, cover = showCover(), shown = wait(SHOWN_FOR);
    setTries(n);
    let done = false;
    try { done = await takeOver(n > 1); } catch (e) { console.warn('[update]', e); }
    await shown;
    if (done) { window.location.reload(); return; }
    cover.remove(); applying = false; tick();
  }
  async function takeOver(again) {
    const reg = await registration();
    if (!reg) return true;
    // The new worker answers once it is in charge, or once the old build's files are gone (takeOver in sw2.js).
    // Either way the reload brings the new build.
    if (await isTarget(reg.waiting)) {
      if (await ask(reg.waiting, { type: 'SKIP_WAITING' }, 15000) !== true) return false;
      for (let i = 0; i < 20 && reg.active?.state === 'activating'; i++) await wait(250);
      return true;
    }
    if (!await isTarget(reg.active)) return false;
    // The last reload still showed the old build: fetch the app's files again, keeping the old copy until all are here
    if (again) await ask(reg.active, { type: 'REFILL' }, 60000);
    return true;
  }

  function showCover() {
    const el = document.createElement('div');
    el.className = 'up-cover'; el.tabIndex = -1;
    el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', app.words.title);
    el.innerHTML = `<div class="up-box"><i class="up-spin" aria-hidden="true"></i><b>${app.words.title}…</b><span>${app.words.text}</span></div>`;
    ['keydown', 'click', 'touchmove'].forEach(ev => el.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); }, { passive: false }));
    document.body.appendChild(el);
    el.focus({ preventScroll: true });
    return el;
  }

  // Only after an update has failed twice. The app underneath still works.
  function bar(on) {
    let el = document.getElementById('update-bar');
    if (!on) { if (el && !el.dataset.busy) el.remove(); return; }
    if (el) return;
    el = Object.assign(document.createElement('div'), { id: 'update-bar', className: 'up-bar', innerHTML: `<span>${app.words.failed}</span><button type="button">Refresh</button>` });
    el.setAttribute('role', 'status');
    const btn = el.querySelector('button');
    btn.addEventListener('click', async () => {
      el.dataset.busy = '1'; btn.disabled = true; btn.textContent = 'Trying…';
      if (ready) setTries(1); else bad = 1;   // one more go, and the bar returns if that fails too
      await check().catch(() => {});
      el.remove(); tick(true);
    });
    document.body.appendChild(el);
  }

  // ── When to look, and when to try ────────────────────────────────
  const lookSoon = gap => { if (!document.hidden && Date.now() - checkedAt > gap) check(); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { lookSoon(15000); tick(); } });
  window.addEventListener('online', () => lookSoon(2000));
  setInterval(() => lookSoon(HOUR - 5000), HOUR);
  setInterval(() => { if (target) tick(); }, 1000);
  navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.type === 'UPDATE_BROKEN') brokenBuild = e.data.build; });
  // Another tab moved to the new build
  navigator.serviceWorker?.addEventListener('controllerchange', () => { if (!applying) check(); });

  return {
    check,
    moment: () => { if (target) setTimeout(() => tick(true), 350); },
    screenChanged: () => { touched.clear(); if (target) setTimeout(() => tick(true), 350); },
  };
}
