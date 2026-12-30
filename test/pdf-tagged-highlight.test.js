// Etiketli (marked content içeren) PDF regresyonu.
// fixture -> gerçek libs/pdf.mjs TextLayer -> metin span'larının konumu ->
// gerçek src/renderer/pdf-viewer.js PdfViewer.highlightSelection() -> .user-highlight.
//
// Mevcut testler fixture'ın geçerliliğini ve CSS'in span'ları konumlandırdığını kontrol ediyor;
// bu dosya (a) span'ların gerçekten doğru yere (PDF metin koordinatlarına) oturduğunu ve
// (b) highlightSelection'ın etiketli metinde vurgu ürettiğini doğrular.
const assert = require('node:assert');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM, skipIfUnavailable } = require('./jsdom-env.js');
skipIfUnavailable(); // #10: jsdom yoksa dosya SKIP ile hatasız biter (CI Node 22'de gerçek test)
const { buildTaggedPdf, TAGGED_PDF_LAYOUT } = require('./fixtures/tagged-pdf.js');

const ROOT = path.join(__dirname, '..');
const PDF_VIEWER_PATH = path.join(ROOT, 'src', 'renderer', 'pdf-viewer.js');
const CSS_PATH = path.join(ROOT, 'src', 'renderer', 'style.css');
const PDF_PATH = path.join(ROOT, 'libs', 'pdf.mjs');

// script.js'in çalışması için gereken minimal uygulama iskeleti.
const APP_HTML = `<!doctype html><html><head><style>${fs.readFileSync(CSS_PATH, 'utf8')}</style></head><body>
  <div class="app">
    <div class="tab-list"><div class="item" data-tab="notes" aria-selected="false"></div></div>
    <div class="tab-container"><div class="tab" data-tab="notes"></div></div>
    <div class="highlight-colors"><button type="button" class="color-chip" data-color="yellow"></button></div>
    <input id="highlight-label-input" value="">
    <input id="note-input" value="">
    <div id="pdf-container"><div class="pdf-page-container" data-page="1"></div></div>
  </div>
</body></html>`;

let appPromise = null;

function getApp() {
    if (!appPromise) appPromise = boot();
    return appPromise;
}

// jsdom + gerçek script.js + gerçek pdf.js tek seferlik hazırlanır.
async function boot() {
    const dom = new JSDOM(APP_HTML, {
        url: 'http://localhost/',
        runScripts: 'outside-only',
        pretendToBeVisual: true,
    });
    const win = dom.window;

    // DOMContentLoaded geçsin: script.js sonradan çalışsın ki uygulamanın init'i tetiklenmesin.
    if (win.document.readyState !== 'complete') {
        await new Promise(resolve => win.addEventListener('load', resolve, { once: true }));
    }

    // pdf.js ve script.js aynı window/document üzerinde çalışsın.
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.HTMLElement = win.HTMLElement;
    globalThis.Node = win.Node;
    globalThis.NodeFilter = win.NodeFilter;
    globalThis.CustomEvent = win.CustomEvent;
    globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
    globalThis.localStorage = win.localStorage;

    // jsdom canvas ölçümü yok; pdf.js font yüksekliği/ascent için measureText kullanır.
    win.HTMLCanvasElement.prototype.getContext = function getContext() {
        const canvas = this;
        return {
            canvas,
            font: '',
            measureText: (t) => ({
                width: String(t).length * 6,
                actualBoundingBoxAscent: 10,
                actualBoundingBoxDescent: 3,
                fontBoundingBoxAscent: 12,
                fontBoundingBoxDescent: 3,
            }),
            save() {}, restore() {}, scale() {}, setTransform() {},
        };
    };

    // jsdom DOMMatrix içermiyor; pdf.js'in kullandığı kadarının polyfill'i.
    class DOMMatrixPoly {
        constructor(init) {
            if (typeof init === 'string') {
                const v = init.replace(/matrix\(|\)/g, '').split(',').map(Number);
                [this.a, this.b, this.c, this.d, this.e, this.f] =
                    [v[0] ?? 1, v[1] ?? 0, v[2] ?? 0, v[3] ?? 1, v[4] ?? 0, v[5] ?? 0];
            } else if (Array.isArray(init)) {
                [this.a, this.b, this.c, this.d, this.e, this.f] =
                    [init[0] ?? 1, init[1] ?? 0, init[2] ?? 0, init[3] ?? 1, init[4] ?? 0, init[5] ?? 0];
            } else {
                [this.a, this.b, this.c, this.d, this.e, this.f] = [1, 0, 0, 1, 0, 0];
            }
        }

        multiply(o) {
            const m = new DOMMatrixPoly();
            m.a = this.a * o.a + this.c * o.b;
            m.b = this.b * o.a + this.d * o.b;
            m.c = this.a * o.c + this.c * o.d;
            m.d = this.b * o.c + this.d * o.d;
            m.e = this.a * o.e + this.c * o.f + this.e;
            m.f = this.b * o.e + this.d * o.f + this.f;
            return m;
        }

        scale(sx, sy) { return this.multiply(new DOMMatrixPoly([sx, 0, 0, sy ?? sx, 0, 0])); }

        translate(x, y) { return this.multiply(new DOMMatrixPoly([1, 0, 0, 1, x, y])); }

        inverse() {
            const det = this.a * this.d - this.b * this.c;
            const m = new DOMMatrixPoly();
            m.a = this.d / det; m.b = -this.b / det;
            m.c = -this.c / det; m.d = this.a / det;
            m.e = (this.c * this.f - this.d * this.e) / det;
            m.f = (this.b * this.e - this.a * this.f) / det;
            return m;
        }

        transformPoint(p) {
            return { x: this.a * p.x + this.c * p.y + this.e, y: this.b * p.x + this.d * p.y + this.f };
        }
    }
    globalThis.DOMMatrix = DOMMatrixPoly;
    win.DOMMatrix = DOMMatrixPoly;

    // script.js'in çağırdığı paylaşılan modüller pencereye bağlanır (UMD root === window).
    require('../src/shared/lru-cache.js');
    require('../src/shared/tabs.js');
    require('../src/shared/highlight-colors.js');
    require('../src/shared/notes.js');
    require('../src/shared/highlight-store.js');
    require('../src/shared/highlight-restore.js');

    const ctx = dom.getInternalVMContext();
    const source = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'pdf-viewer.js'), 'utf8');
    vm.runInContext(source, ctx, { filename: PDF_VIEWER_PATH });

    const pdfjs = await import(PDF_PATH);
    return { dom, win, pdfjs, PdfViewer: win.PdfViewer };
}

// Etiketli fixture'ı gerçek pdf.js TextLayer ile uygulama belgesine render eder.
async function renderTaggedLayer(win, pdfjs) {
    // pdf.js 6.x: PDFDocumentProxy.destroy kaldırıldı; temizlik loadingTask üzerinden.
    const task = pdfjs.getDocument({ data: buildTaggedPdf().slice() });
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const viewport = page.getViewport({ scale: 1 });
    const pageContainer = win.document.querySelector('.pdf-page-container[data-page="1"]');
    const layer = win.document.createElement('div');
    layer.className = 'textLayer';
    pageContainer.appendChild(layer);
    const textContent = await page.getTextContent({ includeMarkedContent: true });
    const textLayer = new pdfjs.TextLayer({ textContentSource: textContent, container: layer, viewport });
    await textLayer.render();
    await task.destroy();
    return layer;
}

const asPct = (value) => Number(String(value).replace('%', ''));

test('etiketli PDF metin span\'ları PDF koordinatlarına göre konumlanıyor', async () => {
    const { win, pdfjs } = await getApp();
    const layer = await renderTaggedLayer(win, pdfjs);

    const marked = [...layer.querySelectorAll(':scope > .markedContent')];
    assert.strictEqual(marked.length, 2, 'her satır için .markedContent sarmalayıcı bekleniyordu');
    for (const child of layer.children) {
        assert.ok(child.classList.contains('markedContent'), `metin katmanının doğrudan çocuğu markedContent değil: ${child.outerHTML}`);
    }

    const spans = marked.map(el => el.querySelector(':scope > span'));
    assert.ok(spans.every(Boolean), 'markedContent içinde metin span yok');

    // left = x / sayfa genişliği; top = (sayfa yüksekliği - taban çizgisi - ascent) / yükseklik.
    const expectedLeft = (TAGGED_PDF_LAYOUT.x / TAGGED_PDF_LAYOUT.pageWidth) * 100;
    for (const span of spans) {
        assert.ok(Math.abs(asPct(span.style.left) - expectedLeft) < 0.01,
            `left beklenen %${expectedLeft.toFixed(2)} değil: ${span.style.left}`);
    }

    const topOf = (span) => asPct(span.style.top);
    const lineGapPct = (TAGGED_PDF_LAYOUT.lineGap / TAGGED_PDF_LAYOUT.pageHeight) * 100;
    assert.ok(topOf(spans[0]) > 0 && topOf(spans[1]) > 0, 'top yüzdesi hesaplanmamış');
    assert.ok(topOf(spans[1]) > topOf(spans[0]), 'ikinci satır birincinin altında değil');
    assert.ok(Math.abs((topOf(spans[1]) - topOf(spans[0])) - lineGapPct) < 0.02,
        `satır aralığı beklenen %${lineGapPct.toFixed(2)} değil: ${topOf(spans[1]) - topOf(spans[0])}`);

    // Font yüksekliği PDF'teki 18pt ile aynı olmalı; konumlandırma bunun üzerine kurulu.
    const fontHeight = Number(spans[0].style.getPropertyValue('--font-height').replace('px', ''));
    assert.ok(Math.abs(fontHeight - TAGGED_PDF_LAYOUT.fontSize) < 0.01,
        `--font-height ${TAGGED_PDF_LAYOUT.fontSize}px değil: ${spans[0].style.getPropertyValue('--font-height')}`);

    // Uygulama CSS'i: sarmalayıcı yerleşime katılmaz, metin span'ı mutlak konumlanır ve seçilebilir.
    const cs = (el) => win.getComputedStyle(el);
    assert.strictEqual(cs(marked[0]).display, 'contents', 'markedContent display:contents değil');
    assert.strictEqual(cs(spans[0]).position, 'absolute', 'metin span\'ı mutlak konumlanmamış');
    assert.strictEqual(cs(spans[0]).cursor, 'text', 'metin span\'ı seçilebilir imleçte değil');
});

test('etiketli PDF\'de highlightSelection gerçek vurgu oluşturuyor', async () => {
    const { win, pdfjs, PdfViewer } = await getApp();
    assert.strictEqual(typeof PdfViewer, 'function', 'PdfViewer sınıfı yüklenemedi');

    const layer = await renderTaggedLayer(win, pdfjs);
    const container = win.document.getElementById('pdf-container');
    const viewer = new PdfViewer('#pdf-container');
    const marked = [...layer.querySelectorAll(':scope > .markedContent')];
    const lines = marked.map(el => el.querySelector(':scope > span'));

    // 1) Canlı seçim: etiketli metin span'ı seçilip vurgulanır.
    const range = win.document.createRange();
    range.selectNodeContents(lines[0]);
    const selection = win.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    assert.ok(selection.toString().includes('Merhaba'), 'seçim metni boş');

    viewer.highlightSelection();

    const highlights = [...layer.querySelectorAll('span.user-highlight')];
    assert.strictEqual(highlights.length, 1, `vurgu oluşmadı (${highlights.length})`);
    assert.strictEqual(highlights[0].textContent, 'Merhaba dünya', 'vurgu metni yanlış');
    assert.ok(highlights[0].dataset.group, 'vurgu grubu atanmamış');
    assert.ok(highlights[0].classList.contains('color-yellow'), 'varsayılan sarı renk uygulanmamış');
    // Asıl regresyon: vurgu markedContent sarmalayıcısının içinde kalmalı.
    assert.ok(highlights[0].closest('.markedContent'), 'vurgu markedContent dışına taşmış');

    const stored = viewer.getHighlights();
    assert.strictEqual(stored.length, 1, 'vurgu kaydı oluşmadı');
    assert.strictEqual(stored[0].page, 1, 'vurgu sayfası yanlış');
    assert.strictEqual(stored[0].text, 'Merhaba dünya', 'kayıtlı vurgu metni yanlış');
    assert.ok(layer.textContent.includes('Ikinci satir etiketli'), 'vurgulama diğer satırın metnini bozdu');

    // 2) Seçim kaybolduktan sonra da (renk çipi/not kutusu tıklaması) saklanan Range kullanılır.
    selection.removeAllRanges();
    const second = win.document.createRange();
    second.selectNodeContents(lines[1]);
    selection.addRange(second);
    lines[1].dispatchEvent(new win.MouseEvent('mouseup', { bubbles: true }));
    selection.removeAllRanges(); // tarayıcı seçimi kaldırdı
    viewer.highlightSelection();

    const after = [...layer.querySelectorAll('span.user-highlight')];
    assert.strictEqual(after.length, 2, `saklanan seçimden vurgu oluşmadı (${after.length})`);
    assert.strictEqual(viewer.getHighlights().length, 2, 'ikinci vurgu kaydedilmedi');
    assert.strictEqual(viewer.getHighlights()[1].text, 'Ikinci satir etiketli', 'saklanan seçim metni yanlış');
    assert.ok(container.contains(after[1]), 'vurgu kapsayıcı dışına düştü');
});
