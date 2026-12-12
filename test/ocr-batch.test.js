const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

// Bu dosya jsdom'a ihtiyaç duymaz: toplu OCR sürücüsü saf mantıktır (DOM yok).
const ocr = require('../src/renderer/ocr/ocr-manager.js');
const batch = require('../src/renderer/ocr/ocr-batch.js');

// Sahte tanıma motoru: çağrı sayısını ve eşzamanlılığı izler
function fakeRecognizer({ delay = 2, fail = false } = {}) {
  const state = { calls: 0, active: 0, maxActive: 0, pages: [] };
  return {
    state,
    factory: async () => ({
      async recognize(image) {
        state.calls++;
        state.active++;
        state.maxActive = Math.max(state.maxActive, state.active);
        state.pages.push(image);
        await new Promise((r) => setTimeout(r, delay));
        state.active--;
        if (fail) throw new Error('motor hatası');
        return { words: [{ text: 'merhaba', bbox: { x0: 1, y0: 1, x1: 50, y1: 20 }, confidence: 90 }], text: 'merhaba' };
      },
      terminate: async () => {},
    }),
  };
}

describe('toplu OCR: aralık seçimi', () => {
    test('normalizeRange: tümü, aralık, kırpma ve ters aralık', () => {
        assert.deepEqual(batch.normalizeRange('all', 4), [1, 2, 3, 4]);
        assert.deepEqual(batch.normalizeRange({ from: 2, to: 3 }, 5), [2, 3]);
        assert.deepEqual(batch.normalizeRange({ from: 4, to: 2 }, 5), [2, 3, 4], 'ters aralık düzeltilir');
        assert.deepEqual(batch.normalizeRange({ from: -3, to: 99 }, 3), [1, 2, 3], 'aralık kırpılır');
        assert.deepEqual(batch.normalizeRange('all', 0), [], 'sayfa yoksa boş liste');
    });

    test('normalizeRange: remaining ve tanımsız aralık tüm sayfaları döner', () => {
        assert.deepEqual(batch.normalizeRange('remaining', 3), [1, 2, 3]);
        assert.deepEqual(batch.normalizeRange(undefined, 2), [1, 2]);
    });

    test('normalizeRange: taranmış sayfalar ve boş bilgi', () => {
        assert.deepEqual(batch.normalizeRange('missing-text', 5, new Set([2, 4])), [2, 4]);
        assert.deepEqual(batch.normalizeRange('missing-text', 3, new Set()), [1, 2, 3],
            'taranmış bilgi yoksa tüm sayfalar denenir');
    });
});

describe('toplu OCR: akış', () => {
    test('her sayfa bir kez işlenir, ilerleme artar, sonuç uygulanır', async () => {
        const rec = fakeRecognizer();
        const manager = new ocr.OcrManager({ createRecognizer: rec.factory });
        const progress = [];
        const applied = [];
        const out = await batch.runBatchOcr({
            manager,
            bookId: 'kitap@tur',
            pages: [1, 2, 3],
            getPageImage: async (page) => ({ image: `data:${page}`, width: 10, height: 10 }),
            onProgress: (info) => progress.push(`${info.status}:${info.page}`),
            onPageDone: async (page) => applied.push(page),
        });
        assert.deepEqual(out, { total: 3, done: 3, skipped: 0, processed: 3, failed: 0, cancelled: false });
        assert.strictEqual(rec.state.calls, 3, 'motor üç kez çağrılır');
        assert.strictEqual(rec.state.maxActive, 1, 'eşzamanlılık 1 korunur');
        assert.deepEqual(applied, [1, 2, 3]);
        assert.strictEqual(progress[0], 'start:1');
        assert.strictEqual(progress[progress.length - 1], 'finished:0');
    });

    test('önbellekteki sayfalar motora gitmez, skipped sayılır', async () => {
        const rec = fakeRecognizer();
        const manager = new ocr.OcrManager({ createRecognizer: rec.factory });
        await manager.enqueue({ bookId: 'kitap@tur', page: 2, image: 'x', width: 10, height: 10 });
        rec.state.calls = 0;
        const out = await batch.runBatchOcr({
            manager,
            bookId: 'kitap@tur',
            pages: [1, 2, 3],
            getPageImage: async () => ({ image: 'y', width: 10, height: 10 }),
        });
        assert.strictEqual(out.skipped, 1, 'önbellekteki sayfa atlanır');
        assert.strictEqual(out.processed, 2);
        assert.strictEqual(rec.state.calls, 2);
    });

    test('iptal bayrağı döngüyü durdurur, kalan sayfalar işlenmez', async () => {
        const rec = fakeRecognizer({ delay: 1 });
        const manager = new ocr.OcrManager({ createRecognizer: rec.factory });
        const signal = { aborted: false };
        const out = await batch.runBatchOcr({
            manager,
            bookId: 'kitap@tur',
            pages: [1, 2, 3, 4],
            getPageImage: async () => ({ image: 'y', width: 10, height: 10 }),
            signal,
            onProgress: (info) => { if (info.status === 'done' && info.page === 2) signal.aborted = true; },
        });
        assert.strictEqual(out.cancelled, true);
        assert.strictEqual(out.processed, 2, 'iptalden sonra sayfa işlenmez');
        assert.ok(out.done < out.total);
    });

    test('görüntü alınamayan sayfa işi durdurmaz, failed sayılır', async () => {
        const rec = fakeRecognizer();
        const manager = new ocr.OcrManager({ createRecognizer: rec.factory });
        const out = await batch.runBatchOcr({
            manager,
            bookId: 'kitap@tur',
            pages: [1, 2, 3],
            getPageImage: async (page) => (page === 2 ? null : { image: 'y', width: 10, height: 10 }),
        });
        assert.strictEqual(out.failed, 1);
        assert.strictEqual(out.processed, 2);
        assert.strictEqual(out.done, 3);
    });

    test('motor hatası sayfayı failed yapar, akış devam eder', async () => {
        const rec = fakeRecognizer({ fail: true });
        const manager = new ocr.OcrManager({ createRecognizer: rec.factory });
        const out = await batch.runBatchOcr({
            manager,
            bookId: 'kitap@tur',
            pages: [1, 2],
            getPageImage: async () => ({ image: 'y', width: 10, height: 10 }),
        });
        // Kuyruk hatayı iş bazında döndürür; sürücü bunu iptal (null) saymaz, akış sürer.
        assert.strictEqual(out.total, 2);
        assert.strictEqual(out.done, 2);
        assert.strictEqual(out.failed, 2, 'motor hatası failed sayılır');
        assert.strictEqual(out.processed, 0);
        assert.strictEqual(out.cancelled, false);
    });

    test('önbellek sorgusu hata verirse sayfa yine de işlenir', async () => {
        const rec = fakeRecognizer();
        const manager = new ocr.OcrManager({ createRecognizer: rec.factory });
        manager.getCached = async () => { throw new Error('önbellek bozuk'); };
        const out = await batch.runBatchOcr({
            manager,
            bookId: 'kitap@tur',
            pages: [1],
            getPageImage: async () => ({ image: 'y', width: 10, height: 10 }),
        });
        assert.strictEqual(out.processed, 1);
        assert.strictEqual(out.failed, 0);
        assert.strictEqual(rec.state.calls, 1);
    });

    test('görüntü alma hata verirse sayfa failed sayılır, akış sürer', async () => {
        const rec = fakeRecognizer();
        const manager = new ocr.OcrManager({ createRecognizer: rec.factory });
        const out = await batch.runBatchOcr({
            manager,
            bookId: 'kitap@tur',
            pages: [1, 2, 3],
            getPageImage: async (page) => {
                if (page === 2) throw new Error('çizim yok');
                return { image: 'y', width: 10, height: 10 };
            },
        });
        assert.strictEqual(out.failed, 1);
        assert.strictEqual(out.processed, 2);
        assert.strictEqual(out.done, 3);
        assert.strictEqual(out.cancelled, false);
    });

    test('kuyruk iptal nedeniyle null dönerse toplu iş cancelled biter', async () => {
        const rec = fakeRecognizer();
        const manager = new ocr.OcrManager({ createRecognizer: rec.factory });
        manager.cancelBook('kitap@tur');
        const progress = [];
        const out = await batch.runBatchOcr({
            manager,
            bookId: 'kitap@tur',
            pages: [1, 2],
            getPageImage: async () => ({ image: 'y', width: 10, height: 10 }),
            onProgress: (info) => progress.push(`${info.status}:${info.page}`),
        });
        assert.strictEqual(out.cancelled, true);
        assert.strictEqual(out.processed, 0);
        assert.strictEqual(out.done, 1);
        assert.strictEqual(progress.at(-1), 'cancelled:1');
        assert.strictEqual(rec.state.calls, 0, 'iptal edilen kitap motordasız dönmeli');
    });

    test('onPageDone hatası toplu işi durdurmaz', async () => {
        const rec = fakeRecognizer();
        const manager = new ocr.OcrManager({ createRecognizer: rec.factory });
        const applied = [];
        const out = await batch.runBatchOcr({
            manager,
            bookId: 'kitap@tur',
            pages: [1, 2],
            getPageImage: async () => ({ image: 'y', width: 10, height: 10 }),
            onPageDone: async (page) => {
                applied.push(page);
                if (page === 1) throw new Error('uygulama hatası');
            },
        });
        assert.deepEqual(applied, [1, 2]);
        assert.strictEqual(out.processed, 2);
        assert.strictEqual(out.cancelled, false);
    });
});
