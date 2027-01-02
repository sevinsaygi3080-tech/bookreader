// BookReader yedek biçimi: sürümlü JSON, doğrulama ve normalize etme.
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const tags = node ? require('./book-tags.js') : root && root.SharedBookTags;
    const api = factory(tags || null);
    if (node) module.exports = api;
    if (root) root.SharedBackup = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function (SharedBookTags) {
    // Etiket normalizasyonu (`SharedBookTags`) yüklenmemişse virgül ayırması yeterlidir.
    function tagList(value) {
        if (SharedBookTags?.parseTags) return SharedBookTags.parseTags(value);
        const input = Array.isArray(value) ? value.join(',') : String(value ?? '');
        return input.split(',').map((tag) => tag.trim()).filter(Boolean);
    }

    const FORMAT = 'bookreader-backup';
    const VERSION = 1;
    // base64 JSON tam yedeklerin bellek kullanımını sınırlamak için üst sınır.
    const MAX_FULL_BACKUP_BYTES = 100 * 1024 * 1024;
    // WebDAV aktarım üst sınırı (manuel + otomatik bulut yedeği aynı kaynaktan;
    // main webdavSync maxBytes isteri bu değere kadar kabul eder, kendi sınırını
    // yine de uygular). Şifreli zarf base64 fazlalığı (~%33) dahil bu tavana kadardır.
    const WEBDAV_BACKUP_MAX_BYTES = 64 * 1024 * 1024;

    function validateBackupSize(totalBytes) {
        const size = Number(totalBytes) || 0;
        if (size > MAX_FULL_BACKUP_BYTES) {
            const mb = Math.round(size / 1048576);
            const limit = Math.round(MAX_FULL_BACKUP_BYTES / 1048576);
            throw new Error(`Tam yedek çok büyük (${mb} MB). En fazla ${limit} MB; kitapları ayrı ayrı yedekleyin veya normal yedek kullanın.`);
        }
        return true;
    }

    function createBackup({ books = [], highlights = {}, epubHighlights = {}, ocrTexts = {}, files = {}, fileHashes = {}, bookmarks = {}, readingStats = {}, drawings = {} } = {}) {
        const backup = {
            format: FORMAT,
            version: VERSION,
            exportedAt: new Date().toISOString(),
            books: Array.isArray(books) ? books : [],
            highlights: highlights && typeof highlights === 'object' ? highlights : {},
            epubHighlights: epubHighlights && typeof epubHighlights === 'object' ? epubHighlights : {},
            ocrTexts: ocrTexts && typeof ocrTexts === 'object' ? ocrTexts : {},
            bookmarks: bookmarks && typeof bookmarks === 'object' ? bookmarks : {},
            readingStats: readingStats && typeof readingStats === 'object' ? readingStats : {},
            drawings: drawings && typeof drawings === 'object' ? drawings : {},
        };
        // Tam yedek: kitap dosyaları ve SHA-256 özetleri opsiyonel alanlar olarak eklenir.
        if (files && typeof files === 'object' && Object.keys(files).length) backup.files = files;
        if (fileHashes && typeof fileHashes === 'object' && Object.keys(fileHashes).length) {
            backup.fileHashes = fileHashes;
        }
        return backup;
    }

    // Dışa aktarma toplama planı (saf): renderer ham depolama değerlerini okur,
    // burası ayrıştırma + dahil etme kurallarını uygular. Bozuk ya da dizi olmayan
    // vurgu JSON'ı boş listeye düşer; boş yer imi ve sıfır istatistik alınmaz.
    function assembleExport({ books = [], rawHighlights = {}, rawEpubHighlights = {}, bookmarks = {}, stats = {}, ocrTexts = {}, files = {}, fileHashes = {}, drawings = {} } = {}) {
        const parseList = (raw) => {
            try {
                const value = JSON.parse(raw ?? '[]');
                return Array.isArray(value) ? value : [];
            } catch { return []; }
        };
        const highlights = {};
        const epubHighlights = {};
        const bmOut = {};
        const stOut = {};
        for (const book of Array.isArray(books) ? books : []) {
            const id = book?.id;
            highlights[id] = parseList(rawHighlights?.[id]);
            epubHighlights[id] = parseList(rawEpubHighlights?.[id]);
            if (Array.isArray(bookmarks?.[id]) && bookmarks[id].length) bmOut[id] = bookmarks[id];
            const st = stats?.[id];
            if (st && (st.totalSeconds > 0 || st.sessions > 0)) stOut[id] = st;
        }
        return createBackup({ books, highlights, epubHighlights, ocrTexts, files, fileHashes, bookmarks: bmOut, readingStats: stOut, drawings });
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
            fileHash: String(book.file_hash || ''),
            isbn: String(book.isbn || ''),
            doi: String(book.doi || ''),
            // Etiketler yedeğe düz metin olarak girer; geri yüklemede IndexedDB'ye dizi olarak yazılır.
            tags: tagList(book.tags),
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
            file_hash: String(book?.file_hash ?? ''),
            isbn: String(book?.isbn ?? ''),
            doi: String(book?.doi ?? ''),
            tags: tagList(book?.tags).join(', '),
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

    // Tam yedekteki dosya için beklenen SHA-256: önce fileHashes, yoksa kitap metadatası.
    function expectedFileHash(plan, id) {
        const key = String(id);
        const direct = plan?.fileHashes?.[key] || plan?.fileHashes?.[id];
        if (direct) return String(direct);
        const meta = (plan?.metas || []).find((m) => String(m?.id) === key);
        return String(meta?.fileHash || '');
    }

    function normalizeBackup(data) {
        if (!data || typeof data !== 'object') throw new Error('Geçersiz yedek dosyası');
        if (data.format !== FORMAT) throw new Error('Bu dosya BookReader yedeği değil');
        if (data.version !== VERSION) throw new Error(`Desteklenmeyen yedek sürümü: ${data.version}`);
        if (!Array.isArray(data.books)) throw new Error('Yedekte kitap listesi yok');
        return {
            books: data.books.filter(b => b && b.id !== undefined),
            highlights: (data.highlights && typeof data.highlights === 'object') ? data.highlights : {},
            epubHighlights: (data.epubHighlights && typeof data.epubHighlights === 'object') ? data.epubHighlights : {},
            ocrTexts: (data.ocrTexts && typeof data.ocrTexts === 'object') ? data.ocrTexts : {},
            bookmarks: (data.bookmarks && typeof data.bookmarks === 'object') ? data.bookmarks : {},
            readingStats: (data.readingStats && typeof data.readingStats === 'object') ? data.readingStats : {},
            drawings: (data.drawings && typeof data.drawings === 'object') ? data.drawings : {},
            files: (data.files && typeof data.files === 'object') ? data.files : {},
            fileHashes: (data.fileHashes && typeof data.fileHashes === 'object') ? data.fileHashes : {},
        };
    }

    // Otomatik yedek (açılışta): son yedekten bu kadar süre geçtiyse yeniden alınır,
    // dizinde en yeni AUTO_BACKUP_KEEP dosya ve toplam AUTO_BACKUP_MAX_TOTAL_BYTES
    // tutulur. Karar ve budama saf; yazma main'de.
    const AUTO_BACKUP_PREFIX = 'bookreader-backup-otomatik-';
    const AUTO_BACKUP_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
    const AUTO_BACKUP_KEEP = 3;
    const AUTO_BACKUP_MAX_TOTAL_BYTES = 32 * 1024 * 1024;

    function autoBackupName(date = new Date()) {
        const d = date instanceof Date ? date : new Date(date);
        const iso = Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
        return `${AUTO_BACKUP_PREFIX}${iso}.json`;
    }

    function isAutoBackupDue(lastMs, nowMs = Date.now()) {
        const last = Number(lastMs);
        if (!Number.isFinite(last) || last <= 0) return true;
        const now = Number(nowMs);
        return !Number.isFinite(now) || now - last >= AUTO_BACKUP_INTERVAL_MS;
    }

    // Tarih adlı dosyalar ada göre sıralanır (ISO tarih sözlük sırasında da sıralıdır).
    // Bayt kotasında en eskiden silinir; yazılan dosya protectName ile korunur.
    // Korunan kayıt kotayı aşarsa diğer sağlam yedekler de korunur (yazma reddedilmeli).
    function planAutoBackupPrune(names, options = AUTO_BACKUP_KEEP) {
        const opts = (options && typeof options === 'object') ? options : { keep: options };
        const limit = Math.max(1, Math.floor(Number(opts.keep)) || AUTO_BACKUP_KEEP);
        const maxTotalBytes = opts.maxTotalBytes == null
            ? Infinity
            : Math.max(0, Number(opts.maxTotalBytes) || 0);
        const protectName = typeof opts.protectName === 'string' ? opts.protectName : '';
        const all = (Array.isArray(names) ? names : [])
            .map((entry) => (typeof entry === 'string' ? { name: entry, size: 0 } : entry))
            .filter((entry) => typeof entry?.name === 'string'
                && entry.name.startsWith(AUTO_BACKUP_PREFIX) && entry.name.endsWith('.json'))
            .map((entry) => ({ name: entry.name, size: Math.max(0, Number(entry.size) || 0) }))
            .sort((a, b) => a.name.localeCompare(b.name))
            .reverse();
        // Önce sayı sınırı: kalanların toplam baytı üzerinden kota uygulanır.
        const remove = new Set(all.slice(limit).map((entry) => entry.name));
        const candidates = all.filter((entry) => !remove.has(entry.name));
        const protectedEntry = candidates.find((entry) => entry.name === protectName);
        if (protectedEntry && protectedEntry.size > maxTotalBytes) return [];
        let total = candidates.reduce((sum, entry) => sum + entry.size, 0);
        for (let i = candidates.length - 1; i >= 0 && total > maxTotalBytes; i--) {
            const entry = candidates[i];
            if (entry.name === protectName) continue;
            total -= entry.size;
            remove.add(entry.name);
        }
        return [...all].reverse().filter((entry) => remove.has(entry.name)).map((entry) => entry.name);
    }

    return { FORMAT, VERSION, MAX_FULL_BACKUP_BYTES, WEBDAV_BACKUP_MAX_BYTES, AUTO_BACKUP_PREFIX, AUTO_BACKUP_INTERVAL_MS, AUTO_BACKUP_KEEP, AUTO_BACKUP_MAX_TOTAL_BYTES, autoBackupName, isAutoBackupDue, planAutoBackupPrune, validateBackupSize, createBackup, assembleExport, normalizeBackup, toLibraryMeta, toTomlBook, prepareImport, expectedFileHash };
});
