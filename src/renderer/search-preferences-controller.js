// Arama tercihleri: kitap bazlı arama geçmişi ve arama günlüğü ayarları.
// bookreader-search-preferences-controller module.
class SearchPreferencesController {
    #getCurrentBook = null;

    init({ getCurrentBook } = {}) {
        this.#getCurrentBook = getCurrentBook || null;
    }

    bindHistoryClear() {
        // Açık kitabın arama geçmişini siler ve datalist'i boşaltır.
        document.getElementById('search-clear-history')?.addEventListener('click', () => {
            const book = this.#getCurrentBook?.();
            if (!book?.id) return;
            SharedSearchHistory.clear(Storage, book.id);
            this.#renderSearchHistory();
        });
    }

    async bindLogSettings() {
        this.bindHistoryClear();
        const box = document.getElementById('search-log-enabled');
        if (!window.electronAPI?.getSearchLogSettings) return;
        try {
            const settings = await window.electronAPI.getSearchLogSettings();
            if (box) box.checked = settings.enabled !== false;
        } catch (e) {}
        box?.addEventListener('change', () => {
            window.electronAPI.setSearchLogSettings?.(box.checked);
        });
        document.getElementById('clear-search-logs')?.addEventListener('click', () => {
            if (!confirm('Arama günlükleri silinsin mi?')) return;
            window.electronAPI.clearSearchLogs?.();
        });
    }

    // Arama kutusuna son sorguları datalist olarak doldurur (option value ile, güvenli).
    #renderSearchHistory() {
        const dl = document.getElementById('search-history-list');
        if (!dl) return;
        dl.replaceChildren();
        const book = this.#getCurrentBook?.();
        if (!book?.id) return;
        for (const q of SharedSearchHistory.load(Storage, book.id)) {
            const opt = document.createElement('option');
            opt.value = q;
            dl.appendChild(opt);
        }
    }

    renderSearchHistory() {
        this.#renderSearchHistory();
    }

    // Sorguyu açık kitabın geçmişine ekler (en yeni başta, en fazla 10).
    saveSearchQuery(q) {
        const query = String(q || '').trim();
        const book = this.#getCurrentBook?.();
        if (!query || !book?.id) return;
        const next = SharedSearchHistory.add(SharedSearchHistory.load(Storage, book.id), query);
        SharedSearchHistory.save(Storage, book.id, next);
        this.#renderSearchHistory();
    }
}

window.SearchPreferencesController = new SearchPreferencesController();
