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

// Üzerine yazma: eski karakter uzunluğu düşülür, kayıt en yeniye taşınır.
assert.strictEqual(chars.set('b', '12'), chars, 'set zincirlenebilir olmalı');
assert.strictEqual(chars.get('b'), '12');
chars.set('c', '34');
assert.ok(chars.has('b') && chars.has('c'), 'üzerine yazmada eski uzunluk düşülmeli');
chars.set('d', '56');
assert.ok(!chars.has('b') && chars.has('c') && chars.has('d'), 'en eski (b) atılmalı');

// Silme: bulunan/bulunamayan, boyut ve karakter muhasebesi.
assert.strictEqual(chars.delete('c'), true);
assert.strictEqual(chars.delete('c'), false);
assert.strictEqual(chars.delete('yok'), false);
assert.strictEqual(chars.size, 1);
chars.set('e', '789');
assert.ok(chars.has('d') && chars.has('e'), 'silinen karakterler yer açmalı');

// Sınırı aşan tek kayıt kendini de atar; eksik anahtar undefined döner.
const tiny = new LruCache({ maxChars: 5 });
tiny.set('big', '123456789');
assert.strictEqual(tiny.size, 0, 'oversize kayıt tutulmamalı');
assert.strictEqual(tiny.get('yok'), undefined);
assert.ok(!tiny.has('big'));

console.log('ok  LRU önbellek: kayıt/karakter sınırı, tazeleme, üzerine yazma, silme');
