// Derin bağlantılar: epubviewer://open/<bookId>?page=<n>&cfi=<cfi>
// Ayrıştırma (main süreç) ve üretim (renderer) saf fonksiyonlar — her iki taraf da
// aynı kuralları SharedDeepLink üzerinden uygular; davranış testleri test/deep-link.test.js.
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const api = factory();
    if (node) module.exports = api;
    if (root) root.SharedDeepLink = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const PROTOCOL = 'epubviewer:';

    // url -> { bookId, page, cfi } | null (geçersiz protokol/biçim)
    // Not: özel şemalarda bookId yoldadır (epubviewer://open/<bookId> -> host 'open', path '/<bookId>')
    function parse(url) {
        try {
            const u = new URL(String(url || ''));
            if (u.protocol !== PROTOCOL) return null;
            const parts = `${u.hostname}/${u.pathname}`.split('/').filter(Boolean); // open/<bookId>
            if (parts[0] !== 'open' || !parts[1]) return null;
            const bookId = decodeURIComponent(parts[1]);
            const page = u.searchParams.get('page');
            const cfi = u.searchParams.get('cfi');
            const pageNum = page ? Number(page) : null;
            return {
                bookId,
                page: Number.isFinite(pageNum) ? pageNum : null,
                cfi: cfi ? decodeURIComponent(cfi) : null,
            };
        } catch (e) {
            return null;
        }
    }

    // bookId + konum -> paylaşılabilir epubviewer:// bağlantısı | null
    function build(bookId, pos = {}) {
        if (bookId === undefined || bookId === null || bookId === '') return null;
        const params = new URLSearchParams();
        if (pos.page) params.set('page', String(pos.page));
        if (pos.cfi) params.set('cfi', String(pos.cfi));
        const qs = params.toString();
        return `${PROTOCOL}//open/${encodeURIComponent(String(bookId))}${qs ? '?' + qs : ''}`;
    }

    // bir URL'nin derin bağlantı olup olmadığını belirtir (argv/open-url filtreleri için)
    function isDeepLinkUrl(url) {
        return String(url || '').startsWith('epubviewer://');
    }

    return { PROTOCOL, parse, build, isDeepLinkUrl };
});
