// Kitap etiketleri: ayrıştırma, normalizasyon ve filtreleme (saf, test edilebilir).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedBookTags = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    function normalizeTag(value) {
        return String(value ?? '')
            .trim()
            .toLocaleLowerCase('tr')
            .slice(0, 30);
    }

    function parseTags(value) {
        const input = Array.isArray(value) ? value.join(',') : String(value ?? '');
        const seen = new Set();
        const tags = [];
        for (const part of input.split(',')) {
            const tag = normalizeTag(part);
            if (tag && !seen.has(tag) && tags.length < 10) {
                seen.add(tag);
                tags.push(tag);
            }
        }
        return tags;
    }

    function filterByTag(books, tag) {
        const wanted = normalizeTag(tag);
        if (!wanted) return (books || []).slice();
        return (books || []).filter((book) => parseTags(book?.tags).includes(wanted));
    }

    return { parseTags, filterByTag, normalizeTag };
});
