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

    return { buildPageMap };
});
