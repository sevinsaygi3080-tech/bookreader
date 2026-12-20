// Kitap yükleme: dosya tamponundan kitaplık kaydı (yinelenen taraması dahil) ve
// EPUB/PDF görüntüleyici yükleme. bookreader-book-loader-controller module.
const DUPLICATE_SCAN_LIMIT = 50;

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

    // Yinelenen kitap taraması: önce kayıtlı fileHash'lere bakılır (ucuz). Hash'i olmayan
    // eski kayıtlar için her kitabın verisi IndexedDB'den okunup SHA-256 hesaplanır; bu
    // binlerce kitapta çok pahalıdır, bu yüzden yalnızca hiç hash yoksa çalışır ve
    // en fazla DUPLICATE_SCAN_LIMIT kitap tarar (kalanı için hash'lere güvenilir).
    async findDuplicateBook(fileHash) {
        const library = this.#getLibrary?.();
        const all = await library.getAllBooks();
        const direct = SharedBookIdentity.findDuplicateByHash(all, fileHash);
        if (direct) return direct;
        const withoutHash = all.filter(book => !book.fileHash);
        if (!withoutHash.length) return null;
        const limit = Math.min(withoutHash.length, DUPLICATE_SCAN_LIMIT);
        for (const book of withoutHash.slice(0, limit)) {
            const stored = await library.getBook(book.id);
            if (stored?.data && await window.BackupController?.sha256?.(stored.data) === fileHash) return book;
        }
        return null;
    }

    // Load book directly from buffer (used by file dialog)
    async loadBookFromBuffer(buffer, fileName, format) {
        const fileHash = await window.BackupController?.sha256?.(buffer);
        const existing = await this.findDuplicateBook(fileHash);
        if (existing) {
            alert(`"${existing.title || fileName}" zaten kitaplıkta var; mevcut kayıt açılıyor.`);
            // getAllBooks meta döndürür (veri ayrı store'da); açmak için tam kayıt gerekir.
            const fullBook = await this.#getLibrary?.().getBook(existing.id);
            if (fullBook) await this.#openBookFromLibrary?.(fullBook);
            return;
        }
        const book = {
            id: 'file-' + Date.now(),
            title: fileName.replace(/\.[^/.]+$/, ""),
            author: '',
            format: format,
            data: buffer,
            fileSize: buffer.byteLength,
            fileHash,
            addedAt: Date.now(), // D2: kitaplıkta listelenmesi için gerekli
            lastReadAt: null,
            lastPosition: format === 'pdf' ? { page: 1 } : null
        };

        // Save to library
        await this.#getLibrary?.().addBook(book);

        // Doğrudan açılan dosyalarda (sürükle-bırak / komut satırı) da
        // sidebar arama ve mod bağlantıları kurulmalı
        this.#setCurrent?.(book, format);
        // Soğuk açılışta okuyucu görünümü gizli başlar: göstermek şart —
        // aksi halde EPUB 0 boyutlu kapsayıcıya çizilir (PDF kendi yolunda gösterir).
        this.#showReader?.();
        window.ReaderTabs?.activate(book);
        this.#prepareSidebar?.(document.querySelector('.tab-list .item.active')?.dataset.tab);

        // Load the book
        if (format === 'epub') {
            await this.loadEpub(book);
        } else if (format === 'pdf') {
            await this.loadPdf(book);
        }
        diagAction('book-open', { file: fileName, format });
        // Doğrudan açılan kitapta da okuma istatistiği oturumu başlasın
        // (kitaplık üzerinden açılışta openBookFromLibrary başlatıyor).
        window.ReadingStatsController?.start(book.id);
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
                bookId: book.id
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