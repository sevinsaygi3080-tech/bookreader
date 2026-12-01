// EPUB iframe'i ve odak yönetimi için erişilebilirlik yardımcıları (saf, test edilir).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedEpubA11y = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    function normalizeLang(value) {
        const lang = String(value == null ? '' : value)
            .trim()
            .replace('_', '-');
        return /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(lang) ? lang : 'tr';
    }

    function iframeAttributes({ title, language, direction } = {}) {
        const name = String(title == null ? '' : title).trim();
        return {
            title: name ? `EPUB içeriği: ${name}` : 'EPUB içeriği',
            lang: normalizeLang(language),
            dir: String(direction || '').toLowerCase() === 'rtl' ? 'rtl' : 'ltr',
        };
    }

    function focusTarget(format) {
        return format === 'pdf' ? '#pdf-container' : '#epub-container iframe';
    }

    return { normalizeLang, iframeAttributes, focusTarget };
});
