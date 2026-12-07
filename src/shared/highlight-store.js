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

    // Not numaralarının high-water'ı ayrı anahtarda tutulur (#5: silinen numara yeniden kullanılmaz).
    function seqKeyFor(bookId) {
        return `${KEY_PREFIX}seq-${bookId}`;
    }

    function loadSeq(storage, bookId) {
        try {
            const v = parseInt(storage?.getItem?.(seqKeyFor(bookId)), 10);
            return Number.isInteger(v) && v > 0 ? v : 0;
        } catch (_) {
            return 0;
        }
    }

    function saveSeq(storage, bookId, n) {
        try {
            storage.setItem(seqKeyFor(bookId), String(Math.max(0, Math.floor(n) || 0)));
            return true;
        } catch (_) {
            return false;
        }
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

    return { keyFor, quarantineKeyFor, seqKeyFor, isQuotaError, load, save, loadSeq, saveSeq, purgeBook };
});
