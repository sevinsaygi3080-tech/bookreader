// PDF sayfa metni içinde arama eşleşmelerini bulan saf yardımcı.
// PdfViewer.searchText ve testler aynı modülü kullanır.
(function (root, factory) {
    const shared = (typeof module !== 'undefined' && module.exports)
        ? require('./text.js')
        : (root.SharedText || {});
    const api = factory(shared);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedSearchMatches = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function (shared) {
    const trLower = shared.trLower;

    function findMatches(pageText, query, queryLower, { wholeWord = false, validate = false, validateFn = null, pageNum = 0 } = {}) {
        const matches = [];
        if (!pageText || !queryLower) return matches;
        let startIndex = 0;
        let candidateIndex = 0;
        while (true) {
            const index = trLower(pageText).indexOf(queryLower, startIndex);
            if (index === -1) break;
            const matchedText = pageText.substring(index, index + query.length);
            candidateIndex++;
            if (wholeWord) {
                const charBefore = index > 0 ? pageText[index - 1] : ' ';
                const charAfter = index + query.length < pageText.length ? pageText[index + query.length] : ' ';
                const wordBoundary = /\s/.test(charBefore) && /\s/.test(charAfter);
                if (!wordBoundary) { startIndex = index + 1; continue; }
            }
            const consistency = validate && typeof validateFn === 'function'
                ? validateFn(matchedText, query, pageNum, candidateIndex)
                : { valid: true };
            if (!consistency.valid) { startIndex = index + 1; continue; }
            matches.push({ index, text: matchedText, validation: consistency });
            startIndex = index + 1;
        }
        return matches;
    }

    return { findMatches };
});
