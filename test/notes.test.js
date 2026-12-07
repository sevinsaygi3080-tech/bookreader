const assert = require('assert');
const { withNumbers, setNote, findByGroup, removeGroup, nextNumber } = require('../src/shared/notes.js');

const highlights = [
    { page: 1, text: 'ilk', groupId: 'a' },
    { page: 1, text: 'ikinci', groupId: 'b' },
    { page: 2, text: 'üçüncü', groupId: 'c' },
];

assert.deepStrictEqual(withNumbers(highlights).map(h => h.number), [0, 0, 0]);

const added = setNote(highlights, 'b', 'Bu not');
assert.ok(added.found);
const numbered = withNumbers(added.highlights);
assert.deepStrictEqual(numbered.map(h => h.number), [0, 1, 0]);
assert.equal(findByGroup(numbered, 'b').note, 'Bu not');

const updated = setNote(added.highlights, 'b', '  Yeni not  ');
assert.equal(findByGroup(updated.highlights, 'b').note, 'Yeni not');
// #5: aynı gruba tekrar not yazılınca numara değişmez (kayıtta sabit).
assert.equal(findByGroup(updated.highlights, 'b').number, 1);

const removed = setNote(updated.highlights, 'b', '   ');
assert.equal(findByGroup(removed.highlights, 'b').note, undefined);
// Not silinse bile numara kayıtta rezerve kalır; görüntü only-when-noted olduğu için 0.
assert.equal(findByGroup(removed.highlights, 'b').number, 1);
assert.deepStrictEqual(withNumbers(removed.highlights).map(h => h.number), [0, 0, 0]);

const missing = setNote(highlights, 'yok', 'not');
assert.equal(missing.found, false);

// Tek grup silinince kalan notların numaraları kaymaz; silinen numara boşluk bırakır.
const removedGroup = removeGroup(added.highlights, 'b');
assert.equal(findByGroup(removedGroup, 'b'), null);
assert.deepStrictEqual(withNumbers(removedGroup).map(h => h.number), [0, 0]);
const twoNotes = setNote(setNote(highlights, 'a', 'A').highlights, 'c', 'C').highlights;
assert.deepStrictEqual(withNumbers(twoNotes).map(h => h.number), [1, 0, 2]);
const firstGone = removeGroup(twoNotes, 'a');
assert.deepStrictEqual(withNumbers(firstGone).map(h => h.number), [0, 2], '1 numaralı not silinince 2 kaymamalı');

// High-water: kayıt dışından gelen en büyük numara da bir sonraki numarayı belirler (#5).
const hw = setNote(highlights, 'b', 'x', 5);
assert.equal(findByGroup(hw.highlights, 'b').number, 6);
assert.equal(hw.maxNote, 6);
assert.equal(nextNumber(twoNotes), 2);
assert.equal(nextNumber(twoNotes, 9), 9);
// Eski kayıtlar (numara yok) geriye dönük uyumlu: 1'den sırayla numaralanır.
assert.deepStrictEqual(
    withNumbers([{ note: 'a', groupId: 'x' }, { groupId: 'y' }, { note: 'b', groupId: 'z' }]).map(h => h.number),
    [1, 0, 2]
);

console.log('ok  vurgu notları: sabit numaralar, boşluklu silme, high-water');
