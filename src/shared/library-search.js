// Kitaplık geneli arama koordinatörü (saf mantık): her kitap için mevcut SharedSearchPages
// motorunu kullanır, sonuçlara kitap bilgisi/ bağlam ekler, ilerleme ve iptal destekler.
// PDF/EPUB çıkarımı çağıran (renderer) tarafından enjekte edilir; burada DOM/pdf.js yoktur.
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const pages = node ? require('./search-pages.js') : root && root.SharedSearchPages;
    const api = factory(pages || { searchPages: async () => [], abortError: () => new Error('iptal') });
    if (node) module.exports = api;
    if (root) root.SharedLibrarySearch = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function (pagesMod) {
    const { searchPages, abortError } = pagesMod;

    function withTimeout(promise, ms, label) {
        let timer = null;
        return Promise.race([
            promise,
            new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error(`${label} zaman aşımı (${ms} ms)`)), ms);
            }),
        ]).finally(() => clearTimeout(timer));
    }

    function excerpt(pageText, match) {
        const text = String(pageText ?? '');
        const index = Math.max(0, match?.index || 0);
        const start = Math.max(0, index - 40);
        const end = Math.min(text.length, index + (match?.text?.length || 0) + 60);
        return (start > 0 ? '…' : '') + text.slice(start, end).replace(/\s+/g, ' ').trim() + (end < text.length ? '…' : '');
    }

    // ctx: books, query, options {wholeWord, validate}, getTotalPages(book), getPageText(book,page),
    //      closeBook(book), onProgress({done,total,bookId,found}), signal, logger,
    //      index (opsiyonel SharedSearchIndex: kalıcı sayfa metni önbelleği)
    async function searchLibrary(ctx) {
        const {
            books = [], query = '', options = {}, getTotalPages, getPageText,
            closeBook = null, onProgress = null, signal = null, logger = null,
            bookTimeoutMs = 30000, index = null,
        } = ctx || {};
        const results = [];
        const total = books.length;
        if (!String(query).trim() || typeof getTotalPages !== 'function' || typeof getPageText !== 'function') return results;

        for (let i = 0; i < books.length; i++) {
            if (signal?.aborted) throw abortError();
            const book = books[i];
            try {
                const pageCount = Math.max(0, Math.floor(Number(await withTimeout(getTotalPages(book), bookTimeoutMs, book.id)) || 0));
                if (!pageCount) continue;
                // Endeks varsa sayfa metni kalıcı önbellekten okunur (tekrar aramada pdf.js/epub.js çalışmaz).
                const getPageTextCached = index
                    ? (pageNum) => index.getPageText(book.id, book.fileHash, pageNum, (p) => getPageText(book, p))
                    : (pageNum) => getPageText(book, pageNum);
                const found = await withTimeout(searchPages({
                    totalPages: pageCount,
                    textCache: new Map(),
                    getPageText: getPageTextCached,
                    logger: logger || { log: () => {} },
                }, query, { ...options, signal }), bookTimeoutMs, `${book.id} arama`);
                for (const r of found) {
                    results.push({
                        bookId: book.id,
                        title: book.title || book.fileName || book.id,
                        format: book.format || 'pdf',
                        page: r.page,
                        excerpt: excerpt(r.pageText, r.matches[0]),
                        matchCount: r.totalMatches,
                    });
                }
                onProgress?.({ done: i + 1, total, bookId: book.id, found: found.length });
            } catch (err) {
                // Bozuk/eksik bir kitap tüm aramayı düşürmesin; diğer kitaplara devam et.
                if (err?.name === 'AbortError') throw err;
                logger?.log?.(`[Kitaplık araması] ${book.id} atlandı:`, err?.message || err);
                onProgress?.({ done: i + 1, total, bookId: book.id, found: 0, error: String(err?.message || err) });
            } finally {
                try { await closeBook?.(book); } catch (e) { logger?.log?.('closeBook hatası:', e?.message); }
            }
        }
        return results;
    }

    return { searchLibrary, excerpt };
});
