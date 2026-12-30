// ================================================================
// LEADERBOARD — js/lineup.js
// A Ryder Cup captain's picks: the matches in order of play, the captain's own side in their team's colour, and
// a bench. Players are dragged into a match, onto each other to make a pair, or back to the bench. Everything can
// be done with taps too. It moves the way Pick the pairs does (js/pairs.js).
//
// slots = who plays, in order: one place for each player, null while empty. With pairs, places 0 and 1 are match 1.
// The top half is plain rules, tested in tests/lineup.test.mjs. createLineup() is the page part.
// ================================================================

import { mixed } from './pairs.js?v=20261230f';
import { teeGroupAt } from './cup.js?v=20261230f';

const matchOf = (at, size) => Math.floor(at / size);
export const membersOf = (slots, size, m) => slots.slice(m * size, m * size + size);
export const benchOf = (slots, own) => own.filter(id => !slots.includes(id));
/** The places for this round: whoever is still in the team stays where they were. */
export const fitted = (ids, want, own) => { const seen = new Set(); return Array.from({ length: want }, (_, i) => { const id = ids?.[i]; if (id == null || seen.has(id) || !own.includes(id)) return null; seen.add(id); return id; }); };

/** x goes to a place. Whoever was there takes the place x had, or the bench. */
export function put(slots, x, to) {
  const out = [...slots], from = out.indexOf(x);
  if (to < 0 || to >= out.length || from === to) return null;
  const was = out[to];
  out[to] = x;
  if (from >= 0) out[from] = was;
  return out;
}
export function bench(slots, x) {
  const at = slots.indexOf(x);
  return at < 0 ? null : slots.map((id, i) => (i === at ? null : id));
}
/** x was let go on y: they become a pair if y has nobody, and change places if not. Null if there is no room. */
export function meet(slots, size, x, y) {
  if (x === y) return null;
  const at = slots.indexOf(y);
  if (at >= 0) {
    const mate = size === 2 ? at ^ 1 : -1;
    return mate >= 0 && slots[mate] == null ? put(slots, x, mate) : slots[mate] === x ? null : put(slots, x, at);
  }
  if (slots.includes(x)) return put(slots, y, slots.indexOf(x));   // from a match onto the bench: they swap
  if (size === 1) return null;
  for (let i = 0; i < slots.length; i += 2) if (slots[i] == null && slots[i + 1] == null) { const out = [...slots]; out[i] = y; out[i + 1] = x; return out; }
  return null;
}
/** Two matches change places in the order of play. */
export function trade(slots, size, a, b) {
  const n = slots.length / size;
  if (a === b || a < 0 || b < 0 || a >= n || b >= n) return null;
  const out = [...slots];
  for (let i = 0; i < size; i++) [out[a * size + i], out[b * size + i]] = [out[b * size + i], out[a * size + i]];
  return out;
}
/** Everyone placed by chance. first: people who should not sit out again. */
export function deal(own, want, first = []) {
  const ids = mixed(own), play = [...ids.filter(id => first.includes(id)), ...ids.filter(id => !first.includes(id))].slice(0, want);
  return fitted(mixed(play), want, own);
}
export const pairsIn = (slots, size) => (size === 1 ? [] : Array.from({ length: slots.length / 2 }, (_, m) => membersOf(slots, 2, m)).filter(p => p[0] != null && p[1] != null).map(p => [...p].sort().join('+')));

// ================================================================
// THE PAGE PART
// ================================================================
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const buzz = ms => { try { navigator.vibrate?.(ms); } catch { /* not allowed here */ } };
const HOLD = 160, SLOP = 8, SMASH = 480;

/**
 * o.get() → { slots, own, size }      o.set(slots): keep it and draw the page again, which calls mount()
 * o.colour 'blue' (on the left) or 'red'    o.them: the other team's name
 * o.player(id) → { name, short, hcp }    o.stats([a, b]) → { badge, subs }: handicaps once paired
 * o.must() ids who should not sit out    o.sheet the pop-up
 */
export function createLineup(o) {
  const root = Object.assign(document.createElement('div'), { className: `ln pk is-${o.colour}` });
  root.innerHTML = `<div class="pk-acts"><button type="button" data-ln="shuffle"></button><button type="button" data-ln="clear">Clear</button></div><p class="pk-hint" aria-live="polite"></p><div class="ln-list"></div><div class="ln-bench" data-bench></div>`;
  const list = root.querySelector('.ln-list'), pit = root.querySelector('.ln-bench'), hint = root.querySelector('.pk-hint'), [mix, clear] = root.querySelectorAll('.pk-acts button');
  let picked = null, drag = null, busy = false, swallow = false, note = '', mixing = null;
  const state = () => ({ ...o.get(), ...(mixing ? { slots: mixing } : {}) });
  const tileEl = id => root.querySelector(`.pk-tile[data-id="${CSS.escape(id)}"]`), nameOf = id => o.player(id).short;

  const tile = (id, sub, side = '') => { const p = o.player(id); return `<button type="button" class="pk-tile${side ? ` in-pair is-${side}` : ''}${picked === id ? ' is-on' : ''}" data-id="${esc(id)}" aria-pressed="${picked === id}" aria-label="${esc(p.name)}, handicap ${esc(p.hcp)}"><b>${esc(p.short)}</b><small>${esc(sub ?? p.hcp)}</small></button>`; };
  const hole = i => `<button type="button" class="ln-slot" data-slot="${i}" aria-label="Empty place in match ${i + 1}">${picked != null ? 'Put here' : 'Empty'}</button>`;
  function sayHint(text) {
    const { slots, own, size } = state(), left = slots.filter(x => x == null).length;
    hint.textContent = text ?? (busy ? '' : note || (picked != null ? `Tap where ${nameOf(picked)} should go, or tap them again to leave them.`
      : !left ? (size === 2 ? 'Drag to swap players. Drag a pair by its handicap to change the order, or tap it to split it.' : 'Drag to change the order. Your number 1 plays their number 1.')
        : size === 2 ? 'Drag players into a match, or onto each other to make a pair.' : 'Drag players into the order they will play.'));
  }
  function render() {
    const { slots, own, size } = state(), out = benchOf(slots, own), left = slots.filter(x => x == null).length, blue = o.colour === 'blue', across = pit.querySelector('.ln-strip')?.scrollLeft ?? 0;
    root.classList.toggle('is-picking', picked != null);
    list.innerHTML = Array.from({ length: slots.length / size }, (_, m) => {
      const ids = membersOf(slots, size, m), full = size === 2 && ids[0] != null && ids[1] != null, x = full && !mixing ? o.stats(ids) ?? {} : {};
      const mine = `<div class="ln-mine${full ? ' is-full' : ''}">${full ? `<div class="pk-pill" data-pair="${m}"><button type="button" class="ln-grip" data-pair="${m}" aria-label="Match ${m + 1}, ${esc(ids.map(nameOf).join(' and '))}. Move or split this pair"><span aria-hidden="true">≡</span>${x.badge ? `<em>${esc(x.badge)}</em>` : ''}</button><div class="pk-two"><i class="pk-bg"></i>${tile(ids[0], x.subs?.[0], 'left')}${tile(ids[1], x.subs?.[1], 'right')}</div></div>`
        : ids.map((id, i) => (id == null ? hole(m * size + i) : `<div class="ln-in" data-slot="${m * size + i}">${tile(id)}</div>`)).join('')}</div>`;
      const them = `<div class="ln-them" aria-label="${esc(o.them)}, hidden until both teams are in"><span aria-hidden="true">?</span></div>`, no = `<div class="ln-no"><small>Match</small><b>${m + 1}</b></div>`;
      const tee = teeGroupAt(size, slots.length / size, m);
      return `${tee ? `<div class="ln-tee">Group ${tee}</div>` : ''}<div class="ln-row" data-m="${m}">${blue ? mine + no + them : them + no + mine}</div>`;
    }).join('');
    pit.innerHTML = `<div class="su-label"><span>${left ? 'Bench' : out.length ? 'Sitting out' : 'Everyone is playing'}</span><span>${out.length ? out.length : ''}</span></div>${out.length ? `<div class="ln-strip${out.length > 3 ? ' is-two' : ''}">${out.map(id => tile(id)).join('')}</div>` : '<p>Drag someone here to rest them.</p>'}`;
    const strip = pit.querySelector('.ln-strip'); if (strip) { strip.scrollLeft = across; strip.classList.toggle('is-wide', strip.scrollWidth > strip.clientWidth + 2); }
    mix.textContent = !left ? 'Shuffle again' : size === 2 ? 'Shuffle and pair automatically' : 'Shuffle the order for me';
    mix.disabled = busy || own.length < slots.length; clear.disabled = busy || left === slots.length;
    root.classList.toggle('is-done', !left);
    sayHint();
  }

  // ── Movement. Only ever transform and opacity. ─────────────────
  const middle = el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  const places = () => new Map([...root.querySelectorAll('.pk-tile')].map(el => [el.dataset.id, middle(el)]));
  const run = (el, frames, ms, easing = 'ease') => el.animate(frames, { duration: ms, easing });
  function settle(was, made = new Set(), hop = false) {
    if (calm()) { run(list, [{ opacity: .3 }, { opacity: 1 }], 200); return; }
    const now = places(), joined = new Set();
    root.querySelectorAll('.pk-pill').forEach(pill => {
      const two = [...pill.querySelectorAll('.pk-tile')];
      if (!made.has(two.map(e => e.dataset.id).sort().join('+'))) return;
      // Draw apart, run into each other, squash and spring back
      two.forEach((el, i) => {
        const a = was.get(el.dataset.id), b = now.get(el.dataset.id), side = i ? 1 : -1;
        joined.add(el.dataset.id);
        run(el, [
          { transform: `translate(${a ? a.x - b.x : 0}px, ${a ? a.y - b.y : 0}px)`, easing: 'cubic-bezier(.3,.1,.3,1)' },
          { transform: `translate(${side * 13}px, 0) scale(1.03)`, offset: .56, easing: 'cubic-bezier(.6,0,1,.7)' },
          { transform: `translate(${side * -4}px, 0) scale(.95, 1.06)`, offset: .74, easing: 'ease-out' }, { transform: `translate(${side * 2}px, 0) scale(1.02, .98)`, offset: .87 }, { transform: 'none' }], SMASH, 'linear');
      });
      run(pill.querySelector('.pk-bg'), [{ opacity: 0, transform: 'scale(.94,.8)' }, { opacity: 0, transform: 'scale(.94,.8)', offset: .7 }, { opacity: 1, transform: 'scale(1.03,1.12)', offset: .84 }, { opacity: 1, transform: 'none' }], SMASH);
      run(pill.querySelector('.ln-grip'), [{ opacity: 0 }, { opacity: 0, offset: .65 }, { opacity: 1 }], SMASH);
    });
    if (joined.size) setTimeout(() => buzz(12), SMASH * .72);
    now.forEach((b, id) => {
      const a = was.get(id);
      if (!a || joined.has(id) || Math.hypot(a.x - b.x, a.y - b.y) < 1) return;
      const from = `translate(${a.x - b.x}px, ${a.y - b.y}px)`;
      run(tileEl(id), hop ? [{ transform: from }, { transform: `translate(${(a.x - b.x) / 2}px, ${(a.y - b.y) / 2}px) rotate(${b.x > a.x ? 3 : -3}deg) scale(1.05)` }, { transform: 'none' }] : [{ transform: from }, { transform: 'none' }], hop ? 215 : 340, hop ? 'ease-in-out' : 'cubic-bezier(.3,1.35,.5,1)');
    });
  }
  function change(next, was = places()) {
    picked = null;
    if (!next) { render(); settle(was); return; }
    const { slots, size } = o.get(), old = new Set(pairsIn(slots, size)), at = document.activeElement?.dataset?.id;
    note = ''; mixing = null;
    o.set(next);
    if (at && root.isConnected) tileEl(at)?.focus({ preventScroll: true });
    settle(was, new Set(pairsIn(next, size).filter(k => !old.has(k))));
  }
  async function shuffle() {
    const { slots, own } = o.get(), end = deal(own, slots.length, o.must?.() ?? []);
    picked = null; note = '';
    if (calm()) { change(end); return; }
    busy = true;
    for (let i = 0; i < 3; i++) {
      const was = places(); mixing = deal(own, slots.length); render(); settle(was, new Set(), true);
      await new Promise(r => setTimeout(r, 230));
      if (!root.isConnected) { busy = false; mixing = null; return; }   // left the page: nothing was changed
    }
    const was = places(); busy = false; change(end, was);
  }
  const full = () => { note = 'Every match has somebody in it. Drop them on a player to swap.'; };

  // ── Taps ────────────────────────────────────────────────────────
  root.addEventListener('click', e => {
    if (busy) return;
    if (swallow) { swallow = false; return; }
    const act = e.target.closest('[data-ln]')?.dataset.ln, { slots, size } = o.get();
    if (act === 'shuffle') { shuffle(); return; }
    if (act === 'clear') { change(slots.map(() => null)); return; }
    const t = e.target.closest('.pk-tile'), slot = e.target.closest('.ln-slot'), grip = e.target.closest('.ln-grip');
    note = '';
    if (grip) { pairSheet(Number(grip.dataset.pair)); return; }
    if (picked != null) {
      const x = picked, y = t?.dataset.id;
      if (y === x) { picked = null; render(); return; }
      if (slot) { change(put(slots, x, Number(slot.dataset.slot))); return; }
      if (y) { const next = meet(slots, size, x, y); if (!next && !slots.includes(x) && !slots.includes(y)) { if (size === 1) { picked = y; render(); return; } full(); } change(next); return; }
      if (e.target.closest('[data-bench]')) { change(bench(slots, x)); return; }
      picked = null; render(); return;
    }
    if (t) { picked = t.dataset.id; render(); tileEl(picked)?.focus({ preventScroll: true }); }
    else if (slot) { note = 'Pick a player first, then tap an empty place.'; sayHint(); }
  });
  function pairSheet(m) {
    const { slots, size } = o.get(), ids = membersOf(slots, size, m), n = slots.length / size;
    o.sheet({ title: ids.map(id => o.player(id).name).join(' & '), buttons: [
      ...(m > 0 ? [{ label: 'Play earlier', run: () => change(trade(o.get().slots, size, m, m - 1)) }] : []),
      ...(m < n - 1 ? [{ label: 'Play later', run: () => change(trade(o.get().slots, size, m, m + 1)) }] : []),
      { label: 'Split this pair', danger: true, run: () => change(o.get().slots.map(id => (ids.includes(id) ? null : id))) }, { label: 'Cancel', quiet: true }] });
  }

  // ── Dragging ────────────────────────────────────────────────────
  // What moves is a copy over the page, so the bench can scroll sideways without cutting it off. A bench player lifts
  // as soon as they are pulled up. One in a match needs a short hold, because a quick swipe there scrolls the page.
  root.addEventListener('contextmenu', e => { if (e.target.closest('.pk-tile, .ln-grip')) e.preventDefault(); });
  root.addEventListener('touchmove', e => { if (drag?.up && e.cancelable) e.preventDefault(); }, { passive: false });
  root.addEventListener('pointerdown', e => {
    swallow = false;
    const grip = e.target.closest('.ln-grip'), el = grip ?? e.target.closest('.pk-tile');
    if (!el || busy || drag || e.button) return;
    const box = root.closest('.su-body');
    drag = { el, pair: grip ? Number(grip.dataset.pair) : null, id: el.dataset.id, pid: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, box, touch: e.pointerType === 'touch', pit: !!el.closest('.ln-bench'), wide: !!el.closest('.ln-strip.is-wide') };
    drag.timer = setTimeout(lift, HOLD);
    try { el.setPointerCapture(e.pointerId); } catch { /* already let go */ }
  });
  function lift() {
    const d = drag;
    if (!d || d.up || d.pan) return;
    clearTimeout(d.timer);
    const src = d.pair != null ? d.el.closest('.pk-pill') : d.el, r = src.getBoundingClientRect();
    d.up = true; d.src = src; d.dx = r.left; d.dy = r.top;
    d.ghost = document.body.appendChild(Object.assign(document.createElement('div'), { className: `ln-ghost pk is-${o.colour}` }));
    d.ghost.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
    const copy = src.cloneNode(true); copy.removeAttribute('data-id'); copy.classList.remove('in-pair', 'is-left', 'is-right'); d.ghost.append(copy);
    src.classList.add('is-gone'); root.classList.add('is-dragging'); buzz(8);
    d.frame = requestAnimationFrame(follow);
  }
  const targetAt = (x, y, d) => {
    const under = document.elementsFromPoint(x, y).filter(n => root.contains(n));
    if (d.pair != null) return under.map(n => n.closest('.ln-row')).find(Boolean) ?? null;
    return under.map(n => n.closest('.pk-tile, [data-slot]')).find(n => n && n !== d.el && !n.contains(d.el)) ?? under.map(n => n.closest('[data-bench]')).find(Boolean) ?? between(x, y, under);
  };
  // Let go on the line between two groups, or between two matches: the nearest match, not the bench
  function between(x, y, under) {
    const r = list.getBoundingClientRect();
    if (o.get().size !== 1 || !under.length || y < r.top || y > r.bottom || under.some(n => n.closest('.ln-row'))) return null;
    const away = el => Math.abs(middle(el).y - y), row = [...list.querySelectorAll('.ln-row')].reduce((a, b) => (away(b) < away(a) ? b : a));
    return row.querySelector('.pk-tile, .ln-slot');
  }
  function follow() {
    const d = drag;
    if (!d?.up) return;
    if (d.box && d.moved) {
      const r = d.box.getBoundingClientRect(), low = Math.min(r.bottom, pit.getBoundingClientRect().top), edge = 44, by = d.y < r.top + edge ? d.y - r.top - edge : d.y < low && d.y > low - edge ? d.y - low + edge : 0;
      // Only once they wait there: a drag from the bench always passes through this strip
      if (!by) d.edge = 0; else d.edge ||= performance.now();
      if (by && performance.now() - d.edge > 260) d.box.scrollTop += Math.max(-10, Math.min(10, by / 4));
    }
    d.ghost.style.transform = `translate(${d.x - d.x0}px, ${d.y - d.y0}px) scale(1.06)`;
    const to = d.moved ? targetAt(d.x, d.y, d) : null;
    if (to !== d.over) {
      d.over?.classList.remove('is-over'); to?.classList.add('is-over'); d.over = to;
      const y = to?.dataset.id, { slots, size } = o.get(), solo = y && size === 2 && (slots.includes(y) ? slots[slots.indexOf(y) ^ 1] == null : !slots.includes(d.id));
      sayHint(!to || to === d.el ? undefined : d.pair != null ? (Number(to.dataset.m) === d.pair ? undefined : `Let go to play as match ${Number(to.dataset.m) + 1}.`) : y ? `Let go to ${solo ? 'pair' : 'swap'} ${nameOf(d.id)} ${solo ? 'with' : 'and'} ${nameOf(y)}.`
        : to.dataset.slot != null ? `Let go to put ${nameOf(d.id)} in match ${matchOf(Number(to.dataset.slot), size) + 1}.` : slots.includes(d.id) ? `Let go to rest ${nameOf(d.id)}.` : undefined);
    }
    d.frame = requestAnimationFrame(follow);
  }
  root.addEventListener('pointermove', e => {
    const d = drag;
    if (!d || e.pointerId !== d.pid) return;
    const dy = e.clientY - d.y, mx = Math.abs(e.clientX - d.x0), my = Math.abs(e.clientY - d.y0);
    if (d.pan) d.box.scrollTop -= dy;
    else if (Math.hypot(mx, my) > SLOP) {
      d.moved = true;
      if (!d.up) {
        if (d.touch && d.pit && d.wide && mx > my * 2) { clearTimeout(d.timer); drag = null; return; }   // the bench is being scrolled
        if (d.touch && !d.pit && my > mx && d.box && d.box.scrollHeight > d.box.clientHeight + 4) { d.pan = true; clearTimeout(d.timer); } else lift();
      }
    }
    d.x = e.clientX; d.y = e.clientY;
  });
  function letGo(d) {
    drag = null; clearTimeout(d.timer); cancelAnimationFrame(d.frame);
    d.ghost?.remove(); d.src?.classList.remove('is-gone'); d.over?.classList.remove('is-over'); root.classList.remove('is-dragging');
  }
  function drop(e, ok) {
    const d = drag;
    if (!d || e.pointerId !== d.pid) return;
    const at = d.ghost && middle(d.ghost), was = places(), to = d.over;
    letGo(d);
    if (d.moved || d.pan) { swallow = true; setTimeout(() => { swallow = false; }, 60); }
    if (!d.up) return;
    if (!ok || !d.moved) { render(); return; }
    const { slots, size } = o.get();
    if (d.pair != null) { membersOf(slots, size, d.pair).forEach((id, i) => was.set(id, { x: at.x + (i ? 1 : -1) * d.src.offsetWidth / 4, y: at.y })); change(to ? trade(slots, size, d.pair, Number(to.dataset.m)) : null, was); return; }
    was.set(d.id, at); note = '';
    if (to === d.el) { change(null, was); return; }   // back where it was
    if (!to) { change(slots.includes(d.id) ? bench(slots, d.id) : null, was); return; }
    if (to.dataset.id) { const next = meet(slots, size, d.id, to.dataset.id); if (!next && size === 2 && !slots.includes(d.id) && !slots.includes(to.dataset.id)) full(); change(next, was); return; }
    change(to.dataset.slot != null ? put(slots, d.id, Number(to.dataset.slot)) : bench(slots, d.id), was);
  }
  root.addEventListener('pointerup', e => drop(e, true));
  root.addEventListener('pointercancel', e => drop(e, false));

  return {
    // The page was drawn again. Putting a player down is part of that, so a drag never outlives it.
    mount(el) { if (drag) letGo(drag); el.replaceChildren(root); render(); },
    idle: () => !busy && !drag && picked == null,
  };
}
