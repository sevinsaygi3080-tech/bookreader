const assert = require('assert');
const { nextIndex } = require('../src/shared/navigation.js');

assert.equal(nextIndex(-1, 1, 3), 0, 'ilk sonuç');
assert.equal(nextIndex(0, 1, 3), 1, 'sonraki sonuç');
assert.equal(nextIndex(2, 1, 3), 0, 'son kelimeden ilke sar');
assert.equal(nextIndex(0, -1, 3), 2, 'ilk kelimeden sona sar');
assert.equal(nextIndex(1, -1, 3), 0, 'önceki sonuç');
assert.equal(nextIndex(0, 1, 0), -1, 'sonuç yoksa -1');
assert.equal(nextIndex(0, -1, 1), 0, 'tek sonuçta yerinde kal');
console.log('ok  sarmalı sonuç gezinmesi (PDF + EPUB)');
