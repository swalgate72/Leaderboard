// ================================================================
// LEADERBOARD — js/round-link.js
// A finished round as a web link. The whole result travels inside the link, after the #,
// so there is nothing to look up: it opens for anyone, and browsers never send that part to a server.
// Used by js/app.js to make a link and by js/view.js (view.html) to open one.
// ================================================================

// The parts of a saved round that the hole-by-hole board reads. Anything else stays on the phone.
const STATE_KEYS = [
  'format', 'names', 'log', 'par', 'si', 'numHoles', 'holeOffset', 'holeShift', 'rulesVersion',
  'playingHandicaps', 'matchHandicaps', 'totals', 'teamPts', 'teamNets', 'groupTotal', 'matchScore',
  'teamName', 'teamScoringMode', 'pairTotals', 'texasScoringFmt', 'scramblePairs', 'skins', 'skinsCarry', 'pts',
  'shamblePairs', 'shambleCount', 'wolfBlind', 'wolfCatchUp', 'wolfGross', 'rowanTwoUp', 'rowanGross',
  'daytonaGross', 'daytonaCap',
];

export const slimState = gs => Object.fromEntries(STATE_KEYS.filter(k => gs[k] !== undefined).map(k => [k, gs[k]]));

// A link can be written by anyone, so nothing in it may reach the page as markup or as an attribute
export function clean(v) {
  if (typeof v === 'string') return v.replace(/[<>"`]/g, '').slice(0, 200);
  if (Array.isArray(v)) return v.slice(0, 40).map(clean);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).slice(0, 80).map(([k, x]) => [k, clean(x)]));
  return v;
}

const MAX = 200000;   // characters in the unpacked round, far more than 18 holes need

async function pipe(bytes, stream) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader(), parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX) { reader.cancel().catch(() => {}); throw new Error('too big'); }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  parts.forEach(p => { out.set(p, at); at += p.length; });
  return out;
}

const toText = bytes => btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const toBytes = text => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

// First character: z = squeezed, j = plain, for phones too old to squeeze
export async function packRound(data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  if (typeof CompressionStream === 'undefined') return `j${toText(bytes)}`;
  return `z${toText(await pipe(bytes, new CompressionStream('deflate')))}`;
}

// The round in a link, or null if the link is damaged or not one of ours
export async function unpackRound(text) {
  try {
    let bytes = toBytes(text.slice(1));
    if (text[0] === 'z') bytes = await pipe(bytes, new DecompressionStream('deflate'));
    else if (text[0] !== 'j' || bytes.length > MAX) return null;
    const d = clean(JSON.parse(new TextDecoder().decode(bytes)));
    const gs = d?.v === 1 && d.state;
    return gs && [gs.names, gs.log, gs.par, gs.si].every(Array.isArray) && [9, 18].includes(gs.numHoles ?? 18) ? d : null;
  } catch { return null; }
}
