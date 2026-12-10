// Arama durumu kararları (saf): sonuç planı, sayaç metni, aktif arama kararı ve
// temizlenmiş durum. EpubViewer + PdfViewer aynı kuralları kullanır; DOM/synth
// yürütmesi renderer'da kalır.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedSearchState = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const MAX_RESULTS = 200;

    function capResults(results, max = MAX_RESULTS) {
        return Array.isArray(results) ? results.slice(0, max) : [];
    }

    function hasResults(results) {
        return Array.isArray(results) && results.length > 0;
    }

    function initialIndex(count) {
        const n = Number(count);
        return Number.isFinite(n) && n > 0 ? 0 : -1;
    }

    // Sayaç metni: sonuç yoksa "0/0"; indeks sınırlara kırpılır (1 tabanlı gösterim).
    function counterText(index, count) {
        const c = Number(count);
        if (!Number.isFinite(c) || c < 1) return '0/0';
        let i = Math.floor(Number(index));
        if (!Number.isFinite(i) || i < 0) i = 0;
        if (i >= c) i = c - 1;
        return `${i + 1}/${c}`;
    }

    // PdfViewer R6: aktif arama yalnızca sonuç varsa tutulur (yeniden render'da uygulanır).
    function activeSearch(results) {
        return hasResults(results) ? { results } : null;
    }

    function clearedState() {
        return { query: '', results: [], index: -1 };
    }

    // EpubViewer arama sonucu planı: kırpılmış liste + ilk indeks + sayaç.
    function planResults(results, max = MAX_RESULTS) {
        const capped = capResults(results, max);
        const index = initialIndex(capped.length);
        return {
            results: capped,
            index,
            hasResults: capped.length > 0,
            counter: counterText(index, capped.length),
        };
    }

    return { MAX_RESULTS, capResults, hasResults, initialIndex, counterText, activeSearch, clearedState, planResults };
});
