// Uygulama sınıfı (BookReaderApp): kitaplık/okuyucu orkestrasyonu, sekmeler,
// oturum geri açma, güncelleme akışı. script.js'ten ayrıldı (#7 ayrıştırma);
// window.BookReaderApp olarak dışa açılır.
window.BookReaderApp = class BookReaderApp {
    #library = null;
    #pdfViewer = null;
    #pdfToolbar = null;
    #ocr = null;
    #ocrLanguage = 'tur';
    #currentBook = null;
    #currentFormat = null;

    constructor() {
        // Y17: asenkron başlatma hatası yakalanıp kullanıcıya gösterilir.
        // ready: açılış dosyası (did-finish-load) kitaplık hazır olmadan gelebilir.
        this.ready = this.#init().catch((err) => { reportFatalError(err); throw err; });
        this.ready.catch(() => {}); // hata paneli zaten gösterildi
    }

    async #init() {
        // Initialize library
        this.#library = new BookLibrary('#library-view', (book, target) => this.#openBookFromLibrary(book, target));
        await this.#library.init();
        window.EpubNotes?.init({ getCurrentBook: () => this.#currentBook });
        window.InfoController?.init({
            getCurrentBook: () => this.#currentBook,
            getCurrentFormat: () => this.#currentFormat,
            getPdfViewer: () => this.#pdfViewer,
        });
        window.BookmarkController?.init({
            getCurrentBook: () => this.#currentBook,
            getPdfViewer: () => this.#pdfViewer,
            getEpubViewer: () => EpubViewer.instance,
        });
        window.BackupController?.init({ getLibrary: () => this.#library });
        window.SearchPreferencesController?.init({ getCurrentBook: () => this.#currentBook });
        window.BookLoaderController?.init({
            getLibrary: () => this.#library,
            getPdfViewer: () => this.#pdfViewer,
            getPdfToolbar: () => this.#pdfToolbar,
            getOcrLanguage: () => this.#ocrLanguage,
            getCurrentBook: () => this.#currentBook,
            setCurrent: (book, format) => { this.#currentBook = book; this.#currentFormat = format; },
            showReader: () => this.#showReader(),
            prepareSidebar: (tab) => this.prepareSidebar(tab),
            openBookFromLibrary: (book) => this.#openBookFromLibrary(book),
            updateReadingProgress: (percent) => this.#updateReadingProgress(percent),
            queuePositionSave: (bookId, position) => this.#queuePositionSave(bookId, position),
            updatePdfIndicator: (position) => this.#updatePdfIndicator(position),
        });
        window.ReaderVisibilityController?.init({
            getSidebarOpen: () => SharedSidebarState.read(localStorage).open,
            setSidebarOpen: (open, persist) => setSidebarOpen(open, persist),
        });
        window.ReaderInputController?.init({
            epubLocationHandler: (e) => {
                const book = this.#currentBook;
                if (book?.format !== 'epub') return;
                const cfi = e.detail?.cfi;
                const percentage = Number(e.detail?.percentage);
                if (Number.isFinite(percentage) && percentage > 0) {
                    this.#updateReadingProgress(percentage <= 1 ? percentage * 100 : percentage);
                }
                if (cfi) {
                    this.#queuePositionSave(book.id,
                        Number.isFinite(percentage) ? { cfi, percentage } : { cfi });
                }
            },
            loadBookFromBuffer: (buffer, name, format) => this.loadBookFromBuffer(buffer, name, format),
        });
        window.ReaderStatusController?.init({
            getPdfViewer: () => this.#pdfViewer,
            getCurrentBook: () => this.#currentBook,
            getFormat: () => this.#currentFormat,
            queuePositionSave: (bookId, position) => this.#queuePositionSave(bookId, position),
        });
        window.PositionController?.init({
            getCurrentBook: () => this.#currentBook,
            getLibrary: () => this.#library,
            getPdfViewer: () => this.#pdfViewer,
        });
        window.ReportController?.init({
            getLibrary: () => this.#library,
            getCurrentBook: () => this.#currentBook,
            getPdfViewer: () => this.#pdfViewer,
            getOcrLanguage: () => this.#ocrLanguage,
        });
        window.ReadingStatsController?.init({
            getCurrentBook: () => this.#currentBook,
            getLibrary: () => this.#library,
        });
        window.DrawingController?.init({
            getCurrentBook: () => this.#currentBook,
            getCurrentFormat: () => this.#currentFormat,
            getLibrary: () => this.#library,
            getPdfViewer: () => this.#pdfViewer,
        });
        window.CoverThemeController?.init({
            getCurrentBook: () => this.#currentBook,
            getCurrentFormat: () => this.#currentFormat,
            getEpubViewer: () => window.EpubViewer?.instance,
            getPdfViewer: () => this.#pdfViewer,
        });
        window.AISummaryController?.init({
            getCurrentBook: () => this.#currentBook,
            getCurrentFormat: () => this.#currentFormat,
            getEpubViewer: () => window.EpubViewer?.instance,
            getPdfViewer: () => this.#pdfViewer,
        });
        window.ReaderTabs?.init({
            getCurrentBookId: () => this.#currentBook?.id ?? null,
            openBookById: (id) => this.openBookById(id),
            showLibrary: () => this.#showLibrary(),
        });

        // Sekmeler EPUB açılmadan da (PDF/kitaplık) çalışmalı
        bindSidebarTabs();
        this.#bindSearchLogSettings();
        this.#bindBackupButtons();
        this.#bindSyncButtons();
        this.#bindCoverThemeButtons();
        this.#bindAIButtons();
        this.#bindUpdateButtons();
        this.#bindProgressMarkerClick();
        this.#bindContextMenus();
        this.#bindFocusMode();
        this.#bindDiagnosticsButton();
        this.#bindDeepLinkButton();
        this.#bindBookmarkButton();
        this.#bindDrawingButtons();

        // OCR yöneticisi: sonuçlar dil + kitap bazında IndexedDB'de önbelleğe alınır.
        // Motor yalnızca kullanıcı bir sayfa için OCR başlattığında oluşturulur.
        window.OcrController?.init({
            getLibrary: () => this.#library,
            getCurrentBook: () => this.#currentBook,
            getPdfViewer: () => this.#pdfViewer,
        });
        this.#ocr = window.OcrController?.getManager() || null;
        window.addEventListener('ocr-language-change', (event) => window.OcrController?.setOcrLanguage(event.detail?.lang));
        // OCR dil seçici UI'sini başlat
        window.initOcrLanguageUI?.({
            getOcrLanguage: () => this.getOcrLanguage(),
            setOcrLanguage: (code) => this.setOcrLanguage(code),
            getOcrManager: () => this.#ocr,
        });

        // Setup back to library button
        const backBtn = document.getElementById('back-to-library');
        backBtn?.addEventListener('click', () => this.#showLibrary());

        // Sayfa gezinme kısayolları. Zoom/döndürme/yazdırma PDFToolbar'da (Y7).
        document.body.addEventListener('keydown', (e) => {
            if (this.#currentFormat !== 'pdf') return;
            if (document.querySelector('.reader-view.hidden')) return;
            if (isTypingTarget(e.target)) return;            // Y8
            if (e.ctrlKey || e.metaKey || e.altKey) return;  // Y7: modifier kombinasyonları PDFToolbar'da
            if (e.key === ' ' && e.target.closest?.('button')) return;

            switch (e.key) {
                case 'ArrowLeft':
                case 'PageUp':
                    this.#pdfViewer?.prevPage();
                    e.preventDefault();
                    break;
                case 'ArrowRight':
                case ' ':
                case 'PageDown':
                    this.#pdfViewer?.nextPage();
                    e.preventDefault();
                    break;
                case 'Home':
                    this.#pdfViewer?.goToPage(1);
                    e.preventDefault();
                    break;
                case 'End':
                    this.#pdfViewer?.goToPage(this.#pdfViewer.getTotalPages());
                    e.preventDefault();
                    break;
            }
        });

        // Notlar arasında klavye dolaşması (PDF): Alt + ↓/↑ sıradaki/önceki notu açar.
        document.addEventListener('keydown', (e) => {
            if (!e.altKey || e.ctrlKey || e.metaKey) return;
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            if (isTypingTarget(e.target)) return;
            if (document.querySelector('.reader-view.hidden')) return;
            if (!this.#pdfViewer?.getTotalPages?.()) return;
            e.preventDefault();
            this.#pdfViewer.focusAdjacentNote(e.key === 'ArrowDown' ? 1 : -1);
        });

        // Ctrl/Cmd + Z = son vurgu silmesini geri al. Yazı alanında tarayıcı geri alması kalır;
        // yalnız not alanındayken son not düzenlemesini geri al.
        document.addEventListener('keydown', (e) => {
            if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
            if (e.key.toLowerCase() !== 'z') return;
            if (isTypingTarget(e.target)) {
                if (e.target.id === 'note-input' && this.#pdfViewer?.undoNoteEdit?.()) e.preventDefault();
                return;
            }
            if (!this.#pdfViewer?.undoDeleteHighlights?.()) return;
            e.preventDefault();
        });

        this.#bindEpubLocation();
        this.#bindDropZone();
        this.#bindCrashRecovery();
        // Açılışta otomatik yedek: doğrulanmış yedek yok/eskiyse arka planda; hata uyarıyla bildirilir.
        window.BackupController?.maybeAutoBackup?.().catch(() => {});
        // Otomatik WebDAV yedeği (2027-01 #6): aynı açılışta, kendi kapılarıyla
        // (kullanıcı anahtarı + URL + otomatik-şifre kapısı + haftalık cadence);
        // sessiz arka plan görevi (toast yok — çevrimdışı öncelikli akış).
        window.BackupController?.maybeAutoWebdavBackup?.().catch(() => {});

        // Son oturum: okuyucu açık kaldıysa sekmeleri geri yükle ve aktif kitabı aç.
        try {
            const activeTabId = window.ReaderTabs?.load() ?? null;
            const validIds = new Set((await this.#library.getAllBooks()).map((b) => String(b.id)));
            window.ReaderTabs?.prune(validIds);
            if (Storage.get('reader-was-open', '') === '1' && activeTabId != null && !this.#currentBook) {
                this.openBookById(activeTabId).catch(() => {});
            }
        } catch (e) { /* sekme geri yükleme en iyi çaba */ }

        // İçindekiler filtresi: girilen metne uymayan girdiler gizlenir; liste yeniden
        // çizilse bile (MutationObserver) filtre korunur.
        const tocList = document.querySelector('.toc-list');
        const tocFilter = document.querySelector('.toc-filter');
        const applyTocFilter = () => {
            if (!tocList || !tocFilter) return;
            const q = SharedText.trLower(tocFilter.value.trim());
            tocList.querySelectorAll('.item').forEach(el => {
                const match = !q || SharedText.trLower(el.textContent || '').includes(q);
                el.style.display = match ? '' : 'none';
            });
        };
        tocFilter?.addEventListener('input', applyTocFilter);
        if (tocList) new MutationObserver(applyTocFilter).observe(tocList, { childList: true });

        // Kılavuz: Ctrl/Cmd + H = tam ekran (PDF araç çubuğundaki H vurgusu kaldırıldı).
        document.addEventListener('keydown', (e) => {
            if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
            if (e.key.toLowerCase() !== 'h') return;
            const t = e.target;
            if (t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA' || t?.isContentEditable) return;
            e.preventDefault();
            if (window.electronAPI?.toggleFullscreen) window.electronAPI.toggleFullscreen();
            else if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
            else document.exitFullscreen?.();
        });

        // Ctrl/Cmd + O = Kitap Ekle (dosya açma) diyaloğu
        document.addEventListener('keydown', (e) => {
            if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
            if (e.key.toLowerCase() !== 'o') return;
            const t = e.target;
            if (t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA' || t?.isContentEditable) return;
            e.preventDefault();
            document.getElementById('library-add-btn')?.click();
        });

        // Ctrl/Cmd + F = Arama sekmesini aç ve kutuya odaklan (PDF ve EPUB)
        document.addEventListener('keydown', (e) => {
            if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
            if (e.key.toLowerCase() !== 'f') return;
            const t = e.target;
            if (t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA' || t?.isContentEditable) return;
            e.preventDefault();
            document.querySelector('.tab-list .item[data-tab="search"]')?.click();
            const box = document.querySelector('.sidebar .search-box');
            if (box) {
                box.focus();
                box.select?.();
            }
        });

        // EPUB'ta +/- ile yazı boyutu (PDF'de bu tuşlar PDFToolbar'da zoom;Bkz. aşağıda guard)
        document.addEventListener('keydown', (e) => {
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            if (e.key !== '+' && e.key !== '=' && e.key !== '-' && e.key !== '_') return;
            if (isTypingTarget(e.target)) return;
            if (this.#currentFormat !== 'epub') return;
            if (document.querySelector('.reader-view.hidden')) return;
            e.preventDefault();
            EpubViewer.instance?.stepFontSize?.(e.key === '+' || e.key === '=' ? 1 : -1);
        });

        // X = arama vurgularını temizle (PDF ve EPUB, yazı alanı dışı)
        document.addEventListener('keydown', (e) => {
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            if (e.key !== 'x' && e.key !== 'X') return;
            const t = e.target;
            if (t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA' || t?.isContentEditable) return;
            e.preventDefault();
            this.#pdfToolbar?.clearSearch?.();
            this.clearSearchHighlights();
        });

        // Initialize PDF viewer
        this.#pdfViewer = new PdfViewer('#pdf-container', (position) => {
            this.#updatePdfIndicator(position);
        }, (outline) => this.#renderPdfOutline(outline), this.#ocr);

        // Initialize PDF Toolbar (modern dropdown menus)
        this.#pdfToolbar = new PDFToolbar('#pdf-toolbar', this.#pdfViewer);

        // Klavye ile içeriğe atlama; Escape ile odak geri alınabilir.
        document.getElementById('skip-to-content')?.addEventListener('click', () => {
            const target = document.querySelector(SharedEpubA11y.focusTarget(this.#currentFormat));
            target?.focus();
        });

        // Sesli okuma (Web Speech API): durum/denetim tts-controller.js modülünde.
        window.BookTts?.init({
            getFormat: () => this.#currentFormat,
            getPdfViewer: () => this.#pdfViewer,
        });

        // Kenar menüsü: dışarı tıklayınca kapat (EPUB + PDF)
        const wrapper = document.querySelector('.sidebar-wrapper');
        wrapper?.addEventListener('click', (e) => {
            if (e.target === wrapper) setSidebarOpen(false);
        });

        // Setup navigation buttons for PDF
        const prevBtn = document.getElementById('reader-prev');
        const nextBtn = document.getElementById('reader-next');

        prevBtn?.addEventListener('click', () => {
            if (this.#currentFormat === 'pdf' && this.#pdfViewer) {
                this.#pdfViewer.prevPage();
            } else if (this.#currentFormat === 'epub') {
                const inst = EpubViewer.instance;
                if (inst && inst.getRendition) {
                    inst.getRendition()?.prev();
                }
            }
        });

        nextBtn?.addEventListener('click', () => {
            if (this.#currentFormat === 'pdf' && this.#pdfViewer) {
                this.#pdfViewer.nextPage();
            } else if (this.#currentFormat === 'epub') {
                const inst = EpubViewer.instance;
                if (inst && inst.getRendition) {
                    inst.getRendition()?.next();
                }
            }
        });


        // Show library initially
        this.#showLibrary();
    }

    async #openBookFromLibrary(book, target = null) {
        // Meta-only kayıtlar (genel arama sonuçları) dosya verisini içermez; tam kaydı al.
        // (Yoksa PDF/EPUB yükleyici boş veriyle "yüklenemedi" hatası verir.)
        if (book && !book.data && this.#library?.getBook) {
            const full = await this.#library.getBook(book.id).catch(() => null);
            if (full?.data) book = full;
        }
        this.#flushPendingPositionSave();
        // Önceki kitabın istatistik süresini kapat ve yaz
        window.ReadingStatsController?.stop();
        // Son açılanlar listesini güncelle
        try {
            const recent = JSON.parse(Storage.get('recent-books', '[]'));
            const filtered = recent.filter(id => id !== book.id);
            Storage.set('recent-books', JSON.stringify([book.id, ...filtered].slice(0, 8)));
        } catch (e) {}
        this.#currentBook = book;
        this.#ocr?.resetBook(book.id);
        this.#currentFormat = book.format;
        // Pencere/görev çubuğu başlığına açık kitabın adını yaz
        document.title = book.title ? `${book.title} — BookReader` : 'BookReader';
        window.SearchPreferencesController?.renderSearchHistory?.();
        // Kayıtlı konumdan okuma ilerlemesini başlat (PDF sayfa veya EPUB yüzdesi)
        this.#updateReadingProgress(
            SharedReadingProgress.percentFromPosition(book.lastPosition, book.totalPages),
        );
        // Format atandıktan sonra sidebar'ı hazırla (PDF arama bağlantısı için kritik)
        this.prepareSidebar(document.querySelector('.tab-list .item.active')?.dataset.tab);

        // Load position from TOML if available (overrides IndexedDB)
        const tomlPosition = await this.#library.loadBookPositionFromToml(book.id);
        if (tomlPosition && (tomlPosition.page || tomlPosition.cfi)) {
            console.log('[App] Loaded position from TOML:', tomlPosition.page || tomlPosition.cfi);
            // F1: mevcut pozisyonu koru, TOML'dan gelen alanlarla birleştir
            const merged = { ...(book.lastPosition || {}), ...tomlPosition };
            this.#currentBook.lastPosition = merged;
            book.lastPosition = merged;
        }

        // Update last read time
        await this.#library.updateBookPosition(book.id, book.lastPosition);

        // Hide library, show reader
        this.#showReader();
        window.ReaderTabs?.activate(book);

        // Kapak tabanlı tema: kitap açıldığında kapaktan renkleri çıkar ve uygula
        window.CoverThemeController?.onBookOpened?.(book);

        // Load book based on format
        if (book.format === 'epub') {
            await this.#loadEpub(book);
        } else if (book.format === 'pdf') {
            await this.#loadPdf(book);
        }

        // Notlar sekmesi rozeti: yeni kitabın toplam vurgu sayısı
        if (book.format === 'epub') {
            updateNotesTabBadge(SharedEpubHighlights.load(Storage, book.id).list.length);
        } else {
            updateNotesTabBadge(this.#pdfViewer?.getHighlights?.()?.length || 0);
        }

        // İlerleme çubuğu vurgu işaretleri: kitap değişince yeniden hesapla
        if (book.format === 'epub') {
            updateProgressMarkers(EpubViewer.instance?.progressMarks?.() || []);
        } else {
            updateProgressMarkers(this.#pdfViewer?.getProgressMarks?.() || []);
        }

        // Bölüm çentikleri: yeni kitabın içindekileri yüklenince dolar
        updateChapterTicks([]);

        // ISBN/DOI çıkarımı (ilk açılışta; kayıtlı olan atlanır)
        await this.#extractAndStoreIdentifier(book);

        // Yer imi düğmesini/listeyi güncelle
        window.BookmarkController?.refreshBookmarksUI();

        // Okuma istatistikleri: yeni kitap için oturum başlat ve süre takibine geç
        window.ReadingStatsController?.start(book.id);
        if (document.querySelector('.tab-list .item.active')?.dataset.tab === 'stats') window.ReadingStatsController?.render();

        // Kitaplık geneli arama sonucundan veya derin bağlantıdan gelen hedefe git.
        // Plan SharedOpenFlow'ta (saf); burada yalnızca adımlar yürütülür.
        const spineHrefs = book.format === 'epub'
            ? (EpubViewer.instance?.getBook?.()?.spine?.spineItems || []).map((s) => s?.href)
            : [];
        const steps = window.SharedOpenFlow?.planOpenTarget?.({ format: book.format, target, spineHrefs })
            || (() => {
                const out = [];
                if (target?.page) {
                    if (book.format === 'pdf') out.push({ kind: 'page', page: Number(target.page) });
                    else if (book.format === 'epub' && spineHrefs[Number(target.page) - 1]) {
                        out.push({ kind: 'href', href: spineHrefs[Number(target.page) - 1] });
                    }
                } else if (target?.cfi && book.format === 'epub') {
                    out.push({ kind: 'cfi', cfi: target.cfi });
                }
                if (target?.highlight && book.format === 'pdf') {
                    out.push({ kind: 'focus-pdf-highlight', groupId: target.highlight });
                } else if (target?.highlight && book.format === 'epub') {
                    out.push({ kind: 'focus-epub-highlight', cfi: target.highlight });
                }
                return out;
            })();
        for (const step of steps) {
            if (step.kind === 'page') {
                this.#pdfViewer.goToPage(step.page);
            } else if (step.kind === 'href') {
                const rendition = EpubViewer.instance?.getRendition?.();
                if (rendition) await rendition.display(step.href);
            } else if (step.kind === 'cfi') {
                // Derin bağlantı: EPUB CFI ile doğrudan konuma git
                try {
                    const rendition = EpubViewer.instance?.getRendition?.();
                    if (rendition) await rendition.display(step.cfi);
                } catch (err) {
                    console.warn('[App] CFI hedefi açılamadı:', step.cfi, err);
                }
            } else if (step.kind === 'focus-pdf-highlight') {
                // #13: PDF'te highlight=grup kimliği (parite)
                this.#pdfViewer?.focusHighlight?.(step.groupId);
            } else if (step.kind === 'focus-epub-highlight') {
                // #13: EPUB'ta highlight=CFI (parite)
                EpubViewer.instance?.focusHighlight?.(step.cfi);
            }
        }
    }

    // Kitap yükleme akışı (yinelenen taraması dahil) BookLoaderController'da.
    async loadBookFromBuffer(buffer, fileName, format) {
        return window.BookLoaderController?.loadBookFromBuffer?.(buffer, fileName, format) ?? null;
    }

    // EPUB/PDF yükleme BookLoaderController'da; kitaplık açılışı ve doğrudan
    // dosya yolları bu cephe üzerinden geçer.
    async #loadEpub(book) {
        return window.BookLoaderController?.loadEpub?.(book) ?? null;
    }

    async #loadPdf(book) {
        return window.BookLoaderController?.loadPdf?.(book) ?? null;
    }

    #updateZoomLevel() {
        window.ReaderStatusController?.updateZoomLevel?.();
    }

    #renderPdfOutline(outline) {
        window.ReaderStatusController?.renderPdfOutline?.(outline);
    }

    #updatePdfIndicator(position) {
        window.ReaderStatusController?.updatePdfIndicator?.(position);
    }

    #updateReadingProgress(percent) {
        window.ReaderStatusController?.updateReadingProgress?.(percent);
    }

    #bindProgressMarkerClick() {
        window.ReaderStatusController?.bindProgressMarkerClick?.();
    }

    setOcrLanguage(code) {
        window.OcrController?.setOcrLanguage(code);
        this.#ocr = window.OcrController?.getManager() || null;
    }

    getOcrLanguage() {
        return window.OcrController?.getOcrLanguage() || this.#ocrLanguage;
    }

    saveSearchQuery(q) {
        return window.SearchPreferencesController?.saveSearchQuery?.(q);
    }

    // Not listesini renge göre filtrele (EPUB notas paneli için; PDF panel PdfViewer'da yönetilir).
    setNotesFilter(filter) {
        window.EpubNotes?.setNotesFilter(filter);
    }

    // Notlarda metin arama (EPUB paneli; PDF paneli PdfViewer'da aynı kutuyu paylaşır).
    setNotesSearch(query) {
        window.EpubNotes?.setNotesSearch(query);
    }

    // Kenar menüsünü aktif formata göre hazırla (Y4)
    prepareSidebar(activeTab) {
        // Kitap/format değişiminde bekleyen EPUB "Geri al" kaydı anlamsız kalır.
        window.EpubNotes?.clearUndo();
        const isPdf = this.#currentFormat === 'pdf';
        document.body.classList.toggle('sidebar-pdf-mode', isPdf);
        document.body.classList.toggle('sidebar-epub-mode', !isPdf);
        // EPUB'da Notlar sekmesini EPUB vurgularıyla doldur; PDF'de varsayılan panel kalsın
        this.#pdfViewer?.setNotesOverride(isPdf || !this.#currentBook ? null : () => window.EpubNotes?.renderNotes());
        // PDF modunda gizli Ayarlar sekmesi seçili kalmasın
        if (isPdf && activeTab === 'settings') activateSidebarTab('toc');
        if (!isPdf) {
            const nav = document.querySelector('.sidebar .search-nav');
            if (nav) nav.hidden = true;
        }

        // PDF modunda Bilgi sekmesini kitap verileriyle doldur
        if (isPdf && this.#currentBook) {
            const b = this.#currentBook;
            const set = (sel, text) => { const el = document.querySelector('.sidebar .info ' + sel); if (el) el.textContent = text || ''; };
            set('.title', b.title);
            set('.author', b.author || 'Bilinmeyen Yazar');
            const desc = document.querySelector('.sidebar .info .description');
            if (desc) desc.textContent = `${b.format?.toUpperCase() || 'PDF'} · ${b.totalPages || '?'} sayfa`;
            const seriesInfo = document.querySelector('.sidebar .info .series-info');
            if (seriesInfo) seriesInfo.classList.add('hidden');
            window.InfoController?.populatePdfInfoDetails(b);
        } else if (!isPdf && this.#currentBook) {
            // EPUB modunda Bilgi sekmesini epub.js verileriyle doldur
            window.InfoController?.populateEpubInfoDetails(this.#currentBook);
        }

        // PDF modunda arama kutusunu PDF aramasına bağla (bir kez)
        const wholeWordBox = document.getElementById('search-whole-word');
        if (wholeWordBox && !wholeWordBox._bound) {
            wholeWordBox._bound = true;
            wholeWordBox.addEventListener('change', () => {
                this.#pdfToolbar?.setWholeWord?.(wholeWordBox.checked);
            });
        }
        const searchBox = document.querySelector('.sidebar .search-box');
        const searchBtn = document.querySelector('.sidebar .search-button');
        if (isPdf && searchBox && !searchBox._pdfBound) {
            searchBox._pdfBound = true;
            const run = () => {
                const q = searchBox.value.trim();
                if (!q) return;
                this.saveSearchQuery(q);
                this.#pdfToolbar?.searchInPdf?.(q);
            };
            searchBox.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') { e.preventDefault(); run(); }
            });
            searchBox.addEventListener('input', () => {
                if (!searchBox.value.trim()) this.#pdfToolbar?.clearSearch?.();
            });
            if (searchBtn && !searchBtn._pdfBound) {
                searchBtn._pdfBound = true;
                searchBtn.addEventListener('click', run);
            }
            document.querySelectorAll('.sidebar [data-search-nav]').forEach(btn => {
                if (btn._pdfBound) return;
                btn._pdfBound = true;
                btn.addEventListener('click', () => {
                    const action = btn.dataset.searchNav;
                    if (action === 'prev') this.#pdfToolbar?.prevResult?.();
                    else if (action === 'next') this.#pdfToolbar?.nextResult?.();
                    else if (action === 'clear') this.#pdfToolbar?.clearSearch?.();
                    else if (action === 'cancel') this.#pdfToolbar?.cancelSearch?.();
                    else if (action === 'export-md') this.#pdfToolbar?.exportSearchResults?.('md');
                    else if (action === 'export-csv') this.#pdfToolbar?.exportSearchResults?.('csv');
                });
            });
        } else if (!isPdf && searchBox && !searchBox._epubNavBound) {
            // EPUB: aynı sayaç ve ↑/↓ kontrolleri, epub.js sonuçlarına bağlı
            searchBox._epubNavBound = true;
            document.querySelectorAll('.sidebar [data-search-nav]').forEach(btn => {
                if (btn._epubNavBound) return;
                btn._epubNavBound = true;
                btn.addEventListener('click', () => {
                    const action = btn.dataset.searchNav;
                    if (action === 'prev') window.ePubViewer?.doSearchNav?.(-1);
                    else if (action === 'next') window.ePubViewer?.doSearchNav?.(1);
                    else if (action === 'clear') window.ePubViewer?.clearSearchHighlights?.();
                });
            });
        }

        // İstatistikler sekmesi seçiliyse içeriği çiz
        if (activeTab === 'stats') window.ReadingStatsController?.render();
    }

    // Sürükle-bırak ve EPUB konum olayı ReaderInputController üzerinden.
    #bindDropZone() {
        window.ReaderInputController?.bindDropZone?.();
    }

    #bindEpubLocation() {
        window.ReaderInputController?.bindEpubLocation?.();
    }

    #queuePositionSave(bookId, position) {
        return window.PositionController?.queuePositionSave(bookId, position);
    }

    #flushPendingPositionSave() {
        return window.PositionController?.flushPendingPositionSave();
    }

    #bindCrashRecovery() {
        window.PositionController?.bindCrashRecovery?.();
    }

    // Sağ tık bağlam menüleri: PDF vurgusu (mevcut menü), metin seçimi (kopyala/vurgula),
    // girdiler (kes/kopyala/yapıştır). Electron yerel menü sunmadığı için elle kurulur.
    #bindContextMenus() {
        window.bindContextMenus?.({
            getCurrentFormat: () => this.#currentFormat,
            getPdfViewer: () => this.#pdfViewer,
        });
    }

    #bindFocusMode() {
        window.bindFocusMode?.(() => !!this.#currentBook);
    }

    #bindUpdateButtons() {
        window.bindUpdateButtons?.();
    }

    #bindDiagnosticsButton() {
        window.ReportController?.bindButtons?.();
    }

    // Derin bağlantı: mevcut açık kitabın konumunu epubviewer:// bağlantısı olarak panoya kopyalar.
    #bindDeepLinkButton() {
        document.getElementById('btn-copy-deeplink')?.addEventListener('click', () => {
            const link = this.currentDeepLink();
            if (!link) return;
            if (window.electronAPI?.copyText) window.electronAPI.copyText(link);
            else if (navigator.clipboard?.writeText) navigator.clipboard.writeText(link).catch(() => {});
            diagAction('deep-link-copy', { bookId: this.#currentBook?.id });
            const btn = document.getElementById('btn-copy-deeplink');
            if (btn) {
                const old = btn.textContent;
                btn.textContent = (globalThis.I18n?.t?.('copy.done') ?? 'Kopyalandı ✓');
                setTimeout(() => { btn.textContent = old; }, 1500);
            }
        });
    }

    // Yer imi düğmesi: mevcut konumu ekler/siler
    #bindBookmarkButton() {
        document.getElementById('bookmark-toggle-btn')?.addEventListener('click', () => {
            const r = window.BookmarkController?.toggleBookmark() || { added: false };
            const btn = document.getElementById('bookmark-toggle-btn');
            if (btn) {
                const t = window.I18n?.t?.(r.added ? 'bookmark.toggle.on' : 'bookmark.toggle.off') || '';
                btn.title = t;
                setTimeout(() => { btn.title = window.I18n?.t?.('bookmark.toggle.title') || ''; }, 1500);
            }
        });
    }

    #bindBackupButtons() {
        window.BackupController?.bindButtons?.();
    }

    #bindDrawingButtons() {
        const toggleBtn = document.getElementById('btn-draw-toggle');
        const toolBtns = document.querySelectorAll('.draw-tool-btn');
        const toggleDrawing = () => {
            const active = window.DrawingController?.isActive?.() || false;
            toolBtns.forEach(b => b.classList.toggle('hidden', !active));
            toggleBtn?.classList.toggle('active', active);
        };
        toggleBtn?.addEventListener('click', () => {
            window.DrawingController?.toggleDrawingMode?.();
            toggleDrawing();
        });
    }

    #bindSyncButtons() {
        const exportBtn = document.getElementById('sync-export');
        const importBtn = document.getElementById('sync-import');
        const statusEl = document.getElementById('sync-status');

        if (!exportBtn || !importBtn) return;

        exportBtn.addEventListener('click', async () => {
            try {
                const url = await window.SharedSyncController.exportPositions(
                    () => this.#library.getAllBooks({ includeTrashed: false })
                );
                const a = document.createElement('a');
                a.href = url;
                a.download = `bookreader-positions-${new Date().toISOString().slice(0, 10)}.json`;
                a.click();
                URL.revokeObjectURL(url);
                statusEl.textContent = window.I18n?.t?.('settings.sync.exported') || 'Exported';
            } catch (err) {
                console.error('[Sync] Export error:', err);
                statusEl.textContent = window.I18n?.t?.('settings.sync.exportError') || 'Export error';
            }
        });

        importBtn.addEventListener('click', async () => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = '.json';
            input.onchange = async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                    const result = await window.SharedSyncController.importPositions(
                        file,
                        () => this.#library.getAllBooks({ includeTrashed: false }),
                        (id, pos, lastReadAt) => this.#library.updateBookPosition(id, pos, lastReadAt)
                    );
                    let impMsg = window.I18n?.t?.('settings.sync.imported') || 'Imported: {imported} books, skipped: {skipped}';
                    impMsg = impMsg.replace('{imported}', String(result.imported)).replace('{skipped}', String(result.skipped));
                    statusEl.textContent = impMsg;
                    if (result.errors.length) {
                        console.warn('[Sync] Import errors:', result.errors);
                    }
                } catch (err) {
                    console.error('[Sync] Import error:', err);
                    statusEl.textContent = window.I18n?.t?.('settings.sync.importError') || 'Import error';
                }
            };
            input.click();
        });

        // WebDAV bulut senkronu: ağ erişimi main süreçte (webdav-sync IPC), CSP korunur.
        const davUi = document.getElementById('webdav-sync-ui');
        const davUrl = document.getElementById('webdav-url');
        const davUser = document.getElementById('webdav-username');
        const davPass = document.getElementById('webdav-password');
        const davUpload = document.getElementById('webdav-upload');
        const davDownload = document.getElementById('webdav-download');
        if (!window.electronAPI?.webdavSync) {
            if (davUi) davUi.hidden = true;
            return;
        }
        const davT = (key, fallback) => window.I18n?.t?.(key) || fallback;
        const fail = (err) => {
            statusEl.textContent = `${davT('settings.sync.webdav.error', 'WebDAV error')}: ${err || ''}`.trim();
        };
        const loadDavField = (id, storageKey) => {
            const el = document.getElementById(id);
            if (!el) return;
            try { el.value = Storage.get(storageKey, '') || ''; } catch (e) { /* yoksay */ }
        };
        const readDavConfig = () => {
            const cfg = {
                url: (davUrl?.value || '').trim(),
                username: (davUser?.value || '').trim(),
                password: davPass?.value || '',
            };
            const check = window.SharedWebdavSync?.validateWebdavUrl?.(cfg.url);
            if (check && !check.ok) {
                statusEl.textContent = davT('settings.sync.webdav.invalidUrl', 'Invalid WebDAV address');
                return null;
            }
            try {
                Storage.set('webdavUrl', cfg.url);
                Storage.set('webdavUser', cfg.username);
                Storage.set('webdavPass', cfg.password);
            } catch (e) { /* yoksay */ }
            return cfg;
        };
        loadDavField('webdav-url', 'webdavUrl');
        loadDavField('webdav-username', 'webdavUser');
        loadDavField('webdav-password', 'webdavPass');

        davUpload?.addEventListener('click', async () => {
            const cfg = readDavConfig();
            if (!cfg) return;
            const Sync = window.SharedSyncController;
            const getAll = () => this.#library.getAllBooks({ includeTrashed: false });
            try {
                // Yazma yarışı koruması: önce bulutu indir, yerel ile birleştir,
                // sonra koşullu yaz (If-Match). GET başarısızsa körü körüne üzerine
                // yazılmaz; 404 ilk yükleme sayılır.
                const remote = await window.electronAPI.webdavSync({ method: 'GET', ...cfg });
                let remotePositions = [];
                let etag = null;
                if (remote?.success) {
                    let parsed;
                    try { parsed = JSON.parse(remote.text || ''); } catch (e) { parsed = null; }
                    if (!Array.isArray(parsed?.positions)) { fail(''); return; }
                    remotePositions = parsed.positions;
                    etag = remote.etag || null;
                } else if (remote?.status !== 404) {
                    fail(remote?.error);
                    return;
                }
                const localPositions = await Sync.collectPositions(getAll);
                const merged = Sync.mergePositions(localPositions, remotePositions);
                const text = Sync.positionsToText(merged);
                const res = await window.electronAPI.webdavSync({
                    method: 'PUT', ...cfg, body: text, ifMatch: etag,
                });
                if (!res?.success) { fail(res?.error); return; }
                // Yerel kütüphaneyi de birleşmiş durumla eşitle (uzaktaki yeniler gelsin)
                await Sync.importPositionsFromText(
                    text, getAll,
                    (id, pos, lastReadAt) => this.#library.updateBookPosition(id, pos, lastReadAt)
                ).catch((e) => console.warn('[Sync] WebDAV local merge after upload:', e));
                statusEl.textContent = davT('settings.sync.webdav.uploaded', 'Positions uploaded to the cloud');
            } catch (err) {
                console.error('[Sync] WebDAV upload error:', err);
                statusEl.textContent = davT('settings.sync.webdav.error', 'WebDAV error');
            }
        });

        davDownload?.addEventListener('click', async () => {
            const cfg = readDavConfig();
            if (!cfg) return;
            try {
                const res = await window.electronAPI.webdavSync({ method: 'GET', ...cfg });
                if (!res?.success) {
                    statusEl.textContent = `${davT('settings.sync.webdav.error', 'WebDAV error')}: ${res?.error || ''}`.trim();
                    return;
                }
                const result = await window.SharedSyncController.importPositionsFromText(
                    res.text || '',
                    () => this.#library.getAllBooks({ includeTrashed: false }),
                    (id, pos, lastReadAt) => this.#library.updateBookPosition(id, pos, lastReadAt)
                );
                let impMsg = davT('settings.sync.imported', 'Imported: {imported} books, skipped: {skipped}');
                impMsg = impMsg.replace('{imported}', String(result.imported)).replace('{skipped}', String(result.skipped));
                statusEl.textContent = impMsg;
            } catch (err) {
                console.error('[Sync] WebDAV download error:', err);
                statusEl.textContent = davT('settings.sync.webdav.error', 'WebDAV error');
            }
        });

        // Yedek (vurgu/not/yerimi/çizim/istatistik): aynı sunucu, komşu dosya.
        // Yükleme koşulludur (GET ETag + If-Match); indirme mevcut geri yükleme
        // yolunu kullanır (şifreli zarf + onay + birleştirme orada uygulanır).
        const BACKUP_MAX_BYTES = window.SharedBackup?.WEBDAV_BACKUP_MAX_BYTES || (64 * 1024 * 1024);
        const davBackupUpload = document.getElementById('webdav-backup-upload');
        const davBackupDownload = document.getElementById('webdav-backup-download');
        davBackupUpload?.addEventListener('click', async () => {
            const cfg = readDavConfig();
            if (!cfg) return;
            const backupUrl = window.SharedWebdavSync?.backupUrlFor?.(cfg.url);
            if (!backupUrl) {
                statusEl.textContent = davT('settings.sync.webdav.invalidUrl', 'Invalid WebDAV address');
                return;
            }
            try {
                const encrypt = !!document.getElementById('backup-encrypt-check')?.checked;
                const backupPassword = document.getElementById('backup-password')?.value || '';
                const payload = await window.BackupController?.buildBackupPayload?.({ encrypt, password: backupPassword });
                if (typeof payload !== 'string' || !payload) throw new Error('backup payload unavailable');
                const existing = await window.electronAPI.webdavSync({
                    method: 'GET', url: backupUrl, username: cfg.username, password: cfg.password, maxBytes: BACKUP_MAX_BYTES,
                });
                let etag = null;
                if (existing?.success) {
                    etag = existing.etag || null;
                } else if (existing?.status !== 404) {
                    fail(existing?.error);
                    return;
                }
                const res = await window.electronAPI.webdavSync({
                    method: 'PUT', url: backupUrl, username: cfg.username, password: cfg.password,
                    body: payload, ifMatch: etag, maxBytes: BACKUP_MAX_BYTES,
                });
                if (!res?.success) { fail(res?.error); return; }
                statusEl.textContent = davT('settings.sync.webdav.backupUploaded', 'Backup uploaded to the cloud');
            } catch (err) {
                console.error('[Sync] WebDAV backup upload error:', err);
                statusEl.textContent = davT('settings.sync.webdav.error', 'WebDAV error');
            }
        });

        davBackupDownload?.addEventListener('click', async () => {
            const cfg = readDavConfig();
            if (!cfg) return;
            const backupUrl = window.SharedWebdavSync?.backupUrlFor?.(cfg.url);
            if (!backupUrl) {
                statusEl.textContent = davT('settings.sync.webdav.invalidUrl', 'Invalid WebDAV address');
                return;
            }
            try {
                const res = await window.electronAPI.webdavSync({
                    method: 'GET', url: backupUrl, username: cfg.username, password: cfg.password, maxBytes: BACKUP_MAX_BYTES,
                });
                if (!res?.success) { fail(res?.error); return; }
                const file = new File([res.text || ''], 'bookreader-backup.json', { type: 'application/json' });
                await window.BackupController?.importBackupFile?.(file);
            } catch (err) {
                console.error('[Sync] WebDAV backup download error:', err);
                statusEl.textContent = davT('settings.sync.webdav.error', 'WebDAV error');
            }
        });

        // Otomatik WebDAV yedek anahtarı (2027-01 #6): Storage kalıcı; açılışta
        // BackupController.maybeAutoWebdavBackup kapılarıyla değerlendirir
        // (kullanıcı anahtarı + URL + şifre kapısı + haftalık cadence).
        const davAutoBox = document.getElementById('webdav-auto-backup');
        if (davAutoBox) {
            davAutoBox.checked = Storage.get('webdavAutoBackup', '') === '1';
            davAutoBox.addEventListener('change', () => {
                Storage.set('webdavAutoBackup', davAutoBox.checked ? '1' : '');
                statusEl.textContent = davAutoBox.checked
                    ? davT('settings.sync.webdav.autoBackupOn', 'Cloud auto-backup on')
                    : davT('settings.sync.webdav.autoBackupOff', 'Cloud auto-backup off');
            });
        }
    }

    #bindCoverThemeButtons() {
        const checkbox = document.getElementById('cover-theme-enabled');
        const resetBtn = document.getElementById('cover-theme-reset');

        if (!checkbox) return;

        checkbox.checked = window.CoverThemeController?.isEnabled?.() !== false;
        checkbox.addEventListener('change', (e) => {
            window.CoverThemeController?.toggle?.();
            try { Storage.set('cover-theme-enabled', e.target.checked ? '1' : '0'); } catch (e) {}
        });

        resetBtn?.addEventListener('click', () => {
            const book = this.#currentBook;
            if (book?.id) {
                try { Storage.remove(`cover-theme-${book.id}`); } catch (e) {}
            }
            if (book) window.CoverThemeController?.onBookOpened?.(book);
        });

        // Kapaksız kitaplara kalıcı üretilmiş kapak yaz (başlık + renk; setBookCover ile).
        const genBtn = document.getElementById('cover-generate-all');
        const genStatus = document.getElementById('cover-generate-status');
        genBtn?.addEventListener('click', async () => {
            const t = (key, fallback) => window.I18n?.t?.(key) || fallback;
            try {
                const books = await this.#library.getAllBooks({ includeTrashed: false });
                const missing = (books || []).filter((b) => b && !b.hasCover && !b.coverBlob);
                if (!missing.length) {
                    if (genStatus) genStatus.textContent = t('settings.coverTheme.generateNone', 'All books already have covers');
                    return;
                }
                let done = 0;
                for (const book of missing) {
                    const dataUrl = window.SharedCoverGenerate?.generateCoverDataUrl?.(book);
                    if (!dataUrl) continue;
                    const b64 = dataUrl.split(',')[1] || '';
                    if (!b64) continue;
                    try {
                        await this.#library.setBookCover(book.id, b64);
                        done++;
                    } catch (e) { /* tek kitap atlanır, toplu iş sürer */ }
                    if (genStatus) {
                        genStatus.textContent = t('settings.coverTheme.generateDone', 'Covers generated: {done}/{total}')
                            .replace('{done}', String(done)).replace('{total}', String(missing.length));
                    }
                }
                await this.#library?.renderLibrary?.();
            } catch (err) {
                console.error('[App] Cover generation error:', err);
            }
        });
    }

    #bindAIButtons() {
        const btn = document.getElementById('btn-ai-summary');
        if (!btn) return;
        btn.addEventListener('click', () => {
            window.AISummaryController?.toggle?.();
        });
    }

    async #bindSearchLogSettings() {
        await window.SearchPreferencesController?.bindLogSettings?.();
    }

    // Duman/ölçüm testleri için: kitaplık ekranına dön ve listeyi çiz.
    async showLibrary() {
        this.#showLibrary();
        await this.#library?.renderLibrary?.();
        return true;
    }

    // Duman/ölçüm testleri için: kitaplık nesnesi.
    get library() { return this.#library; }

    #showLibrary() {
        window.setReaderFocusMode?.(false);
        try { Storage.set('reader-was-open', '0'); } catch (e) {}
        document.title = 'BookReader - EPUB & PDF';
        this.#flushPendingPositionSave();
        window.ReadingStatsController?.stop();
        window.BookTts?.stop(true);
        this.#ocr?.cancelBook(this.#currentBook?.id);
        this.#pdfViewer?.resetOcrPages?.();
        EpubViewer.instance?.clearSearchHighlights?.();
        EpubViewer.instance?.doReset?.();
        this.#pdfViewer?.destroy();
        this.#pdfToolbar?.hide();
        this.#currentBook = null;
        this.#currentFormat = null;
        window.ReaderVisibilityController?.showLibrary?.();
        this.#library?.renderLibrary();
        this.#updateReaderUIButtons(false);
    }

    #showReader() {
        window.ReaderVisibilityController?.showReader?.();
        this.#updateReaderUIButtons(true);
    }

    // Tüm reader-özel düğmelerin görünürlüğunu tek yerden yönet
    #updateReaderUIButtons(show) {
        const bookOpen = show && (this.#currentFormat === 'pdf' || this.#currentFormat === 'epub');
        // Çizim düğmeleri
        if (!bookOpen && window.DrawingController?.isActive?.()) window.DrawingController.toggleDrawingMode();
        const drawing = bookOpen && !!window.DrawingController?.isActive?.();
        document.getElementById('btn-draw-toggle')?.classList.toggle('hidden', !bookOpen);
        document.querySelectorAll('.draw-tool-btn').forEach(b => b.classList.toggle('hidden', !drawing));
        // AI özet düğmesi
        const aiBtn = document.getElementById('btn-ai-summary');
        if (aiBtn) aiBtn.classList.toggle('hidden', !bookOpen);
        // AI panelini kapat
        if (!bookOpen) window.AISummaryController?.close?.();
    }

    // Public accessor for library
    getLibrary() {
        return this.#library;
    }

    // Public accessor for PDF viewer
    getPdfViewer() {
        return this.#pdfViewer;
    }

    // ISBN/DOI çıkarımı (en iyi çaba): EPUB tanımlayıcıları / PDF XMP dc:identifier;
    // ilk açılışta bulunur, kayda işlenir. Hata olursa sessizce geçilir.
    async #extractAndStoreIdentifier(book) {
        try {
            if (!book?.id || !window.SharedBookIsbn) return;
            let isbn = book.isbn || null;
            let doi = book.doi || null;
            if (!isbn || !doi) {
                if (book.format === 'epub') {
                    const md = EpubViewer.instance?.getBook?.()?.metadata;
                    isbn = isbn || SharedBookIsbn.isbnFromIdentifiers(md?.identifiers)
                        || SharedBookIsbn.isbnFromDcIdentifiers(md?.dcIdentifiers);
                    doi = doi || SharedBookDoi?.doiFromIdentifiers(md?.identifiers)
                        || SharedBookDoi?.doiFromDcIdentifiers(md?.dcIdentifiers);
                } else if (book.format === 'pdf') {
                    const pdf = this.#pdfViewer?.getPdfDocument?.();
                    const meta = await pdf?.getMetadata?.().catch(() => null);
                    const dc = meta?.metadata?.get?.('dc:identifier');
                    isbn = isbn || SharedBookIsbn.isbnFromDcIdentifiers(dc);
                    doi = doi || SharedBookDoi?.doiFromDcIdentifiers(dc);
                }
            }
            const updates = {};
            if (isbn && !book.isbn) updates.isbn = isbn;
            if (doi && !book.doi) updates.doi = doi;
            if (Object.keys(updates).length) await this.#library.updateBookMetadata(book.id, updates);
        } catch (e) { /* ISBN/DOI çıkarımı en iyi çaba */ }
    }

    // Derin bağlantı için: kitap ID'siyle kitaplığı açıp hedef konuma gider.
    async openBookById(bookId, target = null) {
        const meta = (await this.#library.getAllBooks()).find(b => String(b.id) === String(bookId));
        if (!meta) return false;
        const fullBook = await this.#library.getBook(meta.id);
        if (!fullBook) return false;
        await this.#openBookFromLibrary(fullBook, target);
        return true;
    }

    // Mevcut açık kitap + konumdan paylaşılabilir derin bağlantı üretir.
    currentDeepLink() {
        const book = this.#currentBook;
        if (!book?.id) return null;
        const pos = { ...(book.lastPosition || {}) };
        // EPUB paritesi: açık konum bir vurgunun tam başlangıcıysa bağlantı vurguyu da hedeflesin.
        if (book.format === 'epub' && pos.cfi && window.SharedEpubHighlights) {
            const res = SharedEpubHighlights.load(Storage, book.id);
            const hlCfi = window.SharedOpenFlow?.epubHighlightForPosition?.(pos, res.list)
                ?? (res.list?.some(h => h.cfi === pos.cfi) ? pos.cfi : null);
            if (hlCfi) pos.highlight = hlCfi;
        }
        return SharedDeepLink.build(book.id, pos);
    }

    // ---- Yer imleri (bookmarks) — BookmarkController cephesi ----
    isBookmarked() {
        return window.BookmarkController?.isBookmarked?.() || false;
    }

    toggleBookmark() {
        return window.BookmarkController?.toggleBookmark?.() || { added: false };
    }

    refreshBookmarksUI() {
        window.BookmarkController?.refreshBookmarksUI?.();
    }

    // Arama vurgularını iki okuyucuda da temizler (X kısayolu ve diğer çağrıcılar)
    clearSearchHighlights() {
        this.#pdfViewer?.clearSearchHighlights?.();
        EpubViewer.instance?.clearSearchHighlights?.();
    }

    // Tanılama / rapor işleri ReportController üzerinden (cephe).
    collectDiagnostics() {
        return window.ReportController?.collectDiagnostics?.() ?? null;
    }

    exportDiagnostics(opts) {
        return window.ReportController?.exportDiagnostics?.(opts) ?? null;
    }

    exportLibraryHighlights(format = 'md') {
        return window.ReportController?.exportLibraryHighlights?.(format) ?? null;
    }

    exportHighlights(format = 'md') {
        return this.#pdfViewer?.renderHighlights?.(format) ?? null;
    }

    // OCR: yalnızca seçili sayfa için, araç çubuğu düğmesiyle başlatılır
    startOcr() {
        return window.OcrController?.startOcr();
    }

    // Toplu OCR: aralık ('all' | 'remaining' | 'missing-text' | {from,to}) için kitabı tarar.
    async startOcrBatch(range = 'remaining') {
        return window.OcrController?.startOcrBatch(range) ?? null;
    }

    cancelOcr() {
        window.OcrController?.cancelOcr();
    }

    async editOcrPage() {
        return window.OcrController?.editOcrPage?.();
    }

    // Kullanıcı sözlüğüne özel adlar ekler; sonraki OCR'larda kullanılır
    addOcrWords(words) {
        return window.OcrController?.addOcrWords(words) || [];
    }
};
