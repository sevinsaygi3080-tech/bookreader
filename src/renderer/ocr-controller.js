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

    function escOcrHtml(s) {
        return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function ensureOcrEditStyles() {
        if (document.getElementById('ocr-edit-modal-style')) return;
        const style = document.createElement('style');
        style.id = 'ocr-edit-modal-style';
        style.textContent = '.ocr-edit-modal{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:10000;padding:16px;}' +
            '.ocr-edit-modal__panel{background:var(--surface,#1e1e1e);color:var(--on-surface,#eee);width:min(760px,100%);max-height:90vh;overflow:auto;border-radius:12px;padding:16px;box-shadow:0 12px 40px rgba(0,0,0,.35);}' +
            '.ocr-edit-modal__header{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px;}' +
            '.ocr-edit-modal__title{margin:0;font-size:1rem;}' +
            '.ocr-edit-modal__close{background:none;border:0;color:inherit;font-size:1.4rem;cursor:pointer;line-height:1;}' +
            '.ocr-edit-modal__hint{margin:0 0 10px 0;opacity:.8;font-size:.9rem;}' +
            '.ocr-edit-modal__text{width:100%;min-height:240px;resize:vertical;border:1px solid var(--outline,rgba(255,255,255,.2));border-radius:8px;background:var(--surface-variant,#2a2a2a);color:inherit;padding:10px;font:inherit;line-height:1.5;box-sizing:border-box;}' +
            '.ocr-edit-modal__actions{display:flex;justify-content:flex-end;gap:8px;margin-top:12px;}' +
            '.ocr-edit-modal__btn{border:0;border-radius:8px;padding:8px 14px;cursor:pointer;font:inherit;}' +
            '.ocr-edit-modal__btn--secondary{background:transparent;color:inherit;border:1px solid var(--outline,rgba(255,255,255,.2));}' +
            '.ocr-edit-modal__btn--primary{background:var(--primary,#4a8df8);color:var(--on-primary,#fff);}';
        document.head.appendChild(style);
    }

    function showOcrEditDialog(text, page) {
        return new Promise((resolve) => {
            ensureOcrEditStyles();
            document.getElementById('ocr-edit-modal')?.remove();
            const t = (key, fallback) => window.I18n?.t?.(key) || fallback;
            const overlay = document.createElement('div');
            overlay.id = 'ocr-edit-modal';
            overlay.className = 'ocr-edit-modal';
            overlay.innerHTML =
                '<div class="ocr-edit-modal__panel" role="dialog" aria-modal="true" aria-label="' + escOcrHtml(t('ocr.edit.title', 'OCR metnini düzenle')) + '">' +
                    '<div class="ocr-edit-modal__header">' +
                        '<h2 class="ocr-edit-modal__title">' + escOcrHtml(t('ocr.edit.title', 'OCR metnini düzenle')) + ' — ' + escOcrHtml(String(page)) + '</h2>' +
                        '<button type="button" class="ocr-edit-modal__close" aria-label="' + escOcrHtml(t('ocr.edit.close', 'Kapat')) + '">×</button>' +
                    '</div>' +
                    '<p class="ocr-edit-modal__hint">' + escOcrHtml(t('ocr.edit.hint', 'Tanınan metni düzeltin. Kaydedilen metin aramada kullanılır.')) + '</p>' +
                    '<textarea class="ocr-edit-modal__text" rows="14" spellcheck="false"></textarea>' +
                    '<div class="ocr-edit-modal__actions">' +
                        '<button type="button" class="ocr-edit-modal__btn ocr-edit-modal__btn--secondary" data-action="cancel">' + escOcrHtml(t('ocr.edit.cancel', 'Vazgeç')) + '</button>' +
                        '<button type="button" class="ocr-edit-modal__btn ocr-edit-modal__btn--primary" data-action="save">' + escOcrHtml(t('ocr.edit.save', 'Kaydet')) + '</button>' +
                    '</div>' +
                '</div>';
            const textarea = overlay.querySelector('.ocr-edit-modal__text');
            textarea.value = text || '';
            const close = (value) => { overlay.remove(); resolve(value); };
            overlay.addEventListener('click', (e) => { if (e.target === overlay) close(null); });
            overlay.querySelector('.ocr-edit-modal__close').addEventListener('click', () => close(null));
            overlay.querySelector('[data-action="cancel"]').addEventListener('click', () => close(null));
            overlay.querySelector('[data-action="save"]').addEventListener('click', () => close(textarea.value));
            overlay.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') { e.preventDefault(); close(null); }
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); close(textarea.value); }
            });
            document.body.appendChild(overlay);
            textarea.focus();
            textarea.setSelectionRange(textarea.value.length, textarea.value.length);
        });
    }

    async function editOcrPage() {
        const book = facade?.getCurrentBook?.();
        const viewer = facade?.getPdfViewer?.();
        const lib = facade?.getLibrary?.();
        if (!book?.id || !viewer || !lib) return;
        const page = viewer.getCurrentPage?.();
        if (!page) return;
        const cacheBookId = SharedOcrLanguages.cacheBookId(book.id, language);
        let result;
        try { result = await lib.getOcrText(cacheBookId, page); } catch (_) { result = null; }
        const hasText = typeof result?.text === 'string';
        const hasWords = Array.isArray(result?.words) && result.words.length > 0;
        if (!hasText && !hasWords) {
            window.showToast?.('error', window.I18n?.t?.('ocr.edit.empty') || 'Bu sayfa için OCR sonucu yok. Önce OCR çalıştırın.');
            return;
        }
        const currentText = hasText
            ? result.text
            : (result.words || []).map((w) => w.text || '').join(' ');
        const edited = await showOcrEditDialog(currentText, page);
        if (edited == null) return;
        const next = { ...(result || {}), text: edited, editedAt: new Date().toISOString() };
        await lib.setOcrText(cacheBookId, page, next);
        window.showToast?.('success', window.I18n?.t?.('ocr.edit.saved') || 'OCR metni kaydedildi');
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
        editOcrPage,
        addOcrWords,
        updateOcrProgress,
    };
})();
