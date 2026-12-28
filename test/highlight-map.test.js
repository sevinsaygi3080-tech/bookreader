// SharedHighlightMap + minyatür vurgu haritası kablosu (saf testler + kaynak kablo kontrolleri).
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { buildPageMap, spineIndexFromCfi, buildHrefMap } = require('../src/shared/highlight-map.js');

const ROOT = path.join(__dirname, '..');
const SCRIPT = ''; // eski script.js kaldırıldı; kaynak diğer dosyalarda
const PDFVIEWER = fs.readFileSync(path.join(ROOT, 'src/renderer/pdf-viewer.js'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'src/renderer/app.js'), 'utf8');
const EPUBVIEWER = fs.readFileSync(path.join(ROOT, 'src/renderer/epub-viewer.js'), 'utf8');
const EPUBNOTES = fs.readFileSync(path.join(ROOT, 'src/renderer/epub-notes.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'src/renderer/style.css'), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'src/renderer/index.html'), 'utf8');
const ESLINT = fs.readFileSync(path.join(ROOT, 'eslint.config.mjs'), 'utf8');

test('highlight-map: buildPageMap — sayfa bazlı sayaç ve renk', () => {
    const map = buildPageMap([
        { page: 3, color: '#ff0000' },
        { page: 3, color: '#00ff00' }, // ilk renk kazanır
        { page: 7, color: '#0000ff' },
        { page: 3 },                    // renksiz kayıt sayaç_only
    ]);
    assert.equal(map.size, 2);
    assert.deepStrictEqual(map.get(3), { count: 3, color: '#ff0000' });
    assert.deepStrictEqual(map.get(7), { count: 1, color: '#0000ff' });
});

test('highlight-map: buildPageMap — geçersizler atlanır, boş/bozuk girdi güvenli', () => {
    assert.equal(buildPageMap(null).size, 0);
    assert.equal(buildPageMap(undefined).size, 0);
    assert.equal(buildPageMap('bozuk').size, 0);
    assert.equal(buildPageMap([]).size, 0);
    const map = buildPageMap([
        null,
        {},
        { page: 'abc' },
        { page: 0 },
        { page: -2 },
        { page: 2.5 },
        { page: '5' }, // numeric string kabul edilir (Number('5')=5)
    ]);
    assert.equal(map.size, 1);
    assert.deepStrictEqual(map.get(5), { count: 1, color: null });
});

test('highlight-map davranış: gerçek #updateThumbHighlights gövdesi fake DOM ile rozetler', () => {
    // Sınıf metodunu kaynak metin olarak çıkar: this.#highlights -> run() parametresi, geri kalanı aynı.
    const m = PDFVIEWER.match(/    #updateThumbHighlights\(\) \{[\s\S]*?\n    \}/);
    assert.ok(m, '#updateThumbHighlights kaynakta bulunamadı');
    const body = m[0].replace('this.#highlights', 'highlights');

    function makeThumb(page) {
        const classes = new Set();
        const el = {
            dataset: { page: String(page) },
            classList: {
                toggle: (c, on) => { if (on) classes.add(c); else classes.delete(c); },
            },
            style: {
                _props: {},
                setProperty(k, v) { this._props[k] = v; },
                removeProperty(k) { delete this._props[k]; },
            },
            title: '',
        };
        el._classes = classes;
        return el;
    }
    const thumbs = [makeThumb(1), makeThumb(3), makeThumb(7)];
    const panel = {
        querySelectorAll: (sel) => (sel === '.pdf-thumb' ? thumbs : []),
    };
    const ctx = {
        document: { getElementById: (id) => (id === 'pdf-thumbs' ? panel : null) },
        window: { SharedHighlightMap: { buildPageMap } },
    };
    vm.runInNewContext(
        `function run(highlights) {\n${body.replace('    #updateThumbHighlights() {', '').replace(/\n    \}$/, '')}\n}`,
        ctx
    );
    const highlights = [
        { page: 3, color: '#ff0000' },
        { page: 3, color: '#00ff00' },
        { page: 7 },
    ];
    vm.runInNewContext('run(highlights)', Object.assign(ctx, { highlights }));
    assert.equal(thumbs[0]._classes.has('has-highlight'), false, 'sayfa 1 rozetlenmemeli');
    assert.equal(thumbs[0].dataset.count, undefined);
    assert.equal(thumbs[1]._classes.has('has-highlight'), true, 'sayfa 3 rozetlenmeli');
    assert.equal(thumbs[1].dataset.count, '2');
    assert.equal(thumbs[1].style._props['--hl'], '#ff0000', 'ilk vurgunun rengi');
    assert.equal(thumbs[1].title, 'Sayfa 3 — 2 vurgu');
    assert.equal(thumbs[2]._classes.has('has-highlight'), true, 'sayfa 7 rozetlenmeli');
    assert.equal(thumbs[2].dataset.count, '1');
    assert.equal(thumbs[2].style._props['--hl'], undefined, 'renksiz vurguda varsayılan renk');
    // Panel yoksa hata fırlatmaz
    const ctx2 = { document: { getElementById: () => null }, window: {} };
    vm.runInNewContext(`function run2(highlights) {\n${body.replace('    #updateThumbHighlights() {', '').replace(/\n    \}$/, '')}\n}`, ctx2);
    vm.runInNewContext('run2([])', ctx2);
});

test('highlight-map: spineIndexFromCfi — /6/N adımı spine dizinine çevrilir', () => {
    assert.equal(spineIndexFromCfi('epubcfi(/6/4!/4/2/1:0)'), 0);
    assert.equal(spineIndexFromCfi('epubcfi(/6/6!/4/2/1:0)'), 1);
    assert.equal(spineIndexFromCfi('epubcfi(/6/8!/2/1:0)'), 2);
    assert.equal(spineIndexFromCfi('epubcfi(/6/10!/2/1:0)'), 3);
    assert.equal(spineIndexFromCfi('epubcfi(/6/4)'), 0, '!/ sonrası eksik olabilir');
    assert.equal(spineIndexFromCfi('epubcfi(/6/5!/2/1:0)'), -1, 'tek sayı -> tam sayı dizin değil');
    assert.equal(spineIndexFromCfi('epubcfi(/6/2!/2/1:0)'), -1, 'negatif dizin geçersiz');
    assert.equal(spineIndexFromCfi('epubcfi(/4/2/1:0)'), -1, '/6 adımı yok');
    assert.equal(spineIndexFromCfi(''), -1);
    assert.equal(spineIndexFromCfi(null), -1);
    assert.equal(spineIndexFromCfi(undefined), -1);
    assert.equal(spineIndexFromCfi(42), -1);
});

test('highlight-map: buildHrefMap — CFI -> spine href -> { count, color }', () => {
    const hrefs = ['a.xhtml', 'b.xhtml', 'c.xhtml'];
    const map = buildHrefMap([
        { cfi: 'epubcfi(/6/4!/4/2/1:0)', color: '#ff0000' },
        { cfi: 'epubcfi(/6/4!/4/4/1:0)', color: '#00ff00' }, // ilk renk kazanır
        { cfi: 'epubcfi(/6/8!/2/1:0)' },
        { cfi: 'epubcfi(/6/99!/2/1:0)' }, // dizin dışı -> atla
        { cfi: 'bozuk' },
        null,
    ], hrefs);
    assert.equal(map.size, 2);
    assert.deepStrictEqual(map.get('a.xhtml'), { count: 2, color: '#ff0000' });
    assert.deepStrictEqual(map.get('c.xhtml'), { count: 1, color: null });
    assert.equal(map.get('b.xhtml'), undefined);
    // bozuk girdiler güvenli
    assert.equal(buildHrefMap(null, hrefs).size, 0);
    assert.equal(buildHrefMap([], null).size, 0);
    assert.equal(buildHrefMap([{ cfi: 'epubcfi(/6/4!/1:0)' }], []).size, 0, 'href dizisi boş');
});

test('highlight-map davranış: gerçek #updateTocHighlights gövdesi fake DOM ile EPUB TOC rozetleri', () => {
    const m = EPUBVIEWER.match(/    #updateTocHighlights\(\) \{[\s\S]*?\n    \}/);
    assert.ok(m, '#updateTocHighlights kaynakta bulunamadı');
    const body = m[0]
        .replaceAll('this.#state', 'state')
        .replaceAll('this.#epubBookId', 'epubBookId')
        .replace('    #updateTocHighlights() {', '')
        .replace(/\n    \}$/, '');

    function makeTocItem(href) {
        const classes = new Set();
        const el = {
            dataset: { href },
            _badge: null,
            classList: {
                add: (c) => classes.add(c),
                remove: (c) => classes.delete(c),
            },
            style: {
                _p: {},
                setProperty(k, v) { this._p[k] = v; },
                removeProperty(k) { delete this._p[k]; },
            },
            querySelector(sel) { return sel === '.toc-badge' ? this._badge : null; },
            appendChild(node) {
                node.remove = () => { this._badge = null; };
                this._badge = node;
            },
        };
        el._classes = classes;
        return el;
    }
    const items = [makeTocItem('a.xhtml'), makeTocItem('b.xhtml'), makeTocItem('c.xhtml')];
    const tocList = { querySelectorAll: (sel) => (sel === '.item[data-href]' ? items : []) };
    const store = {
        list: [
            { cfi: 'epubcfi(/6/4!/4/2/1:0)', color: '#ff0000' },
            { cfi: 'epubcfi(/6/4!/4/4/1:0)', color: '#00ff00' },
            { cfi: 'epubcfi(/6/8!/2/1:0)' },
        ],
    };
    const ctx = {
        document: {
            querySelector: (sel) => (sel === '.toc-list' ? tocList : null),
            createElement: () => ({ className: '', textContent: '', remove() {} }),
        },
        window: { SharedHighlightMap: { buildHrefMap } },
        SharedEpubHighlights: { load: () => ({ list: store.list, corrupt: false }) },
        Storage: {},
        state: { book: { key: () => 'k', spine: { spineItems: [{ href: 'a.xhtml' }, { href: 'b.xhtml' }, { href: 'c.xhtml' }] } } },
        epubBookId: 'book1',
    };
    vm.runInNewContext(`function run() {\n${body}\n}`, ctx);
    vm.runInNewContext('run()', ctx);
    assert.equal(items[0]._classes.has('has-highlight'), true, 'a.xhtml rozetlenmeli');
    assert.equal(items[0]._badge?.textContent, '2');
    assert.equal(items[0].style._p['--toc-hl'], '#ff0000', 'ilk vurgunun rengi');
    assert.equal(items[1]._classes.has('has-highlight'), false, 'b.xhtml rozetlenmemeli');
    assert.equal(items[1]._badge, null);
    assert.equal(items[2]._classes.has('has-highlight'), true);
    assert.equal(items[2]._badge?.textContent, '1');
    assert.equal(items[2].style._p['--toc-hl'], undefined, 'renksiz vurguda varsayılan renk');
    // Tüm vurgular silinince rozetler kalkar
    store.list = [];
    vm.runInNewContext('run()', ctx);
    assert.equal(items[0]._classes.has('has-highlight'), false);
    assert.equal(items[0]._badge, null, 'rozet kaldırılmalı');
    assert.equal(items[2]._badge, null);
    // toc-list yoksa hata fırlatmaz
    const ctx2 = Object.assign({}, ctx, { document: { querySelector: () => null, createElement: ctx.document.createElement } });
    vm.runInNewContext(`function run2() {\n${body}\n}`, ctx2);
    vm.runInNewContext('run2()', ctx2);
});

test('highlight-map kablosu — modül yükleniyor, rozet mekanizması bağlı', () => {
    assert.ok(HTML.includes('../shared/highlight-map.js'), 'index.html script etiketi yok');
    assert.ok(ESLINT.includes("SharedHighlightMap: 'readonly'"), 'eslint global yok');
    // PdfViewer rozet güncelleme metodu ve çağrı noktaları
    assert.ok(PDFVIEWER.includes('#updateThumbHighlights()'), 'rozet metodu yok');
    assert.ok(PDFVIEWER.includes('SharedHighlightMap.buildPageMap(this.#highlights)'), 'buildPageMap çağrısı yok');
    assert.ok(PDFVIEWER.includes("el.classList.toggle('has-highlight', !!entry)"), 'has-highlight sınıfı yok');
    assert.ok(PDFVIEWER.includes("el.dataset.count = String(entry.count)"), 'rozet sayısı yazılmıyor');
    assert.ok(PDFVIEWER.includes("el.style.setProperty('--hl', entry.color)"), 'rozet rengi yazılmıyor');
    // tüm mutation yolları kaplı: render, aç/kapat, save, load
    assert.ok(PDFVIEWER.includes('this.#updateThumbHighlights();\n        updateNotesTabBadge(this.#highlights.length);'), 'save başında çağrı yok');
    assert.ok(PDFVIEWER.includes('this.#renderNotesPanel();\n        this.#updateThumbHighlights();'), 'load sonunda çağrı yok');
    // stil: rozet
    assert.ok(CSS.includes('.pdf-thumb.has-highlight::after'), 'rozet stili yok');
    assert.ok(CSS.includes('content: attr(data-count)'), 'rozet sayısı stili yok');
    assert.ok(CSS.includes('background: var(--hl, #ffd54f)'), 'rozet rengi stili yok');
});

test('highlight-map kablosu — EPUB TOC rozetleri bağlı', () => {
    assert.ok(EPUBVIEWER.includes('#updateTocHighlights()'), 'TOC rozet metodu yok');
    assert.ok(EPUBVIEWER.includes('SharedHighlightMap.buildHrefMap(res.list, spineHrefs)'), 'buildHrefMap çağrısı yok');
    assert.ok(EPUBVIEWER.includes("tocList.querySelectorAll('.item[data-href]')"), 'TOC item seçimi yok');
    assert.ok(EPUBVIEWER.includes("el.classList.add('has-highlight')"), 'TOC has-highlight sınıfı yok');
    assert.ok(EPUBVIEWER.includes("badge.textContent = String(entry.count)"), 'TOC rozet sayısı yazılmıyor');
    // çağrı noktaları: nav yüklendiğinde, vurgu uygulandığında, vurgu silindiğinde
    assert.ok(EPUBVIEWER.includes('handleItems(Array.isArray(nav?.toc) ? nav.toc : [], 0);\n        this.#tocEntries = entries;'), 'onNavigationLoaded çağrısı yok');
    assert.ok(EPUBVIEWER.includes('updateNotesTabBadge(list.length);\n            this.#updateTocHighlights();'), 'applyEpubHighlights çağrısı yok');
    assert.ok(EPUBNOTES.includes('EpubViewer.instance?.refreshHighlights?.()'), 'silme sonrası vurgu/rozet yenilemesi yok');
    assert.ok(EPUBVIEWER.includes('refreshHighlights() { this.#applyEpubHighlights(); }'), 'refreshHighlights köprüsü yok');
    // stil: EPUB TOC rozeti
    assert.ok(CSS.includes('.toc-list .item .toc-badge'), 'TOC rozet stili yok');
    assert.ok(CSS.includes('.toc-list .item.has-highlight'), 'TOC has-highlight stili yok');
    assert.ok(CSS.includes('var(--toc-hl, var(--color-accent))'), 'TOC rozet renk değişkeni yok');
});
