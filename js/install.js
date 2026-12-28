// ================================================================
// LEADERBOARD — js/install.js
// Asks people who came from a shared link to add Leaderboard to their Home Screen.
//
// Android and desktop Chrome, Edge: the browser gives us its install prompt, so there is a real button.
//   Asked on Home, once the player is made and the invite has been used.
// iPhone and iPad: there is no install prompt, only Share, Add to Home Screen. The installed app also
//   starts EMPTY (its storage is separate from Safari's), so they are asked BEFORE making a player.
//   Someone who already has a player here can take it across with a one-time code.
// Browsers inside other apps (WhatsApp, Instagram): can't install, and forget the player, so they are
//   told to open the link in Safari or Chrome first.
//
// "Not now" is remembered on this phone only: 30 days between cards, three cards at most, ever.
// ================================================================

const KEY = 'lb-install-card';   // { arrived, signed, shows, at }
const DAY = 864e5, SNOOZE = 30 * DAY, MAX_SHOWS = 3, ARRIVAL_LASTS = 7 * DAY;

const IN_APP = /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|\bLine\/|MicroMessenger|Snapchat|TikTok|musical_ly|BytedanceWebview|Twitter|LinkedInApp|Pinterest|Telegram|\bGSA\//i;

/** What this browser can do. Pure, so tests/install.test.mjs can check it. */
export function browserKind({ ua = '', platform = '', touch = 0, standalone = false } = {}) {
  const iPhone = /iPhone|iPod/.test(ua), iPad = /iPad/.test(ua) || (platform === 'MacIntel' && touch > 1);
  const ios = iPhone || iPad, android = /Android/.test(ua);
  if (standalone) return { kind: 'installed', ios, android };
  // An iPhone browser built into another app leaves out "Safari/"; an Android one says "; wv)"
  const inApp = (ios || android) && (IN_APP.test(ua) || (ios && !/Safari\//.test(ua)) || (android && /; wv\)/.test(ua)));
  const safari = ios && !inApp && !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|YaBrowser|Brave/.test(ua);
  return {
    kind: inApp ? 'in-app' : ios ? 'ios' : android ? 'android' : 'desktop',
    ios, android, iPad, safari,
    // iOS 26 moved Share behind the three dots
    dots: safari && !iPad && Number(ua.match(/Version\/(\d+)/)?.[1] ?? 0) >= 26,
    mac: /Macintosh/.test(ua) && !ios && !/Chrome|Firefox/.test(ua),
  };
}

/** A card may be shown: fewer than three so far, and none in the last 30 days. */
export const mayAsk = (s, now = Date.now()) => (s?.shows ?? 0) < MAX_SHOWS && now - (s?.at ?? 0) >= SNOOZE;

/** The page was opened from a friend, tournament, course or shared round link. */
export function isShareLink({ pathname = '/', search = '' }) {
  const q = new URLSearchParams(search);
  return /^\/[ft]\//.test(pathname) || ['f', 't', 'from', 'join', 'qr', 'via'].some(k => q.has(k));
}

const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
const write = s => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} };

const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const SHARE = svg('<path d="M12 15V3M8 6.5 12 2.8l4 3.7M8 10H6.5A1.5 1.5 0 0 0 5 11.5v8A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-8a1.5 1.5 0 0 0-1.5-1.5H16"/>');
const PLUS = svg('<rect x="3.5" y="3.5" width="17" height="17" rx="4.5"/><path d="M12 8v8M8 12h8"/>');
const DOTS = svg('<path d="M5.5 12h.01M12 12h.01M18.5 12h.01" stroke-width="3.4"/>');
const TICK = svg('<path d="m5 12.5 4.5 4.5L19 7.5"/>');
const ARROW = svg('<path d="M12 4v15M6 13.5l6 6 6-6" stroke-width="3"/>');

// app: { logo(size), esc, me() → has a player, invite() → { code, link } or null, busy() → invite still being used,
//        copy(text) → shown or copied, moveCode() → { code, expiresAt }, useInvite(text) → problem or '' }
export function createInstall(app) {
  const standalone = () => window.navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true;
  const here = () => browserKind({ ua: navigator.userAgent, platform: navigator.platform, touch: navigator.maxTouchPoints, standalone: standalone() });
  let offer = null;      // the browser's own install prompt, usable once
  let state = read(), timer = null, el = null, before = null;
  const save = change => { state = { ...read(), ...change }; write(state); };

  if (isShareLink(window.location)) {
    save({ arrived: Date.now() });
    const q = new URLSearchParams(window.location.search);
    if (q.has('via')) { q.delete('via'); history.replaceState(null, '', window.location.pathname + (String(q) ? `?${q}` : '') + window.location.hash); }
  }
  const arrived = () => Date.now() - (state.arrived ?? 0) < ARRIVAL_LASTS;

  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); offer = e; entry(); atHome(); });
  window.addEventListener('appinstalled', () => { offer = null; entry(); if (el?.classList.contains('open')) done(); });

  // ── The card ─────────────────────────────────────────────────────
  function open(body, wire, { point = '' } = {}) {
    if (!el) {
      el = Object.assign(document.createElement('div'), { id: 'modal-install', className: 'modal-overlay cb-modal in-card' });
      el.addEventListener('click', e => { if (e.target === el || e.target.closest('[data-in=close]')) close(); });
      el.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
      document.body.appendChild(el);
    }
    if (!el.classList.contains('open')) before = document.activeElement;
    el.innerHTML = `<div class="in-box" role="dialog" aria-modal="true" aria-labelledby="in-title" tabindex="-1">${body}</div>${point ? `<i class="in-point is-${point}" aria-hidden="true">${ARROW}</i>` : ''}`;
    el.classList.toggle('has-point', !!point);
    el.classList.add('open');
    wire?.(sel => el.querySelector(sel));
    el.firstElementChild.focus({ preventScroll: true });
  }
  function close() { el?.classList.remove('open'); before?.focus?.({ preventScroll: true }); before = null; }

  const head = (title, sub) => `<div class="in-head on-dark"><span class="in-logo">${app.logo(44)}</span><span class="in-word">LEADERBOARD</span></div>
    <h2 id="in-title">${title}</h2>${sub ? `<p>${sub}</p>` : ''}`;
  const TITLE = 'Add Leaderboard to your Home Screen', SUB = 'One tap to open, works on the course, keeps your rounds safe.';
  const step = (n, text, icons = '') => `<li><b>${n}</b><span>${text}</span>${icons && `<i>${icons}</i>`}</li>`;
  const later = '<button type="button" class="su-quiet" data-in="close">Not now</button>';
  const copyButton = (btn, text, label) => btn?.addEventListener('click', async () => {
    if (await app.copy(text())) { btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = label; }, 2000); }
  });
  const pageLink = () => app.invite()?.link ?? 'https://ldrbd.app/';

  function showInstall() {
    open(`${head(TITLE, SUB)}<button type="button" class="su-next" data-in="go">Install Leaderboard</button>${later}`, $ => {
      $('[data-in=go]').addEventListener('click', async e => {
        const prompt = offer;
        if (!prompt) { close(); return; }
        offer = null; e.currentTarget.disabled = true;
        let choice = null;
        try { await prompt.prompt(); choice = await prompt.userChoice; } catch (err) { console.warn('[install]', err); }
        entry();
        if (choice?.outcome === 'accepted') done(); else close();
      });
    });
  }
  function done() {
    open(`${head('Leaderboard is on its way', 'It will be with your other apps in a moment. Open it from its icon and you’ll already be signed in.')}
      <div class="in-ok">${TICK}</div><button type="button" class="su-next" data-in="close">Done</button>`);
  }

  function showIos(at) {
    const invite = app.invite(), me = app.me();
    const first = at.dots ? step(1, 'Tap <strong>•••</strong> beside the address bar, then <strong>Share</strong>', DOTS + SHARE)
      : step(1, `Tap <strong>Share</strong>${at.safari ? (at.iPad ? ' at the top of Safari' : ' at the bottom of Safari') : ' in your browser’s bar or menu'}`, SHARE);
    open(`${head(TITLE, SUB)}
      <ol class="in-steps">${first}${step(2, 'Scroll to <strong>Add to Home Screen</strong>', PLUS)}${step(3, 'Tap <strong>Add</strong>', TICK)}</ol>
      ${me ? `<div class="tint-card"><b>Bring your player with you</b><p>The new app starts empty. Get a code here, then open the app, tap <strong>Log in</strong> and enter it.</p>
          <div data-in="codebox" hidden><div class="rc-code" data-in="code"></div></div><p role="status" data-in="say"></p>
          <button type="button" class="btn btn-outline btn-full" data-in="move">Get my code</button></div>`
        : `<div class="tint-card"><b>Then create your player in the app</b><p>Not here: a player made in this browser won’t appear in the app.${invite ? ` In the app, tap <strong>I have an invite</strong> and enter <strong class="in-code">${app.esc(invite.code)}</strong>.` : ''}</p>
          ${invite ? '<button type="button" class="btn btn-outline btn-full" data-in="copy">Copy my invite</button>' : ''}</div>`}
      <p class="in-small">No Add to Home Screen in the list? <button type="button" data-in="link">Copy the link</button> and open it in Safari.${me || !invite ? '' : ' Already have the app? Open it and scan or enter the code there.'}</p>
      ${later}`, $ => {
      copyButton($('[data-in=copy]'), () => pageLink(), 'Copy my invite');
      copyButton($('[data-in=link]'), () => pageLink(), 'Copy the link');
      const move = $('[data-in=move]'), say = $('[data-in=say]');
      move?.addEventListener('click', async () => {
        if (move.dataset.code) { if (await app.copy(move.dataset.code)) move.textContent = 'Copied'; return; }
        move.disabled = true; say.textContent = 'Backing up your player…';
        try {
          const d = await app.moveCode();
          $('[data-in=code]').textContent = d.code; $('[data-in=codebox]').hidden = false;
          say.textContent = `Works once, for ${Math.max(1, Math.round((Date.parse(d.expiresAt) - Date.now()) / 60000))} minutes.`;
          move.dataset.code = d.code; move.textContent = 'Copy code';
          setTimeout(() => { if (move.isConnected) { delete move.dataset.code; move.textContent = 'Get a new code'; $('[data-in=codebox]').hidden = true; say.textContent = 'That code has expired.'; } }, Math.max(0, Date.parse(d.expiresAt) - Date.now()));
        } catch (e) { say.textContent = e.message || 'Couldn’t connect. Check your signal and try again.'; }
        move.disabled = false;
      });
    }, { point: at.safari && !at.iPad ? (at.dots ? 'right' : 'middle') : '' });
  }

  function showInApp(at) {
    const browser = at.ios ? 'Safari' : 'Chrome', link = pageLink();
    open(`${head(`Open in ${browser} first`, `You’re inside another app’s browser. Leaderboard can’t be added to your Home Screen from here${app.me() ? '' : ', and a player made here could be lost'}.`)}
      <ol class="in-steps">${step(1, 'Copy the link below')}${step(2, `Open <strong>${browser}</strong> and paste it into the address bar`)}</ol>
      <div class="in-link">${app.esc(link)}</div>
      <button type="button" class="su-next" data-in="copy">Copy link</button>${later}`, $ => copyButton($('[data-in=copy]'), () => link, 'Copy link'));
  }

  function showMenuHelp(at) {
    const how = at.android ? 'Open your browser’s menu (<strong>⋮</strong>), then tap <strong>Add to Home screen</strong> or <strong>Install app</strong>.'
      : at.mac ? 'In Safari’s menu bar, choose <strong>File</strong>, then <strong>Add to Dock</strong>.'
      : 'Open your browser’s menu and look for <strong>Install</strong> or <strong>Apps</strong>. If it isn’t there, open ldrbd.app in Chrome or Edge.';
    open(`${head(TITLE, how)}<p class="in-small">Already added it? Open Leaderboard from its icon.</p><button type="button" class="su-next" data-in="close">Done</button>`);
  }

  function show() {
    const at = here();
    if (at.kind === 'installed') return;
    if (at.kind === 'in-app') showInApp(at); else if (at.ios) showIos(at); else if (offer) showInstall(); else showMenuHelp(at);
  }
  const ask = () => { save({ shows: (read().shows ?? 0) + 1, at: Date.now() }); show(); };

  // ── When to ask ──────────────────────────────────────────────────
  // First-visit page, no player yet: only where a player made here would not reach the app
  function atSignup() {
    const at = here();
    if ((at.kind === 'in-app' || at.kind === 'ios') && arrived() && mayAsk(read()) && !app.me() && !el?.classList.contains('open')) ask();
  }
  // Nothing may be open over Home, and the invite must have been used
  const quiet = () => !!document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2)?.closest('#screen-home') && !document.hidden && !app.busy();
  function due() {
    const at = here();
    return !!read().signed && app.me() && mayAsk(read()) && at.kind !== 'installed' && (!!offer || at.ios || at.kind === 'in-app');
  }
  function atHome() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      // Off Home, or no install prompt yet: showHome() and beforeinstallprompt both start this again
      if (!due() || !document.getElementById('screen-home')?.classList.contains('active')) return;
      if (quiet()) ask(); else atHome();
    }, 1800);
  }
  function signedUp() { if (arrived()) save({ signed: true, arrived: 0 }); }

  // ── "I have an invite" on the first page of the installed app ────
  function enterInvite() {
    open(`${head('Enter your invite', 'Paste the link you were sent, or type its 6-character code.')}
      <label class="su-field"><input type="text" data-in="invite" aria-label="Invite link or code" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" maxlength="200"></label>
      <p class="su-err" role="alert"></p><button type="button" class="su-next" data-in="use">Continue</button><button type="button" class="su-quiet" data-in="close">Cancel</button>`, $ => {
      const input = $('[data-in=invite]'), btn = $('[data-in=use]'), err = $('.su-err');
      const use = async () => {
        btn.disabled = true; err.textContent = '';
        const problem = await app.useInvite(input.value);
        btn.disabled = false;
        if (problem) err.textContent = problem; else close();
      };
      btn.addEventListener('click', use);
      input.addEventListener('keydown', e => { if (e.key === 'Enter') use(); });
      setTimeout(() => input.focus(), 50);
    });
  }

  function entry() {
    const b = document.getElementById('btn-install-app');
    if (b) b.hidden = here().kind === 'installed';
  }
  document.getElementById('btn-install-app')?.addEventListener('click', show);
  document.getElementById('btn-np-invite')?.addEventListener('click', enterInvite);
  entry();

  return { atSignup, atHome, due, signedUp, entry };
}
