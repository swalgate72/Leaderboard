// ================================================================
// LEADERBOARD — js/club-picture.js
// Pictures for clubs: making an uploaded crest small enough to send, and drawing a result or a league table as a
// picture to share or put on a clubhouse screen. Everything is drawn on the phone.
// ================================================================

const LIMIT = 110 * 1024;   // as text. The server takes a little more.
const open = (src, cross = false) => new Promise((ok, no) => { const i = new Image(); if (cross) i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = no; i.src = src; });

/** A chosen file as a small PNG, WebP or JPG, or an Error that says what to do. */
export async function shrinkPicture(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await open(url).catch(() => { throw new Error('That picture can’t be opened here. Try a PNG or JPG.'); }), w = img.naturalWidth || 400, h = img.naturalHeight || 400;
    for (const most of [320, 240, 180, 120]) {
      const k = Math.min(1, most / Math.max(w, h)), c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) });
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      for (const type of ['image/png', 'image/webp']) { const data = c.toDataURL(type, 0.9); if (data.length <= LIMIT && data.startsWith(`data:${type}`)) return data; }
    }
    throw new Error('That picture is too detailed. Try a simpler one.');
  } finally { URL.revokeObjectURL(url); }
}

const FONT = '-apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif', W = 1080, PAD = 56;
function pen(height) {
  const c = Object.assign(document.createElement('canvas'), { width: W, height }), x = c.getContext('2d');
  const text = (s, px, py, { size = 32, weight = 700, colour = '#10182a', align = 'left', most = W - PAD * 2, least = 18 } = {}) => {
    let z = size; s = String(s ?? '');
    const set = () => { x.font = `${weight} ${z}px ${FONT}`; }; set();
    while (z > least && x.measureText(s).width > most) { z -= 1; set(); }
    while (s.length > 2 && x.measureText(s).width > most) s = `${s.replace(/…$/, '').slice(0, -1)}…`;
    x.fillStyle = colour; x.textAlign = align; x.textBaseline = 'middle'; x.fillText(s, px, py);
  };
  const box = (px, py, w, h, r, colour) => { x.fillStyle = colour; x.beginPath(); x.roundRect ? x.roundRect(px, py, w, h, r) : x.rect(px, py, w, h); x.fill(); };
  const fit = (img, px, py, w, h) => { const k = Math.min(w / img.naturalWidth, h / img.naturalHeight), a = img.naturalWidth * k, b = img.naturalHeight * k; x.drawImage(img, px + (w - a) / 2, py + (h - b) / 2, a, b); };
  return { c, x, text, box, fit };
}
const load = url => (url ? open(url, !url.startsWith('data:')).catch(() => null) : null);
const done = c => new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('The picture could not be made.'))), 'image/png'));
// The bottom of every picture: who sponsors it, and where it came from
async function foot({ text, box, fit }, y, sponsor) {
  const logo = await load(sponsor?.url);
  if (sponsor?.name || logo) {
    if (logo) { box(W - PAD - 220, y - 8, 220, 100, 16, '#fff'); fit(logo, W - PAD - 204, y, 188, 84); }
    text(sponsor.name ? `Sponsored by ${sponsor.name}` : 'Sponsor', PAD, y + 42, { size: 30, colour: '#fff', most: W - PAD * 2 - (logo ? 250 : 0) });
  }
  text('Leaderboard, ldrbd.app', W / 2, y + 126, { size: 24, weight: 600, colour: '#a9c9b4', align: 'center' });
}

/** clubs: [home, away] of { name, colour, url, points }. lines: { head } or { home, away, text, side: 0 | 1 | null }. */
export async function resultPicture({ title, sub, word, clubs, lines, sponsor }) {
  const ROW = 62, top = 590, high = top + lines.length * ROW + 190, p = pen(high), { c, x, text, box, fit } = p, half = (W - PAD * 2 - 24) / 2;
  x.fillStyle = '#0d3d24'; x.fillRect(0, 0, W, high);
  text(title, W / 2, 74, { size: 50, weight: 900, colour: '#fff', align: 'center' }); text(sub, W / 2, 128, { size: 29, weight: 600, colour: '#cfe5d6', align: 'center' });
  const crests = await Promise.all(clubs.map(q => load(q.url)));
  clubs.forEach((q, i) => {
    const l = PAD + i * (half + 24), m = l + half / 2;
    box(l, 168, half, 322, 30, q.colour);
    if (crests[i]) { box(m - 65, 190, 130, 130, 24, '#fff'); fit(crests[i], m - 55, 200, 110, 110); }
    text(q.name, m, crests[i] ? 354 : 236, { size: 37, weight: 800, colour: '#fff', align: 'center', most: half - 36 }); text(q.points, m, crests[i] ? 432 : 372, { size: crests[i] ? 92 : 130, weight: 900, colour: '#fff', align: 'center' });
  });
  text(word, W / 2, 540, { size: 38, weight: 900, colour: '#d9ff62', align: 'center' });
  lines.forEach((q, i) => {
    const y = top + i * ROW, mid = y + ROW / 2;
    if (q.head) { text(q.head, W / 2, mid, { size: 27, weight: 800, colour: '#fff', align: 'center' }); return; }
    const side = (W - PAD * 2 - 130) / 2, r = W - PAD - side;
    box(PAD, y + 3, side, ROW - 6, 12, q.side === 0 ? clubs[0].colour : '#fff'); box(r, y + 3, side, ROW - 6, 12, q.side === 1 ? clubs[1].colour : '#fff');
    text(q.home, PAD + side - 16, mid, { size: 27, colour: q.side === 0 ? '#fff' : '#10182a', align: 'right', most: side - 30 }); text(q.away, r + 16, mid, { size: 27, colour: q.side === 1 ? '#fff' : '#10182a', most: side - 30 });
    text(q.text, W / 2, mid, { size: 27, weight: 900, colour: '#fff', align: 'center', most: 124 });
  });
  await foot(p, high - 166, sponsor);
  return done(c);
}

/** rows: { pos, name, colour, url, cells: [5], points }. lines: the latest results, { home, away, text, side, colours }. */
/** The last of each row's cells is match points, and points is league points. first says which of the two decides. */
export async function tablePicture({ title, sub, rows, lines, sponsor, first = 'league' }) {
  const ROW = 84, LINE = 62, top = 236, mid = rows.length ? top + rows.length * ROW + 34 : 178, high = mid + (lines.length ? 62 + lines.length * LINE : 0) + 196, p = pen(high), { c, x, text, box, fit } = p, cols = [586, 650, 714, 778, 852], end = W - PAD - 24;
  x.fillStyle = '#0d3d24'; x.fillRect(0, 0, W, high);
  text(title, W / 2, 74, { size: 50, weight: 900, colour: '#fff', align: 'center' }); text(sub, W / 2, 128, { size: 29, weight: 600, colour: '#cfe5d6', align: 'center' });
  if (rows.length) { const tone = on => ({ size: 23, colour: on ? '#d9ff62' : '#cfe5d6' }); ['P', 'W', 'D', 'L', 'Match'].forEach((h, i) => text(h, cols[i], top - 30, { ...tone(i === 4 && first === 'match'), align: 'center' })); text('League', end, top - 30, { ...tone(first === 'league'), align: 'right' }); }
  const crests = await Promise.all(rows.map(r => load(r.url)));
  rows.forEach((r, i) => {
    const y = top + i * ROW, m = y + (ROW - 8) / 2;
    box(PAD, y, W - PAD * 2, ROW - 8, 16, '#fff'); box(PAD, y, 14, ROW - 8, 7, r.colour);
    text(r.pos, PAD + 52, m, { size: 32, weight: 900, align: 'center' });
    if (crests[i]) fit(crests[i], PAD + 88, y + 8, 60, 60); else { x.fillStyle = r.colour; x.beginPath(); x.arc(PAD + 118, m, 18, 0, 7); x.fill(); }
    text(r.name, PAD + 164, m, { size: 34, weight: 800, most: cols[0] - PAD - 204 });
    r.cells.forEach((v, k) => text(v, cols[k], m, { ...(k === 4 && first === 'match' ? { size: 38, weight: 900 } : { size: 28, weight: 600 }), align: 'center', most: 74 })); text(r.points, end, m, { ...(first === 'league' ? { size: 40, weight: 900 } : { size: 28, weight: 600 }), align: 'right', most: 90 });
  });
  if (lines.length) text('Latest results', W / 2, mid + 22, { size: 29, weight: 800, colour: '#d9ff62', align: 'center' });
  lines.forEach((q, i) => {
    const y = mid + 56 + i * LINE, m = y + LINE / 2, side = (W - PAD * 2 - 170) / 2, r = W - PAD - side, tone = k => (q.side === k ? '#fff' : '#10182a');
    box(PAD, y + 3, side, LINE - 6, 12, q.side === 0 ? q.colours[0] : '#fff'); box(r, y + 3, side, LINE - 6, 12, q.side === 1 ? q.colours[1] : '#fff');
    text(q.home, PAD + side - 16, m, { size: 27, colour: tone(0), align: 'right', most: side - 30 }); text(q.away, r + 16, m, { size: 27, colour: tone(1), most: side - 30 }); text(q.text, W / 2, m, { size: 28, weight: 900, colour: '#fff', align: 'center', most: 160 });
  });
  await foot(p, high - 166, sponsor);
  return done(c);
}

/** A picture on the server as a data URL, to send on with something else. */
export async function asData(url) {
  const r = await fetch(url); if (!r.ok) throw new Error('No picture');
  const b = await r.blob();
  return new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsDataURL(b); });
}

/** The phone's own share menu, or a download where there is none. True once it has gone somewhere. */
export async function sharePicture(blob, name, text) {
  const file = new File([blob], name.replace(/[\\/:*?"<>|]+/g, ' '), { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], text }); return 'shared'; } catch (e) { if (e?.name === 'AbortError') return 'cancelled'; } }
  const url = URL.createObjectURL(blob), a = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30e3);
  return 'saved';
}
