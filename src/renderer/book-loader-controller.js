// Kitap yükleme: dosya tamponundan kitaplık kaydı (yinelenen taraması dahil) ve
// EPUB/PDF görüntüleyici yükleme. Tek doğruluk kaynağı BookLibrary.importBookFromBuffer'dır.
class BookLoaderController {
    // Yükleme çağrıları arasında sıra: eski (iptal edilen) yüklemenin sonucu
    // yeni kitabın başlığını/sayfa sayısını/konumunu ezmesin.
    #pdfLoadToken = 0;
    #epubLoadToken = 0; // EPUB konum geri yükleme gecikmeli olduğundan ayrı token

    #getLibrary = null;
    #getPdfViewer = null;
    #getPdfToolbar = null;
    #getOcrLanguage = null;
    #getCurrentBook = null;
    #setCurrent = null;
    #showReader = null;
    #prepareSidebar = null;
    #openBookFromLibrary = null;
    #updateReadingProgress = null;
    #queuePositionSave = null;
    #updatePdfIndicator = null;

    init({
        getLibrary, getPdfViewer, getPdfToolbar, getOcrLanguage,
        getCurrentBook, setCurrent, showReader, prepareSidebar,
        openBookFromLibrary, updateReadingProgress, queuePositionSave,
        updatePdfIndicator,
    } = {}) {
        this.#getLibrary = getLibrary || null;
        this.#getPdfViewer = getPdfViewer || null;
        this.#getPdfToolbar = getPdfToolbar || null;
        this.#getOcrLanguage = getOcrLanguage || null;
        this.#getCurrentBook = getCurrentBook || null;
        this.#setCurrent = setCurrent || null;
        this.#showReader = showReader || null;
        this.#prepareSidebar = prepareSidebar || null;
        this.#openBookFromLibrary = openBookFromLibrary || null;
        this.#updateReadingProgress = updateReadingProgress || null;
        this.#queuePositionSave = queuePositionSave || null;
        this.#updatePdfIndicator = updatePdfIndicator || null;
    }

    async #computeHash(buffer) {
        if (typeof globalThis.BookLibrary !== 'undefined' && globalThis.BookLibrary.computeFileHash) {
            return globalThis.BookLibrary.computeFileHash(buffer);
        }
        return window.BackupController?.sha256?.(buffer) || '';
    }

    // Yinelenen kitap taraması: kitaplığın hash indeksine (ve varsa eski-kayıt taramasına) delege eder.
    async findDuplicateBook(fileHash) {
        const library = this.#getLibrary?.();
        if (!library || !fileHash) return null;
        if (typeof library.findBookByFileHash === 'function') {
            return library.findBookByFileHash(fileHash);
        }
        const all = await library.getAllBooks();
        const direct = window.SharedBookIdentity?.findDuplicateByHash?.(all, fileHash);
        if (direct) return direct;
        for (const book of all.filter(b => !b?.fileHash).slice(0, 50)) {
            const stored = await library.getBook(book.id);
            if (stored?.data && await this.#computeHash(stored.data) === fileHash) return book;
        }
        return null;
    }

    // Dosya tamponundan kitap açar: yinelenen/needsFile kararı ve kayıt BookLibrary'ye aittir.
    async loadBookFromBuffer(buffer, fileName, format) {
        const library = this.#getLibrary?.();
        if (!library) throw new Error('Library not ready');

        let bookId;
        let duplicate = false;
        if (typeof library.importBookFromBuffer === 'function') {
            const res = await library.importBookFromBuffer(buffer, fileName);
            bookId = res?.id ?? res;
            duplicate = !!res?.duplicate;
        } else {
            // Eski/yalın kitaplık yüzeyi için geriye uyumlu yol.
            const fileHash = await this.#computeHash(buffer);
            const existing = await this.findDuplicateBook(fileHash);
            if (existing) {
                bookId = existing.id;
                duplicate = true;
                window.showToast?.('info', `"${existing.title || fileName}" zaten kitaplıkta var.`);
            } else {
                const book = {
                    id: 'file-' + Date.now(),
                    title: String(fileName || '').replace(/\.[^/.]+$/, ''),
                    author: '',
                    format,
                    data: buffer,
                    fileSize: buffer?.byteLength,
                    fileHash,
                    addedAt: Date.now(),
                    lastReadAt: null,
                    lastPosition: format === 'pdf' ? { page: 1 } : null
                };
                bookId = await library.addBook(book);
            }
        }

        const fullBook = await library.getBook(bookId);
        if (!fullBook) return;

        if (duplicate) {
            // Zengin yol zaten toast gösterdi; burada yalnızca mevcut kaydı aç.
            await this.#openBookFromLibrary?.(fullBook);
            return;
        }

        // Yeni kayıt: okuyucuda aç.
        this.#setCurrent?.(fullBook, fullBook.format || format);
        this.#showReader?.();
        window.ReaderTabs?.activate(fullBook);
        this.#prepareSidebar?.(document.querySelector('.tab-list .item.active')?.dataset.tab);

        const actualFormat = fullBook.format || format;
        if (actualFormat === 'epub') {
            await this.loadEpub(fullBook);
        } else if (actualFormat === 'pdf') {
            await this.loadPdf(fullBook);
        }
        diagAction('book-open', { file: fileName, format: actualFormat });
        window.ReadingStatsController?.start(fullBook.id);
    }

    async loadEpub(book) {
        const epubToken = ++this.#epubLoadToken;
        window.BookTts?.stop(true);
        // Y5: EPUB konum değişimini kaydet
        const activeBook = book;
        EpubViewer.onPositionChange = (pos) => {
            if (!activeBook?.id || !pos?.cfi) return;
            const percentage = Number(pos.percentage);
            if (Number.isFinite(percentage) && percentage > 0) {
                this.#updateReadingProgress?.(percentage <= 1 ? percentage * 100 : percentage);
                this.#queuePositionSave?.(activeBook.id, { cfi: pos.cfi, percentage });
            } else {
                this.#queuePositionSave?.(activeBook.id, { cfi: pos.cfi });
            }
        };

        // Set app mode class for CSS-based switching
        const appEl = document.querySelector('.app');
        appEl?.classList.remove('mode-pdf');
        appEl?.classList.add('mode-epub');

        const emptyEl = document.getElementById('reader-empty');
        if (emptyEl) emptyEl.style.display = 'none';

        // Lazily create the EpubViewer when the reader view is visible.
        if (!EpubViewer.instance && typeof ePub === 'function') {
            const readerView = document.getElementById('reader-view');
            if (readerView) {
                EpubViewer.instance = new EpubViewer(readerView);
                // Silme tek politika: EpubViewer silmez, uygulamanın "Geri al" akışını çağırır.
                EpubViewer.instance.setHighlightDeleteHandler((bookId, cfi) => window.EpubNotes?.deleteHighlight(bookId, cfi));
            }
        }

        // Clear PDF viewer if active
        this.#getPdfViewer?.()?.destroy();

        // Show EPUB controls, hide PDF-specific controls
        const prevBtn = document.getElementById('reader-prev');
        const nextBtn = document.getElementById('reader-next');
        prevBtn?.classList.remove('hidden');
        nextBtn?.classList.remove('hidden');

        // EPUB'da araç çubuğu görünür, ama CSS yalnızca gezinme grubunu gösterir
        this.#getPdfToolbar?.()?.show();

        // Ön yükleme: kitap önceden önbelleğe alınmışsa onu kullan (hızlı açılış)
        let preloadedEntry = null;
        if (window.SharedEpubPreload) {
            preloadedEntry = await window.SharedEpubPreload.preload(book.id, async () => {
                const fullBook = await this.#getLibrary?.getBook(book.id);
                return fullBook?.data instanceof ArrayBuffer
                    ? fullBook.data.slice(0)
                    : new Uint8Array(fullBook.data).slice().buffer;
            });
        }

        // Use existing EpubViewer
        const bookContainer = document.getElementById('epub-container');
        bookContainer.innerHTML = '';

        if (EpubViewer.instance) {
            const epubData = book.data instanceof ArrayBuffer
                ? book.data.slice(0)
                : new Uint8Array(book.data).slice().buffer;
            await EpubViewer.instance.doBook(epubData, {
                encoding: 'binary',
                name: book.title,
                bookId: book.id,
                preloadedBook: preloadedEntry,
            });
            if (epubToken !== this.#epubLoadToken) return; // arada başka EPUB açıldı

            // Restore position if available
            if (book.lastPosition && book.lastPosition.cfi) {
                setTimeout(() => {
                    if (epubToken !== this.#epubLoadToken) return; // eski kitabın CFI'dı yeni renditionsa gitmesin
                    const inst = EpubViewer.instance;
                    if (inst && inst.getRendition) {
                        inst.getRendition()?.display(book.lastPosition.cfi);
                    }
                }, 500);
            }
        }

        // EPUB Bilgi sekmesi: okuma süresi önbellekten ya da arka planda hesaplanır
        window.InfoController?.resetEpubInfo();
        window.InfoController?.populateEpubInfoDetails(book);
    }

    async loadPdf(book) {
        this.#pdfLoadToken = (this.#pdfLoadToken || 0) + 1;
        const pdfToken = this.#pdfLoadToken;
        const pdfViewer = this.#getPdfViewer?.();
        window.BookTts?.stop(true);
        pdfViewer?.setOcrLanguage(this.#getOcrLanguage?.() || 'tur');
        // Ensure reader view is actually visible (PDF rendering needs layout)
        const libraryView = document.getElementById('library-view');
        const readerView = document.getElementById('reader-view');
        libraryView?.classList.add('hidden');
        readerView?.classList.remove('hidden');

        // Set app mode class for CSS-based switching
        const appEl = document.querySelector('.app');
        appEl?.classList.remove('mode-epub');
        appEl?.classList.add('mode-pdf');

        // STOP EPUB completely first - destroy and remove iframe
        EpubViewer.instance?.doReset?.();
        const epubContainer = document.getElementById('epub-container');
        if (epubContainer) {
            epubContainer.innerHTML = ''; // Removes iframe completely
        }
        // Nullify instance to prevent any further EPUB operations
        EpubViewer.instance = null;

        const pdfContainer = document.getElementById('pdf-container');
        if (!pdfContainer) {
            console.error('[PDF] #pdf-container not found in DOM');
            return;
        }
        pdfContainer.innerHTML = '';

        const emptyEl = document.getElementById('reader-empty');
        if (emptyEl) emptyEl.style.display = 'none';

        // Show navigation buttons
        const prevBtn = document.getElementById('reader-prev');
        const nextBtn = document.getElementById('reader-next');
        prevBtn?.classList.remove('hidden');
        nextBtn?.classList.remove('hidden');

        // Show modern PDF toolbar
        const pdfToolbar = this.#getPdfToolbar?.();
        pdfToolbar?.show();
        pdfToolbar?.setPdfFileName(book.title);
        pdfViewer?.setDocumentName(book.title);

        // Load PDF
        const startPage = book.lastPosition?.page || 1;
        // IndexedDB'den gelen veriyi pdf.js detach etmesin diye kopya kullan.
        const pdfData = book.data instanceof ArrayBuffer
            ? book.data.slice(0)
            : new Uint8Array(book.data).slice().buffer;
        // Important: wait for container to be visible/layouted; otherwise getBoundingClientRect() returns 0.
        // rAF gelmezse (arka plan sekmesi) zaman aşımı devralır — sınırsız bekleme
        // yüklemeyi sonsuza asardı (soğuk açılışta worker hiç başlamıyordu).
        await waitNextFrame();
        await waitNextFrame();
        const metadata = await pdfViewer?.loadBook(pdfData, book.id, startPage);
        // Y15b: arada başka bir kitap açıldıysa bu yüklemenin devamı yazılmaz
        // (eski yükleme artık yeni kitabın başlığını/sayfa sayısını ezmesin).
        if (pdfToken !== this.#pdfLoadToken) return;

        // Update page indicator directly after load (arrows not required)
        if (metadata && metadata.totalPages > 0) {
            this.#updatePdfIndicator?.({ page: startPage, totalPages: metadata.totalPages });
            // Doğrudan açılan dosyalarda sayfa sayısı yüklenince belli olur; Bilgi sekmesini yenile
            book.totalPages = metadata.totalPages;
            if (this.#getCurrentBook?.() === book) {
                this.#prepareSidebar?.(document.querySelector('.tab-list .item.active')?.dataset.tab);
                window.InfoController?.populatePdfInfoDetails(book);
            }
        }

        // Update title bar
        const titleEl = document.querySelector('.reader-bar .book-title');
        const authorEl = document.querySelector('.reader-bar .book-author');
        if (titleEl) titleEl.textContent = book.title;
        if (authorEl) authorEl.textContent = book.author;
    }
}

window.BookLoaderController = new BookLoaderController();
