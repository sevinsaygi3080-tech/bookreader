// PDF hedef çözümü: outline hedefini (adlandırılmış / açık dizi / sayfa referansı)
// 1 tabanlı sayfa numarasına çevirir (saf olmayan tek nokta pdf.js çağrılarıdır).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedPdfDestination = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    // dest: adlandırılmış hedef adı (string), açık hedef dizisi ([ref|sayfaNo, ...])
    // ya da doğrudan sayfa referansı ({ num, gen }). Çözülemezse null döner; reddetmez.
    async function resolveDestPage(pdf, dest) {
        if (!pdf || dest == null) return null;
        try {
            let target = dest;
            if (typeof target === 'string') {
                if (typeof pdf.getDestination !== 'function') return null;
                target = await pdf.getDestination(target);
                if (!Array.isArray(target) || !target.length) return null;
            }
            const first = Array.isArray(target) ? target[0] : target;
            if (first == null) return null;
            // Açık hedefte tam sayı, 0 tabanlı sayfa numarasıdır.
            if (typeof first === 'number') {
                if (!Number.isInteger(first) || first < 0) return null;
                const page = first + 1;
                const total = Number(pdf.numPages);
                return Number.isFinite(total) && total > 0 && page > total ? null : page;
            }
            if (typeof pdf.getPageIndex !== 'function') return null;
            const pageIndex = await pdf.getPageIndex(first);
            return Number.isFinite(pageIndex) ? pageIndex + 1 : null;
        } catch {
            return null;
        }
    }

    // İç içe outline ağacını derinlik önceliğiyle düzleştirir: [{ title, dest, depth }].
    // Özgün girdiler değiştirilmez; bozuk girdiler atlanır.
    function flattenOutline(items, depth = 0, out = []) {
        for (const item of Array.isArray(items) ? items : []) {
            if (!item || typeof item !== 'object') continue;
            out.push({ title: item.title ?? '', dest: item.dest, depth });
            flattenOutline(item.items, depth + 1, out);
        }
        return out;
    }

    return { resolveDestPage, flattenOutline };
});
