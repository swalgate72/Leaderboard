// ================================================================
// LEADERBOARD — js/pairs.js
// Picking pairs, everywhere pairs are picked: a casual round, a tournament and a Ryder Cup captain.
// Shuffle pairs everyone by chance. Or press and hold a player and slide them onto another.
//
// The top half is plain rules, tested in tests/pairs.test.mjs. createPairer() is the page part.
// People are in sections: one for a casual round or a team, one per group in a tournament.
//   section = { id, pairs: [[a, b], …], singles: [ids], max?, locked? }
// max = the most pairs there can be, when some people sit out. A locked section can't be changed.
// ================================================================

const copy = secs => secs.map(s => ({ ...s, pairs: s.pairs.map(p => [...p]), singles: [...s.singles] }));
const has = (s, id) => s.singles.includes(id) || s.pairs.some(p => p.includes(id));
const sizeOf = s => s.pairs.length * 2 + s.singles.length;
export const pairKey = p => [...p].sort().join('+');
export const pairOf = (secs, id) => secs.flatMap(s => s.pairs).find(p => p.includes(id)) ?? null;

/** A section for these members, keeping the pairs among them that were already made. */
export function sectionOf(id, members, paired, more = {}) {
  const left = new Set(members), pairs = [];
  (paired ?? []).forEach(p => { if (p.length === 2 && p[0] !== p[1] && p.every(x => left.has(x))) { pairs.push([...p]); p.forEach(x => left.delete(x)); } });
  return { id, pairs, singles: members.filter(x => left.has(x)), ...more };
}
export const membersOf = s => [...s.pairs.flat(), ...s.singles];

// Two people change places, whoever they are with
export function exchange(secs, x, y) {
  const out = copy(secs), a = out.find(s => has(s, x)), b = out.find(s => has(s, y));
  if (!a || !b || x === y || a.locked || b.locked || pairOf(out, x)?.includes(y)) return null;
  const turn = id => (id === x ? y : id === y ? x : id);
  new Set([a, b]).forEach(s => { s.pairs = s.pairs.map(p => p.map(turn)); s.singles = s.singles.map(turn); });
  return out;
}

/**
 * x was put onto y. Someone without a partner is paired with x, and anyone x was with is left without one.
 * Someone who has a partner changes places with x. Null if nothing can happen.
 */
export function pairUp(secs, x, y) {
  if (pairOf(secs, y)) return exchange(secs, x, y);
  const out = copy(secs), from = out.find(s => has(s, x)), to = out.find(s => has(s, y));
  if (!from || !to || x === y || from.locked || to.locked) return null;
  const at = from.pairs.findIndex(p => p.includes(x)), was = at < 0 ? null : from.pairs[at].find(id => id !== x), drop = (s, id) => { s.singles = s.singles.filter(i => i !== id); };
  if (from === to) {
    if (was != null) { from.pairs[at] = [x, y]; from.singles = from.singles.map(id => (id === y ? was : id)); return out; }
    if (isFull(from)) return null;
    drop(from, x); drop(from, y); from.pairs.push([y, x]);
    return out;
  }
  // From another group. A group with even numbers sends someone back, so both stay the size they were.
  const back = sizeOf(to) % 2 ? null : to.singles.find(id => id !== y);
  if (was != null) { from.pairs.splice(at, 1); from.singles.push(was); if (back != null) from.singles.push(back); }
  else if (back != null) from.singles = from.singles.map(id => (id === x ? back : id));
  else drop(from, x);
  drop(to, y); if (back != null) drop(to, back);
  to.pairs.push([y, x]);
  return out;
}
export const isFull = s => s.max != null && s.pairs.length >= s.max;

export function split(secs, x) {
  const out = copy(secs), s = out.find(q => q.pairs.some(p => p.includes(x)));
  if (!s || s.locked) return null;
  const [p] = s.pairs.splice(s.pairs.findIndex(q => q.includes(x)), 1);
  s.singles.push(...p);
  return out;
}
// Earlier or later in the order of play
export function shift(secs, x, by) {
  const out = copy(secs), s = out.find(q => q.pairs.some(p => p.includes(x))), i = s?.pairs.findIndex(p => p.includes(x)), to = i + by;
  if (!s || s.locked || to < 0 || to >= s.pairs.length) return null;
  s.pairs.splice(to, 0, ...s.pairs.splice(i, 1));
  return out;
}

export function mixed(a) {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
/** Everyone paired by chance, never the same pairs as before if there are others. first: people who must not sit out. */
export function shufflePairs(secs, first = []) {
  const free = secs.filter(s => !s.locked), was = free.flatMap(s => s.pairs).map(pairKey).sort().join();
  let out;
  for (let go = 0; go < 40; go++) {
    let ids = mixed(free.flatMap(membersOf));
    if (first.length) ids = [...ids.filter(id => first.includes(id)), ...ids.filter(id => !first.includes(id))];
    out = secs.map(s => {
      if (s.locked) return s;
      const mine = ids.splice(0, sizeOf(s)), n = Math.min(Math.floor(mine.length / 2), s.max ?? Infinity), play = mixed(mine.slice(0, n * 2));
      return { ...s, pairs: Array.from({ length: n }, (_, i) => play.slice(i * 2, i * 2 + 2)), singles: mine.slice(n * 2) };
    });
    if (out.filter(s => !s.locked).flatMap(s => s.pairs).map(pairKey).sort().join() !== was) break;
  }
  return out;
}

/** Who still needs a partner. One person may be left over in a group with odd numbers, and anyone once max is reached. */
export const unpaired = secs => secs.filter(s => !s.locked && (s.max != null ? !isFull(s) : s.singles.length > sizeOf(s) % 2)).flatMap(s => s.singles);
/** Why Continue can't be pressed yet, or ''. */
export function whyNot(secs, name) {
  const ids = unpaired(secs), n = ids.length;
  if (!n) return '';
  // With people to sit out, it is up to the captain who is paired
  const more = secs.reduce((sum, s) => sum + (s.locked || s.max == null ? 0 : s.max - s.pairs.length), 0);
  if (more && n > more * 2) return `Make ${more}${secs.some(s => s.pairs.length) ? ' more' : ''} pair${more === 1 ? '' : 's'} to continue`;
  return n > 3 ? `Pair up ${n} players to continue` : `Pair up ${ids.map(name).reduce((a, b, i) => (i ? `${a}${i === n - 1 ? ' and ' : ', '}${b}` : b), '')} to continue`;
}

// ================================================================
// THE PAGE PART
// ================================================================
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const buzz = ms => { try { navigator.vibrate?.(ms); } catch { /* not allowed here */ } };
const HOLD = 160, SLOP = 8, HOP = 230, SMASH = 480;

/**
 * o.get()          the sections to show, as above, each with title and note if it has a heading
 * o.set(secs)      something changed: keep it, and draw the page again, which calls mount()
 * o.player(id)     { name, sub }: the full name, and the line under it
 * o.stats(secs)    → (pair, section) => { badge, subs: [for each player] }: handicaps once paired
 * o.pairName(i, section), o.first(id) the short name, o.sheet the pop-up
 * o.tone(i)        the class that colours a pair, when each has its own colour
 * o.ordered        pairs are in order of play. o.must() ids who should not sit out. o.colour 'blue' | 'red'
 * o.full           what to say when there is no room for another pair
 * The same buttons are used all the way through, so everyone can be followed as they move.
 */
export function createPairer(o) {
  const root = Object.assign(document.createElement('div'), { className: `pk${o.colour ? ` is-${o.colour}` : ''}` });
  root.innerHTML = `<div class="pk-acts"><button type="button" data-pk="shuffle">Shuffle and pair automatically</button><button type="button" data-pk="manual">Choose pairs yourself</button></div>
    <p class="pk-hint" aria-live="polite"></p><div class="pk-list"></div>`;
  const list = root.querySelector('.pk-list'), hint = root.querySelector('.pk-hint'), acts = root.querySelectorAll('.pk-acts button');
  const tiles = new Map(), pills = new Map();
  let manual = false, picked = null, busy = false, mixing = null, drag = null, swallow = false, note = '', glide = 0;

  const secs = () => mixing ?? o.get();
  // Once there is a pair, anyone can be dragged, however the pairs were made
  const canDrag = () => !busy && (manual || o.get().some(s => !s.locked && s.pairs.length));
  const tile = id => {
    if (!tiles.has(id)) tiles.set(id, Object.assign(document.createElement('button'), { type: 'button', className: 'pk-tile' }));
    const el = tiles.get(id); el.dataset.id = id; return el;
  };
  const put = (el, html) => { if (el._html !== html) { el.innerHTML = html; el._html = html; } };

  function sayHint(text) {
    const all = secs(), paired = all.some(s => s.pairs.length), left = unpaired(all).length;
    hint.textContent = text ?? (note || (picked != null ? (pairOf(all, picked) ? `Tap who should take ${o.first(picked)}’s place.` : `${o.first(picked)} picked. Tap who to pair with.`)
      : manual && left ? 'Press and hold a player, slide onto another to pair them.'
      : paired && !busy ? `Tap a pair to split it${o.ordered ? ', move it' : ''} or swap a player, or drag someone onto the player they should swap with.` : busy ? '' : 'Pair everyone by chance, or put them together yourself.'));
  }

  function render() {
    const all = secs(), stats = o.stats(all), keep = new Set();
    pills.clear();
    const done = all.some(s => s.pairs.length) && !unpaired(all).length && !busy;
    root.classList.toggle('is-manual', canDrag());
    root.classList.toggle('is-done', done);
    acts[0].textContent = done ? 'Shuffle again' : 'Shuffle and pair automatically';
    acts[1].setAttribute('aria-pressed', manual && !done);
    acts.forEach(b => { b.disabled = busy; });
    list.replaceChildren(...all.map(s => {
      const box = Object.assign(document.createElement('section'), { className: `pk-sec${s.locked ? ' is-locked' : ''}${s.title ? ' has-title' : ''}` });
      if (s.title) box.insertAdjacentHTML('beforeend', `<div class="pk-title"><b>${esc(s.title)}</b><small>${esc(s.note ?? '')}</small></div>`);
      const dress = (id, sub, side) => {
        const el = tile(id), p = o.player(id);
        keep.add(id);
        put(el, `<b>${esc(p.name)}</b><small>${esc(sub ?? p.sub)}</small>`);
        el.className = `pk-tile${side ? ` in-pair is-${side}` : ''}${picked === id ? ' is-on' : ''}`;
        el.disabled = !!s.locked;
        el.setAttribute('aria-pressed', picked === id);
        return el;
      };
      s.pairs.forEach((p, i) => {
        const x = stats(p, s) ?? {}, pill = Object.assign(document.createElement('div'), { className: `pk-pill${o.tone?.(i) ?? ''}` });
        pill.setAttribute('role', 'group'); pill.setAttribute('aria-label', o.pairName(i, s));
        pill.innerHTML = `<div class="pk-top"><b>${esc(o.pairName(i, s))}</b>${x.badge ? `<em>${esc(x.badge)}</em>` : ''}</div><div class="pk-two"><i class="pk-bg"></i></div>`;
        pill.lastElementChild.append(dress(p[0], x.subs?.[0], 'left'), dress(p[1], x.subs?.[1], 'right'));
        pills.set(pairKey(p), pill);
        box.append(pill);
      });
      if (s.singles.length) {
        if (s.max != null && s.pairs.length) box.insertAdjacentHTML('beforeend', `<div class="su-label"><span>${isFull(s) ? 'Sitting out' : 'Not picked yet'}</span></div>`);
        const grid = Object.assign(document.createElement('div'), { className: 'pk-loose' });
        grid.append(...s.singles.map(id => dress(id)));
        box.append(grid);
      }
      return box;
    }));
    [...tiles.keys()].forEach(id => { if (!keep.has(id)) tiles.delete(id); });
    sayHint();
  }

  // ── Movement. Only ever transform and opacity. ─────────────────
  const middle = el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  const places = () => new Map([...tiles].filter(([, el]) => el.isConnected).map(([id, el]) => [id, middle(el)]));
  const run = (el, frames, ms, easing = 'ease') => el.animate(frames, { duration: ms, easing });
  function settle(was, made = new Set(), { hop = false } = {}) {
    const slow = calm(), now = places();
    if (slow) { run(list, [{ opacity: 0 }, { opacity: 1 }], 220); return; }
    const joined = new Set();
    made.forEach(key => {
      const pill = pills.get(key);
      if (!pill) return;
      pill.querySelectorAll('.pk-tile').forEach((el, i) => {
        const id = el.dataset.id, a = was.get(id), b = now.get(id), side = i ? 1 : -1;
        joined.add(id);
        // Draw apart, run into each other, squash and spring back
        run(el, [
          { transform: `translate(${a ? a.x - b.x : 0}px, ${a ? a.y - b.y : 0}px) scale(1)`, easing: 'cubic-bezier(.3,.1,.3,1)' },
          { transform: `translate(${side * 13}px, 0) scale(1.03)`, offset: .56, easing: 'cubic-bezier(.6,0,1,.7)' },
          { transform: `translate(${side * -4}px, 0) scale(.95, 1.06)`, offset: .74, easing: 'ease-out' },
          { transform: `translate(${side * 2}px, 0) scale(1.02, .98)`, offset: .87 },
          { transform: 'none' },
        ], SMASH, 'linear');
      });
      run(pill.querySelector('.pk-bg'), [{ opacity: 0, transform: 'scale(.94,.8)' }, { opacity: 0, transform: 'scale(.94,.8)', offset: .7 }, { opacity: 1, transform: 'scale(1.03,1.12)', offset: .84 }, { opacity: 1, transform: 'none' }], SMASH);
      run(pill.querySelector('.pk-top'), [{ opacity: 0 }, { opacity: 0, offset: .65 }, { opacity: 1 }], SMASH);
    });
    if (made.size) setTimeout(() => buzz(12), SMASH * .72);
    now.forEach((b, id) => {
      const a = was.get(id);
      if (!a || joined.has(id) || Math.hypot(a.x - b.x, a.y - b.y) < 1) return;
      const from = `translate(${a.x - b.x}px, ${a.y - b.y}px)`, tilt = (id.length + Math.round(a.x)) % 2 ? 3 : -3;
      run(tiles.get(id), hop ? [{ transform: from }, { transform: `translate(${(a.x - b.x) / 2}px, ${(a.y - b.y) / 2}px) rotate(${tilt}deg) scale(1.05)` }, { transform: 'none' }] : [{ transform: from }, { transform: 'none' }], hop ? HOP - 15 : 340, hop ? 'ease-in-out' : 'cubic-bezier(.3,1.35,.5,1)');
    });
  }
  const shimmy = () => {
    if (calm()) return;
    tiles.forEach((el, id) => { if (!el.disabled) el.animate([0, -1.6, 1.6, -1.6, 1.6, -1, 1, 0].map(d => ({ transform: `rotate(${d}deg)` })), { duration: 760, delay: (id.charCodeAt(id.length - 1) % 5) * 22, easing: 'ease-in-out' }); });
  };

  function change(next, was = places()) {
    if (!next) { render(); return; }
    const old = new Set(o.get().flatMap(s => s.pairs).map(pairKey)), made = new Set(next.flatMap(s => s.pairs).map(pairKey).filter(k => !old.has(k))), focus = document.activeElement;
    picked = null; note = ''; mixing = null;
    o.set(next);
    if (root.contains(focus)) focus.focus({ preventScroll: true });
    settle(was, made);
  }

  function next_(on) { const b = root.closest('.screen')?.querySelector('.su-next'); if (b) b.disabled = on; }
  function shuffle() {
    if (busy) return;
    picked = null; note = ''; manual = false;
    const done = () => change(shufflePairs(o.get(), o.must?.() ?? []));
    if (calm()) { done(); return; }
    busy = true; next_(true);
    root.style.minHeight = `${root.offsetHeight}px`;
    let hops = 3;
    const hop = () => {
      // Left the page: nothing was changed
      if (!root.isConnected) { busy = false; mixing = null; root.style.minHeight = ''; return; }
      const was = places();
      if (!hops--) { busy = false; root.style.minHeight = ''; done(); return; }
      const before = secs(), ids = mixed(before.filter(s => !s.locked).flatMap(membersOf));
      mixing = before.map(s => (s.locked ? s : { ...s, max: undefined, pairs: [], singles: ids.splice(0, sizeOf(s)) }));
      render(); settle(was, new Set(), { hop: true });
      setTimeout(hop, HOP);
    };
    hop();
  }

  // ── Taps: the same jobs without dragging ────────────────────────
  function byHand() { if (!manual) { manual = true; note = ''; } }
  function onto(x, y, act) {
    const all = o.get(), next = act(all, x, y);
    if (!next && !pairOf(all, x) && !pairOf(all, y) && all.some(s => isFull(s) && s.singles.includes(x))) { note = o.full ?? ''; picked = null; render(); return false; }
    change(next, places());
    return !!next;
  }
  function tap(id) {
    const all = o.get(), pair = pairOf(all, id);
    byHand(); note = '';
    if (picked != null) {
      const x = picked;
      if (x === id) { picked = null; render(); return; }
      picked = null; onto(x, id, pairOf(all, x) ? exchange : pairUp);
      return;
    }
    if (!pair) { picked = id; render(); return; }
    const sec = all.find(s => s.pairs.includes(pair)), at = sec.pairs.indexOf(pair), others = all.some(s => !s.locked && membersOf(s).some(x => !pair.includes(x)));
    render();
    o.sheet({
      title: pair.map(x => o.player(x).name).join(' & '),
      buttons: [
        ...(others ? pair.map(x => ({ label: `Swap ${o.first(x)} for someone else`, run: () => { picked = x; render(); } })) : []),
        ...(o.ordered && at > 0 ? [{ label: 'Play earlier', run: () => change(shift(o.get(), id, -1)) }] : []),
        ...(o.ordered && at < sec.pairs.length - 1 ? [{ label: 'Play later', run: () => change(shift(o.get(), id, 1)) }] : []),
        { label: 'Split this pair', danger: true, run: () => change(split(o.get(), id)) },
        { label: 'Cancel', quiet: true },
      ],
    });
  }
  root.addEventListener('click', e => {
    if (busy) return;
    const b = e.target.closest('[data-pk]'), t = e.target.closest('.pk-tile');
    if (b?.dataset.pk === 'shuffle') shuffle();
    else if (b) { byHand(); picked = null; render(); shimmy(); }
    else if (t && swallow) swallow = false;
    else if (t) tap(t.dataset.id);
  });

  // ── Dragging ────────────────────────────────────────────────────
  // Buttons never scroll the page by themselves here (touch-action: none). A quick swipe up or down that
  // starts on one still scrolls a long list, so a big tournament can be moved through.
  const scroller = () => root.closest('.su-body');
  root.addEventListener('contextmenu', e => { if (e.target.closest('.pk-tile')) e.preventDefault(); });
  root.addEventListener('pointerdown', e => {
    cancelAnimationFrame(glide); swallow = false;
    const el = e.target.closest('.pk-tile');
    if (!el || !canDrag() || busy || drag || el.disabled || e.button) return;
    const box = scroller();
    drag = { id: el.dataset.id, el, pid: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, box, top: box?.scrollTop ?? 0, long: e.pointerType === 'touch' && box && box.scrollHeight > box.clientHeight + 4, over: null, speed: 0, at: e.timeStamp };
    drag.timer = setTimeout(lift, HOLD);
    try { el.setPointerCapture(e.pointerId); } catch { /* already let go */ }
  });
  function lift() {
    const d = drag;
    if (!d || d.up || d.pan) return;
    clearTimeout(d.timer);
    d.up = true; d.pill = d.el.closest('.pk-pill'); d.home = d.pill?.getBoundingClientRect();
    d.el.getAnimations().forEach(a => a.cancel());
    d.el.classList.add('is-up'); d.pill?.classList.add('is-open'); d.el.closest('.pk-sec').classList.add('is-front');
    buzz(8);
    d.frame = requestAnimationFrame(follow);
  }
  function follow() {
    const d = drag;
    if (!d?.up) return;
    if (d.box && d.moved) {
      const r = d.box.getBoundingClientRect(), edge = 56, by = d.y < r.top + edge ? d.y - r.top - edge : d.y > r.bottom - edge ? d.y - r.bottom + edge : 0;
      if (by) d.box.scrollTop += Math.max(-11, Math.min(11, by / 4));
    }
    d.el.style.transform = `translate(${d.x - d.x0}px, ${d.y - d.y0 + (d.box ? d.box.scrollTop - d.top : 0)}px) scale(1.06)`;
    const under = d.moved ? document.elementsFromPoint(d.x, d.y).map(n => n.closest?.('.pk-tile')).find(n => n && n !== d.el && root.contains(n) && !n.disabled) ?? null : null;
    if (under !== d.over) {
      d.over?.classList.remove('is-over'); under?.classList.add('is-over'); d.over = under;
      const y = under?.dataset.id, all = o.get(), mate = under && pairOf(all, d.id)?.includes(y);
      sayHint(under && !mate ? `Let go to ${pairOf(all, y) ? 'swap' : 'pair'} ${o.first(d.id)} ${pairOf(all, y) ? 'and' : 'with'} ${o.first(y)}.` : undefined);
    }
    d.frame = requestAnimationFrame(follow);
  }
  root.addEventListener('pointermove', e => {
    const d = drag;
    if (!d || e.pointerId !== d.pid) return;
    const dy = e.clientY - d.y, far = Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > SLOP;
    if (d.pan) { d.box.scrollTop -= dy; d.speed = .7 * dy / Math.max(1, e.timeStamp - d.at) + .3 * d.speed; }
    else if (far) {
      d.moved = true;
      if (!d.up) { if (d.long && Math.abs(e.clientY - d.y0) > Math.abs(e.clientX - d.x0)) { d.pan = true; clearTimeout(d.timer); d.box.scrollTop -= e.clientY - d.y0; } else lift(); }
    }
    d.x = e.clientX; d.y = e.clientY; d.at = e.timeStamp;
  });
  function drop(e, ok) {
    const d = drag;
    if (!d || e.pointerId !== d.pid) return;
    drag = null; clearTimeout(d.timer); cancelAnimationFrame(d.frame);
    if (d.moved) { swallow = true; setTimeout(() => { swallow = false; }, 400); }
    if (d.pan) {
      let v = e.timeStamp - d.at < 60 ? d.speed * 16 : 0;
      const on = () => { if (Math.abs(v) < .4) return; d.box.scrollTop -= v; v *= .95; glide = requestAnimationFrame(on); };
      if (!calm()) on();
      return;
    }
    if (!d.up) return;
    const was = places();
    d.el.style.transform = ''; d.el.classList.remove('is-up'); d.pill?.classList.remove('is-open'); d.over?.classList.remove('is-over');
    root.querySelectorAll('.is-front').forEach(n => n.classList.remove('is-front'));
    const id = d.id, y = d.over?.dataset.id, home = d.pill?.getBoundingClientRect(), pad = 24;
    const away = home && (d.x < home.left - pad || d.x > home.right + pad || d.y < home.top - pad || d.y > home.bottom + pad);
    if (!ok || !d.moved) { render(); settle(was); return; }
    picked = null; note = '';
    if (y != null) {
      const all = o.get(), next = pairUp(all, id, y);
      if (next) { change(next, was); return; }
      if (!pairOf(all, id) && !pairOf(all, y)) note = o.full ?? '';
    } else if (away) { change(split(o.get(), id), was); return; }
    render(); settle(was);
  }
  root.addEventListener('pointerup', e => drop(e, true));
  root.addEventListener('pointercancel', e => drop(e, false));

  return {
    // The page was drawn again. Putting a player down is part of that, so a drag never outlives it.
    mount(el) {
      if (drag) { const d = drag; drag = null; clearTimeout(d.timer); cancelAnimationFrame(d.frame); d.el.style.transform = ''; }
      el.replaceChildren(root); render(); if (busy) next_(true);
    },
    idle: () => !busy && !drag && picked == null,
  };
}
