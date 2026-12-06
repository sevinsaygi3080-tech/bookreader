const assert = require('assert');
const { withNumbers, setNote, findByGroup, removeGroup } = require('../src/shared/notes.js');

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

const removed = setNote(updated.highlights, 'b', '   ');
assert.equal(findByGroup(removed.highlights, 'b').note, undefined);
assert.deepStrictEqual(withNumbers(removed.highlights).map(h => h.number), [0, 0, 0]);

const missing = setNote(highlights, 'yok', 'not');
assert.equal(missing.found, false);

// Tek grup silinince kalan notlar yeniden ve boşluksuz numaralanır.
const removedGroup = removeGroup(added.highlights, 'b');
assert.equal(findByGroup(removedGroup, 'b'), null);
assert.deepStrictEqual(withNumbers(removedGroup).map(h => h.number), [0, 0]);
const twoNotes = setNote(setNote(highlights, 'a', 'A').highlights, 'c', 'C').highlights;
assert.deepStrictEqual(withNumbers(twoNotes).map(h => h.number), [1, 0, 2]);
const firstGone = removeGroup(twoNotes, 'a');
assert.deepStrictEqual(withNumbers(firstGone).map(h => h.number), [0, 1]);

console.log('ok  vurgu notları: numaralandırma, ekleme/güncelleme/silme');
