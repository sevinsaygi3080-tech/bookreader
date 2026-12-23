// DOI ayrıştırma (saf): EPUB dc:identifier ve PDF XMP değerlerinden normalize DOI
// üretir. https://doi.org/10.5281/zenodo.25546885, dx.doi.org/... veya doi:10.x/... kabul edilir.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedBookDoi = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    function normalizeDoi(value) {
        if (value == null) return null;
        let s = String(value).trim();
        s = s.replace(/^(?:https?:\/\/)?(?:dx\.)?doi\.org\//i, '');
        s = s.replace(/^doi\s*:\s*/i, '');
        s = s.replace(/[.,;)\]]+$/, '');
        if (s.length > 255) return null;
        return /^10\.\d{4,9}\/\S+$/i.test(s) ? s : null;
    }

    // epub.js identifiers: [{ scheme, identifier }] veya düz dizeler olabilir.
    function doiFromIdentifiers(identifiers) {
        if (!Array.isArray(identifiers)) return null;
        let fallback = null;
        for (const entry of identifiers) {
            const raw = typeof entry === 'string' ? entry : (entry?.identifier ?? entry?.value);
            const scheme = String(
                (entry && typeof entry === 'object' ? entry.scheme : '') || ''
            ).toLowerCase();
            const doi = normalizeDoi(raw);
            if (!doi) continue;
            if (scheme.includes('doi')) return doi;
            if (!fallback) fallback = doi;
        }
        return fallback;
    }

    // dc:identifier değerleri (dize veya dizi).
    function doiFromDcIdentifiers(values) {
        const list = Array.isArray(values) ? values : [values];
        for (const v of list) {
            const doi = normalizeDoi(v);
            if (doi) return doi;
        }
        return null;
    }

    // DataCite / Crossref yanıtını ortak { title, author, subjects } biçimine çevirir (saf).
    function parseDoiResponse(json, provider = 'datacite') {
        if (provider === 'crossref') {
            const m = json?.message;
            if (!m) return null;
            return {
                title: String(Array.isArray(m.title) ? (m.title[0] || '') : (m.title || '')),
                author: (Array.isArray(m.author) ? m.author : []).slice(0, 5)
                    .map(a => [a.given, a.family].filter(Boolean).join(' ')).filter(Boolean).join(', '),
                subjects: (Array.isArray(m.subject) ? m.subject : []).slice(0, 8).map(String),
            };
        }
        const a = json?.data?.attributes;
        if (!a) return null;
        return {
            title: String(a.titles?.[0]?.title || ''),
            author: (Array.isArray(a.creators) ? a.creators : []).slice(0, 5)
                .map(c => String(c.name || '')).filter(Boolean).join(', '),
            subjects: (Array.isArray(a.subjects) ? a.subjects : [])
                .map(s => String(s?.subject || s)).filter(Boolean).slice(0, 8),
        };
    }

    return { normalizeDoi, doiFromIdentifiers, doiFromDcIdentifiers, parseDoiResponse };
});
