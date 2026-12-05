const assert = require('assert');
const test = require('node:test');
const P = require('../src/shared/print-range.js');

test('boş girdi tüm sayfaler demektir (ranges boş, hata yok)', () => {
    assert.deepStrictEqual(P.parse('', 10), { ranges: [], error: null });
    assert.deepStrictEqual(P.parse('   ', 10), { ranges: [], error: null });
    assert.deepStrictEqual(P.parse(null, 10), { ranges: [], error: null });
});

test('tek sayfa ve aralıklar ayrışır, sıralı ve deduplu döner', () => {
    assert.deepStrictEqual(P.parse('3', 5), { ranges: [{ from: 3, to: 3 }], error: null });
    assert.deepStrictEqual(P.parse('1-3, 5', 5), { ranges: [{ from: 1, to: 3 }, { from: 5, to: 5 }], error: null });
    // ters aralık düzeltilir, sınır dışı kırpılır, yinelenen atılır, sıralanır
    assert.deepStrictEqual(P.parse('5-2, 99-100, 2-5, 1', 5),
        { ranges: [{ from: 1, to: 1 }, { from: 2, to: 5 }], error: null });
});

test('geçersiz jeton error döndürür', () => {
    const r = P.parse('1-3, abc', 10);
    assert.strictEqual(r.error, 'abc');
    assert.deepStrictEqual(r.ranges, []);
    assert.strictEqual(P.parse('1..3', 10).error, '1..3');
});

test('toplam sayfa geçersizse aralık doğrulanmaz (boş döner)', () => {
    assert.deepStrictEqual(P.parse('1-3', 0), { ranges: [], error: null });
    assert.deepStrictEqual(P.parse('1-3', NaN), { ranges: [], error: null });
});
