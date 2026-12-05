// Yazdırma sayfa aralığı ayrıştırma (saf mantık).
// Girdi: "1-3, 5, 8-10" gibi virgülle ayrılmış sayfa/aralık listesi + toplam sayfa sayısı.
// Çıktı: { ranges: [{ from, to }, ...], error } — from/to 1 tabanlı ve [1, total] içinde.
// Boş girdi veya tümü geçersizse ranges boş döner (tümü yazdır demektir); hatalı jeton error'dadır.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedPrintRange = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    function parse(input, totalPages) {
        const total = Math.floor(Number(totalPages));
        const text = String(input ?? '').trim();
        if (!text) return { ranges: [], error: null }; // boş = tüm sayfaler
        if (!Number.isFinite(total) || total < 1) return { ranges: [], error: null };
        const ranges = [];
        const seen = new Set();
        for (const tokenRaw of text.split(',')) {
            const token = tokenRaw.trim();
            if (!token) continue;
            const m = token.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
            if (!m) return { ranges: [], error: token };
            let from = parseInt(m[1], 10);
            let to = m[2] !== undefined ? parseInt(m[2], 10) : from;
            if (from > to) { const t = from; from = to; to = t; } // "5-2" -> "2-5"
            from = Math.max(1, from);
            to = Math.min(total, to);
            if (from > to) continue; // aralık tamamen sayfa sınırının dışında
            const key = from + '-' + to;
            if (seen.has(key)) continue; // yinelenen aralık
            seen.add(key);
            ranges.push({ from, to });
        }
        ranges.sort((a, b) => a.from - b.from || a.to - b.to);
        return { ranges, error: null };
    }

    return { parse };
});
