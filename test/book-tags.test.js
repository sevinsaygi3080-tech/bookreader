const assert = require('assert');
const { parseTags, filterByTag, normalizeTag, tagCounts, renameInTags } = require('../src/shared/book-tags.js');

assert.deepStrictEqual(parseTags('kanıt, Soru, kanıt, tanım'), ['kanıt', 'soru', 'tanım']);
assert.deepStrictEqual(parseTags(['a', 'b', 'a']), ['a', 'b']);
assert.deepStrictEqual(parseTags('  '), []);
assert.strictEqual(normalizeTag('  UzunEtiket  '), ' uzunetiket'.trim());
assert.strictEqual(normalizeTag('x'.repeat(50)).length, 30);

const books = [
    { id: 1, title: 'A', tags: ['kanıt', 'soru'] },
    { id: 2, title: 'B', tags: ['tanım'] },
    { id: 3, title: 'C' },
];
assert.deepStrictEqual(
    filterByTag(books, 'kanıt').map((b) => b.id),
    [1]
);
assert.deepStrictEqual(
    filterByTag(books, 'yok').map((b) => b.id),
    []
);
assert.strictEqual(filterByTag(books, '').length, 3);

assert.deepStrictEqual(tagCounts(books), [
    { tag: 'kanıt', count: 1 },
    { tag: 'soru', count: 1 },
    { tag: 'tanım', count: 1 },
]);
assert.deepStrictEqual(tagCounts([{ tags: ['b', 'a'] }, { tags: 'a,a,b,c' }]), [
    { tag: 'a', count: 2 },
    { tag: 'b', count: 2 },
    { tag: 'c', count: 1 },
]);
assert.deepStrictEqual(renameInTags(['a', 'b'], 'B', 'c'), ['a', 'c']);
assert.deepStrictEqual(renameInTags(['a', 'b'], 'a', 'b'), ['b']);
assert.deepStrictEqual(renameInTags(['a', 'b'], 'a', '  '), ['b']);
assert.deepStrictEqual(renameInTags(['a'], '', 'x'), ['a']);

console.log('ok  kitap etiketleri: ayrıştırma ve filtreleme');
