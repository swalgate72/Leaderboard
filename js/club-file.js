// ================================================================
// LEADERBOARD — js/club-file.js
// The result of a Club Match as a spreadsheet (.xlsx) and a PDF, both made on the phone. resultModel() works out what
// they say, and xlsxOf() and pdfOf() only set it out, so the two always agree with each other and with the board.
// ================================================================
import { TEAMS, cupGame, cupSettings, cupScore, cupWinner, matchState, onPoints, pointsBoard, sideIds, half } from './cup.js?v=20270101j';
import { handicapFor, holesOf } from './standings.js?v=20270101j';
import { shotsByHole } from './setup.js?v=20270101j';

// Everyone plays their own ball in these, so each player has a line of scores. In the others it is one for each pair.
const OWN = ['singles', 'betterball', 'shamble', 'stableford', 'stablefordpairs'];
const sum = a => a.reduce((n, x) => n + (Number(x) || 0), 0);
const dayOf = d => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');
const sidedText = n => (n ? `${Math.abs(n)}UP` : 'AS');

/** live: the match, with each card's holes in live.scores (GET /t/CODE/sheet). Everything the two files say, in order. */
export function resultModel(live) {
  const { t } = live, byId = new Map(live.players.map(p => [p.id, p])), name = id => byId.get(id)?.name ?? 'Player', { score } = cupScore(live), won = cupWinner(live);
  const rounds = t.rounds.filter(r => r.groups?.length).map(r => {
    const { offset, count } = holesOf(r), tee = r.course?.tee, pts = onPoints(r.game), own = OWN.includes(r.game), set = cupSettings(t, r), s = cupScore(live, r.n).score;
    const holes = Array.from({ length: count }, (_, i) => ({ no: offset + i + 1, par: tee?.par?.[offset + i] ?? '', si: tee?.si?.[offset + i] ?? '' }));
    // The index a round was played off, if it has been changed since
    const then = p => { const c = (p.changes ?? []).filter(x => x.n >= r.n).sort((a, b) => a.n - b.n)[0]; return c ? { ...p, adj: c.before } : p; };
    const matches = r.groups.map(g => {
      const m = matchState(live, r, g), card = live.scores?.[r.n]?.[g.id], ids = card?.players?.length === g.players.length ? card.players.map(p => p.id) : g.players, mid = ids.length / 2, sideOf = k => (k < mid ? 0 : 1);
      const people = ids.map(id => then(byId.get(id) ?? {})), log = card?.state?.log ?? [], first = (card?.state?.start ?? offset + 1) - 1 - offset;
      let units = []; try { units = tee?.si ? shotsByHole({ ...set, size: ids.length }, people.map(p => handicapFor(p, set, r)), tee.si.slice(offset, offset + count), offset) : []; } catch { /* a card with no stroke index has no shots to show */ }
      const line = (label, side, of, up) => { const cells = Array(count).fill(''); log.slice(0, count).forEach((e, j) => { const at = (((first + j) % count) + count) % count; cells[at] = up(e) ? 'P' : e.g?.[of] > 0 ? e.g[of] : ''; }); return { label, side, cells, total: cells.every(Number.isFinite) ? sum(cells) : '', kind: 'score' }; };   // no total for a card that was not finished
      const rows = !log.length ? [] : own ? ids.map((id, k) => line(name(id), sideOf(k), k, e => e.p?.[k])) : [0, 1].map(k => line((k ? ids.slice(mid) : ids.slice(0, mid)).map(name).join(' & '), k, k, e => e.pp?.[k]));
      const v = TEAMS.map(k => (card?.units?.find(u => u.key === k)?.v ?? []).slice(0, count));
      if (pts && v[0].length) v.forEach((x, k) => rows.push({ label: `${t.cup.teams[TEAMS[k]].name} points`, side: k, cells: Array.from({ length: count }, (_, i) => x[i] ?? ''), total: sum(x), kind: 'points' }));
      let up = 0;
      if (!pts && v[0].length) rows.push({ label: 'Match', side: null, kind: 'run', total: m.text === 'TIED' ? 'Halved' : m.text, cells: Array.from({ length: count }, (_, i) => { if (v[0][i] == null) return ''; up += v[0][i]; return { text: sidedText(up), side: up > 0 ? 0 : up < 0 ? 1 : null }; }) });
      const to = m.points ? TEAMS.map(k => m.points[k]) : null;
      return {
        no: Number(g.id.slice(1)), sides: TEAMS.map(k => sideIds(g, k).map(name).join(' & ')), side: m.side == null ? null : TEAMS.indexOf(m.side), points: to,
        text: m.state === 'waiting' ? 'Not played' : m.award ? (m.side ? 'Awarded' : 'Awarded, halved') : m.pts ? `${m.pts.blue}–${m.pts.red}` : m.side ? m.text : m.state === 'final' ? 'Halved' : 'Level',
        note: [m.state === 'live' ? `Through ${m.thru}` : '', m.award?.note ?? '', m.how ? `Won on ${m.how}` : ''].filter(Boolean).join('. '), rows,
        people: ids.map((id, k) => { const u = units.find(x => x.players.includes(k)); return { name: name(id), side: sideOf(k), index: then(byId.get(id) ?? {}).adj ?? byId.get(id)?.hcp ?? '', playing: card?.players?.find(p => p.id === id)?.hcp ?? u?.hcp ?? '', shots: u?.total ?? '' }; }),
      };
    });
    return { n: r.n, game: cupGame(r.game).title, course: [r.course?.name, tee?.name ? `${tee.name} tees` : '', count === 9 ? (offset ? 'back nine' : 'front nine') : ''].filter(Boolean).join(', '), day: dayOf(r.date), score: TEAMS.map(k => s[k]), closed: r.status === 'closed', holes, matches, board: pts ? pointsBoard(live, r).filter(x => x.thru).map(x => ({ pos: `${x.tied ? '=' : ''}${x.pos}`, name: x.ids.map(name).join(' & '), side: TEAMS.indexOf(x.team), pts: x.pts, why: x.why ? `Ahead on ${x.why}` : '' })) : [] };
  });
  const s = t.settings;
  return {
    title: t.name, day: dayOf(t.rounds[0]?.date ?? t.starts), word: won === 'draw' ? 'Match drawn' : won ? `${t.cup.teams[won].name} win` : 'As it stands',
    clubs: TEAMS.map(k => ({ name: t.cup.teams[k].name, colour: /^#[0-9a-f]{6}$/i.test(t.cup.teams[k].colour ?? '') ? t.cup.teams[k].colour : k === 'blue' ? '#1b4fa3' : '#b3202c', captain: t.cup.teams[k].captain?.name ?? '', points: score[k] })),
    allowance: s.pct ? `${s.pct}% of ${s.basis === 'index' ? 'handicap index' : 'course handicap'}` : 'Scratch, no shots', sponsor: t.cup.sponsor?.name ?? '', rounds,
  };
}

// ── A zip, with nothing squeezed ─────────────────────────────────
const utf = s => new TextEncoder().encode(s);
const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = a => { let c = 0xffffffff; for (const b of a) c = TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function join(parts) { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; parts.forEach(p => { out.set(p, at); at += p.length; }); return out; }
const le = (...pairs) => { const out = []; pairs.forEach(([v, n]) => { for (let i = 0; i < n; i++) out.push((v >>> (8 * i)) & 255); }); return Uint8Array.from(out); };
function zip(files) {
  const body = [], index = [];
  let at = 0;
  files.forEach(([name, data]) => {
    const n = utf(name), d = typeof data === 'string' ? utf(data) : data, c = crc(d), common = [[20, 2], [0x0800, 2], [0, 2], [0, 2], [0x21, 2], [c, 4], [d.length, 4], [d.length, 4], [n.length, 2], [0, 2]];
    const head = join([le([0x04034b50, 4], ...common), n]);
    index.push(join([le([0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]), n]));
    body.push(head, d); at += head.length + d.length;
  });
  const dir = join(index);
  return join([...body, dir, le([0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [dir.length, 4], [at, 4], [0, 2])]);
}

// ── The spreadsheet ──────────────────────────────────────────────
const xml = s => String(s ?? '').replace(/[^\t\n\r\x20-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const col = i => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + (i % 26));
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', DOC = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006';
const S = { plain: 0, bold: 1, title: 2, head: 3, mid: 4, home: 5, away: 6, midBold: 7, headMid: 8 };
/** crests: [{ png } or null, the same for the away club] with png as bytes. */
export function xlsxOf(m, crests = []) {
  const c = (v, s = S.plain) => ({ v, s }), clubStyle = k => (k === 0 ? S.home : k === 1 ? S.away : S.mid), sheets = [];
  const result = [[c(m.title, S.title)], [c([m.day, m.word].filter(Boolean).join(', '))], [], [], [], [], [], [c('Club', S.head), c('Captain', S.head), c('Points', S.headMid)], ...m.clubs.map((q, k) => [c(q.name, S.bold), c(q.captain), c(q.points, clubStyle(k))]), [],
    [c('Handicaps', S.bold), c(m.allowance)], ...(m.sponsor ? [[c('Sponsor', S.bold), c(m.sponsor)]] : []), []];
  m.rounds.forEach(r => {
    result.push([c(`Round ${r.n}, ${r.game}`, S.bold), c([r.course, r.day].filter(Boolean).join(', '))], [c(m.clubs[0].name, S.head), c(m.clubs[1].name, S.head), c('Result', S.headMid), c('Match', S.headMid), c(`${m.clubs[0].name} points`, S.headMid), c(`${m.clubs[1].name} points`, S.headMid), c('Note', S.head)]);
    r.matches.forEach(g => result.push([c(g.sides[0], g.side === 0 ? S.bold : S.plain), c(g.sides[1], g.side === 1 ? S.bold : S.plain), c(g.text, clubStyle(g.side)), c(g.no, S.mid), c(g.points?.[0] ?? '', S.mid), c(g.points?.[1] ?? '', S.mid), c(g.note)]));
    result.push([c('Round total', S.bold), c(''), c(''), c(''), c(r.score[0], S.midBold), c(r.score[1], S.midBold)], []);
  });
  sheets.push({ name: 'Result', rows: result, widths: [34, 34, 14, 9, 26, 26, 34], art: crests });
  m.rounds.forEach(r => {
    const rows = [[c(`Round ${r.n}, ${r.game}`, S.title)], [c([r.course, r.day].filter(Boolean).join(', '))], []];
    r.matches.forEach(g => {
      rows.push([c(`Match ${g.no}: ${g.sides[0]} v ${g.sides[1]}`, S.bold)], [c('Hole', S.head), ...r.holes.map(h => c(h.no, S.headMid)), c('Total', S.headMid)], [c('Par'), ...r.holes.map(h => c(h.par, S.mid)), c(r.holes.some(h => h.par) ? sum(r.holes.map(h => h.par)) : '', S.mid)], [c('Stroke index'), ...r.holes.map(h => c(h.si, S.mid))]);
      g.rows.forEach(x => rows.push([c(x.label, x.kind === 'score' ? S.plain : S.bold), ...x.cells.map(v => (v?.text ? c(v.text, clubStyle(v.side)) : c(v, S.mid))), c(x.total, S.midBold)]));
      if (!g.rows.length) rows.push([c(g.note || 'No holes were scored')]);
      rows.push([]);
    });
    if (r.board.length) { rows.push([c('Stableford points', S.bold)], [c('Player', S.head), c('Place', S.headMid), c('Points', S.headMid)]); r.board.forEach(x => rows.push([c(x.name), c(x.pos, S.mid), c(x.pts, clubStyle(x.side)), c(x.why)])); }
    sheets.push({ name: `Round ${r.n} holes`, rows, widths: [34, ...Array(r.holes.length + 1).fill(7)] });
  });
  const hcp = [[c('Handicaps used', S.title)], [c(m.allowance)], [], ['Round', 'Match', 'Player', 'Club', 'Handicap index', 'Playing handicap', 'Shots received'].map(x => c(x, S.head))];
  m.rounds.forEach(r => r.matches.forEach(g => g.people.forEach(p => hcp.push([c(r.n, S.mid), c(g.no, S.mid), c(p.name), c(m.clubs[p.side].name), c(p.index, S.mid), c(p.playing, S.mid), c(p.shots, S.mid)]))));
  sheets.push({ name: 'Handicaps', rows: hcp, widths: [8, 8, 30, 30, 15, 17, 15] });
  const cell = ({ v, s }, i, n) => (v === '' || v == null ? `<c r="${col(i)}${n}" s="${s}"/>` : typeof v === 'number' && Number.isFinite(v) ? `<c r="${col(i)}${n}" s="${s}"><v>${v}</v></c>` : `<c r="${col(i)}${n}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`);
  const art = crests.map((x, k) => (x?.png ? { ...x, k } : null)).filter(Boolean);
  const page = (x, i) => `${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${DOC}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><cols>${x.widths.map((w, n) => `<col min="${n + 1}" max="${n + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${x.rows.map((r, n) => `<row r="${n + 1}">${r.map((q, j) => cell(q, j, n + 1)).join('')}</row>`).join('')}</sheetData><pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/>${!i && art.length ? '<drawing r:id="rId1"/>' : ''}</worksheet>`;
  const rel = list => `${HEAD}<Relationships xmlns="${PKG}/relationships">${list.map(([id, type, to]) => `<Relationship Id="${id}" Type="${DOC}/${type}" Target="${to}"/>`).join('')}</Relationships>`;
  const fill = h => `<fill><patternFill patternType="solid"><fgColor rgb="FF${h.slice(1).toUpperCase()}"/><bgColor indexed="64"/></patternFill></fill>`, mid = '<alignment horizontal="center"/>', xf = (font, fillId, centre) => `<xf numFmtId="0" fontId="${font}" fillId="${fillId}" borderId="0" xfId="0" applyFont="1" applyFill="1"${centre ? ` applyAlignment="1">${mid}</xf>` : '/>'}`;
  const styles = `${HEAD}<styleSheet xmlns="${MAIN}"><fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="18"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill('#0d3d24')}${fill(m.clubs[0].colour)}${fill(m.clubs[1].colour)}</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="9">${[[0, 0], [1, 0], [2, 0], [3, 2], [0, 0, 1], [3, 3, 1], [3, 4, 1], [1, 0, 1], [3, 2, 1]].map(x => xf(...x)).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const E = 9525, pic = (a, i) => { const k = Math.min(1, 90 / Math.max(a.w, a.h)); return `<xdr:oneCellAnchor><xdr:from><xdr:col>${a.k}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>2</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="${Math.round(a.w * k * E)}" cy="${Math.round(a.h * k * E)}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i + 2}" name="Crest ${i + 1}" descr="${xml(m.clubs[a.k].name)} crest"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${i + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(a.w * k * E)}" cy="${Math.round(a.h * k * E)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`; };
  const types = `${HEAD}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}${art.length ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : ''}</Types>`;
  return zip([
    ['[Content_Types].xml', types], ['_rels/.rels', rel([['rId1', 'officeDocument', 'xl/workbook.xml']])],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${DOC}"><sheets>${sheets.map((x, i) => `<sheet name="${xml(x.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', rel([...sheets.map((_, i) => [`rId${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`]), [`rId${sheets.length + 1}`, 'styles', 'styles.xml']])], ['xl/styles.xml', styles],
    ...sheets.map((x, i) => [`xl/worksheets/sheet${i + 1}.xml`, page(x, i)]),
    ...(art.length ? [['xl/worksheets/_rels/sheet1.xml.rels', rel([['rId1', 'drawing', '../drawings/drawing1.xml']])], ['xl/drawings/drawing1.xml', `${HEAD}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${DOC}">${art.map(pic).join('')}</xdr:wsDr>`], ['xl/drawings/_rels/drawing1.xml.rels', rel(art.map((_, i) => [`rId${i + 1}`, 'image', `../media/crest${i + 1}.png`]))], ...art.map((a, i) => [`xl/media/crest${i + 1}.png`, a.png])] : []),
  ]);
}

// ── The PDF ──────────────────────────────────────────────────────
// Helvetica is in every PDF reader, so no font is put in the file. These are how wide its letters are, from the space on.
const WIDE = ['278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584', '278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584'].map(s => s.split(',').map(Number));
const CP = { '–': 0x96, '—': 0x97, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '…': 0x85, '€': 0x80, '•': 0x95, 'Š': 0x8a, 'š': 0x9a, 'Ž': 0x8e, 'ž': 0x9e, 'Œ': 0x8c, 'œ': 0x9c, 'Ÿ': 0x9f };
// A letter the font does not have is shown without its accent, or as a question mark
const bytesOf = s => [...String(s ?? '')].map(ch => { const code = ch.codePointAt(0); if (CP[ch]) return CP[ch]; if ((code >= 32 && code < 127) || (code >= 160 && code < 256)) return code; const bare = ch.normalize('NFD').codePointAt(0); return ({ Ł: 76, ł: 108, đ: 100, Đ: 68, ı: 105 })[ch] ?? (bare >= 32 && bare < 127 ? bare : 63); });
const widthOf = (bytes, bold, size) => (bytes.reduce((n, b) => n + (b === 0xbd ? 834 : WIDE[bold ? 1 : 0][b - 32] ?? 556), 0) * size) / 1000;
const rgb = h => [1, 3, 5].map(i => (parseInt(h.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
const PW = 842, PH = 595, M = 32, INK = '#10182a', SOFT = '#5b6472', DARK = '#0d3d24';   // A4 on its side

/** crests: [{ jpg, w, h } or null, the same for the away club], jpg as bytes. */
export function pdfOf(m, crests = []) {
  const pages = [];
  let ops = null, y = 0;
  const num = v => Number(v.toFixed(2)), box = (x, top, w, h, colour) => ops.push(`${rgb(colour)} rg ${num(x)} ${num(PH - top - h)} ${num(w)} ${num(h)} re f`);
  const text = (s, x, base, { size = 9, bold = false, colour = INK, align = 'left', most = 999 } = {}) => {
    let b = bytesOf(s), z = size;
    while (widthOf(b, bold, z) > most && z > size * 0.8) z -= 0.25;
    while (b.length > 1 && widthOf(b, bold, z) > most) b = [...b.slice(0, b[b.length - 1] === 0x85 ? -2 : -1), 0x85];
    const w = widthOf(b, bold, z), at = align === 'mid' ? x - w / 2 : align === 'right' ? x - w : x;
    ops.push(`BT /${bold ? 'F2' : 'F1'} ${num(z)} Tf ${rgb(colour)} rg ${num(at)} ${num(PH - base)} Td <${b.map(q => q.toString(16).padStart(2, '0')).join('')}> Tj ET`);
  };
  const fresh = () => { ops = []; pages.push(ops); y = M; }, room = h => { if (y + h > PH - M) { fresh(); return true; } return false; };
  const art = crests.map((c, k) => (c?.jpg ? { ...c, k } : null));
  fresh();
  text(m.title, PW / 2, y + 16, { size: 20, bold: true, align: 'mid', most: PW - M * 2 });
  text([m.day, [...new Set(m.rounds.map(r => r.course).filter(Boolean))].join('; ')].filter(Boolean).join('. '), PW / 2, y + 32, { size: 10, colour: SOFT, align: 'mid', most: PW - M * 2 });
  y += 44;
  const wide = (PW - M * 2 - 12) / 2;
  m.clubs.forEach((q, k) => {
    const x = M + k * (wide + 12), a = art[k];
    box(x, y, wide, 74, q.colour);
    if (a) { const s = Math.min(54 / a.w, 54 / a.h); box(x + 8, y + 8, 58, 58, '#ffffff'); ops.push(`q ${num(a.w * s)} 0 0 ${num(a.h * s)} ${num(x + 37 - (a.w * s) / 2)} ${num(PH - y - 37 - (a.h * s) / 2)} cm /C${k} Do Q`); }
    text(q.name, x + (a ? 78 : 14), y + 34, { size: 17, bold: true, colour: '#ffffff', most: wide - (a ? 78 : 14) - 74 });
    if (q.captain) text(`Captain: ${q.captain}`, x + (a ? 78 : 14), y + 52, { size: 10, colour: '#ffffff', most: wide - (a ? 78 : 14) - 74 });
    text(half(q.points), x + wide - 14, y + 50, { size: 36, bold: true, colour: '#ffffff', align: 'right' });
  });
  y += 94;
  text(m.word, PW / 2, y, { size: 14, bold: true, align: 'mid' }); text([`Handicaps: ${m.allowance}`, m.sponsor ? `Sponsored by ${m.sponsor}` : ''].filter(Boolean).join('. '), PW / 2, y + 14, { size: 9, colour: SOFT, align: 'mid', most: PW - M * 2 });
  y += 30;
  const X = { home: M + 28, mid: PW / 2, away: PW / 2 + 70, hp: M + 310, ap: PW - M - 8 };
  m.rounds.forEach(r => {
    const top = () => { box(M, y, PW - M * 2, 17, DARK); text(`Round ${r.n}, ${r.game}`, M + 6, y + 12, { bold: true, colour: '#ffffff', most: 300 }); text([r.day, `${half(r.score[0])} – ${half(r.score[1])}`].filter(Boolean).join('.  '), PW - M - 6, y + 12, { bold: true, colour: '#ffffff', align: 'right' }); y += 19; };
    room(60); top();
    r.matches.forEach((g, i) => {
      if (room(g.note ? 26 : 17)) top();
      if (i % 2) box(M, y, PW - M * 2, g.note ? 26 : 17, '#f1f4f2');
      text(g.no, M + 10, y + 12, { colour: SOFT, align: 'mid' }); text(g.sides[0], X.home, y + 12, { size: 10, bold: g.side === 0, most: 260 }); text(g.points ? half(g.points[0]) : '', X.hp, y + 12, { size: 10, bold: true, align: 'right' });
      if (g.side != null) box(X.mid - 46, y + 2, 92, 13, m.clubs[g.side].colour);
      text(g.text, X.mid, y + 12, { size: 10, bold: true, colour: g.side == null ? INK : '#ffffff', align: 'mid', most: 88 });
      text(g.sides[1], X.away, y + 12, { size: 10, bold: g.side === 1, most: 260 }); text(g.points ? half(g.points[1]) : '', X.ap, y + 12, { size: 10, bold: true, align: 'right' });
      if (g.note) text(g.note, X.mid, y + 23, { size: 8, colour: SOFT, align: 'mid', most: 400 });
      y += g.note ? 26 : 17;
    });
    y += 10;
  });
  // Every hole, and the handicaps, match by match
  m.rounds.forEach(r => {
    fresh();
    const top = (again = false) => { text(`Round ${r.n}, ${r.game}, hole by hole${again ? ' (continued)' : ''}`, M, y + 12, { size: 14, bold: true }); text(r.course, PW - M, y + 12, { colour: SOFT, align: 'right', most: 380 }); y += 24; };
    top();
    const L = 168, step = (PW - M * 2 - L - 44) / r.holes.length, mid = i => M + L + step * (i + 0.5), end = PW - M - 22;
    r.matches.forEach(g => {
      const lines = Math.ceil(g.people.length / 2), high = 16 + 15 + 12 * 2 + g.rows.length * 14 + (g.rows.length ? 0 : 14) + lines * 11 + 16;
      if (room(high)) top(true);
      text(`Match ${g.no}: ${g.sides[0]} v ${g.sides[1]}`, M, y + 11, { size: 10, bold: true, most: PW - M * 2 - 110 }); text(g.text, PW - M, y + 11, { size: 10, bold: true, align: 'right', colour: g.side == null ? INK : m.clubs[g.side].colour });
      y += 16;
      box(M, y, PW - M * 2, 14, DARK); text('Hole', M + 6, y + 10, { bold: true, colour: '#ffffff' }); r.holes.forEach((h, i) => text(h.no, mid(i), y + 10, { bold: true, colour: '#ffffff', align: 'mid' })); text('Total', end, y + 10, { bold: true, colour: '#ffffff', align: 'mid' });
      y += 15;
      [['Par', 'par'], ['Stroke index', 'si']].forEach(([w, k]) => { text(w, M + 6, y + 9, { size: 8, colour: SOFT }); r.holes.forEach((h, i) => text(h[k], mid(i), y + 9, { size: 8, colour: SOFT, align: 'mid' })); if (k === 'par' && r.holes.some(h => h.par)) text(sum(r.holes.map(h => h.par)), end, y + 9, { size: 8, colour: SOFT, align: 'mid' }); y += 12; });
      if (!g.rows.length) { text(g.note || 'No holes were scored', M + 6, y + 10, { colour: SOFT }); y += 14; }
      g.rows.forEach((x, n) => {
        if (n % 2 === 0) box(M, y, PW - M * 2, 14, '#f1f4f2');
        if (x.side != null) box(M, y, 3, 14, m.clubs[x.side].colour);
        text(x.label, M + 7, y + 10, { bold: x.kind !== 'score', most: L - 10 });
        x.cells.forEach((v, i) => { if (v?.text) { if (v.side != null) box(mid(i) - step / 2 + 1, y + 1, step - 2, 12, m.clubs[v.side].colour); text(v.text, mid(i), y + 10, { size: 8, bold: true, align: 'mid', colour: v.side == null ? INK : '#ffffff' }); } else text(v, mid(i), y + 10, { align: 'mid', bold: x.kind === 'points' }); });
        text(x.total, end, y + 10, { bold: true, align: 'mid', most: 42 }); y += 14;
      });
      g.people.forEach((p, i) => text(`${p.name}: index ${p.index === '' ? '–' : Number(p.index) < 0 ? `+${-p.index}` : p.index}, playing handicap ${p.playing === '' ? '–' : p.playing}, ${p.shots === '' ? '–' : p.shots} shot${p.shots === 1 ? '' : 's'}`, M + 6 + (i % 2) * ((PW - M * 2) / 2), y + 10 + Math.floor(i / 2) * 11, { size: 8, colour: SOFT, most: (PW - M * 2) / 2 - 12 }));
      y += lines * 11 + 16;
    });
    if (r.board.length) {
      const head = () => { text('Stableford points', M, y + 11, { size: 11, bold: true }); y += 18; };
      if (room(60)) top(true); head();
      r.board.forEach(x => { if (room(15)) { top(true); head(); } box(M, y, 3, 13, m.clubs[x.side].colour); text(x.pos, M + 18, y + 10, { align: 'mid' }); text(x.name, M + 36, y + 10, { most: 230 }); text(x.pts, M + 300, y + 10, { bold: true, align: 'right' }); text(x.why, M + 316, y + 10, { size: 8, colour: SOFT }); y += 15; });
    }
  });
  pages.forEach((p, i) => { ops = p; text(`${m.title}. Made with Leaderboard, ldrbd.app`, M, PH - 14, { size: 8, colour: SOFT, most: 560 }); text(`Page ${i + 1} of ${pages.length}`, PW - M, PH - 14, { size: 8, colour: SOFT, align: 'right' }); });

  // Objects: 1 catalog, 2 pages, 3 and 4 fonts, then the crests, then two for each page
  const objects = [], raw = (dict, data) => join([utf(`<< ${dict} /Length ${data.length} >>\nstream\n`), data, utf('\nendstream')]), used = art.filter(Boolean), base = 5 + used.length;
  objects.push(utf('<< /Type /Catalog /Pages 2 0 R >>'), utf(`<< /Type /Pages /Kids [${pages.map((_, i) => `${base + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`), ...['Helvetica', 'Helvetica-Bold'].map(f => utf(`<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`)));
  used.forEach(a => objects.push(raw(`/Type /XObject /Subtype /Image /Width ${a.w} /Height ${a.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, a.jpg)));
  pages.forEach((p, i) => objects.push(utf(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${used.length ? ` /XObject << ${used.map((a, n) => `/C${a.k} ${5 + n} 0 R`).join(' ')} >>` : ''} >> /Contents ${base + i * 2 + 1} 0 R >>`), raw('', utf(p.join('\n')))));
  const parts = [Uint8Array.from([...utf('%PDF-1.4\n%'), 0xe2, 0xe3, 0xcf, 0xd3, 10])], at = [];
  let pos = parts[0].length;
  objects.forEach((o, i) => { const one = join([utf(`${i + 1} 0 obj\n`), o, utf('\nendobj\n')]); at.push(pos); pos += one.length; parts.push(one); });
  parts.push(utf(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`));
  return join(parts);
}

// ── On the phone ─────────────────────────────────────────────────
export const base64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };
// A crest as a picture each file can hold. One that won't load is left out.
async function crestOf(url) {
  if (!url) return null;
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); if (!url.startsWith('data:')) i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = no; i.src = url; setTimeout(no, 8000); });
    const k = Math.min(1, 220 / Math.max(img.naturalWidth, img.naturalHeight)), w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k)), c = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = c.getContext('2d');
    const bytes = type => Uint8Array.from(atob(c.toDataURL(type, 0.9).split(',')[1]), q => q.charCodeAt(0));
    x.drawImage(img, 0, 0, w, h); const png = bytes('image/png');
    x.globalCompositeOperation = 'destination-over'; x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
    return { w, h, png, jpg: bytes('image/jpeg') };
  } catch { return null; }
}
/** { name, pdf, xlsx } from a match with its holes. urls: the two clubs' crests. */
export async function resultFiles(live, urls) {
  const m = resultModel(live), crests = await Promise.all(urls.map(crestOf));
  return { name: m.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Club Match', pdf: pdfOf(m, crests), xlsx: xlsxOf(m, crests) };
}
export const KINDS = { pdf: ['PDF', 'application/pdf'], xlsx: ['Excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'] };
/** Hand a file to the phone: its share menu where there is one, or a download. Has to follow a tap closely. */
export async function giveFile(bytes, name, kind) {
  const file = new File([bytes], `${name}.${kind}`, { type: KINDS[kind][1] });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return 'shared'; } catch (e) { if (e?.name === 'AbortError') return 'cancelled'; } }
  const url = URL.createObjectURL(file), a = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30e3);
  return 'saved';
}
