// Sözlük popup'ı: çift tıklayınca seçili kelimeyi gösterir, "Sözlükte ara" dış sözlükte açar.
// Hem ana belge (PDF) hem EPUB iframe içinde çalışır (epub-viewer.js window üzerinden çağırır).
// script.js'ten ayrıldı (#7 ayrıştırma); window.setupDictionaryPopup olarak dışa açılır.
(function () {
    // Sözlük popup'ı: çift tıklayınca seçili kelimeyi gösterir, "Sözlükte ara" dış sözlükte açar.
    // Hem ana belge (PDF) hem EPUB iframe içinde çalışır (epub-viewer.js window üzerinden çağırır).
    // docLang: hesaplanmış belge dili (UI dilinden bağımsız çeviri yönü için)
    function setupDictionaryPopup(doc = document, docLang = null) {
        if (!window.SharedDictionary || doc.__dictPopupBound) return;
        doc.__dictPopupBound = true;

        const wrapper = document.querySelector('.dictionary-wrapper');
        const dictEl = document.querySelector('.dictionary');
        const wordEl = dictEl?.querySelector('.dictionary-word');
        const lookupBtn = dictEl?.querySelector('.dictionary-lookup-btn');
        const translateBtn = dictEl?.querySelector('.dictionary-translate-btn');
        const closeBtn = dictEl?.querySelector('.dictionary-close-btn');
        if (!wrapper || !dictEl || !wordEl || !lookupBtn || !translateBtn) return;

        let currentUrl = null;
        let currentTranslateUrl = null;

        const hide = () => {
            wrapper.classList.add('hidden');
            currentUrl = null;
            currentTranslateUrl = null;
        };
        closeBtn?.addEventListener('click', hide);

        // Önce uygulama içi sözlük penceresi; yoksa sistem tarayıcısına düş
        const openUrl = (url) => {
            if (!url) return;
            if (window.electronAPI?.openDictionaryWindow) window.electronAPI.openDictionaryWindow(url);
            else window.electronAPI?.openExternal?.(url);
        };
        lookupBtn.addEventListener('click', () => { openUrl(currentUrl); hide(); });
        translateBtn.addEventListener('click', () => { openUrl(currentTranslateUrl); hide(); });

        doc.addEventListener('dblclick', (e) => {
            // Sadece okuma alanında çift tıklama: PDF text layer veya EPUB iframe içeriği
            // Debounce: aynı anda birden fazla tetiklenme olmaz
            if (doc.__dictPopupActive) return;
            doc.__dictPopupActive = true;
            setTimeout(() => { doc.__dictPopupActive = false; }, 200);
            const sel = doc.getSelection?.();
            const text = sel ? sel.toString().trim() : '';
            const lang = window.I18n?.current?.() || 'tr';
            // PDF'te dil bilgisi yok: seçimin bulunduğu sayfa metninden tahmin et.
            const area = sel?.anchorNode?.parentElement?.closest?.('.textLayer') || doc.body;
            const documentLang = docLang || window.SharedDictionary.detectLanguage(area?.innerText) || lang;
            const result = window.SharedDictionary.lookup(text, lang);
            if (!result.valid) { hide(); return; }
            // Tureng çevirisi: UI dil değil, belge diline göre yönü belirle
            // Hedef, kaynağın karşıtıdır (tr↔en); arayüz dili hedef alınırsa tr→tr oluşur.
            const source = String(documentLang).slice(0, 2).toLowerCase();
            const target = source === 'tr' ? 'en' : (source === 'en' ? 'tr' : lang);
            const translation = window.SharedDictionary.translationLookup(text, source, target);
            currentUrl = result.url;
            currentTranslateUrl = translation.url;
            wordEl.textContent = result.word;
            // İngilizce belgede TDK gösterilmez.
            lookupBtn.style.display = (source === 'en' && lang !== 'en') ? 'none' : '';
            lookupBtn.textContent = lang === 'en' ? 'Look up in Wiktionary' : 'Sözlükte ara (TDK)';
            // Etiket, açılacak çeviri yönüyle aynı olmalı.
            translateBtn.textContent = (source === 'en' || (source !== 'tr' && lang === 'en'))
                ? (window.I18n?.t?.('dictionary.translate.enTr') || 'dictionary.translate.enTr')
                : (window.I18n?.t?.('dictionary.translate.trEn') || 'dictionary.translate.trEn');
            // popup'ı tıklama noktasına konumlandır
            const x = Math.min(e.clientX || 0, (window.innerWidth || 800) - 380);
            const y = Math.min(e.clientY || 0, (window.innerHeight || 600) - 110);
            wrapper.style.left = `${Math.max(8, x)}px`;
            wrapper.style.top = `${Math.max(8, y)}px`;
            wrapper.classList.remove('hidden');
            diagAction('dictionary-lookup', { word: result.word, lang, documentLang });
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
