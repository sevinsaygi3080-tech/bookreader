// Arama sonuçlarını kullanıcıya dönük biçimlere çeviren saf yardımcı.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedSearchExport = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    function csvCell(value) {
        return `"${String(value ?? '').replace(/"/g, '""')}"`;
    }

    function toMarkdown({ query = '', book = '', results = [] } = {}) {
        const lines = [
            `# Arama Sonuçları — ${query}`,
            '',
            `Kitap: ${book || 'bilinmiyor'}`,
            `Tarih: ${new Date().toISOString()}`,
            `Toplam: ${results.length}`,
            '',
        ];
        const byPage = new Map();
        results.forEach(r => {
            if (!byPage.has(r.page)) byPage.set(r.page, []);
            byPage.get(r.page).push(r);
        });
        [...byPage.keys()].sort((a, b) => a - b).forEach(page => {
            lines.push(`## Sayfa ${page}`);
            byPage.get(page).forEach((r, i) => {
                lines.push(`${i + 1}. ${r.text}`);
            });
            lines.push('');
        });
        return lines.join('\n');
    }

    function toCsv({ query = '', book = '', results = [] } = {}) {
        const lines = ['page,index,text,book,query'];
        results.forEach(r => {
            lines.push([r.page, r.index ?? 1, csvCell(r.text), csvCell(book), csvCell(query)].join(','));
        });
        return lines.join('\n');
    }

    return { toMarkdown, toCsv, csvCell };
});
