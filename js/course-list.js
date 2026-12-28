// ================================================================
// LEADERBOARD — js/course-list.js
// The course list used by every course picker: A–Z or Nearest, and a search box.
// The player's position is only ever held in memory here, to work out distances on the
// phone. It is never sent anywhere and never saved. Only the chosen sort is remembered.
// ================================================================

import { coordsOf, MINE } from './course-sync.js?v=20261228a';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Courses that come with the app but aren't in the library, so no position arrives for them
const BUILT_IN_PINS = {
  'Neath Golf Club': { latitude: 51.6844, longitude: -3.7918 },
  'Peterstone Lakes Golf Course': { latitude: 51.5223, longitude: -3.0391 },
  'Billingbear Park — New Course (Par 3)': { latitude: 51.4437, longitude: -0.8124 },
};

// ── Pure parts, tested in tests/course-list.test.mjs ─────────────

/** What a course is filed under: "The Grove" goes with the Gs. */
const filed = c => String(c.name ?? '').trim().replace(/^the\s+/i, '');
const byName = (a, b) => filed(a).localeCompare(filed(b), 'en', { sensitivity: 'base', numeric: true });

/** Where a course is, or null. A player's own version is where the course it was made from is. */
export function whereIs(c, all = []) {
  const at = coordsOf(c) ?? BUILT_IN_PINS[c.name];
  if (at || !c.name?.endsWith(MINE)) return at ?? null;
  const from = all.find(x => x !== c && x.name === c.name.slice(0, -MINE.length));
  return from ? coordsOf(from) ?? BUILT_IN_PINS[from.name] ?? null : null;
}

/** Straight-line miles between two { latitude, longitude } (haversine). */
export function milesBetween(a, b) {
  const rad = d => d * Math.PI / 180, dLat = rad(b.latitude - a.latitude), dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * 3958.7613 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "4.2 mi" under ten miles, "12 mi" above. */
export function milesText(m) {
  const tenths = Math.round(m * 10) / 10;
  return `${tenths < 10 ? tenths.toFixed(1) : Math.round(m)} mi`;
}

/** [{ course, miles }] in A–Z order, or nearest first when `here` is given. No position: last, A–Z, miles null. */
export function orderCourses(courses, here = null) {
  const rows = [...courses].sort(byName).map(course => {
    const at = here && whereIs(course, courses);
    return { course, miles: at ? milesBetween(here, at) : null };
  });
  return here ? rows.sort((a, b) => (a.miles ?? Infinity) - (b.miles ?? Infinity) || 0) : rows;
}

export const matches = (c, q) => [c.name, c.location, c.town, c.country].filter(Boolean).join(' ').toLowerCase().includes(String(q ?? '').trim().toLowerCase());

/** A course's name for a row, with how far it is when that is known. */
export const nameHtml = (c, miles) => `${esc(c.name)}${miles == null ? '' : `&nbsp;· <span class="cl-mi">${milesText(miles)}</span>`}`;

// ── Which sort, and where the player is ──────────────────────────
const SORT_KEY = 'lb-course-sort', FRESH = 5 * 60000;
let sort = (() => { try { return localStorage.getItem(SORT_KEY) === 'near' ? 'near' : 'az'; } catch { return 'az'; } })();
let here = null, hereAt = 0;      // memory only
let state = '';                   // '' | 'busy' | 'failed' | 'ask'
let turn = 0;
const lists = new Map();          // element -> its list
const redrawAll = () => { for (const [el, l] of lists) el.isConnected ? l.draw() : lists.delete(el); };
const keepSort = s => { sort = s; try { localStorage.setItem(SORT_KEY, s); } catch {} };

/** One look at where the phone is. A choice of Nearest is only remembered once it has worked. */
function locate() {
  const mine = ++turn;
  state = here ? '' : 'busy';
  const done = p => {
    if (mine !== turn) return;
    if (p) { here = { latitude: p.coords.latitude, longitude: p.coords.longitude }; hereAt = Date.now(); keepSort('near'); }
    state = here ? '' : 'failed';
    redrawAll();
  };
  redrawAll();
  if (!navigator.geolocation) return done(null);
  navigator.geolocation.getCurrentPosition(done, () => done(null), { timeout: 8000, maximumAge: FRESH, enableHighAccuracy: false });
}
function chooseSort(s) {
  if (s === 'near') {
    if (here) keepSort('near');
    if (here && Date.now() - hereAt < FRESH) { state = ''; redrawAll(); } else locate();
  } else { turn++; state = ''; keepSort('az'); redrawAll(); }
}
/** A list has opened with Nearest remembered. Carry on without a prompt if it is allowed, or offer a button. */
async function resume() {
  if (sort !== 'near' || state === 'busy' || (here && Date.now() - hereAt < FRESH)) return;
  if (here) return locate();
  state = 'ask';
  const allowed = await navigator.permissions?.query({ name: 'geolocation' }).then(p => p.state, () => null);
  if (sort !== 'near' || here || state !== 'ask') return;
  if (allowed === 'granted') locate();
  else if (allowed === 'denied') { state = 'failed'; redrawAll(); }
}

const NOTES = {
  busy: '<p class="cl-note">Finding where you are…</p>',
  failed: '<p class="cl-note">Location unavailable — showing A–Z. You can allow location in your browser settings. <button type="button" data-cl-near>Retry</button></p>',
  ask: '<p class="cl-note">Showing A–Z until we know where you are. <button type="button" data-cl-near>Use my location</button></p>',
};

/**
 * Fills el with the sort buttons, search box and list.
 * courses(): what to list. row(course, nameHtml, miles): one row's HTML; give it data-course="<id>" for pick.
 * pick(course): a row was tapped. wire(listEl): after each draw. q / onQ: the search text, if the page keeps it.
 * search: false leaves the search box to the page. card: the class around the rows.
 * Returns { draw }, to call when the courses have changed.
 */
export function courseList(el, { courses, row, pick, wire, q = '', onQ, search = true, card = 'su-card', none = 'No courses found.' }) {
  el.innerHTML = `<div class="su-seg cl-sort" role="group" aria-label="Sort courses">
      <button type="button" data-cl="az">A–Z</button><button type="button" data-cl="near">Nearest</button></div>
    <div data-cl-note aria-live="polite"></div>
    ${search ? '<label class="su-field"><input type="search" data-cl-q placeholder="Search by course or town" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Search courses"></label>' : ''}
    <div class="cl-list"></div>`;
  const list = el.querySelector('.cl-list'), box = el.querySelector('[data-cl-q]'), note = el.querySelector('[data-cl-note]');
  if (box) { box.value = q; box.addEventListener('input', () => { q = box.value; onQ?.(q); draw(); }); }
  function draw() {
    const near = sort === 'near' && here, on = state === 'busy' || state === 'ask' || near ? 'near' : 'az';
    el.querySelectorAll('[data-cl]').forEach(b => { b.classList.toggle('active', b.dataset.cl === on); b.setAttribute('aria-pressed', String(b.dataset.cl === on)); });
    note.innerHTML = NOTES[state] ?? '';
    const rows = orderCourses(courses(), near ? here : null).filter(r => !search || matches(r.course, q));
    list.innerHTML = rows.length ? `<div class="${card}">${rows.map(r => row(r.course, nameHtml(r.course, r.miles), r.miles)).join('')}</div>` : none && `<p class="cl-none">${none}</p>`;
    wire?.(list);
  }
  el.onclick = e => {
    const s = e.target.closest('[data-cl]'), c = pick && e.target.closest('[data-course]');
    if (s) chooseSort(s.dataset.cl);
    else if (e.target.closest('[data-cl-near]')) chooseSort('near');
    else if (c) pick(courses().find(x => String(x.id) === c.dataset.course));
  };
  lists.set(el, { draw });
  resume();
  draw();
  return { draw };
}
