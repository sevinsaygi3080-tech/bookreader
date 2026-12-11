// Arama vurgusu: metin içindeki N'inci tekrarı konumlandırır.
// Saf modül — renderer'da global, Node testlerinde require ile kullanılır.
(function (root, factory) {
    const shared = (typeof module !== 'undefined' && module.exports)
        ? require('../shared/text.js')
        : (root.SharedText || {});
    const api = factory(shared);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SearchHighlight = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function (shared) {
    const trLower = shared.trLower;

    // Tekrarın metin düğümü aralığını bulur: [{node, startOff, endOff}] (DOM değişmez).
    function collectSegments(textLayer, text, occurrence = 0, deps = {}) {
        const document = deps.document || globalThis.document;
        const NodeFilter = deps.NodeFilter || globalThis.NodeFilter;
        const needle = trLower(String(text || ''));
        if (!textLayer || !needle) return [];

        // Tüm metin düğümleri (mevcut vurgular dahil) sıra kaymasın diye modellenir;
        // daha önce vurgulanmış bir aralığa denk gelen tekrar atlanır.
        const nodes = [];
        let full = '';
        const walker = document.createTreeWalker(textLayer, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
            nodes.push({
                node,
                start: full.length,
                highlighted: !!node.parentElement?.closest('.search-highlight'),
            });
            full += node.textContent || '';
        }

        const hay = trLower(full);
        const endLimit = hay.length - needle.length;
        let found = -1;
        let seen = 0;
        for (let from = 0; from <= endLimit;) {
            const idx = hay.indexOf(needle, from);
            if (idx === -1) break;
            if (seen === occurrence) {
                const end = idx + needle.length;
                const overlapping = nodes.filter(n =>
                    n.start + (n.node.textContent || '').length > idx && n.start < end);
                if (overlapping.length > 0 && overlapping.every(n => !n.highlighted)) {
                    found = idx;
                    break;
                }
            } else {
                seen++;
            }
            from = idx + 1;
        }
        if (found === -1) return [];

        const end = found + needle.length;
        const ranges = [];
        for (const entry of nodes) {
            const nEnd = entry.start + (entry.node.textContent || '').length;
            if (nEnd <= found || entry.start >= end) continue;
            ranges.push({
                node: entry.node,
                startOff: Math.max(0, found - entry.start),
                endOff: Math.min(nEnd, end) - entry.start,
            });
        }
        return ranges;
    }

    function highlightOccurrence(textLayer, text, occurrence = 0, deps = {}) {
        const document = deps.document || globalThis.document;
        const ranges = collectSegments(textLayer, text, occurrence, deps);
        if (!ranges.length) return 0;

        // Sondan başa bölme: önceki aralıkların offsetleri bozulmasın
        for (let i = ranges.length - 1; i >= 0; i--) {
            const { node: target, startOff, endOff } = ranges[i];
            const mid = startOff > 0 ? target.splitText(startOff) : target;
            if (endOff - startOff < mid.length) mid.splitText(endOff - startOff);

            const highlight = document.createElement('span');
            highlight.className = 'search-highlight';
            highlight.style.cssText = `
                background-color: #ffeb3b !important;
                color: #000 !important;
                padding: 2px 1px !important;
                border-radius: 2px !important;
                font-weight: bold !important;
                box-shadow: 0 0 0 1px #ffc107 !important;
                cursor: text;
                user-select: text;
                -webkit-user-select: text;
                pointer-events: auto;
                display: inline;
            `;
            mid.parentNode.insertBefore(highlight, mid);
            highlight.appendChild(mid);
        }
        return ranges.length ? 1 : 0;
    }

    // DOM'u değiştirmeden tekrarın Range'lerini döner (CSS Custom Highlight için).
    // epub.js CFI aralıkları çocuk dizinlerine bağlı olduğundan metin bölmek
    // onları bozar; Range nesneleri ağaca dokunmaz.
    function findHighlightRanges(textLayer, text, occurrence = 0, deps = {}) {
        const document = deps.document || globalThis.document;
        return collectSegments(textLayer, text, occurrence, deps).map(seg => {
            const range = document.createRange();
            range.setStart(seg.node, seg.startOff);
            range.setEnd(seg.node, seg.endOff);
            return range;
        });
    }

    return { highlightOccurrence, findHighlightRanges };
});
