// Türkçe duyarlı küçük harf: İ→i, I→ı. JS toLowerCase() 'İ'yi "i" + U+0307 yapar.
// Hem CommonJS (main) hem klasik script (renderer) olarak kullanılabilir.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedText = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    function trLower(str) {
        return String(str ?? '').replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();
    }

    // EPUB bölümü (XHTML) veya OCR çıktısından düz arama metni çıkarır.
    // Etiketleri/ayıracı boşlukla değiştirir, yaygın HTML varlıklarını çözer.
    function stripMarkup(html) {
        return String(html ?? '')
            .replace(/<!\[CDATA\[|\]\]>/g, '')
            .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/&nbsp;/g, ' ')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'")
            .replace(/\s+/g, ' ')
            .trim();
    }
    return { trLower, stripMarkup };
});
