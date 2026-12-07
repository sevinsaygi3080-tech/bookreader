// Kenar menüsü durumunun kalıcılığı (#8): açık/kapalı + son sekme (saf, doğrudan test edilir).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedSidebarState = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const OPEN_KEY = 'sidebar-open';
    const TAB_KEY = 'sidebar-tab';

    // storage: localStorage benzeri { getItem, setItem }; hata atarsa sessizce varsayılan döner.
    function read(storage) {
        let open = false;
        let tab = '';
        try {
            open = storage.getItem(OPEN_KEY) === '1';
            tab = String(storage.getItem(TAB_KEY) || '');
        } catch (_) { /* yoksay */ }
        return { open, tab };
    }

    function writeOpen(storage, open) {
        try { storage.setItem(OPEN_KEY, open ? '1' : '0'); } catch (_) { /* yoksay */ }
    }

    function writeTab(storage, tab) {
        try { storage.setItem(TAB_KEY, String(tab || '')); } catch (_) { /* yoksay */ }
    }

    // Kayıtlı sekme listede yoksa (veya boşsa) geçerli bir sekmeye düş.
    function normalizeTab(tab, validTabs, fallback = 'toc') {
        const list = Array.isArray(validTabs) ? validTabs : [];
        if (list.includes(tab)) return tab;
        if (list.includes(fallback)) return fallback;
        return list[0] || fallback;
    }

    return { OPEN_KEY, TAB_KEY, read, writeOpen, writeTab, normalizeTab };
});
