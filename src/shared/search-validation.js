// Ana süreçteki arama sonucu günlükleme doğrulaması (saf mantık).
// Aynı kurallar test/oracle tarafından da kullanılır; Electron bağımlılığı yoktur.
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const text = node ? require('./text.js') : root && root.SharedText;
    const api = factory(text ? text.trLower : (v) => String(v ?? '').toLowerCase());
    if (node) module.exports = api;
    if (root) root.SharedSearchValidation = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function (trLower) {
    function validateSearchResults(query, results) {
        const issues = [];
        const queryLower = trLower(query);

        (Array.isArray(results) ? results : []).forEach((result, index) => {
            // 1) Metin aranan kelimeyi içermeli
            if (!trLower(result?.text).includes(queryLower)) {
                issues.push({
                    index: index + 1,
                    type: 'MISMATCH',
                    message: `Sonuç ${index + 1}: Metin aranan kelimeyi içermiyor`,
                    query,
                    found: result?.text,
                });
            }
            // 2) Sayfa numarası geçerli olmalı
            if (!result?.page || result.page < 1) {
                issues.push({
                    index: index + 1,
                    type: 'INVALID_PAGE',
                    message: `Sonuç ${index + 1}: Geçersiz sayfa numarası (${result?.page})`,
                    page: result?.page,
                });
            }
            // 3) Metin boş olmamalı
            if (!result?.text || !String(result.text).trim()) {
                issues.push({
                    index: index + 1,
                    type: 'EMPTY_TEXT',
                    message: `Sonuç ${index + 1}: Metin boş`,
                });
            }
        });

        return issues;
    }

    return { validateSearchResults };
});
