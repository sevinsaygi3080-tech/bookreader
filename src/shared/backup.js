// BookReader yedek biçimi: sürümlü JSON, doğrulama ve normalize etme.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedBackup = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    const FORMAT = 'bookreader-backup';
    const VERSION = 1;

    function createBackup({ books = [], highlights = {}, ocrTexts = {} } = {}) {
        return {
            format: FORMAT,
            version: VERSION,
            exportedAt: new Date().toISOString(),
            books: Array.isArray(books) ? books : [],
            highlights: highlights && typeof highlights === 'object' ? highlights : {},
            ocrTexts: ocrTexts && typeof ocrTexts === 'object' ? ocrTexts : {},
        };
    }

    function parseDate(value) {
        const time = Date.parse(String(value == null ? '' : value));
        return Number.isFinite(time) ? time : null;
    }

    // Yedekteki TOML alanlarını IndexedDB 'books' kaydına çevirir.
    // Kitap dosyası yedeğe dahil olmadığı için kayıt 'needsFile' ile işaretlenir;
    // library.restoreBookMeta mevcut dosya varsa bu bayrağı kaldırır.
    function toLibraryMeta(book) {
        const id = String(book?.id ?? '').trim();
        if (!id) throw new Error('Yedekte kitap kimliği yok');
        const format = book.format === 'epub' ? 'epub' : 'pdf';
        const page = Math.max(1, Number(book.last_page) || 1);
        const lastPosition = format === 'epub' && book.last_cfi
            ? { cfi: String(book.last_cfi), page }
            : { page };
        return {
            id,
            title: String(book.title || 'Yedekten gelen kitap'),
            author: String(book.author || 'Bilinmeyen Yazar'),
            format,
            totalPages: Math.max(0, Number(book.total_pages) || 0),
            lastPosition,
            addedAt: parseDate(book.added_at) ?? Date.now(),
            lastReadAt: parseDate(book.last_read_at),
            needsFile: true,
        };
    }

    function toTomlBook(book) {
        return {
            id: String(book?.id ?? ''),
            title: String(book?.title ?? ''),
            author: String(book?.author ?? ''),
            format: String(book?.format ?? ''),
            total_pages: Number(book?.total_pages) || 0,
            last_page: Number(book?.last_page) || 1,
            last_cfi: String(book?.last_cfi ?? ''),
            added_at: String(book?.added_at ?? ''),
            last_read_at: String(book?.last_read_at ?? ''),
        };
    }

    // Yazmaya başlamadan önce tüm yedeği doğrular; kısmi geri yüklemeyi önler.
    function prepareImport(data) {
        const normalized = normalizeBackup(data);
        const ids = normalized.books.map(book => String(book.id ?? '').trim());
        if (ids.some(id => !id)) throw new Error('Yedekte kimliği olmayan kitap var');
        if (new Set(ids).size !== ids.length) throw new Error('Yedekte yinelenen kitap kimliği var');
        return {
            ...normalized,
            ids,
            metas: normalized.books.map(book => toLibraryMeta(book)),
            toml: normalized.books.map(book => toTomlBook(book)),
        };
    }

    function normalizeBackup(data) {
        if (!data || typeof data !== 'object') throw new Error('Geçersiz yedek dosyası');
        if (data.format !== FORMAT) throw new Error('Bu dosya BookReader yedeği değil');
        if (data.version !== VERSION) throw new Error(`Desteklenmeyen yedek sürümü: ${data.version}`);
        if (!Array.isArray(data.books)) throw new Error('Yedekte kitap listesi yok');
        return {
            books: data.books.filter(b => b && b.id !== undefined),
            highlights: (data.highlights && typeof data.highlights === 'object') ? data.highlights : {},
            ocrTexts: (data.ocrTexts && typeof data.ocrTexts === 'object') ? data.ocrTexts : {},
        };
    }

    return { FORMAT, VERSION, createBackup, normalizeBackup, toLibraryMeta, toTomlBook, prepareImport };
});
