// Shared round links. Run: node tests/round-link.test.mjs
import assert from 'node:assert/strict';
import * as S from '../scoring.js';
import { boardModel, boardHtml } from '../js/board.js';
import { packRound, unpackRound, slimState, clean } from '../js/round-link.js';

const par = Array(18).fill(4), si = Array.from({ length: 18 }, (_, i) => i + 1);
const names = g => ({ first: i => g.names[i], side: s => `P${s}` });
const html = g => boardHtml(boardModel(g, names(g)));
const round = format => {
  let g = S.buildInitialState({ format, names: ['Zoë O’Brien', 'Sam', 'Ana', 'Jo'], handicapIndexes: [5, 9, 12, 20], playingHandicaps: [5, 9, 12, 20], matchHandicaps: [0, 4, 7, 15],
    allowancePct: 100, si, par, numHoles: 18, holeOffset: 0, courseName: 'C', teeName: 'T', groupNumber: 1, totalGroups: 1 });
  for (let h = 0; h < 18; h++) g = S.processHole(g, [4 + (h % 2), 5, 4 + (h % 3), 6]);
  return { ...g, deviceToken: 'secret' };
};

// The board from a link is the board on the phone
for (const f of ['stableford', 'stroke', 'skins', 'itc', 'betterball', 'csm']) {
  const g = round(f), text = await packRound({ v: 1, state: slimState(g) });
  assert.match(text, /^[\w-]+$/, 'safe in a link'); assert.ok(text.length < 6000, `${f} ${text.length}`);
  const d = await unpackRound(text);
  assert.equal(html(d.state), html(g), f); assert.equal(d.state.deviceToken, undefined);
}

// Phones that can't squeeze still make a link that opens
const g = round('stableford'), CS = globalThis.CompressionStream;
delete globalThis.CompressionStream;
const plain = await packRound({ v: 1, state: slimState(g) });
globalThis.CompressionStream = CS;
assert.equal(plain[0], 'j'); assert.equal(html((await unpackRound(plain)).state), html(g));

// Damaged, old and hostile links
for (const bad of ['', 'z', 'zzzz', 'j!!', plain.slice(0, 400), await packRound({ v: 2 }), await packRound({ v: 1, state: { ...slimState(g), numHoles: 1e9 } }), await packRound('x'.repeat(300000))]) assert.equal(await unpackRound(bad), null);
assert.deepEqual(clean({ a: ['<img src=x onerror="y">', 3, null] }), { a: ['img src=x onerror=y', 3, null] });
const evil = (await unpackRound(await packRound({ v: 1, state: { ...slimState(g), par: ['<img src=x>', ...par.slice(1)] } }))).state;
assert.ok(!html(evil).includes('<img'));
console.log('round-link: ok');
