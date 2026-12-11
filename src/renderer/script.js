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

// Başlatma kodu bootstrap.js'tedir.

// Genel API cephesi (ePubViewer + debugEPUB) public-api.js'tedir.
