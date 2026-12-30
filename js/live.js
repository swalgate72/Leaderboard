// ================================================================
// LEADERBOARD — js/live.js
// Keeps the tournament on screen up to date. The server says within about a second when something has changed (see
// Live updates in cloudflare-worker.js), over one connection that is only open while a live page is showing.
//
//   push   the connection is open and heard from
//   poll   it is not getting through at the moment, so the server is asked every 2 seconds. The connection is tried again
//          at once, and then each minute, while the asking goes on.
//   slow   the server has not been updated and can't say what is new, so the whole tournament is fetched now and then
//   lost   nothing is getting through
//
// js/tournament.js says which tournament is on screen (want), how often to ask without the connection (every) and what to
// do with news. Rules and words are pure functions, tested in tests/live.test.mjs.
// ================================================================

const POLL = 2000, SLOW = 15000, MOST = 60000;
const HELLO = 2000;         // no greeting by now: ask as well, and stop as soon as it comes
const NEVER = 10000;        // no greeting by now: close it and try again later
const QUIET = 6500;         // the server says something every 4 to 5 seconds, so silence this long is a dead connection
const GIVE_UP = 5000;       // an answer slower than this is not coming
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
 * T: { want() → code or null, every() → ms, rec(code), url(path), full(code) → fetches everything, cards(code, news), changed() }
 */
export function createLive(T) {
  let on = null;   // { code, state, es, timer, watch, asks, fails, tries, triedAt, busy, due }
  let round = 0;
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
    const me = on = { code, state: 'start', asks: 0, fails: 0, tries: 0, triedAt: 0, due: 0 };
    begin(me);
  }
  // The server's list of changes only goes back so far, so anything older starts from a fresh copy
  async function begin(me) {
    const rec = T.rec(me.code);
    if (rec?.rev == null || Date.now() - rec.seenAt > TOO_OLD) {
      try { await T.full(me.code); me.fails = 0; } catch { if (on === me) { set(me, 'lost'); later(me, waitFor(me.fails++), begin); } return; }
      if (on !== me) return;
      if (T.rec(me.code)?.rev == null) { set(me, 'slow'); later(me, SLOW, begin); return; }
    }
    open(me);
  }
  const revOf = me => T.rec(me.code)?.rev ?? 0;
  function open(me) {
    me.es?.close(); me.triedAt = Date.now(); clearTimeout(me.watch);
    if (typeof EventSource === 'undefined') { if (!me.asks) startAsking(me); return; }
    const es = me.es = new EventSource(T.url(`/${me.code}/live?rev=${revOf(me)}`)), mine = () => on === me && me.es === es;
    const gone = () => { if (!mine()) return; drop(me); if (!me.asks) startAsking(me); };
    const heard = () => { clearTimeout(me.watch); me.watch = setTimeout(gone, QUIET); };
    me.watch = setTimeout(() => { if (mine() && !me.asks) startAsking(me); }, HELLO);
    es.addEventListener('hello', () => { if (mine()) { me.tries = me.fails = me.asks = 0; clearTimeout(me.timer); heard(); set(me, 'push'); } });
    es.addEventListener('tick', () => mine() && heard());
    es.addEventListener('news', e => { if (!mine()) return; heard(); let news; try { news = JSON.parse(e.data); } catch { return; } take(me, news); });
    es.addEventListener('again', () => mine() && open(me));   // from the last change this phone has, so nothing falls between
    es.onerror = gone;
  }
  function drop(me) { me.es?.close(); me.es = null; me.tries++; clearTimeout(me.watch); }
  // Only one lot of asking at a time. me.asks is its number, and 0 while the connection does the work.
  function startAsking(me) { me.asks = ++round; ask(me, me.asks); }
  async function ask(me, turn) {
    if (T.want() !== me.code) { check(); return; }   // the round has ended, or the page has gone
    const from = Date.now();
    if (me.es && from - me.triedAt > NEVER) drop(me);
    if (!me.es && !me.fails && typeof EventSource !== 'undefined' && from - me.triedAt > (me.tries > 1 ? 60000 : 1000)) open(me);
    const mine = () => on === me && me.asks === turn;
    try {
      const r = await fetch(T.url(`/${me.code}/live?rev=${revOf(me)}&once=1`), { cache: 'no-store', signal: AbortSignal.timeout?.(GIVE_UP) });
      if (!r.ok) throw new Error(r.status);
      const news = await r.json();
      if (on !== me) return;
      if (news.all || news.cards) take(me, news);
      if (!mine()) return;
      me.fails = 0; set(me, 'poll');
    } catch { if (!mine()) return; me.fails++; if (me.fails > 1) set(me, 'lost'); }
    // Counted from when it was asked, so a slow answer doesn't make the next one later still
    later(me, me.fails ? waitFor(me.fails - 1) : Math.max(250, (T.every?.() ?? POLL) - (Date.now() - from)), () => ask(me, turn));
  }
  async function take(me, news) {
    if (news.cards && !me.busy && T.cards(me.code, news)) return;
    me.due = Math.max(me.due, news.rev);
    if (me.busy) return;   // what is on its way may already have this. If not, it is fetched next.
    me.busy = true;
    try { for (let i = 0; i < 4 && on === me && revOf(me) < me.due; i++) await T.full(me.code); } catch { /* the next time it asks, it is told again */ }
    me.busy = false;
  }
  return {
    check, stop,
    /** Start again from now: back in signal, or back in the app. */
    again() { stop(); check(); },
    /** How this tournament is being followed, or null when it is not. */
    state: code => (on && on.code === code ? on.state : null),
    /** Will this phone be told of any change to it within seconds? */
    told: code => on?.code === code && (on.state === 'push' || on.state === 'poll'),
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
