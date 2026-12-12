// highlight-restore: occurrence'lı vurgularda silme/yeniden-uygulama sonrası konum kayması yok.
// (jsdom gerektirmez — test/mini-dom.js ile çalışır; CI'daki test_highlights.js senaryosu 12'nin
//  yerelde de koşan karşılığı.)
const assert = require('assert');
const test = require('node:test');
const { setup, NodeFilter } = require('./mini-dom.js');
const { applyStoredHighlights, selectionCompactRange, boundaryCompactIndex } = require('../src/shared/highlight-restore.js');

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

// Silme sonrası kalan kayıt: konum + menü + yeniden açılış. Kullanıcı kalan vurguya
// tıklayınca menü YANLIŞ grubu açarsa silme/bağlantı yanlış nota işlenir.
test('ilk eşleşme silinince kalan kayıt kendi aralığında kalır, tıklama doğru grubu bildirir', () => {
    const env = setup('elma', ',', 'elma');
    const clicked = [];
    const apply = (list) => applyStoredHighlights({
        container: env.container, highlights: list, document: env.doc, NodeFilter,
        onClick: (groupId, page) => clicked.push([groupId, page]),
    }, 1);
    const both = [
        { page: 1, text: 'elma', start: 0, end: 4, groupId: 'g-0', occurrence: 0 },
        { page: 1, text: 'elma', start: 5, end: 9, groupId: 'g-1', occurrence: 1 },
    ];
    apply(both);
    // İlk kayıt silindi: yalnızca ikinci kalır (occurrence 1, aralık 5..9).
    const kalan = [{ page: 1, text: 'elma', start: 5, end: 9, groupId: 'g-1', occurrence: 1 }];
    apply(kalan);
    assert.deepStrictEqual(groupsBySpan(env), [[], [], ['g-1']], 'kalan kayıt kendi aralığına dönmedi');
    assert.strictEqual(env.layer.querySelectorAll('.user-highlight').length, 1, 'tek vurgu bekleniyor');
    const click = () => {
        const hl = env.layer.querySelectorAll('.user-highlight');
        assert.strictEqual(hl.length, 1, `tek vurgu bekleniyor, ${hl.length} bulundu`);
        assert.strictEqual(hl[0].dataset.group, 'g-1', 'vurgu yanlış gruba bağlı');
        hl[0].listeners.click.forEach((fn) => fn({ stopPropagation() {} }));
    };
    click();
    assert.deepStrictEqual(clicked, [['g-1', 1]], 'menü yanlış grubu açtı');
    // Kitap yeniden açıldı: kayıt aynı, sonuç aynı kalır (konum kaymaz, metin bölünmez).
    apply(kalan);
    assert.deepStrictEqual(groupsBySpan(env), [[], [], ['g-1']], 'yeniden açılışta konum kaydı');
    assert.strictEqual(env.layer.textContent, 'elma,elma', 'metin bozuldu');
    clicked.length = 0;
    click();
    assert.deepStrictEqual(clicked, [['g-1', 1]], 'yeniden açılışta menü yanlış grubu açtı');
    // Geri al: iki kayıt geri gelir, iki vurgu iki ayrı yerde durur.
    apply(both);
    assert.deepStrictEqual(groupsBySpan(env), [['g-0'], [], ['g-1']], 'geri al sonrası konum');
    assert.strictEqual(env.layer.textContent, 'elma,elma');
});

test('geriye dönük uyum: occurrence=0 + v2 aralık -> aralık kullanılır (ilk eşleşme)', () => {
    const env = setup('elma', ',', 'elma');
    run(env, [{ page: 1, text: 'elma', start: 0, end: 4, groupId: 'g-a', occurrence: 0 }]);
    assert.deepStrictEqual(groupsBySpan(env), [['g-a'], [], []]);
});

test('yeri bulunamayan kayıt `missing` listesinde bildirilir', () => {
    const env = setup('elma', ',', 'armut');
    const res = applyStoredHighlights({
        container: env.container,
        highlights: [
            { page: 1, text: 'armut', groupId: 'g-var' },
            { page: 1, text: 'kiraz', groupId: 'g-yok' },
        ],
        document: env.doc, NodeFilter, onClick: () => {},
    }, 1);
    assert.deepStrictEqual(res.missing, ['g-yok'], 'yeri bulunamayan kayıt bildirilmedi');
    assert.deepStrictEqual(groupsBySpan(env), [[], [], ['g-var']], 'yeri olan kayıt çizilmedi');
});

test('metin de aralık da uyuşmuyorsa vurgu kurulmaz (yanlış yere konmaz)', () => {
    const env = setup('elma', ',', 'elma');
    run(env, [{ page: 1, text: 'BASKA', start: 0, end: 4, groupId: 'g-b', occurrence: 1 }]);
    assert.deepStrictEqual(groupsBySpan(env), [[], [], []], 'kayıtla uyuşmayan aralık vurgulandı');
});

test('v2 aralık metni kayıtla uyuşmuyorsa metin aramasına düşer (yanlış kelime vurgulanmaz)', () => {
    const env = setup('elma', ',', 'armut');
    run(env, [{ page: 1, text: 'armut', start: 0, end: 4, groupId: 'g-fix' }]);
    assert.deepStrictEqual(groupsBySpan(env), [[], [], ['g-fix']], 'uyuşmayan aralık vurgulandı');
    assert.strictEqual(env.layer.textContent, 'elma,armut', 'metin bozuldu');
});

test('v2 aralıkta büyük/küçük harf ve boşluk farkı eşleşmeyi bozmaz', () => {
    const env = setup('Elma', ' dünya');
    run(env, [{ page: 1, text: 'elma dünya', start: 0, end: 9, groupId: 'g-case' }]);
    assert.deepStrictEqual(groupsBySpan(env), [['g-case'], ['g-case']]);
    assert.strictEqual(env.layer.textContent, 'Elma dünya', 'metin bozuldu');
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

// Aynı aralığa çözülen ikinci grup ayrı span kurmaz; ilk span iki grubu da taşır.
test('aynı aralığa düşen ikinci grup ilk span\'e eklenir (iç içe span yok)', () => {
    const env = setup('bir');
    const res = applyStoredHighlights({
        container: env.container,
        highlights: [
            { page: 1, text: 'bir', groupId: 'ga' },
            { page: 1, text: 'bir', groupId: 'gb', occurrence: 1 },
        ],
        document: env.doc, NodeFilter, onClick: () => {},
    }, 1);
    const spans = env.layer.querySelectorAll('.user-highlight');
    assert.strictEqual(spans.length, 1, `tek vurgu span\'i bekleniyor, ${spans.length} bulundu`);
    assert.strictEqual(spans[0].dataset.group, 'ga');
    assert.strictEqual(spans[0].dataset.groups, 'ga gb');
    assert.deepStrictEqual(res.missing, [], 'iki grup da yerleşmiş sayılmalı');
    assert.strictEqual(env.layer.textContent, 'bir', 'metin bozuldu');
});

// Katman dışı düğümde kompakt indeks -1 ve seçim aralığı null döner.
test('katman dışı sınır: boundaryCompactIndex -1, selectionCompactRange null', () => {
    const env = setup('elma');
    const outside = env.doc.createTextNode('disari');
    assert.strictEqual(boundaryCompactIndex(env.layer, outside, 0, env.doc, NodeFilter), -1);
    assert.strictEqual(selectionCompactRange(env.layer, {
        startContainer: outside, startOffset: 0, endContainer: outside, endOffset: 1,
    }, env.doc, NodeFilter), null);
    assert.strictEqual(selectionCompactRange(null, { startContainer: outside, startOffset: 0, endContainer: outside, endOffset: 1 }, env.doc, NodeFilter), null);
});
