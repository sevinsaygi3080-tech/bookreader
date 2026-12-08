const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SharedReadingProgress = require('../src/shared/reading-progress.js');

const ROOT = path.join(__dirname, '..');
const SCRIPT = fs.readFileSync(path.join(ROOT, 'src/renderer/script.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'src/renderer/style.css'), 'utf8');

test('clampPercent sınırları yuvarlar ve geçersizleri 0 yapar', () => {
    assert.strictEqual(SharedReadingProgress.clampPercent(-5), 0);
    assert.strictEqual(SharedReadingProgress.clampPercent(150), 100);
    assert.strictEqual(SharedReadingProgress.clampPercent(42.6), 43);
    assert.strictEqual(SharedReadingProgress.clampPercent(NaN), 0);
    assert.strictEqual(SharedReadingProgress.clampPercent(undefined), 0);
    assert.strictEqual(SharedReadingProgress.clampPercent('33'), 33);
});

test('PDF konumundan yüzde hesaplanır', () => {
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ page: 5, totalPages: 10 }, 10), 50);
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ page: 1 }, 200), 1); // %0.5 -> yuvarlama ile 1
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ page: 3, totalPages: 4 }), 75);
});

test('EPUB yüzdesi (0..1) normalize edilir; >1 already-yüzde sayılır', () => {
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ percentage: 0.42 }), 42);
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ percentage: 0.999 }), 100);
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ percentage: 55 }), 55);
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ percentage: 0 }), 0);
});

test('geçersiz konumlar 0 döner', () => {
    assert.strictEqual(SharedReadingProgress.percentFromPosition(null), 0);
    assert.strictEqual(SharedReadingProgress.percentFromPosition({}), 0);
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ page: 5, totalPages: 0 }, 0), 0);
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ page: -2, totalPages: 10 }), 0);
});

test('yüzde öncelikli kullanılır (hem page hem percentage varsa)', () => {
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ page: 1, totalPages: 100, percentage: 0.8 }), 80);
});

test('describe Türkçe metin üretir', () => {
    assert.strictEqual(SharedReadingProgress.describe(0), 'Okuma henüz başlamadı');
    assert.strictEqual(SharedReadingProgress.describe(42), '%42 okundu');
    assert.strictEqual(SharedReadingProgress.describe(100), 'Kitap tamamlandı');
    assert.strictEqual(SharedReadingProgress.describe(250), 'Kitap tamamlandı');
});

test('markerPercents: çözücü ile { percent, color } üretir, sıralar ve yinelenmezleri atar', () => {
    const marks = SharedReadingProgress.markerPercents([
        { page: 7, color: '#ff0000' },
        { page: 3 },
        { page: 7, color: '#00ff00' }, // aynı yüzde -> atlanır (ilk kalır)
        { page: 12, color: '#0000ff' },
    ], (h) => (Number(h.page) / 20) * 100);
    assert.deepStrictEqual(marks, [
        { percent: 15, color: null },
        { percent: 35, color: '#ff0000' },
        { percent: 60, color: '#0000ff' },
    ]);
});

test('markerPercents: sınırları kırpar, çözülemeyenleri ve bozuk girdiyi atlar', () => {
    const marks = SharedReadingProgress.markerPercents([
        { cfi: 'a', color: '#fff' },
        { cfi: 'b' },
        null,
        {},
    ], (h) => {
        if (h?.cfi === 'a') return 250;   // -> 100
        if (h?.cfi === 'b') return NaN;   // atla
        return -5;                         // -> 0
    });
    assert.deepStrictEqual(marks, [
        { percent: 0, color: null },
        { percent: 100, color: '#fff' },
    ]);
    // bozuk girdiler güvenli
    assert.deepStrictEqual(SharedReadingProgress.markerPercents(null, () => 50), []);
    assert.deepStrictEqual(SharedReadingProgress.markerPercents([], null), []);
    assert.deepStrictEqual(SharedReadingProgress.markerPercents([{ page: 1 }]), []);
    assert.deepStrictEqual(SharedReadingProgress.markerPercents([{ page: 1 }], () => 'abc'), []);
    // ondalıklı yüzdeler 0.1 hassasiyetle yuvarlanır
    assert.deepStrictEqual(
        SharedReadingProgress.markerPercents([{ x: 1 }], () => 33.333),
        [{ percent: 33.3, color: null }],
    );
});

test('davranış: gerçek updateProgressMarkers gövdesi fake DOM ile işaretleri basar', () => {
    const m = SCRIPT.match(/function updateProgressMarkers\(marks\) \{[\s\S]*?\n\}/);
    assert.ok(m, 'updateProgressMarkers kaynakta bulunamadı');

    function makeWrap() {
        const markers = [];
        return {
            _markers: markers,
            querySelectorAll(sel) {
                if (sel !== '.progress-marker') return [];
                const list = markers.slice();
                markers.length = 0;
                list.forEach(el => el.remove());
                return list;
            },
            appendChild(el) { markers.push(el); },
        };
    }
    const wrap = makeWrap();
    const created = [];
    const ctx = {
        document: {
            getElementById: (id) => (id === 'reading-progress' ? wrap : null),
            createElement: () => {
                const el = {
                    className: '',
                    title: '',
                    style: {
                        _p: {},
                        left: '',
                        setProperty(k, v) { this._p[k] = v; },
                    },
                    remove() {},
                };
                created.push(el);
                return el;
            },
        },
        window: { SharedReadingProgress },
    };
    vm.runInNewContext(m[0], ctx);
    vm.runInNewContext('updateProgressMarkers([{ percent: 25, color: "#ff0000" }, { percent: 80 }, { percent: NaN }, null])', ctx);
    assert.equal(wrap._markers.length, 2, 'geçersiz işaretler atlanmalı');
    assert.equal(wrap._markers[0].className, 'progress-marker');
    assert.equal(wrap._markers[0].style.left, '25%');
    assert.equal(wrap._markers[0].style._p['--pm'], '#ff0000');
    assert.equal(wrap._markers[0].title, '%25');
    assert.equal(wrap._markers[1].style.left, '80%');
    assert.equal(wrap._markers[1].style._p['--pm'], undefined, 'renksiz işaret varsayılan rengi kullanır');
    // ikinci çağrı eski işaretleri temizler
    vm.runInNewContext('updateProgressMarkers([{ percent: 50 }])', ctx);
    assert.equal(wrap._markers.length, 1);
    assert.equal(wrap._markers[0].style.left, '50%');
    // işaret listesi dizi değilse temizler ama hata fırlatmaz
    vm.runInNewContext('updateProgressMarkers(null)', ctx);
    assert.equal(wrap._markers.length, 0);
    // sarmalayıcı yoksa hata fırlatmaz
    const ctx2 = { document: { getElementById: () => null, createElement: ctx.document.createElement }, window: { SharedReadingProgress } };
    vm.runInNewContext(m[0], ctx2);
    vm.runInNewContext('updateProgressMarkers([{ percent: 10 }])', ctx2);
});

test('kablo: ilerleme çubuğu vurgu işaretleri bağlı', () => {
    assert.ok(SCRIPT.includes('function updateProgressMarkers(marks)'), 'modül fonksiyonu yok');
    assert.ok(SCRIPT.includes("wrap.querySelectorAll('.progress-marker')"), 'işaret temizleme yok');
    assert.ok(SCRIPT.includes("el.className = 'progress-marker'"), 'işaret oluşturma yok');
    assert.ok(SCRIPT.includes('el.style.setProperty(\'--pm\', String(m.color))'), 'işaret rengi yok');
    assert.ok(SCRIPT.includes('SharedReadingProgress.markerPercents'), 'markerPercents çağrısı yok');
    // PDF: save/load + getProgressMarks
    assert.ok(SCRIPT.includes('updateProgressMarkers(this.getProgressMarks())'), 'PDF save/load çağrısı yok');
    assert.ok(SCRIPT.includes('getProgressMarks()'), 'PDF getProgressMarks metodu yok');
    // EPUB: apply/silme + public progressMarks
    assert.ok(SCRIPT.includes('updateProgressMarkers(this.progressMarks())'), 'EPUB apply/silme çağrısı yok');
    assert.ok(SCRIPT.includes('progressMarks()'), 'EPUB progressMarks metodu yok');
    assert.ok(SCRIPT.includes('loc.percentageFromCfi(h.cfi)'), 'EPUB CFI->yüzde çözücü yok');
    // locations üretildikten sonra işaretler güncellenir
    assert.ok(SCRIPT.includes('updateProgressMarkers(this.progressMarks());\n            // Update page indicator'), 'locations sonrası çağrı yok');
    // kitap açılışı (hem PDF hem EPUB)
    assert.ok(SCRIPT.includes('updateProgressMarkers(EpubViewer.instance?.progressMarks?.() || [])'), 'açılış EPUB çağrısı yok');
    assert.ok(SCRIPT.includes('updateProgressMarkers(this.#pdfViewer?.getProgressMarks?.() || [])'), 'açılış PDF çağrısı yok');
    // stil
    assert.ok(CSS.includes('#reading-progress .progress-marker'), 'işaret stili yok');
    assert.ok(CSS.includes('var(--pm, var(--color-accent))'), 'işaret renk değişkeni yok');
});
