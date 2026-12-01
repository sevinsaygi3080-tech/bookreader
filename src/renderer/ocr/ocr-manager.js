/**
 * OCR yöneticisi (BookReader).
 *
 * Sorumluluklar:
 *  - Taranmış sayfalar için OCR işlerini sıraya alır (eşzamanlılık 1).
 *  - Sonuçları önbellekte tutar; aynı sayfa ikinci kez işlenmez.
 *  - Kitap bazlı iptal destekler.
 *  - Tanıma motorunu enjekte edilebilir tutar (Electron, Node testleri).
 *
 * Bu dosya klasik bir script olarak da, CommonJS modülü olarak da yüklenebilir.
 */
(function (root) {
  'use strict';

  // ---------- Saf yardımcılar (test edilebilir) ----------

  /** Tesseract çıktısını düz kelime listesine çevirir. */
  function flattenWords(data) {
    const words = [];
    (data.blocks || []).forEach((block) =>
      (block.paragraphs || []).forEach((para) =>
        (para.lines || []).forEach((line) =>
          (line.words || []).forEach((w) => {
            if (w.text && w.text.trim()) {
              words.push({ text: w.text, bbox: w.bbox, confidence: w.confidence });
            }
          })
        )
      )
    );
    return words;
  }

  /** Görüntü pikseli (bbox) -> sayfa görüntüleme alanı (CSS px) dönüşümü. */
  function bboxToViewport(bbox, imageWidth, imageHeight, viewportWidth, viewportHeight) {
    const sx = viewportWidth / imageWidth;
    const sy = viewportHeight / imageHeight;
    return {
      left: bbox.x0 * sx,
      top: bbox.y0 * sy,
      width: (bbox.x1 - bbox.x0) * sx,
      height: (bbox.y1 - bbox.y0) * sy,
    };
  }

  /**
   * Sayfanın OCR'a ihtiyacı olup olmadığını söyler.
   * pdf.js metin öğe sayısı ve karakter sayısı yetersizse taranmış kabul edilir.
   */
  function needsOcr(textItems, minChars = 20) {
    const chars = (textItems || []).reduce((n, it) => n + ((it.str || '').trim().length), 0);
    return chars < minChars;
  }

  /** Arama için kullanılacak metin: pdf.js metni yeterliyse o, değilse OCR metni. */
  function effectivePageText(textItems, ocrResult, minChars = 20) {
    const pdfText = (textItems || []).map((it) => it.str || '').join(' ').trim();
    if (pdfText.replace(/\s/g, '').length >= minChars || !ocrResult) return pdfText;
    return ocrResult.text || '';
  }

  // ---------- Yönetici ----------

  class CancelledError extends Error {
    constructor() { super('OCR iptal edildi'); this.name = 'CancelledError'; }
  }

  /**
   * options:
   *  - createRecognizer: async () => { recognize(image, {w,h}) -> {words,text}, terminate() }
   *  - cache: { get(key) -> Promise<value|undefined>, set(key, value) -> Promise }
   *  - onProgress: ({ bookId, page, status, done, total }) => void
   */
  class OcrManager {
    constructor({ createRecognizer, cache, onProgress } = {}) {
      if (typeof createRecognizer !== 'function') throw new Error('createRecognizer gerekli');
      this._createRecognizer = createRecognizer;
      this._cache = cache || memoryCache();
      this._onProgress = onProgress || (() => {});
      this._queue = [];
      this._running = false;
      this._recognizer = null;
      this._cancelledBooks = new Set();
    }

    /** Tanıma motorunu hazırlar (bir kez). */
    async init() {
      if (!this._recognizer) this._recognizer = await this._createRecognizer();
      return this;
    }

    /** Önbellekteki sonucu döndürür; yoksa undefined. */
    getCached(bookId, page) {
      return this._cache.get(cacheKey(bookId, page));
    }

    /**
     * Bir sayfa için OCR işi ekler. Sonuç { words, text, width, height }.
     * İptal edilirse null ile çözülür.
     * @param {{bookId:string,page:number,image:any,width:number,height:number}} job
     */
    enqueue(job) {
      return new Promise((resolve, reject) => {
        this._queue.push({ job, resolve, reject });
        this._pump();
      });
    }

    /** Bir kitabın bekleyen ve gelecek işlerini iptal eder; devam eden iş bitince durur. */
    cancelBook(bookId) {
      this._cancelledBooks.add(bookId);
      const remaining = [];
      for (const item of this._queue) {
        if (item.job.bookId === bookId) item.resolve(null);
        else remaining.push(item);
      }
      this._queue = remaining;
    }

    /** Kitap yeniden açıldığında iptal işaretini kaldırır. */
    resetBook(bookId) {
      this._cancelledBooks.delete(bookId);
    }

    async dispose() {
      this._queue.forEach((item) => item.resolve(null));
      this._queue = [];
      if (this._recognizer) await this._recognizer.terminate();
      this._recognizer = null;
    }

    async _pump() {
      if (this._running) return;
      this._running = true;
      try {
        while (this._queue.length > 0) {
          const { job, resolve, reject } = this._queue.shift();
          try {
            resolve(await this._run(job));
          } catch (err) {
            reject(err);
          }
        }
      } finally {
        this._running = false;
      }
    }

    async _run(job) {
      if (this._cancelledBooks.has(job.bookId)) return null;

      const key = cacheKey(job.bookId, job.page);
      const cached = await this._cache.get(key);
      if (cached) {
        this._onProgress({ bookId: job.bookId, page: job.page, status: 'cached' });
        return cached;
      }

      if (!this._recognizer) await this.init();
      this._onProgress({ bookId: job.bookId, page: job.page, status: 'running' });

      const out = await this._recognizer.recognize(job.image, { width: job.width, height: job.height });

      // Tanıma sırasında iptal edildiyse sonucu kaydetme
      if (this._cancelledBooks.has(job.bookId)) return null;

      const result = { words: out.words, text: out.text, width: job.width, height: job.height };
      await this._cache.set(key, result);
      this._onProgress({ bookId: job.bookId, page: job.page, status: 'done' });
      return result;
    }
  }

  function cacheKey(bookId, page) {
    return `${bookId}:${page}`;
  }

  function memoryCache() {
    const map = new Map();
    return {
      get: async (k) => map.get(k),
      set: async (k, v) => { map.set(k, v); },
    };
  }

  /**
   * Tesseract.js tabanlı motor fabrikası.
   * @param {object} tesseract  tesseract.js modülü (createWorker sağlayan)
   * @param {object} opts       { lang, langPath, workerPath?, corePath?, gzip }
   */
  function tesseractRecognizerFactory(tesseract, opts) {
    return async () => {
      // Tanımsız seçenekleri göndermeyelim; motor bunları dosya yolu olarak yorumlayabilir
      const workerOpts = { gzip: opts.gzip !== false, cacheMethod: 'none' };
      if (opts.langPath) workerOpts.langPath = opts.langPath;
      if (opts.cachePath) workerOpts.cachePath = opts.cachePath;
      if (opts.workerPath) workerOpts.workerPath = opts.workerPath;
      if (opts.corePath) workerOpts.corePath = opts.corePath;
      const worker = await tesseract.createWorker(opts.lang || 'tur', 1, workerOpts);
      return {
        async recognize(image) {
          const { data } = await worker.recognize(image, {}, { blocks: true });
          const raw = { words: flattenWords(data), text: data.text || '' };
          // Son işlem (ör. Türkçe sözlük düzeltmesi) varsa önbelleğe yazılmadan uygulanır
          return typeof opts.correct === 'function' ? opts.correct(raw) : raw;
        },
        terminate: () => worker.terminate(),
      };
    };
  }

  const api = {
    OcrManager,
    CancelledError,
    flattenWords,
    bboxToViewport,
    needsOcr,
    effectivePageText,
    tesseractRecognizerFactory,
    cacheKey,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.BookOcr = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
