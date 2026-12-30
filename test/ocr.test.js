const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { JSDOM, skipIfUnavailable } = require('./jsdom-env.js');
skipIfUnavailable(); // #10: jsdom yoksa dosya SKIP ile hatasız biter (CI Node 22'de gerçek test)

const ocr = require('../src/renderer/ocr/ocr-manager.js');
const overlay = require('../src/renderer/ocr/ocr-overlay.js');
const correction = require('../src/renderer/ocr/ocr-correct.js');

// Sahte tanıma motoru: çağrı sayısını ve eşzamanlılığı izler
function fakeRecognizer({ delay = 5, fail = false } = {}) {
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

describe('geometri ve sayfa tespiti', () => {
  test('bboxToViewport görüntü pikselini sayfa boyutuna ölçekler', () => {
    const r = ocr.bboxToViewport({ x0: 100, y0: 50, x1: 300, y1: 90 }, 1000, 500, 500, 250);
    assert.deepEqual(r, { left: 50, top: 25, width: 100, height: 20 });
  });

  test('metin yoksa OCR gerekir, metin varsa gerekmez', () => {
    assert.equal(ocr.needsOcr([]), true);
    assert.equal(ocr.needsOcr([{ str: 'a' }]), true);
    assert.equal(ocr.needsOcr([{ str: 'Bu sayfada yeterince uzun bir metin var.' }]), false);
  });

  test('effectivePageText: pdf metni yetersizse OCR metnini kullanır', () => {
    const ocrRes = { text: 'OCR ile okunan metin burada yer alıyor' };
    assert.equal(ocr.effectivePageText([{ str: 'az' }], ocrRes), 'OCR ile okunan metin burada yer alıyor');
    assert.equal(ocr.effectivePageText([{ str: 'Bu pdf metni gayet uzun ve yeterli' }], ocrRes), 'Bu pdf metni gayet uzun ve yeterli');
  });
});

describe('OcrManager kuyruğu', () => {
  test('işler sırayla, eşzamanlılık 1 ile çalışır', async () => {
    const f = fakeRecognizer({ delay: 10 });
    const m = new ocr.OcrManager({ createRecognizer: f.factory });
    await m.init();
    const jobs = [1, 2, 3].map((p) => m.enqueue({ bookId: 'b', page: p, image: 'img' + p, width: 100, height: 100 }));
    const results = await Promise.all(jobs);
    assert.equal(f.state.maxActive, 1, 'aynı anda birden fazla tanıma çalıştı');
    assert.equal(f.state.calls, 3);
    assert.deepEqual(f.state.pages, ['img1', 'img2', 'img3']);
    assert.ok(results.every((r) => r && r.words.length === 1));
  });

  test('önbellekteki sayfa motoru ikinci kez çağırmaz', async () => {
    const f = fakeRecognizer();
    const m = new ocr.OcrManager({ createRecognizer: f.factory });
    await m.enqueue({ bookId: 'b', page: 7, image: 'x', width: 10, height: 10 });
    const second = await m.enqueue({ bookId: 'b', page: 7, image: 'x', width: 10, height: 10 });
    assert.equal(f.state.calls, 1, 'önbellek kullanılmadı');
    assert.equal(second.text, 'merhaba');
    const cached = await m.getCached('b', 7);
    assert.ok(cached, 'sonuç önbelleğe yazılmadı');
  });

  test('cancelBook bekleyen işleri null ile sonlandırır, diğer kitabı etkilemez', async () => {
    const f = fakeRecognizer({ delay: 30 });
    const m = new ocr.OcrManager({ createRecognizer: f.factory });
    await m.init();
    const a1 = m.enqueue({ bookId: 'A', page: 1, image: 'a1', width: 10, height: 10 });
    const a2 = m.enqueue({ bookId: 'A', page: 2, image: 'a2', width: 10, height: 10 });
    const a3 = m.enqueue({ bookId: 'A', page: 3, image: 'a3', width: 10, height: 10 });
    const b1 = m.enqueue({ bookId: 'B', page: 1, image: 'b1', width: 10, height: 10 });
    m.cancelBook('A');
    const [r1, r2, r3, rb] = await Promise.all([a1, a2, a3, b1]);
    // Devam eden iş iptalden önce başlamışsa tamamlanabilir; tamamlanırsa geçerli sonuç olmalı
    assert.ok(r1 === null || r1.words.length === 1, 'devam eden iş bozuk sonuç döndürdü');
    assert.equal(r2, null);
    assert.equal(r3, null);
    assert.ok(rb && rb.words.length === 1, 'B kitabının işi etkilendi');
    assert.ok(!f.state.pages.includes('a3'), 'iptal edilen sayfa yine de tanındı');
  });

  test('resetBook iptal işaretini kaldırır: kitap yeniden açılınca iş kabul edilir', async () => {
    const f = fakeRecognizer({ delay: 10 });
    const m = new ocr.OcrManager({ createRecognizer: f.factory });
    await m.init();
    m.cancelBook('A');
    const skipped = await m.enqueue({ bookId: 'A', page: 1, image: 'a1', width: 10, height: 10 });
    assert.equal(skipped, null, 'iptal işaretliyken iş çalışmamalı');
    m.resetBook('A');
    const ok = await m.enqueue({ bookId: 'A', page: 1, image: 'a1', width: 10, height: 10 });
    assert.ok(ok && ok.words.length === 1, 'reset sonrası iş kabul edilmeli');
    await m.dispose();
  });

  test('motor hatası kuyruğu durdurmaz, hatayı iş için döndürür', async () => {
    const f = fakeRecognizer({ fail: true });
    const m = new ocr.OcrManager({ createRecognizer: f.factory });
    await assert.rejects(m.enqueue({ bookId: 'b', page: 1, image: 'x', width: 1, height: 1 }), /motor hatası/);
    await assert.rejects(m.enqueue({ bookId: 'b', page: 2, image: 'x', width: 1, height: 1 }), /motor hatası/);
  });
});

describe('metin katmanı yerleştirmesi (jsdom)', () => {
  test('kelimeler span olarak eklenir, şeffaf ve konumlu olur; temizlenebilir', () => {
    const dom = new JSDOM('<div class="textLayer"></div>');
    const doc = dom.window.document;
    const layer = doc.querySelector('.textLayer');
    const words = [
      { text: 'Müslim', bbox: { x0: 100, y0: 50, x1: 300, y1: 90 } },
      { text: 'Akîl', bbox: { x0: 320, y0: 50, x1: 400, y1: 90 } },
      { text: 'bozuk', bbox: { x0: 10, y0: 10, x1: 10, y1: 10 } }, // sıfır genişlik atlanır
    ];
    const n = overlay.renderOcrOverlay(layer, words, { width: 1000, height: 500 }, { width: 500, height: 250 }, ocr.bboxToViewport);
    assert.equal(n, 2);
    const spans = layer.querySelectorAll('span.ocr-word');
    assert.equal(spans.length, 2);
    assert.match(spans[0].style.cssText, /color:\s*transparent/);
    assert.match(spans[0].style.cssText, /left:\s*50(\.00)?px/);
    overlay.clearOcrOverlay(layer);
    assert.equal(layer.querySelectorAll('span.ocr-word').length, 0);
  });
});

describe('uçtan uca: gerçek tesseract.js (Türkçe)', () => {
  const tessPath = path.join(__dirname, '..', 'node_modules');
  let tesseract, langPath;
  try {
    tesseract = require(path.join(tessPath, 'tesseract.js'));
    langPath = path.join(tessPath, '@tesseract.js-data/tur/4.0.0_best_int');
  } catch (e) { tesseract = null; }

  test('örnek Türkçe görüntü tanınır ve kelime konumları gelir', { skip: !tesseract }, async () => {
    const factory = ocr.tesseractRecognizerFactory(tesseract, { lang: 'tur', langPath });
    const m = new ocr.OcrManager({ createRecognizer: factory });
    const img = path.join(__dirname, '..', 'assets', 'sample_tr.png');
    const res = await m.enqueue({ bookId: 'e2e', page: 1, image: img, width: 1400, height: 260 });
    assert.ok(res.words.length >= 12, `kelime sayısı az: ${res.words.length}`);
    assert.ok(res.text.includes('Müslim'), 'Müslim okunamadı');
    assert.ok(res.text.includes('ırmak'), 'ırmak okunamadı');
    assert.ok(res.words.every((w) => w.bbox.x1 > w.bbox.x0 && w.bbox.y1 > w.bbox.y0));
    await m.dispose();
  });

  test('sözlük düzeltmesi gerçek OCR sonucuna uygulanır', { skip: !tesseract }, async () => {
    const factory = ocr.tesseractRecognizerFactory(tesseract, {
      lang: 'tur',
      langPath,
      correct: (r) => correction.correctOcrResult(r, correction.DEFAULT_DICTIONARY),
    });
    const m = new ocr.OcrManager({ createRecognizer: factory });
    const img = path.join(__dirname, '..', 'assets', 'sample_tr.png');
    const res = await m.enqueue({ bookId: 'e2e-corrected', page: 1, image: img, width: 1400, height: 260 });
    assert.ok(res.text.includes('Kûfe'), `Kûfe düzeltilmedi: ${res.text}`);
    assert.ok(res.text.includes('Akîl'), `Akîl düzeltilmedi: ${res.text}`);
    await m.dispose();
  });
});

describe('Türkçe sözlük düzeltmesi', () => {
  test('buildVariants û/ü ve î/i adaylarını üretir', () => {
    assert.ok(correction.buildVariants('Kûfe').includes('küfe'));
    assert.ok(correction.buildVariants('Akîl').includes('akil'));
    assert.ok(correction.buildVariants('Akîl').includes('akıl'));
  });

  test('varsayılan sözlük bilinen adları düzeltir, diğer kelimelere dokunmaz', () => {
    const correct = correction.createCorrector(correction.DEFAULT_DICTIONARY);
    assert.equal(correct('Küfe ve Akil hakkında Müslim.'), 'Kûfe ve Akîl hakkında Müslim.');
    assert.equal(correct('merhaba dünya'), 'merhaba dünya');
  });

  test('büyük/küçük harf korunur', () => {
    const correct = correction.createCorrector(['Kûfe']);
    assert.equal(correct('KÜFE'), 'KÛFE');
    assert.equal(correct('küfe'), 'kûfe');
  });

  test('correctOcrResult kelime kutularını değiştirmeden düzeltir', () => {
    const bbox = { x0: 1, y0: 2, x1: 3, y1: 4 };
    const out = correction.correctOcrResult(
      { words: [{ text: 'Küfe', bbox, confidence: 90 }], text: 'Küfe', width: 10, height: 20 },
      correction.DEFAULT_DICTIONARY,
    );
    assert.equal(out.text, 'Kûfe');
    assert.equal(out.words[0].text, 'Kûfe');
    assert.deepEqual(out.words[0].bbox, bbox);
    assert.equal(out.width, 10);
  });

  test('karışık harfli OCR tokenı sözlük yazımına düşer; null sonuç korunur', () => {
    const correct = correction.createCorrector(['Kûfe']);
    assert.equal(correct('kUfe'), 'Kûfe');
    assert.equal(correction.correctOcrResult(null, correction.DEFAULT_DICTIONARY), null);
  });

  test('kullanıcı sözlüğü: yükleme süzgeci ve ekleme birleştirme/kalıcılık', () => {
    const withStorage = (value, fn) => {
      const prevDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
      if (value === undefined) delete globalThis.localStorage;
      else Object.defineProperty(globalThis, 'localStorage', { value, configurable: true, writable: true });
      try { return fn(); } finally {
        if (prevDesc) Object.defineProperty(globalThis, 'localStorage', prevDesc);
        else delete globalThis.localStorage;
      }
    };
    const fake = (initial = {}) => {
      const store = { ...initial };
      return {
        store,
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
      };
    };

    withStorage(fake(), () => {
      assert.deepEqual(correction.loadUserDictionary(), []);
    });
    withStorage(fake({ 'ocr-user-dictionary': '["Kûfe", 5, "Akîl"]' }), () => {
      assert.deepEqual(correction.loadUserDictionary(), ['Kûfe', 'Akîl']);
    });
    withStorage(fake({ 'ocr-user-dictionary': '{bozuk json' }), () => {
      assert.deepEqual(correction.loadUserDictionary(), []);
    });
    withStorage(fake({ 'ocr-user-dictionary': '{"a":1}' }), () => {
      assert.deepEqual(correction.loadUserDictionary(), []);
    });
    withStorage(undefined, () => {
      assert.deepEqual(correction.loadUserDictionary(), []);
    });

    withStorage(fake(), () => {
      const merged = correction.addUserWords(['Kûfe', ' Akîl ', 'Kûfe', '', 5, null]);
      assert.deepEqual(merged, ['Kûfe', 'Akîl']);
      assert.deepEqual(correction.loadUserDictionary(), ['Kûfe', 'Akîl']);
      assert.deepEqual(correction.addUserWords('Şûra'), ['Kûfe', 'Akîl', 'Şûra']);
      assert.deepEqual(correction.addUserWords(['Şûra']), ['Kûfe', 'Akîl', 'Şûra'], 'tekrar eklenmemeli');
    });

    const throwing = {
      getItem: () => null,
      setItem: () => { throw new Error('kota dolu'); },
      removeItem: () => {},
    };
    withStorage(throwing, () => {
      assert.deepEqual(correction.addUserWords(['Kûfe']), ['Kûfe'], 'yazma hatası birleştirmeyi engellememeli');
    });
  });

  test('motora verilen correct fonksiyonu çağrılır', async () => {
    let called = false;
    const fakeTesseract = {
      createWorker: async () => ({
        recognize: async () => ({ data: { text: 'Küfe', blocks: [] } }),
        terminate: async () => {},
      }),
    };
    const factory = ocr.tesseractRecognizerFactory(fakeTesseract, {
      correct: (r) => { called = true; return { ...r, text: correction.correctOcrResult(r, correction.DEFAULT_DICTIONARY).text }; },
    });
    const m = new ocr.OcrManager({ createRecognizer: factory });
    const res = await m.enqueue({ bookId: 'd', page: 1, image: 'x', width: 10, height: 10 });
    assert.ok(called, 'correct çağrılamadı');
    assert.equal(res.text, 'Kûfe');
  });
});

// ========================================================
// #5 Gerçek OCR doğrulaması (gerçek taranmış PDF’ler)
// Fixture (test/fixtures/real-ocr/taranmıs-ingilizce.pdf) çok büyük olduğu için
// repo'ya konmaz; yoksa testler zarifçe atlanır (bkz. CONTRIBUTING.md).
// ========================================================
describe('gerçek OCR doğrulaması (real-ocr)', () => {
  const realPdfPath = path.join(__dirname, 'fixtures', 'real-ocr', 'taranmıs-ingilizce.pdf');
  const fs = require('fs');
  const hasRealPdf = fs.existsSync(realPdfPath);

  // Gerçek pdf.js'i jsdom polyfill'leriyle yükler (bkz. pdf-tagged.test.js).
  let pdfjsPromise = null;
  function loadPdfjs() {
    if (!pdfjsPromise) {
      pdfjsPromise = (async () => {
        const { JSDOM: JSDOM2 } = require('jsdom');
        const dom = new JSDOM2('<!doctype html><body></body>', { pretendToBeVisual: true });
        globalThis.window = dom.window;
        globalThis.document = dom.window.document;
        globalThis.HTMLElement = dom.window.HTMLElement;
        globalThis.Node = dom.window.Node;
        globalThis.CustomEvent = dom.window.CustomEvent;
        globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
        dom.window.HTMLCanvasElement.prototype.getContext = function getContext() {
          const canvas = this;
          return {
            canvas, font: '',
            measureText: (t) => ({ width: String(t).length * 6, actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 3, fontBoundingBoxAscent: 12, fontBoundingBoxDescent: 3 }),
            save() {}, restore() {}, scale() {}, setTransform() {},
          };
        };
        class DOMMatrixPoly {
          constructor(init) {
            if (typeof init === 'string') { const v = init.replace(/matrix\(|\)/g, '').split(',').map(Number); [this.a, this.b, this.c, this.d, this.e, this.f] = [v[0] ?? 1, v[1] ?? 0, v[2] ?? 0, v[3] ?? 1, v[4] ?? 0, v[5] ?? 0]; }
            else if (Array.isArray(init)) { [this.a, this.b, this.c, this.d, this.e, this.f] = [init[0] ?? 1, init[1] ?? 0, init[2] ?? 0, init[3] ?? 1, init[4] ?? 0, init[5] ?? 0]; }
            else { [this.a, this.b, this.c, this.d, this.e, this.f] = [1, 0, 0, 1, 0, 0]; }
          }
          multiply(o) { const m = new DOMMatrixPoly(); m.a = this.a * o.a + this.c * o.b; m.b = this.b * o.a + this.d * o.b; m.c = this.a * o.c + this.c * o.d; m.d = this.b * o.c + this.d * o.d; m.e = this.a * o.e + this.c * o.f + this.e; m.f = this.b * o.e + this.d * o.f + this.f; return m; }
          scale(sx, sy) { return this.multiply(new DOMMatrixPoly([sx, 0, 0, sy ?? sx, 0, 0])); }
          translate(x, y) { return this.multiply(new DOMMatrixPoly([1, 0, 0, 1, x, y])); }
          inverse() { const det = this.a * this.d - this.b * this.c; const m = new DOMMatrixPoly(); m.a = this.d / det; m.b = -this.b / det; m.c = -this.c / det; m.d = this.a / det; m.e = (this.c * this.f - this.d * this.e) / det; m.f = (this.b * this.e - this.a * this.f) / det; return m; }
          transformPoint(p) { return { x: this.a * p.x + this.c * p.y + this.e, y: this.b * p.x + this.d * p.y + this.f }; }
        }
        globalThis.DOMMatrix = DOMMatrixPoly;
        return import(path.join(__dirname, '..', 'libs', 'pdf.mjs'));
      })();
    }
    return pdfjsPromise;
  }

  test('gerçek taranmış PDF fixture dosyası mevcut ve geçerli PDF', { skip: !hasRealPdf }, () => {
    const stats = fs.statSync(realPdfPath);
    assert.ok(stats.size > 1_000_000, 'PDF beklenenden küçük görünüyor');
    const head = fs.readFileSync(realPdfPath).subarray(0, 5).toString('latin1');
    assert.ok(head.startsWith('%PDF-'), 'PDF başlığı yok');
    console.log(`gerçek taranmış PDF: ${realPdfPath} (${(stats.size / 1048576).toFixed(1)} MB)`);
  });

  test('gerçek PDF gerçekten taranmış: pdf.js metin katmanı yetersiz, OCR gerekir', { skip: !hasRealPdf }, async () => {
    const pdfjs = await loadPdfjs();
    const bytes = new Uint8Array(fs.readFileSync(realPdfPath));
    // pdf.js 6.x: PDFDocumentProxy.destroy kaldırıldı; temizlik loadingTask üzerinden.
    const task = pdfjs.getDocument({ data: bytes });
    const doc = await task.promise;
    try {
      assert.ok(doc.numPages >= 1, 'sayfa yok');
      const page = await doc.getPage(1);
      const tc = await page.getTextContent({ includeMarkedContent: true });
      const longText = tc.items.some(i => i.str && i.str.trim().length > 30);
      assert.ok(!longText, 'PDF zaten uzun metin katmanına sahip; bu taranmış bir PDF değil');
      assert.ok(ocr.needsOcr(tc.items), 'needsOcr yanlış: taranmış sayfa OCR gerektirmeli');
      console.log(`sayfa sayısı: ${doc.numPages}, textLayer item: ${tc.items.length} (OCR gerekli)`);
    } finally {
      await task.destroy();
    }
  });
});

describe('toplu OCR akışı (ocr-batch)', () => {
  const batch = require('../src/renderer/ocr/ocr-batch.js');

  test('normalizeRange: tümü, aralık, kırpma ve ters aralık', () => {
    assert.deepEqual(batch.normalizeRange('all', 4), [1, 2, 3, 4]);
    assert.deepEqual(batch.normalizeRange({ from: 2, to: 3 }, 5), [2, 3]);
    assert.deepEqual(batch.normalizeRange({ from: 4, to: 2 }, 5), [2, 3, 4], 'ters aralık düzeltilir');
    assert.deepEqual(batch.normalizeRange({ from: -3, to: 99 }, 3), [1, 2, 3], 'aralık kırpılır');
    assert.deepEqual(batch.normalizeRange('all', 0), [], 'sayfa yoksa boş liste');
  });

  test('normalizeRange: taranmış sayfalar ve boş bilgi', () => {
    assert.deepEqual(batch.normalizeRange('missing-text', 5, new Set([2, 4])), [2, 4]);
    assert.deepEqual(batch.normalizeRange('missing-text', 3, new Set()), [1, 2, 3],
      'taranmış bilgi yoksa tüm sayfalar denenir');
  });

  test('toplu OCR: her sayfa bir kez işlenir, ilerleme artar, sonuç uygulanır', async () => {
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

  test('toplu OCR: önbellekteki sayfalar motora gitmez, skipped sayılır', async () => {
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

  test('toplu OCR: iptal bayrağı döngüyü durdurur, kalan sayfalar işlenmez', async () => {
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

  test('toplu OCR: görüntü alınamayan sayfa işi durdurmaz, failed sayılır', async () => {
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
});
