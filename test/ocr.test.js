const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { JSDOM } = require('jsdom');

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
    assert.ok(called, 'correct çağrılmadı');
    assert.equal(res.text, 'Kûfe');
  });
});
