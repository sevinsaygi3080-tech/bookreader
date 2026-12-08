// Minyatür paneli vurgu haritası: sayfa -> { count, color } (saf, doğrudan test edilir).
// PdfViewer.#updateThumbHighlights bunu kullanarak minyatürlere rozet koyar.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedHighlightMap = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // highlights: [{ page, color, ... }] -> Map<pageNumber, { count, color }>
    // Bir sayfadaki ilk vurgunun rengi rozet rengi olur; count o sayfadaki kayıt sayısıdır.
    // Geçersiz kayıtlar (sayfa yok / tam sayı değil / < 1) atlanır; dizi değilse boş döner.
    function buildPageMap(highlights) {
        const map = new Map();
        if (!Array.isArray(highlights)) return map;
        for (const h of highlights) {
            const page = Number(h?.page);
            if (!Number.isInteger(page) || page < 1) continue;
            const entry = map.get(page) || { count: 0, color: null };
            entry.count++;
            if (!entry.color && h.color) entry.color = String(h.color);
            map.set(page, entry);
        }
        return map;
    }

    // EPUB CFI'sinden spine dizini: epubcfi(/6/N!...) -> (N - 4) / 2 (geçersizse -1).
    // epub.js ilk spine kalemini /6/4! olarak adresler; her sonrakine +2 eklenir.
    function spineIndexFromCfi(cfi) {
        if (typeof cfi !== 'string') return -1;
        const m = cfi.match(/^epubcfi\(\/6\/(\d+)/);
        if (!m) return -1;
        const idx = (Number(m[1]) - 4) / 2;
        return Number.isInteger(idx) && idx >= 0 ? idx : -1;
    }

    // EPUB TOC rozeti: highlights [{ cfi, color }], spineHrefs spine sırasındaki href dizisi
    // -> Map<href, { count, color }>. Dizini çözülemeyen kayıtlar atlanır.
    function buildHrefMap(highlights, spineHrefs) {
        const map = new Map();
        if (!Array.isArray(highlights) || !Array.isArray(spineHrefs)) return map;
        for (const h of highlights) {
            const idx = spineIndexFromCfi(h?.cfi);
            const href = idx >= 0 ? spineHrefs[idx] : undefined;
            if (!href) continue;
            const entry = map.get(href) || { count: 0, color: null };
            entry.count++;
            if (!entry.color && h.color) entry.color = String(h.color);
            map.set(href, entry);
        }
        return map;
    }

    return { buildPageMap, spineIndexFromCfi, buildHrefMap };
});
