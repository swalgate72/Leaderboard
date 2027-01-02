// ================================================================
// LEADERBOARD — js/setup-ui.js
// The pieces every setup screen is built from: a casual round, a tournament and a Ryder Cup.
// Page parts are functions that return HTML. Movement is at the bottom, and all of it is
// skipped when the phone asks for reduced motion.
//
// The rules these keep (Steve, 29 Dec 2026):
//  - Lime is the one button that moves you forward. Nothing else on a page is lime.
//  - A button that can't be used looks it, and the line under it says why: footer() and gate().
//  - Pair A is violet and Pair B is orange from the moment they are made: classes is-a and is-b.
//  - What changes is seen to change: num() for figures, data-flip for things that move.
// ================================================================

import { TABS } from './formats.js?v=20270102c';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const initials = name => String(name ?? '').split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase() || '–';
export const list = names => (names.length < 2 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
export const chevron = '<svg class="su-chev" viewBox="0 0 24 24" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>';
export const PAIR_NAMES = ['Pair A', 'Pair B'];
export const pairTone = i => ` is-${'ab'[i] ?? 'a'}`;

// ── Page parts ───────────────────────────────────────────────────
export const stepBar = (step, name) => `<div class="su-steps" aria-hidden="true">${[1, 2, 3, 4, 5, 6].map(i => `<i class="${i <= step ? 'on' : ''}"></i>`).join('')}</div><div class="su-step">${stepText(step, name)}</div>`;
export const stepText = (step, name) => `Step ${step} of 6, ${name}`;
export const label = (text, right = '') => `<div class="su-label"><span>${text}</span>${right ? `<span>${right}</span>` : ''}</div>`;
export const seg = (key, items, value) => `<div class="su-seg" data-seg="${key}">${items.map(([v, t]) => `<button type="button" data-v="${esc(v)}" class="${String(v) === String(value) ? 'active' : ''}" aria-pressed="${String(v) === String(value)}">${esc(t)}</button>`).join('')}</div>`;
/** The way forward. why = what is still missing: the button is off and says so. start = the dark button that begins a round. */
export const footer = (text, { why = '', note = '', a = 'next', start = false } = {}) => `<footer class="su-foot"><button type="button" class="su-next${start ? ' is-start' : ''}" data-next data-a="${a}"${why ? ' disabled' : ''}>${start ? FLAG : ''}${esc(text)}</button><small data-note="${esc(note)}">${esc(why || note)}</small></footer>`;
/** Turns the forward button on or off while someone types, without drawing the page again. */
export function gate(root, why = '') {
  const btn = root?.querySelector('.su-foot .su-next, .su-sheet .su-next'), say = root?.querySelector('.su-foot small, [data-why]');
  if (btn) btn.disabled = !!why;
  if (say) say.textContent = why || (say.dataset.note ?? '');
}
export const avatar = (name, tone = '') => `<span class="gi-avatar${tone}">${esc(initials(name))}</span>`;
/** A person in a list. key keeps track of them as they move from a list to a place in the game. */
export const personRow = ({ name, sub, action = '', lead = '', tone = '', flip = true, attrs = '' }) => `<div class="su-row"${flip ? ` data-flip="p:${esc(name)}"` : ''}${attrs}>${lead}${avatar(name, tone)}<span class="su-id"><b>${esc(name)}</b><small>${sub}</small></span>${action}</div>`;
/** An answer already given, with a way back to change it. */
export const answer = (k, v, to) => `<div class="su-row"><span class="su-id"><small>${k}</small><b>${v}</b></span>${to == null ? '' : `<button type="button" class="su-pill" data-a="edit" data-v="${esc(to)}" data-edit="${esc(to)}" aria-label="Edit ${esc(k.toLowerCase())}">Edit</button>`}</div>`;
/** A figure that counts to its new value when it changes. */
export const num = (key, text) => `<span class="su-num" data-num="${esc(key)}">${esc(text)}</span>`;

// ── The list of games ────────────────────────────────────────────
const line = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICONS = {
  match:      line('<path d="M5 21V4l6 3-6 3M19 21V4l-6 3 6 3"/>'),
  wolf:       line('<path d="M4 3l5 4.500h6L20 3v9.500l-3.5 4.500L12 21.5 7.5 17 4 12.500zM8.5 11.500l1.5 1M15.5 11.500l-1.5 1"/>'),
  rowan:      line('<circle cx="6" cy="12" r="3.5"/><circle cx="18" cy="6.5" r="3"/><circle cx="18" cy="17.5" r="3"/><path d="M12 5v14" stroke-dasharray="2 3"/>'),
  split6:     line('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M9 8.500v.01M9 12v.01M9 15.500v.01M15 8.500v.01M15 12v.01M15 15.500v.01" stroke-width="3"/>'),
  stableford: line('<path d="M12 3.500l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.900L3.5 9.700l5.9-.800z"/>'),
  stroke:     line('<path d="M6 5v14M10 5v14M14 5v14M18 5v14M3 16L21 8"/>'),
  skins:      line('<ellipse cx="12" cy="6.5" rx="7" ry="3"/><path d="M5 6.500v5.500c0 1.7 3.1 3 7 3s7-1.3 7-3V6.500M5 12v5.500c0 1.7 3.1 3 7 3s7-1.3 7-3V12"/>'),
  itc:        line('<path d="M7 3v10h10M7 13v8M17 13v8M7 17h10"/>'),
  betterball: line('<circle cx="10" cy="10" r="6.5"/><path d="M7 10.200l2.2 2.2L13.200 8"/><circle cx="18.5" cy="18.5" r="2.5" stroke-dasharray="2 1.900"/>'),
  daytona:    line('<path d="M10 5H5v6c3.5-1.5 6 0 6 3.500S8 20 4.5 18.500M19 5c-3 1.5-5 5-5 9.500a3 3 0 1 0 3-3c-1.5 0-2.5.8-3 2"/>'),
  shamble:    line('<path d="M3 18C6 8 12 6 15 10"/><circle cx="17" cy="13" r="2.5"/><path d="M19 19h2M13 19h2"/>'),
  csm:        line('<path d="M18 7.500V4H6l7 8-7 8h12v-3.5"/>'),
  scramble:   line('<path d="M4 4l5.5 5.500M20 4l-5.5 5.500M4 20l5.5-5.500M20 20l-5.5-5.5"/><circle cx="12" cy="12" r="1.8"/>'),
  shamble2:   line('<path d="M3 13C5.5 5 11 4 14 7.500"/><circle cx="8" cy="18" r="2.5"/><circle cx="17.5" cy="13.5" r="2.5"/>'),
  scramble2:  line('<path d="M3 12h5M5.5 9.500L8 12l-2.5 2.5M21 12h-5M18.5 9.500L16 12l2.5 2.5"/><circle cx="12" cy="12" r="1.8"/><path d="M12 3v3.500M12 17.500V21"/>'),
  foursomes:  line('<path d="M5 9h13l-3.5-4M19 15H6l3.5 4"/>'),
  greensomes: line('<path d="M5 20C5 12 12 14 12 7M19 20c0-8-7-6-7-13M9 6.500L12 3l3 3.5"/>'),
  best2:      line('<path d="M4 20v-9h4v9M10 20V5h4v15"/><path d="M16 20v-5h4v5" stroke-dasharray="2 2.5"/>'),
};
export const gameIcon = g => ICONS[g.id] ?? ICONS[g.id.replace(/2$/, '')] ?? ICONS.stableford;
const FLAG = '<svg class="su-flag" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21.500V3" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><path d="M7 4l12 4-12 4.500z" fill="#d9ff62"/></svg>';

function gameCard(g, on) {
  return `<div class="game-card${on ? ' is-on' : ''}"><button type="button" class="game-go" data-a="game" data-v="${g.id}" data-game="${g.id}"${on ? ' aria-current="true"' : ''}>
      <span class="game-ico is-${g.tone}">${gameIcon(g)}</span>
      <span class="su-id"><b>${g.title}</b><span class="game-line">${g.line}</span><span class="game-tags"><em>${g.win}</em><i>Best for ${g.best}</i></span></span><span class="game-tick" aria-hidden="true">${line('<path d="M5 12.500l4.5 4.500L19 7.5"/>')}</span></button>
    <button type="button" class="info-btn is-ghost" data-a="info" data-v="${g.id}" data-info="${g.id}" aria-label="${g.title} rules">i</button></div>`;
}
/** games: the ones that can be played. tab: the kind showing. on: the one chosen. last: the one played last time. */
export function gameList({ games, tab, on = null, last = null }) {
  const tabs = TABS.map(t => ({ ...t, games: games.filter(g => g.tab === t.id) })).filter(t => t.games.length), now = tabs.find(t => t.id === tab) ?? tabs[0], was = games.find(g => g.id === last);
  return `${was ? `${label('Last played')}${gameCard(was, was.id === on)}${label('All games')}` : ''}
    ${tabs.length > 1 ? `<div class="su-seg su-tabs" role="tablist">${tabs.map(t => `<button type="button" role="tab" class="${t === now ? 'active' : ''}" aria-selected="${t === now}" data-a="tab" data-v="${t.id}" data-tab="${t.id}">${t.label}<small>${t.games.length}</small></button>`).join('')}</div>` : ''}
    <div data-flip="tab:${now.id}">${now.games.map(g => gameCard(g, g.id === on)).join('')}</div>`;
}
/** A row was tapped: tick it, then carry on. */
export function ticked(btn, go) {
  const card = btn.closest('.game-card'), page = card.closest('.su-body');
  if (page.classList.contains('is-picking')) return;
  page.classList.add('is-picking');
  page.querySelectorAll('.game-card').forEach(c => c.classList.toggle('is-on', c === card));
  if (calm()) { go(); return; }
  card.querySelector('.game-tick').animate([{ transform: 'scale(0)' }, { transform: 'scale(1.25)', offset: .6 }, { transform: 'none' }], { duration: 230, easing: 'ease-out' });
  setTimeout(() => { if (card.isConnected) go(); }, 260);
}

// ── Shots, hole by hole ──────────────────────────────────────────
/** One mark for each shot, over the number of the hole it falls on. u: a row of shotsByHole() in js/setup.js. */
export function shotStrip(u, offset, count) {
  const at = new Map(Object.entries(u.on).flatMap(([n, holes]) => holes.map(h => [h, Number(n)])));
  const words = Object.entries(u.on).sort((a, b) => b[0] - a[0]).map(([n, holes]) => `${plural(Number(n), 'shot')} on ${holes.length > 1 ? 'holes' : 'hole'} ${list(holes.map(String))}`).join('. ') || 'No shots on any hole';
  return `<div class="su-strip" style="--most:${Math.max(1, ...at.values())}" role="img" aria-label="${words}">${Array.from({ length: count }, (_, i) => { const h = offset + i + 1, n = at.get(h) ?? 0; return `<span data-hole="${h}" data-shots="${n}"><i>${'<b></b>'.repeat(n)}</i>${h}</span>`; }).join('')}</div>`;
}

// ================================================================
// MOVEMENT. Only ever transform, opacity and colour.
// ================================================================
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const run = (el, frames, ms, easing = 'cubic-bezier(.3,1.2,.5,1)') => el.animate(frames, { duration: ms, easing });
const seen = r => r.width && r.bottom > -40 && r.top < innerHeight + 40;

/**
 * Remember where things are, just before a page is drawn again. Give the answer to redrawn().
 * data-flip="key"  glides from where the same key was, or fades in when it is new to the page
 * data-out         also fades out when it goes
 * data-num="key"   counts from its last value and lights up
 */
export function beforeDraw(el) {
  const at = new Map(), nums = new Map();
  if (el.classList.contains('active')) {
    // The same thing can be on a page twice. The one that was tapped is the one that moves.
    const all = [...el.querySelectorAll('[data-flip]')].sort((a, b) => !!b.dataset.tapped - !!a.dataset.tapped);
    all.forEach(n => { if (!at.has(n.dataset.flip)) at.set(n.dataset.flip, { r: n.getBoundingClientRect(), n }); });
    el.querySelectorAll('[data-num]').forEach(n => nums.set(n.dataset.num, n.dataset.to ?? n.textContent));
  }
  return { at, nums };
}
/** same: this is the page that was showing before, so what is new has just been added. */
export function redrawn(el, was, { same = false } = {}) {
  el.querySelectorAll('[data-num]').forEach(n => { const old = was.nums.get(n.dataset.num); if (old != null && old !== n.textContent) countTo(n, old); });
  if (calm()) return;
  const now = new Set();
  [...el.querySelectorAll('[data-flip]')].forEach(n => {
    const key = n.dataset.flip, old = was.at.get(key), r = n.getBoundingClientRect();
    if (now.has(key)) return;
    now.add(key);
    if (!seen(r)) return;
    if (!old) { if (same) run(n, [{ opacity: 0, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }], 240, 'ease-out'); return; }
    const dx = old.r.left + old.r.width / 2 - r.left - r.width / 2, dy = old.r.top + old.r.height / 2 - r.top - r.height / 2;
    if (!seen(old.r) || Math.hypot(dx, dy) < 2) return;
    // From a list into its place: over the top of everything else on the way
    n.classList.add('is-moving');
    run(n, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], 360).finished.catch(() => {}).then(() => n.classList.remove('is-moving'));
  });
  if (same) was.at.forEach(({ r, n }, key) => {
    if (now.has(key) || !('out' in n.dataset) || !seen(r)) return;
    // What went is shown once more while it fades, out of reach of taps and of anything that looks things up by id
    n.removeAttribute('id'); n.querySelectorAll('[id]').forEach(x => x.removeAttribute('id'));
    n.inert = true;
    Object.assign(n.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, margin: 0, zIndex: 40, pointerEvents: 'none' });
    document.body.append(n);
    run(n, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.94)' }], 190, 'ease-in').finished.catch(() => {}).then(() => n.remove());
  });
}

/** Only a figure that has changed: count to it, and light it up for a moment. */
export function countTo(el, from) {
  const to = el.textContent, read = s => { const m = String(s).match(/^([^\d]*)(\d[\d,]*(?:\.\d)?)(.*)$/); return m && { pre: m[1], v: Number(m[2].replace(/,/g, '')), post: m[3], dp: m[2].includes('.') ? 1 : 0, comma: m[2].includes(',') || Number(m[2]) > 9999 }; };
  const a = read(from), b = read(to);
  el.classList.remove('is-changed'); void el.offsetWidth; el.classList.add('is-changed');
  if (calm() || !a || !b) return;
  el.dataset.to = to;
  const t0 = performance.now(), ms = 420;
  const step = t => {
    if (!el.isConnected) return;
    const k = Math.min(1, (t - t0) / ms), v = a.v + (b.v - a.v) * (1 - (1 - k) ** 3);
    if (k === 1) { el.textContent = to; delete el.dataset.to; return; }
    const n = b.dp ? v.toFixed(1) : String(Math.round(v));
    el.textContent = `${b.pre}${b.comma ? Number(n).toLocaleString('en-GB') : n}${b.post}`;
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** The shuffle from Pick the pairs, for anything on a page. Resolves when they stop, ready for the page to be drawn. */
export async function shuffleMotion(els, hops = 3) {
  if (calm() || els.length < 2) return;
  const mid = els.map(e => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  let now = els.map((_, i) => i);
  const go = (i, to) => `translate(${mid[to][0] - mid[i][0]}px, ${mid[to][1] - mid[i][1]}px)`;
  for (let h = 0; h < hops; h++) {
    const to = els.map((_, i) => i);
    for (let i = to.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [to[i], to[j]] = [to[j], to[i]]; }
    await Promise.all(els.map((e, i) => e.animate([{ transform: go(i, now[i]) }, { transform: `translate(${(mid[now[i]][0] + mid[to[i]][0]) / 2 - mid[i][0]}px, ${(mid[now[i]][1] + mid[to[i]][1]) / 2 - mid[i][1]}px) rotate(${i % 2 ? 3 : -3}deg) scale(1.05)` }, { transform: go(i, to[i]) }], { duration: 215, easing: 'ease-in-out', fill: 'forwards' }).finished.catch(() => {})));
    now = to;
  }
}

/** A picture carried from one page to the next. from: its place on the page before. */
export function carry(svg, from, to) {
  if (calm() || !svg || !to || !from.width) return;
  const r = to.getBoundingClientRect(), el = document.body.appendChild(svg.cloneNode(true)), k = Math.min(1, 22 / from.height);
  Object.assign(el.style, { position: 'fixed', left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`, zIndex: 300, pointerEvents: 'none', transformOrigin: '0 0', fill: 'var(--accent)' });
  run(el, [{ transform: 'none', opacity: 1 }, { transform: `translate(${r.left - from.left}px, ${r.top - from.top}px) scale(${k})`, opacity: 1, offset: .8, fill: '#fff' }, { transform: `translate(${r.left - from.left}px, ${r.top - from.top}px) scale(${k})`, opacity: 0, fill: '#fff' }], 420, 'cubic-bezier(.4,0,.2,1)').finished.catch(() => {}).then(() => el.remove());
}

/** Teeing off: a flag goes up. */
export function teeOffCheer(colours) {
  if (calm()) return;
  const el = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'su-cheer' }));
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `${FLAG}${'<i></i>'.repeat(30)}`;
  run(el.querySelector('svg'), [{ transform: 'translateY(60px) scale(.5)', opacity: 0 }, { transform: 'translateY(0) scale(1.08)', opacity: 1, offset: .3 }, { transform: 'none', opacity: 1, offset: .75 }, { transform: 'translateY(-14px)', opacity: 0 }], 1150, 'ease-out');
  el.querySelectorAll('i').forEach((p, i) => {
    const a = (i / 30) * Math.PI * 2, d = 90 + (i * 47) % 110, x = Math.cos(a) * d, y = Math.sin(a) * d * .8;
    p.style.background = colours[i % colours.length];
    p.animate([{ transform: 'translate(0,0) scale(.3)', opacity: 0 }, { opacity: 1, offset: .15 }, { transform: `translate(${x}px, ${y - 50}px) rotate(${i * 50}deg)`, opacity: 1, offset: .55 }, { transform: `translate(${x * 1.15}px, ${y + 90}px) rotate(${i * 95}deg)`, opacity: 0 }], { duration: 950, delay: 170, easing: 'cubic-bezier(.2,.7,.4,1)', fill: 'both' });
  });
  setTimeout(() => el.remove(), 1200);
}

/** Drag a row by its handle, or use the arrow keys on it. done(from, to). */
export function dragOrder(box, done, { row = '.cup-line', grip = '.cup-grip', gap = 7 } = {}) {
  box?.querySelectorAll(grip).forEach(g => {
    const line = g.closest(row), rows = [...box.querySelectorAll(row)], from = rows.indexOf(line);
    g.addEventListener('keydown', e => { const by = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (by && rows[from + by]) { e.preventDefault(); done(from, from + by); } });
    g.addEventListener('pointerdown', e => {
      const y0 = e.clientY, mids = rows.map(r => { const b = r.getBoundingClientRect(); return b.top + b.height / 2; });
      let to = from;
      e.preventDefault(); g.setPointerCapture(e.pointerId); line.classList.add('is-drag');
      const move = m => { const y = mids[from] + m.clientY - y0; line.style.transform = `translateY(${m.clientY - y0}px)`; to = mids.filter((v, i) => (i < from ? v < y : i > from && v < y)).length; rows.forEach((r, i) => { if (r !== line) r.style.transform = i > from && i <= to ? `translateY(-${line.offsetHeight + gap}px)` : i < from && i >= to ? `translateY(${line.offsetHeight + gap}px)` : ''; }); };
      const end = () => { g.removeEventListener('pointermove', move); rows.forEach(r => { r.style.transform = ''; }); line.classList.remove('is-drag'); done(from, to); };
      g.addEventListener('pointermove', move); g.addEventListener('pointerup', end, { once: true }); g.addEventListener('pointercancel', () => { to = from; end(); }, { once: true });
    });
  });
}
