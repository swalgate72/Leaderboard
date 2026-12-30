// ================================================================
// LEADERBOARD — js/live.js
// Keeps the tournament on screen up to date. The server says within about a second when something has changed (see
// Live updates in cloudflare-worker.js), over one connection that is only open while a live page is showing.
//
//   push   the connection is open and heard from
//   poll   it does not get through here, so the server is asked every few seconds. The connection is tried again each minute.
//   slow   the server has not been updated and can't say what is new, so the whole tournament is fetched now and then
//   lost   nothing is getting through
//
// js/tournament.js says which tournament is on screen (want) and what to do with news. Rules and words are pure functions,
// tested in tests/live.test.mjs.
// ================================================================

const POLL = 4000, SLOW = 15000, MOST = 60000;
const QUIET = 11000;        // the server says something every few seconds, so silence this long is a dead connection
const TOO_OLD = 12 * 3600e3;

/** How long to wait before asking again after a number of failures in a row. */
export const waitFor = (fails, every = POLL) => Math.min(MOST, every * 2 ** Math.min(fails, 6));

/** "Updated just now", for how long ago the board last heard something new. */
export function agoText(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s < 5 ? 'just now' : s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : `${Math.floor(s / 3600)}h ago`;
}
export const liveText = (state, at, now = Date.now()) => `${{ push: 'Live. ', lost: 'Reconnecting. ', off: 'Offline. ' }[state] ?? ''}Updated ${agoText(now - at)}`;

/** The scores a phone holds with the changed cards put in. Never changes what it was given. */
export function withCards(scores, cards) {
  const out = { ...scores };
  Object.entries(cards).forEach(([n, byGroup]) => { out[n] = { ...out[n], ...byGroup }; });
  return out;
}

/**
 * T: { want() → code or null, rec(code), url(path), full(code) → fetches everything, cards(code, news), changed() }
 */
export function createLive(T) {
  let on = null;   // { code, state, es, timer, watch, fails, tries, busy, due }
  const set = (me, state) => { if (me.state !== state) { me.state = state; T.changed(); } };
  const later = (me, ms, go) => { clearTimeout(me.timer); me.timer = setTimeout(() => { if (on === me) go(me); }, ms); };
  function stop() {
    if (!on) return;
    on.es?.close(); clearTimeout(on.timer); clearTimeout(on.watch);
    on = null; T.changed();
  }
  /** Is what is on screen still what is being followed? Called whenever that may have changed. */
  function check() {
    const code = T.want();
    if (on?.code === code || (!on && !code)) return;
    stop();
    if (!code) return;
    const me = on = { code, state: 'start', fails: 0, tries: 0, triedAt: 0, due: 0 };
    begin(me);
  }
  // The server's list of changes only goes back so far, so anything older starts from a fresh copy
  async function begin(me) {
    const rec = T.rec(me.code);
    if (rec?.rev == null || Date.now() - rec.seenAt > TOO_OLD) {
      try { await T.full(me.code); me.fails = 0; } catch { if (on === me) { set(me, 'lost'); later(me, waitFor(me.fails++, 2000), begin); } return; }
      if (on !== me) return;
      if (T.rec(me.code)?.rev == null) { set(me, 'slow'); later(me, SLOW, begin); return; }
    }
    open(me);
  }
  const revOf = me => T.rec(me.code)?.rev ?? 0;
  function open(me) {
    me.es?.close(); me.triedAt = Date.now();
    if (typeof EventSource === 'undefined') { ask(me); return; }
    const es = me.es = new EventSource(T.url(`/${me.code}/live?rev=${revOf(me)}`)), mine = () => on === me && me.es === es;
    const heard = () => { clearTimeout(me.watch); me.watch = setTimeout(() => mine() && failed(me), QUIET); };
    clearTimeout(me.watch); me.watch = setTimeout(() => mine() && failed(me), 6000);
    es.addEventListener('hello', () => { if (mine()) { me.tries = me.fails = 0; clearTimeout(me.timer); heard(); set(me, 'push'); } });
    es.addEventListener('tick', () => mine() && heard());
    es.addEventListener('news', e => { if (!mine()) return; heard(); let news; try { news = JSON.parse(e.data); } catch { return; } take(me, news); });
    es.addEventListener('again', () => mine() && open(me));   // from the last change this phone has, so nothing falls between
    es.onerror = () => mine() && failed(me);
  }
  // Tried again at once the first time, as one lost connection says little. After that, ask instead.
  function failed(me) {
    me.es?.close(); me.es = null; clearTimeout(me.watch);
    if (me.tries++ < 1) { later(me, 400, open); return; }
    ask(me);
  }
  async function ask(me) {
    try {
      const r = await fetch(T.url(`/${me.code}/live?rev=${revOf(me)}&once=1`), { cache: 'no-store', signal: AbortSignal.timeout?.(8000) });
      if (!r.ok) throw new Error(r.status);
      const news = await r.json();
      if (on !== me) return;
      me.fails = 0; set(me, 'poll');
      if (news.all || news.cards) take(me, news);
    } catch { if (on !== me) return; me.fails++; if (me.fails > 1) set(me, 'lost'); }
    later(me, waitFor(me.fails), Date.now() - me.triedAt > 60000 && !me.fails ? open : ask);
  }
  async function take(me, news) {
    if (news.cards && !me.busy && T.cards(me.code, news)) return;
    me.due = Math.max(me.due, news.rev);
    if (me.busy) return;   // what is on its way may already have this. If not, it is fetched next.
    me.busy = true;
    try { for (let i = 0; i < 4 && on === me && revOf(me) < me.due; i++) await T.full(me.code); } catch { if (on === me) later(me, 1500, () => { if (revOf(me) < me.due) take(me, { rev: me.due, all: 1 }); }); }
    me.busy = false;
  }
  return {
    check, stop,
    /** Start again from now: back in signal, or back in the app. */
    again() { stop(); check(); },
    /** How this tournament is being followed, or null when it is not. */
    state: code => (on && on.code === code ? on.state : null),
    pushed: code => on?.code === code && on.state === 'push',
  };
}

// ── What has moved ───────────────────────────────────────────────
// Lights up what a redraw changed. Each thing on the page is known by a name that stays the same between two drawings.
const LIT = 1800;
const MOVED = '.sky-row, .sky-pts, .cup-session, .res-row, .cup-holes > *, .tn-now > div, .hb-row[data-hole] .hb-c';
function names(el) {
  const out = new Map(), heads = [...el.querySelectorAll('.hb-h[data-col] span')].map(x => x.textContent);
  el.querySelectorAll(MOVED).forEach(n => {
    const row = n.closest('.hb-row'), kind = row ? 'hb' : n.parentElement.classList.contains('cup-holes') ? 'hole' : n.parentElement.classList.contains('tn-now') ? 'now' : n.classList[0];
    const id = row ? `${heads[[...row.querySelectorAll('.hb-c')].indexOf(n)]}|${row.dataset.hole}` : n.dataset.v ?? [...n.parentElement.children].indexOf(n);
    out.set(`${kind}|${id}`, n);
  });
  return out;
}
export function createGlow(el) {
  let page = null, lit = new Map();
  /** Draw, then light up what is different. key() names the page, as nothing glows when a different one opens. */
  return function redraw(draw, key) {
    const was = key(), old = new Map([...names(el)].map(([k, n]) => [k, n.textContent + n.className.replace(/ ?is-lit/, '')])), top = el.querySelector('.su-body')?.scrollTop;
    draw();
    if (key() !== was) { lit.clear(); return; }
    if (page !== was) { page = was; lit.clear(); }
    const now = Date.now(), body = el.querySelector('.su-body');
    if (body && top != null && body.scrollTop !== top) body.scrollTop = top;
    names(el).forEach((n, k) => {
      if (old.has(k) && old.get(k) !== n.textContent + n.className) lit.set(k, now);
      const age = now - (lit.get(k) ?? 0);
      if (age >= LIT) return;
      n.style.setProperty('--lit', `-${age}ms`); n.classList.add('is-lit');
      setTimeout(() => n.classList.remove('is-lit'), LIT - age);
    });
  };
}
