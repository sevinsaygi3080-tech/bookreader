const assert = require('assert');
const test = require('node:test');
const H = require('../src/shared/epub-highlights.js');

function memStorage() {
    const map = new Map();
    return {
        get: (k, d) => (map.has(k) ? map.get(k) : d),
        set: (k, v) => map.set(k, String(v)),
    };
}

test('storageKey kitap anahtarını içerir', () => {
    assert.strictEqual(H.storageKey('epub-1'), 'epub-highlights-epub-1');
    assert.strictEqual(H.storageKey(''), 'epub-highlights-');
});

test('load/save round-trip; bozuk JSON boş liste döner', () => {
    const s = memStorage();
    assert.deepStrictEqual(H.load(s, 'k'), []);
    H.save(s, 'k', [{ cfi: 'epubcfi(/6/2!/1)', text: 'abc' }]);
    assert.strictEqual(H.load(s, 'k').length, 1);
    s.set(H.storageKey('k'), '{bozuk');
    assert.deepStrictEqual(H.load(s, 'k'), []);
});

test('add: yinelenen cfi+metin eklenmez, yenisi eklenir', () => {
    let { list, added } = H.add([], { cfi: 'epubcfi(/6/2!/1)', text: 'merhaba' });
    assert.ok(added && list.length === 1 && list[0].color === 'yellow');
    const again = H.add(list, { cfi: 'epubcfi(/6/2!/1)', text: 'merhaba' });
    assert.strictEqual(again.added, false);
    assert.strictEqual(again.list.length, 1);
    const other = H.add(list, { cfi: 'epubcfi(/6/4!/2)', text: 'diger' });
    assert.ok(other.added && other.list.length === 2);
});

test('add: cfi veya metin yoksa eklemez', () => {
    assert.strictEqual(H.add([], { cfi: '', text: 'x' }).added, false);
    assert.strictEqual(H.add([], { cfi: 'epubcfi(/1)', text: '  ' }).added, false);
});

test('remove ve setNote CFI ile çalışır', () => {
    const list = [{ cfi: 'a', text: '1', note: '' }, { cfi: 'b', text: '2', note: 'eski' }];
    assert.strictEqual(H.remove(list, 'a').length, 1);
    const noted = H.setNote(list, 'a', 'yeni not');
    assert.strictEqual(noted.find(h => h.cfi === 'a').note, 'yeni not');
    const cleared = H.setNote(list, 'b', '  ');
    assert.ok(!('note' in cleared.find(h => h.cfi === 'b')));
});

test('filterByColor: all ve renk filtresi', () => {
    const list = [{ cfi: 'a', color: 'yellow' }, { cfi: 'b', color: 'green' }];
    assert.strictEqual(H.filterByColor(list, 'all').length, 2);
    assert.strictEqual(H.filterByColor(list, null).length, 2);
    assert.deepStrictEqual(H.filterByColor(list, 'green').map(h => h.cfi), ['b']);
});
