// Tanılama (diagnostics) raporu: hata bildirimleri için log + sürüm + kitaplık özeti.
// Gizlilik: mutlak dosya yolları rapora girmez (yalnızca dosya adı), loglar kırpılır.
// Saf mantık: UMD (window.SharedDiagnostics + module.exports), testler doğrudan içe aktarır.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedDiagnostics = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const MAX_ENTRIES = 200;   // log halkası üst sınırı
    const MAX_TEXT = 500;      // tek log girdisi karakter sınırı
    const MAX_BOOKS = 50;      // rapora alınacak kitap üst sınırı

    function truncate(text, max = MAX_TEXT) {
        const s = String(text ?? '');
        return s.length > max ? `${s.slice(0, max)}…[${s.length - max} krk]` : s;
    }

    function argToText(a) {
        if (typeof a === 'string') return a;
        if (a instanceof Error) return `${a.message}\n${a.stack || ''}`;
        try { return JSON.stringify(a); } catch { return String(a); }
    }

    // Sınırlı halka arabelleği: konsol hataları + yakalanamayan hatalar burada birikir.
    function createLogCollector(options = {}) {
        const maxEntries = Math.max(1, Number(options.maxEntries) || MAX_ENTRIES);
        const entries = [];
        return {
            add(level, args) {
                const list = Array.isArray(args) ? args : [args];
                entries.push({
                    t: new Date().toISOString(),
                    level: String(level || 'log'),
                    text: truncate(list.map(argToText).join(' ')),
                });
                if (entries.length > maxEntries) entries.splice(0, entries.length - maxEntries);
                return entries.length;
            },
            entries() { return entries.slice(); },
            clear() { entries.length = 0; },
            get size() { return entries.length; },
        };
    }

    // console.error/warn + window error/unhandledrejection olaylarını toplayıcıya bağlar.
    // Dönen fonksiyon orijinalleri geri yükler (test/temizlik için).
    function installGlobalCapture(win, collector) {
        if (!win || !collector) return () => {};
        const con = win.console || {};
        const origError = con.error;
        const origWarn = con.warn;
        if (typeof origError === 'function') {
            con.error = (...a) => { collector.add('error', a); return origError.apply(con, a); };
        }
        if (typeof origWarn === 'function') {
            con.warn = (...a) => { collector.add('warning', a); return origWarn.apply(con, a); };
        }
        const onError = (e) => collector.add('error', [e?.message || 'error', e?.error]);
        const onRejection = (e) => collector.add('error', ['unhandledrejection', e?.reason]);
        win.addEventListener?.('error', onError);
        win.addEventListener?.('unhandledrejection', onRejection);
        return () => {
            if (typeof origError === 'function') con.error = origError;
            if (typeof origWarn === 'function') con.warn = origWarn;
            win.removeEventListener?.('error', onError);
            win.removeEventListener?.('unhandledrejection', onRejection);
        };
    }

    // Mutlak yolu gizler; yalnızca dosya adını bırakır.
    function basenameOnly(p) {
        const s = String(p ?? '');
        if (!s) return s;
        return s.split(/[\\/]/).filter(Boolean).pop() || s;
    }

    // Kitap kaydını rapora uygun, gizlilik dostuna çevirir.
    function sanitizeBook(book) {
        if (!book || typeof book !== 'object') return null;
        const out = {};
        if (book.id) out.id = String(book.id);
        if (book.title) out.title = truncate(String(book.title), 200);
        if (book.format) out.format = String(book.format);
        if (book.filePath) out.fileName = basenameOnly(book.filePath);
        if (Number.isFinite(book.pageCount)) out.pageCount = book.pageCount;
        if (book.lastReadAt) out.lastReadAt = book.lastReadAt;
        if (Number.isFinite(book.progress)) out.progress = book.progress;
        return out;
    }

    // Rapor nesnesini kurar; eksik alanlar null/boş kalır, asla hata fırlatmaz.
    function buildDiagnostics(input = {}) {
        const app = input.app || {};
        const libs = input.libs || {};
        const rawBooks = Array.isArray(input.library) ? input.library : [];
        const books = rawBooks.map(sanitizeBook).filter(Boolean).slice(0, MAX_BOOKS);
        const formats = {};
        for (const b of books) formats[b.format || 'bilinmiyor'] = (formats[b.format || 'bilinmiyor'] || 0) + 1;
        const logs = (Array.isArray(input.logs) ? input.logs : [])
            .slice(-MAX_ENTRIES)
            .map(l => ({
                t: l?.t || null,
                level: l?.level || 'log',
                text: truncate(l?.text ?? '', MAX_TEXT),
            }));
        // Kullanıcı eylemleri (diagAction) raporda ayrı, son 20 kayıt olarak ayrılır.
        const recentActions = logs
            .filter(l => l.level === 'action')
            .slice(-20);
        return {
            generatedAt: new Date().toISOString(),
            app: {
                version: app.version || null,
                electron: app.electron || null,
                node: app.node || null,
                chrome: app.chrome || null,
                v8: app.v8 || null,
                packaged: typeof app.packaged === 'boolean' ? app.packaged : null,
                platform: app.platform || null,
                arch: app.arch || null,
                locale: app.locale || null,
                userAgent: truncate(app.userAgent || '', 300),
            },
            libs: {
                pdfjs: libs.pdfjs || null,
                epubjs: libs.epubjs || null,
            },
            library: {
                total: rawBooks.length,
                reported: books.length,
                formats,
                books,
            },
            settings: input.settings && typeof input.settings === 'object' ? input.settings : {},
            currentBook: sanitizeBook(input.currentBook),
            logs,
            recentActions,
            extra: input.extra && typeof input.extra === 'object' ? input.extra : {},
        };
    }

    return {
        createLogCollector,
        installGlobalCapture,
        sanitizeBook,
        buildDiagnostics,
        basenameOnly,
        truncate,
        MAX_ENTRIES,
        MAX_TEXT,
        MAX_BOOKS,
    };
});
