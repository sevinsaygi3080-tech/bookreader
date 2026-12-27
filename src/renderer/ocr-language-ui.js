// OCR dil seçici UI'si: dil değiştirme, paket durumu gösterimi ve indirme.
(function () {
    let facade = null;
    let ocrManager = null;
    let loadingLanguage = null;

    const LANGUAGES = SharedOcrLanguages.LANGUAGES; // [{code, label, file}]

    function getOcrLanguage() {
        return facade?.getOcrLanguage?.() || 'tur';
    }

    function setOcrLanguage(lang) {
        const controller = window.OcrController;
        if (controller?.setOcrLanguage) {
            controller.setOcrLanguage(lang);
        }
    }

    function syncLanguageSelect(lang) {
        const select = document.getElementById('ocr-language-select');
        if (select) {
            select.value = lang || 'tur';
        }
    }

    function showOcrLanguageLabel(lang) {
        const progress = document.querySelector('#ocr-progress');
        if (progress) {
            progress.textContent = `OCR dili: ${SharedOcrLanguages.label(lang)}`;
            progress.hidden = false;
        }
    }

    // Dil paketinin kütüphanede olup olmadığını kontrol et
    async function checkLanguageFile(lang) {
        const path = SharedOcrLanguages.assetPath(lang);
        const response = await fetch(path, { method: 'HEAD' });
        return response.ok;
    }

    // OCR durumunu güncelle (yükleniyor, hazır, bekleniyor)
    async function updateOcrStatusUI() {
        const wrapper = document.getElementById('ocr-language-selector-wrapper');
        if (!wrapper) return;

        const currentLang = getOcrLanguage();
        const turkishReady = await checkLanguageFile('tur');
        const englishReady = await checkLanguageFile('eng');

        const turkishOption = document.querySelector('#ocr-language-select option[value="tur"]');
        const englishOption = document.querySelector('#ocr-language-select option[value="eng"]');

        if (turkishOption) {
            turkishOption.textContent = turkishReady ? 'Türkçe ✓' : 'Türkçe (indirilmiş)';
        }
        if (englishOption) {
            englishOption.textContent = englishReady ? 'English ✓' : 'English (not installed)';
            englishOption.disabled = !englishReady;
        }

        // OCR aktifse UI göster
        const ocrAvailable = !!window.Tesseract && !!window.BookOcr?.OcrManager;
        wrapper.classList.toggle('hidden', !ocrAvailable);
    }

    // Dil değişikliği handler
    function onLanguageChange() {
        const select = document.getElementById('ocr-language-select');
        if (!select) return;
        const lang = select.value;

        // Seçilen dil kütüphanede yoksa uyarı göster
        if (!['tur', 'eng'].includes(lang)) return;

        const available = checkLanguageFile(lang);
        if (!available) {
            window.showToast?.('warning', `OCR paketi yüklü değil: ${lang}`);
            return;
        }

        setOcrLanguage(lang);
        syncLanguageSelect(lang);
    }

    // Başlatma
    function init(nextFacade) {
        facade = nextFacade || null;
        ocrManager = window.OcrController || null;

        if (ocrManager) {
            // Dil seçici event listener'ı
            const select = document.getElementById('ocr-language-select');
            if (select) {
                select.value = getOcrLanguage();
                select.addEventListener('change', onLanguageChange);
            }

            // OCR durumunu periyodik olarak güncelle
            setInterval(updateOcrStatusUI, 5000);
            updateOcrStatusUI();
        }
    }

    // DOM yüklendiğinde otomatik başlat
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            // app.js başlatma sırasında init() çağrılır
        });
    }

    // Public API
    window.syncOcrLanguageSelect = (lang) => syncLanguageSelect(lang);
    window.showOcrLanguageLabel = (lang) => showOcrLanguageLabel(lang);
    window.initOcrLanguageUI = init;
})();