// ISBN ayrıştırma (saf): EPUB dc:identifier ve PDF XMP değerlerinden normalize ISBN
// üretir. Şekil denetimi yapılır (10/13 karakter); sağlama hanesi zorlanmaz (basılı
// ISBN'lerde hatalı sağlama görülebilir; kayıt servisi yine de çözer).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedBookIsbn = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    function normalizeIsbn(value) {
        if (value == null) return null;
        let s = String(value).trim();
        s = s.replace(/^urn:isbn:/i, '').replace(/^isbn(?:-1[03])?\s*:?\s*/i, '');
        s = s.replace(/[\s-]/g, '').toUpperCase();
        if (/^\d{9}[\dX]$/.test(s)) return s; // ISBN-10
        if (/^\d{13}$/.test(s)) return s; // ISBN-13
        return null;
    }

    // epub.js identifiers: [{ scheme, identifier }] veya düz dizeler olabilir.
    function isbnFromIdentifiers(identifiers) {
        if (!Array.isArray(identifiers)) return null;
        let fallback = null;
        for (const entry of identifiers) {
            const raw = typeof entry === 'string' ? entry : (entry?.identifier ?? entry?.value);
            const scheme = String(
                (entry && typeof entry === 'object' ? entry.scheme : '') || ''
            ).toLowerCase();
            const isbn = normalizeIsbn(raw);
            if (!isbn) continue;
            if (scheme.includes('isbn')) return isbn;
            if (!fallback) fallback = isbn;
        }
        return fallback;
    }

    // dc:identifier değerleri (dize veya dizi; urn:isbn: önekli olabilir).
    function isbnFromDcIdentifiers(values) {
        const list = Array.isArray(values) ? values : [values];
        for (const v of list) {
            const isbn = normalizeIsbn(v);
            if (isbn) return isbn;
        }
        return null;
    }

    return { normalizeIsbn, isbnFromIdentifiers, isbnFromDcIdentifiers };
});
