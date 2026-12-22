// Etiketli (tagged) PDF'lerde metin katmanı regresyonu.
// Gerçek libs/pdf.mjs (5.7.x) TextLayer, beginMarkedContent içeren textContent ile
// jsdom'da çalıştırılır; üretilen DOM'a uygulamanın style.css'i yüklenip
// getComputedStyle ile kontrol edilir — böylece pdf.js çıktısı ile CSS seçicileri
// arasındaki uyuşmazlık (metin seçilemiyor/vurgu uygulanamıyor) test edilir.
const assert = require('assert');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, skipIfUnavailable } = require('./jsdom-env.js');
skipIfUnavailable(); // #10: jsdom yoksa dosya SKIP ile hatasız biter (CI Node 22'de gerçek test)

const CSS_PATH = path.join(__dirname, '..', 'src', 'renderer', 'style.css');
const PDF_PATH = path.join(__dirname, '..', 'libs', 'pdf.mjs');

let pdfjsPromise = null;

// jsdom + tarayıcı eksiklerinin polyfill'i ile gerçek pdf.js'i yükler (tek seferlik).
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
            return import(PDF_PATH);
        })();
    }
    return pdfjsPromise;
}

// beginMarkedContent/endMarkedContent ile etiketli içerik + etiketsiz satır.
function taggedTextContent() {
    return {
        items: [
            { type: 'beginMarkedContent', tag: 'P', id: 'mc1' },
            {
                str: 'Merhaba dünya', dir: 'ltr', width: 100, height: 12,
                transform: [12, 0, 0, -12, 50, 700], fontName: 'g_d0_f1', hasEOL: false,
            },
            { type: 'endMarkedContent' },
            {
                str: 'İkinci satır', dir: 'ltr', width: 80, height: 12,
                transform: [12, 0, 0, -12, 50, 680], fontName: 'g_d0_f1', hasEOL: true,
            },
        ],
        styles: { g_d0_f1: { fontFamily: 'sans-serif', ascent: 0.8, descent: 0.2, vertical: false } },
    };
}

async function renderRealTextLayer(rotation = 0) {
    const pdfjs = await loadPdfjs();
    const container = document.createElement('div');
    container.className = 'textLayer';
    document.body.appendChild(container);
    const viewport = {
        width: 600, height: 800, scale: 1, rotation,
        transform: [1, 0, 0, 1, 0, 0],
        rawDims: { pageWidth: 600, pageHeight: 800, pageX: 0, pageY: 0 },
        clone: () => viewport,
    };
    const layer = new pdfjs.TextLayer({
        textContentSource: taggedTextContent(),
        container,
        viewport,
    });
    await layer.render();
    return container;
}

// Uygulama CSS'ini içeren yeni bir jsdom belgesi; layer bu belgeye taşınır.
function domWithAppCss(layer) {
    const css = fs.readFileSync(CSS_PATH, 'utf8');
    const dom = new JSDOM(`<!doctype html><head><style>${css}</style></head><body></body>`, {
        pretendToBeVisual: true,
    });
    dom.window.document.body.appendChild(layer);
    return dom;
}

test('pdf.js TextLayer etiketli PDF\'de metni markedContent içine sarar', async () => {
    const layer = await renderRealTextLayer();
    const marked = layer.querySelector(':scope > .markedContent');
    assert.ok(marked, 'doğrudan çocuk .markedContent bekleniyordu');
    const inner = marked.querySelector('span');
    assert.ok(inner, 'markedContent içinde metin span\'ı bekleniyordu');
    const style = inner.getAttribute('style') || '';
    assert.match(style, /left:/, 'iç span konumlanmalı');
    assert.match(style, /top:/, 'iç span konumlanmalı');
    assert.match(style, /--font-height:/, 'iç span font yüksekliği taşımalı');
    assert.strictEqual(inner.textContent, 'Merhaba dünya');
    assert.ok(layer.querySelector(':scope > span:not(.markedContent)'), 'etiketsiz satır doğrudan çocuk olmalı');
});

test('etiketli PDF metni CSS ile konumlanıyor ve seçilebilir (regresyon)', async () => {
    const layer = await renderRealTextLayer();
    const dom = domWithAppCss(layer);
    const doc = dom.window.document;
    const cs = (el) => dom.window.getComputedStyle(el);

    const marked = doc.querySelector('.textLayer > .markedContent');
    assert.strictEqual(cs(marked).display, 'contents', 'markedContent display:contents olmalı');

    const inner = marked.querySelector('span');
    assert.strictEqual(cs(inner).position, 'absolute', 'markedContent içindeki metin span\'ı mutlak konumlanmalı');
    assert.strictEqual(cs(inner).cursor, 'text', 'metin üzerinde imleç text olmalı');
    assert.strictEqual(cs(inner).color, 'rgba(0, 0, 0, 0)', 'metin saydam ama seçilebilir olmalı');

    const plain = doc.querySelector('.textLayer > span:not(.markedContent)');
    assert.strictEqual(cs(plain).position, 'absolute', 'etiketsiz satır da mutlak konumlanmalı');
});

test('vurgu span\'ları markedContent içinde de statik kalıyor', async () => {
    const layer = await renderRealTextLayer();
    const dom = domWithAppCss(layer);
    const doc = dom.window.document;
    const cs = (el) => dom.window.getComputedStyle(el);

    const inner = doc.querySelector('.textLayer .markedContent span:not(.markedContent)');
    const hl = doc.createElement('span');
    hl.className = 'user-highlight color-yellow';
    hl.textContent = 'dünya';
    inner.appendChild(hl);
    assert.strictEqual(cs(hl).position, 'static', 'kullanıcı vurgusu static kalmalı');
    assert.strictEqual(cs(hl).backgroundColor, 'rgb(255, 235, 59)', 'vurgu rengi korunmalı');

    const sh = doc.createElement('span');
    sh.className = 'search-highlight';
    sh.textContent = 'Merhaba';
    inner.appendChild(sh);
    assert.strictEqual(cs(sh).position, 'static', 'arama vurgusu static kalmalı');
});

test('seçimde çift metin örtüşmesini önlemek için ::selection rengi şeffaf', () => {
    const css = fs.readFileSync(CSS_PATH, 'utf8');
    assert.match(css, /\.textLayer ::selection \{[^}]*color:\s*transparent\s*!important/, 'seçim rengi transparent olmalı');
});


test('döndürülmüş sayfada textLayer data-main-rotation taşıyor', async () => {
    const layer = await renderRealTextLayer(90);
    assert.strictEqual(layer.getAttribute('data-main-rotation'), '90', '90° için data-main-rotation olmalı');
    const dom = domWithAppCss(layer);
    const cs = dom.window.getComputedStyle(dom.window.document.querySelector('.textLayer'));
    assert.ok(String(cs.transform).includes('matrix') || cs.transform !== 'none', 'katman döndürülmüş olmalı');
});
