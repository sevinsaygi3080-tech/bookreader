// Raporlar: tanılama paketi ve tüm kitaplık vurgularını tek dosyada toplama.
// bookreader-report-controller module.
class ReportController {
    #getLibrary = null;
    #getCurrentBook = null;
    #getPdfViewer = null;
    #getOcrLanguage = null;

    init({ getLibrary, getCurrentBook, getPdfViewer, getOcrLanguage } = {}) {
        this.#getLibrary = getLibrary || null;
        this.#getCurrentBook = getCurrentBook || null;
        this.#getPdfViewer = getPdfViewer || null;
        this.#getOcrLanguage = getOcrLanguage || null;
    }

    bindButtons() {
        document.getElementById('btn-export-diagnostics')?.addEventListener('click', () => this.exportDiagnostics());
        document.getElementById('library-export-highlights-btn')?.addEventListener('click', () => this.#exportLibraryHighlightsFlow('md'));
        // Kitaplık dışa aktarma biçim grubu (CSV/JSON): notlar panelindeki
        // MD/CSV/JSON grubunun aynası — ana düğme Markdown, bunlar diğer biçimler.
        document.querySelectorAll('[data-library-highlight-export]').forEach((btn) => {
            btn.addEventListener('click', () => this.#exportLibraryHighlightsFlow(btn.dataset.libraryHighlightExport));
        });
    }

    // Tanılama raporu nesnesini kurar: sürümler, kitaplık özeti, ayarlar, log halkası.
    // Gizlilik: SharedDiagnostics yolları yalnızca dosya adına indirger.
    async collectDiagnostics() {
        if (typeof SharedDiagnostics === 'undefined' || !SharedDiagnostics) return null;
        let appVersion = null;
        let books = [];
        let diagInfo = null;
        try { appVersion = await window.electronAPI?.getAppVersion?.() || null; } catch { /* yoksay */ }
        try { books = (await this.#getLibrary?.()?.getAllBooks?.()) || []; } catch { /* yoksay */ }
        try { diagInfo = await window.electronAPI?.getDiagnosticsInfo?.() || null; } catch { /* yoksay */ }
        return SharedDiagnostics.buildDiagnostics({
            app: {
                version: appVersion,
                electron: diagInfo?.app?.electron || null,
                node: diagInfo?.app?.node || null,
                chrome: diagInfo?.app?.chrome || null,
                v8: diagInfo?.app?.v8 || null,
                packaged: typeof diagInfo?.app?.packaged === 'boolean' ? diagInfo.app.packaged : null,
                platform: navigator.platform || diagInfo?.app?.platform || null,
                arch: navigator.userAgentData?.architecture || diagInfo?.app?.arch || null,
                locale: navigator.language || null,
                userAgent: navigator.userAgent || null,
            },
            libs: {
                pdfjs: window.pdfjsLib?.version || null,
                epubjs: window.ePub?.version || null,
            },
            library: books,
            settings: {
                theme: Storage.get('theme', ''),
                ocrLanguage: this.#getOcrLanguage?.() || '',
            },
            currentBook: this.#getCurrentBook?.() || null,
            logs: diagCollector?.entries?.() || [],
            extra: {
                readerMode: this.#getCurrentBook?.()?.format || null,
                pdfPages: this.#getPdfViewer?.()?.getTotalPages?.() || 0,
                update: diagInfo?.update || null,
                backupHealth: diagInfo?.backup || null,
                mainErrors: diagInfo?.mainErrors || [],
            },
        });
    }

    // Tanılama raporunu JSON olarak dışa aktarır. `save` enjekte edilebilir (duman testi);
    // varsayılan electronAPI üzerinden kaydetme diyaloğu açar. Başarılıysa raporu döndürür.
    async exportDiagnostics({ save } = {}) {
        const status = document.getElementById('diagnostics-status');
        try {
            const report = await this.collectDiagnostics();
            if (!report) {
                if (status) status.textContent = 'Tanılama modülü yüklenemedi';
                return null;
            }
            const payload = JSON.stringify(report, null, 2);
            const saver = save || ((content, name) => window.electronAPI?.exportDiagnostics?.(content, name));
            if (typeof saver !== 'function') {
                if (status) status.textContent = 'Bu ortamda dışa aktarma desteklenmiyor';
                return null;
            }
            const defaultName = `bookreader-tanilama-${new Date().toISOString().slice(0, 10)}.json`;
            const result = await saver(payload, defaultName);
            if (status) {
                status.textContent = result?.canceled ? 'İptal edildi'
                    : result?.success ? `Kaydedildi: ${result.filePath || defaultName}`
                    : `Hata: ${result?.error || 'bilinmiyor'}`;
            }
            return result?.success ? report : null;
        } catch (err) {
            if (status) status.textContent = `Dışa aktarılamadı: ${err?.message || err}`;
            return null;
        }
    }

    // Kitaplık geneli vurgu dışa aktarma: tüm kitaplardaki (PDF+EPUB) vurguları tek dosyada toplar.
    async exportLibraryHighlights(format = 'md') {
        const lib = this.#getLibrary?.();
        if (!lib || !window.SharedHighlightExport?.renderLibrary) return null;
        const books = await lib.getAllBooks();
        const collected = [];
        for (const book of books) {
            let raw;
            try {
                if (book.format === 'epub') {
                    const res = SharedEpubHighlights.load(Storage, book.id);
                    raw = (res.list || []).map(h => {
                        const idx = window.SharedHighlightMap?.spineIndexFromCfi?.(h.cfi) ?? -1;
                        return { ...h, page: idx >= 0 ? idx + 1 : 1 };
                    });
                } else {
                    raw = SharedHighlightStore.load(localStorage, book.id).highlights || [];
                }
            } catch (e) { raw = []; }
            const normalized = SharedHighlightExport.normalize(raw);
            if (normalized.length) collected.push({ title: book.title || String(book.id), highlights: normalized });
        }
        if (!collected.length) return null;
        return SharedHighlightExport.renderLibrary(format, { books: collected });
    }

    async #exportLibraryHighlightsFlow(format = 'md') {
        const status = document.getElementById('backup-status');
        const setStatus = (text) => { if (status) status.textContent = text; };
        try {
            // Biçim beyaz listesi: dosya adı uzantısı ve içerik aynı biçimden üretilir
            // (renderLibrary de bilinmeyeni reddeder; burada ad tutarlılığı için normalize).
            const norm = String(format).toLowerCase();
            const fmt = ['md', 'csv', 'json'].includes(norm) ? norm : 'md';
            const content = await this.exportLibraryHighlights(fmt);
            if (!content) {
                setStatus('Dışa aktarılacak vurgu yok');
                window.showToast?.('warning', 'Dışa aktarılacak vurgu yok');
                return;
            }
            if (!window.electronAPI?.exportHighlightsFile) {
                setStatus('Dışa aktarma kullanılamıyor');
                return;
            }
            const defaultName = `vurgular-kitaplik-${new Date().toISOString().slice(0, 10)}.${fmt}`;
            const result = await window.electronAPI.exportHighlightsFile(content, defaultName);
            if (result?.canceled) setStatus('İptal edildi');
            else if (result?.success) {
                setStatus('Dışa aktarıldı');
                window.showToast?.('success', 'Dışa aktarıldı');
            } else {
                setStatus('Dışa aktarma hatası');
                window.showToast?.('error', 'Dışa aktarma hatası');
            }
        } catch (err) {
            setStatus(`Dışa aktarma hatası: ${err?.message || err}`);
            window.showToast?.('error', 'Dışa aktarma hatası');
        }
    }
}

window.ReportController = new ReportController();
