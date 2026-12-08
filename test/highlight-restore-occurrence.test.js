// highlight-restore: occurrence'lı vurgularda silme/yeniden-uygulama sonrası konum kayması yok.
// (jsdom gerektirmez — test/mini-dom.js ile çalışır; CI'daki test_highlights.js senaryosu 12'nin
//  yerelde de koşan karşılığı.)
const assert = require('assert');
const test = require('node:test');
const { setup, NodeFilter } = require('./mini-dom.js');
const { applyStoredHighlights } = require('../src/shared/highlight-restore.js');

function run(env, highlights) {
    applyStoredHighlights({ container: env.container, highlights, document: env.doc, NodeFilter, onClick: () => {} }, 1);
}

// span dizini -> o span içindeki vurgu grupları
function groupsBySpan(env) {
    const spans = env.layer.childNodes.filter(n => n.tagName === 'SPAN');
    return spans.map(s => [...s.querySelectorAll('.user-highlight')].map(h => h.dataset.group));
}

test('v2 aralık + occurrence: aynı aralığa iki kayıt düşerse ikincisi boş eşleşmeye taşınır', () => {
    const env = setup('elma', ',', 'elma');
    run(env, [
        { page: 1, text: 'elma', start: 0, end: 4, groupId: 'g-dup-0', occurrence: 0 },
        { page: 1, text: 'elma', start: 0, end: 4, groupId: 'g-dup-1', occurrence: 1 },
    ]);
    assert.deepStrictEqual(groupsBySpan(env), [['g-dup-0'], [], ['g-dup-1']]);
});

test('v2 aralık + occurrence: biri silinince kalan kendi yerinde kalır (kayma yok), metin bozulmaz', () => {
    const env = setup('elma', ',', 'elma');
    const list = [
        { page: 1, text: 'elma', start: 0, end: 4, groupId: 'g-dup-0', occurrence: 0 },
        { page: 1, text: 'elma', start: 0, end: 4, groupId: 'g-dup-1', occurrence: 1 },
    ];
    run(env, list);
    // ilkini sil (geri al senaryosu): yalnızca g-dup-1 kalır
    run(env, [{ page: 1, text: 'elma', start: 0, end: 4, groupId: 'g-dup-1', occurrence: 1 }]);
    assert.deepStrictEqual(groupsBySpan(env), [[], [], ['g-dup-1']], 'silme sonrası konum kaydı');
    assert.strictEqual(env.layer.textContent, 'elma,elma', 'metin bozuldu');
    // geri al: iki kayıt yeniden uygulandığında ilk konumlar geri gelir
    run(env, list);
    assert.deepStrictEqual(groupsBySpan(env), [['g-dup-0'], [], ['g-dup-1']]);
    assert.strictEqual(env.layer.textContent, 'elma,elma');
});

test('geriye dönük uyum: occurrence=0 + v2 aralık -> aralık kullanılır (ilk eşleşme)', () => {
    const env = setup('elma', ',', 'elma');
    run(env, [{ page: 1, text: 'elma', start: 0, end: 4, groupId: 'g-a', occurrence: 0 }]);
    assert.deepStrictEqual(groupsBySpan(env), [['g-a'], [], []]);
});

test('occurrence > 0 ama metin eşleşmezse -> v2 aralığa düşer (vurgu kaybolmaz)', () => {
    const env = setup('elma', ',', 'elma');
    run(env, [{ page: 1, text: 'BASKA', start: 0, end: 4, groupId: 'g-b', occurrence: 1 }]);
    assert.deepStrictEqual(groupsBySpan(env), [['g-b'], [], []]);
});

test('occurrence=1 ama tek eşleşme varsa -> ilk boş eşleşmeye düşer', () => {
    const env = setup('elma');
    run(env, [{ page: 1, text: 'elma', start: 0, end: 4, groupId: 'g-c', occurrence: 1 }]);
    assert.deepStrictEqual(groupsBySpan(env), [['g-c']]);
});

test('legacy (start/end yok) + occurrence: tekrarlayan kelimeler doğru sıraya oturur', () => {
    const env = setup('bir', 'x', 'bir', 'y');
    run(env, [
        { page: 1, text: 'bir', groupId: 'g2' },
        { page: 1, text: 'bir', groupId: 'g3', occurrence: 1 },
    ]);
    assert.deepStrictEqual(groupsBySpan(env), [['g2'], [], ['g3'], []]);
});

// Geri al senaryosu: aynı grup, aynı metinle iki kayıt olarak saklanmışsa sayfada
// grubun vurgusu BİR kez kurulur ve metin bölünmez. Öncesinde ikinci kayıt birincinin
// span'ini bölüyordu (grup sayısı 2 -> 1 görünüyordu, silme sonrası hiç görünmüyordu).
test('aynı grup iki kayıt: tek vurgu kurulur, metin bölünmez', () => {
    const env = setup('Merhaba dünya');
    run(env, [
        { page: 1, text: 'Merhaba dünya', groupId: 'g-same', occurrence: 0 },
        { page: 1, text: 'Merhaba dünya', groupId: 'g-same', occurrence: 1 },
    ]);
    const spans = [];
    for (const node of env.layer.childNodes) {
        for (const el of node.querySelectorAll?.('.user-highlight') || []) spans.push(el);
        if (node.tagName === 'SPAN' && (node.dataset?.group || node.classList?.contains?.('user-highlight'))) spans.push(node);
    }
    const groups = new Set(spans.map(s => s.dataset.group));
    assert.strictEqual(groups.size, 1, `tek grup bekleniyor, ${groups.size} bulundu`);
    assert.strictEqual(env.layer.textContent, 'Merhaba dünya', `metin bozuldu: ${env.layer.textContent}`);
});
