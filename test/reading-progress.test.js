const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SharedReadingProgress = require('../src/shared/reading-progress.js');

const ROOT = path.join(__dirname, '..');
const SCRIPT = ''; // eski script.js kaldırıldı; kaynak diğer dosyalarda
const PROGRESS_UI = fs.readFileSync(path.join(ROOT, 'src/renderer/progress-ui.js'), 'utf8');
const EPUBVIEWER = fs.readFileSync(path.join(ROOT, 'src/renderer/epub-viewer.js'), 'utf8');
const PDFVIEWER = fs.readFileSync(path.join(ROOT, 'src/renderer/pdf-viewer.js'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'src/renderer/app.js'), 'utf8');
const READER = fs.readFileSync(path.join(ROOT, 'src/renderer/reader-status-controller.js'), 'utf8');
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

test('markerPercents: resolveTarget ile tıklama hedefi (page/cfi) işaretlere eklenir', () => {
    const marks = SharedReadingProgress.markerPercents([
        { page: 7, color: '#ff0000' },
        { cfi: 'epubcfi(/6/8!/2)', color: '#00ff00' },
        { page: -2 },
        { page: 3 },
    ], (h) => {
        if (h.page) return (h.page / 20) * 100;
        return 40;
    }, (h) => {
        if (h.cfi) return { cfi: h.cfi };
        return { page: h.page };
    });
    assert.deepStrictEqual(marks, [
        { percent: 0, color: null }, // page:-2 -> %0'a kırpılır, hedefi geçersiz sayılır
        { percent: 15, color: null, page: 3 },
        { percent: 35, color: '#ff0000', page: 7 },
        { percent: 40, color: '#00ff00', cfi: 'epubcfi(/6/8!/2)' },
    ]);
    // hedef çözücü yoksa işaretlerde hedef alanı olmaz (eski davranış)
    const plain = SharedReadingProgress.markerPercents([{ page: 5 }], () => 25);
    assert.deepStrictEqual(plain, [{ percent: 25, color: null }]);
});

test('nearestMarker: eşik içinde en yakın işareti bulur, dışında null döner', () => {
    const marks = [
        { percent: 10, page: 2 },
        { percent: 25, page: 5 },
        { percent: 80, cfi: 'epubcfi(/6/4!/2)' },
    ];
    assert.strictEqual(SharedReadingProgress.nearestMarker(marks, 24), marks[1]);
    assert.strictEqual(SharedReadingProgress.nearestMarker(marks, 25), marks[1]);
    assert.strictEqual(SharedReadingProgress.nearestMarker(marks, 27), marks[1]); // sınırda (delta=2)
    assert.strictEqual(SharedReadingProgress.nearestMarker(marks, 28), null); // eşik dışında
    assert.strictEqual(SharedReadingProgress.nearestMarker(marks, 81), marks[2]);
    assert.strictEqual(SharedReadingProgress.nearestMarker(marks, 81, 0.5), null, 'özel eşik');
    assert.strictEqual(SharedReadingProgress.nearestMarker([], 50), null);
    assert.strictEqual(SharedReadingProgress.nearestMarker(null, 50), null);
    assert.strictEqual(SharedReadingProgress.nearestMarker(marks, NaN), null);
    assert.strictEqual(SharedReadingProgress.nearestMarker([{ percent: 'x' }], 10), null);
});

test('chapterTicks: yüzdeye çevirir, sıralar, aynı yüzdeyi tekilleştirir, hedef taşır', () => {
    const entries = [
        { label: 'Üçüncü', href: 'c.xhtml' },
        { label: 'Birinci', href: 'a.xhtml' },
        { label: 'İkinci', href: 'b.xhtml' },
        { label: 'Yinelenen', href: 'a2.xhtml' }, // aynı yüzde -> ilk kalır
        { label: 'Hedefsiz', href: 'yok.xhtml' },
    ];
    const byHref = { 'a.xhtml': 0, 'b.xhtml': 50, 'c.xhtml': 100, 'a2.xhtml': 0 };
    const ticks = SharedReadingProgress.chapterTicks(entries,
        (e) => (e.href in byHref ? byHref[e.href] : null),
        (e) => ({ href: e.href }));
    assert.deepStrictEqual(ticks, [
        { percent: 0, label: 'Birinci', href: 'a.xhtml' },
        { percent: 50, label: 'İkinci', href: 'b.xhtml' },
        { percent: 100, label: 'Üçüncü', href: 'c.xhtml' },
    ]);
});

test('chapterTicks: sayfa hedefi, etiket yedeği (title) ve sınırlar', () => {
    const ticks = SharedReadingProgress.chapterTicks([
        { title: 'Sayfa 1', dest: 0 },
        { title: 'Sayfa 2', dest: 1 },
    ], (e) => ((e.dest + 1) / 2) * 100, (e) => ({ page: e.dest + 1 }));
    assert.deepStrictEqual(ticks, [
        { percent: 50, label: 'Sayfa 1', page: 1 },
        { percent: 100, label: 'Sayfa 2', page: 2 },
    ]);
    // kırpma + ondalık hassasiyet + boş girdiler
    assert.deepStrictEqual(
        SharedReadingProgress.chapterTicks([{ label: 'x' }], () => 150),
        [{ percent: 100, label: 'x' }],
    );
    assert.deepStrictEqual(
        SharedReadingProgress.chapterTicks([{ label: 'y' }], () => 33.333),
        [{ percent: 33.3, label: 'y' }],
    );
    assert.deepStrictEqual(SharedReadingProgress.chapterTicks(null, () => 10), []);
    assert.deepStrictEqual(SharedReadingProgress.chapterTicks([], null), []);
    assert.deepStrictEqual(SharedReadingProgress.chapterTicks([{ label: 'z' }], () => 'abc'), []);
});

test('davranış: gerçek updateChapterTicks gövdesi fake DOM ile çentikleri basar', () => {
    const markers = [];
    const wrap = {
        _markers: markers,
        querySelectorAll(sel) {
            if (sel !== '.progress-chapter') return [];
            const list = markers.slice();
            markers.length = 0;
            list.forEach(el => el.remove());
            return list;
        },
        appendChild(el) { markers.push(el); },
    };
    const ctx = {
        document: {
            getElementById: (id) => (id === 'reading-progress' ? wrap : null),
            createElement: () => ({
                className: '', title: '', dataset: {},
                style: { left: '', setProperty() {} },
                remove() {},
            }),
        },
        window: { SharedReadingProgress },
    };
    vm.runInNewContext(PROGRESS_UI, ctx);
    const updateChapterTicks = ctx.window.updateChapterTicks;
    assert.strictEqual(typeof updateChapterTicks, 'function', 'window.updateChapterTicks dışa açılmalı');
    updateChapterTicks([{ percent: 0, label: 'Birinci', page: 1 }, { percent: 50, label: 'İkinci', href: 'b.xhtml' }, { percent: NaN }, null]);
    assert.equal(wrap._markers.length, 2, 'geçersiz çentikler atlanmalı');
    assert.equal(wrap._markers[0].className, 'progress-chapter');
    assert.equal(wrap._markers[0].style.left, '0%');
    assert.strictEqual(wrap._markers[0].dataset.page, '1');
    assert.equal(wrap._markers[0].title, 'Birinci — %0');
    assert.strictEqual(wrap._markers[1].dataset.href, 'b.xhtml');
    assert.equal(wrap._markers[1].title, 'İkinci — %50');
    // ikinci çağrı eskileri temizler; dizi değilse boşaltır
    updateChapterTicks([{ percent: 25, label: 'Tek' }]);
    assert.equal(wrap._markers.length, 1);
    updateChapterTicks(null);
    assert.equal(wrap._markers.length, 0);
});

test('davranış: gerçek updateProgressMarkers gövdesi fake DOM ile işaretleri basar', () => {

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
                    dataset: {},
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
    vm.runInNewContext(PROGRESS_UI, ctx);
    const updateProgressMarkers = ctx.window.updateProgressMarkers;
    assert.strictEqual(typeof updateProgressMarkers, 'function', 'window.updateProgressMarkers dışa açılmalı');
    updateProgressMarkers([{ percent: 25, color: '#ff0000', page: 3 }, { percent: 80, cfi: 'epubcfi(/6/4!/2)' }, { percent: NaN }, null]);
    assert.equal(wrap._markers.length, 2, 'geçersiz işaretler atlanmalı');
    assert.equal(wrap._markers[0].className, 'progress-marker');
    assert.equal(wrap._markers[0].style.left, '25%');
    assert.equal(wrap._markers[0].style._p['--pm'], '#ff0000');
    assert.equal(wrap._markers[0].title, '%25');
    assert.strictEqual(wrap._markers[0].dataset.page, '3', 'tıklama hedefi sayfa dataset\'te olmalı');
    assert.equal(wrap._markers[1].style.left, '80%');
    assert.equal(wrap._markers[1].style._p['--pm'], undefined, 'renksiz işaret varsayılan rengi kullanır');
    assert.strictEqual(wrap._markers[1].dataset.cfi, 'epubcfi(/6/4!/2)', 'tıklama hedefi CFI dataset\'te olmalı');
    // ikinci çağrı eski işaretleri temizler
    updateProgressMarkers([{ percent: 50 }]);
    assert.equal(wrap._markers.length, 1);
    assert.equal(wrap._markers[0].style.left, '50%');
    // işaret listesi dizi değilse temizler ama hata fırlatmaz
    updateProgressMarkers(null);
    assert.equal(wrap._markers.length, 0);
    // sarmalayıcı yoksa hata fırlatmaz
    const ctx2 = { document: { getElementById: () => null, createElement: ctx.document.createElement }, window: { SharedReadingProgress } };
    vm.runInNewContext(PROGRESS_UI, ctx2);
    ctx2.window.updateProgressMarkers([{ percent: 10 }]);
});

test('kablo: ilerleme çubuğu vurgu işaretleri bağlı', () => {
    assert.ok(PROGRESS_UI.includes('function updateProgressMarkers(marks)'), 'modül fonksiyonu yok');
    assert.ok(PROGRESS_UI.includes("wrap.querySelectorAll('.progress-marker')"), 'işaret temizleme yok');
    assert.ok(PROGRESS_UI.includes("el.className = 'progress-marker'"), 'işaret oluşturma yok');
    assert.ok(PROGRESS_UI.includes('el.style.setProperty(\'--pm\', String(m.color))'), 'işaret rengi yok');
    assert.ok(PDFVIEWER.includes('SharedReadingProgress.markerPercents'), 'markerPercents çağrısı yok');
    // PDF: save/load + getProgressMarks
    assert.ok(PDFVIEWER.includes('updateProgressMarkers(this.getProgressMarks())'), 'PDF save/load çağrısı yok');
    assert.ok(PDFVIEWER.includes('getProgressMarks()'), 'PDF getProgressMarks metodu yok');
    // EPUB: apply/silme + public progressMarks
    assert.ok(EPUBVIEWER.includes('updateProgressMarkers(this.progressMarks())'), 'EPUB apply/silme çağrısı yok');
    assert.ok(EPUBVIEWER.includes('progressMarks()'), 'EPUB progressMarks metodu yok');
    assert.ok(EPUBVIEWER.includes('loc.percentageFromCfi(h.cfi)'), 'EPUB CFI->yüzde çözücü yok');
    // locations üretildikten sonra işaretler güncellenir
    assert.ok(EPUBVIEWER.includes('updateProgressMarkers(this.progressMarks());\n            // Update page indicator'), 'locations sonrası çağrı yok');
    // kitap açılışı (hem PDF hem EPUB)
    assert.ok(APP.includes('updateProgressMarkers(EpubViewer.instance?.progressMarks?.() || [])'), 'açılış EPUB çağrısı yok');
    assert.ok(APP.includes('updateProgressMarkers(this.#pdfViewer?.getProgressMarks?.() || [])'), 'açılış PDF çağrısı yok');
    // bölüm çentikleri
    assert.ok(PROGRESS_UI.includes('function updateChapterTicks(ticks)'), 'çentik çizimi yok');
    assert.ok(READER.includes('chapterTicks'), 'chapterTicks çağrısı yok');
    assert.ok(CSS.includes('#reading-progress .progress-chapter'), 'çentik stili yok');
    // stil
    assert.ok(CSS.includes('#reading-progress .progress-marker'), 'işaret stili yok');
    assert.ok(CSS.includes('var(--pm, var(--color-accent))'), 'işaret renk değişkeni yok');
});

test('epubChapterPercentOf: locations CFI yüzdesi spine oranını ezer', () => {
    const spineIndexOfCfi = (cfi) => {
        const m = /^epubcfi\(\/6\/(\d+)/.exec(cfi || '');
        return m ? (Number(m[1]) - 4) / 2 : -1;
    };
    const cfis = [
        'epubcfi(/6/4!/4/2:0)',
        'epubcfi(/6/4!/4/2:100)',
        'epubcfi(/6/6!/4/2:0)',
        'epubcfi(/6/8!/4/2:0)',
    ];
    const pct = { [cfis[0]]: 0, [cfis[2]]: 0.5, [cfis[3]]: 0.9 };
    const of = SharedReadingProgress.epubChapterPercentOf({
        spineHrefs: ['a.xhtml', 'b.xhtml', 'c.xhtml'],
        locationCfis: cfis,
        spineIndexOfCfi,
        percentOfCfi: (c) => pct[c] ?? null,
    });
    assert.strictEqual(of({ href: 'a.xhtml' }), 0);
    assert.strictEqual(of({ href: 'b.xhtml' }), 50); // spine oranı %33.3 olurdu
    assert.strictEqual(of({ href: 'c.xhtml#bolum' }), 90); // parça atılır
    assert.strictEqual(of({ href: 'yok.xhtml' }), null);
});

test('epubChapterPercentOf: konumu olmayan bölüm ve boş locations spine oranına düşer', () => {
    const spineIndexOfCfi = (cfi) => {
        const m = /^epubcfi\(\/6\/(\d+)/.exec(cfi || '');
        return m ? (Number(m[1]) - 4) / 2 : -1;
    };
    const of = SharedReadingProgress.epubChapterPercentOf({
        spineHrefs: ['a', 'b', 'c'],
        locationCfis: ['epubcfi(/6/4!/4/2:0)'],
        spineIndexOfCfi,
        percentOfCfi: () => 0.1,
    });
    assert.strictEqual(of({ href: 'a' }), 10);
    assert.ok(Math.abs(of({ href: 'b' }) - 100 / 3) < 1e-9, 'konumsuz bölüm spine oranına düşmedi');
    const bare = SharedReadingProgress.epubChapterPercentOf({
        spineHrefs: ['a', 'b'], locationCfis: [], spineIndexOfCfi, percentOfCfi: () => 0.5,
    });
    assert.strictEqual(bare({ href: 'b' }), 50);
    assert.strictEqual(SharedReadingProgress.epubChapterPercentOf()({ href: 'a' }), null);
    assert.ok(EPUBVIEWER.includes('epubChapterPercentOf'), 'script CFI tabanlı çözücüyü kullanmıyor');
    assert.ok(EPUBVIEWER.includes('locations?.save()'), 'script locations CFI dizisini okumuyor');
});
