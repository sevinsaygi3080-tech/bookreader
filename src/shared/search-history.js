// Arama geçmişi: kitap başına son sorgular (en yeni başta, yinelenmeden, üst sınırlı).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedSearchHistory = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    const MAX = 10;

    function storageKey(bookId) {
        return `search-history-${String(bookId || '')}`;
    }

    function load(storage, bookId) {
        try {
            const raw = storage.get(storageKey(bookId), '[]');
            const list = JSON.parse(raw);
            return Array.isArray(list) ? list.filter(q => typeof q === 'string') : [];
        } catch (e) {
            return [];
        }
    }

    function save(storage, bookId, list) {
        storage.set(storageKey(bookId), JSON.stringify(Array.isArray(list) ? list : []));
    }

    // Kitabın arama geçmişini tamamen siler (remove varsa onu, yoksa boş liste yazarak).
    function clear(storage, bookId) {
        const key = storageKey(bookId);
        if (typeof storage.remove === 'function') storage.remove(key);
        else storage.set(key, '[]');
    }

    // Yinelenen sorgu üste taşınır; boş sorgu eklenmez; liste MAX ile sınırlanır.
    function add(list, query, max = MAX) {
        const q = String(query || '').trim();
        if (!q) return list || [];
        const rest = (list || []).filter(item => item !== q);
        return [q, ...rest].slice(0, Math.max(1, max));
    }

    return { MAX, storageKey, load, save, add, clear };
});
