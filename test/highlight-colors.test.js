const assert = require('assert');
const {
    PALETTE,
    findById,
    normalize,
    className,
    normalizeLabel,
    normalizeFilter,
    filter,
} = require('../src/shared/highlight-colors.js');

assert.deepStrictEqual(
    PALETTE.map((item) => item.id),
    ['yellow', 'green', 'blue', 'pink']
);
assert.strictEqual(findById('green').rgb.length, 3);
assert.strictEqual(normalize('bilinmeyen'), 'yellow');
assert.strictEqual(normalize(undefined), 'yellow');
assert.strictEqual(className('blue'), 'color-blue');
assert.strictEqual(normalizeLabel('  kanıt  '), 'kanıt');
assert.strictEqual(normalizeLabel('a'.repeat(100)).length, 60);
assert.strictEqual(normalizeFilter('all'), 'all');
assert.strictEqual(normalizeFilter('pembe'), 'yellow');

const highlights = [
    { page: 1, text: 'bir', color: 'yellow' },
    { page: 1, text: 'iki', color: 'green' },
    { page: 2, text: 'üç', color: 'green' },
];
assert.deepStrictEqual(
    filter(highlights, 'all').map((h) => h.text),
    ['bir', 'iki', 'üç']
);
assert.deepStrictEqual(
    filter(highlights, 'green').map((h) => h.text),
    ['iki', 'üç']
);
assert.deepStrictEqual(
    filter(highlights, 'green'),
    highlights.filter((h) => h.color === 'green')
);
assert.notStrictEqual(filter(highlights, 'all'), highlights, 'filtre kopya döndürmeli');

console.log('ok  vurgu renkleri, etiketler ve filtreleme');
