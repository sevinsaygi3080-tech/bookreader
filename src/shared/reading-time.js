// Tahmini okuma süresi: kelime sayısından dakika hesabı (saf mantık, 200 kelime/dk varsayım).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedReadingTime = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const DEFAULT_WPM = 200;

    function wordCount(text) {
        const t = String(text || '').trim();
        if (!t) return 0;
        return t.split(/\s+/).length;
    }

    // 0'dan büyük girdi yoksa 0; aksi halde en az 1 dakika.
    function estimateMinutes(wordCountValue, wpm = DEFAULT_WPM) {
        const words = Number(wordCountValue);
        const rate = Number(wpm) > 0 ? Number(wpm) : DEFAULT_WPM;
        if (!Number.isFinite(words) || words <= 0) return 0;
        return Math.max(1, Math.round(words / rate));
    }

    function format(minutes) {
        const m = Number(minutes);
        if (!Number.isFinite(m) || m <= 0) return '—';
        if (m < 60) return `yaklaşık ${m} dk`;
        const h = Math.floor(m / 60);
        const rest = m % 60;
        return rest ? `yaklaşık ${h} sa ${rest} dk` : `yaklaşık ${h} sa`;
    }

    return { DEFAULT_WPM, wordCount, estimateMinutes, format };
});
