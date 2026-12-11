// EPUB Viewer - Clean Version

// Vurgu silme penceresi sabiti (PDF_UNDO_MS) pdf-viewer.js'tedir: window.PDF_UNDO_MS.

// Loglayıcı + tanılama halkası logger.js'tedir: window.Logger/diagAction.

// Kenar menüsü kromu sidebar-chrome.js'tedir: window.activateSidebarTab/setSidebarOpen/openSidebarTab/bindSidebarTabs.

// Not yardımcıları notes-helpers.js'tedir: window.highlightTextContent/setEpubHighlightStatus/updateNotesTabBadge.

// Bildirim katmanı (toast) toast.js'tedir: window.showToast + window.toastText.

// Kare bekleme yardımcısı (waitNextFrame) pdf-viewer.js'tedir: window.waitNextFrame.

// Sağ tık bağlam menüsü context-menu.js'tedir: window.showContextMenu.

// İlerleme işareti/çentik çizimi progress-ui.js'tedir: window.updateProgressMarkers/updateChapterTicks.

// Yerel depolama + DOM storage.js'tedir: window.Storage/DOM.

// Güvenlik yardımcıları security-helpers.js'tedir: window.escapeHtmlText/sanitizeEpubHtml/isTypingTarget.

// Hata sınırı error-boundary.js'tedir: window.ErrorBoundary (+ window.onerror).

// Polyfill for ReadableStream async iterator (required for PDF.js v5.7.284)
if (typeof ReadableStream !== 'undefined' && ReadableStream.prototype[Symbol.asyncIterator] === undefined) {
    ReadableStream.prototype[Symbol.asyncIterator] = async function* () {
        const reader = this.getReader();
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) return;
                yield value;
            }
        } finally {
            reader.releaseLock();
        }
    };
}

// EPUB görüntüleyici sınıfı epub-viewer.js'tedir: window.EpubViewer.

// PDF görüntüleyici sınıfı pdf-viewer.js'tedir: window.PdfViewer.

// Uygulama sınıfı app.js'tedir: window.BookReaderApp.

// ============================================
// Copy selected text to clipboard (PDF + EPUB)
// ============================================

document.addEventListener('keydown', (e) => {
    const isCopy = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c';
    if (!isCopy) return;

    const selected = window.getSelection();
    const text = selected ? selected.toString().trim() : '';
    if (!text) return; // let default handling when nothing selected

    if (window.electronAPI?.copyText) {
        e.preventDefault();
        window.electronAPI.copyText(text);
    }
});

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
        if (currentUrl) window.electronAPI?.openExternal?.(currentUrl);
        hide();
    });

    doc.addEventListener('dblclick', (e) => {
        // Sadece okuma alanında çift tıklama: PDF text layer veya EPUB iframe içeriği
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

// ============================================
// Initialize Application
// ============================================

document.addEventListener('DOMContentLoaded', async () => {
    
    if (location.protocol === 'file:' && !window.electronAPI?.isElectron) {
        const errorDiv = document.querySelector('.app .error');
        if (errorDiv) {
            errorDiv.classList.remove('hidden');
            const titleEl = errorDiv.querySelector('.error-title');
            const descEl = errorDiv.querySelector('.error-description');
            if (titleEl) titleEl.textContent = 'file:// Protokolu Desteklenmiyor';
            if (descEl) descEl.innerHTML = 'Bu uygulama file:// protokolu ile calismaz. HTTP sunucusu kullanin.';
        }
        return;
    }

    // Kenar menüsü düğmesi (EPUB + PDF) - inline onclick yerine güvenli listener
    document.getElementById('sidebar-toggle-btn')?.addEventListener('click', () => {
        window.ePubViewer.doSidebar();
    });

    // F3 (Y6): Ayarlar sekmesindeki düğmeler
    document.getElementById('btn-fullscreen')?.addEventListener('click', async () => {
        if (window.electronAPI?.toggleFullscreen) {
            await window.electronAPI.toggleFullscreen();
        } else if (document.fullscreenElement) {
            document.exitFullscreen?.();
        } else {
            document.documentElement.requestFullscreen?.();
        }
    });
    // Görünümü (mevcut sayfa/EPUB görünümü) PDF olarak kaydet
    document.getElementById('btn-save-view-pdf')?.addEventListener('click', async () => {
        const status = document.getElementById('save-view-status');
        if (!window.electronAPI?.printPageToPdf) {
            if (status) status.textContent = 'Kullanılamıyor';
            return;
        }
        try {
            const result = await window.electronAPI.printPageToPdf({});
            if (status) {
                status.textContent = result?.success
                    ? `Kaydedildi (${(result.bytes / 1024).toFixed(0)} KB)`
                    : (result?.canceled ? 'İptal edildi' : `Hata: ${result?.error || 'bilinmiyor'}`);
            }
        } catch (err) {
            if (status) status.textContent = `Hata: ${err?.message || err}`;
        }
    });
    document.getElementById('btn-reset')?.addEventListener('click', () => {
        if (!confirm('Okuma ayarları (tema, yazı tipi, boyut, satır aralığı) varsayılana dönecek. Devam edilsin mi?')) return;
        // F3: yalnızca okuma ayarlarını sil; kitap konumları ve vurgular korunur
        document.querySelectorAll('.chips[data-chips]').forEach(el => {
            try { localStorage.removeItem(el.dataset.chips); } catch (e) {}
        });
        location.reload();
    });

    // Sürümü paket manifestinden okur; HTML'de sabit sürüm tutulmaz
    window.electronAPI?.getAppVersion?.().then((v) => {
        const el = document.querySelector('#app-version');
        if (el && v) el.textContent = `BookReader v${v}`;
    }).catch(() => {});

    // Hakkında panelindeki lisans bağlantıları güvenli harici açma üzerinden açılır
    document.addEventListener('click', (e) => {
        const link = e.target.closest?.('a[data-external]');
        if (!link) return;
        e.preventDefault();
        window.electronAPI?.openExternal?.(link.href);
    });

    // Y2: komut satırı / dosya ilişkilendirme ile açılan kitapları yakala
    window.electronAPI?.onOpenBook?.((filePath) => {
        (async () => {
            // did-finish-load, kitaplığın IndexedDB init'i bitmeden gelebilir
            await window.bookReaderApp?.ready;
            const fileName = filePath.split(/[\\/]/).pop();
            const ext = fileName.toLowerCase().split('.').pop();
            const buffer = await window.electronAPI.readFile(filePath);
            if (ext === 'pdf') {
                return window.bookReaderApp?.loadBookFromBuffer(buffer, fileName, 'pdf');
            } else if (ext === 'epub') {
                // EPUB doğrudan kitaplığa eklenip açılır
                const inst = EpubViewer.instance;
                if (inst) return inst.doBook(buffer, { encoding: 'binary', name: fileName });
            }
        })().catch(err => console.error('[App] Dosya açma hatası:', err));
    });

    // Derin bağlantı: epubviewer://open/<bookId>?page=<n> veya ?cfi=<cfi>
    // Kitap kitaplıkta varsa ID ile açılır ve istenen konuma gidilir.
    window.electronAPI?.onOpenDeepLink?.((link) => {
        (async () => {
            await window.bookReaderApp?.ready;
            const app = window.bookReaderApp;
            if (!app || !link?.bookId) return;
            const target = {};
            if (link.page) target.page = Number(link.page);
            if (link.cfi) target.cfi = String(link.cfi);
            if (link.highlight) target.highlight = String(link.highlight); // #13: PDF vurgu hedefi
            const ok = await app.openBookById(link.bookId, Object.keys(target).length ? target : null);
            if (!ok) console.warn('[App] Derin bağlantı: kitap bulunamadı:', link.bookId);
            else diagAction('deep-link-open', { bookId: link.bookId, page: link.page || null, cfi: link.cfi || null, highlight: link.highlight || null });
        })().catch(err => console.error('[App] Derin bağlantı açma hatası:', err));
    });

    // Initialize main app with library
    try {
        // i18n: kayıtlı dili uygula (varsayılan tr)
        if (window.I18n) {
            window.I18n.applyDom(document);
            document.querySelectorAll('.lang-chip').forEach(chip => {
                chip.classList.toggle('active', chip.dataset.value === window.I18n.current());
            });
            document.querySelectorAll('.lang-chip').forEach(chip => {
                if (chip._langBound) return;
                chip._langBound = true;
                chip.addEventListener('click', () => {
                    const lang = window.I18n.set(chip.dataset.value);
                    window.I18n.applyDom(document, lang);
                    document.querySelectorAll('.lang-chip').forEach(c => c.classList.toggle('active', c.dataset.value === lang));
                    // Kitaplık ekranı JS ile çizildiği için dinamik metinleri de yenile
                    window.bookReaderApp?.getLibrary?.()?.renderLibrary?.();
                    diagAction('language-change', { lang });
                });
            });
        }
        window.bookReaderApp = new BookReaderApp();
    } catch (err) {
        console.error('[App] Başlatma hatası:', err);
        const errorDiv = document.querySelector('.app .error');
        if (errorDiv) {
            errorDiv.classList.remove('hidden');
            const titleEl = errorDiv.querySelector('.error-title');
            const infoEl = errorDiv.querySelector('.error-info');
            if (titleEl) titleEl.textContent = 'Başlatma hatası';
            if (infoEl) infoEl.textContent = String(err?.message || err);
        }
    }

    });

// Global API
window.ePubViewer = {
    doOpenBook: () => EpubViewer.instance?.doOpenBook(),
    doSidebar: () => {
        // EPUB ve PDF için ortak sidebar aç/kapat
        const wrapper = document.querySelector('.sidebar-wrapper');
        if (!wrapper) return;
        const wasOpen = !wrapper.classList.contains('out');
        wrapper.classList.toggle('out');
        SharedSidebarState.writeOpen(localStorage, !wrapper.classList.contains('out')); // #8
        // Açılışta moda göre içeriği hazırla
        if (!wasOpen) {
            const activeTab = document.querySelector('.tab-list .item.active')?.dataset.tab;
            if (window.bookReaderApp) window.bookReaderApp.prepareSidebar?.(activeTab);
        } else {
            // WCAG 2.4.3: sidebar kapandığında odağı toggle düğmesine geri ver
            document.getElementById('sidebar-toggle-btn')?.focus();
        }
    },
    doFullscreen: () => EpubViewer.instance?.doFullscreen(),
    addOcrWords: (words) => window.bookReaderApp?.addOcrWords(words),
    doSearchNav: (direction) => EpubViewer.instance?.navigateSearchResult(direction),
    clearSearchHighlights: () => EpubViewer.instance?.clearSearchHighlights(),
    collectDiagnostics: () => window.bookReaderApp?.collectDiagnostics?.(),
    exportDiagnostics: async (opts) => {
        // Rapor üretimi BookReaderApp.collectDiagnostics içinde (SharedDiagnostics.buildDiagnostics
        // kullanılır); SharedDiagnostics.collectDiagnostics diye bir API yok — duman testi yakaladı.
        const report = await window.bookReaderApp?.collectDiagnostics?.();
        if (!report) return JSON.stringify({ error: 'rapor üretilemedi' });

        // Tanılama raporu için kullanıcı eylemlerini log halkasına yazar (raporun recentActions bölümü).
        // Burası sadece logları doldurur; raporu kaydetme/dışa aktarma işi save callback'te yapılır.

        // Hata raporu: yapılandırılmış issue hedefi varsa taslak, yoksa panoya kopya (PRIVACY.md).
        const saver = opts?.save || ((content, name) => window.electronAPI?.exportDiagnostics?.(content, name));
        const saved = await window.ePubViewer.reportError(report, saver);
        const status = document.getElementById('diagnostics-status');
        if (status) {
            status.textContent = saved?.canceled ? 'İptal edildi'
                : saved?.success ? `Kaydedildi: ${saved.filePath || 'bookreader-diagnostics.json'}`
                : `Hata: ${saved?.error || 'bilinmiyor'}`;
        }
        return JSON.stringify({
            name: report.name,
            generatedAt: report.generatedAt || '',
            version: report.app?.version || '',
            pdfjs: report.libs?.pdfjs || '',
            total: report.library?.total ?? -1,
            logs: Array.isArray(report.logs) ? report.logs.length : -1,
            actions: Array.isArray(report.recentActions) ? report.recentActions.length : -1,
            actionSample: (report.recentActions || []).slice(-3).map(a => a.text).join(' | '),
        });
    },

    // Hata raporu oluşturur; yapılandırılmış bir issue hedefi varsa (BOOKREADER_ISSUE_URL)
    // tarayıcıda taslak açılır, aksi halde rapor panoya kopyalanır (PRIVACY.md uyumlu varsayılan).
    reportError: async (report, save) => {
        const name = `BookReader - Hata Bildirimi: ${report.name}`;
        const payload = JSON.stringify(report, null, 2);
        // Kaydedilen .json dosyası geçerli JSON olmalı (duman testi alanları doğrular);
        // markdown yalnızca panoya/issue gövdesi içindir.
        const content = `**KitapReader Hata Raporu**\n\n\`\`\`json\n${payload}\n\`\`\`\n\nLütfen bu hatayı yeniden üretmek için adımları belirtin. Bu rapor, uygulamanın durumu, loglar ve son 20 kullanıcı eylemini içerir.`;
        const result = await save(payload, 'bookreader-diagnostics.json');

        if (result?.success) {
            const reportResult = await window.electronAPI?.reportDiagnostics?.(name, result.filePath);
            if (reportResult?.skipped) {
                // Hedef yapılandırılmamış: raporu panoya kopyala, hiçbir dış adres açılmaz.
                if (window.electronAPI?.copyText) window.electronAPI.copyText(content);
                else if (navigator.clipboard?.writeText) navigator.clipboard.writeText(content).catch(() => {});
                return { ...result, skipped: true, copiedToClipboard: true };
            }
            return { ...result, report: reportResult };
        }
        return result;
    },
};
window.debugEPUB = () => {
    console.log('=== Debug ===');
    console.log('EpubViewer Instance:', !!EpubViewer.instance);
    console.log('BookReader App:', !!window.bookReaderApp);
    console.log('PDF Viewer:', !!(window.bookReaderApp && window.bookReaderApp.getPdfViewer));
    console.log('Library:', !!(window.bookReaderApp && window.bookReaderApp.getLibrary));
    console.log('=============');
};
