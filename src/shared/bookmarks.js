// Yer imleri (bookmarks): kitap başına sayfa/CFI + etiket + zaman damgası.
// localStorage'da 'bookmarks-<bookId>' altında JSON dizi olarak saklanır.
// Yedek dışa aktarmaya dahil edilir (backup.js 'bookmarks' alanı).
// Saf mantık: storage enjekte edilir (testlerde sahte, uygulamada localStorage).
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const api = factory();
    if (node) module.exports = api;
    if (root) root.SharedBookmarks = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const MAX_BOOKMARKS_PER_BOOK = 200;

    function storageKey(bookId) {
        return `bookmarks-${String(bookId)}`;
    }

    function load(storage, bookId) {
        try {
            const raw = storage.get(storageKey(bookId));
            if (!raw) return [];
            const list = JSON.parse(raw);
            return Array.isArray(list) ? list.filter(b => b && (b.page || b.cfi)) : [];
        } catch (e) {
            return [];
        }
    }

    function save(storage, bookId, list) {
        try {
            storage.set(storageKey(bookId), JSON.stringify(Array.isArray(list) ? list : []));
        } catch (e) { /* yoksay */ }
    }

    // Yer imi ekle. page (PDF) veya cfi (EPUB) zorunlu; label isteğe bağlı.
    // Aynı konum (page veya cfi) varsa güncellenir (yinelenme yok).
    function add(storage, bookId, entry) {
        const list = load(storage, bookId);
        const e = {
            id: `bm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            page: Number.isFinite(entry?.page) ? Number(entry.page) : null,
            cfi: entry?.cfi ? String(entry.cfi) : null,
            label: String(entry?.label || '').trim().slice(0, 120),
            createdAt: new Date().toISOString(),
        };
        if (!e.page && !e.cfi) return { list, added: false, entry: null };
        const idx = list.findIndex(b =>
            (e.page && b.page === e.page) || (e.cfi && b.cfi === e.cfi));
        let added = false;
        if (idx >= 0) {
            list[idx] = { ...list[idx], ...e, id: list[idx].id, createdAt: list[idx].createdAt };
        } else {
            list.unshift(e); // en yeni başta
            added = true;
            if (list.length > MAX_BOOKMARKS_PER_BOOK) list.length = MAX_BOOKMARKS_PER_BOOK;
        }
        save(storage, bookId, list);
        return { list, added, entry: e };
    }

    function remove(storage, bookId, bookmarkId) {
        const list = load(storage, bookId);
        const next = list.filter(b => b.id !== bookmarkId);
        save(storage, bookId, next);
        return next;
    }

    function removeAll(storage, bookId) {
        save(storage, bookId, []);
        return [];
    }

    // Yedek için tüm kitapların yer imlerini topla: { bookId: [ ... ] }
    function exportAll(storage, bookIds) {
        const out = {};
        for (const id of bookIds || []) {
            const list = load(storage, id);
            if (list.length) out[String(id)] = list;
        }
        return out;
    }

    // Yedekten içe aktar: mevcutla birleştir (id çakışmasında eskiyi koru)
    function importAll(storage, data) {
        if (!data || typeof data !== 'object') return 0;
        let count = 0;
        for (const [bookId, list] of Object.entries(data)) {
            if (!Array.isArray(list)) continue;
            const existing = load(storage, bookId);
            const existingIds = new Set(existing.map(b => b.id));
            const merged = [...existing];
            for (const b of list) {
                if (b && (b.page || b.cfi) && !existingIds.has(b.id)) {
                    merged.unshift(b);
                    count++;
                }
            }
            if (merged.length > MAX_BOOKMARKS_PER_BOOK) merged.length = MAX_BOOKMARKS_PER_BOOK;
            save(storage, bookId, merged);
        }
        return count;
    }

    function findById(list, bookmarkId) {
        return (list || []).find(b => b.id === bookmarkId) || null;
    }

    return {
        MAX_BOOKMARKS_PER_BOOK,
        storageKey, load, save, add, remove, removeAll,
        exportAll, importAll, findById,
    };
});
