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
    return { trLower };
});
