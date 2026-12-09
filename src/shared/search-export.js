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

    // Kitaplık geneli arama: sonuçlar kitap -> sayfa sırasıyla gruplandırılır.
    function toLibraryMarkdown({ query = '', results = [] } = {}) {
        const lines = [
            `# Arama Sonuçları (Kitaplık) — ${query}`,
            '',
            `Tarih: ${new Date().toISOString()}`,
            `Toplam: ${results.length}`,
            '',
        ];
        const byBook = new Map();
        results.forEach(r => {
            const book = r.book || 'bilinmiyor';
            if (!byBook.has(book)) byBook.set(book, []);
            byBook.get(book).push(r);
        });
        for (const [book, bookResults] of byBook.entries()) {
            lines.push(`## ${book}`, '');
            const byPage = new Map();
            bookResults.forEach(r => {
                if (!byPage.has(r.page)) byPage.set(r.page, []);
                byPage.get(r.page).push(r);
            });
            [...byPage.keys()].sort((a, b) => a - b).forEach(page => {
                lines.push(`### Sayfa ${page}`);
                byPage.get(page).forEach((r, i) => lines.push(`${i + 1}. ${r.text}`));
                lines.push('');
            });
        }
        return lines.join('\n');
    }

    function toLibraryCsv({ query = '', results = [] } = {}) {
        const lines = ['book,page,index,text,query'];
        results.forEach(r => {
            lines.push([csvCell(r.book || ''), r.page, r.index ?? 1, csvCell(r.text), csvCell(query)].join(','));
        });
        return lines.join('\n');
    }

    return { toMarkdown, toCsv, csvCell, toLibraryMarkdown, toLibraryCsv };
});
