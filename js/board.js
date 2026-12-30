// ================================================================
// LEADERBOARD — js/board.js
// The hole-by-hole leaderboard: one board, one small view per game.
// Pure functions: a round's state in, a model or HTML out. No DOM, no storage.
//
// To add a game, add an entry to VIEWS. A view returns:
//   cols   [{ label, total, key }]   one per player or pair; key is { player } or { side }
//   right  null | { label, cell(entry, i) → text, nines? }   the last column; nines = OUT and IN show it too
//   cell   (entry, colIdx, i) → { v, text?, win?, drop?, pickup?, add? }   add = what OUT and IN add up, if not v
//   legend one short sentence
// Rules for shading: only an outright winner of the hole, or exactly the scores that count.
// ================================================================

import {
  strokesOnHole, indivStrokesOnHole, stablefordPoints,
  usesFullHandicap, isBestTwoTeam, isShamblePairs, drivesUsed, isScrambleMatch,
  combinedScoreUsesNet, best2Counting, betterBallCounting, underPar, split6Totals, pairTotalsMode, isScramblePairTotals, wolfOnHole, rowanBefore, rowanScores, rowanState, holeIndex,
} from '../scoring.js?v=20261230f';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sum = a => a.reduce((t, v) => t + (v ?? 0), 0);

export const signed = n => (n === 0 ? 'E' : n > 0 ? `+${n}` : `−${Math.abs(n)}`);
const upDown = n => (n === 0 ? 'AS' : n > 0 ? `${n} UP` : `${-n} DN`);

// Index of the single best value, or -1 when it is shared.
function outright(values, low) {
  const best = low ? Math.min(...values) : Math.max(...values);
  const at = values.flatMap((v, i) => (v === best ? [i] : []));
  return at.length === 1 ? at[0] : -1;
}

// One letter each, two when first letters clash, then a number if they still do.
export function shortInitials(names) {
  const parts = names.map(n => String(n ?? '?').trim().split(/\s+/));
  const one = parts.map(p => (p[0][0] ?? '?').toUpperCase());
  // "User1" and "User2" differ only by their number, so use that
  const digit = names.map(n => String(n ?? '').trim().match(/\d$/)?.[0]);
  const two = parts.map((p, i) => one[i] + (digit[i] ?? (p.length > 1 ? p[p.length - 1][0].toUpperCase() : (p[0][1] ?? ''))));
  const out = one.map((c, i) => (one.filter(x => x === c).length > 1 ? two[i] : c));
  return out.map((c, i) => (out.filter(x => x === c).length > 1 ? `${c[0]}${i + 1}` : c));
}

// Long names are cut to fit, but keep the surname letter that tells two players apart.
const fit = label => (label.length > 9 ? label.replace(/^(.{5}).*?( \S)?$/, (_, a, b) => (b ? `${a}…${b}` : label)) : label);

export function shotsOnHole(gs, pi, h) {
  const si = gs.si?.[h];
  return usesFullHandicap(gs.format)
    ? indivStrokesOnHole(gs.playingHandicaps?.[pi] ?? 0, si)
    : strokesOnHole(gs.matchHandicaps?.[pi] ?? 0, si);
}

const is2v2Scramble  = gs => gs.format === 'texas' && (gs.texasScoringFmt === 'match' || isScramblePairTotals(gs));
const isOneBallPairs = gs => ['foursomes', 'greensomes'].includes(gs.format) || is2v2Scramble(gs);
const pairMode       = gs => (is2v2Scramble(gs) ? gs.texasScoringFmt : gs.teamScoringMode ?? 'match');

const net       = (e, pi) => e.nets?.[pi] ?? (e.grosses[pi] - (e.extras?.[pi] ?? 0));
const bothUp    = (e, side) => !!(e.pickups?.[side * 2] && e.pickups?.[side * 2 + 1]);
const parSoFar  = gs => sum((gs.log ?? []).map((e, i) => e.par ?? gs.par?.[i]));

// ── Shared pieces ────────────────────────────────────────────────
// Columns for individual games, leader first. Equal scores keep the order of play.
function playerCols(gs, first, totals, { low = false, show = String } = {}) {
  return gs.names
    .map((_, i) => ({ label: first(i), total: show(totals?.[i] ?? 0), key: { player: i }, sort: totals?.[i] ?? 0 }))
    .sort((a, b) => (low ? a.sort - b.sort : b.sort - a.sort) || a.key.player - b.key.player);
}

// Two sides in a match: up/down in the header, running state on the right.
function matchView(gs, labels, keys, cell, what) {
  const ms = gs.matchScore ?? 0;
  return {
    cols: labels.map((label, i) => ({ label, total: upDown(i ? -ms : ms), key: keys[i] })),
    right: { label: 'State', cell: e => upDown(e.matchAfter ?? 0) },
    cell: (e, c) => ({ ...cell(e, c), win: (c ? -1 : 1) * (e.result ?? 0) > 0 }),
    legend: `${what}. Shaded = won the hole. State is for ${labels[0]}.`,
  };
}

// Two sides on totals: running gap on the right, seen from the first side.
function gapView(gs, labels, keys, cell, { low, totals, legend }) {
  const gaps = [];
  let run = 0;
  (gs.log ?? []).forEach(e => { run += (cell(e, 0).v - cell(e, 1).v) * (low ? -1 : 1); gaps.push(run); });
  return {
    cols: labels.map((label, i) => ({ label, total: totals[i], key: keys[i] })),
    right: { label: 'Gap', cell: (_, i) => (gaps[i] === 0 ? 'Level' : signed(gaps[i])) },
    cell: (e, c) => ({ ...cell(e, c), win: outright([cell(e, 0).v, cell(e, 1).v], low) === c }),
    legend: `${legend} Shaded = best on the hole. Gap is for ${labels[0]}.`,
  };
}

// Better Ball and Combined Score on Stableford or Stroke Play: what each pair counted.
function pairTotalsView(gs, labels, what) {
  const low = pairTotalsMode(gs) === 'stroke', par = parSoFar(gs) * (gs.format === 'csm' ? 2 : 1);
  return gapView(gs, labels, [{ side: 0 }, { side: 1 }], (e, s) => ({ v: e.sideScores[s], pickup: bothUp(e, s) }), {
    low,
    totals: [0, 1].map(s => (low ? signed((gs.teamNets?.[s] ?? 0) - par) : String(gs.teamPts?.[s] ?? 0))),
    legend: low ? `${what} net, totals to par.` : `${what} points.`,
  });
}

const twoDigits = n => String(n).padStart(2, '0');

// Shamble: how many drives each player has had used, once any is recorded
function drivesLine(gs, { first }) {
  if (gs.format !== 'shamble' || !(gs.log ?? []).some(e => e.drives?.some(d => d >= 0))) return '';
  return ` Drives used: ${drivesUsed(gs).map((n, i) => `${first(i)} ${n}`).join(', ')}.`;
}

// Winner / chair names when they are all short, otherwise initials.
function tags(gs, first) {
  const names = gs.names.map((_, i) => first(i));
  return names.every(n => n.length <= 6) ? names : shortInitials(gs.names);
}

// ── One view per game ────────────────────────────────────────────
const VIEWS = {
  stableford(gs, { first }) {
    return {
      cols: playerCols(gs, first, gs.totals), right: null,
      cell: (e, pi) => ({ v: e.holePts[pi], pickup: e.pickups?.[pi], win: gs.names.length > 1 && outright(e.holePts, false) === pi }),
      legend: gs.names.length > 1 ? 'Points. Shaded = best on the hole.' : 'Points on each hole.',
    };
  },

  stroke(gs, { first }) {
    const par = parSoFar(gs);
    return {
      cols: playerCols(gs, first, gs.totals, { low: true, show: t => signed(t - par) }), right: null,
      cell: (e, pi) => ({ v: net(e, pi), pickup: e.pickups?.[pi], win: gs.names.length > 1 && outright(gs.names.map((_, i) => net(e, i)), true) === pi }),
      legend: `Net scores, totals to par.${gs.names.length > 1 ? ' Shaded = best on the hole.' : ''}`,
    };
  },

  match(gs, { first }) {
    return matchView(gs, [first(0), first(1)], [{ player: 0 }, { player: 1 }],
      (e, pi) => ({ v: net(e, pi), pickup: e.pickups?.[pi] }), 'Net scores');
  },

  skins(gs, { first }) {
    const tag = tags(gs, first);
    const won = e => e.winner != null && e.winner >= 0;
    const tied = e => (e.sharedBy ? 'Shared' : gs.skinsCarry === false ? 'None' : 'Carry');
    return {
      cols: playerCols(gs, first, gs.skins),
      right: { label: 'Skin', cell: e => (won(e) ? `${tag[e.winner]}${e.potWon > 1 ? ` ×${e.potWon}` : ''}` : tied(e)) },
      cell: (e, pi) => ({ v: net(e, pi), pickup: e.pickups?.[pi], win: won(e) && e.winner === pi }),
      legend: 'Net scores. Shaded = won the skin.',
    };
  },

  itc(gs, { first }) {
    const tag = tags(gs, first);
    return {
      cols: playerCols(gs, first, gs.pts),
      right: { label: 'Chair', cell: e => (e.newChair == null ? '–' : `${tag[e.newChair]}${e.pointScoredBy != null ? ' +1' : ''}`) },
      cell: (e, pi) => ({ v: net(e, pi), pickup: e.pickups?.[pi], win: e.winner === pi }),
      legend: 'Net scores. Shaded = won the hole. +1 = kept the chair.',
    };
  },

  split6(gs, { first }) {
    return {
      cols: playerCols(gs, first, split6Totals(gs)), right: null,
      cell: (e, pi) => ({ v: e.holePts[pi], text: `${e.holePts[pi]}${e.pickups?.[pi] ? '<sup>P</sup>' : ''}`, win: outright(e.holePts, false) === pi }),
      legend: 'Share of 6 points. Shaded = largest share.',
    };
  },

  // Points won, with the Wolf on the right
  wolf(gs, { first }) {
    const tag = shortInitials(gs.names), now = wolfOnHole(gs, gs.log?.length ?? 0);
    return {
      cols: playerCols(gs, first, gs.totals),
      right: { label: 'Wolf', cell: e => (e.open ? `${tag[e.wolf]} ?` : `${tag[e.wolf]}${e.blind ? ' blind' : e.lone ? ' alone' : ''}`) },
      cell: (e, pi) => ({ v: e.holePts[pi], pickup: false, text: `${e.holePts[pi]}${e.pickups?.[pi] ? '<sup>P</sup>' : ''}`, win: e.holePts[pi] > 0 }),
      legend: `Points. Shaded = won the hole. Alone = Lone Wolf.${gs.wolfBlind ? ' Blind = Blind Wolf.' : ''}${now ? ` Next Wolf: ${first(now.wolf)}.` : ''}`,
    };
  },

  // Net scores, with where the game stood after each hole on the right
  rowan(gs, { first }) {
    const { solo } = rowanBefore(gs), tag = shortInitials(gs.names), two = gs.rowanTwoUp;
    const cols = playerCols(gs, first, rowanScores(gs), { show: n => (solo == null ? (two ? String(n) : 'AS') : n ? `${n} UP` : '–') });
    const order = cols.map(c => c.key.player);
    return {
      cols, right: { label: 'State', cell: e => rowanState(e, tag, two, order) },
      cell: (e, pi) => ({ v: net(e, pi), pickup: e.pickups?.[pi], win: e.winners.includes(pi) }),
      legend: `${gs.rowanGross ? 'Gross' : 'Net'} scores. Shaded = won the hole. State = who is ahead after it${two ? ', or points in the order shown' : ''}.`,
    };
  },

  betterball(gs, { side }) {
    if (pairTotalsMode(gs)) return pairTotalsView(gs, [side(0), side(1)], 'Counting');
    return matchView(gs, [side(0), side(1)], [{ side: 0 }, { side: 1 }],
      (e, s) => ({ v: (s ? e.bbB : e.bbA)?.net, pickup: bothUp(e, s) }), 'Counting net');
  },

  csm(gs, { side }) {
    if (pairTotalsMode(gs)) return pairTotalsView(gs, [side(0), side(1)], 'Combined');
    return matchView(gs, [side(0), side(1)], [{ side: 0 }, { side: 1 }],
      (e, s) => ({ v: s ? e.totalB : e.totalA, pickup: bothUp(e, s) }), combinedScoreUsesNet(gs) ? 'Combined net' : 'Combined points');
  },

  // Each pair's number for the hole, with the points won or lost on the right
  daytona(gs, { side }) {
    const labels = [side(0), side(1)];
    return {
      cols: labels.map((label, s) => ({ label, total: String(gs.teamPts?.[s] ?? 0), key: { side: s } })),
      right: { label: 'Pts', cell: e => (e.result ? signed(e.holePtsA - e.holePtsB) : '0') },
      cell: (e, s) => ({
        v: e.sideScores[s], text: `${twoDigits(e.sideScores[s])}${e.flipped === s ? '<sup class="is-flip">F</sup>' : ''}`,
        win: (s ? -1 : 1) * e.result > 0, add: s ? e.holePtsB : e.holePtsA,
      }),
      legend: `Pair numbers. Shaded = won the hole. F = flipped. Pts are for ${labels[0]}. OUT and IN add up points.`,
    };
  },

  shamblePairs(gs, names) {
    const view = pairTotalsView(gs, [names.side(0), names.side(1)], gs.shambleCount === 2 ? 'Both partners’' : 'Counting');
    return { ...view, legend: `${view.legend}${drivesLine(gs, names)}` };
  },

  pairs(gs, { side }) {
    const labels = [side(0), side(1)], keys = [{ side: 0 }, { side: 1 }], mode = pairMode(gs);
    const nets = (e, s) => ({ v: e.nets[s], pickup: e.pairPickups?.[s], ...(e.conceded != null ? { text: e.conceded === s ? 'C' : '–', say: e.conceded === s ? 'conceded' : 'won, conceded' } : {}) });
    if (isScrambleMatch(gs)) {
      const view = matchView(gs, labels, keys, nets, 'Pair net');
      return { ...view, right: { ...view.right, nines: true }, legend: `${view.legend}${(gs.log ?? []).some(e => e.conceded != null) ? ' C = conceded.' : ''}` };
    }
    if (mode === 'match') return matchView(gs, labels, keys, nets, 'Pair net');
    if (mode === 'stroke') {
      const par = parSoFar(gs);
      return gapView(gs, labels, keys, nets, { low: true, totals: [0, 1].map(s => signed((gs.teamNets?.[s] ?? 0) - par)), legend: 'Pair net, totals to par.' });
    }
    return gapView(gs, labels, keys, (e, s) => ({ v: (s ? e.holePtsB : e.holePtsA) ?? 0, pickup: e.pairPickups?.[s] }),
      { low: false, totals: [0, 1].map(s => String(gs.teamPts?.[s] ?? 0)), legend: 'Pair points.' });
  },

  best2(gs, names) {
    const { first } = names;
    return {
      cols: playerCols(gs, first, gs.totals),
      right: { label: 'Team', total: String(gs.groupTotal ?? 0), cell: e => String(e.holeB2 ?? 0) },
      cell: (e, pi) => { const on = best2Counting(e.holePts).includes(pi); return { v: e.holePts[pi], pickup: e.pickups?.[pi], win: on, drop: !on }; },
      legend: `Points. Shaded = the two that count.${drivesLine(gs, names)}`,
    };
  },

  // One team, one ball: gross and net side by side, and whose drive it was.
  teamScramble(gs) {
    const stroke = gs.format === 'texas' && gs.texasScoringFmt === 'stroke';
    const log = gs.log ?? [], tag = shortInitials(gs.names);
    const cols = [
      { label: 'Gross', get: e => e.gross },
      { label: 'Net', get: e => e.net },
      ...(stroke ? [] : [{ label: 'Points', get: e => e.pts }]),
    ];
    return {
      cols: cols.map(c => ({ label: c.label, total: String(sum(log.map(c.get))), key: null })),
      right: { label: 'Drive', cell: e => tag[e.driverIdx] ?? '–' },
      cell: (e, c) => ({ v: cols[c].get(e) }),
      legend: 'Team score on each hole. Drive = whose tee shot was used.',
    };
  },
};

function viewFor(gs) {
  if (isBestTwoTeam(gs)) return VIEWS.best2;
  if (isShamblePairs(gs)) return VIEWS.shamblePairs;
  if (isOneBallPairs(gs)) return VIEWS.pairs;
  if (gs.format === 'texas' || gs.format === 'groupscramble') return VIEWS.teamScramble;
  return VIEWS[gs.format] ?? null;
}

// ── Model ────────────────────────────────────────────────────────
// names: { first(i), side(s) } — the labels the rest of the app uses.
export function boardModel(gs, names) {
  const view = viewFor(gs)?.(gs, names);
  if (!view) return null;
  const log = gs.log ?? [], total = gs.numHoles ?? 18, offset = gs.holeOffset ?? 0;

  // Always in card order, wherever the round started. i is the hole's place in the order of play.
  const holes = Array.from({ length: total }, (_, at) => {
    const n = offset + at + 1, i = holeIndex(gs, n), e = log[i];
    return {
      i, n, par: gs.par?.[i], si: gs.si?.[i],
      played: !!e, current: i === log.length, edited: !!e?.edited,
      cells: view.cols.map(c => (e ? view.cell(e, c.key?.player ?? c.key?.side ?? view.cols.indexOf(c), i) : null)),
      right: e && view.right ? view.right.cell(e, i) : '',
    };
  });

  // OUT after hole 9 and IN after hole 18, each adding up the cells above it
  const rows = [];
  let nine = [];
  holes.forEach((h, i) => {
    rows.push(h);
    nine.push(h);
    if (h.n % 9 && i < total - 1) return;
    const played = nine.filter(x => x.played);
    rows.push({
      nine: h.n <= 9 ? 'OUT' : 'IN', par: sum(nine.map(x => x.par)),
      cells: view.cols.map((_, c) => (played.length ? sum(played.map(x => x.cells[c].add ?? x.cells[c].v)) : null)),
      right: view.right?.nines && played.length ? played[played.length - 1].right : '',
    });
    nine = [];
  });

  return { cols: view.cols, right: view.right, rows, legend: view.legend, anyEdited: holes.some(h => h.edited), final: log.length >= total };
}

// ── HTML ─────────────────────────────────────────────────────────
function cellHtml(c) {
  if (!c) return '<span class="hb-c is-empty">·</span>';
  const cls = c.win ? ' is-win' : c.drop ? ' is-drop' : '';
  return `<span class="hb-c${cls}"><i>${c.pickup ? 'P' : c.text ?? c.v ?? '–'}</i></span>`;
}

function rowLabel(m, r) {
  const say = !r.played ? ['not played yet'] : r.cells.map((c, i) => `${m.cols[i].label} ${!c ? 'no score yet' : c.pickup ? 'picked up' : c.say ?? c.v}${c?.win ? ', shaded' : ''}`);
  return [`Hole ${r.n}, par ${r.par}, stroke index ${r.si}`, ...say,
    r.played && m.right ? `${m.right.label} ${r.right}` : '', r.edited ? 'edited' : ''].filter(Boolean).join('. ');
}

export function boardHtml(m) {
  const head = m.cols.map((c, i) => `<button type="button" class="hb-h" data-col="${i}"${c.key ? '' : ' disabled'}>
      <span>${esc(m.cols.length > 2 ? fit(c.label) : c.label)}</span><b>${esc(c.total)}</b></button>`).join('');
  const right = m.right ? `<div class="hb-h hb-r"><span>${esc(m.right.label)}</span>${m.right.total ? `<b>${esc(m.right.total)}</b>` : ''}</div>` : '';
  const rows = m.rows.map(r => {
    if (r.nine) {
      return `<div class="hb-row hb-nine"><span class="hb-n">${r.nine}</span><span class="hb-p"><b>${r.par}</b></span>
        ${r.cells.map(v => `<span class="hb-c">${v ?? '–'}</span>`).join('')}${m.right ? `<span class="hb-r">${esc(r.right)}</span>` : ''}</div>`;
    }
    const cls = `${r.current ? ' is-now' : ''}${r.played ? '' : ' is-future'}`;
    return `<button type="button" class="hb-row${cls}" data-hole="${r.i}" aria-label="${esc(rowLabel(m, r))}">
      <span class="hb-n">${r.n}${r.edited ? '<em>✎</em>' : ''}</span><span class="hb-p"><b>${r.par ?? '–'}</b><small>${r.si ?? '–'}</small></span>
      ${r.cells.map(cellHtml).join('')}${m.right ? `<span class="hb-r">${esc(r.right)}</span>` : ''}</button>`;
  }).join('');
  return `<div class="hb" style="--n:${m.cols.length};--r:${m.right ? '54px' : '0px'}">
      <div class="hb-row hb-head"><span class="hb-n">Hole</span><span class="hb-p"><small>Par SI</small></span>${head}${right}</div>
      ${rows}
    </div>
    <p class="hb-key">${esc(m.legend)}${m.anyEdited ? ' ✎ = edited.' : ''}<span> Tap a hole for detail.</span></p>`;
}

// ── Hole detail ──────────────────────────────────────────────────
// How each score on a hole was worked out, as rows of { name, sub, value, on }.
export function holeDetail(gs, h, names) {
  const e = gs.log?.[h], fmt = gs.format, par = gs.par?.[h];
  const shots = n => (n ? `${n} ${n === 1 ? 'shot' : 'shots'}` : 'no shots');
  const pts   = n => `${n} ${n === 1 ? 'pt' : 'pts'}`;
  const work  = (gross, extra, points, picked) =>
    `${picked ? `Picked up, scored as ${gross}` : `Gross ${gross}`}, ${shots(extra)}, net ${gross - extra}${points != null ? `, ${pts(points)}` : ''}`;
  const drive = i => (i != null && i >= 0 && gs.names[i] ? `${names.first(i)}’s drive` : '');

  if (isOneBallPairs(gs)) {
    if (!e) return [];
    const inPts = pairMode(gs) === 'stableford';
    if (e.conceded != null) {
      return [0, 1].map(s => ({ name: names.side(s), value: s === e.conceded ? 'Conceded' : 'Won', on: s !== e.conceded, sub: drive(e.grosses[2 + s]) || 'No score kept' }));
    }
    return [0, 1].map(s => {
      const p = s ? e.holePtsB : e.holePtsA;
      return {
        name: names.side(s), value: inPts ? pts(p ?? 0) : String(e.nets[s]), on: (s ? -1 : 1) * (e.result ?? 0) > 0,
        sub: [work(e.grosses[s], e.extras[s], inPts ? p ?? 0 : null, e.pairPickups?.[s]), drive(e.grosses[2 + s])].filter(Boolean).join('. '),
      };
    });
  }
  if (fmt === 'texas' || fmt === 'groupscramble') {
    if (!e) return [];
    const stroke = gs.texasScoringFmt === 'stroke' && fmt === 'texas';
    return [{ name: gs.teamName ?? 'Team', value: stroke ? String(e.net) : pts(e.pts ?? 0), on: false,
      sub: [work(e.gross, e.teamExtra ?? 0, stroke ? null : e.pts ?? 0), drive(e.driverIdx)].filter(Boolean).join('. ') }];
  }

  if (e && fmt === 'daytona') {
    return [0, 1].flatMap(s => {
      const two = [s * 2, s * 2 + 1], by = gs.names.map((_, i) => i).filter(i => !two.includes(i)).sort((a, b) => e.grosses[a] - e.grosses[b])[0];
      const capped = two.some(i => e.counts[i] !== e.nets[i]) ? `, no score over ${gs.daytonaCap} counted` : '';
      return [{
        name: names.side(s), value: twoDigits(e.sideScores[s]), on: (s ? -1 : 1) * e.result > 0,
        sub: `${gs.daytonaGross ? 'Gross' : 'Net'} ${e.counts[two[0]]} and ${e.counts[two[1]]}${capped}${e.flipped === s ? `. ${twoDigits(e.numbersBefore[s])} flipped by ${names.first(by)}’s ${underPar(e.grosses[by], e.par).toLowerCase()}` : ''}`,
      }, ...two.map(i => ({
        name: names.first(i), on: false, value: String(e.nets[i]),
        sub: `${work(e.grosses[i], e.extras[i], null, e.pickups?.[i])}${e.birdies[i] ? `. ${underPar(e.grosses[i], e.par)}` : ''}`,
      }))];
    });
  }

  // Wolf: in tee order, with what each player was on the hole
  if (fmt === 'wolf') {
    const on = wolfOnHole(gs, h), order = on?.order ?? gs.names.map((_, i) => i);
    return order.map(i => {
      const role = i === on?.wolf ? (e?.blind ? 'Blind Wolf' : e?.lone ? 'Lone Wolf' : 'Wolf') : e?.partner === i ? 'Wolf Pack' : '';
      const extra = shotsOnHole(gs, i, h);
      return {
        name: names.first(i) + (role ? `, ${role}` : ''), on: !!e && e.holePts[i] > 0, value: e ? pts(e.holePts[i]) : '',
        sub: e ? work(e.grosses[i], extra, null, e.pickups?.[i]) : extra ? `Gets ${shots(extra)}` : 'No shots here',
      };
    });
  }

  // Rowan: the solo player first, then the two against them
  if (fmt === 'rowan') {
    const { solo } = rowanBefore(gs, h), known = h <= gs.log.length && solo != null;
    return (known ? [solo, ...[0, 1, 2].filter(i => i !== solo)] : [0, 1, 2]).map(i => {
      const extra = shotsOnHole(gs, i, h);
      return {
        name: names.first(i) + (known && i === solo ? ', on their own' : ''), on: !!e?.winners.includes(i), value: e ? String(e.nets[i]) : '',
        sub: e ? work(e.grosses[i], extra, null, e.pickups?.[i]) + (e.counted?.includes(i) ? '. Counts' : '') : extra ? `Gets ${shots(extra)}` : 'No shots here',
      };
    });
  }

  const totals  = pairTotalsMode(gs);
  const inPts   = fmt === 'stableford' || isBestTwoTeam(gs) || totals === 'stableford' || (fmt === 'csm' && !totals && !combinedScoreUsesNet(gs));
  const count2  = e && fmt === 'best2' ? best2Counting(e.holePts) : [];
  const bbCount = e && fmt === 'betterball' ? betterBallCounting(gs.names.map((_, i) => { const x = shotsOnHole(gs, i, h); return inPts ? stablefordPoints(e.grosses[i], x, par) : e.grosses[i] - x; }), !inPts) : null;
  return gs.names.map((_, i) => {
    const extra = shotsOnHole(gs, i, h);
    if (!e) return { name: names.first(i), sub: extra ? `Gets ${shots(extra)}` : 'No shots here', value: '', on: false };
    const gross = e.grosses[i], n = gross - extra;
    const p = inPts ? stablefordPoints(gross, extra, par) : null;
    const counts = e.counted && fmt === 'shamble' ? e.counted.includes(i) : fmt === 'best2' ? count2.includes(i) : bbCount ? bbCount.includes(i) : null;
    const share  = fmt === 'split6' ? e.holePts[i] : null;
    return {
      name: names.first(i), on: counts ?? false,
      sub: work(gross, extra, p, e.pickups?.[i]) + (counts ? '. Counts' : counts === false ? '. Doesn’t count' : '') + (e.drives?.includes(i) ? '. Drive used' : ''),
      value: share != null ? pts(share) : inPts ? pts(p) : String(n),
    };
  });
}
