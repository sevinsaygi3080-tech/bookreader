// PDF aramasında aynı kelimenin tekrarları ve sonuç gezinmesi.
// Saf modüller doğrudan içe aktarılır; kaynak metin çıkarımı yok.
const assert = require('assert');
const test = require('node:test');
const { JSDOM, skipIfUnavailable } = require('./jsdom-env.js');
skipIfUnavailable(); // #10: jsdom yoksa dosya SKIP ile hatasız biter (CI Node 22'de gerçek test)
const { highlightOccurrence, findHighlightRanges, highlightAllOccurrences, findAllHighlightRanges } = require('../src/renderer/search-highlight.js');
const { scrollToSearchResult } = require('../src/shared/search-scroll.js');

function makeHighlightFn(dom) {
    return (layer, text, occurrence) =>
        highlightOccurrence(layer, text, occurrence, {
            document: dom.window.document,
            NodeFilter: dom.window.NodeFilter,
        });
}

function makeRangesFn(dom) {
    return (layer, text, occurrence) =>
        findHighlightRanges(layer, text, occurrence, {
            document: dom.window.document,
            NodeFilter: dom.window.NodeFilter,
        });
}

function makeAllFn(dom) {
    return (layer, text) =>
        highlightAllOccurrences(layer, text, {
            document: dom.window.document,
            NodeFilter: dom.window.NodeFilter,
        });
}

function makeAllRangesFn(dom) {
    return (layer, text) =>
        findAllHighlightRanges(layer, text, {
            document: dom.window.document,
            NodeFilter: dom.window.NodeFilter,
        });
}

function setup(html) {
    const dom = new JSDOM(`<!doctype html><body><div class="textLayer">${html}</div></body>`);
    return { dom, doc: dom.window.document, layer: dom.window.document.querySelector('.textLayer') };
}

test('aynı span içindeki tekrarlar ayrı ayrı vurgulanır, metin bozulmaz', () => {
    const { dom, layer } = setup('<span>test first test second</span>');
    const highlight = makeHighlightFn(dom);
    const before = layer.textContent;

    assert.strictEqual(highlight(layer, 'test', 0), 1);
    assert.strictEqual(highlight(layer, 'test', 1), 1);

    const highlights = [...layer.querySelectorAll('.search-highlight')];
    assert.strictEqual(highlights.length, 2, 'iki tekrar için iki vurgu olmalı');
    assert.deepStrictEqual(
        highlights.map((h) => h.textContent),
        ['test', 'test']
    );
    assert.strictEqual(layer.textContent, before, 'vurgulama metni çoğaltmamalı veya silmemeli');
    assert.ok(highlights[0].nextSibling.textContent.startsWith(' first '), 'ilk vurgu ilk tekrarda olmalı');
    assert.ok(highlights[1].previousSibling.textContent.includes('first'), 'ikinci vurgu ikinci tekrarda olmalı');
});

test('farklı span içindeki tekrarlar kendi span konumlarında vurgulanır', () => {
    const { dom, layer, doc } = setup('<span>bir</span><span>x</span><span>bir</span><span>y</span>');
    const highlight = makeHighlightFn(dom);
    const before = layer.textContent;

    assert.strictEqual(highlight(layer, 'bir', 0), 1);
    assert.strictEqual(highlight(layer, 'bir', 1), 1);

    const spans = [...doc.querySelectorAll('.textLayer > span')];
    assert.ok(spans[0]?.querySelector('.search-highlight'), "ilk vurgu ilk span'da olmalı");
    assert.ok(spans[2]?.querySelector('.search-highlight'), "ikinci vurgu üçüncü span'da olmalı");
    assert.strictEqual(layer.textContent, before);
});

test('olmayan tekrar istenirse vurgu eklenmez', () => {
    const { dom, layer } = setup('<span>test first test second</span>');
    const highlight = makeHighlightFn(dom);

    assert.strictEqual(highlight(layer, 'test', 0), 1);
    assert.strictEqual(highlight(layer, 'test', 1), 1);
    assert.strictEqual(highlight(layer, 'test', 2), 0);
    assert.strictEqual(layer.querySelectorAll('.search-highlight').length, 2);
});

test('findHighlightRanges DOM\'u değiştirmeden doğru aralığı döner', () => {
    const { dom, layer, doc } = setup('<span>test first test second</span>');
    const findRanges = makeRangesFn(dom);
    const before = layer.textContent;
    const nodeCountBefore = doc.querySelectorAll('.textLayer > span').length;

    const first = findRanges(layer, 'test', 0);
    assert.strictEqual(first.length, 1, 'ilk tekrar tek aralıklı olmalı');
    assert.strictEqual(first[0].toString(), 'test');
    const second = findRanges(layer, 'test', 1);
    assert.strictEqual(second.length, 1, 'ikinci tekrar tek aralıklı olmalı');
    assert.strictEqual(second[0].toString(), 'test');
    assert.deepStrictEqual(findRanges(layer, 'test', 2), [], 'olmayan tekrar boş döner');

    // DOM mutasyonu yok: span sarma yok, metin düğümleri bölünmedi
    assert.strictEqual(layer.querySelectorAll('.search-highlight').length, 0, 'span sarılmamalı');
    assert.strictEqual(layer.textContent, before);
    assert.strictEqual(doc.querySelectorAll('.textLayer > span').length, nodeCountBefore);
    // Aralıklar hâlâ aynı metin düğümlerine işaret eder (CFI dostu)
    assert.strictEqual(first[0].startContainer.nodeType, 3);
});

test('findHighlightRanges span sınırını aşan tekrarı parçalar hâlinde döner', () => {
    const { dom, layer } = setup('<span>te</span><span>st ortada</span>');
    const findRanges = makeRangesFn(dom);
    const ranges = findRanges(layer, 'test', 0);
    assert.strictEqual(ranges.map(r => r.toString()).join(''), 'test');
    assert.ok(ranges.length >= 1 && ranges.length <= 2, 'tekrar düğüm sınırlarında parçalanmalı');
});

test('highlightAllOccurrences 50 üst sınırını aşan tüm tekrarları tek geçişte sarar', () => {
    const { dom, layer } = setup(`<span>${'test '.repeat(60)}</span>`);
    const before = layer.textContent;
    const highlightAll = makeAllFn(dom);

    assert.strictEqual(highlightAll(layer, 'test'), 60);
    assert.strictEqual(layer.querySelectorAll('.search-highlight').length, 60);
    assert.strictEqual(layer.textContent, before, 'metin bozulmamalı');
    // İkinci çağrı zaten vurgulu tekrarları atlar.
    assert.strictEqual(highlightAll(layer, 'test'), 0);
    assert.strictEqual(layer.querySelectorAll('.search-highlight').length, 60);
});

test('findAllHighlightRanges DOM değiştmeden tüm tekrarları döner (sınır yok)', () => {
    const { dom, layer } = setup(`<span>${'test '.repeat(60)}</span>`);
    const findAll = makeAllRangesFn(dom);
    const before = layer.textContent;

    const ranges = findAll(layer, 'test');
    assert.strictEqual(ranges.length, 60);
    assert.strictEqual(ranges.map(r => r.toString()).join(''), 'test'.repeat(60));
    assert.strictEqual(layer.querySelectorAll('.search-highlight').length, 0);
    assert.strictEqual(layer.textContent, before);
});

test('tümü: önceden vurgulu tekrar atlanır, span sınırını aşan tekrar parçalanır', () => {
    const { dom, layer, doc } = setup('<span><span class="search-highlight">test</span> te</span><span>st ve test</span>');
    const findAll = makeAllRangesFn(dom);
    const ranges = findAll(layer, 'test');
    assert.strictEqual(ranges.map(r => r.toString()).join(''), 'testtest');

    const highlightAll = makeAllFn(dom);
    assert.strictEqual(highlightAll(layer, 'test'), 2);
    assert.strictEqual(doc.querySelectorAll('.search-highlight').length, 4, 'önceden var olan + parçalar + son tekrar');
});

test('Türkçe büyük/küçük harf farkı olan tekrarlar vurgulanır', () => {
    const { dom, layer } = setup('<span>İSTANBUL ve istanbul</span>');
    const highlight = makeHighlightFn(dom);
    const before = layer.textContent;

    assert.strictEqual(highlight(layer, 'istanbul', 0), 1);
    assert.strictEqual(highlight(layer, 'istanbul', 1), 1);

    const texts = [...layer.querySelectorAll('.search-highlight')].map((h) => h.textContent);
    assert.deepStrictEqual(texts, ['İSTANBUL', 'istanbul']);
    assert.strictEqual(layer.textContent, before);
});

test('sonuç gezinmesi istenen tekrarın vurgusuna kaydırır', () => {
    const dom = new JSDOM(
        '<!doctype html><body><div id="pdf"><div class="pdf-page-container" data-page="1"><div class="textLayer">' +
            '<span><span class="search-highlight">test</span> first ' +
            '<span class="search-highlight">test</span> second</span>' +
            '</div></div></div></body>'
    );
    const doc = dom.window.document;
    const scrolled = [];
    dom.window.Element.prototype.scrollIntoView = function () {
        scrolled.push(this);
    };

    const scheduled = [];
    const goToPageCalls = [];
    scrollToSearchResult(
        {
            container: doc,
            goToPage: (page) => goToPageCalls.push(page),
            schedule: (fn, ms) => scheduled.push({ fn, ms }),
        },
        1,
        'test',
        1
    );

    assert.deepStrictEqual(goToPageCalls, [1]);
    assert.strictEqual(scheduled.length, 1, 'kaydırma zamanlanmalı');
    assert.strictEqual(scheduled[0].ms, 300);

    scheduled[0].fn();
    assert.strictEqual(scheduled.length, 2, 'efekt temizleme zamanlanmalı');
    assert.strictEqual(scheduled[1].ms, 300);
    const highlights = doc.querySelectorAll('.search-highlight');
    assert.strictEqual(scrolled.length, 1, 'tam olarak bir vurguya kaydırılmalı');
    assert.strictEqual(scrolled[0], highlights[1], 'ikinci sonuç ikinci tekrara kaydırmalı');
    assert.ok(highlights[1].classList.contains('is-active'), 'kısa vurgu sınıfı eklenmedi');

    scheduled[1].fn();
    assert.ok(!highlights[1].classList.contains('is-active'), 'kısa vurgu sınıfı kaldırılmadı');
});

test('bağlam yoksa, katman yoksa veya eşleşme yoksa kaydırma sessizce döner', () => {
    assert.doesNotThrow(() => scrollToSearchResult(null, 1, 'test'));
    assert.doesNotThrow(() => scrollToSearchResult(undefined, 1, 'test'));

    const scheduled = [];
    const schedule = (fn) => scheduled.push(fn);
    // Sayfa var ama metin katmanı yok
    const noLayer = { querySelector: () => ({ querySelector: () => null }) };
    scrollToSearchResult({ container: noLayer, schedule }, 1, 'test', 0);
    scheduled.shift()();
    // Katman var ama vurgu yok
    const emptyLayer = {
        querySelector: () => ({
            querySelector: () => ({ querySelectorAll: () => [] }),
        }),
    };
    scrollToSearchResult({ container: emptyLayer, schedule }, 1, 'test', 0);
    scheduled.shift()();
    assert.strictEqual(scheduled.length, 0, 'hedefsiz durumda temizleme zamanlanmamalı');
});

test('occurrence taşarsa son eşleşmeye kenetlenir, metin süzgeci uygulanır', () => {
    const dom = new JSDOM(
        '<!doctype html><body><div class="pdf-page-container" data-page="2"><div class="textLayer">' +
        '<span class="search-highlight">other</span>' +
        '<span class="search-highlight">test</span> ara ' +
        '<span class="search-highlight">test</span>' +
        '</div></div></body>'
    );
    const doc = dom.window.document;
    const scrolled = [];
    dom.window.Element.prototype.scrollIntoView = function () { scrolled.push(this); };
    const scheduled = [];
    scrollToSearchResult(
        { container: doc, schedule: (fn, ms) => scheduled.push({ fn, ms }), className: 'is-active' },
        2, 'test', 5
    );
    scheduled[0].fn();
    const highlights = [...doc.querySelectorAll('.search-highlight')].filter(h => h.textContent === 'test');
    assert.strictEqual(scrolled.length, 1);
    assert.strictEqual(scrolled[0], highlights[1], 'taşan occurrence son eşleşmeye kenetlenmeli');
    assert.ok(scrolled[0].classList.contains('is-active'));
    scheduled[1].fn();
    assert.ok(!scrolled[0].classList.contains('is-active'), 'sınıf temizlenmeli');
});

test('sayfa bulunamazsa kaydırma yapılmaz', () => {
    const dom = new JSDOM('<!doctype html><body></body>');
    const scheduled = [];
    scrollToSearchResult(
        {
            container: dom.window.document,
            goToPage: () => {},
            schedule: (fn, ms) => scheduled.push({ fn, ms }),
        },
        9,
        'test',
        0
    );
    assert.strictEqual(scheduled.length, 1, 'efekt temizleme zamanlanmamalı');
    scheduled[0].fn();
});
