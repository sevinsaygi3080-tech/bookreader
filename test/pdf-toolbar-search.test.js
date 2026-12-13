// PDFToolbar arama iptali: cancelSearch() iç AbortController sinyalini tetikler,
// AbortError yakalanıp sayaç/temizleme durumu güncellenir (jsdom; sınıf doğrudan koşar).
const assert = require('node:assert/strict');
const test = require('node:test');
const { JSDOM, available } = require('./jsdom-env.js');
const { PDFToolbar } = require('../src/renderer/pdf-toolbar.js');

function setupToolbar() {
    const dom = new JSDOM(`<!doctype html><body>
        <div id="pdf-toolbar"></div>
        <aside class="sidebar">
            <input class="search-box" />
            <div class="search-nav" hidden>
                <span class="search-counter"></span>
                <button data-search-nav="cancel"></button>
            </div>
            <div class="search-results"></div>
        </aside>
    </body>`);
    globalThis.document = dom.window.document;
    globalThis.window = dom.window;

    const calls = { signals: [], cleared: 0, wholeWord: undefined };
    const fakeViewer = {
        getTotalPages: () => 3,
        getCurrentPage: () => 1,
        goToPage: () => {},
        clearSearchHighlights: () => { calls.cleared++; },
        highlightSearchResults: () => {},
        recognizeCurrentPage: () => { calls.recognized = (calls.recognized || 0) + 1; },
        searchText: async (query, opts) => {
            calls.signals.push(opts.signal);
            calls.wholeWord = opts.wholeWord;
            return new Promise((resolve, reject) => {
                opts.signal.addEventListener('abort', () => {
                    const err = new Error('iptal edildi');
                    err.name = 'AbortError';
                    reject(err);
                });
            });
        },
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
