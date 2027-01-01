// ================================================================
// LEADERBOARD — js/course-sync.js
// Keeps the courses on this phone in step with the course library.
// The library (Course Admin) is the source of truth. Rules only, no
// storage or network: local.js applies the plan, app.js fetches.
//
// A course on the phone is one of:
//   catalogue: true     a copy of a library course, replaced when it changes
//   provisional: true   asked for by this player, or came with a game, and
//                       not validated yet (sharedId is its server id)
//   neither             the player's own, never touched
// ================================================================

// The courses that came with the app, and what they are in the library
const BUILT_IN = {
  'East Berkshire Golf Course': 'c_229n5fdy', 'Pennard Golf Club': 'c_7d3z9ftf', 'Sandmartins Golf Club': 'c_tbpddv5d',
  'Windlesham Golf Club': 'c_vgwbjb8a', 'Billingbear Park — Old Course': 'c_hunh3qve', 'Downshire Golf Course': 'c_xpaqxr5m',
};
const GAME_COPY_DAYS = 30;
export const MINE = ' (my version)';

const same  = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const num   = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** A course's { latitude, longitude }, or null when it has none that can be used. */
export function coordsOf(c) {
  const latitude = num(c?.latitude), longitude = num(c?.longitude);
  return latitude === null || longitude === null || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 ? null : { latitude, longitude };
}

// A club's logo is a version, 12 characters of the picture's hash. The Worker has the picture
const logoOf = c => (/^[0-9a-f]{12}$/.test(c?.logo ?? '') ? { logo: c.logo } : {});
const FILLER = new Set(['the', 'golf', 'club', 'course', 'courses', 'gc', 'centre', 'center', 'country', 'and', 'links', 'resort']);
const nameKey = s => { const all = String(s ?? '').toLowerCase().replace(/['’]/g, '').split(/[^a-z0-9]+/).filter(Boolean), core = all.filter(w => !FILLER.has(w)); return (core.length ? core : all).join(' '); };
// "Sunningdale Golf Club (Old Course)" and "Billingbear Park - Old Course" are one club each, whichever course is listed
const oneClub = s => String(s ?? '').replace(/\s*\([^)]*\)/g, '').split(/\s+[–—-]\s+/)[0].trim();
/** What a club is called on a board, from its course's name: "Theale Golf Club" is Theale. */
export const clubNameOf = s => { const all = oneClub(s), core = all.replace(/\s+(golf|country|links)(\s+(and|&|golf|country|club|course|centre|center|links))*$/i, ''); return (core && !/^the$/i.test(core) ? core : all).slice(0, 24).trim(); };
/** Every club there is a course for, once each, as { ...course, name }. One with a logo stands for the others. */
export function clubsFrom(courses) {
  const by = new Map();
  for (const c of courses) { const key = clubNameOf(c.name).toLowerCase(), had = by.get(key); if (key && (!had || (!had.logo && c.logo))) by.set(key, { ...c, name: oneClub(c.name) }); }
  return [...by.values()];
}
/** The library course a club plays on, by its name: "East Berks" is East Berkshire Golf Course. null when it could be two clubs. */
export function clubCourse(name, courses) {
  const key = nameKey(name), near = (a, b) => a.length >= 5 && b.startsWith(a);
  if (!key) return null;
  const lib = courses.filter(c => c.catalogue).map(c => [nameKey(c.name), c]), exact = lib.filter(([k]) => k === key), hits = exact.length ? exact : lib.filter(([k]) => near(key, k) || near(`${k} `, key));
  return new Set(hits.map(([k]) => k)).size === 1 ? (hits.find(([, c]) => c.logo) ?? hits[0])[1] : null;
}

/** A tee as the app stores it, or null when its card can't be played from. */
export function cleanTee(t) {
  const whole = a => Array.isArray(a) && [9, 18].includes(a.length) && a.every(n => Number.isInteger(Number(n)) && Number(n) > 0);
  if (!t?.name || !whole(t.par) || !whole(t.si) || t.par.length !== t.si.length) return null;
  return {
    name: String(t.name), color: t.color || null, courseRating: num(t.courseRating), slopeRating: num(t.slopeRating),
    yards: Array.isArray(t.yards) ? t.par.map((_, i) => num(t.yards[i])) : t.par.map(() => null),   // some older cards hold only a total
    si: t.si.map(Number), par: t.par.map(Number),
  };
}

/** A library course as the app stores it, or null when none of its tees can be used. */
export function cleanCourse(c) {
  const tees = (Array.isArray(c?.tees) ? c.tees : []).map(cleanTee).filter(Boolean);
  if (!c?.id || !c.name || !tees.length) return null;
  const where = [c.location, c.town, c.country].map(v => String(v ?? '').trim()).filter(Boolean);
  return { sharedId: String(c.id), name: String(c.name).trim(), location: where.filter((v, i) => where.indexOf(v) === i).join(', ') || null, town: null, country: null, ...coordsOf(c), ...logoOf(c), tees, version: c.version ?? 1 };
}

const card = tees => (tees ?? []).map(t => [t.name, t.par, t.si, num(t.courseRating), num(t.slopeRating), (t.yards ?? []).some(y => num(y) != null) ? t.yards.map(num) : 0]);
/** What matters about a course, to tell whether anyone has changed it. */
export const courseMark = c => JSON.stringify([c.name, card(c.tees)]);

// Still what the app shipped with: nothing filled in or altered since
const asShipped = (c, seed) => c.tees?.length === seed.tees.length && c.tees.every(t => {
  const s = seed.tees.find(x => x.name === t.name), blankOr = k => num(t[k]) == null || num(t[k]) === num(s[k]);
  return s && equal(t.par, s.par) && equal(t.si, s.si) && blankOr('courseRating') && blankOr('slopeRating')
    && (!(t.yards ?? []).some(y => num(y) != null) || equal(t.yards, s.yards));
});
const untouched = (c, lib, seed) => c.catalogue || c.provisional || c.mark === courseMark(c)
  || equal(card(c.tees), card(lib.tees)) || (!!seed && asShipped(c, seed))
  || (!c.mark && !!c.sharedId && Math.abs(new Date(c.updatedAt) - new Date(c.createdAt)) < 2000);   // added from the library and left alone

/**
 * local:   the courses on the phone
 * library: every approved course (raw), or null to leave library copies as they are
 * mine:    [{ id, status, version, course, checked, replacedBy }] this player asked for, or null
 * seeds:   the courses the app ships with
 * home:    the player's home course; used: every id that friends or the player call home
 * Returns { put, del, moved: { oldId: newId }, was: { id: [tee names before] }, corrected: [names] }.
 * corrected: courses this player asked for whose card has a new version since the phone last looked.
 */
export function planCourses({ local, library = null, mine = null, seeds = [], home = null, used = new Set(), now = Date.now() }) {
  const all = new Map(local.map(c => [c.id, c])), start = new Map(all), moved = {};
  const libs = library && library.map(cleanCourse).filter(Boolean);
  const stamp = new Date(now).toISOString();
  const set  = c => all.set(c.id, c);
  const drop = (id, to = null) => { all.delete(id); if (to) moved[id] = to; };
  const own  = ({ catalogue, provisional, mine: _m, viaGame, mark, checked, ...c }) => ({ ...c, sharedId: null });
  const copyOf = (lib, old, extra) => {
    const next = { ...lib, id: old?.id ?? lib.sharedId, isDefault: old?.isDefault ?? false, ...extra, createdAt: old?.createdAt ?? stamp };
    set(old && equal({ ...next, updatedAt: old.updatedAt }, old) ? old : { ...next, updatedAt: stamp });
  };

  if (libs?.length) {
    const ids = new Set(libs.map(l => l.sharedId));
    const linked = c => [c.sharedId, c.sharedId ? null : BUILT_IN[c.name]].find(id => ids.has(id)) ?? null;
    for (const lib of libs) {
      const mates = [...all.values()].filter(c => linked(c) === lib.sharedId || (!linked(c) && !c.provisional && same(c.name, lib.name)));
      const seed  = c => (c.sharedId ? null : seeds.find(s => s.name === c.name));
      const clean = mates.filter(c => untouched(c, lib, seed(c)));
      const keep  = clean.find(c => c.id === home) ?? clean.find(c => c.catalogue) ?? clean[0] ?? null;
      for (const c of mates) {
        if (c === keep) continue;
        if (clean.includes(c)) drop(c.id, keep.id);
        else set({ ...own(c), name: c.name.endsWith(MINE) ? c.name : c.name + MINE, updatedAt: stamp });
      }
      copyOf(lib, keep, { catalogue: true });
    }
    // Taken out of the library
    for (const c of [...all.values()]) if (c.catalogue && !ids.has(c.sharedId)) used.has(c.id) ? set(own(c)) : drop(c.id);
  }

  const inLibrary = id => [...all.values()].find(c => c.catalogue && c.sharedId === id);
  for (const m of mine ?? []) {
    const held = [...all.values()].find(c => c.provisional && c.sharedId === m.id);
    if (['provisional', 'awaiting-validation'].includes(m.status)) {
      const c = cleanCourse({ ...m.course, id: m.id, version: m.version });
      if (c && !inLibrary(m.id)) copyOf(c, held, { provisional: true, mine: true, checked: !!m.checked });
    } else if (held && m.replacedBy && inLibrary(m.replacedBy)) drop(held.id, inLibrary(m.replacedBy).id);
    else if (held && m.status === 'rejected') used.has(held.id) ? set(own(held)) : drop(held.id);
  }
  // No longer on this player's list, because the request was joined to another one
  const listed = mine && new Set(mine.map(m => m.id));
  for (const c of [...all.values()]) if (listed && c.provisional && c.mine && !listed.has(c.sharedId)) used.has(c.id) ? set(own(c)) : drop(c.id);
  // Copies that came with somebody else's game don't stay for ever
  for (const c of [...all.values()]) {
    if (c.provisional && !c.mine && !used.has(c.id) && now - new Date(c.createdAt) > GAME_COPY_DAYS * 864e5) drop(c.id);
  }

  const put = [...all.values()].filter(c => !equal(c, start.get(c.id)));
  const asked = new Set((mine ?? []).flatMap(m => [m.id, m.replacedBy]));
  const newer = c => { const old = start.get(c.id); return old?.sharedId === c.sharedId && asked.has(c.sharedId) && c.version > (old.version ?? 1); };
  return {
    corrected: put.filter(newer).map(c => c.name), put, del: [...start.keys()].filter(id => !all.has(id)), moved,
    was: Object.fromEntries([...put.filter(c => start.has(c.id)).map(c => [c.id, start.get(c.id)]), ...Object.keys(moved).map(id => [id, start.get(id)])].map(([id, c]) => [id, (c.tees ?? []).map(t => t.name)])),
  };
}

/** Point a setup at the same course and tees after a sync. Tees are held by position, so go by name. */
export function followSetup(setup, { moved, was }, courses) {
  if (!setup?.courseId || !(setup.courseId in was)) return false;
  const names = was[setup.courseId], from = setup.courseId;
  const to = moved[from] ?? from, tees = courses.find(c => c.id === to)?.tees;
  if (!tees) return false;
  const at = i => { const k = tees.findIndex(t => t.name === names[i]); return k >= 0 ? k : tees.findIndex(t => t.name.startsWith(names[i] + ' (')); };   // "White" is now "White (Men)"
  setup.courseId = to;
  if (setup.teeIdx != null) setup.teeIdx = Math.max(0, at(setup.teeIdx));
  for (const p of setup.players ?? []) {
    if (p.teeIdx == null || p.teeCourseId !== from) continue;
    p.teeCourseId = to;
    p.teeIdx = at(p.teeIdx) >= 0 ? at(p.teeIdx) : null;
  }
  return true;
}

/** Whether to show the "Provisional" badge: an approved course loses it everywhere, even on older snapshots. */
export const isProvisional = (c, courses) => !!c?.provisional && !courses.some(x => x.catalogue && x.sharedId === (c.sharedId ?? c.id));

/** The part of a course that goes with a round or a tournament, so later corrections never change it. */
export const cardOf = (c, tees) => ({
  sharedId: c.sharedId ?? null, name: c.name, version: c.version ?? 1, ...(c.provisional ? { provisional: true } : {}),
  tees: tees.map(t => ({ name: t.name, color: t.color ?? null, par: [...t.par], si: [...t.si], yards: t.yards?.some(y => y) ? [...t.yards] : null, courseRating: t.courseRating ?? null, slopeRating: t.slopeRating ?? null })),
});
