// Depolama özeti: kitap boyutlarından (fileSize) saf toplamlar ve sıralama.
// Boyutu olmayan kayıtlar bayt toplamına girmez; sayı dürüstçe ayrıca raporlanır.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedStorageStats = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    function summarize(entries) {
        const list = Array.isArray(entries) ? entries : [];
        const byFormat = {};
        let totalBytes = 0;
        let sizedCount = 0;
        const sized = [];
        for (const e of list) {
            const fmt = String(e?.format || 'other').toLowerCase();
            if (!byFormat[fmt]) byFormat[fmt] = { count: 0, bytes: 0 };
            byFormat[fmt].count++;
            const size = Number(e?.fileSize);
            if (Number.isFinite(size) && size > 0) {
                byFormat[fmt].bytes += size;
                totalBytes += size;
                sizedCount++;
                sized.push({ title: String(e.title || e.id || ''), format: fmt, bytes: size });
            }
        }
        sized.sort((a, b) => b.bytes - a.bytes);
        return {
            totalBytes,
            bookCount: list.length,
            sizedCount,
            byFormat,
            largest: sized.slice(0, 5),
        };
    }

    function formatBytes(bytes, lang = 'tr') {
        const n = Number(bytes);
        if (!Number.isFinite(n) || n <= 0) return '0 B';
        const units = ['B', 'KB', 'MB', 'GB', 'TB'];
        let v = n;
        let i = 0;
        while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
        if (i === 0) return `${Math.round(v)} B`;
        let text;
        try {
            text = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(v);
        } catch {
            text = v.toFixed(1);
        }
        return `${text} ${units[i]}`;
    }

    return { summarize, formatBytes };
});
