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

// Sözlük popup'ı dictionary-popup.js'tedir: window.setupDictionaryPopup.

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

// Genel API cephesi (ePubViewer + debugEPUB) public-api.js'tedir.
