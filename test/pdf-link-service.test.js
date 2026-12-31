// pdf-link-service: LinkService sözleşmesi (saf birim) + AnnotationLayer entegrasyonu
// (jsdom + gerçek pdf.js 6.x) + cmaps/CJK çıkarımı.
// Gerekçe: pdf.js AnnotationLayer, linkService'in metodlarını koşulsuz çağırır; eksik
// metod katmanı SESSİZCE öldürür (uygulamanın console.warn catch'i yutar). Bu sözleşme
// 2026-12-31'de bulundu (pdf.js 6.x kapsama çalışması; böcek 5.7'den beri mevcuttu).
// Entegrasyon testi aynı zamanda sözleşme bekçisidir: pdf.js yeni metod isterse kırmızıya
// düşer, uygulamada sessiz ölüm beklemez.
const assert = require('assert');
const test = require('node:test');
const path = require('path');
const { createPdfLinkService } = require('../src/shared/pdf-link-service.js');
const { buildLinkPdf, buildCjkPdf } = require('./pdf-fixtures.js');

const PDF_PATH = path.join(__dirname, '..', 'libs', 'pdf.mjs');
const CMAPS_DIR = path.join(__dirname, '..', 'libs', 'cmaps') + path.sep;
const FONTS_DIR = path.join(__dirname, '..', 'libs', 'standard_fonts') + path.sep;

// ---------- Saf sözleşme ----------

test('getDestinationHash: #dest= öneki + JSON gidiş-dönüş; bozuk girdi → #', () => {
    const svc = createPdfLinkService();
    const dest = [{ num: 5, gen: 0 }, { name: 'Fit' }];
    const hash = svc.getDestinationHash(dest);
    assert.ok(hash.startsWith('#dest='), 'hash #dest= ile başlamalı');
    assert.deepStrictEqual(JSON.parse(decodeURIComponent(hash.slice('#dest='.length))), dest);
    assert.strictEqual(svc.getDestinationHash(null), '#dest=null');
    const circular = {};
    circular.self = circular;
    assert.strictEqual(svc.getDestinationHash(circular), '#', 'JSON throwable girdi → #');
});

test('openExternal kapısı: http/https geçer, diğer şemalar reddedilir', () => {
    const opened = [];
    const warns = [];
    const svc = createPdfLinkService({
        openExternalUrl: (u) => opened.push(u),
        warn: (...a) => warns.push(a.join(' ')),
    });
    svc.openExternal('https://example.com/x?q=1');
    svc.openExternal('http://example.com');
    svc.openExternal('javascript:alert(1)');
    svc.openExternal('file:///etc/passwd');
    svc.openExternal('data:text/html,x');
    svc.openExternal('not a url');
    assert.deepStrictEqual(opened, ['https://example.com/x?q=1', 'http://example.com/'],
        'yalnız http/https dışa açılmalı');
    assert.ok(warns.length >= 4, 'reddedilen girdiler warnlemeli');
});

test('addLinkAttributes: href set edilir; tık preventDefault + openExternal; newWindow → target', () => {
    const opened = [];
    const svc = createPdfLinkService({ openExternalUrl: (u) => opened.push(u), warn: () => {} });
    const link = {
        href: '', target: '', listeners: {},
        addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); },
    };
    svc.addLinkAttributes(link, 'https://example.com/page', false);
    assert.strictEqual(link.href, 'https://example.com/page');
    let prevented = false;
    link.listeners.click[0]({ preventDefault: () => { prevented = true; } });
    assert.ok(prevented, 'tık uygulama içi gezinmeyi önlemeli');
    assert.deepStrictEqual(opened, ['https://example.com/page']);

    const link2 = { href: '', target: '', addEventListener() {} };
    svc.addLinkAttributes(link2, 'https://x.com', true);
    assert.strictEqual(link2.target, '_blank', 'newWindow → target=_blank');
});

test('addLinkAttributes tık güvenliği: javascript:/file: URL dışa açılmaz', () => {
    const opened = [];
    const svc = createPdfLinkService({ openExternalUrl: (u) => opened.push(u), warn: () => {} });
    const link = { href: '', addEventListener(t, fn) { this._c = fn; } };
    svc.addLinkAttributes(link, 'javascript:alert(1)', false);
    link._c({ preventDefault() {} });
    svc.addLinkAttributes(link, 'file:///etc/passwd', false);
    link._c({ preventDefault() {} });
    assert.deepStrictEqual(opened, [], 'tehlikeli şemalar dışa açılmamalı');
});

test('getAnchorUrl + executeNamedAction eşlemesi; bilinmeyen → warn, gezinmez', () => {
    const warns = [];
    const pages = [];
    const svc = createPdfLinkService({
        goToPage: (n) => pages.push(n),
        getCurrentPage: () => 2,
        getTotalPages: () => 5,
        warn: (...a) => warns.push(a.join(' ')),
    });
    assert.strictEqual(svc.getAnchorUrl('abc'), '#abc');
    assert.strictEqual(svc.getAnchorUrl(undefined), '#');
    svc.executeNamedAction('GoToNextPage');
    svc.executeNamedAction('GoToPrevPage');
    svc.executeNamedAction('GoToFirstPage');
    svc.executeNamedAction('GoToLastPage');
    assert.deepStrictEqual(pages, [3, 1, 1, 5]);
    svc.executeNamedAction('SomethingElse');
    assert.ok(warns.some((w) => w.includes('SomethingElse')), 'bilinmeyen aksiyon warnlemeli');
    assert.strictEqual(pages.length, 4, 'bilinmeyen aksiyon gezindirmemeli');
});

test('executeNamedAction sınırları: sonda Next taşmaz; total bilinmiyorsa normal ilerler', () => {
    const pages = [];
    createPdfLinkService({ goToPage: (n) => pages.push(n), getCurrentPage: () => 5, getTotalPages: () => 5 })
        .executeNamedAction('GoToNextPage');
    assert.deepStrictEqual(pages, [5], '5/5 → son sayfada kal');
    const pages2 = [];
    createPdfLinkService({ goToPage: (n) => pages2.push(n), getCurrentPage: () => 3, getTotalPages: () => 0 })
        .executeNamedAction('GoToNextPage');
    assert.deepStrictEqual(pages2, [4], 'total bilinmiyorsa cur+1');
});

test('goToDestination: ref → index+1; null hedef no-op; red fırlatmaz', async () => {
    const pages = [];
    const svc = createPdfLinkService({
        pageIndex: (ref) => Promise.resolve(ref && ref.num === 5 ? 4 : -1),
        goToPage: (n) => pages.push(n),
    });
    svc.goToDestination([{ num: 5, gen: 0 }, { name: 'Fit' }]);
    await new Promise((r) => setTimeout(r, 20));
    assert.deepStrictEqual(pages, [5], 'indeks 4 → sayfa 5');
    svc.goToDestination(null);
    svc.goToDestination(undefined);
    const svcBad = createPdfLinkService({
        pageIndex: () => Promise.reject(new Error('x')),
        goToPage: (n) => pages.push(n),
    });
    assert.doesNotThrow(() => svcBad.goToDestination([{ num: 1, gen: 0 }]));
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(pages.length, 1, 'reddedilen pageIndex gezindirmemeli');
});

// ---------- cmaps/CJK (gerçek pdf.js, Node yolu) ----------

test('cmaps yolu: UniCNS-UCS2-H fixture → "中文" çıkarımı (cmaps olmadan çıkmaz)', async () => {
    const pdfjs = await import(PDF_PATH);
    const bytes = await buildCjkPdf();
    const doc = await pdfjs.getDocument({
        data: new Uint8Array(bytes),
        cMapUrl: CMAPS_DIR,
        cMapPacked: true,
        standardFontDataUrl: FONTS_DIR,
        useSystemFonts: true,
    }).promise;
    const page = await doc.getPage(1);
    const tc = await page.getTextContent();
    const text = tc.items.map((i) => i.str).join('');
    assert.strictEqual(text, '中文', `cmaps yolu çıkarımı: "${text}"`);

    // Negatif kontrol: cMapUrl yok → CMap çözülemez → metin çıkmaz (çıkarımın
    // cmaps zincirinden geldiğini kanıtlar).
    const doc2 = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
    const tc2 = await (await doc2.getPage(1)).getTextContent();
    const text2 = tc2.items.map((i) => i.str).join('');
    assert.ok(!text2.includes('中'), `cmaps olmadan metin çıkmamalı: "${text2}"`);
});

test('link fixture yapısı: iç dest + harici URI + named action (getAnnotations)', async () => {
    const pdfjs = await import(PDF_PATH);
    const bytes = await buildLinkPdf();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
    const page = await doc.getPage(1);
    const anns = await page.getAnnotations({ intent: 'display' });
    assert.strictEqual(anns.length, 3, 'fixture 3 link annotation taşımalı');
    const byUrl = anns.find((a) => a.url);
    assert.ok(byUrl && byUrl.url === 'https://example.com/page', 'harici URI annotation');
    const byDest = anns.find((a) => Array.isArray(a.dest));
    assert.ok(byDest, 'iç dest annotation');
    const byAction = anns.find((a) => a.action);
    assert.ok(byAction && byAction.action === 'GoToNextPage', 'named action ad dizesi');
});

// ---------- AnnotationLayer entegrasyonu (jsdom + gerçek pdf.js) ----------

async function jsdomHarness() {
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
    const win = dom.window;
    globalThis.window = win;
    globalThis.document = win.document;
    for (const k of ['HTMLElement', 'Element', 'Node', 'CustomEvent', 'Event', 'MouseEvent', 'HTMLCanvasElement', 'getComputedStyle', 'DOMParser']) {
        globalThis[k] = win[k];
    }
    class DOMMatrixPoly {
        constructor(init) {
            const v = typeof init === 'string'
                ? init.replace(/matrix\(|\)/g, '').split(',').map(Number)
                : [(init && init.a) ?? 1, (init && init.b) ?? 0, (init && init.c) ?? 0,
                   (init && init.d) ?? 1, (init && init.e) ?? 0, (init && init.f) ?? 0];
            [this.a, this.b, this.c, this.d, this.e, this.f] = v;
        }
        multiply() { return new DOMMatrixPoly(); }
        scale() { return this; }
        translate() { return this; }
        inverse() { return this; }
        transformPoint(p) { return { x: p.x, y: p.y }; }
    }
    globalThis.DOMMatrix = DOMMatrixPoly;
    win.DOMMatrix = DOMMatrixPoly;
    const pdfjs = await import(PDF_PATH);
    return { win, pdfjs };
}

test('AnnotationLayer: SharedPdfLinkService ile link PDF render olur (sessiz ölüm bitti)', async () => {
    const { win, pdfjs } = await jsdomHarness();
    const bytes = await buildLinkPdf();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
    const page = await doc.getPage(1);
    const viewport = page.getViewport({ scale: 1 });
    const annotations = await page.getAnnotations({ intent: 'display' });

    const navigated = [];
    const external = [];
    const svc = createPdfLinkService({
        pageIndex: (ref) => doc.getPageIndex(ref),
        goToPage: (n) => navigated.push(n),
        openExternalUrl: (u) => external.push(u),
        warn: () => {},
    });

    const div = win.document.createElement('div');
    win.document.body.appendChild(div);
    const layer = new pdfjs.AnnotationLayer({
        div, page, viewport, linkService: svc, annotationStorage: doc.annotationStorage,
    });
    await layer.render({ annotations, linkService: svc, renderForms: true });

    const anchors = div.querySelectorAll('a');
    assert.ok(anchors.length >= 3, `en az 3 anchor beklenir, gelen: ${anchors.length}`);
    const internal = div.querySelector('a[href^="#dest="]');
    const externalAnchor = div.querySelector('a[href="https://example.com/page"]');
    assert.ok(internal, 'iç link anchor (href=#dest=…) bulunmalı');
    assert.ok(externalAnchor, 'harici link anchor bulunmalı');

    // İç link tıklaması → goToDestination → pageIndex → goToPage(2)
    internal.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 50));
    assert.deepStrictEqual(navigated, [2], 'iç link tıklaması sayfa 2\'ye gitmeli');

    // Harici link tıklaması → preventDefault + openExternal (sistem tarayıcısı yolu)
    externalAnchor.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.deepStrictEqual(external, ['https://example.com/page'], 'harici tık openExternal\'a düşmeli');
});