// Vurguların sayfa metin katmanına geri uygulanması.
// shared/highlight-restore gerçek modülü jsdom ile doğrudan test edilir.
const path = require('path');
const assert = require('assert');
const { JSDOM } = require('jsdom');
const { applyStoredHighlights, highlightTextContent } = require('../src/shared/highlight-restore.js');

function setup(html) {
    const dom = new JSDOM(
        `<!doctype html><body><div class="pdf-page-container" data-page="1"><div class="textLayer">${html}</div></div></body>`
    );
    const doc = dom.window.document;
    return { doc, win: dom.window };
}

function run(doc, win, highlights) {
    applyStoredHighlights(
        {
            container: doc,
            highlights,
            document: doc,
            NodeFilter: win.NodeFilter,
            confirm: () => true,
            onDelete: () => {},
            onOpen: () => {},
        },
        1
    );
}

const groupsOf = (doc) =>
    [...doc.querySelectorAll('span.user-highlight')].map((h) => `${h.dataset.group}:${h.textContent}`);

// 1) Çok satırlı, farklı span'lara yayılmış seçim (boşluklu metin)
{
    const { doc, win } = setup('<span>Müslim</span><span>b.</span><span>Akîl</span><span>hakkında</span>');
    run(doc, win, [{ page: 1, text: 'Müslim b. Akîl', groupId: 'g1' }]);
    assert.deepStrictEqual(groupsOf(doc), ['g1:Müslim', 'g1:b.', 'g1:Akîl'], 'çok satırlı vurgu yanlış');
    console.log("ok  çok satırlı seçim farklı span'lara yayılarak vurgulanıyor");

    // 2) Yeniden uygulama çift vurgu üretmemeli
    run(doc, win, [{ page: 1, text: 'Müslim b. Akîl', groupId: 'g1' }]);
    assert.strictEqual(doc.querySelectorAll('span.user-highlight').length, 3, 'yeniden uygulamada vurgu çoğaldı');
    console.log('ok  yeniden uygulama vurguları çoğaltmıyor');
}

// 2) Tekrarlayan kelime: iki ayrı vurgu iki ayrı yere gitmeli
{
    const { doc, win } = setup('<span>bir</span><span>x</span><span>bir</span><span>y</span>');
    run(doc, win, [
        { page: 1, text: 'bir', groupId: 'g2' },
        { page: 1, text: 'bir', groupId: 'g3' },
    ]);
    const hl = groupsOf(doc);
    assert.deepStrictEqual(hl, ['g2:bir', 'g3:bir'], 'tekrarlayan kelime yanlış yere gitti');
    const spans = [...doc.querySelectorAll('.textLayer > span')];
    assert.ok(
        spans[0].querySelector('.user-highlight') && spans[2].querySelector('.user-highlight'),
        "iki vurgu ilk ve üçüncü span'da olmalı"
    );
    console.log('ok  tekrarlayan kelimeler doğru konumlara vurgulanıyor');
}

// 3) Türkçe büyük harf: İSTANBUL metni, "istanbul" aramasıyla bulunmalı
{
    const { doc, win } = setup('<span>İSTANBUL</span><span>ırmak</span><span>IRMAK</span>');
    run(doc, win, [
        { page: 1, text: 'istanbul', groupId: 'g4' },
        { page: 1, text: 'ırmak', groupId: 'g5' },
    ]);
    assert.deepStrictEqual(groupsOf(doc), ['g4:İSTANBUL', 'g5:ırmak'], 'Türkçe büyük/küçük harf eşleşmedi');
    console.log('ok  Türkçe büyük/küçük harf (İ/I) eşleşiyor');
}

// 4) Eşleşmeyen kayıt sessizce atlanır
{
    const { doc, win } = setup('<span>merhaba</span>');
    run(doc, win, [{ page: 1, text: 'olmayan kelime', groupId: 'g6' }]);
    assert.strictEqual(doc.querySelectorAll('span.user-highlight').length, 0);
    console.log('ok  eşleşmeyen vurgu atlanıyor');
}

// Not rozeti vurgu yeniden uygulanırken sayfa metnine karışmamalı
{
    const { doc, win } = setup(
        '<span class="w"><span class="user-highlight" data-group="g-not">Kûfe<sup class="highlight-note-badge">1</sup></span></span>'
    );
    run(doc, win, [{ page: 1, text: 'Kûfe', groupId: 'g-not', note: 'not' }]);
    assert.equal(doc.querySelectorAll('span.user-highlight').length, 1, 'vurgu yeniden oluşturulmadı');
    assert.equal(doc.querySelector('span.user-highlight')?.dataset.text, 'Kûfe', 'rozet eşleşme metnine karıştı');
    assert.equal(doc.querySelectorAll('.highlight-note-badge').length, 1);
    assert.ok(doc.querySelector('span.user-highlight'), 'vurgu kayboldu');
    console.log('ok  not rozeti yeniden uygulamada metni bozmuyor');
}

// 5) Kayıtlı renk CSS sınıfı olarak uygulanır (satır içi stil yok)
{
    const { doc, win } = setup('<span>renkli</span>');
    run(doc, win, [{ page: 1, text: 'renkli', groupId: 'g-color', color: 'green', label: 'kanit' }]);
    const highlight = doc.querySelector('span.user-highlight');
    assert.ok(highlight?.classList.contains('color-green'), 'renk sınıfı uygulanmadı');
    assert.strictEqual(highlight?.dataset.color, 'green');
    console.log('ok  kayıtlı vurgu rengi CSS sınıfına uygulanıyor');
}

// 6) Rozet metni yardımcı fonksiyonda temizleniyor
{
    const { doc } = setup('<span>kelime<sup class="highlight-note-badge">2</sup></span>');
    const span = doc.querySelector('.textLayer > span');
    assert.strictEqual(highlightTextContent(span), 'kelime');
    console.log('ok  rozet metni vurgu içeriğinden çıkarılıyor');
}

console.log('\nVURGU TESTLERİ GEÇTİ');
