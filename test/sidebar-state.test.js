// Kenar menüsü kalıcılığı (#8): açık/kapalı + son sekme (saf modül testi).
const assert = require('assert');
const { OPEN_KEY, TAB_KEY, read, writeOpen, writeTab, normalizeTab } = require('../src/shared/sidebar-state.js');

function makeStorage(initial = {}, throwing = false) {
    const map = new Map(Object.entries(initial));
    return {
        map,
        getItem(key) {
            if (throwing) throw new Error('erişim yok');
            return map.has(key) ? map.get(key) : null;
        },
        setItem(key, value) {
            if (throwing) throw new Error('yazma yok');
            map.set(key, String(value));
        },
    };
}

// Boş depoda varsayılan: kapalı + boş sekme.
{
    const s = makeStorage();
    assert.deepStrictEqual(read(s), { open: false, tab: '' });
}

// Açık + sekme yazılıp geri okunur.
{
    const s = makeStorage();
    writeOpen(s, true);
    writeTab(s, 'notes');
    assert.deepStrictEqual(read(s), { open: true, tab: 'notes' });
    assert.equal(s.map.get(OPEN_KEY), '1');
    assert.equal(s.map.get(TAB_KEY), 'notes');
    writeOpen(s, false);
    assert.equal(read(s).open, false);
}

// Bozuk/erişilemeyen depolamada hata fırlatmaz, varsayılan döner.
{
    const s = makeStorage({}, true);
    assert.deepStrictEqual(read(s), { open: false, tab: '' });
    writeOpen(s, true); // sessizce yoksayılır
    writeTab(s, 'search');
    assert.deepStrictEqual(read(s), { open: false, tab: '' });
}

// normalizeTab: kayıtlı sekme listede yoksa fallback'a düşer.
assert.equal(normalizeTab('notes', ['toc', 'search', 'notes', 'info'], 'toc'), 'notes');
assert.equal(normalizeTab('silinmis-sekme', ['toc', 'search', 'notes'], 'toc'), 'toc');
assert.equal(normalizeTab('', ['toc', 'search'], 'toc'), 'toc');
assert.equal(normalizeTab('x', [], 'toc'), 'toc');
assert.equal(normalizeTab('x', ['a', 'b'], 'b'), 'b');
assert.equal(normalizeTab('b', ['a', 'b']), 'b', 'fallback listede yoksa ilk öğe');

console.log('ok  kenar menüsü durumu: açık/kapalı + son sekme kalıcılığı, bozuk depoya karşı güvenli');
