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

    // Metin düğümleri + küçük harfli tam metin + iğne tek geçişte modellenir.
    // Mevcut vurgular dahil tüm düğümler sıra kaymasın diye listeye girer.
    function collectMatchData(textLayer, text, deps = {}) {
        const document = deps.document || globalThis.document;
        const NodeFilter = deps.NodeFilter || globalThis.NodeFilter;
        const needle = trLower(String(text || ''));
        if (!textLayer || !needle) return null;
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
        return { nodes, hay: trLower(full), needle };
    }

    // idx'teki eşleşmenin düğüm aralıkları; herhangi bir parçası zaten
    // vurguluysa null (o tekrar atlanır).
    function segmentsAt(data, idx) {
        const end = idx + data.needle.length;
        const overlapping = data.nodes.filter(n =>
            n.start + (n.node.textContent || '').length > idx && n.start < end);
        if (!overlapping.length || !overlapping.every(n => !n.highlighted)) return null;
        return overlapping.map((entry) => {
            const nEnd = entry.start + (entry.node.textContent || '').length;
            return {
                node: entry.node,
                startOff: Math.max(0, idx - entry.start),
                endOff: Math.min(nEnd, end) - entry.start,
            };
        });
    }

    // Tekrarın metin düğümü aralığını bulur: [{node, startOff, endOff}] (DOM değişmez).
    function collectSegments(textLayer, text, occurrence = 0, deps = {}) {
        const data = collectMatchData(textLayer, text, deps);
        if (!data) return [];
        const endLimit = data.hay.length - data.needle.length;
        let found = -1;
        let seen = 0;
        for (let from = 0; from <= endLimit;) {
            const idx = data.hay.indexOf(data.needle, from);
            if (idx === -1) break;
            if (seen === occurrence) {
                if (segmentsAt(data, idx)) { found = idx; break; }
            } else {
                seen++;
            }
            from = idx + 1;
        }
        if (found === -1) return [];
        return segmentsAt(data, found) || [];
    }

    // Tüm vurgusuz tekrarların aralık grupları (tek geçiş; üst sınır yok).
    function collectAllSegments(textLayer, text, deps = {}) {
        const data = collectMatchData(textLayer, text, deps);
        if (!data) return [];
        const groups = [];
        const endLimit = data.hay.length - data.needle.length;
        for (let from = 0; from <= endLimit;) {
            const idx = data.hay.indexOf(data.needle, from);
            if (idx === -1) break;
            const seg = segmentsAt(data, idx);
            if (seg) groups.push(seg);
            from = idx + 1;
        }
        return groups;
    }

    function wrapSegment(document, { node: target, startOff, endOff }) {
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

    function highlightOccurrence(textLayer, text, occurrence = 0, deps = {}) {
        const document = deps.document || globalThis.document;
        const ranges = collectSegments(textLayer, text, occurrence, deps);
        if (!ranges.length) return 0;

        // Sondan başa bölme: önceki aralıkların offsetleri bozulmasın
        for (let i = ranges.length - 1; i >= 0; i--) wrapSegment(document, ranges[i]);
        return 1;
    }

    // Tüm vurgusuz tekrarları tek geçişte sarar; sarılan tekrar sayısını döner.
    // Sondan başa sarma: aynı düğmedeki sonraki tekrarlar erken offsetleri bozmaz.
    function highlightAllOccurrences(textLayer, text, deps = {}) {
        const document = deps.document || globalThis.document;
        const groups = collectAllSegments(textLayer, text, deps);
        for (let g = groups.length - 1; g >= 0; g--) {
            for (let s = groups[g].length - 1; s >= 0; s--) wrapSegment(document, groups[g][s]);
        }
        return groups.length;
    }

    function toRange(document, seg) {
        const range = document.createRange();
        range.setStart(seg.node, seg.startOff);
        range.setEnd(seg.node, seg.endOff);
        return range;
    }

    // DOM'u değiştirmeden tekrarın Range'lerini döner (CSS Custom Highlight için).
    // epub.js CFI aralıkları çocuk dizinlerine bağlı olduğundan metin bölmek
    // onları bozar; Range nesneleri ağaca dokunmaz.
    function findHighlightRanges(textLayer, text, occurrence = 0, deps = {}) {
        const document = deps.document || globalThis.document;
        return collectSegments(textLayer, text, occurrence, deps).map(seg => toRange(document, seg));
    }

    // DOM'u değiştirmeden tüm tekrarların Range'lerini döner (tek geçiş; üst sınır yok).
    function findAllHighlightRanges(textLayer, text, deps = {}) {
        const document = deps.document || globalThis.document;
        return collectAllSegments(textLayer, text, deps)
            .flatMap(group => group.map(seg => toRange(document, seg)));
    }

    return { highlightOccurrence, findHighlightRanges, highlightAllOccurrences, findAllHighlightRanges };
});
