// EPUB vurguları: CFI tabanlı kayıt listesi (saf mantık, localStorage anahtarı dahil).
// Bozuk kayıtlar karantinaya alınır ve asıl anahtarın üzerine yazılmaz (#1 EPUB tarafı);
// save kota hatasını sessizce yutmaz. purgeBook kitap silinince kalıntı bırakmaz (#14 EPUB tarafı).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedEpubHighlights = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    'use strict';

    function storageKey(bookKey) {
        return `epub-highlights-${String(bookKey || '')}`;
    }

    function quarantineKeyFor(bookKey, stamp) {
        return `epub-highlights-broken-${String(bookKey || '')}-${stamp}`;
    }

    // Storage sarmalayıcısı (get/set) ve yerel localStorage (getItem/setItem) arayüzlerini destekle.
    function read(storage, key) {
        if (typeof storage?.getItem === 'function') return storage.getItem(key);
        return storage?.get ? storage.get(key, null) : null;
    }

    function write(storage, key, value) {
        if (typeof storage?.setItem === 'function') return storage.setItem(key, value);
        return storage?.set ? storage.set(key, value) : undefined;
    }

    function removeKey(storage, key) {
        if (typeof storage?.removeItem === 'function') return storage.removeItem(key);
        return storage?.remove ? storage.remove(key) : undefined;
    }

    function listKeys(storage) {
        if (storage && typeof storage.length === 'number' && typeof storage.key === 'function') {
            const keys = [];
            for (let i = 0; i < storage.length; i++) keys.push(storage.key(i));
            return keys;
        }
        return [];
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
    function quarantine(storage, bookKey, raw, now, message) {
        const quarantineKey = quarantineKeyFor(bookKey, now());
        try {
            write(storage, quarantineKey, raw);
            return {
                list: [], corrupt: true, quarantined: true, quarantineKey,
                error: `${message} Bozuk veri "${quarantineKey}" anahtarına yedeklendi.`,
            };
        } catch (error) {
            return {
                list: [], corrupt: true, quarantined: false, quarantineKey: '',
                error: `${message} Karantina kopyası yazılamadı: ${errorText(error)}`,
            };
        }
    }

    // -> { list, corrupt, quarantined, quarantineKey, error }
    // Bozuk kayıtta liste boş döner ve ham veri karantina anahtarına kopyalanır;
    // bu durumda çağıran save yapmamalı (asıl anahtar korunur).
    function load(storage, bookKey, options = {}) {
        const now = typeof options.now === 'function' ? options.now : Date.now;
        let raw;
        try {
            raw = read(storage, storageKey(bookKey));
        } catch (error) {
            return { list: [], corrupt: true, quarantined: false, quarantineKey: '', error: `EPUB vurguları okunamadı: ${errorText(error)}` };
        }
        if (raw === null || raw === undefined || raw === '') {
            return { list: [], corrupt: false, quarantined: false, quarantineKey: '', error: '' };
        }
        let parsed;
        try {
            parsed = JSON.parse(raw);
        } catch (error) {
            return quarantine(storage, bookKey, raw, now, `EPUB vurgu kaydı bozuk (${errorText(error)}).`);
        }
        if (!Array.isArray(parsed)) {
            return quarantine(storage, bookKey, raw, now, 'EPUB vurgu kaydı beklenen dizi biçiminde değil.');
        }
        return { list: parsed, corrupt: false, quarantined: false, quarantineKey: '', error: '' };
    }

    // -> { ok, error }; kota hatası metni insan okunur biçimde döner.
    function save(storage, bookKey, list) {
        try {
            write(storage, storageKey(bookKey), JSON.stringify(Array.isArray(list) ? list : []));
            return { ok: true, error: '' };
        } catch (error) {
            const error_ = isQuotaError(error)
                ? `EPUB vurguları kaydedilemedi: depolama alanı doldu (${errorText(error)}).`
                : `EPUB vurguları kaydedilemedi: ${errorText(error)}.`;
            return { ok: false, error: error_ };
        }
    }

    // Kitap silinince EPUB vurgu anahtarlarını temizler (#14): ana kayıt + karantina
    // kopyaları. Başka kitapların anahtarlarına dokunmaz.
    function purgeBook(storage, bookKey) {
        const key = storageKey(bookKey);
        const brokenPrefix = `epub-highlights-broken-${String(bookKey || '')}-`;
        const targets = [key];
        try {
            for (const k of listKeys(storage)) {
                if (k && k.startsWith(brokenPrefix)) targets.push(k);
            }
        } catch (_) { /* yoksay */ }
        let removed = 0;
        for (const k of targets) {
            try {
                removeKey(storage, k);
                removed++;
            } catch (_) { /* yoksay */ }
        }
        return removed;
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

    return { storageKey, quarantineKeyFor, isQuotaError, load, save, purgeBook, add, remove, setNote, filterByColor };
});
