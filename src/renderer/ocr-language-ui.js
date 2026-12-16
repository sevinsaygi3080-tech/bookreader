// OCR dil seçici senkronizasyonu: mevcut kod ve isteğe bağlı etiket gösterimi.
(function () {
    function syncOcrLanguageSelect(lang) {
        const select = document.getElementById('ocr-language-select');
        if (select) select.value = lang;
    }

    function showOcrLanguageLabel(lang) {
        const progress = document.querySelector('#ocr-progress');
        if (progress) {
            progress.textContent = `OCR dili: ${SharedOcrLanguages.label(lang)}`;
            progress.hidden = false;
        }
    }

    window.syncOcrLanguageSelect = (lang) => syncOcrLanguageSelect(lang);
    window.showOcrLanguageLabel = (lang) => showOcrLanguageLabel(lang);
})();
