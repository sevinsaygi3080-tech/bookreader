// SharedHighlightMap + minyatür vurgu haritası kablosu (saf testler + kaynak kablo kontrolleri).
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { buildPageMap } = require('../src/shared/highlight-map.js');

const ROOT = path.join(__dirname, '..');
const SCRIPT = fs.readFileSync(path.join(ROOT, 'src/renderer/script.js'), 'utf8');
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
    const m = SCRIPT.match(/    #updateThumbHighlights\(\) \{[\s\S]*?\n    \}/);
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

test('highlight-map kablosu — modül yükleniyor, rozet mekanizması bağlı', () => {
    assert.ok(HTML.includes('../shared/highlight-map.js'), 'index.html script etiketi yok');
    assert.ok(ESLINT.includes("SharedHighlightMap: 'readonly'"), 'eslint global yok');
    // PdfViewer rozet güncelleme metodu ve çağrı noktaları
    assert.ok(SCRIPT.includes('#updateThumbHighlights()'), 'rozet metodu yok');
    assert.ok(SCRIPT.includes('SharedHighlightMap.buildPageMap(this.#highlights)'), 'buildPageMap çağrısı yok');
    assert.ok(SCRIPT.includes("el.classList.toggle('has-highlight', !!entry)"), 'has-highlight sınıfı yok');
    assert.ok(SCRIPT.includes("el.dataset.count = String(entry.count)"), 'rozet sayısı yazılmıyor');
    assert.ok(SCRIPT.includes("el.style.setProperty('--hl', entry.color)"), 'rozet rengi yazılmıyor');
    // tüm mutation yolları kaplı: render, aç/kapat, save, load
    assert.ok(SCRIPT.includes('this.#updateThumbHighlights();\n        updateNotesTabBadge(this.#highlights.length);'), 'save başında çağrı yok');
    assert.ok(SCRIPT.includes('this.#renderNotesPanel();\n        this.#updateThumbHighlights();'), 'load sonunda çağrı yok');
    // stil: rozet
    assert.ok(CSS.includes('.pdf-thumb.has-highlight::after'), 'rozet stili yok');
    assert.ok(CSS.includes('content: attr(data-count)'), 'rozet sayısı stili yok');
    assert.ok(CSS.includes('background: var(--hl, #ffd54f)'), 'rozet rengi stili yok');
});
