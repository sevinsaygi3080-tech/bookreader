// SharedPdfLoad: sınırlı eşzamanlılık (büyük PDF açılışı) + kablo testleri (#11)
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const P = require('../src/shared/pdf-load.js');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/index.html'), 'utf8');
const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/script.js'), 'utf8');
const PDFVIEWER = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/pdf-viewer.js'), 'utf8');
const ESLINT = fs.readFileSync(path.join(__dirname, '..', 'eslint.config.mjs'), 'utf8');

test('pdf-load: range inclusive aralık üretir', () => {
    assert.deepStrictEqual(P.range(1, 5), [1, 2, 3, 4, 5]);
    assert.deepStrictEqual(P.range(3, 3), [3]);
    assert.deepStrictEqual(P.range(5, 1), []);
});

test('pdf-load: mapWithConcurrency sonuçları girdi sırasıyla döndürür', async () => {
    const input = P.range(1, 50);
    const out = await P.mapWithConcurrency(input, 8, async (x) => {
        // farklı gecikmeler → tamamlama sırası değişse de sonuç sırası korunmalı
        await new Promise(r => setTimeout(r, (50 - x) % 7));
        return x * 10;
    });
    assert.deepStrictEqual(out, input.map(x => x * 10));
});

test('pdf-load: mapWithConcurrency eşzamanlılık sınırı (limit) aşmaz', async () => {
    let active = 0;
    let maxActive = 0;
    const input = P.range(1, 100);
    await P.mapWithConcurrency(input, 6, async (x) => {
        active++;
        maxActive = Math.max(maxActive, active);
        await new Promise(r => setTimeout(r, 2));
        active--;
        return x;
    });
    assert.ok(maxActive <= 6, `limit aşıldı: ${maxActive}`);
    assert.ok(maxActive >= 2, `havuz gerçekten paralel çalışmalı: ${maxActive}`);
});

test('pdf-load: mapWithConcurrency boş girdi + limit taşması + hata yayılımı', async () => {
    assert.deepStrictEqual(await P.mapWithConcurrency([], 8, async () => 1), []);
    // limit girdi sayısından büyükse tümü paralel başlar
    const out = await P.mapWithConcurrency([1, 2, 3], 100, async (x) => x + 1);
    assert.deepStrictEqual(out, [2, 3, 4]);
    // limit 0/NaN → en az 1 işçi
    const out2 = await P.mapWithConcurrency([1, 2], 0, async (x) => x);
    assert.deepStrictEqual(out2, [1, 2]);
    // hata yayılır
    await assert.rejects(
        P.mapWithConcurrency([1, 2, 3], 2, async (x) => { if (x === 2) throw new Error('boom'); return x; }),
        /boom/
    );
});

test('pdf-load: collectPageSizes boyutları dizer, hata olan sayfaya null koyar, iptali saygılar', async () => {
    // normal: 10 sayfa
    const sizes = await P.collectPageSizes(10, 4, async (i) => ({ h: i * 100 }));
    assert.strictEqual(sizes.length, 10);
    assert.deepStrictEqual(sizes[3], { h: 400 });
    // 5. sayfa hata verirse null
    const sizes2 = await P.collectPageSizes(10, 4, async (i) => {
        if (i === 5) throw new Error('bozuk sayfa');
        return { h: i };
    });
    assert.strictEqual(sizes2[4], null);
    assert.strictEqual(sizes2[9].h, 10);
    // shouldContinue false dönerse erken çıkar (sonuçlar null kalır)
    let calls = 0;
    const sizes3 = await P.collectPageSizes(100, 4, async (i) => { calls++; return { h: i }; }, () => false);
    assert.strictEqual(calls, 0);
    assert.strictEqual(sizes3.length, 100);
    assert.ok(sizes3.every(s => s === undefined));
    // 0 sayfa
    assert.deepStrictEqual(await P.collectPageSizes(0, 8, async () => ({})), []);
});

test('pdf-load: outputScale — DPR ölçek sınırı (Retina keskin, en fazla 2x)', () => {
    assert.strictEqual(P.outputScale(1), 1);
    assert.strictEqual(P.outputScale(2), 2);
    assert.strictEqual(P.outputScale(3), 2);      // 3x ekran bile 2x render
    assert.strictEqual(P.outputScale(1.5), 1.5);
    assert.strictEqual(P.outputScale(undefined), 1);
    assert.strictEqual(P.outputScale(0), 1);
    assert.strictEqual(P.outputScale(-1), 1);
    assert.strictEqual(P.outputScale(NaN), 1);
    assert.strictEqual(P.outputScale('2'), 2);
});

test("pdf-load: kablo — #11 optimizasyonları script.js'te tanımlı", () => {
    assert.ok(HTML.includes('../shared/pdf-load.js'), 'index.html script etiketi yok');
    assert.ok(ESLINT.includes("SharedPdfLoad: 'readonly'"), 'eslint global yok');
    // sayfa boyutları havuzla toplanıyor (ardışık await yok)
    assert.ok(PDFVIEWER.includes('SharedPdfLoad.outputScale(window.devicePixelRatio)'), 'DPR ölçeği shared değil');
    assert.ok(PDFVIEWER.includes('SharedPdfLoad.collectPageSizes('), 'collectPageSizes çağrısı yok');
    assert.ok(PDFVIEWER.includes('() => loadToken === this.#loadToken'), 'iptal kontrolü yok');
    assert.ok(PDFVIEWER.includes('|| { height: 842, width: 595 }'), 'null boyut yer tutucusu yok');
    // minyatürler IntersectionObserver ile tembel
    assert.ok(PDFVIEWER.includes("'IntersectionObserver' in window"), 'IO yok');
    assert.ok(PDFVIEWER.includes('#renderOneThumb(btn)'), 'tek minyatür render yok');
    assert.ok(PDFVIEWER.includes("rootMargin: '400px 0px'"), 'IO tamponu yok');
    assert.ok(PDFVIEWER.includes('io.unobserve(btn)'), 'IO unobserve yok');
    assert.ok(PDFVIEWER.includes('thumbs.slice(0, 12)'), 'ilk minyatürlerin hemen çizimi yok');
    assert.ok(PDFVIEWER.includes('#thumbObserver?.disconnect()'), 'observer temizliği yok');
    // taranmış sayfa: boş metinde TextLayer render atlanır, OCR div'i korunur
    assert.ok(PDFVIEWER.includes('if (!textContent.items.length)'), 'boş metin atlaması yok');
    assert.ok(PDFVIEWER.includes("textLayerDiv.className = 'textLayer'"), 'OCR için textLayer div eksik!');
    // annotation içermeyen sayfa katmanı atlanır
    assert.ok(PDFVIEWER.includes('if (!annotations.length) return;'), 'boş annotation atlaması yok');
    // minyatür butonu hâlâ anında ekleniyor
    assert.ok(PDFVIEWER.includes("btn.dataset.page = String(i)"), 'minyatür düğmesi yok');
});
