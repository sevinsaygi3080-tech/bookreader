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

test('epub-preload: yok edilmiş (destroy) örnek önbellekten yeniden kullanılmaz', async () => {
    // epub.js destroy(): loaded/ready undefined olur. Aynı kitap yeniden
    // istendiğinde taze örnek üretilmeli (eski davranış yok edilmiş örneği dönerdi).
    P.clear();
    let made = 0;
    const prevEpub = global.ePub;
    global.ePub = () => {
        made++;
        return {
            loaded: {
                metadata: Promise.resolve({ title: 'T' }),
                navigation: Promise.resolve({ toc: [] }),
            },
            spine: { spineItems: [] },
            ready: Promise.resolve(),
        };
    };
    try {
        const first = await P.preload('b-destroyed', async () => Buffer.from('fake'));
        assert.ok(first?.book?.loaded, 'ilk örnek geçerli olmalı');
        // epub.js destroy() taklidi
        first.book.loaded = undefined;
        first.book.ready = undefined;
        const second = await P.preload('b-destroyed', async () => Buffer.from('fake'));
        assert.strictEqual(made, 2, 'yok edilmiş örnek yerine yenisi üretilmeli');
        assert.notStrictEqual(second.book, first.book);
        assert.ok(second.book.loaded, 'yeni örnek geçerli olmalı');
    } finally {
        global.ePub = prevEpub;
        P.clear();
    }
});

test('epub-preload: preload ePub.js yoksa null', async () => {
    // ePub global tanımlı değil, preload null döner
    const result = await P.preload('b1', async () => Buffer.from('fake-epub'));
    assert.strictEqual(result, null);
    assert.strictEqual(P.size(), 0);
});
