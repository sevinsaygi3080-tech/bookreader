// PDFToolbar arama iptali: cancelSearch() iç AbortController sinyalini tetikler,
// AbortError yakalanıp sayaç/temizleme durumu güncellenir (jsdom; sınıf doğrudan koşar).
const assert = require('node:assert/strict');
const test = require('node:test');
const { JSDOM, available } = require('./jsdom-env.js');
const { PDFToolbar } = require('../src/renderer/pdf-toolbar.js');
globalThis.SharedNavigation = require('../src/shared/navigation.js');

function setupToolbar(searchImpl) {
    const dom = new JSDOM(`<!doctype html><body>
        <div id="pdf-toolbar"></div>
        <aside class="sidebar">
            <input class="search-box" />
            <div class="search-nav" hidden>
                <span class="search-counter"></span>
                <button data-search-nav="prev"></button>
                <button data-search-nav="next"></button>
                <button data-search-nav="cancel"></button>
            </div>
            <div class="search-results"></div>
        </aside>
    </body>`);
    globalThis.document = dom.window.document;
    globalThis.window = dom.window;

    const calls = { signals: [], cleared: 0, wholeWord: undefined, scrolls: [], actions: [] };
    const record = (name) => () => { calls.actions.push(name); };
    const fakeViewer = {
        getTotalPages: () => 3,
        getCurrentPage: () => 1,
        getScale: () => 1.5,
        goToPage: () => {},
        zoomIn: record('zoomIn'),
        zoomOut: record('zoomOut'),
        fitToWidth: record('fitToWidth'),
        fitToPage: record('fitToPage'),
        resetZoom: record('resetZoom'),
        toggleThumbs: record('toggleThumbs'),
        highlightSelection: record('highlightSelection'),
        deleteHighlights: record('deleteHighlights'),
        exportHighlights: () => { calls.actions.push('exportHighlights'); return '# md'; },
        toggleNightMode: record('toggleNightMode'),
        togglePanMode: record('togglePanMode'),
        printPdf: record('printPdf'),
        rotateLeft: record('rotateLeft'),
        rotateRight: record('rotateRight'),
        clearSearchHighlights: () => { calls.cleared++; },
        highlightSearchResults: () => {},
        scrollToSearchResult: (page, text, occurrence) => { calls.scrolls.push([page, text, occurrence]); },
        recognizeCurrentPage: () => { calls.recognized = (calls.recognized || 0) + 1; },
        searchText: searchImpl || (async (query, opts) => {
            calls.signals.push(opts.signal);
            calls.wholeWord = opts.wholeWord;
            return new Promise((resolve, reject) => {
                opts.signal.addEventListener('abort', () => {
                    const err = new Error('iptal edildi');
                    err.name = 'AbortError';
                    reject(err);
                });
            });
        }),
    };
    const toolbar = new PDFToolbar('#pdf-toolbar', fakeViewer);
    return { dom, toolbar, calls };
}

test('pdf-toolbar arama: cancelSearch sinyali tetikler, sayaç iptal edilir, vurgular temizlenir', { skip: !available && 'jsdom yok' }, async () => {
    const { dom, toolbar, calls } = setupToolbar();
    toolbar.setWholeWord(true);

    const pending = toolbar.searchInPdf('merhaba');
    // Arama senkron başlayıp searchText'e sinyal ile ulaşır.
    assert.equal(calls.signals.length, 1);
    assert.equal(calls.signals[0].aborted, false);
    assert.equal(calls.wholeWord, true, 'tam kelime seçeneği searchText\'e iletilmeli');

    toolbar.cancelSearch();
    assert.equal(calls.signals[0].aborted, true, 'cancelSearch sinyali abort etmeli');
    await pending;

    const counter = dom.window.document.querySelector('.sidebar .search-counter');
    assert.equal(counter.textContent, 'iptal edildi');
    assert.equal(calls.cleared, 1, 'iptalde vurgular temizlenmeli');
    const results = dom.window.document.querySelector('.sidebar .search-results');
    assert.ok(results.textContent.includes('için sonuç bulunamadı'), `boş sonuç paneli yok: ${results.textContent}`);
    const cancelBtn = dom.window.document.querySelector('[data-search-nav="cancel"]');
    assert.equal(cancelBtn.hidden, true, 'iptal düğmesi finally ile gizlenmeli');
});

test('pdf-toolbar ocr-page eylemi recognizeCurrentPage\'i çağırır', { skip: !available && 'jsdom yok' }, async () => {
    const { dom, calls } = setupToolbar();
    const btn = dom.window.document.querySelector('[data-action="ocr-page"]');
    assert.ok(btn, 'ocr-page düğmesi yok');
    btn.click();
    assert.equal(calls.recognized, 1, 'düğme recognizeCurrentPage çağırmalı');
});

test('pdf-toolbar arama gezinmesi: next/prev sayaç ve kaydırma, clearSearch temizler', { skip: !available && 'jsdom yok' }, async () => {
    const { dom, toolbar, calls } = setupToolbar(async () => ([
        {
            page: 1,
            pageText: 'merhaba x merhaba',
            totalMatches: 2,
            matches: [
                { text: 'merhaba', index: 0 },
                { text: 'merhaba', index: 10 },
            ],
        },
    ]));
    await toolbar.searchInPdf('merhaba');
    const counter = dom.window.document.querySelector('.sidebar .search-counter');
    assert.equal(counter.textContent, '1/2');
    assert.deepEqual(calls.scrolls.at(-1), [1, 'merhaba', 0]);

    toolbar.nextResult();
    assert.equal(counter.textContent, '2/2');
    assert.deepEqual(calls.scrolls.at(-1), [1, 'merhaba', 1]);

    toolbar.prevResult();
    assert.equal(counter.textContent, '1/2');
    assert.deepEqual(calls.scrolls.at(-1), [1, 'merhaba', 0]);

    const clearedBefore = calls.cleared;
    toolbar.clearSearch();
    assert.equal(counter.textContent, '0/0');
    assert.equal(dom.window.document.querySelector('.sidebar .search-results').childNodes.length, 0);
    assert.ok(calls.cleared > clearedBefore, 'clearSearch vurguları temizlemeli');
});

test('pdf-toolbar klavye: ArrowDown next düğmesini tıklar, ilerleme sayacı sayfa metni yazar', { skip: !available && 'jsdom yok' }, async () => {
    let domRef = null;
    let midCounter = null;
    const { dom, toolbar } = setupToolbar(async (query, opts) => {
        opts.onProgress({ done: 2, total: 8 });
        midCounter = domRef.window.document.querySelector('.sidebar .search-counter').textContent;
        return [{
            page: 1,
            pageText: 'merhaba x merhaba',
            totalMatches: 2,
            matches: [
                { text: 'merhaba', index: 0 },
                { text: 'merhaba', index: 10 },
            ],
        }];
    });
    domRef = dom;
    toolbar.show();
    await toolbar.searchInPdf('merhaba');
    assert.equal(midCounter, '2/8 sayfa', 'ilerleme sayacı ara değer yazmalı');

    let nextClicks = 0;
    const nextBtn = dom.window.document.querySelector('[data-search-nav="next"]');
    nextBtn.addEventListener('click', () => { nextClicks++; });
    dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    assert.equal(nextClicks, 1, 'ArrowDown next düğmesini tıklatmalı');
});

test('pdf-toolbar eylemleri: düğmeler PdfViewer metotlarına yönlenir', { skip: !available && 'jsdom yok' }, async () => {
    const { dom, calls } = setupToolbar();
    dom.window.bookReaderApp = {
        startOcrBatch: (range) => { calls.actions.push(`startOcrBatch:${range}`); },
        cancelOcr: () => { calls.actions.push('cancelOcr'); },
    };
    let alerts = 0;
    globalThis.alert = () => { alerts++; };

    const click = (action) => dom.window.document.querySelector(`[data-action="${action}"]`)?.click();
    for (const a of ['zoom-in', 'zoom-out', 'fit-width', 'fit-page', 'reset-zoom', 'toggle-thumbs',
        'highlight', 'delete-highlights', 'night-mode', 'pan-mode', 'print', 'rotate-left', 'rotate-right',
        'ocr-page', 'ocr-book', 'ocr-cancel']) {
        click(a);
    }
    assert.deepEqual(calls.actions.filter(a => a !== 'exportHighlights'), [
        'zoomIn', 'zoomOut', 'fitToWidth', 'fitToPage', 'resetZoom', 'toggleThumbs',
        'highlightSelection', 'deleteHighlights', 'toggleNightMode', 'togglePanMode',
        'printPdf', 'rotateLeft', 'rotateRight', 'startOcrBatch:missing-text', 'cancelOcr',
    ]);
    assert.equal(calls.recognized, 1, 'ocr-page recognizeCurrentPage çağırmalı');
    // exportHighlights ayrıca tıklanırsa alert verir
    calls.actions.length = 0;
    click('export-highlights');
    assert.deepEqual(calls.actions, ['exportHighlights']);
    assert.equal(alerts, 1, 'dışa aktarma başarı bildirimi alert vermeli');
    // zoom görüntü güncellemesi de çalışmalı (süreç çökmeden)
    assert.ok(dom.window.document.querySelector('#zoom-level-display'));
});

test('pdf-toolbar klavye kısayolları: zoom/sığdır/döndür/yazdır + yazı alanı ve EPUB koruması', { skip: !available && 'jsdom yok' }, async () => {
    const { dom, toolbar, calls } = setupToolbar();
    toolbar.show();
    const key = (init, target = dom.window.document) => {
        const ev = new dom.window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
        target.dispatchEvent(ev);
        return ev;
    };
    const lastAction = () => calls.actions.at(-1);

    key({ key: '+' });
    assert.equal(lastAction(), 'zoomIn');
    key({ key: '=' });
    assert.equal(lastAction(), 'zoomIn');
    key({ key: '-' });
    assert.equal(lastAction(), 'zoomOut');
    key({ key: '_' });
    assert.equal(lastAction(), 'zoomOut');
    key({ key: '0' });
    assert.equal(lastAction(), 'resetZoom');
    key({ key: 'w' });
    assert.equal(lastAction(), 'fitToWidth');
    key({ key: 'W' });
    assert.equal(lastAction(), 'fitToWidth');
    key({ key: 'f' });
    assert.equal(lastAction(), 'fitToPage');
    key({ key: 'r' });
    assert.equal(lastAction(), 'rotateRight');
    key({ key: 'R', shiftKey: true });
    assert.equal(lastAction(), 'rotateLeft');

    const printEv = key({ key: 'p', ctrlKey: true });
    assert.equal(lastAction(), 'printPdf');
    assert.equal(printEv.defaultPrevented, true);

    // Yazı alanında kısayol çalışmaz.
    const countBefore = calls.actions.length;
    const input = dom.window.document.querySelector('#reader-page-input');
    key({ key: '+' }, input);
    assert.equal(calls.actions.length, countBefore, 'input içinde + yakınlaştırmamalı');

    // Alt tuşu koruması.
    key({ key: '+', altKey: true });
    assert.equal(calls.actions.length, countBefore, 'Alt ile kısayol çalışmamalı');

    // EPUB modunda +/- yazı boyutuna ayrılmıştır.
    const appEl = dom.window.document.createElement('div');
    appEl.className = 'app mode-epub';
    dom.window.document.body.appendChild(appEl);
    key({ key: '+' });
    assert.equal(calls.actions.length, countBefore, 'EPUB modunda zoom kısayolu çalışmamalı');
});

test('pdf-toolbar: Esc tuşu arama sonuçlarını ve vurguları temizler', { skip: !available && 'jsdom yok' }, async () => {
    const { dom, toolbar, calls } = setupToolbar(async () => ([
        { page: 1, pageText: 'merhaba x merhaba', totalMatches: 1, matches: [{ text: 'merhaba', index: 0 }] },
    ]));
    toolbar.show();
    await toolbar.searchInPdf('merhaba');
    const counter = dom.window.document.querySelector('.sidebar .search-counter');
    assert.equal(counter.textContent, '1/1');

    const clearedBefore = calls.cleared;
    dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(counter.textContent, '0/0', 'Esc sonrası sayaç sıfırlanmalı');
    assert.equal(dom.window.document.querySelector('.sidebar .search-results').childNodes.length, 0);
    assert.ok(calls.cleared > clearedBefore, 'Esc vurguları temizlemeli');
});
