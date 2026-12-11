// SharedDeepLink: epubviewer://open/<bookId>?page=&cfi=&highlight= ayrıştırma + üretim (davranış testleri, #8/#13)
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const D = require('../src/shared/deep-link.js');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/index.html'), 'utf8');
const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/script.js'), 'utf8');
const EPUBVIEWER = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/epub-viewer.js'), 'utf8');
const PDFVIEWER = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/pdf-viewer.js'), 'utf8');
const BOOTSTRAP = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/bootstrap.js'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/app.js'), 'utf8');
const MAIN = fs.readFileSync(path.join(__dirname, '..', 'src/main/main.js'), 'utf8');
const ESLINT = fs.readFileSync(path.join(__dirname, '..', 'eslint.config.mjs'), 'utf8');

test('deep-link: parse — geçerli bağlantılar', () => {
    assert.deepStrictEqual(D.parse('epubviewer://open/abc123'), { bookId: 'abc123', page: null, cfi: null, highlight: null });
    assert.deepStrictEqual(D.parse('epubviewer://open/abc123?page=42'), { bookId: 'abc123', page: 42, cfi: null, highlight: null });
    assert.deepStrictEqual(D.parse('epubviewer://open/abc123?cfi=epubcfi(/6/4!/2)'), { bookId: 'abc123', page: null, cfi: 'epubcfi(/6/4!/2)', highlight: null });
    const both = D.parse('epubviewer://open/b1?page=7&cfi=epubcfi(/6/2)');
    assert.strictEqual(both.bookId, 'b1');
    assert.strictEqual(both.page, 7);
    assert.strictEqual(both.cfi, 'epubcfi(/6/2)');
    assert.strictEqual(both.highlight, null);
    // #13: highlight parametresi (PDF vurgu grup kimliği) ayrıştırılır
    const hl = D.parse('epubviewer://open/b1?page=7&highlight=h-legacy-7-0');
    assert.strictEqual(hl.bookId, 'b1');
    assert.strictEqual(hl.page, 7);
    assert.strictEqual(hl.highlight, 'h-legacy-7-0');
    assert.strictEqual(D.parse('epubviewer://open/b1?highlight=a%2Fb').highlight, 'a/b'); // encoded decode
    // bookId URL-encoded olabilir
    assert.strictEqual(D.parse('epubviewer://open/my%20book%20id').bookId, 'my book id');
    // sayısal olmayan page -> null (NaN değil)
    assert.strictEqual(D.parse('epubviewer://open/abc?page=xyz').page, null);
    assert.strictEqual(D.parse('epubviewer://open/abc?page=0').page, 0); // '0' geçerli bir Number
});

test('deep-link: parse — geçersizler null döner', () => {
    assert.strictEqual(D.parse(''), null);
    assert.strictEqual(D.parse(null), null);
    assert.strictEqual(D.parse(undefined), null);
    assert.strictEqual(D.parse('https://example.com/open/x'), null); // yanlış protokol
    assert.strictEqual(D.parse('epubviewer://'), null);
    assert.strictEqual(D.parse('epubviewer://close/abc'), null); // bilinmeyen eylem
    assert.strictEqual(D.parse('epubviewer://open/'), null); // bookId yok
    assert.strictEqual(D.parse('epubviewer://open'), null);
    assert.strictEqual(D.parse('bozuk url ::'), null);
});

test('deep-link: build — üretim ve parse ile gidiş-dönüş (round-trip)', () => {
    assert.strictEqual(D.build('abc123'), 'epubviewer://open/abc123');
    assert.strictEqual(D.build('abc123', { page: 42 }), 'epubviewer://open/abc123?page=42');
    // cfi URLSearchParams ile encode edilir; birebir metin değil, round-trip önemli (aşağıda)
    const cfiLink = D.build('abc123', { cfi: 'epubcfi(/6/4!/2)' });
    assert.ok(cfiLink.startsWith('epubviewer://open/abc123?cfi='));
    assert.strictEqual(D.parse(cfiLink).cfi, 'epubcfi(/6/4!/2)');
    // round-trip: build -> parse aynı değerleri verir
    for (const [id, pos] of [
        ['abc123', {}],
        ['abc123', { page: 42 }],
        ['abc123', { cfi: 'epubcfi(/6/4!/2)' }],
        ['my book id', { page: 3, cfi: 'epubcfi(/6/2)' }],
        ['abc123', { page: 9, highlight: 'h-legacy-9-2' }], // #13: vurgu hedefli link round-trip
        ['abc123', { cfi: 'epubcfi(/6/8!/2)', highlight: 'epubcfi(/6/8!/2)' }], // EPUB paritesi: konum + vurgu CFI
        ['abc123', { highlight: 'g-1 a/b' }],
    ]) {
        const link = D.build(id, pos);
        assert.ok(link.startsWith('epubviewer://open/'));
        const back = D.parse(link);
        assert.strictEqual(back.bookId, id);
        assert.strictEqual(back.page, pos.page ? Number(pos.page) : null);
        assert.strictEqual(back.cfi, pos.cfi || null);
        assert.strictEqual(back.highlight, pos.highlight || null);
    }
    // #13: build ile üretilen vurgu bağlantısı birebir beklenen biçimde
    assert.strictEqual(D.build('b7', { page: 5, highlight: 'h-legacy-5-0' }), 'epubviewer://open/b7?page=5&highlight=h-legacy-5-0');
    // boş id -> null
    assert.strictEqual(D.build(''), null);
    assert.strictEqual(D.build(null), null);
    assert.strictEqual(D.build(undefined), null);
    // boş pos -> parametresiz link
    assert.strictEqual(D.build('x', {}), 'epubviewer://open/x');
    assert.strictEqual(D.build('x', { page: 0, cfi: '' }), 'epubviewer://open/x');
});

test('deep-link: isDeepLinkUrl', () => {
    assert.ok(D.isDeepLinkUrl('epubviewer://open/abc'));
    assert.ok(!D.isDeepLinkUrl('https://x.com'));
    assert.ok(!D.isDeepLinkUrl(''));
    assert.ok(!D.isDeepLinkUrl(null));
});

test("deep-link: kablo — #8 refactor sonrası kablo kontrolleri", () => {
    assert.ok(HTML.includes('../shared/deep-link.js'), 'index.html script etiketi yok');
    assert.ok(ESLINT.includes("SharedDeepLink: 'readonly'"), 'eslint global yok');
    // main süreç paylaşılan modülü kullanıyor (yerel parseDeepLink gövdesi kalkmış olmalı)
    assert.ok(MAIN.includes("require('../shared/deep-link.js')"), 'main require yok');
    assert.ok(!MAIN.includes('function parseDeepLink(url) {'), 'main.js içinde gömülü parse kalmış');
    assert.ok(MAIN.includes('parseSharedDeepLink(url)'), 'main parse shared çağrısı yok');
    assert.ok(MAIN.includes('isSharedDeepLinkUrl('), "argv/open-url filtresi shared modüle bağlı değil");
    // renderer link üretimi shared build'e bağlı
    assert.ok(APP.includes('SharedDeepLink.build('), 'currentDeepLink shared build kullanmıyor');
    assert.ok(!SCRIPT.includes('epubviewer://open/${encodeURIComponent'), 'renderer içinde gömülü link üretimi kalmış');
});

test('deep-link #13: vurgu hedefi kablosu — menü, açılış, yanıp sönme', () => {
    // menüde "Bağlantıyı kopyala" maddesi ve paylaşılan parametreler
    assert.ok(PDFVIEWER.includes("makeItem('Bağlantıyı kopyala'"), 'vurgu menüsünde bağlantı maddesi yok');
    assert.ok(PDFVIEWER.includes('highlight: groupId'), 'menü bağlantısı highlight parametresini içermiyor');
    // açılış: link.highlight hedef nesnesine aktarılıyor ve PDF'de focusHighlight çağrılıyor
    assert.ok(BOOTSTRAP.includes('target.highlight = String(link.highlight)'), 'renderer link.highlight hedefe aktarılmıyor');
    // Hedef planı SharedOpenFlow'ta; yürütme adım türleriyle PdfViewer/EpubViewer'a iletilir
    assert.ok(APP.includes('focusHighlight?.(step.groupId)'), 'vurgu hedefi PdfViewer tarafına iletilmiyor');
    assert.ok(APP.includes('focusHighlight?.(step.cfi)'), 'vurgu hedefi EpubViewer tarafına iletilmiyor');
    // PdfViewer.focusHighlight: sayfa + span flash mekanizması
    assert.ok(PDFVIEWER.includes('focusHighlight(groupId)'), 'PdfViewer.focusHighlight yok');
    assert.ok(PDFVIEWER.includes("[data-group=\"${groupId}\"]"), 'flash için grup seçici yok');
    // stil: flash animasyonu tanımlı
    const CSS = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'style.css'), 'utf8');
    assert.ok(CSS.includes('user-highlight-flash'), 'flash keyframes yok');
    assert.ok(CSS.includes('.user-highlight.flash'), 'flash sınıfı yok');
});

test('davranış: EpubViewer.focusHighlight gövdesi fake iframe DOM ile vurguyu yanıp söndürür', () => {
    const vm = require('vm');
    const m = EPUBVIEWER.match(/    focusHighlight\(cfi\) \{[\s\S]*?\n    \}/);
    assert.ok(m, 'EpubViewer.focusHighlight kaynakta bulunamadı');
    const body = m[0]
        .replaceAll('this.#state', 'state')
        .replaceAll('this.#epubBookId', 'epubBookId')
        .replace('    focusHighlight(cfi) {', '')
        .replace(/\n    \}$/, '');

    const timers = [];
    const classes = new Set();
    const span = {
        classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) },
        scrollIntoView(opts) { this._scrollOpts = opts; },
    };
    const styleEls = [];
    const doc = {
        querySelector: (sel) => (sel.includes('data-cfi') ? span : null),
        getElementById: () => null,
        createElement: () => { const s = { id: '', textContent: '' }; styleEls.push(s); return s; },
        head: { appendChild() {} },
    };
    const ctx = {
        state: { book: { key: () => 'k1' }, rendition: { getContents: () => [{ document: doc }] } },
        epubBookId: 'epub-1',
        Storage: {},
        window: { SharedEpubHighlights: { load: () => ({ list: [{ cfi: 'epubcfi(/6/8!/2)' }] }) } },
        setTimeout: (fn, ms) => { timers.push([fn, ms]); return timers.length; },
        clearTimeout: () => {},
    };
    vm.runInNewContext(`function run(cfi) {\n${body}\n}`, ctx);
    const found = vm.runInNewContext("run('epubcfi(/6/8!/2)')", ctx);
    assert.strictEqual(found, true);
    assert.ok(classes.has('flash'), "vurgu span'ine flash sınıfı eklenmedi");
    assert.strictEqual(span._scrollOpts?.block, 'center');
    assert.strictEqual(span._scrollOpts?.behavior, 'smooth');
    assert.strictEqual(styleEls.length, 1, 'flash stili eklenmedi');
    assert.ok(styleEls[0].textContent.includes('@keyframes'), 'flash keyframes yok');
    assert.ok(timers.some(([, ms]) => ms === 2600), 'flash kaldırma zamanlayıcısı yok');
    classes.clear();
    const missing = vm.runInNewContext("run('epubcfi(/6/99!/2)')", ctx);
    assert.strictEqual(missing, false, 'bilinmeyen CFI false dönmeli');
    assert.strictEqual(classes.size, 0);
});
