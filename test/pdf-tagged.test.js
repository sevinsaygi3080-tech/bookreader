// Etiketli (tagged) PDF uçtan uca regresyonu (#8 PDF a11y):
// fixture üreteci -> gerçek libs/pdf.mjs ile ayrıştırma -> TextLayer DOM -> uygulama CSS'i.
const assert = require('assert');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, skipIfUnavailable } = require('./jsdom-env.js');
skipIfUnavailable(); // #10: jsdom yoksa dosya SKIP ile hatasız biter (CI Node 22'de gerçek test)
const { buildTaggedPdf } = require('./fixtures/tagged-pdf.js');

const CSS_PATH = path.join(__dirname, '..', 'src', 'renderer', 'style.css');
const PDF_PATH = path.join(__dirname, '..', 'libs', 'pdf.mjs');

// jsdom + eksiklerin polyfill'i ile gerçek pdf.js'i yükler (tek seferlik).
let pdfjsPromise = null;
function loadPdfjs() {
    if (!pdfjsPromise) {
        pdfjsPromise = (async () => {
            const dom = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true });
            globalThis.window = dom.window;
            globalThis.document = dom.window.document;
            globalThis.HTMLElement = dom.window.HTMLElement;
            globalThis.Node = dom.window.Node;
            globalThis.CustomEvent = dom.window.CustomEvent;
            globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
            dom.window.HTMLCanvasElement.prototype.getContext = function getContext() {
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
            return import(PDF_PATH);
        })();
    }
    return pdfjsPromise;
}

test('fixture gerçekten etiketli PDF: MarkInfo, StructTreeRoot, BDC/EMC, geçerli xref', () => {
    const bytes = buildTaggedPdf();
    const raw = Buffer.from(bytes).toString('latin1');
    assert.ok(raw.startsWith('%PDF-1.7'), 'PDF başlığı');
    assert.ok(raw.includes('/MarkInfo << /Marked true >>'), 'MarkInfo/Marked yok');
    assert.ok(raw.includes('/StructTreeRoot'), 'StructTreeRoot yok');
    assert.ok(raw.includes('/P <</MCID 0>> BDC'), 'işaretli içerik (BDC) yok');
    assert.ok(raw.includes('EMC'), 'EMC yok');
    assert.ok(raw.includes('xref') && raw.includes('startxref') && raw.includes('%%EOF'), 'xref/trailer eksik');
});

test('pdf.js etiketli fixture\'ı işaretli içerikle ayrıştırıyor', async () => {
    const pdfjs = await loadPdfjs();
    // pdf.js 6.x: PDFDocumentProxy.destroy kaldırıldı; temizlik loadingTask üzerinden.
    const task = pdfjs.getDocument({ data: buildTaggedPdf().slice() });
    const doc = await task.promise;
    try {
        assert.strictEqual(doc.numPages, 1);
        const page = await doc.getPage(1);
        const tc = await page.getTextContent({ includeMarkedContent: true });
        const types = tc.items.map(i => i.type).filter(Boolean);
        assert.ok(types.some(t => t.includes('beginMarkedContent')), `işaretli içerik yok: ${types}`);
        const texts = tc.items.filter(i => i.str).map(i => i.str);
        assert.ok(texts.some(s => s.includes('Merhaba dünya')), `metin yanlış: ${JSON.stringify(texts)}`);
        const meta = await doc.getMetadata();
        assert.strictEqual(meta.info.Language, 'tr', 'dil etiketi okunmalı');
    } finally {
        await task.destroy();
    }
});

test('etiketli fixture TextLayer + uygulama CSS\'i ile seçilebilir metin üretiyor', async () => {
    const pdfjs = await loadPdfjs();
    // pdf.js 6.x: PDFDocumentProxy.destroy kaldırıldı; temizlik loadingTask üzerinden.
    const task = pdfjs.getDocument({ data: buildTaggedPdf().slice() });
    const doc = await task.promise;
    let layer;
    try {
        const page = await doc.getPage(1);
        const tc = await page.getTextContent({ includeMarkedContent: true });
        const viewport = {
            width: 612, height: 792, scale: 1, rotation: 0,
            transform: [1, 0, 0, 1, 0, 0],
            rawDims: { pageWidth: 612, pageHeight: 792, pageX: 0, pageY: 0 },
            clone: () => viewport,
        };
        layer = document.createElement('div');
        layer.className = 'textLayer';
        document.body.appendChild(layer);
        const tl = new pdfjs.TextLayer({ textContentSource: tc, container: layer, viewport });
        await tl.render();
    } finally {
        await task.destroy();
    }

    // Doğrudan çocuk .markedContent olmalı (etiketli PDF belirtisi)
    const marked = layer.querySelectorAll(':scope > .markedContent');
    assert.ok(marked.length >= 1, 'textLayer\'da .markedContent yok');
    const inner = marked[0].querySelector('span');
    assert.ok(inner && inner.textContent.includes('Merhaba'), 'markedContent içinde metin span yok');

    // Uygulama CSS'ini yükle ve hesaplanmış stilleri kontrol et
    const css = fs.readFileSync(CSS_PATH, 'utf8');
    const dom2 = new JSDOM(`<!doctype html><head><style>${css}</style></head><body></body>`, {
        pretendToBeVisual: true,
    });
    dom2.window.document.body.appendChild(layer);
    const cs = (el) => dom2.window.getComputedStyle(el);
    assert.strictEqual(cs(marked[0]).display, 'contents', 'markedContent display:contents değil');
    assert.strictEqual(cs(inner).position, 'absolute', 'iç metin span\'ı mutlak değil');
    assert.strictEqual(cs(inner).cursor, 'text', 'iç metin span\'ı seçilemez imleçte değil');
});
