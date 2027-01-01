// Reading a club's handicap list (js/handicap-file.js). Run: node tests/handicap-file.test.mjs
import assert from 'node:assert/strict';
const H = await import('../js/handicap-file.js');
const read = t => { const l = H.readList(t); assert.ok(H.canRead(l), JSON.stringify(l)); return H.peopleIn(l).map(p => [p.name, p.cdh, p.hcp]); };
assert.deepEqual(read('\uFEFFFirst Name,Surname,CDH ID Number,Playing Handicap,Handicap Index\r\nAnn,"O""Hara",1012345678,14,12.4\r\nBo,Lee,1012345679,0,+1.2\r\n'), [['Ann O"Hara', '1012345678', 12.4], ['Bo Lee', '1012345679', -1.2]]);
assert.deepEqual(read('East Berks handicaps\n1 January 2027\n\nName;CDH;H.I.\n"Smith, Ann";1012345678;12,4\n'), [['Ann Smith', '1012345678', 12.4]], 'a title first, semicolons, and surname first');
assert.deepEqual(read('Ann Smith\t12.4\nBo Lee\t8\n'), [['Ann Smith', null, 12.4], ['Bo Lee', null, 8]], 'pasted, no headings');
assert.deepEqual(read('Ann,Smith,1012345678,12.4\nBo,Lee,1012345679,3.1'), [['Ann Smith', '1012345678', 12.4], ['Bo Lee', '1012345679', 3.1]]);
assert.deepEqual(['12.4', '54', '54.1', '55', '+2.3', '-2.3', '', 'NH', '12.4N', '0.0', '+0', '1012345678', '28.47'].map(H.indexOf), [12.4, 54, null, null, -2.3, -2.3, null, null, 12.4, 0, 0, null, 28.4]);
assert.deepEqual(['1012345678', '1.01E+09', '', '12'].map(H.cdhOf), ['1012345678', null, null, null]);
assert.equal(H.canRead(H.readList('hello')), false); assert.equal(H.canRead(H.readList('')), false);

const squad = [{ id: 1, name: 'Ann Smith', hcp: 12.4, cdh: '1000000001' }, { id: 2, name: 'Bo Lee', hcp: 8 }, { id: 3, name: 'Cy Ray', hcp: 5, cdh: '1000000003' }, { id: 4, name: 'Di Fox', hcp: 20 }], p = (name, hcp, cdh = null) => ({ name, hcp, cdh });
const kinds = (list, others) => H.matchList(list, squad, others).map(r => [r.kind, r.id ?? null, r.on]);
assert.deepEqual(kinds([p('Annie Smith', 11.9, '1000000001'), p('bo  lee', 8), p('Cy Ray', 4, '1999999999'), p('Ed New', 9), p('Flo Away', 7), p('Di Fox', null), p('Gus Nil', null)], ['Flo Away']),
  [['change', 1, true], ['same', 2, false], ['check', 3, false], ['new', null, true], ['bad', null, false], ['bad', 4, false], ['skip', null, false]]);
assert.deepEqual(kinds([p('Bo Lee', 9), p('Bo Lee', 20)]).map(x => x[0]), ['check', 'bad'], 'two of the same name are never guessed between');
assert.deepEqual(kinds([p('Bo Lee', 8, '1000000002')]), [['change', 2, true]], 'the CDH number is news too');
assert.deepEqual(H.matchList(Array.from({ length: 300 }, (_, i) => p(`Member ${i} X`, 10)), squad).filter(r => r.on).length, 0, 'a whole membership is not added to the team');
console.log('handicap file ok');
