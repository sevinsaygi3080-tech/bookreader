// Yerel depolama sarmalayıcısı + DOM kısayolları. script.js'ten ayrıldı
// (#7 ayrıştırma); window.Storage ve window.DOM olarak dışa açılır.
// Storage: eski get/set/remove API'si + standart Storage API'si
// (getItem/setItem/removeItem/length/key) — paylaşılan modüller (ör.
// SharedEpubHighlights) doğrudan localStorage ile aynı arayüzü kullanabilsin
// diye (#1 EPUB tarafı düzeltmesi).
(function () {
    const Storage = {
        get: (k, d = "") => { try { return localStorage.getItem(k) || d; } catch { return d; } },
        set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
        remove: (k) => { try { localStorage.removeItem(k); } catch {} },
        getItem: (k) => localStorage.getItem(k),
        setItem: (k, v) => localStorage.setItem(k, v),
        removeItem: (k) => localStorage.removeItem(k),
        get length() { return localStorage.length; },
        key: (i) => localStorage.key(i),
    };
    window.Storage = Storage;

    const DOM = { clear: (e) => e && (e.innerHTML = ""), setText: (e, t) => e && (e.textContent = t) };
    window.DOM = DOM;
})();
