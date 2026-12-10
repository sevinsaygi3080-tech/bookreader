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
    function markerPercents(highlights, resolvePercent, resolveTarget) {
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
            const mark = { percent, color: h?.color ? String(h.color) : null };
            if (typeof resolveTarget === 'function') {
                const target = resolveTarget(h);
                if (target && typeof target === 'object') {
                    if (Number.isInteger(Number(target.page)) && Number(target.page) > 0) mark.page = Number(target.page);
                    if (typeof target.cfi === 'string' && target.cfi) mark.cfi = target.cfi;
                }
            }
            out.push(mark);
        }
        out.sort((a, b) => a.percent - b.percent);
        return out;
    }

    // İlerleme çubuğunda tıklanan yüzdeye en yakın işareti bulur (eşik içindeyse).
    function nearestMarker(marks, percent, maxDelta = 2) {
        const p = Number(percent);
        if (!Array.isArray(marks) || !Number.isFinite(p)) return null;
        let best = null;
        let bestDelta = Infinity;
        for (const m of marks) {
            const mp = Number(m?.percent);
            if (!Number.isFinite(mp)) continue;
            const delta = Math.abs(mp - p);
            if (delta < bestDelta) { best = m; bestDelta = delta; }
        }
        return best && bestDelta <= maxDelta ? best : null;
    }

    // Bölüm çentikleri: girdileri yüzdeye çevirir, aynı yüzdeyi tekilleştirir ve sıralar.
    // percentOf(entry) -> 0..100 veya null; targetOf(entry) -> { href?, page?, cfi? } (tıklama hedefi).
    function chapterTicks(entries, percentOf, targetOf) {
        if (!Array.isArray(entries) || typeof percentOf !== 'function') return [];
        const seen = new Set();
        const out = [];
        for (const entry of entries) {
            const raw = Number(percentOf(entry));
            if (!Number.isFinite(raw)) continue;
            const percent = Math.max(0, Math.min(100, Math.round(raw * 10) / 10));
            const key = String(percent);
            if (seen.has(key)) continue;
            seen.add(key);
            const tick = { percent, label: String(entry?.label ?? entry?.title ?? '') };
            if (typeof targetOf === 'function') {
                const t = targetOf(entry);
                if (t && typeof t === 'object') {
                    if (typeof t.href === 'string' && t.href) tick.href = t.href;
                    const pg = Number(t.page);
                    if (Number.isInteger(pg) && pg > 0) tick.page = pg;
                    if (typeof t.cfi === 'string' && t.cfi) tick.cfi = t.cfi;
                }
            }
            out.push(tick);
        }
        out.sort((a, b) => a.percent - b.percent);
        return out;
    }

    // EPUB TOC girdisi için yüzde çözücü: locations CFI'ları varsa bölümün ilk konum
    // CFI'sının yüzdesi kullanılır (bölüm uzunlukları yoğunluğa göre düzelir); bölümde
    // konum yoksa ya da yüzde çözülemezse spine oranına düşülür. spineIndexOfCfi(cfi)
    // -> spine dizini, percentOfCfi(cfi) -> 0..1 ya da null.
    function epubChapterPercentOf({ spineHrefs, locationCfis, spineIndexOfCfi, percentOfCfi } = {}) {
        const hrefs = Array.isArray(spineHrefs) ? spineHrefs : [];
        const cfis = Array.isArray(locationCfis) ? locationCfis : [];
        const firstCfiBySpine = new Map();
        if (typeof spineIndexOfCfi === 'function') {
            for (const cfi of cfis) {
                const idx = spineIndexOfCfi(cfi);
                if (Number.isInteger(idx) && idx >= 0 && !firstCfiBySpine.has(idx)) firstCfiBySpine.set(idx, cfi);
            }
        }
        return (entry) => {
            const href = String(entry?.href || '').split('#')[0];
            const idx = hrefs.indexOf(href);
            if (idx < 0 || !hrefs.length) return null;
            const cfi = firstCfiBySpine.get(idx);
            if (cfi && typeof percentOfCfi === 'function') {
                const p = Number(percentOfCfi(cfi));
                if (Number.isFinite(p)) return Math.max(0, Math.min(100, p * 100));
            }
            return (idx / hrefs.length) * 100;
        };
    }

    return { clampPercent, percentFromPosition, describe, markerPercents, nearestMarker, chapterTicks, epubChapterPercentOf };
});
