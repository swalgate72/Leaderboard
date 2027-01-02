// ================================================================
// LEADERBOARD — js/handicap-file.js
// Reading a club's list of players and handicaps, as exported from its handicap system (Intelligent Golf and others)
// or pasted in, and working out what it would change. Pure functions, tested in tests/handicap-file.test.mjs.
// The pages are in js/club.js. Nothing is changed until someone has seen the preview and confirmed it.
// ================================================================

const plain = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const tidy = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const sameName = (a, b) => tidy(a).toLowerCase() === tidy(b).toLowerCase();

// Best heading first: a course or playing handicap is never taken for an index
const HEADS = {
  hcp: [/^(whs)?(handicap|hcp)?index(value)?$/, /^(current|latest|whs)(handicap|hcp)?index$/, /^hi$/, /^(exact|whs|current)(handicap|hcp)$/, /^exact$/, /^(handicap|hcp|hcap)$/],
  cdh: [/^cdh/, /cdh(id|no|number)?$/, /^whs(id|no|number)$/],
  email: [/^(primary|home|member)?e?mail(address)?$/],
  name: [/^(full|player|member|golfer)?name$/, /^(player|member|golfer)$/],
  category: [/^(member(ship)?)?(category|type|class)$/, /^membership$/],
  first: [/^(first|fore|given)names?$/, /^first$/],
  last: [/^(sur|last|family)name$/, /^last$/],
};

/** A table from text, with quotes as spreadsheets write them. Commas, semicolons or tabs, whichever it uses. */
export function rowsOf(text) {
  const s = String(text ?? '').replace(/^\uFEFF/, ''), top = s.slice(0, 4000), count = c => top.split(c).length;
  const by = ['\t', ';', ','].reduce((a, b) => (count(b) > count(a) ? b : a), ',');
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) { if (c !== '"') cell += c; else if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; } else if (c === by) { row.push(tidy(cell)); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(tidy(cell)); rows.push(row); row = []; cell = ''; } else cell += c;
  }
  row.push(tidy(cell)); rows.push(row);
  return rows.filter(r => r.some(Boolean));
}

/** 12.4, 12,4, +1.2 (better than scratch, so -1.2 here), 54.0. Null when it is not a handicap index. */
export function indexOf(v) {
  const m = /^([+-]?)(\d{1,2})(?:[.,](\d)\d*)?\s*[a-z]?$/i.exec(tidy(v));
  if (!m) return null;
  const n = Number(`${m[2]}.${m[3] ?? 0}`), plus = !!m[1];   // some systems write a plus handicap as a minus
  return plus ? (n > 10 ? null : n ? -n : 0) : n > 54 ? null : n;
}
/** Ten digits as a rule. A spreadsheet can turn a long number into 1.01E+09, which has lost its last digits. */
export const cdhOf = v => { const d = String(v ?? '').replace(/[\s-]/g, ''); return /^\d{6,12}$/.test(d) ? d : null; };

export const emailOf = v => { const e = String(v ?? '').trim().toLowerCase(); return e.length <= 120 && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/.test(e) ? e : null; };

const find = (head, key) => { for (const re of HEADS[key]) { const i = head.findIndex(h => re.test(plain(h))); if (i >= 0) return i; } return -1; };
const colsFrom = head => ({ hcp: find(head, 'hcp'), cdh: find(head, 'cdh'), name: find(head, 'name'), first: find(head, 'first'), last: find(head, 'last'), email: find(head, 'email'), ...(find(head, 'category') >= 0 ? { category: find(head, 'category') } : {}) });
const enough = c => c.hcp >= 0 && (c.name >= 0 || c.last >= 0);

// With no headings: a column of long numbers, one of handicaps and one of words
function guess(rows) {
  const wide = Math.max(...rows.map(r => r.length)), share = (i, ok) => { const v = rows.map(r => r[i]).filter(Boolean); return v.length ? v.filter(ok).length / v.length : 0; };
  const best = (ok, not = []) => { let at = -1, top = 0.6; for (let i = 0; i < wide; i++) if (!not.includes(i) && share(i, ok) > top) { top = share(i, ok); at = i; } return at; };
  const cdh = best(v => cdhOf(v)), decimal = best(v => indexOf(v) != null && /[.,]/.test(v)), hcp = decimal >= 0 ? decimal : best(v => indexOf(v) != null), words = v => /[a-z]{2}/i.test(v), name = best(v => words(v) && /[\s,]/.test(v));
  if (name >= 0) return { hcp, cdh, name, first: -1, last: -1 };
  const first = best(words), last = best(words, [first]);
  return last >= 0 ? { hcp, cdh, name: -1, first, last } : { hcp, cdh, name: first, first: -1, last: -1 };
}

/** { head: [names] | null, rows, cols }. Clubs' files often start with a title, so the headings are looked for. */
export function readList(text) {
  const all = rowsOf(text), at = all.slice(0, 12).findIndex(r => { const c = colsFrom(r); return enough(c) || (c.cdh >= 0 && (c.name >= 0 || c.last >= 0)); });
  if (at >= 0) return { head: all[at], rows: all.slice(at + 1), cols: colsFrom(all[at]) };
  return { head: null, rows: all, cols: all.length ? guess(all) : { hcp: -1, cdh: -1, name: -1, first: -1, last: -1 } };
}
export const canRead = ({ cols }) => enough(cols);

/** The people in it: { line, name, cdh, hcp, email? }, hcp null when it could not be read. */
export function peopleIn({ rows, cols }) {
  const at = (r, i) => (i >= 0 ? r[i] ?? '' : '');
  return rows.map((r, line) => {
    const email = emailOf(at(r, cols.email)), category = tidy(at(r, cols.category).replace(/[<>]/g, '')).slice(0, 40);
    let name = cols.name >= 0 ? at(r, cols.name) : `${at(r, cols.first)} ${at(r, cols.last)}`;
    const turned = /^([^,]+),\s*([^,]+)$/.exec(name);   // Smith, Ann
    if (turned) name = `${turned[2]} ${turned[1]}`;
    return { line, name: tidy(name.replace(/[<>]/g, '')).slice(0, 40), cdh: cdhOf(at(r, cols.cdh)), hcp: indexOf(at(r, cols.hcp)), ...(email ? { email } : {}), ...(category ? { category } : {}) };
  }).filter(p => p.name && /[a-z]/i.test(p.name));
}

const FEW = 24;   // up to this many, a list is taken to be the team. A whole membership is not.

/**
 * What the list would do to a squad of { id, name, hcp, cdh? }. others = names already in the other club.
 * Each row: { ...person, kind, id?, now?, note?, on } where kind is
 *   'change' the index differs, 'same' nothing to do, 'new' not in the squad, 'check' needs a person to decide, 'bad' can't be used.
 * A CDH number says who someone is. A name does only when nothing contradicts it.
 */
export function matchList(people, squad, others = []) {
  const taken = new Set(), few = people.length <= FEW, twice = p => people.filter(q => q !== p && sameName(q.name, p.name) && !(q.cdh && q.cdh === p.cdh)).length > 0;
  return people.map(p => {
    const byCdh = p.cdh && squad.find(q => q.cdh === p.cdh), named = squad.filter(q => sameName(q.name, p.name)), q = byCdh || (named.length === 1 ? named[0] : null);
    if (q && taken.has(q.id)) return { ...p, kind: 'bad', on: false, note: `${q.name} is in the list twice` };
    if (!q && others.some(n => sameName(n, p.name))) return { ...p, kind: 'bad', on: false, note: 'Already in the other club' };
    if (p.hcp == null) { if (q) taken.add(q.id); return { ...p, ...(q ? { id: q.id, now: q.hcp } : {}), kind: q ? 'bad' : 'skip', on: false, note: 'No handicap index in the list' }; }
    if (!q) return twice(p) ? { ...p, kind: 'check', on: false, note: 'Two people in the list have this name' } : { ...p, kind: 'new', on: few };
    taken.add(q.id);
    const same = Math.abs(q.hcp - p.hcp) < 0.05, base = { ...p, id: q.id, now: q.hcp, known: q.name };
    if (!byCdh && p.cdh && q.cdh) return { ...base, kind: 'check', on: false, note: 'Same name, but a different CDH number' };
    if (!byCdh && twice(p)) return { ...base, kind: 'check', on: false, note: 'Two people in the list have this name' };
    return { ...base, kind: same && (!p.cdh || q.cdh === p.cdh) ? 'same' : 'change', on: !same || (!!p.cdh && q.cdh !== p.cdh) };
  });
}
