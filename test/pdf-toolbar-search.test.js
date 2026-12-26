// PDFToolbar arama iptali: cancelSearch() iç AbortController sinyalini tetikler,
// AbortError yakalanıp sayaç/temizleme durumu güncellenir (jsdom; sınıf doğrudan koşar).
const assert = require('node:assert/strict');
const test = require('node:test');
const { JSDOM, available } = require('./jsdom-env.js');
const { PDFToolbar } = require('../src/renderer/pdf-toolbar.js');
globalThis.SharedNavigation = require('../src/shared/navigation.js');
globalThis.SharedSearchExport = require('../src/shared/search-export.js');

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

    const calls = { signals: [], cleared: 0, wholeWord: undefined, scrolls: [], actions: [], pages: [] };
    const record = (name) => () => { calls.actions.push(name); };
    const fakeViewer = {
        getTotalPages: () => 3,
        getCurrentPage: () => 1,
        getScale: () => 1.5,
        goToPage: (p) => { calls.pages.push(p); },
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

    // Sonuç öğesine tıklama: aktif işaret + aynı sonuca kaydırma.
    const firstItem = dom.window.document.querySelector('.sidebar .search-results .pdf-toolbar__result-item');
    firstItem.click();
    assert.equal(counter.textContent, '1/2');
    assert.ok(firstItem.classList.contains('active'), 'tıklanan sonuç aktif işaretlenmeli');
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

test('pdf-toolbar kurulum: kapsayıcı yoksa hata, OCR dili ve sayfa alanı olayları', { skip: !available && 'jsdom yok' }, async () => {
    const { dom, calls } = setupToolbar();
    globalThis.CustomEvent = dom.window.CustomEvent;
    assert.throws(() => new PDFToolbar('#yok-boyle', {}), /Toolbar container not found/);

    const langEvents = [];
    dom.window.addEventListener('ocr-language-change', (e) => { langEvents.push(e.detail?.lang); });
    const select = dom.window.document.querySelector('#ocr-language-select');
    select.value = 'eng';
    select.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    assert.deepEqual(langEvents, ['eng']);

    const pageInput = dom.window.document.querySelector('#reader-page-input');
    pageInput.value = '2';
    pageInput.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    assert.deepEqual(calls.pages, [2]);
    pageInput.value = '3';
    pageInput.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.deepEqual(calls.pages, [2, 3]);
});

test('pdf-toolbar: boş sonuçlarla gezinme sessiz döner; show/hide/destroy yaşam döngüsü', { skip: !available && 'jsdom yok' }, async () => {
    const { dom, toolbar, calls } = setupToolbar();
    toolbar.nextResult();
    toolbar.prevResult();
    assert.equal(dom.window.document.querySelector('.sidebar .search-counter').textContent, '');

    const container = dom.window.document.querySelector('#pdf-toolbar');
    toolbar.show();
    assert.equal(toolbar.isVisible, true);
    assert.equal(container.hidden, false);
    assert.ok(container.classList.contains('pdf-toolbar--visible'));
    toolbar.hide();
    assert.equal(toolbar.isVisible, false);
    assert.equal(container.hidden, true);
    assert.ok(!container.classList.contains('pdf-toolbar--visible'));

    toolbar.destroy();
    assert.equal(container.innerHTML, '');
    toolbar.show();
    const before = calls.actions.length;
    dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: '+', bubbles: true }));
    assert.equal(calls.actions.length, before, 'destroy sonrası kısayol dinleyicisi kalkmalı');
});

test('pdf-toolbar: görüntüleyici yoksa ve bilinmeyen eylemde uyarır, çökmez', { skip: !available && 'jsdom yok' }, async () => {
    const { dom } = setupToolbar();
    const warns = [];
    const origWarn = console.warn;
    console.warn = (...args) => { warns.push(args.join(' ')); };
    try {
        // Bilinmeyen eylem: mevcut düğmenin data-action'ı değiştirilip tıklanır.
        const zoomBtn = dom.window.document.querySelector('[data-action="zoom-out"]');
        zoomBtn.dataset.action = 'yok-eylem';
        zoomBtn.click();
        // Görüntüleyici yoksa eylem uyarıyla döner, çökmez.
        const orphan = new PDFToolbar('#pdf-toolbar', null);
        dom.window.document.querySelector('[data-action="zoom-in"]')?.click();
        assert.ok(warns.some(m => m.includes('Unknown action: yok-eylem')), `bilinmeyen eylem uyarısı yok: ${warns}`);
        assert.ok(warns.some(m => m.includes('PDF viewer not available')), `uyarı yok: ${warns}`);
        assert.ok(orphan);
    } finally {
        console.warn = origWarn;
    }
});

test('pdf-toolbar arama hatası: AbortError dışı hata panele yazılır', { skip: !available && 'jsdom yok' }, async () => {
    const { dom, toolbar } = setupToolbar(async () => { throw new Error('motor patladı'); });
    await toolbar.searchInPdf('merhaba');
    const results = dom.window.document.querySelector('.sidebar .search-results');
    assert.ok(results.textContent.includes('Arama hatası: motor patladı'), `hata paneli yok: ${results.textContent}`);
    assert.equal(dom.window.document.querySelector('.sidebar .search-counter').textContent, '0/0');
});

test('pdf-toolbar dışa aktarma ve TOML günlüğü: md/csv içerik, durum metni, günlük kaydı', { skip: !available && 'jsdom yok' }, async () => {
    const { dom, toolbar } = setupToolbar(async () => ([
        { page: 1, pageText: 'merhaba x', totalMatches: 1, matches: [{ text: 'merhaba', index: 0 }] },
    ]));
    toolbar.setPdfFileName('kitap.pdf');

    const exports = [];
    const logs = [];
    dom.window.electronAPI = {
        exportSearchResults: async (content, name) => { exports.push([content, name]); return { success: true }; },
        logSearchResults: async (data) => { logs.push(data); return { success: true, filePath: '/tmp/gunluk.toml' }; },
    };
    const origLog = console.log;
    const loggedLines = [];
    console.log = (...args) => { loggedLines.push(args.join(' ')); };
    try {
        await toolbar.searchInPdf('merhaba');
        await new Promise((r) => setImmediate(r));
        await new Promise((r) => setImmediate(r));
    } finally {
        console.log = origLog;
    }
    assert.equal(logs.length, 1, 'arama günlüğe yazılmalı');
    assert.equal(logs[0].query, 'merhaba');
    assert.equal(logs[0].pdfFile, 'kitap.pdf');
    assert.ok(loggedLines.some(m => m.includes('Search results logged to:')), 'günlük başarı logu yok');

    await toolbar.exportSearchResults('md');
    assert.equal(exports.length, 1);
    assert.ok(exports[0][1].endsWith('.md'));
    assert.ok(exports[0][0].includes('merhaba'));
    assert.equal(dom.window.document.querySelector('.sidebar .search-counter').textContent, 'Dışa aktarıldı');

    await toolbar.exportSearchResults('csv');
    assert.ok(exports.at(-1)[1].endsWith('.csv'));
    assert.ok(exports.at(-1)[0].includes(','));

    dom.window.electronAPI.exportSearchResults = async () => ({ success: false });
    await toolbar.exportSearchResults('md');
    assert.equal(dom.window.document.querySelector('.sidebar .search-counter').textContent, 'Dışa aktarma hatası');

    delete dom.window.electronAPI.exportSearchResults;
    assert.equal(await toolbar.exportSearchResults('md'), undefined, 'API yoksa sessizce döner');
});

test('pdf-toolbar TOML günlüğü: başarısız sonuç ve istisna konsola yazılır', { skip: !available && 'jsdom yok' }, async () => {
    const page = [{ page: 1, pageText: 'merhaba x', totalMatches: 1, matches: [{ text: 'merhaba', index: 0 }] }];
    const flush = () => new Promise((r) => setImmediate(r));

    const errors = [];
    const origError = console.error;
    console.error = (...args) => { errors.push(args.join(' ')); };
    try {
        const s1 = setupToolbar(async () => page);
        s1.dom.window.electronAPI = { logSearchResults: async () => ({ success: false, error: 'yazılamadı' }) };
        await s1.toolbar.searchInPdf('merhaba');
        await flush(); await flush();
        assert.ok(errors.some(m => m.includes('Failed to log search results:') && m.includes('yazılamadı')), `günlük hata logu yok: ${errors}`);

        errors.length = 0;
        const s2 = setupToolbar(async () => page);
        s2.dom.window.electronAPI = { logSearchResults: async () => { throw new Error('disk patladı'); } };
        await s2.toolbar.searchInPdf('merhaba');
        await flush(); await flush();
        assert.ok(errors.some(m => m.includes('Error logging search results:') && m.includes('disk patladı')), `istisna logu yok: ${errors}`);
    } finally {
        console.error = origError;
    }
});

test('pdf-toolbar sonuç paneli: cümle sınırı öncesi/sonrası bağlamı ayırır', { skip: !available && 'jsdom yok' }, async () => {
    const { dom, toolbar } = setupToolbar(async () => ([
        {
            page: 1,
            pageText: 'Giriş cümlesi burada. merhaba hedef burada. Kapanış.',
            totalMatches: 1,
            matches: [{ text: 'merhaba', index: 22 }],
        },
    ]));
    await toolbar.searchInPdf('merhaba');
    const item = dom.window.document.querySelector('.sidebar .search-results .pdf-toolbar__result-item');
    assert.ok(item, 'sonuç öğesi yok');
    assert.ok(item.textContent.includes('merhaba hedef burada'), `eşleşme bağlamı yok: ${item.textContent}`);
    assert.ok(!item.textContent.includes('Giriş cümlesi'), 'önceki cümle bağlama sızmamalı');
    assert.ok(!item.textContent.includes('Kapanış'), 'sonraki cümle bağlama sızmamalı');
});

test('pdf-toolbar eylemleri: düğmeler PdfViewer metotlarına yönlenir', { skip: !available && 'jsdom yok' }, async () => {
    const { dom, calls } = setupToolbar();
    dom.window.bookReaderApp = {
        startOcrBatch: (range) => { calls.actions.push(`startOcrBatch:${range}`); },
        cancelOcr: () => { calls.actions.push('cancelOcr'); },
    };
    let toasts = 0;
    dom.window.showToast = (type, msg) => { toasts++; };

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
    assert.equal(toasts, 1, 'dışa aktarma başarı bildirimi toast vermeli');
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
