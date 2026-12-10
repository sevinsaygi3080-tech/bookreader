// OCR sayfa durumu kararları (saf): otomatik OCR tetikleme planı, önbellek katmanı
// kapısı ve sonuç kelime kontrolü. Set takibi + motor yürütmesi renderer'dadır.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedOcrPageState = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // Otomatik OCR planı: yönetici/kitap kimliği yoksa kapalı; sayfa taranmış
    // işaretli değilse ya da bu oturumda zaten tetiklendiyse atlanır.
    // (Başarısızlıkta tetik işareti renderer'da kaldırılır; sonraki seçimde yeniden denenir.)
    function planAutoOcr({ hasManager = false, hasBookId = false, isScanned = false, alreadyTriggered = false } = {}) {
        if (!hasManager || !hasBookId) return 'skip-unavailable';
        if (!isScanned) return 'skip-not-scanned';
        if (alreadyTriggered) return 'skip-already-triggered';
        return 'run';
    }

    // Önbellekteki OCR katmanının uygulanma kapısı (metin katmanı render'ındaki iki nokta).
    function planCachedOverlay({ scanned = false, hasManager = false, hasBookId = false } = {}) {
        if (!scanned) return 'skip-not-scanned';
        if (!hasManager || !hasBookId) return 'skip-unavailable';
        return 'apply';
    }

    // Tanıma sonucunda uygulanabilir kelime var mı? (iptal/boş sonuç false)
    function hasOcrWords(result) {
        return Array.isArray(result?.words) && result.words.length > 0;
    }

    return { planAutoOcr, planCachedOverlay, hasOcrWords };
});
