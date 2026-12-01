// PDF sayfalarında arama döngüsü: ilerleme, önbellek, iptal ve sonuç toplama.
// PdfViewer.searchText ve testler aynı modülü kullanır; DOM/pdf.js bağımlılığı yoktur.
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const text = node ? require('./text.js') : root && root.SharedText;
    const matches = node ? require('./search-matches.js') : root && root.SharedSearchMatches;
    const api = factory(
        text ? text.trLower : (value) => String(value ?? '').toLowerCase(),
        matches ? matches.findMatches : null
    );
    if (node) module.exports = api;
    if (root) root.SharedSearchPages = api;
})(
    typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this,
    function (trLower, defaultFindMatches) {
        function abortError() {
            return new DOMException('Arama iptal edildi', 'AbortError');
        }

        /**
         * ctx:
         *  - totalPages, textCache (Map), getPageText(pageNum) -> Promise<string>
         *  - findMatches (opsiyonel), validateFn(matchedText, query, pageNum, index)
         *  - logger (opsiyonel), yieldFn(ms) -> Promise
         * options: wholeWord, validate, debug, signal, onProgress
         */
        async function searchPages(ctx, query, options = {}) {
            const {
                totalPages = 0,
                textCache = new Map(),
                getPageText = null,
                findMatches = defaultFindMatches,
                validateFn = null,
                logger = null,
                yieldFn = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
            } = ctx || {};
            const {
                wholeWord = false,
                validate = false,
                debug = false,
                signal = null,
                onProgress = null,
            } = options || {};

            const results = [];
            const queryLower = trLower(query).trim();
            if (!queryLower || typeof getPageText !== 'function' || typeof findMatches !== 'function') {
                return results;
            }
            if (debug) logger?.log?.(`[PDFViewer] Searching for: "${query}"`);

            for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
                if (signal?.aborted) throw abortError();

                // Sayfa metni kitap açıkken bir kez çıkarılır; ikinci aramada yeniden okunmaz
                let pageText = textCache.get(pageNum);
                if (pageText === undefined) {
                    pageText = await getPageText(pageNum);
                    textCache.set(pageNum, pageText);
                }
                onProgress?.({ done: pageNum, total: totalPages, page: pageNum });

                const found = findMatches(pageText, query, queryLower, {
                    wholeWord,
                    validate,
                    validateFn,
                    pageNum,
                });
                if (found.length > 0) {
                    results.push({
                        page: pageNum,
                        matches: found,
                        pageText,
                        totalMatches: found.length,
                    });
                }

                // Uzun kitaplarda iptal tıklamasının işlenmesi için arada bir event loop'a izin ver
                if (pageNum % 5 === 0) await yieldFn(0);
                if (signal?.aborted) throw abortError();
            }

            if (debug) {
                const totalMatches = results.reduce((sum, result) => sum + result.matches.length, 0);
                logger?.log?.(`[PDFViewer] Found ${totalMatches} matches in ${results.length} pages`);
            }
            return results;
        }

        return { searchPages, abortError };
    }
);
