// Büyük PDF açılışında kullanılan saf yardımcılar: sınırlı eşzamanlılıkla map
// (770 sayfalık belgede ardışık await yerine işçi havuzu) ve aralık üreteci.
// DOM yok — Node'da da test edilebilir.
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const api = factory();
    if (node) module.exports = api;
    if (root) root.SharedPdfLoad = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // [start, end] inclusive tamsayı aralığı üretir
    function range(start, end) {
        const s = Math.floor(Number(start));
        const e = Math.floor(Number(end));
        const out = [];
        for (let i = s; i <= e; i++) out.push(i);
        return out;
    }

    // items üzerinde fn'yi en fazla `limit` eşzamanlı koşturur; sonuçlar girdi sırasıyla döner.
    // Bir işçi hata atarsa reddeder (çağıran kendi try/catch'ini koyar).
    async function mapWithConcurrency(items, limit, fn) {
        const list = Array.from(items || []);
        const results = new Array(list.length);
        if (!list.length) return results;
        const maxWorkers = Math.max(1, Math.min(Math.floor(Number(limit)) || 1, list.length));
        let next = 0;
        async function worker() {
            while (next < list.length) {
                const i = next++;
                results[i] = await fn(list[i], i);
            }
        }
        const workers = [];
        for (let w = 0; w < maxWorkers; w++) workers.push(worker());
        await Promise.all(workers);
        return results;
    }

    // Sayfa boyutlarını worker havuzuyla toplar: fn(i) -> viewport objesi; null dönerse yer tutucu.
    // token fonksiyonu çağrılırsa ve false dönerse erken çıkar (iptal).
    async function collectPageSizes(totalPages, limit, getSize, shouldContinue) {
        const sizes = new Array(Math.max(0, Math.floor(Number(totalPages)) || 0));
        await mapWithConcurrency(range(1, sizes.length), limit, async (i) => {
            if (shouldContinue && !shouldContinue()) return;
            try {
                sizes[i - 1] = await getSize(i);
            } catch (e) {
                sizes[i - 1] = null;
            }
        });
        return sizes;
    }

    // Ekran yoğunluğu render ölçeği: Retina'da keskin, en fazla 2x (bellek sınırı).
    // Geçersiz/eksik dpr -> 1.
    function outputScale(dpr) {
        const d = Number(dpr);
        if (!Number.isFinite(d) || d <= 0) return 1;
        return Math.min(d, 2);
    }

    return { range, mapWithConcurrency, collectPageSizes, outputScale };
});
