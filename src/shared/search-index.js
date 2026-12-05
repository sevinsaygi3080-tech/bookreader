// Kalıcı arama metni endeksi: kitaplık geneli aramada sayfa metinleri IndexedDB'de
// önbelleğe alınır; tekrar aramalarda pdf.js/epub.js yeniden ayrıştırmaz.
// Anahtar: bookId + fileHash + sayfa → metin. Dosya değişince (hash farklı) eski kayıtlar kullanılmaz.
// Saf mantık: storage enjekte edilir (testlerde sahte, uygulamada IndexedDB).
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const api = factory();
    if (node) module.exports = api;
    if (root) root.SharedSearchIndex = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const STORE = 'searchIndex';
    const DB_NAME = 'bookreader-search-index';
    const DB_VERSION = 1;
    const MAX_PAGES_PER_BOOK = 2000;   // endeks sınırsız büyümesin
    const MAX_CHARS_PER_PAGE = 200_000;

    function keyOf(bookId, fileHash, page) {
        return `${bookId}::${fileHash || 'nohash'}::${page}`;
    }

    // IndexedDB sarmalayıcı (uygulama tarafı). Testlerde sahte storage enjekte edilir.
    function openDb() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, DB_VERSION);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(STORE)) {
                    db.createObjectStore(STORE, { keyPath: 'key' });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('IndexedDB açılamadı'));
        });
    }

    async function idbGet(db, key) {
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, 'readonly');
            const req = tx.objectStore(STORE).get(key);
            req.onsuccess = () => resolve(req.result?.text ?? null);
            req.onerror = () => reject(req.error);
        });
    }

    async function idbPut(db, key, text) {
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, 'readwrite');
            tx.objectStore(STORE).put({ key, text, at: Date.now() });
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    }

    async function idbDeletePrefix(db, prefix) {
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, 'readwrite');
            const store = tx.objectStore(STORE);
            const req = store.openKeyCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'));
            req.onsuccess = () => {
                const cursor = req.result;
                if (!cursor) return;
                if (cursor.key.startsWith(prefix)) store.delete(cursor.key);
                cursor.continue();
            };
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    }

    // Depolama arayüzü: { get(key), set(key, text), clearBook(bookId, fileHash) }
    // Testlerde Map tabanlı sahte; uygulamada IndexedDB.
    function createMemoryStore() {
        const map = new Map();
        return {
            kind: 'memory',
            async get(key) { return map.has(key) ? map.get(key) : null; },
            async set(key, text) { map.set(key, text); },
            async clearBook(prefix) {
                for (const k of [...map.keys()]) if (k.startsWith(prefix)) map.delete(k);
            },
            size: () => map.size,
        };
    }

    async function createIdbStore() {
        const db = await openDb();
        return {
            kind: 'idb',
            async get(key) { return idbGet(db, key); },
            async set(key, text) { return idbPut(db, key, text); },
            async clearBook(prefix) { return idbDeletePrefix(db, prefix); },
            close() { try { db.close(); } catch (e) {} },
        };
    }

    // Endeks yöneticisi: sayfa metni önbelleği + kitap başına sınır.
    function createSearchIndex(store) {
        const cache = new Map(); // key -> text (oturum içi LRU basit)
        const bookPageCounts = new Map(); // bookPrefix -> sayfa sayısı
        const bookPrefix = (bookId, fileHash) => `${bookId}::${fileHash || 'nohash'}::`;

        async function getPageText(bookId, fileHash, page, extractFn) {
            const prefix = bookPrefix(bookId, fileHash);
            const key = keyOf(bookId, fileHash, page);
            if (cache.has(key)) return cache.get(key);
            const stored = await store.get(key);
            if (stored != null) {
                cache.set(key, stored);
                return stored;
            }
            // çıkar ve sakla
            const text = await extractFn(page);
            const safe = String(text ?? '').slice(0, MAX_CHARS_PER_PAGE);
            cache.set(key, safe);
            // kitap başına sınır: çok sayfayı aşarsa eski kayıtları temizle
            const count = (bookPageCounts.get(prefix) || 0) + 1;
            bookPageCounts.set(prefix, count);
            if (count <= MAX_PAGES_PER_BOOK) {
                try { await store.set(key, safe); } catch (e) { /* depolama hatası yoksayılır */ }
            }
            return safe;
        }

        async function invalidateBook(bookId, fileHash) {
            const prefix = bookPrefix(bookId, fileHash);
            for (const k of [...cache.keys()]) if (k.startsWith(prefix)) cache.delete(k);
            bookPageCounts.delete(prefix);
            try { await store.clearBook(prefix); } catch (e) {}
        }

        function clearCache() {
            cache.clear();
            bookPageCounts.clear();
        }

        return { getPageText, invalidateBook, clearCache, store };
    }

    return {
        STORE, DB_NAME, DB_VERSION, MAX_PAGES_PER_BOOK, MAX_CHARS_PER_PAGE,
        keyOf, createMemoryStore, createIdbStore, createSearchIndex,
    };
});
