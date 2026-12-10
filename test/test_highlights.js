// Vurguların sayfa metin katmanına geri uygulanması.
// shared/highlight-restore gerçek modülü jsdom ile doğrudan test edilir.
const path = require('path');
const assert = require('assert');
const { JSDOM, skipIfUnavailable } = require('./jsdom-env.js');
skipIfUnavailable(); // #10: jsdom yoksa dosya SKIP ile hatasız biter (CI Node 22'de gerçek test)
const { applyStoredHighlights, highlightTextContent, selectionCompactRange } = require('../src/shared/highlight-restore.js');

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
            onClick: () => {},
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

// 7) occurrence: aynı metnin iki vurgusu, birincisi silinince ikincisi 2. eşleşmede kalmalı
{
    const { doc, win } = setup('<span>elma</span><span>,</span><span>elma</span><span>.</span>');
    const both = [
        { page: 1, text: 'elma', groupId: 'g-occ-0', occurrence: 0 },
        { page: 1, text: 'elma', groupId: 'g-occ-1', occurrence: 1 },
    ];
    run(doc, win, both);
    let spans = [...doc.querySelectorAll('.textLayer > span')];
    assert.ok(spans[0].querySelector('[data-group="g-occ-0"]'), 'ilk vurgu ilk eşleşmede değil');
    assert.ok(spans[2].querySelector('[data-group="g-occ-1"]'), 'ikinci vurgu ikinci eşleşmede değil');
    // Birincisini sil (kayıt listesinden çıkar + yeniden uygula): ikincisi yer değiştirmemeli
    run(doc, win, both.filter((h) => h.groupId === 'g-occ-1'));
    spans = [...doc.querySelectorAll('.textLayer > span')];
    assert.ok(!spans[0].querySelector('.user-highlight'), 'ilk eşleşme boş kalmalı');
    assert.ok(spans[2].querySelector('[data-group="g-occ-1"]'), 'ikinci vurgu kaydı: 2. eşleşmeye gitti');
    assert.strictEqual(doc.querySelectorAll('span.user-highlight').length, 1);
    console.log('ok  occurrence: aynı metnin vurgusu diğeri silinince kaymıyor');
}

// 8) occurrence olmayan eski kayıtlar ilk boş eşleşmeye oturmaya devam eder
{
    const { doc, win } = setup('<span>armut</span><span>x</span><span>armut</span>');
    run(doc, win, [
        { page: 1, text: 'armut', groupId: 'g-old-a' },
        { page: 1, text: 'armut', groupId: 'g-old-b' },
    ]);
    const spans = [...doc.querySelectorAll('.textLayer > span')];
    assert.ok(spans[0].querySelector('[data-group="g-old-a"]'));
    assert.ok(spans[2].querySelector('[data-group="g-old-b"]'));
    console.log('ok  occurrence olmayan eski kayıtlar geriye dönük uyumlu davranıyor');
}

// 9) Şema v2: aralık ancak aralıktaki metin kayıtla uyuşuyorsa kullanılır; uyuşmazsa
// metin aramasına düşülür ve yanlış cümle vurgulanmaz.
{
    const { doc, win } = setup('<span>elma</span><span>,</span><span>armut</span><span>.</span>');
    // Yanlış aralık ('elma') ama kayıtlı metin 'armut': metin araması doğru kelimeyi vurgular.
    run(doc, win, [{ page: 1, text: 'armut', start: 0, end: 4, groupId: 'g-v2' }]);
    const spans = [...doc.querySelectorAll('.textLayer > span')];
    assert.ok(!spans[0].querySelector('.user-highlight'), 'uyuşmayan aralık vurgulandı');
    const hl = spans[2].querySelector('.user-highlight');
    assert.ok(hl && hl.dataset.group === 'g-v2' && hl.textContent === 'armut', 'metin araması doğru kelimeyi bulmadı');
    assert.equal(doc.querySelector('.textLayer').textContent, 'elma,armut.', 'metin bozulmadı');
    console.log('ok  şema v2: uyuşmayan aralık metin aramasına düşüyor (yanlış kelime vurgulanmıyor)');

    // Aralık ve metin hiç uyuşmuyorsa (metin katmanında yok) vurgu kurulmaz.
    const { doc: doc2, win: win2 } = setup('<span>elma</span><span>,</span><span>armut</span><span>.</span>');
    run(doc2, win2, [{ page: 1, text: 'yok-boyle-bir-sey', start: 0, end: 4, groupId: 'g-v2-miss' }]);
    assert.equal(doc2.querySelectorAll('span.user-highlight').length, 0, 'kayıtla uyuşmayan aralık yine vurgulandı');
}


// 10) Şema v2 aralığı doluysa eski şema metin eşleşmesine geri düşer (occurrence ile)
{
    const { doc, win } = setup('<span>elma</span><span>,</span><span>elma</span>');
    run(doc, win, [
        { page: 1, text: 'elma', start: 0, end: 4, groupId: 'g-a' },
        { page: 1, text: 'elma', start: 0, end: 4, groupId: 'g-b', occurrence: 1 },
    ]);
    const spans = [...doc.querySelectorAll('.textLayer > span')];
    assert.ok(spans[0].querySelector('[data-group="g-a"]'), 'ilk kayıt aralığa oturdu');
    assert.ok(spans[2].querySelector('[data-group="g-b"]'), 'aralık dolu: fallback ile 2. eşleşme');
    console.log('ok  şema v2 aralığı doluysa metin eşleşmesine geri düşülüyor');
}

// 11) #7: vurgu spanı klavye/ekran okuyucu için erişilebilir (tabindex/role/aria/Enter-Space)
{
    const { doc, win } = setup('<span>elma</span><span>kelime</span>');
    const clicked = [];
    applyStoredHighlights(
        {
            container: doc,
            highlights: [
                { page: 1, text: 'elma', start: 0, end: 4, groupId: 'g-a11y' },
                { page: 1, text: 'kelime', start: 4, end: 10, groupId: 'g-note', note: 'önemli' },
            ],
            document: doc,
            NodeFilter: win.NodeFilter,
            onClick: (gid) => clicked.push(gid),
        },
        1
    );
    const spans = [...doc.querySelectorAll('span.user-highlight')];
    assert.strictEqual(spans.length, 2);
    for (const s of spans) {
        assert.strictEqual(s.tabIndex, 0, 'tabindex yok');
        assert.strictEqual(s.getAttribute('role'), 'button', 'role yok');
        assert.ok(s.getAttribute('aria-label'), 'aria-label yok');
    }
    assert.ok(spans[1].getAttribute('aria-label').includes('Notlu vurgu'), 'notlu etiketi yok');
    spans[0].dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    spans[0].dispatchEvent(new win.KeyboardEvent('keydown', { key: 'x', bubbles: true }));
    spans[1].dispatchEvent(new win.KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    assert.deepStrictEqual(clicked, ['g-a11y', 'g-note'], `klavye tetikleme yanlış: ${clicked}`);
    console.log('ok  #7: klavye (Enter/Space) ve ARIA nitelikleri vurguda çalışıyor');
}

// 12) v2 aralık + özdeş çoklu vurgu: aynı aralığa iki kayıt düşerse ikincisi boş eşleşmeye
// (occurrence ile) taşınır; biri silinince kalan kendi yerinde kalır (kayma yok).
{
    const { doc, win } = setup('<span>elma</span><span>,</span><span>elma</span>');
    run(doc, win, [
        { page: 1, text: 'elma', start: 0, end: 4, groupId: 'g-dup-0', occurrence: 0 },
        { page: 1, text: 'elma', start: 0, end: 4, groupId: 'g-dup-1', occurrence: 1 },
    ]);
    let spans = [...doc.querySelectorAll('.textLayer > span')];
    assert.ok(spans[0].querySelector('[data-group="g-dup-0"]'), 'ilk kayıt aralığa oturmadı');
    assert.ok(spans[2].querySelector('[data-group="g-dup-1"]'), 'aynı aralıklı ikinci kayıt boş eşleşmeye taşınmadı');
    // İlkini sil: kalan vurgu 2. eşleşmede kalmalı, metin bozulmamalı
    run(doc, win, [{ page: 1, text: 'elma', start: 0, end: 4, groupId: 'g-dup-1', occurrence: 1 }]);
    spans = [...doc.querySelectorAll('.textLayer > span')];
    assert.ok(!spans[0].querySelector('.user-highlight'), 'silinen vurgunun yeri boş kalmalı');
    assert.ok(spans[2].querySelector('[data-group="g-dup-1"]'), 'kalan vurgu 2. eşleşmeden kaydı');
    assert.strictEqual(doc.querySelector('.textLayer').textContent, 'elma,elma', 'metin bozuldu');
    console.log('ok  v2 aralık + özdeş çoklu vurgu: silme sonrası konum kaymıyor');
}

// 13) Aynı sayfa modeline üç kez uygulama metni bozmuyor (silme/geri alma döngüsü)
{
    const { doc, win } = setup('<span>bir</span><span>iki</span><span>üç</span>');
    const list = [
        { page: 1, text: 'bir iki', groupId: 'g-a' },
        { page: 1, text: 'üç', groupId: 'g-b' },
    ];
    run(doc, win, list);
    run(doc, win, [list[0]]);       // g-b silindi
    run(doc, win, list);            // geri alındı
    assert.deepStrictEqual(groupsOf(doc).sort(), ['g-a:bir', 'g-a:iki', 'g-b:üç'], 'geri alma sonrası vurgular yanlış');
    assert.strictEqual(doc.querySelector('.textLayer').textContent, 'birikiüç', 'metin bozuldu');
    console.log('ok  sil → geri al döngüsü sayfa metnini bozmuyor');
}

// 14) selectionCompactRange: seçim sınırları kompakt [start, end) indeksine çevrilir (şema v2 yazımı)
{
    const { doc, win } = setup('<span>Merhaba</span><span> dünya</span><span>test</span>');
    const layer = doc.querySelector('.textLayer');
    const spans = [...doc.querySelectorAll('.textLayer > span')];
    const rangeOf = (nodeA, offA, nodeB, offB) => {
        const r = doc.createRange();
        r.setStart(nodeA, offA);
        r.setEnd(nodeB, offB);
        return r;
    };
    const crc = (range) => selectionCompactRange(layer, range, doc, win.NodeFilter);
    // Kompakt metin: "Merhabadünyatest" (boşluk yok sayılır, indeks 0..15)
    // "rhaba dü" kısmı: düğüm0 offset2 .. düğüm1 offset3
    assert.deepStrictEqual(crc(rangeOf(spans[0].firstChild, 2, spans[1].firstChild, 3)), { start: 2, end: 9 });
    // Tek düğüm içi seçim: "test" tamamı (12..16)
    assert.deepStrictEqual(crc(rangeOf(spans[2].firstChild, 0, spans[2].firstChild, 4)), { start: 12, end: 16 });
    // Öğesel sınırlar (span çocuk indeksleri): "Merhaba dünya" (0..12)
    assert.deepStrictEqual(crc(rangeOf(spans[0], 0, spans[1], 1)), { start: 0, end: 12 });
    // Çökük aralık ve geçersiz girdiler: null
    assert.strictEqual(crc(rangeOf(spans[0].firstChild, 2, spans[0].firstChild, 2)), null);
    assert.strictEqual(selectionCompactRange(layer, null, doc, win.NodeFilter), null);
    assert.strictEqual(selectionCompactRange(null, rangeOf(spans[0].firstChild, 0, spans[0].firstChild, 1), doc, win.NodeFilter), null);
    console.log('ok  selectionCompactRange: şema v2 aralığı doğru hesaplanıyor');
}

console.log('\nVURGU TESTLERİ GEÇTİ');
