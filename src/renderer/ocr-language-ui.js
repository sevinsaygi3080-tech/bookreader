// OCR dil seçici UI'si: seçim senkronu, etiket gösterimi ve dil değiştirme bağlaması.
// Dil paketleri (tur/eng) pakete dahildir; durum sorgusu gerekmez — bilinçli olarak basit tutulur.
(function () {
    let facade = null;

    function syncOcrLanguageSelect(lang) {
        const select = document.getElementById('ocr-language-select');
        if (select) select.value = lang || 'tur';
    }

    function showOcrLanguageLabel(lang) {
        const progress = document.querySelector('#ocr-progress');
        if (progress) {
            progress.textContent = `OCR dili: ${SharedOcrLanguages.label(lang)}`;
            progress.hidden = false;
        }
    }

    function onLanguageChange(event) {
        const lang = event.target.value;
        if (facade?.setOcrLanguage) facade.setOcrLanguage(lang);
        else window.OcrController?.setOcrLanguage?.(lang);
    }

    function init(nextFacade) {
        facade = nextFacade || null;
        const select = document.getElementById('ocr-language-select');
        if (!select) return;
        select.value = facade?.getOcrLanguage?.() || window.OcrController?.getOcrLanguage?.() || 'tur';
        select.addEventListener('change', onLanguageChange);
        // Seçici yalnızca OCR motoru yüklüyse görünür (PDF araç çubuğu alanı).
        if (window.Tesseract && window.BookOcr?.OcrManager) {
            document.getElementById('ocr-language-selector-wrapper')?.classList.remove('hidden');
        }
    }

    window.syncOcrLanguageSelect = syncOcrLanguageSelect;
    window.showOcrLanguageLabel = showOcrLanguageLabel;
    window.initOcrLanguageUI = init;
})();
