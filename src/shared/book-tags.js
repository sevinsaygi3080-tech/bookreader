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

    // Etiket kullanım sayıları: çokluk azalan, aynı çoklukta alfabetik (tr).
    function tagCounts(books) {
        const counts = new Map();
        for (const book of books || []) {
            for (const tag of parseTags(book?.tags)) {
                counts.set(tag, (counts.get(tag) || 0) + 1);
            }
        }
        return [...counts.entries()]
            .map(([tag, count]) => ({ tag, count }))
            .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'tr'));
    }

    // Tek kitabın etiket listesinde yeniden adlandırma (saf): hedef zaten varsa
    // yineleneni bırakmaz; yeni ad boşsa eski etiket listeden düşer.
    function renameInTags(tags, oldTag, newTag) {
        const from = normalizeTag(oldTag);
        const to = normalizeTag(newTag);
        const list = parseTags(tags);
        if (!from) return list;
        if (!to) return list.filter((tag) => tag !== from);
        return parseTags(list.map((tag) => (tag === from ? to : tag)));
    }

    return { parseTags, filterByTag, normalizeTag, tagCounts, renameInTags };
});
