// SharedEpubPreload: kitap ön yükleme önbelleği (yerel, offline).
// Saf mantık: DOM yok, ePub.js gerekmeyen fonksiyonlar test edilebilir.
const assert = require('assert');
const test = require('node:test');
const P = require('../src/shared/epub-preload.js');

test('epub-preload: preload geçersiz giriş → null', async () => {
    assert.strictEqual(await P.preload(null, () => Buffer.from('x')), null);
    assert.strictEqual(await P.preload('b1', null), null);
    assert.strictEqual(await P.preload('b1', 'not-a-function'), null);
});

test('epub-preload: get boş → null', () => {
    assert.strictEqual(P.get('nonexistent'), null);
});

test('epub-preload: evict ve clear', () => {
    P.clear();
    assert.strictEqual(P.size(), 0);
    P.evict('anything'); // hata vermemeli
    assert.strictEqual(P.size(), 0);
});

test('epub-preload: preload ePub.js yoksa null', async () => {
    // ePub global tanımlı değil, preload null döner
    const result = await P.preload('b1', async () => Buffer.from('fake-epub'));
    assert.strictEqual(result, null);
    assert.strictEqual(P.size(), 0);
});
