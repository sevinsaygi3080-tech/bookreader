// Sözlük popup'ı: çift tıklayınca seçili kelimeyi gösterir, "Sözlükte ara" dış sözlükte açar.
// Hem ana belge (PDF) hem EPUB iframe içinde çalışır (epub-viewer.js window üzerinden çağırır).
// script.js'ten ayrıldı (#7 ayrıştırma); window.setupDictionaryPopup olarak dışa açılır.
(function () {
    // Sözlük popup'ı: çift tıklayınca seçili kelimeyi gösterir, "Sözlükte ara" dış sözlükte açar.
    // Hem ana belge (PDF) hem EPUB iframe içinde çalışır (epub-viewer.js window üzerinden çağırır).
    function setupDictionaryPopup(doc = document) {
        if (!window.SharedDictionary || doc.__dictPopupBound) return;
        doc.__dictPopupBound = true;

        const wrapper = document.querySelector('.dictionary-wrapper');
        const dictEl = document.querySelector('.dictionary');
        const wordEl = dictEl?.querySelector('.dictionary-word');
        const lookupBtn = dictEl?.querySelector('.dictionary-lookup-btn');
        const closeBtn = dictEl?.querySelector('.dictionary-close-btn');
        if (!wrapper || !dictEl || !wordEl || !lookupBtn) return;

        let currentUrl = null;

        const hide = () => { wrapper.classList.add('hidden'); currentUrl = null; };
        closeBtn?.addEventListener('click', hide);

        lookupBtn.addEventListener('click', () => {
            if (currentUrl) {
                // Önce uygulama içi sözlük penceresi; yoksa sistem tarayıcısına düş
                if (window.electronAPI?.openDictionaryWindow) window.electronAPI.openDictionaryWindow(currentUrl);
                else window.electronAPI?.openExternal?.(currentUrl);
            }
            hide();
        });

        doc.addEventListener('dblclick', (e) => {
            // Sadece okuma alanında çift tıklama: PDF text layer veya EPUB iframe içeriği
            // Debounce: aynı anda birden fazla tetiklenme olmaz
            if (doc.__dictPopupActive) return;
            doc.__dictPopupActive = true;
            setTimeout(() => { doc.__dictPopupActive = false; }, 200);
            const sel = doc.getSelection?.();
            const text = sel ? sel.toString().trim() : '';
            const lang = window.I18n?.current?.() || 'tr';
            const result = window.SharedDictionary.lookup(text, lang);
            if (!result.valid) { hide(); return; }
            currentUrl = result.url;
            wordEl.textContent = result.word;
            lookupBtn.textContent = lang === 'en' ? 'Look up in Wiktionary' : 'Sözlükte ara (TDK)';
            // popup'ı tıklama noktasına konumlandır
            const x = Math.min(e.clientX || 0, (window.innerWidth || 800) - 350);
            const y = Math.min(e.clientY || 0, (window.innerHeight || 600) - 80);
            wrapper.style.left = `${Math.max(8, x)}px`;
            wrapper.style.top = `${Math.max(8, y)}px`;
            wrapper.classList.remove('hidden');
            diagAction('dictionary-lookup', { word: result.word, lang });
        });

        // Döküman dışı tıklama popup'ı kapatır
        doc.addEventListener('mousedown', (e) => {
            if (wrapper.classList.contains('hidden')) return;
            if (!wrapper.contains(e.target)) hide();
        });
    }
    window.setupDictionaryPopup = setupDictionaryPopup;
    // Ana belgeye uygula; EPUB iframe'leri rendition hook'u ile bağlanır
    document.addEventListener('DOMContentLoaded', () => setupDictionaryPopup(document));
})();
