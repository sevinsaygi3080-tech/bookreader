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

test('clear: geçmişi siler (remove varsa onu kullanır, yoksa boş liste yazar)', () => {
    const s = memStorage();
    let removed = null;
    const s2 = { get: s.get, set: s.set, remove: (k) => { removed = k; s.remove ? s.remove(k) : localStorage; } };
    // remove'lu storage
    const map = new Map();
    const s3 = { get: (k, d) => (map.has(k) ? map.get(k) : d), set: (k, v) => map.set(k, String(v)), remove: (k) => { removed = k; map.delete(k); } };
    H.save(s3, 'b1', ['a', 'b']);
    H.clear(s3, 'b1');
    assert.strictEqual(removed, 'search-history-b1');
    assert.deepStrictEqual(H.load(s3, 'b1'), []);
    // remove'suz storage: boş liste yazar
    const s4 = memStorage();
    H.save(s4, 'b2', ['x']);
    H.clear(s4, 'b2');
    assert.deepStrictEqual(H.load(s4, 'b2'), []);
    assert.strictEqual(s4.get('search-history-b2'), '[]');
});
