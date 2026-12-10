// Kitap açma hedef planı (saf): derin bağlantı / genel arama hedefini sıralı
// yürütme adımlarına çevirir. Yürütme (goToPage/display/focusHighlight) renderer'dadır.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedOpenFlow = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // EPUB sayfa numarasını (1 tabanlı) spine href'ine çevirir; yoksa null.
    function spineHrefAt(spineHrefs, page) {
        const p = Number(page);
        if (!Number.isInteger(p) || p < 1 || !Array.isArray(spineHrefs)) return null;
        const href = spineHrefs[p - 1];
        return typeof href === 'string' && href ? href : null;
    }

    // Hedef planı: sayfa (>0) varsa CFI'a bakılmaz (mevcut öncelik korunur);
    // vurgu odağı gezinmeden bağımsız olarak sona eklenir (PDF grup kimliği, EPUB CFI).
    function planOpenTarget({ format = '', target = null, spineHrefs = [] } = {}) {
        const steps = [];
        const page = Number(target?.page);
        if (Number.isFinite(page) && page > 0) {
            if (format === 'pdf') {
                steps.push({ kind: 'page', page });
            } else if (format === 'epub') {
                const href = spineHrefAt(spineHrefs, page);
                if (href) steps.push({ kind: 'href', href });
            }
        } else if (format === 'epub' && typeof target?.cfi === 'string' && target.cfi) {
            steps.push({ kind: 'cfi', cfi: target.cfi });
        }
        const highlight = target?.highlight;
        if (typeof highlight === 'string' && highlight) {
            if (format === 'pdf') steps.push({ kind: 'focus-pdf-highlight', groupId: highlight });
            else if (format === 'epub') steps.push({ kind: 'focus-epub-highlight', cfi: highlight });
        }
        return steps;
    }

    // Açık konum tam bir EPUB vurgusunun başlangıcıysa o CFI'ı döndürür (bağlantı paritesi).
    function epubHighlightForPosition(pos, highlights) {
        const cfi = pos?.cfi;
        if (typeof cfi !== 'string' || !cfi || !Array.isArray(highlights)) return null;
        return highlights.some((h) => h?.cfi === cfi) ? cfi : null;
    }

    const MAX_TABS = 12;

    // Sekme listesini kullanıcıya döndürür: kayıtlı (parse edilmiş) girdiler.
    function parseTabsValue(raw) {
        try {
            const value = JSON.parse(String(raw || ''));
            if (!Array.isArray(value)) return [];
            return value
                .filter((t) => t && t.id != null && String(t.id) !== '')
                .map((t) => ({ id: t.id, title: String(t.title || '') }));
        } catch (e) {
            return [];
        }
    }

    // Sekmeyi ekler/günceller (varsa yerinde), kapasite aşılırsa en eskileri düşürür.
    function upsertTab(tabs, tab, max = MAX_TABS) {
        const list = Array.isArray(tabs) ? tabs.filter((t) => t && t.id != null) : [];
        if (!tab || tab.id == null || String(tab.id) === '') return list;
        const entry = { id: tab.id, title: String(tab.title || '') };
        const idx = list.findIndex((t) => String(t.id) === String(entry.id));
        if (idx >= 0) list[idx] = entry;
        else list.push(entry);
        while (list.length > max) list.shift();
        return list;
    }

    function removeTab(tabs, id) {
        return (Array.isArray(tabs) ? tabs : []).filter((t) => String(t?.id) !== String(id));
    }

    // Kapanan sekmenin komşusu: aynı dizindeki sonraki (yoksa önceki) sekme; tek sekmede null.
    function neighborAfterClose(tabs, closedId) {
        const list = Array.isArray(tabs) ? tabs : [];
        const idx = list.findIndex((t) => String(t?.id) === String(closedId));
        if (idx === -1) return null;
        const rest = list.filter((_, i) => i !== idx);
        if (!rest.length) return null;
        return rest[Math.min(idx, rest.length - 1)];
    }

    return { spineHrefAt, planOpenTarget, epubHighlightForPosition, MAX_TABS, parseTabsValue, upsertTab, removeTab, neighborAfterClose };
});
