// Çok dilli OCR: yönetici kurulumu, dil değişimi, tek sayfa/toplu OCR ve iptal.
// app.js'teki BookReaderApp OCR metotları buraya taşındı (davranış aynı).
(function () {
    let language = 'tur';
    let dictionary = [];
    let manager = null;
    let batchCancel = null;
    let facade = null;

    const getLanguage = () => language;
    const getDictionary = () => dictionary;

    function createOcrManager() {
        if (!window.BookOcr?.OcrManager) return null;
        const lib = facade?.getLibrary?.();
        const correction = window.BookOcrCorrection;
        return new window.BookOcr.OcrManager({
            createRecognizer: () => {
                const factory = window.BookOcr.tesseractRecognizerFactory(window.Tesseract, {
                    lang: language,
                    langPath: 'app://bundle/libs/ocr/lang',
                    workerPath: 'app://bundle/libs/ocr/worker.min.js',
                    corePath: 'app://bundle/libs/ocr/tesseract-core-lstm.wasm.js',
                    gzip: true,
                    // Son işlem: bilinen özel adlarda û/î/â harflerini geri getirir
                    correct: (result) => correction?.correctOcrResult?.(result, dictionary) || result,
                });
                return factory();
            },
            cache: {
                get: (key) => {
                    const [bookId, page] = key.split(':');
                    return lib.getOcrText(bookId, Number(page));
                },
                set: (key, value) => {
                    const [bookId, page] = key.split(':');
                    return lib.setOcrText(bookId, Number(page), value);
                },
            },
            onProgress: (info) => updateOcrProgress(info),
        });
    }

    function syncLanguageSelect() {
        window.syncOcrLanguageSelect?.(language);
    }

    function setOcrLanguage(code) {
        const lang = SharedOcrLanguages.normalize(code);
        if (lang === language) {
            syncLanguageSelect();
            return;
        }
        cancelOcr();
        language = lang;
        Storage.set('ocrLanguage', lang);
        diagAction('ocr-lang', { lang });
        syncLanguageSelect();
        facade?.getPdfViewer?.()?.setOcrLanguage(lang);
        manager = createOcrManager();
        facade?.getPdfViewer?.()?.setOcrManager(manager);
        window.showOcrLanguageLabel?.(lang);
    }

    function updateOcrProgress(info) {
        const el = document.querySelector('#ocr-progress');
        if (!el) return;
        el.hidden = false;
        if (info.status === 'done') el.textContent = `Sayfa ${info.page} tanındı`;
        else if (info.status === 'running') el.textContent = `Sayfa ${info.page} tanınıyor...`;
        else if (info.status === 'cached') el.textContent = `Sayfa ${info.page} önbellekten alındı`;
    }

    function startOcr() {
        diagAction('ocr-start', { lang: language });
        return facade?.getPdfViewer?.()?.recognizeCurrentPage();
    }

    // Toplu OCR: aralık ('all' | 'remaining' | 'missing-text' | {from,to}) için kitabı tarar.
    // İlerleme araç çubuğundaki #ocr-progress satırında; aynı anda tek iş çalışır.
    async function startOcrBatch(range = 'remaining') {
        const viewer = facade?.getPdfViewer?.();
        if (!viewer?.recognizePages) return null;
        diagAction('ocr-batch-start', { lang: language, range });
        const el = document.querySelector('#ocr-progress');
        // I18n.t(key, lang) imzalıdır; değişkenler burada alt edilir (aksi halde {done} yer tutucuları ham kalır).
        const t = (key, fallback, vars) => {
            let s = window.I18n?.t?.(key) || fallback;
            if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
            return s;
        };
        const cancelBtn = document.querySelector('.pdf-toolbar [data-action="ocr-cancel"]');
        const setProgress = (text) => {
            if (el) { el.textContent = text; el.hidden = !text; }
            // İptal düğmesi yalnızca iş sürerken görünür
            if (cancelBtn) cancelBtn.hidden = !batchCancel;
        };
        batchCancel = { aborted: false };
        if (cancelBtn) cancelBtn.hidden = false;
        const result = await viewer.recognizePages(null, {
            range,
            onProgress: (info) => {
                if (info.status === 'start') {
                    setProgress(t('ocr.batch.progress', `OCR: 0/${info.total} sayfa`, { done: 0, total: info.total }));
                } else if (info.status === 'finished') {
                    setProgress('');
                } else {
                    setProgress(t('ocr.batch.progress', `OCR: ${info.done}/${info.total} sayfa`,
                        { done: info.done, total: info.total }));
                }
            },
        });
        batchCancel = null;
        if (!result || result.busy) {
            setProgress(t('ocr.batch.busy', 'OCR zaten çalışıyor'));
            return result;
        }
        const summary = result.cancelled
            ? t('ocr.batch.cancelled', `OCR iptal edildi (${result.processed} sayfa tanındı)`,
                { done: result.processed })
            : t('ocr.batch.done', `OCR bitti: ${result.processed} sayfa tanındı, ${result.skipped} önbellekten`,
                { done: result.processed, skipped: result.skipped });
        setProgress(summary);
        setTimeout(() => { if (el && el.textContent === summary) setProgress(''); }, 6000);
        return result;
    }

    function cancelOcr() {
        const bookId = SharedOcrLanguages.cacheBookId(facade?.getCurrentBook?.()?.id || '', language);
        manager?.cancelBook(bookId);
        facade?.getPdfViewer?.()?.cancelOcrBatch?.();
    }

    // Kullanıcı sözlüğüne özel adlar ekler; sonraki OCR'larda kullanılır
    function addOcrWords(words) {
        const c = window.BookOcrCorrection;
        if (!c) return [];
        const merged = c.addUserWords(words);
        dictionary = [...(c.DEFAULT_DICTIONARY || []), ...merged];
        return merged;
    }

    window.OcrController = {
        init(nextFacade) {
            facade = nextFacade || null;
            const correction = window.BookOcrCorrection;
            dictionary = [
                ...(correction?.DEFAULT_DICTIONARY || []),
                ...(correction?.loadUserDictionary?.() || []),
            ];
            language = SharedOcrLanguages.normalize(Storage.get('ocrLanguage', 'tur'));
            manager = createOcrManager();
            syncLanguageSelect();
        },
        createManager: createOcrManager,
        getManager: () => manager,
        setOcrLanguage,
        getOcrLanguage: getLanguage,
        startOcr,
        startOcrBatch,
        cancelOcr,
        addOcrWords,
        updateOcrProgress,
    };
})();
