const assert = require('assert');
const test = require('node:test');
const H = require('../src/shared/search-history.js');

function memStorage() {
    const map = new Map();
    return {
        get: (k, d) => (map.has(k) ? map.get(k) : d),
        set: (k, v) => map.set(k, String(v)),
    };
}

test('add: en yeni başta, yinelenen taşınır, boş eklenmez, sınır uygulanır', () => {
    let list = [];
    list = H.add(list, 'elma');
    list = H.add(list, 'armut');
    list = H.add(list, 'elma'); // üste taşınır
    assert.deepStrictEqual(list, ['elma', 'armut']);
    assert.deepStrictEqual(H.add(list, '   '), list);
    const many = [];
    for (let i = 0; i < 15; i++) many.push(`s${i}`);
    let l = [];
    many.forEach(q => { l = H.add(l, q); });
    assert.strictEqual(l.length, H.MAX);
    assert.strictEqual(l[0], 's14');
});

test('load/save round-trip ve bozuk veri temizliği', () => {
    const s = memStorage();
    assert.deepStrictEqual(H.load(s, 'b1'), []);
    H.save(s, 'b1', ['test', 'ocr']);
    assert.deepStrictEqual(H.load(s, 'b1'), ['test', 'ocr']);
    s.set(H.storageKey('b1'), '[1, "ok", null]');
    assert.deepStrictEqual(H.load(s, 'b1'), ['ok']);
    s.set(H.storageKey('b1'), 'bozuk{');
    assert.deepStrictEqual(H.load(s, 'b1'), []);
});

test('storageKey kitap kimliğini içerir', () => {
    assert.strictEqual(H.storageKey('abc'), 'search-history-abc');
});
