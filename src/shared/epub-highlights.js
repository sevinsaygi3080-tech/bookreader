// EPUB vurguları: CFI tabanlı kayıt listesi (saf mantık, localStorage anahtarı dahil).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedEpubHighlights = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    function storageKey(bookKey) {
        return `epub-highlights-${String(bookKey || '')}`;
    }

    function load(storage, bookKey) {
        try {
            const raw = storage.get(storageKey(bookKey), '[]');
            const list = JSON.parse(raw);
            return Array.isArray(list) ? list : [];
        } catch (e) {
            return [];
        }
    }

    function save(storage, bookKey, list) {
        storage.set(storageKey(bookKey), JSON.stringify(Array.isArray(list) ? list : []));
    }

    // Aynı CFI + metin zaten varsa ekleme (yinelenen seçim), yoksa sona ekler.
    function add(list, entry) {
        const cfi = String(entry?.cfi || '');
        const text = String(entry?.text || '').trim();
        if (!cfi || !text) return { list: list || [], added: false };
        const exists = (list || []).some(h => h.cfi === cfi && h.text === text);
        if (exists) return { list: list || [], added: false };
        return {
            list: [...(list || []), { cfi, text, color: entry.color || 'yellow', note: String(entry.note || ''), createdAt: entry.createdAt || Date.now() }],
            added: true,
        };
    }

    function remove(list, cfi) {
        return (list || []).filter(h => h.cfi !== cfi);
    }

    function setNote(list, cfi, note) {
        const text = String(note || '').trim();
        return (list || []).map(h => h.cfi === cfi ? (text ? { ...h, note: text } : (({ note: _n, ...rest }) => rest)(h)) : h);
    }

    function filterByColor(list, color) {
        if (!color || color === 'all') return list || [];
        return (list || []).filter(h => (h.color || 'yellow') === color);
    }

    return { storageKey, load, save, add, remove, setNote, filterByColor };
});
