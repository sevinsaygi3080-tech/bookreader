// Okuma ilerlemesi: konumdan okunmuş yüzdeyi hesaplar (saf mantık, DOM yok).
// PDF: sayfa / toplam sayfa. EPUB: epub.js location.start.percentage (0..1) veya CFI yüzdesi.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedReadingProgress = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    function clampPercent(value) {
        const n = Number(value);
        if (!Number.isFinite(n)) return 0;
        return Math.max(0, Math.min(100, Math.round(n)));
    }

    // percentage: 0..1 (epub.js) veya 0..100 (kayıtlı alan) olabilir; her ikisini de normalize eder.
    function percentFromPosition(position, totalPages) {
        if (!position) return 0;
        const rawPercentage = Number(position.percentage);
        if (Number.isFinite(rawPercentage) && rawPercentage > 0) {
            return clampPercent(rawPercentage <= 1 ? rawPercentage * 100 : rawPercentage);
        }
        const page = Number(position.page);
        const total = Number(totalPages) || Number(position.totalPages);
        if (Number.isFinite(page) && Number.isFinite(total) && total > 0 && page > 0) {
            return clampPercent((page / total) * 100);
        }
        return 0;
    }

    function describe(percent) {
        const pct = clampPercent(percent);
        if (pct <= 0) return 'Okuma henüz başlamadı';
        if (pct >= 100) return 'Kitap tamamlandı';
        return `%${pct} okundu`;
    }

    // İlerleme çubuğu üzerindeki vurgu işaretleri: [{ percent, color }], yüzeye göre sıralı
    // ve yinelenmez. resolvePercent(h) -> 0..100 arası sayı veya null (çözülemezse işaret konmaz).
    function markerPercents(highlights, resolvePercent) {
        if (!Array.isArray(highlights) || typeof resolvePercent !== 'function') return [];
        const seen = new Set();
        const out = [];
        for (const h of highlights) {
            const raw = Number(resolvePercent(h));
            if (!Number.isFinite(raw)) continue;
            const percent = Math.max(0, Math.min(100, Math.round(raw * 10) / 10));
            const key = String(percent);
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({ percent, color: h?.color ? String(h.color) : null });
        }
        out.sort((a, b) => a.percent - b.percent);
        return out;
    }

    return { clampPercent, percentFromPosition, describe, markerPercents };
});
