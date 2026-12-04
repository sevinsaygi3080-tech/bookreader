const assert = require('assert');
const { LruCache } = require('../src/shared/lru-cache.js');

const cache = new LruCache({ maxEntries: 2, maxChars: 1000 });
cache.set('a', 'A');
cache.set('b', 'B');
assert.strictEqual(cache.size, 2);

// 'a' okunduğu için tazelenir; 'b' en eski olduğundan atılır.
cache.get('a');
cache.set('c', 'C');
assert.ok(cache.has('a'), 'tazelenen kayıt atıldı');
assert.ok(!cache.has('b'), 'en eski kayıt atılmadı');
assert.ok(cache.has('c'));

const chars = new LruCache({ maxEntries: 10, maxChars: 5 });
chars.set('a', '1234');
chars.set('b', '5678');
assert.ok(!chars.has('a'), 'karakter sınırı aşıldı');
assert.strictEqual(chars.size, 1);

const cleared = new LruCache();
cleared.set('x', 'y');
assert.strictEqual(cleared.get('x'), 'y');
cleared.clear();
assert.strictEqual(cleared.size, 0);

console.log('ok  LRU önbellek: kayıt/karakter sınırı ve tazeleme');
