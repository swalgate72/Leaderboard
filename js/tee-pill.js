// ================================================================
// LEADERBOARD — js/tee-pill.js
// One look for a tee everywhere: filled with the colour saved in the course, its name always
// in words, and a ring and tick when it is the one chosen. The app and Course Admin both take
// their tee colours from here.
// ================================================================

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Colour names a tee can be saved with. The Worker keeps the same list (TEE_COLOURS). */
export const TEE_COLOURS = {
  white: '#FFFFFF', yellow: '#F5C400', red: '#C8102E', blue: '#1B4F9C', navy: '#12284B', silver: '#C0C4CC', black: '#1A1A1A', gold: '#C9A227',
  orange: '#E87722', purple: '#6B3FA0', green: '#1E7A3C', bronze: '#A9713F', pink: '#E58BB1', teal: '#0E7C7B',
};
const NEUTRAL = '#E6EAE7';

// Shades the app and its built-in courses saved before colours had names
const OLD_SHADES = {
  '#e8e8e8': 'white', '#fff': 'white', '#f5c518': 'yellow', '#e53e3e': 'red', '#4299e1': 'blue', '#1a365d': 'navy', '#a0aec0': 'silver', '#2d3748': 'black',
  '#d4a843': 'gold', '#ed8936': 'orange', '#9f7aea': 'purple', '#38a169': 'green', '#48bb78': 'green',
};
// Greys that stood for "no colour". The old course editor also used two of them for its Silver and Black buttons
const OLD_BLANKS = { '#607168': 'silver', '#cbd8cf': 'black', '#888888': '' };

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const cap = s => s[0].toUpperCase() + s.slice(1);
const colourWords = name => String(name ?? '').toLowerCase().split(/[^a-z]+/).filter(w => own(TEE_COLOURS, w));

function light(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG contrast between two #rrggbb colours. */
export const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
/** Black or white, whichever reads better. One of the two always passes AA. */
export const inkOn = hex => (contrast(hex, '#000000') >= contrast(hex, '#FFFFFF') ? '#000000' : '#FFFFFF');

const warned = new Set();
/**
 * What a saved tee colour means: { hexes: [one or two], names: [colour names], state }.
 * state: 'ok', 'blank' (nothing saved) or 'unknown' (not a colour we know). Mixed tees are saved as "yellow/red".
 * A blank is never guessed from the tee's name.
 */
export function readColour(color, name = '') {
  const text = String(color ?? '').trim().toLowerCase();
  if (!text || (own(OLD_BLANKS, text) && !colourWords(name).includes(OLD_BLANKS[text]))) return { hexes: [], names: [], state: 'blank' };
  const parts = text.split('/').map(s => s.trim()).slice(0, 2).map(s => {
    const key = own(OLD_SHADES, s) ? OLD_SHADES[s] : own(OLD_BLANKS, s) ? OLD_BLANKS[s] : s;
    return own(TEE_COLOURS, key) ? { hex: TEE_COLOURS[key], name: key } : /^#[0-9a-f]{6}$/.test(s) ? { hex: s, name: '' } : null;
  });
  if (parts.includes(null)) {
    if (!warned.has(text)) { warned.add(text); console.warn('[tees] not a colour we know:', text); }
    return { hexes: [], names: [], state: 'unknown' };
  }
  return { hexes: parts.map(p => p.hex), names: parts.map(p => p.name).filter(Boolean), state: 'ok' };
}

/** What an admin should put right about a tee's colour, or ''. */
export function colourProblem(tee) {
  const { names, state } = readColour(tee?.color, tee?.name), words = [...new Set(colourWords(tee?.name))];
  if (state === 'blank') return 'no colour';
  if (state === 'unknown') return `colour “${tee.color}” isn’t known`;
  return words.length === 1 && names.length === 1 && names[0] !== words[0] ? `saved as ${cap(names[0])}` : '';
}
/** "Yellow and Red", "Navy", or the saved text when it has no name. */
export const colourLabel = color => { const { names } = readColour(color); return names.length ? names.map(cap).join(' and ') : String(color ?? '') || 'None'; };

const TICK = '<svg class="tee-tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5.5 5.5L20 6.5"/></svg>';

function look(tee) {
  const { hexes: [a, b] } = readColour(tee?.color, tee?.name);
  if (!a) return { cls: ' is-blank', style: `--tee:${NEUTRAL};--tee-ink:#000000` };
  if (b) return { cls: ' is-two', style: `--tee:${a};--tee2:${b};--tee-ink:#000000` };
  return { cls: contrast(a, '#FFFFFF') < 1.3 ? ' is-pale' : '', style: `--tee:${a};--tee-ink:${inkOn(a)}` };
}

// "Red (Women)" is just "Red" when the course has only one Red. Where the colour is there twice, the words stay:
// they are the only thing telling two ratings apart.
const plainName = n => String(n ?? '').replace(/\s*\((?:men|women|ladies|gents|mens|womens|men's|women's|ladies')\)\s*$/i, '').trim();
export function teeWord(tee, tees = []) {
  const plain = plainName(tee?.name);
  return plain && tees.filter(t => plainName(t.name).toLowerCase() === plain.toLowerCase()).length === 1 ? plain : tee?.name ?? '';
}

/** A tee to tap. on: true or false in a choice of tees; leave it out for a button that opens one. */
export function teePill(tee, { on, attrs = '', cls = '', tees = [] } = {}) {
  const l = look(tee);
  return `<button type="button" class="tee-pill${l.cls}${on ? ' is-on' : ''}${cls && ` ${cls}`}" style="${l.style}"${on === undefined ? '' : ` aria-pressed="${!!on}"`}${attrs && ` ${attrs}`}><span class="tee-name">${on ? TICK : ''}${esc(teeWord(tee, tees))}</span></button>`;
}
/** A tee to read, inside a line of text. */
export function teeTag(tee, { on = false, tees = [] } = {}) {
  if (!tee?.name) return '';
  const l = look(tee);
  return `<span class="tee-pill is-tag${l.cls}${on ? ' is-on' : ''}" style="${l.style}"><span class="tee-name">${on ? TICK : ''}${esc(teeWord(tee, tees))}</span></span>`;
}
/** A row of tees to choose one from. on: the position chosen, or null. Each button carries data-v. */
export const teePicker = (key, tees, on) => `<div class="tee-pick" role="group" aria-label="Tees" data-seg="${esc(key)}">${tees.map((t, i) => teePill(t, { on: i === on, tees, attrs: `data-v="${i}"` })).join('')}</div>`;

/** A dot for each colour of tee a course has, for lists. The names are there for anyone who can't see them. */
export function teeDots(tees = []) {
  const seen = new Set(), some = tees.filter(t => { const k = readColour(t.color, t.name).hexes.join('/') || `blank ${plainName(t.name)}`; return !seen.has(k) && seen.add(k); });
  return some.length ? `<span class="tee-dots" role="img" aria-label="Tees: ${esc([...new Set(some.map(t => plainName(t.name)))].join(', '))}">${some.map(t => { const l = look(t); return `<i class="${l.cls.trim()}" style="${l.style}"></i>`; }).join('')}</span>` : '';
}
/** A stripe in the colours of the tees being played. */
export function teeBand(tees = []) {
  const all = [...new Map(tees.map(t => [t?.name, look(t)])).values()];
  return `<div class="tee-band" aria-hidden="true">${all.map(l => `<i class="${l.cls.trim()}" style="${l.style}"></i>`).join('')}</div>`;
}

/** Gives a drop-down the colour of the tee it shows. */
export function paintSelect(sel, tee) {
  if (!sel) return;
  const { hexes: [a, b] } = readColour(tee?.color, tee?.name);
  sel.classList.toggle('is-tee', !!a);
  sel.classList.toggle('is-two', !!b);
  for (const [k, v] of Object.entries({ '--tee': a, '--tee2': b, '--tee-ink': a && (b ? '#000000' : inkOn(a)) })) v ? sel.style.setProperty(k, v) : sel.style.removeProperty(k);
}

/**
 * The tee a round or tournament was set up with, in its colour today: the course on the phone first, so a
 * colour filled in later shows everywhere, then the colour kept with the round.
 * card: { sharedId, id, name, tees or tee } as saved with it.
 */
export function teeOfCard(courses, card, name) {
  const kept = (card?.tees ?? [card?.tee]).find(t => t?.name === name), find = f => (f ? courses.find(f) : null);
  const course = find(card?.sharedId && (c => c.sharedId === card.sharedId)) ?? find(card?.id && (c => c.id === card.id)) ?? find(card?.name && (c => c.name === card.name));
  const live = course?.tees?.find(t => t.name === name);
  return { name, color: [live, kept].find(t => t && readColour(t.color, name).state === 'ok')?.color ?? null };
}
