// Kitap açma hedef planı (saf): derin bağlantı / genel arama hedefini sıralı
// yürütme adımlarına çevirir. Yürütme (goToPage/display/focusHighlight) renderer'dadır.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedOpenFlow = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // EPUB sayfa numarasını (1 tabanlı) spine href'ine çevirir; yoksa null.
    function spineHrefAt(spineHrefs, page) {
        const p = Number(page);
        if (!Number.isInteger(p) || p < 1 || !Array.isArray(spineHrefs)) return null;
        const href = spineHrefs[p - 1];
        return typeof href === 'string' && href ? href : null;
    }

    // Hedef planı: sayfa (>0) varsa CFI'a bakılmaz (mevcut öncelik korunur);
    // vurgu odağı gezinmeden bağımsız olarak sona eklenir (PDF grup kimliği, EPUB CFI).
    function planOpenTarget({ format = '', target = null, spineHrefs = [] } = {}) {
        const steps = [];
        const page = Number(target?.page);
        if (Number.isFinite(page) && page > 0) {
            if (format === 'pdf') {
                steps.push({ kind: 'page', page });
            } else if (format === 'epub') {
                const href = spineHrefAt(spineHrefs, page);
                if (href) steps.push({ kind: 'href', href });
            }
        } else if (format === 'epub' && typeof target?.cfi === 'string' && target.cfi) {
            steps.push({ kind: 'cfi', cfi: target.cfi });
        }
        const highlight = target?.highlight;
        if (typeof highlight === 'string' && highlight) {
            if (format === 'pdf') steps.push({ kind: 'focus-pdf-highlight', groupId: highlight });
            else if (format === 'epub') steps.push({ kind: 'focus-epub-highlight', cfi: highlight });
        }
        return steps;
    }

    // Açık konum tam bir EPUB vurgusunun başlangıcıysa o CFI'ı döndürür (bağlantı paritesi).
    function epubHighlightForPosition(pos, highlights) {
        const cfi = pos?.cfi;
        if (typeof cfi !== 'string' || !cfi || !Array.isArray(highlights)) return null;
        return highlights.some((h) => h?.cfi === cfi) ? cfi : null;
    }

    return { spineHrefAt, planOpenTarget, epubHighlightForPosition };
});
