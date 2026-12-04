const assert = require('assert');
const { findDuplicateByHash } = require('../src/shared/book-identity.js');

const books = [
    { id: 1, title: 'A', fileHash: 'ABC' },
    { id: 2, title: 'B', fileHash: 'def' },
    { id: 3, title: 'C' },
];

assert.strictEqual(findDuplicateByHash(books, 'abc').id, 1);
assert.strictEqual(findDuplicateByHash(books, 'DEF').id, 2);
assert.strictEqual(findDuplicateByHash(books, 'yok'), null);
assert.strictEqual(findDuplicateByHash(books, ''), null);
assert.strictEqual(findDuplicateByHash([], 'abc'), null);

console.log('ok  yinelenen kitap algısı: fileHash eşleşmesi');
