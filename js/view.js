// ================================================================
// LEADERBOARD — js/view.js
// The page behind a shared round link (view.html). Read only: it shows what is in the
// link and never touches the visitor's own profile or rounds.
// ================================================================

import { unpackRound } from './round-link.js?v=20261225e';
import { boardModel, boardHtml, holeDetail } from './board.js?v=20261225e';
import { shortNames, holeNo } from '../scoring.js?v=20261225e';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function sorry() {
  $('view-title').textContent = 'This link doesn’t work';
  $('view-meta').textContent = '';
  $('view-result').innerHTML = '';
  $('hd-leaderboard').innerHTML = '<div class="empty-card"><b>We can’t show this round</b><p>The link may be from an older version of the app, or part of it was cut off. Ask for the round to be shared again.</p></div>';
}

function closeHole() { ['hole-detail', 'hole-detail-backdrop'].forEach(id => { $(id).style.display = 'none'; }); }

function openHole(gs, h, names) {
  $('hole-detail-title').textContent = `Hole ${holeNo(gs, h)}`;
  $('hole-detail-sub').textContent = `Par ${gs.par[h]}, stroke index ${gs.si[h]}`;
  $('hole-detail-body').innerHTML = holeDetail(gs, h, names).map(r => `<div class="hd-line${r.on ? ' is-on' : ''}"><div><b>${esc(r.name)}</b><small>${esc(r.sub)}</small></div><strong>${esc(r.value)}</strong></div>`).join('');
  $('hole-detail').style.display = $('hole-detail-backdrop').style.display = 'block';
}

async function show() {
  closeHole();
  const d = await unpackRound(location.hash.slice(1));
  if (!d) { sorry(); return; }
  try {
    const gs = d.state, short = shortNames(gs.names), res = d.result ?? {};
    const first = i => short[i] ?? `Player ${i + 1}`;
    const names = { first, side: s => d.sides?.[s] ?? `${first(s * 2)} & ${first(s * 2 + 1)}` };
    const board = boardHtml(boardModel(gs, names));
    $('view-title').textContent = d.course || 'Round result';
    $('view-meta').textContent = [d.title, d.tee ? `${d.tee} tees` : '', d.date].filter(Boolean).join(' · ');
    document.title = `${d.course || 'Round result'} · Leaderboard`;
    $('view-result').innerHTML = `<div class="res-lbl"><small>${esc(res.label)}${res.how ? ` ${esc(res.how)}` : ''}</small><b>${esc(res.name)}</b></div>
      ${res.value != null && res.value !== '' ? `<div class="res-val"><b>${esc(res.value)}</b><small>${esc(res.unit)}</small></div>` : ''}`;
    $('hd-leaderboard').innerHTML = board;
    $('hd-leaderboard').querySelectorAll('[data-hole]').forEach(b => b.addEventListener('click', () => openHole(gs, Number(b.dataset.hole), names)));
    $('hd-leaderboard').querySelectorAll('[data-col]').forEach(b => { b.disabled = true; });
  } catch { sorry(); }
}

$('hole-detail-close').addEventListener('click', closeHole);
$('hole-detail-backdrop').addEventListener('click', closeHole);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeHole(); });
addEventListener('hashchange', show);
show();
