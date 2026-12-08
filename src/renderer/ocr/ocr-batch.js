/**
 * Toplu OCR akışı (BookReader).
 *
 * `OcrManager` kuyruğu, önbelleği ve kitap bazlı iptali zaten sağlıyor; eksik olan
 * "hangi sayfalar işlenecek" kararı, ilerleme sayacı ve iptal davranışıydı. Bu modül
 * DOM'a dokunmayan saf bir sürücüdür: sayfaları sırayla `OcrManager.enqueue`'ya verir,
 * `onProgress` ile `{ done, total, page, status }` yayınlar ve iptalde durur.
 *
 * Aralık seçenekleri (`range`):
 *  - `'all'`     : 1..totalPages
 *  - `'remaining'`: henüz önbellekte olmayan sayfalar (varsayılan)
 *  - `'missing-text'`: metin katmanı yetersiz (taranmış) sayfalar
 *  - `{ from, to }`: kullanıcının seçtiği aralık
 */
(function (root) {
  'use strict';

  /** 1..total aralığını kırpar ve geçersiz değerleri düzeltir. */
  function normalizeRange(range, totalPages, scannedPages) {
    const total = Math.max(0, Math.floor(Number(totalPages) || 0));
    if (!total) return [];
    const all = Array.from({ length: total }, (_, i) => i + 1);
    if (range && typeof range === 'object') {
      let from = Math.floor(Number(range.from));
      let to = Math.floor(Number(range.to));
      if (!Number.isFinite(from)) from = 1;
      if (!Number.isFinite(to)) to = total;
      if (from > to) [from, to] = [to, from];
      from = Math.min(Math.max(from, 1), total);
      to = Math.min(Math.max(to, 1), total);
      return all.slice(from - 1, to);
    }
    if (range === 'all') return all;
    if (range === 'missing-text') {
      const scanned = scannedPages instanceof Set ? scannedPages : new Set(scannedPages || []);
      // Taranmış sayfa bilgisi yoksa tüm sayfalar denenir: OCR metni zaten boşsa atlanır.
      if (!scanned.size) return all;
      return all.filter((p) => scanned.has(p));
    }
    return all; // 'remaining' için sayfa seçimi çağıranın önbellek kontrolüne bırakılır
  }

  /**
   * Bir kitabın sayfalarını sırayla OCR'dan geçirir.
   *
   * options:
   *  - manager        : OcrManager
   *  - bookId         : OCR önbellek anahtarı (dil ekli kimlik)
   *  - pages          : işlenecek sayfa numaraları (sıralı)
   *  - getPageImage   : async (page) => ({ image, width, height } | null)
   *  - skipCached     : true ise önbellekte olan sayfalar en baştan atlanır (varsayılan true)
   *  - onProgress     : ({ done, total, page, status, skipped }) => void
   *  - signal         : { aborted } — iptal bayrağı (AbortSignal benzeri)
   *  - onPageDone     : async (page, result) => void — sonuç uygulanacaksa (DOM)
   */
  async function runBatchOcr(options) {
    const {
      manager,
      bookId,
      pages,
      getPageImage,
      skipCached = true,
      onProgress = () => {},
      signal,
      onPageDone,
    } = options || {};
    if (!manager) throw new Error('OcrManager gerekli');
    const list = Array.isArray(pages) ? pages.slice() : [];
    const total = list.length;
    let done = 0;
    let skipped = 0;
    let processed = 0;
    let failed = 0;

    const aborted = () => !!(signal && signal.aborted);
    onProgress({ done, total, page: list[0] || 0, status: 'start' });

    for (const page of list) {
      if (aborted()) {
        onProgress({ done, total, page, status: 'cancelled' });
        return { total, done, skipped, processed, failed, cancelled: true };
      }
      if (skipCached) {
        let cached;
        try {
          cached = await manager.getCached(bookId, page);
        } catch {
          cached = undefined;
        }
        if (cached?.words?.length) {
          done++;
          skipped++;
          onProgress({ done, total, page, status: 'skipped' });
          continue;
        }
      }
      let shot;
      try {
        shot = await getPageImage(page);
      } catch {
        shot = null;
      }
      if (!shot || !shot.image) {
        // Görüntü alınamayan sayfa (henüz çizilmemiş/bozuk) işi durdurmaz, atlanır.
        done++;
        failed++;
        onProgress({ done, total, page, status: 'failed' });
        continue;
      }
      let result;
      let threw = false;
      try {
        result = await manager.enqueue({
          bookId,
          page,
          image: shot.image,
          width: shot.width,
          height: shot.height,
        });
      } catch {
        threw = true;
        result = null;
      }
      done++;
      if (threw) {
        // Motor hatası: sayfa başarısız sayılır, akış sürer (iptal ile karıştırılmaz).
        failed++;
        onProgress({ done, total, page, status: 'failed' });
        continue;
      }
      if (result === null) {
        // Kuyruk iptal nedeniyle null döndürdü: döngüyü burada bitir.
        onProgress({ done, total, page, status: 'cancelled' });
        return { total, done, skipped, processed, failed, cancelled: true };
      }
      processed++;
      onProgress({ done, total, page, status: 'done' });
      if (typeof onPageDone === 'function') {
        try {
          await onPageDone(page, result);
        } catch {
          // Uygulama hatası toplu işi durdurmaz
        }
      }
    }

    onProgress({ done, total, page: 0, status: 'finished' });
    return { total, done, skipped, processed, failed, cancelled: false };
  }

  const api = { normalizeRange, runBatchOcr };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.BookOcrBatch = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
