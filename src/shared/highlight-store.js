// PDF vurgularının kalıcılığı: bozuk kayıt karantinası ve sessizce yutulmayan kayıt hataları.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedHighlightStore = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    const KEY_PREFIX = 'pdf-highlights-';

    function keyFor(bookId) {
        return `${KEY_PREFIX}${bookId}`;
    }

    function quarantineKeyFor(bookId, stamp) {
        return `${KEY_PREFIX}broken-${bookId}-${stamp}`;
    }

    // Eski sürümlerin numara sırası anahtarı: artık yazılmaz, kitap silinirken temizlenir.
    function seqKeyFor(bookId) {
        return `${KEY_PREFIX}seq-${bookId}`;
    }

    function errorText(error) {
        return String((error && error.message) || error || 'bilinmeyen hata');
    }

    function isQuotaError(error) {
        if (!error) return false;
        return error.name === 'QuotaExceededError' ||
            error.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
            error.code === 22 ||
            error.code === 1014 ||
            /quota/i.test(errorText(error));
    }

    // Bozuk ham veriyi ayrı bir anahtara kopyalar; asıl anahtara dokunmaz.
    function quarantine(storage, bookId, raw, now, message) {
        const quarantineKey = quarantineKeyFor(bookId, now());
        try {
            storage.setItem(quarantineKey, raw);
            return {
                highlights: [],
                corrupt: true,
                quarantined: true,
                quarantineKey,
                error: `${message} Bozuk veri "${quarantineKey}" anahtarına yedeklendi.`,
            };
        } catch (error) {
            return {
                highlights: [],
                corrupt: true,
                quarantined: false,
                quarantineKey: '',
                error: `${message} Karantina kopyası yazılamadı: ${errorText(error)}`,
            };
        }
    }

    // Karantina anahtarlarını en yeniden eskiye döndürür (damga anahtarın sonunda).
    function listQuarantine(storage, bookId) {
        const prefix = `${KEY_PREFIX}broken-${bookId}-`;
        const keys = [];
        try {
            for (let i = 0; i < storage.length; i++) {
                const k = storage.key(i);
                if (k && k.startsWith(prefix)) keys.push(k);
            }
        } catch (_) { /* yoksay */ }
        return keys.sort().reverse();
    }

    function looksLikeHighlight(value) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
        if (typeof value.groupId === 'string' && value.groupId) return true;
        return Number.isInteger(value.page) && typeof value.text === 'string';
    }

    // Bozuk/kirpılmış kayıttan okunabilen vurgu nesnelerini çıkarır (kaba onarım).
    // Dize/kaçış durumu izlenir; iç içe nesneler tek parça olarak denenir.
    function salvage(raw) {
        if (typeof raw !== 'string' || !raw) return [];
        const found = [];
        const seen = new Set();
        let depth = 0;
        let start = -1;
        let inString = false;
        let escaped = false;
        for (let i = 0; i < raw.length; i++) {
            const ch = raw[i];
            if (inString) {
                if (escaped) escaped = false;
                else if (ch === '\\') escaped = true;
                else if (ch === '"') inString = false;
                continue;
            }
            if (ch === '"') { inString = true; continue; }
            if (ch === '{') {
                if (depth === 0) start = i;
                depth++;
            } else if (ch === '}') {
                depth--;
                if (depth === 0 && start !== -1) {
                    try {
                        const obj = JSON.parse(raw.slice(start, i + 1));
                        if (looksLikeHighlight(obj)) {
                            const id = String(obj.groupId || `${obj.page}|${obj.text}`);
                            if (!seen.has(id)) {
                                seen.add(id);
                                found.push(obj);
                            }
                        }
                    } catch (_) { /* bozuk parça atlanır */ }
                    start = -1;
                } else if (depth < 0) {
                    depth = 0;
                }
            }
        }
        return found;
    }

    function load(storage, bookId, options = {}) {
        const now = typeof options.now === 'function' ? options.now : Date.now;
        let raw;
        try {
            raw = storage.getItem(keyFor(bookId));
        } catch (error) {
            return {
                highlights: [],
                corrupt: true,
                quarantined: false,
                quarantineKey: '',
                error: `Vurgular okunamadı: ${errorText(error)}`,
            };
        }
        if (raw === null || raw === undefined || raw === '') {
            return { highlights: [], corrupt: false, quarantined: false, quarantineKey: '', error: '' };
        }
        let parsed;
        try {
            parsed = JSON.parse(raw);
        } catch (error) {
            return quarantine(storage, bookId, raw, now, `Vurgu kaydı bozuk (${errorText(error)}).`);
        }
        if (!Array.isArray(parsed)) {
            return quarantine(storage, bookId, raw, now, 'Vurgu kaydı beklenen dizi biçiminde değil.');
        }
        return { highlights: parsed, corrupt: false, quarantined: false, quarantineKey: '', error: '' };
    }

    // Kitap silinince tüm vurgu anahtarlarını temizler (#14): ana kayıt, numara sırası
    // ve karantina kopyaları. Başka kitapların anahtarlarına dokunmaz.
    function purgeBook(storage, bookId) {
        const targets = [keyFor(bookId), seqKeyFor(bookId)];
        const brokenPrefix = `${KEY_PREFIX}broken-${bookId}-`;
        try {
            for (let i = 0; i < storage.length; i++) {
                const k = storage.key(i);
                if (k && k.startsWith(brokenPrefix)) targets.push(k);
            }
        } catch (_) { /* yoksay */ }
        let removed = 0;
        for (const k of targets) {
            try {
                storage.removeItem(k);
                removed++;
            } catch (_) { /* yoksay */ }
        }
        return removed;
    }

    function save(storage, bookId, highlights) {
        try {
            storage.setItem(keyFor(bookId), JSON.stringify(highlights));
            return { ok: true, error: '' };
        } catch (error) {
            const error_ = isQuotaError(error)
                ? `Vurgular kaydedilemedi: depolama alanı doldu (${errorText(error)}).`
                : `Vurgular kaydedilemedi: ${errorText(error)}.`;
            return { ok: false, error: error_ };
        }
    }

    return { keyFor, quarantineKeyFor, isQuotaError, listQuarantine, salvage, load, save, purgeBook };
});
