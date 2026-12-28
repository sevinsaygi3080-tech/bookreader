// EPUB ön yükleme (pre-read): kitap seçildiğinde arka planda metadata,
// navigation ve ilk bölüm konumlarını önceden hazırlar.
// Kitap açıldığında önceden yüklenmiş nesne yeniden kullanılarak açılış süresi
// kısalır. Saf mantık: test edilebilir, DOM yok.
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const api = factory();
    if (node) module.exports = api;
    if (root) root.SharedEpubPreload = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // Ön yüklü kitap önbelleği: bookId -> { book, metadata, navigation, firstSection, ready }
    const cache = new Map();
    const loading = new Map(); // bookId -> Promise

    // Belirtilen kitap için EPUB nesnesini önceden yükler (idempotent)
    async function preload(bookId, getEpubBuffer) {
        if (!bookId || !getEpubBuffer || typeof getEpubBuffer !== 'function') return null;

        // Zaten önbellekte varsa geri dön. Yok edilmiş kitap (destroy sonrası
        // loaded/ready undefined) geçersizdir: yeniden kullanılamaz, silinir.
        const cached = cache.get(bookId);
        if (cached?.book?.loaded && cached?.book?.ready) return cached;
        if (cached) cache.delete(bookId);

        // Zaten yükleniyorsa aynı promise'i dön
        const existing = loading.get(bookId);
        if (existing) return existing;

        const promise = (async () => {
            try {
                const buffer = await getEpubBuffer();
                if (!buffer) return null;

                // ePub.js zaten window üzerinde tanımlı olmalı
                if (typeof ePub !== 'function') {
                    console.warn('[EpubPreload] ePub.js bulunamadı');
                    return null;
                }

                // EPUB nesnesini oluştur (hala görünmez, iframe'e render edilmez)
                const book = ePub(buffer, { encoding: 'binary', name: bookId });

                // Metadata ve navigation'ı eş zamanlı bekle
                const [metadata, nav] = await Promise.all([
                    book.loaded.metadata.catch(() => ({})),
                    book.loaded.navigation.catch(() => null),
                ]);

                // İlk geçerli bölümü bul (nav ve cover hariç)
                let firstSection = null;
                if (book.spine && book.spine.spineItems) {
                    for (const s of book.spine.spineItems) {
                        if (s.href && s.linear !== false) {
                            const hrefLower = String(s.href).toLowerCase();
                            if (hrefLower.includes('nav.') || hrefLower.includes('toc.') || hrefLower === 'nav.xhtml') continue;
                            firstSection = s;
                            break;
                        }
                    }
                    if (!firstSection) {
                        for (const s of book.spine.spineItems) {
                            if (s.href) { firstSection = s; break; }
                        }
                    }
                }

                const entry = {
                    bookId,
                    book,
                    metadata: metadata || {},
                    navigation: nav || null,
                    firstSection,
                    ready: true,
                    preloadedAt: Date.now(),
                };
                cache.set(bookId, entry);
                loading.delete(bookId);
                return entry;
            } catch (err) {
                loading.delete(bookId);
                console.warn('[EpubPreload] Ön yükleme hatası:', err);
                return null;
            }
        })();

        loading.set(bookId, promise);
        return promise;
    }

    // Önceden yüklenmiş girişini döner (null olabilir)
    function get(bookId) {
        return cache.get(bookId) || null;
    }

    // Önbellekten çıkar (kitap kapatıldığında belleği serbest bırakmak için)
    function evict(bookId) {
        loading.delete(bookId);
        cache.delete(bookId);
    }

    // Tüm önbelleği temizle
    function clear() {
        loading.clear();
        cache.clear();
    }

    // Önbellek boyutu
    function size() {
        return cache.size;
    }

    return { preload, get, evict, clear, size };
});
