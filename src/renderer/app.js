// Uygulama sınıfı (BookReaderApp): kitaplık/okuyucu orkestrasyonu, sekmeler,
// oturum geri açma, güncelleme akışı. script.js'ten ayrıldı (#7 ayrıştırma);
// window.BookReaderApp olarak dışa açılır.
const DUPLICATE_SCAN_LIMIT = 50;

window.BookReaderApp = class BookReaderApp {
    #library = null;
    #pdfLoadToken = 0; // #loadPdf çağrıları arasında sıra: eski yükleme sonucu ezilmesin
    #epubLoadToken = 0; // #loadEpub çağrıları arasında sıra (konum geri yükleme gecikmeli)
    #epubViewer = null;
    #pdfViewer = null;
    #epubUndo = null; // EPUB: son silmeden önceki liste ({ bookId, list }) "Geri al" için
    #epubUndoTimer = null;
    #pdfToolbar = null;
    #ocr = null;
    #ocrLanguage = 'tur';
    #ocrDictionary = [];
    #currentBook = null;
    #currentFormat = null;
    #focusMode = false;
    #readerTabs = []; // açık kitap sekmeleri: [{ id, title }]
    #notesFilter = 'all'; // EPUB not filtresi (PDF #'ninkinden ayrı)
    #notesSearch = ''; // EPUB not araması (renk filtresiyle birlikte)
    #pendingSave = null;
    #crashRecoveryTimer = null; // periyodik güvenlik kaydı zamanlayıcısı
    // Okuma istatistikleri takibi
    #statsBookId = null;
    #statsAccum = 0;
    #statsLastTick = 0;
    #statsTimer = null;
    #statsFlushBound = null;
    #statsRenderToken = 0;
    #ttsState = 'idle';
    #ttsRate = 1;
    #ttsPending = false;
    #ttsVoicesBound = false;
    #ttsContinuous = false;
    #ttsUtterances = [];
    #lastEpubInfoId = null;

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

        // Sekmeler EPUB açılmadan da (PDF/kitaplık) çalışmalı
        bindSidebarTabs();
        this.#bindSearchLogSettings();
        this.#bindBackupButtons();
        this.#bindUpdateButtons();
        this.#bindProgressMarkerClick();
        this.#bindContextMenus();
        this.#bindFocusMode();
        this.#bindDiagnosticsButton();
        this.#bindDeepLinkButton();
        this.#bindBookmarkButton();

        // OCR yöneticisi: sonuçlar dil + kitap bazında IndexedDB'de önbelleğe alınır.
        // Motor yalnızca kullanıcı bir sayfa için OCR başlattığında oluşturulur.
        const correction = window.BookOcrCorrection;
        this.#ocrDictionary = [
            ...(correction?.DEFAULT_DICTIONARY || []),
            ...(correction?.loadUserDictionary?.() || []),
        ];
        this.#ocrLanguage = SharedOcrLanguages.normalize(Storage.get('ocrLanguage', 'tur'));
        this.#ocr = this.#createOcrManager();
        window.addEventListener('ocr-language-change', (event) => this.setOcrLanguage(event.detail?.lang));
        this.#syncOcrLanguageSelect();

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
        this.#maybeAutoBackup().catch(() => {});

        // Son oturum: okuyucu açık kaldıysa sekmeleri geri yükle ve aktif kitabı aç.
        try {
            const activeTabId = this.#loadReaderTabs();
            const validIds = new Set((await this.#library.getAllBooks()).map((b) => String(b.id)));
            const beforeCount = this.#readerTabs.length;
            this.#readerTabs = this.#readerTabs.filter((t) => validIds.has(String(t.id)));
            if (this.#readerTabs.length !== beforeCount) this.#saveReaderTabs();
            this.#renderReaderTabs();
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

        // Arama geçmişi temizleme düğmesi: açık kitabın geçmişini siler ve listeyi boşaltır
        document.getElementById('search-clear-history')?.addEventListener('click', () => {
            const book = this.#currentBook;
            if (!book?.id) return;
            SharedSearchHistory.clear(Storage, book.id);
            this.#renderSearchHistory();
        });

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

        // Sesli okuma (Web Speech API)
        document.getElementById('tts-play')?.addEventListener('click', () => this.#toggleTts());
        document.getElementById('tts-stop')?.addEventListener('click', () => this.#stopTts());
        const rateSelect = document.getElementById('tts-rate-select');
        if (rateSelect) {
            rateSelect.value = String(SharedTts.normalizeRate(Storage.get('tts-rate', '1')));
            this.#ttsRate = SharedTts.normalizeRate(rateSelect.value);
            rateSelect.addEventListener('change', () => {
                this.#ttsRate = SharedTts.normalizeRate(rateSelect.value);
                Storage.set('tts-rate', String(this.#ttsRate));
            });
        }
        const continuous = document.getElementById('tts-continuous');
        if (continuous) {
            continuous.checked = Storage.get('tts-continuous', '0') === '1';
            this.#ttsContinuous = continuous.checked;
            continuous.addEventListener('change', () => {
                this.#ttsContinuous = continuous.checked;
                Storage.set('tts-continuous', continuous.checked ? '1' : '0');
            });
        }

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
        this.#stopReadingStats();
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
        this.#renderSearchHistory();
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
        this.#activateReaderTab(book);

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

        // ISBN çıkarımı (ilk açılışta bir kez; kayıtlıysa atlanır)
        await this.#extractAndStoreIsbn(book);

        // Yer imi düğmesini/listeyi güncelle
        this.refreshBookmarksUI();

        // Okuma istatistikleri: yeni kitap için oturum başlat ve süre takibine geç
        this.#startReadingStats(book.id);
        if (document.querySelector('.tab-list .item.active')?.dataset.tab === 'stats') this.#renderStats();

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

    // Load book directly from buffer (used by file dialog)
    // Yinelenen kitap taraması: önce kayıtlı fileHash'lere bakılır (ucuz). Hash'i olmayan
    // eski kayıtlar için her kitabın verisi IndexedDB'den okunup SHA-256 hesaplanır; bu
    // binlerce kitapta çok pahalıdır, bu yüzden yalnızca hiç hash yoksa çalışır ve
    // en fazla DUPLICATE_SCAN_LIMIT kitap tarar (kalanı için hash'lere güvenilir).
    async #findDuplicateBook(fileHash) {
        const all = await this.#library.getAllBooks();
        const direct = SharedBookIdentity.findDuplicateByHash(all, fileHash);
        if (direct) return direct;
        const withoutHash = all.filter(book => !book.fileHash);
        if (!withoutHash.length) return null;
        const limit = Math.min(withoutHash.length, DUPLICATE_SCAN_LIMIT);
        for (const book of withoutHash.slice(0, limit)) {
            const stored = await this.#library.getBook(book.id);
            if (stored?.data && await this.#sha256(stored.data) === fileHash) return book;
        }
        return null;
    }

    async loadBookFromBuffer(buffer, fileName, format) {
        const fileHash = await this.#sha256(buffer);
        const existing = await this.#findDuplicateBook(fileHash);
        if (existing) {
            alert(`"${existing.title || fileName}" zaten kitaplıkta var; mevcut kayıt açılıyor.`);
            // getAllBooks meta döndürür (veri ayrı store'da); açmak için tam kayıt gerekir.
            const fullBook = await this.#library.getBook(existing.id);
            if (fullBook) await this.#openBookFromLibrary(fullBook);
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
        await this.#library.addBook(book);

        // Doğrudan açılan dosyalarda (sürükle-bırak / komut satırı) da
        // sidebar arama ve mod bağlantıları kurulmalı
        this.#currentBook = book;
        this.#currentFormat = format;
        // Soğuk açılışta okuyucu görünümü gizli başlar: göstermek şart —
        // aksi halde EPUB 0 boyutlu kapsayıcıya çizilir (PDF kendi yolunda gösterir).
        this.#showReader();
        this.#activateReaderTab(book);
        this.prepareSidebar(document.querySelector('.tab-list .item.active')?.dataset.tab);

        // Load the book
        if (format === 'epub') {
            await this.#loadEpub(book);
        } else if (format === 'pdf') {
            await this.#loadPdf(book);
        }
        diagAction('book-open', { file: fileName, format });
        // Doğrudan açılan kitapta da okuma istatistiği oturumu başlasın
        // (kitaplık üzerinden açılışta #openBookFromLibrary başlatıyor).
        this.#startReadingStats(book.id);
    }

    async #loadEpub(book) {
        const epubToken = ++this.#epubLoadToken;
        this.#stopTts(true);
        // Y5: EPUB konum değişimini kaydet
        const activeBook = book;
        EpubViewer.onPositionChange = (pos) => {
            if (!activeBook?.id || !pos?.cfi) return;
            const percentage = Number(pos.percentage);
            if (Number.isFinite(percentage) && percentage > 0) {
                this.#updateReadingProgress(percentage <= 1 ? percentage * 100 : percentage);
                this.#queuePositionSave(activeBook.id, { cfi: pos.cfi, percentage });
            } else {
                this.#queuePositionSave(activeBook.id, { cfi: pos.cfi });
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
                // Silme tek politika: EpubViewer silmez, BookReaderApp'in "Geri al" akışını çağırır.
                EpubViewer.instance.setHighlightDeleteHandler((bookId, cfi) => this.#deleteEpubHighlight(bookId, cfi));
            }
        }
        
        // Clear PDF viewer if active
        this.#pdfViewer?.destroy();

        // Show EPUB controls, hide PDF-specific controls
        const prevBtn = document.getElementById('reader-prev');
        const nextBtn = document.getElementById('reader-next');
        prevBtn?.classList.remove('hidden');
        nextBtn?.classList.remove('hidden');

        // EPUB'da araç çubuğu görünür, ama CSS yalnızca gezinme grubunu gösterir
        this.#pdfToolbar?.show();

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
        this.#lastEpubInfoId = null;
        this.#populateEpubInfoDetails(book);
    }

    async #loadPdf(book) {
        this.#pdfLoadToken = (this.#pdfLoadToken || 0) + 1;
        const pdfToken = this.#pdfLoadToken;
        this.#stopTts(true);
        this.#pdfViewer.setOcrLanguage(this.#ocrLanguage);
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
        this.#pdfToolbar?.show();
        this.#pdfToolbar?.setPdfFileName(book.title);
        this.#pdfViewer.setDocumentName(book.title);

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
        const metadata = await this.#pdfViewer.loadBook(pdfData, book.id, startPage);
        // Y15b: arada başka bir kitap açıldıysa bu yüklemenin devamı yazılmaz
        // (eski yükleme artık yeni kitabın başlığını/sayfa sayısını ezmesin).
        if (pdfToken !== this.#pdfLoadToken) return;

        // Update page indicator directly after load (arrows not required)
        if (metadata && metadata.totalPages > 0) {
            this.#updatePdfIndicator({ page: startPage, totalPages: metadata.totalPages });
            // Doğrudan açılan dosyalarda sayfa sayısı yüklenince belli olur; Bilgi sekmesini yenile
            book.totalPages = metadata.totalPages;
            if (this.#currentBook === book) {
                this.prepareSidebar(document.querySelector('.tab-list .item.active')?.dataset.tab);
                this.#populatePdfInfoDetails(book);
            }
        }

        // Update title bar
        const titleEl = document.querySelector('.reader-bar .book-title');
        const authorEl = document.querySelector('.reader-bar .book-author');
        if (titleEl) titleEl.textContent = book.title;
        if (authorEl) authorEl.textContent = book.author;

        // Update zoom level display
        this.#updateZoomLevel();
    }

    #updateZoomLevel() {
        const zoomLevelEl = document.getElementById('zoom-level-display');
        if (zoomLevelEl && this.#pdfViewer) {
            const scale = this.#pdfViewer.getScale();
            zoomLevelEl.textContent = `${Math.round(scale * 100)}%`;
        }
    }

    // PDF içindekilerini (outline) kenar menüsündeki TOC listesine doldur
    #renderPdfOutline(outline) {
        const list = document.querySelector('.toc-list');
        if (!list) return;
        list.innerHTML = '';
        if (!outline || outline.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'item';
            empty.textContent = 'Bu PDF için içindekiler yok';
            list.appendChild(empty);
            updateChapterTicks([]);
            return;
        }

        const flat = window.SharedPdfDestination?.flattenOutline?.(outline) || [];
        for (const item of flat) {
            const a = document.createElement('a');
            a.className = 'item';
            a.textContent = '\u00A0'.repeat(item.depth * 2) + String(item.title || '').trim();
            a.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.#gotoPdfDestination(item.dest);
            });
            list.appendChild(a);
        }
        this.#updatePdfChapterTicks(outline).catch(() => {});
    }

    // Outline hedefini 1 tabanlı sayfa numarasına çözer; çözülemezse null.
    // Adlandırılmış hedefler dahil tüm çözüm SharedPdfDestination'da (test edilebilir).
    async #pdfDestPage(dest) {
        const pdf = this.#pdfViewer?.getPdfDocument?.();
        if (!pdf || !dest) return null;
        return (await window.SharedPdfDestination?.resolveDestPage?.(pdf, dest)) ?? null;
    }

    async #gotoPdfDestination(dest) {
        if (!dest || !this.#pdfViewer) return;
        try {
            const page = await this.#pdfDestPage(dest);
            if (page) this.#pdfViewer.goToPage(page);
        } catch (err) {
            console.warn('[App] PDF içindekiler gezinme hatası:', err);
        }
    }

    // PDF bölüm çentikleri: outline girdileri sayfa yüzdesiyle ilerleme çubuğuna basılır.
    async #updatePdfChapterTicks(outline) {
        const total = this.#pdfViewer?.getTotalPages?.() || 0;
        if (!total || !outline?.length || !window.SharedReadingProgress?.chapterTicks) {
            updateChapterTicks([]);
            return;
        }
        const flat = window.SharedPdfDestination?.flattenOutline?.(outline) || [];
        const pages = await Promise.all(flat.map(async (item) => {
            try { return await this.#pdfDestPage(item.dest); } catch { return null; }
        }));
        if (this.#currentFormat !== 'pdf') return; // arada kitap değişti
        flat.forEach((item, i) => { item.page = pages[i]; });
        updateChapterTicks(window.SharedReadingProgress.chapterTicks(flat,
            (item) => (item.page ? (item.page / total) * 100 : null),
            (item) => ({ page: item.page })));
    }

    // ------- Çok dilli OCR -------
    #createOcrManager() {
        if (!window.BookOcr?.OcrManager) return null;
        const lib = this.#library;
        const correction = window.BookOcrCorrection;
        return new window.BookOcr.OcrManager({
            createRecognizer: () => {
                const factory = window.BookOcr.tesseractRecognizerFactory(window.Tesseract, {
                    lang: this.#ocrLanguage,
                    langPath: 'app://bundle/libs/ocr/lang',
                    workerPath: 'app://bundle/libs/ocr/worker.min.js',
                    corePath: 'app://bundle/libs/ocr/tesseract-core-lstm.wasm.js',
                    gzip: true,
                    // Son işlem: bilinen özel adlarda û/î/â harflerini geri getirir
                    correct: (result) => correction?.correctOcrResult?.(result, this.#ocrDictionary) || result,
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
            onProgress: (info) => this.#updateOcrProgress(info),
        });
    }

    #syncOcrLanguageSelect() {
        const select = document.getElementById('ocr-language-select');
        if (select) select.value = this.#ocrLanguage;
    }

    setOcrLanguage(code) {
        const lang = SharedOcrLanguages.normalize(code);
        if (lang === this.#ocrLanguage) {
            this.#syncOcrLanguageSelect();
            return;
        }
        this.cancelOcr();
        this.#ocrLanguage = lang;
        Storage.set('ocrLanguage', lang);
        diagAction('ocr-lang', { lang });
        this.#syncOcrLanguageSelect();
        this.#pdfViewer?.setOcrLanguage(lang);
        this.#ocr = this.#createOcrManager();
        this.#pdfViewer?.setOcrManager(this.#ocr);
        const progress = document.querySelector('#ocr-progress');
        if (progress) {
            progress.textContent = `OCR dili: ${SharedOcrLanguages.label(lang)}`;
            progress.hidden = false;
        }
    }

    getOcrLanguage() {
        return this.#ocrLanguage;
    }

    // ------- Sesli okuma (Web Speech API) -------
    #setTtsStatus(text) {
        const el = document.querySelector('.tts-status');
        if (el) el.textContent = text;
    }

    #updateTtsButtons() {
        const play = document.getElementById('tts-play');
        const stop = document.getElementById('tts-stop');
        const btnState = window.SharedTtsState?.toggleButtonState?.(this.#ttsState)
            || { pressed: this.#ttsState !== 'idle', icon: this.#ttsState === 'playing' ? 'pause' : 'play_arrow', stopDisabled: this.#ttsState === 'idle' };
        if (play) {
            play.setAttribute('aria-pressed', btnState.pressed ? 'true' : 'false');
            play.setAttribute('aria-label', this.#ttsState === 'playing'
                ? 'Sesli okumayı duraklat'
                : 'Sesli okumayı başlat veya sürdür');
            play.querySelector('i').textContent = btnState.icon;
        }
        if (stop) stop.disabled = btnState.stopDisabled;
    }

    async #currentTtsText() {
        const selected = window.getSelection()?.toString()?.trim();
        if (selected) return selected;
        if (this.#currentFormat === 'pdf') {
            return await this.#pdfViewer?.getCurrentPageText?.() || '';
        }
        const iframe = document.querySelector('#epub-container iframe');
        const body = iframe?.contentDocument?.body;
        return body?.innerText || body?.textContent || '';
    }

    async #toggleTts() {
        const synth = window.speechSynthesis;
        const supported = !!synth && typeof window.SpeechSynthesisUtterance === 'function';
        const voices = supported && typeof synth.getVoices === 'function' ? synth.getVoices() : [];
        // Karar mantığı SharedTtsState'te (saf); burada yalnızca synth yürütülür.
        const plan = window.SharedTtsState?.planToggle?.({
            status: this.#ttsState, supported, hasVoices: Array.isArray(voices) && voices.length > 0,
        }) || (supported
            ? (this.#ttsState === 'playing' ? 'pause' : this.#ttsState === 'paused' ? 'resume' : (voices.length ? 'start' : 'wait-voices'))
            : 'unsupported');
        if (plan === 'unsupported') {
            this.#setTtsStatus('Desteklenmiyor');
            return;
        }
        if (plan === 'pause') {
            synth.pause();
            this.#ttsState = 'paused';
            this.#updateTtsButtons();
            this.#setTtsStatus('Duraklatıldı');
            return;
        }
        if (plan === 'resume') {
            synth.resume();
            this.#ttsState = 'playing';
            this.#updateTtsButtons();
            this.#setTtsStatus('Okunuyor');
            return;
        }
        if (plan === 'wait-voices') {
            // Chrome sesleri asenkron yükleyebilir: voiceschanged ile tekrar dene,
            // gelmezse kullanıcıya açık mesaj ver.
            this.#ttsPending = true;
            this.#setTtsStatus('Sesler yükleniyor...');
            this.#bindTtsVoiceLoad();
            setTimeout(() => {
                if (window.SharedTtsState?.pendingVoiceTimeout?.({ pending: this.#ttsPending }) === 'fail-no-voice') {
                    this.#ttsPending = false;
                    this.#setTtsStatus('Sistemde konuşma sesi yok');
                }
            }, 1500);
            return;
        }

        const text = SharedTts.sanitizeText(await this.#currentTtsText());
        if (!text) {
            this.#setTtsStatus('Okunacak metin yok');
            return;
        }
        this.#speakText(text);
    }

    // Sesler asenkron yüklendiğinde bekleyen okuma isteğini yeniden dener.
    #bindTtsVoiceLoad() {
        if (this.#ttsVoicesBound || !window.speechSynthesis) return;
        this.#ttsVoicesBound = true;
        window.speechSynthesis.addEventListener('voiceschanged', () => {
            const voices = window.speechSynthesis.getVoices?.() || [];
            const action = window.SharedTtsState?.pendingVoiceAction?.({ pending: this.#ttsPending, hasVoices: voices.length > 0 });
            if (action !== 'retry') return;
            this.#ttsPending = false;
            this.#toggleTts();
        });
    }

    #speakText(text) {
        const synth = window.speechSynthesis;
        try {
            synth.cancel();
        } catch (err) {}
        const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
        const voice = SharedTts.pickVoice(voices, 'tr-TR');
        const chunks = SharedTts.speechChunks(text);
        let completed = 0;
        this.#ttsUtterances = [];
        for (const chunk of chunks) {
            const utterance = new window.SpeechSynthesisUtterance(chunk);
            if (voice) utterance.voice = voice;
            utterance.lang = voice?.lang || 'tr-TR';
            utterance.rate = this.#ttsRate;
            utterance.onstart = () => {
                if (this.#currentFormat === 'pdf') this.#pdfViewer?.highlightSpokenText?.(chunk);
                else this.#highlightEpubSpoken(chunk); // EPUB: okunan chunk'ı iframe içinde vurgula
            };
            utterance.onend = () => {
                completed += 1;
                if (completed === chunks.length) this.#continueTtsIfNeeded();
            };
            utterance.onerror = (event) => {
                const kind = window.SharedTtsState?.classifyUtteranceError?.(event?.error) || 'error';
                if (kind === 'ignore') return;
                this.#ttsState = 'idle';
                this.#ttsUtterances = [];
                this.#updateTtsButtons();
                this.#setTtsStatus(kind === 'no-voice' ? 'Sistemde konuşma sesi yok' : 'Okuma hatası');
            };
            try {
                synth.speak(utterance);
                this.#ttsUtterances.push(utterance);
            } catch (err) {
                this.#ttsState = 'idle';
                this.#setTtsStatus('Okuma başlatılamadı');
                return;
            }
        }
        if (!chunks.length) {
            this.#setTtsStatus('Okunacak metin yok');
            return;
        }
        this.#ttsState = 'playing';
        this.#updateTtsButtons();
        this.#setTtsStatus('Okunuyor');
    }

    // Sürekli okuma açıksa sayfa bitince sonraki sayfaya geçer.
    async #continueTtsIfNeeded() {
        const viewer = this.#pdfViewer;
        const plan = window.SharedTtsState?.planContinue?.({
            status: this.#ttsState,
            continuous: this.#ttsContinuous,
            format: this.#currentFormat,
            page: viewer?.getCurrentPage(),
            totalPages: viewer?.getTotalPages(),
        }) || (this.#ttsState === 'playing'
            ? (this.#ttsContinuous && this.#currentFormat === 'pdf'
                && Number(viewer?.getCurrentPage()) < Number(viewer?.getTotalPages()) ? 'next-page' : 'finish')
            : 'none');
        if (plan === 'none') return;
        if (plan === 'next-page') {
            viewer.nextPage();
            const text = SharedTts.sanitizeText(await this.#currentTtsText());
            if (text) {
                this.#speakText(text);
                return;
            }
        }
        this.#ttsState = 'idle';
        this.#ttsUtterances = [];
        this.#updateTtsButtons();
        this.#setTtsStatus('Tamamlandı');
    }

    #stopTts(quiet = false) {
        this.#ttsPending = false;
        if (window.speechSynthesis) {
            try {
                window.speechSynthesis.cancel();
            } catch (err) {}
        }
        this.#ttsUtterances = [];
        this.#ttsState = 'idle';
        this.#updateTtsButtons();
        this.#pdfViewer?.clearSearchHighlights?.();
        this.#clearEpubSpoken(); // EPUB TTS vurgularını temizle
        if (!quiet) this.#setTtsStatus('Durduruldu');
    }

    // EPUB iframe dokümanı (mevcut sayfa)
    #epubDoc() {
        return document.querySelector('#epub-container iframe')?.contentDocument || null;
    }

    // TTS: okunan chunk'ı EPUB iframe içinde senkron vurgular (Media Overlays benzeri)
    #highlightEpubSpoken(chunk) {
        const doc = this.#epubDoc();
        if (!doc || !window.SharedTtsSync) return;
        SharedTtsSync.ensureStyle(doc);
        const ok = SharedTtsSync.highlightInDocument(doc, chunk);
        if (ok) diagAction('tts-sync-highlight', { format: 'epub', len: String(chunk || '').length });
    }

    // EPUB TTS vurgularını temizle
    #clearEpubSpoken() {
        const doc = this.#epubDoc();
        if (doc && window.SharedTtsSync) SharedTtsSync.clearHighlights(doc);
    }

    // PDF Bilgi sekmesini pdf.js metadata'sıyla doldur (eksik alanlar "—")
    async #populatePdfInfoDetails(book) {
        const container = document.querySelector('.sidebar .info .info-details');
        if (!container) return;
        if (!book || this.#currentFormat !== 'pdf') {
            container.replaceChildren();
            return;
        }
        let info = {};
        try {
            const pdf = this.#pdfViewer?.getPdfDocument?.();
            if (pdf) {
                const metadata = await pdf.getMetadata();
                info = metadata?.info || {};
            }
        } catch (err) {
            console.warn('[App] PDF metadata okunamadı:', err);
        }
        if (this.#currentBook !== book || this.#currentFormat !== 'pdf') return;
        // Önbellekteki kelime sayısından okuma süresini hesapla; yoksa arka planda say.
        const cachedWords = Number(Storage.get(`pdf-words-${book.id}`, ''));
        const readingTime = Number.isFinite(cachedWords) && cachedWords > 0
            ? SharedReadingTime.format(SharedReadingTime.estimateMinutes(cachedWords))
            : '';
        const rows = SharedBookInfo.pdfRows({ book, info, readingTime });
        container.replaceChildren();
        rows.forEach(row => {
            const dt = document.createElement('dt');
            dt.textContent = row.label;
            const dd = document.createElement('dd');
            dd.textContent = row.value;
            container.append(dt, dd);
        });
        if (!(Number.isFinite(cachedWords) && cachedWords > 0)) {
            this.#countPdfWords(book)
                .then(words => { if (words > 0) this.#populatePdfInfoDetails(book); })
                .catch(() => {});
        }
    }

    // Arama kutusuna son sorguları datalist olarak doldurur (option value ile, güvenli).
    #renderSearchHistory() {
        const dl = document.getElementById('search-history-list');
        if (!dl) return;
        dl.replaceChildren();
        const book = this.#currentBook;
        if (!book?.id) return;
        for (const q of SharedSearchHistory.load(Storage, book.id)) {
            const opt = document.createElement('option');
            opt.value = q;
            dl.appendChild(opt);
        }
    }

    // Sorguyu açık kitabın geçmişine ekler (en yeni başta, en fazla 10).
    saveSearchQuery(q) {
        const query = String(q || '').trim();
        const book = this.#currentBook;
        if (!query || !book?.id) return;
        const next = SharedSearchHistory.add(SharedSearchHistory.load(Storage, book.id), query);
        SharedSearchHistory.save(Storage, book.id, next);
        this.#renderSearchHistory();
    }

    // Not listesini renge göre filtrele (EPUB notas paneli için; PDF panel PdfViewer'da yönetilir).
    setNotesFilter(filter) {
        this.#notesFilter = SharedHighlightColors.normalizeFilter(filter);
        this.#renderEpubNotes();
    }

    // Notlarda metin arama (EPUB paneli; PDF paneli PdfViewer'da aynı kutuyu paylaşır).
    setNotesSearch(query) {
        this.#notesSearch = SharedNotes.normalizeSearch(query);
        this.#renderEpubNotes();
    }

    // EPUB silme politikası PDF ile aynı: onay penceresi yok; son silme 12 saniye "Geri al" ile döner.
    // Bozuk kayıtta üzerine yazmaz (karantinadaki ham veri korunur).
    #deleteEpubHighlight(bookId, cfi) {
        const cur = SharedEpubHighlights.load(Storage, bookId);
        if (cur.corrupt) { setEpubHighlightStatus(cur.error); return false; }
        const next = SharedEpubHighlights.remove(cur.list, cfi);
        if (next.length === cur.list.length) return false;
        const removed = cur.list.find(h => h.cfi === cfi) || null;
        const saved = SharedEpubHighlights.save(Storage, bookId, next);
        if (!saved.ok) { setEpubHighlightStatus(saved.error); return false; }
        if (this.#epubUndoTimer) clearTimeout(this.#epubUndoTimer);
        // Kalıcı çöp: kayıt silme anında yazılır, geri alma penceresi kaçırılsa da kaybolmaz.
        const trashEntry = removed ? SharedHighlightTrash.add(Storage, bookId, 'epub', [removed]) : null;
        this.#epubUndo = { bookId, list: cur.list, trashId: trashEntry?.id || '' };
        this.#epubUndoTimer = setTimeout(() => this.#clearEpubUndo(), PDF_UNDO_MS);
        this.#renderEpubNotes();
        EpubViewer.instance?.refreshHighlights?.();
        this.#renderEpubUndoAffordance();
        return true;
    }

    // Bekleyen EPUB geri almasını düşürür (süre doldu, kitap değişti, yeni silme).
    #clearEpubUndo() {
        if (this.#epubUndoTimer) clearTimeout(this.#epubUndoTimer);
        this.#epubUndoTimer = null;
        this.#epubUndo = null;
        // Süre dolunca durum satırındaki "Geri al" de gitmeli; yoksa tıklanınca hiçbir şey yapmaz.
        this.#renderEpubUndoAffordance();
    }

    // Son EPUB silmesini geri yazar: liste eski hâline döner, bölüm ve panel yeniden çizilir.
    undoEpubDelete() {
        const pending = this.#epubUndo;
        this.#clearEpubUndo();
        if (!pending) return false;
        // Geri alınan kayıt çöpten düşer: aynı vurgu iki yerde görünmez.
        if (pending.trashId) SharedHighlightTrash.removeEntry(Storage, pending.bookId, 'epub', pending.trashId);
        const saved = SharedEpubHighlights.save(Storage, pending.bookId, pending.list);
        if (!saved.ok) { setEpubHighlightStatus(saved.error); return false; }
        this.#renderEpubNotes();
        EpubViewer.instance?.refreshHighlights?.();
        const status = document.querySelector('.sidebar .notes-status');
        if (status) status.textContent = window.I18n?.t?.('notes.undo.done') || 'Vurgu geri alındı.';
        return true;
    }

    // Silme sonrası durum satırında "Geri al" bağlantısı (PDF paneliyle aynı yer ve süre).
    #renderEpubUndoAffordance() {
        const status = document.querySelector('.sidebar .notes-status');
        if (!status) return;
        status.replaceChildren();
        if (!this.#epubUndo) return;
        const t = (key, fallback) => window.I18n?.t?.(key) || fallback;
        status.appendChild(document.createTextNode(t('notes.deleted', 'Vurgu silindi.')));
        const undo = document.createElement('button');
        undo.type = 'button';
        undo.className = 'link-button';
        undo.id = 'epub-notes-undo-btn';
        undo.textContent = t('notes.undo', 'Geri al');
        undo.addEventListener('click', () => this.undoEpubDelete());
        status.appendChild(undo);
    }

    // EPUB kitabının CFI vurgularını Notlar sekmesinde listeler (kullanıcı metni asla innerHTML değil).
    #renderEpubNotes() {
        const listEl = document.querySelector('.sidebar .notes-list');
        const book = this.#currentBook;
        if (!listEl || !book || book.format !== 'epub') return;
        const res = SharedEpubHighlights.load(Storage, book.id);
        if (res.corrupt) setEpubHighlightStatus(res.error);
        updateNotesTabBadge(res.list.length); // rozet filtreye bakmaz, toplam vurgu sayısı
        // Renk + metin filtresi PDF notas paneliyle aynı davranışla uygulanır.
        const list = SharedNotes.search(
            SharedHighlightColors.filter(res.list, this.#notesFilter),
            this.#notesSearch
        );
        listEl.replaceChildren();
        if (!list.length) {
            const empty = document.createElement('div');
            empty.className = 'notes-empty';
            empty.textContent = res.list.length
                ? (this.#notesSearch
                    ? (window.I18n?.t?.('notes.search.empty') || 'Aramada eşleşen not yok.')
                    : 'Seçili renkte vurgu yok.')
                : 'Henüz vurgu yok';
            listEl.appendChild(empty);
            this.#renderEpubTrash(listEl);
            return;
        }
        for (const h of list) {
            const item = document.createElement('div');
            item.className = 'epub-note-item';
            const text = document.createElement('div');
            text.className = 'text';
            text.textContent = h.text;
            item.appendChild(text);
            if (h.note) {
                const note = document.createElement('div');
                note.className = 'note';
                note.textContent = h.note;
                item.appendChild(note);
            }
            const edit = document.createElement('button');
            edit.type = 'button';
            edit.className = 'link-button epub-note-edit';
            edit.textContent = h.note ? 'Notu düzenle' : 'Not ekle';
            edit.addEventListener('click', () => {
                const val = window.prompt('Vurgu notu:', h.note || '');
                if (val === null) return; // iptal
                const cur = SharedEpubHighlights.load(Storage, book.id);
                if (cur.corrupt) { setEpubHighlightStatus(cur.error); return; }
                const next = SharedEpubHighlights.setNote(cur.list, h.cfi, val);
                const saved = SharedEpubHighlights.save(Storage, book.id, next);
                if (!saved.ok) { setEpubHighlightStatus(saved.error); return; }
                this.#renderEpubNotes();
            });
            item.appendChild(edit);
            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'link-button danger epub-note-delete';
            del.textContent = 'Sil';
            del.addEventListener('click', () => {
                this.#deleteEpubHighlight(book.id, h.cfi);
            });
            item.appendChild(del);
            listEl.appendChild(item);
        }
        this.#renderEpubTrash(listEl);
    }

    // EPUB notlarının altındaki çöp bölümü: süresi dolan ya da kaçırılan silmeler burada durur.
    #renderEpubTrash(listEl) {
        const book = this.#currentBook;
        if (!book?.id) return;
        const entries = SharedHighlightTrash.load(Storage, book.id, 'epub');
        SharedHighlightTrash.renderInto({
            document,
            container: listEl,
            entries,
            labels: SharedHighlightTrash.labels((key) => window.I18n?.t?.(key)),
            onRestore: (trashId) => this.restoreTrashedEpubHighlight(trashId),
            onClear: () => this.clearEpubTrash(),
        });
    }

    // Çöpteki EPUB vurgusunu geri yükler: CFI kaydı listeye ve bölüme döner.
    restoreTrashedEpubHighlight(trashId) {
        const book = this.#currentBook;
        if (!book?.id) return false;
        const result = SharedHighlightTrash.removeEntry(Storage, book.id, 'epub', trashId);
        if (!result.ok) return false;
        const cur = SharedEpubHighlights.load(Storage, book.id);
        if (cur.corrupt) { setEpubHighlightStatus(cur.error); return false; }
        let list = cur.list;
        for (const item of result.entry?.items || []) {
            if (!item?.cfi) continue;
            list = SharedEpubHighlights.add(list, item).list;
        }
        const saved = SharedEpubHighlights.save(Storage, book.id, list);
        if (!saved.ok) { setEpubHighlightStatus(saved.error); return false; }
        this.#renderEpubNotes();
        EpubViewer.instance?.refreshHighlights?.();
        const status = document.querySelector('.sidebar .notes-status');
        if (status) status.textContent = window.I18n?.t?.('notes.trash.restored') || 'Vurgu çöp kutusundan geri yüklendi.';
        return true;
    }

    // EPUB çöpünü boşaltır; geri alma kuyruğuna dokunmaz.
    clearEpubTrash() {
        const book = this.#currentBook;
        if (!book?.id) return 0;
        const removed = SharedHighlightTrash.clear(Storage, book.id, 'epub');
        this.#renderEpubNotes();
        const status = document.querySelector('.sidebar .notes-status');
        if (status) status.textContent = window.I18n?.t?.('notes.trash.cleared') || 'Çöp kutusu boşaltıldı.';
        return removed;
    }

    // PDF'in tüm sayfalarındaki kelime sayısını sayar ve önbelleğe alır (Bilgi sekmesi için).
    async #countPdfWords(book) {
        const pdf = this.#pdfViewer?.getPdfDocument?.();
        if (!pdf || !book?.id) return 0;
        let words = 0;
        for (let i = 1; i <= pdf.numPages; i++) {
            try {
                const page = await pdf.getPage(i);
                const content = await page.getTextContent();
                for (const item of content.items || []) {
                    words += SharedReadingTime.wordCount(item.str || '');
                }
            } catch (e) { /* sayfa okunamadı */ }
        }
        if (words > 0) Storage.set(`pdf-words-${book.id}`, String(words));
        return words;
    }

    // EPUB Bilgi sekmesini epub.js metadata'sıyla doldur (okuma süresi önbellekten/arkada sayılır)
    async #populateEpubInfoDetails(book) {
        const container = document.querySelector('.sidebar .info .info-details');
        if (!container) return;
        if (!book || this.#currentFormat !== 'epub') {
            if (this.#currentFormat !== 'epub') this.#lastEpubInfoId = null;
            container.replaceChildren();
            return;
        }
        if (this.#lastEpubInfoId === book.id) return;
        this.#lastEpubInfoId = book.id;
        const metadata = EpubViewer.instance?.getBook?.()?.metadata || this.#epubViewer?.getBook?.()?.metadata || {};
        const cachedWords = Number(Storage.get(`epub-words-${book.id}`, ''));
        const readingTime = Number.isFinite(cachedWords) && cachedWords > 0
            ? SharedReadingTime.format(SharedReadingTime.estimateMinutes(cachedWords))
            : '';
        const rows = SharedBookInfo.epubRows({ book, metadata, readingTime });
        container.replaceChildren();
        rows.forEach(row => {
            const dt = document.createElement('dt');
            dt.textContent = row.label;
            const dd = document.createElement('dd');
            dd.textContent = row.value;
            container.append(dt, dd);
        });
        if (!(Number.isFinite(cachedWords) && cachedWords > 0)) {
            const words = await this.#countEpubWords(book);
            if (words > 0 && this.#currentBook === book && this.#currentFormat === 'epub') {
                this.#lastEpubInfoId = null;
                this.#populateEpubInfoDetails(book);
            }
        }
    }

    // EPUB spine metnindeki kelime sayısını sayar ve önbelleğe alır (Bilgi sekmesi için).
    async #countEpubWords(book) {
        const viewer = EpubViewer.instance;
        if (!viewer?.countWords || !book?.id) return 0;
        try {
            const words = await viewer.countWords();
            if (words > 0) Storage.set(`epub-words-${book.id}`, String(words));
            return words;
        } catch (e) {
            return 0;
        }
    }

    // Kenar menüsünü aktif formata göre hazırla (Y4)
    prepareSidebar(activeTab) {
        // Kitap/format değişiminde bekleyen EPUB "Geri al" kaydı anlamsız kalır.
        this.#clearEpubUndo();
        const isPdf = this.#currentFormat === 'pdf';
        document.body.classList.toggle('sidebar-pdf-mode', isPdf);
        document.body.classList.toggle('sidebar-epub-mode', !isPdf);
        // EPUB'da Notlar sekmesini EPUB vurgularıyla doldur; PDF'de varsayılan panel kalsın
        this.#pdfViewer?.setNotesOverride(isPdf || !this.#currentBook ? null : () => this.#renderEpubNotes());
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
            this.#populatePdfInfoDetails(b);
        } else if (!isPdf && this.#currentBook) {
            // EPUB modunda Bilgi sekmesini epub.js verileriyle doldur
            this.#populateEpubInfoDetails(this.#currentBook);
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
        if (activeTab === 'stats') this.#renderStats();
    }

    #updatePdfIndicator(position) {
        const locEl = document.getElementById('reader-loc');
        if (locEl && position.totalPages > 0) {
            locEl.textContent = `Sayfa ${position.page} / ${position.totalPages}`;
        }
        // Sayfa atlama alanını da güncel tut (kullanıcı yazmıyorsa değer ezilir)
        const pageInput = document.getElementById('reader-page-input');
        if (pageInput && position.totalPages > 0) {
            pageInput.max = String(position.totalPages);
            if (document.activeElement !== pageInput) pageInput.value = String(position.page);
        }
        this.#updateReadingProgress(
            SharedReadingProgress.percentFromPosition(position, position.totalPages),
        );

        // K6: hedef kitap ve sayfa kayıt kurulduğu anda yakalanır
        if (this.#currentBook && this.#currentBook.id) {
            this.#queuePositionSave(this.#currentBook.id, { page: position.page });
        }
    }

    // Okuma ilerlemesi çubuğunu günceller (üst ince çubuk + ARIA progressbar).
    #updateReadingProgress(percent) {
        const pct = SharedReadingProgress.clampPercent(percent);
        const wrap = document.getElementById('reading-progress');
        const bar = document.getElementById('reading-progress-bar');
        const text = document.getElementById('reading-progress-text');
        if (!wrap || !bar) return;
        wrap.hidden = false;
        wrap.setAttribute('aria-valuenow', String(pct));
        bar.style.width = `${pct}%`;
        if (text) text.textContent = SharedReadingProgress.describe(pct);
    }

    // F1 (Y5): EPUB okuma konumu olayını dinler ve kuyruğa alır
    // Sürükle-bırak: .pdf/.epub dosyaları pencereye bırakılınca kitaplıkta açılır.
    #bindDropZone() {
        const accepted = (name) => /\.(pdf|epub)$/i.test(String(name || ''));
        window.addEventListener('dragover', (e) => {
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
            document.body.classList.add('drop-active');
        });
        window.addEventListener('dragleave', (e) => {
            if (!e.relatedTarget) document.body.classList.remove('drop-active');
        });
        window.addEventListener('drop', async (e) => {
            e.preventDefault();
            document.body.classList.remove('drop-active');
            // Kitaplık görünümü kendi drop dinleyicisine sahip; burada yinelenmesin.
            if (e.target?.closest?.('#library-view')) return;
            const files = [...(e.dataTransfer?.files || [])].filter(f => accepted(f.name));
            for (const file of files) {
                try {
                    const buffer = await file.arrayBuffer();
                    const format = /\.epub$/i.test(file.name) ? 'epub' : 'pdf';
                    await this.loadBookFromBuffer(buffer, file.name, format);
                } catch (err) {
                    console.error('[App] Sürükle-bırak hatası:', err);
                }
            }
        });
    }

    #bindEpubLocation() {
        window.addEventListener('epub-location', (e) => {
            if (this.#currentBook?.format !== 'epub') return;
            const cfi = e.detail?.cfi;
            const percentage = Number(e.detail?.percentage);
            if (Number.isFinite(percentage) && percentage > 0) {
                this.#updateReadingProgress(percentage <= 1 ? percentage * 100 : percentage);
            }
            if (cfi) {
                this.#queuePositionSave(this.#currentBook.id,
                    Number.isFinite(percentage) ? { cfi, percentage } : { cfi });
            }
        });
    }

    #queuePositionSave(bookId, position) {
        if (!bookId) return;
        // Bellekteki konum da hemen güncellenir: yer imi toggle/durum
        // sorguları debounced yazmayı beklemeden güncel sayfayı görür
        // (yoksa eski sayfanın yer imi silinir/yanlış sayfa eklenirdi).
        if (this.#currentBook && String(this.#currentBook.id) === String(bookId)) {
            this.#currentBook.lastPosition = { ...(this.#currentBook.lastPosition || {}), ...position };
        }
        this.#pendingSave = { bookId, position };
        clearTimeout(this._saveTimeout);
        this._saveTimeout = setTimeout(() => this.#flushPendingPositionSave(), 1000);
        // Konum değişince yer imi düğmesinin durumunu güncelle (mevcut sayfa yer imli mi)
        this.#updateBookmarkButton();
    }

    #flushPendingPositionSave() {
        clearTimeout(this._saveTimeout);
        const pending = this.#pendingSave;
        this.#pendingSave = null;
        if (!pending || !this.#library) return;
        this.#library.updateBookPosition(pending.bookId, pending.position)
            .catch(err => console.error('[App] Konum kaydedilemedi:', err));
    }

    // Kilitlenme kurtarma: bekleyen konum kaydını (a) 15 sn'de bir periyodik olarak,
    // (b) sayfa gizlendiğinde/beforeunload'da ve (c) ana süreç kapanışta flush ister
    // ('flush-before-quit') flush eder. Böylece çökme/öldürme anında en fazla 15 sn veri kaybı olur.
    #bindCrashRecovery() {
        // (a) periyodik güvenlik kaydı — debounce 1 sn zaten var; bu ek 15 sn üst sınır.
        this.#crashRecoveryTimer = setInterval(() => this.#flushPendingPositionSave(), 15000);

        // (b) sayfa gizlendiğinde (sekme arka plana alındığında) veya beforeunload'da en iyi çaba flush.
        // Açık not taslağı da burada kaydedilir; pencere kapanırken yazı kaybolmaz.
        const bestEffort = () => {
            this.#pdfViewer?.flushNoteDraft?.();
            this.#flushPendingPositionSave();
        };
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') bestEffort();
        });
        window.addEventListener('beforeunload', bestEffort);

        // (c) ana süreç kapanışta flush ister; yanıt veririz ki main süreci güvenle çıkabilsin.
        window.electronAPI?.onFlushBeforeQuit?.(() => {
            this.#pdfViewer?.flushNoteDraft?.();
            this.#flushPendingPositionSave();
            diagAction('flush-before-quit', {});
            window.electronAPI?.flushBeforeQuitDone?.();
        });
    }

    // İlerleme çubuğundaki vurgu işaretine tıklayınca ilgili sayfaya/CFI'a gider.
    #bindProgressMarkerClick() {
        const wrap = document.getElementById('reading-progress');
        if (!wrap || wrap.dataset.markerBound) return;
        wrap.dataset.markerBound = '1';
        wrap.addEventListener('click', (e) => {
            const markerEl = e.target?.closest?.('.progress-marker, .progress-chapter');
            if (!markerEl) return;
            const format = this.#currentBook?.format || this.#currentFormat;
            const page = markerEl.dataset.page ? Number(markerEl.dataset.page) : null;
            const cfi = markerEl.dataset.cfi || null;
            const href = markerEl.dataset.href || null;
            if (format === 'pdf' && page) {
                this.#pdfViewer?.goToPage(page);
            } else if (format === 'epub' && cfi) {
                const rendition = EpubViewer.instance?.getRendition?.();
                rendition?.display?.(cfi)?.catch?.(() => {});
            } else if (format === 'epub' && href) {
                const rendition = EpubViewer.instance?.getRendition?.();
                rendition?.display?.(href)?.catch?.(() => {});
            }
        });
    }

    // Sağ tık bağlam menüleri: PDF vurgusu (mevcut menü), metin seçimi (kopyala/vurgula),
    // girdiler (kes/kopyala/yapıştır). Electron yerel menü sunmadığı için elle kurulur.
    #bindContextMenus() {
        document.addEventListener('contextmenu', (e) => {
            const target = e.target;
            const input = target?.closest?.('input, textarea');
            if (input && !input.disabled && !input.readOnly) {
                e.preventDefault();
                const hasSel = (input.selectionStart ?? 0) !== (input.selectionEnd ?? 0);
                const items = [];
                if (hasSel) {
                    items.push({ label: toastText('ctx.cut', null, 'Kes'), action: () => { input.focus(); document.execCommand('cut'); } });
                    items.push({ label: toastText('ctx.copy', null, 'Kopyala'), action: () => { input.focus(); document.execCommand('copy'); } });
                }
                items.push({
                    label: toastText('ctx.paste', null, 'Yapıştır'),
                    action: async () => {
                        input.focus();
                        if (document.execCommand('paste')) return;
                        try {
                            const text = await navigator.clipboard.readText();
                            input.setRangeText(text, input.selectionStart ?? 0, input.selectionEnd ?? 0, 'end');
                            input.dispatchEvent(new Event('input', { bubbles: true }));
                        } catch (err) {
                            window.showToast?.('error', toastText('ctx.pasteFailed', null, 'Yapıştırılamadı'));
                        }
                    },
                });
                window.showContextMenu?.(e.clientX, e.clientY, items, { trigger: input });
                return;
            }
            const hlSpan = target?.closest?.('.user-highlight');
            if (hlSpan && this.#currentFormat === 'pdf' && hlSpan.dataset.group) {
                if (this.#pdfViewer?.showHighlightMenuAt?.(hlSpan.dataset.group, e.clientX, e.clientY)) {
                    e.preventDefault();
                    return;
                }
            }
            const sel = window.getSelection?.();
            const text = sel?.toString?.() || '';
            if (!text.trim()) return;
            e.preventDefault();
            const items = [{
                label: toastText('ctx.copy', null, 'Kopyala'),
                action: () => {
                    if (window.electronAPI?.copyText) window.electronAPI.copyText(text);
                    else navigator.clipboard?.writeText?.(text)?.catch?.(() => {});
                },
            }];
            if (this.#currentFormat === 'pdf' && target?.closest?.('#pdf-container')) {
                items.push({ label: toastText('ctx.highlight', null, 'Vurgula'), action: () => this.#pdfViewer?.highlightSelection?.() });
            }
            window.showContextMenu?.(e.clientX, e.clientY, items, { trigger: target });
        });
    }

    // ---- Okuma sekmeleri (son oturum geri açma dahil) ----
    #loadReaderTabs() {
        try {
            const raw = Storage.get('reader-tabs', '[]');
            this.#readerTabs = window.SharedOpenFlow?.parseTabsValue?.(raw) || [];
            return Storage.get('reader-active-tab', '') || null;
        } catch (e) {
            this.#readerTabs = [];
            return null;
        }
    }

    #saveReaderTabs() {
        try {
            Storage.set('reader-tabs', JSON.stringify(this.#readerTabs || []));
            Storage.set('reader-active-tab', this.#currentBook?.id != null ? String(this.#currentBook.id) : '');
        } catch (e) { /* depolama en iyi çaba */ }
    }

    #activateReaderTab(book) {
        if (!book?.id) return;
        const tab = { id: book.id, title: book.title || '' };
        this.#readerTabs = window.SharedOpenFlow?.upsertTab?.(this.#readerTabs, tab)
            || [...(this.#readerTabs || []).filter((t) => String(t.id) !== String(book.id)), tab].slice(-12);
        try { Storage.set('reader-was-open', '1'); } catch (e) {}
        this.#saveReaderTabs();
        this.#renderReaderTabs();
    }

    #renderReaderTabs() {
        const strip = document.getElementById('reader-tabs');
        if (!strip) return;
        const tabs = this.#readerTabs || [];
        strip.hidden = tabs.length < 2;
        strip.replaceChildren();
        if (tabs.length) {
            // Kitap değiştirici düğmeler gerçek tab/tabpanel deseni değildir (kapatma
            // düğmesi de taşır); grup rolü + aria-current doğru semantiği verir.
            strip.setAttribute('role', 'group');
            strip.setAttribute('aria-label', window.I18n?.t?.('reader.tabs.aria') || 'Açık kitaplar');
        } else {
            strip.removeAttribute('role');
            strip.removeAttribute('aria-label');
        }
        const activeId = String(this.#currentBook?.id ?? '');
        for (const tab of tabs) {
            const wrap = document.createElement('span');
            wrap.className = 'reader-tab' + (String(tab.id) === activeId ? ' active' : '');
            wrap.dataset.id = String(tab.id);
            const main = document.createElement('button');
            main.type = 'button';
            main.className = 'reader-tab-main';
            main.textContent = tab.title || String(tab.id);
            main.title = tab.title || '';
            if (String(tab.id) === activeId) main.setAttribute('aria-current', 'true');
            main.addEventListener('click', () => {
                if (String(tab.id) !== activeId) this.openBookById(tab.id).catch(() => {});
            });
            const close = document.createElement('button');
            close.type = 'button';
            close.className = 'reader-tab-close';
            close.textContent = '×';
            close.setAttribute('aria-label', `${toastText('reader.tab.close', null, 'Kapat')}: ${tab.title || tab.id}`);
            close.addEventListener('click', (e) => {
                e.stopPropagation();
                this.#closeReaderTab(tab.id);
            });
            wrap.append(main, close);
            strip.appendChild(wrap);
        }
    }

    async #closeReaderTab(id) {
        const wasActive = String(this.#currentBook?.id) === String(id);
        const next = window.SharedOpenFlow?.neighborAfterClose?.(this.#readerTabs, id) || null;
        this.#readerTabs = window.SharedOpenFlow?.removeTab?.(this.#readerTabs, id)
            || (this.#readerTabs || []).filter((t) => String(t.id) !== String(id));
        this.#saveReaderTabs();
        if (!wasActive) {
            this.#renderReaderTabs();
            return;
        }
        if (next) await this.openBookById(next.id).catch(() => {});
        else this.#showLibrary();
    }

    // Odak modu: kenar menüsü + üst/alt barlar gizli; ilerleme çubuğu ve çıkış düğmesi kalır.
    // 'f' tuşu veya üst bar düğmesiyle açılır; Esc/çıkış düğmesi kapatır; kitaplığa dönünce kapanır.
    #bindFocusMode() {
        document.getElementById('focus-toggle-btn')?.addEventListener('click', () => this.#toggleFocusMode());
        document.getElementById('focus-exit-btn')?.addEventListener('click', () => this.#toggleFocusMode(false));
        // Odak eylemleri gizli üst bar düğmelerine vekâlet eder (tek işleyici kalır).
        document.getElementById('focus-bookmark-btn')?.addEventListener('click', () => {
            document.getElementById('bookmark-toggle-btn')?.click();
        });
        document.getElementById('focus-library-btn')?.addEventListener('click', () => {
            document.getElementById('back-to-library')?.click();
        });
        document.addEventListener('keydown', (e) => {
            if (e.defaultPrevented) return; // bağlam menüsü Esc'i öncelikli işler
            if (e.key === 'Escape' && this.#focusMode) {
                this.#toggleFocusMode(false);
                return;
            }
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const t = e.target;
            if (t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA' || t?.isContentEditable) return;
            if (e.key.toLowerCase() === 'f' && this.#currentBook) {
                e.preventDefault();
                this.#toggleFocusMode();
            }
        });
    }

    #toggleFocusMode(force) {
        const next = force !== undefined ? !!force : !this.#focusMode;
        if (next === this.#focusMode) return;
        this.#focusMode = next;
        document.body.classList.toggle('focus-mode', next);
        document.getElementById('focus-toggle-btn')?.setAttribute('aria-pressed', String(next));
    }

    #bindUpdateButtons() {
        const status = document.getElementById('update-status');
        const isChecksumFailure = (info) => !!info?.checksum || info?.code === 'ERR_CHECKSUM_MISMATCH'
            || /checksum mismatch/i.test(String(info?.error || ''));
        // IPC dönüşü ile 'error' olayı aynı hatayı iki kez bildirebilir; tek kart göster.
        let lastUpdateErrorKey = '';
        let lastUpdateErrorAt = 0;
        const showUpdateError = (info, { toast = true } = {}) => {
            const checksum = isChecksumFailure(info);
            if (status) {
                status.textContent = checksum
                    ? toastText('settings.updateStatus.checksumFailed', null, 'Güncelleme alınamadı: paket bütünlük denetiminden geçemedi; kurulum iptal edildi.')
                    : `Hata: ${info?.error || ''}`;
            }
            if (checksum) {
                const installBtn = document.getElementById('install-update-btn');
                if (installBtn) installBtn.hidden = true;
            }
            if (!toast) return;
            const key = checksum ? 'ERR_CHECKSUM_MISMATCH' : String(info?.error || '');
            const now = Date.now();
            if (key === lastUpdateErrorKey && now - lastUpdateErrorAt < 5000) return;
            lastUpdateErrorKey = key;
            lastUpdateErrorAt = now;
            const message = checksum
                ? toastText('notify.update.checksumFailed', null, 'Güncelleme paketi bozuk görünüyor; bütünlük denetimi başarısız olduğu için kurulum iptal edildi.')
                : toastText('notify.error', { error: info?.error || '' });
            window.showToast?.('error', message, checksum ? { ttlMs: 0 } : undefined);
        };
        // Kurulum: indirilmediyse main indirir (pending); indirilmişse quitAndInstall.
        const doInstall = async () => {
            const r = await window.electronAPI?.installUpdate?.().catch(() => null);
            if (r?.pending) {
                window.showToast?.('info', toastText('notify.update.downloading', null, 'Güncelleme indiriliyor…'));
            } else if (r && !r.success) {
                showUpdateError(r);
            }
        };
        const install = document.getElementById('install-update-btn');
        const autoBox = document.getElementById('update-autocheck');
        if (autoBox) {
            autoBox.checked = Storage.get('updateAutoCheck', '1') !== '0';
            autoBox.addEventListener('change', () => {
                Storage.set('updateAutoCheck', autoBox.checked ? '1' : '0');
            });
        }
        const channelSelect = document.getElementById('update-channel');
        (async () => {
            try {
                const current = await window.electronAPI?.getUpdateChannel?.();
                if (channelSelect && current?.success) channelSelect.value = current.channel;
            } catch (_) {}
        })();
        channelSelect?.addEventListener('change', async () => {
            const wanted = channelSelect.value === 'beta' ? 'beta' : 'stable';
            try {
                const result = await window.electronAPI?.setUpdateChannel?.(wanted);
                if (!result?.success) throw new Error(result?.error || 'kanal değiştirilemedi');
                if (channelSelect) channelSelect.value = result.channel;
                await runCheck();
            } catch (err) {
                const current = await window.electronAPI?.getUpdateChannel?.().catch(() => null);
                if (channelSelect && current?.success) channelSelect.value = current.channel;
                window.showToast?.('error', toastText('notify.error', { error: err?.message || String(err) }));
            }
        });
        // Denetim yarışı: yalnızca en güncel denetimin sonucu uygulanır. Açılıştaki
        // sessiz denetim, elle denetimden sonra çözülürse bayat durumu geri yazamaz.
        let updateCheckSeq = 0;
        const runCheck = async ({ silent = false } = {}) => {
            if (!window.electronAPI?.checkForUpdates) return;
            const seq = ++updateCheckSeq;
            try {
                const result = await window.electronAPI.checkForUpdates();
                if (seq !== updateCheckSeq) return;
                if (!result.configured) {
                    if (status) status.textContent = result.reason || 'Güncelleme kanalı yapılandırılmadı.';
                    if (install) install.hidden = true;
                } else if (result.error) {
                    if (install) install.hidden = true; // önceki sonuçtan kalan Yükle eylemi bayat olabilir
                    showUpdateError(result, { toast: !silent });
                } else if (result.available) {
                    const channelSuffix = result.channel === 'beta'
                        ? toastText('settings.updateChannel.betaSuffix', null, ' (beta kanalı)')
                        : '';
                    if (status) status.textContent = `Sürüm ${result.version} hazır${channelSuffix}.`;
                    if (install) install.hidden = false;
                    window.showToast?.('info', toastText('notify.update.available', { version: result.version }, `Yeni sürüm hazır: ${result.version}`), {
                        action: { label: toastText('notify.update.install', null, 'Yükle'), fn: () => doInstall() },
                        ttlMs: 0,
                    });
                } else {
                    if (status) status.textContent = 'Güncel sürümdesiniz.';
                    if (install) install.hidden = true; // önceki kullanılabilir sonuçtan kalan eylemi temizle
                    if (!silent) window.showToast?.('success', toastText('notify.update.upToDate', null, 'Güncel sürümdesiniz.'));
                }
            } catch (err) {
                if (seq !== updateCheckSeq) return;
                if (status) status.textContent = `Kontrol başarısız: ${err?.message || err}`;
                if (!silent) window.showToast?.('error', toastText('notify.error', { error: err?.message || err }));
            }
        };
        document.getElementById('check-updates-btn')?.addEventListener('click', () => runCheck());
        install?.addEventListener('click', () => { doInstall(); });
        window.electronAPI?.onUpdateAvailable?.((info) => {
            if (install) install.hidden = false;
            window.showToast?.('info', toastText('notify.update.available', { version: info?.version || '' }, 'Yeni sürüm hazır.'), {
                action: { label: toastText('notify.update.install', null, 'Yükle'), fn: () => doInstall() },
                ttlMs: 0,
            });
        });
        window.electronAPI?.onUpdateDownloaded?.((info) => {
            if (install) install.hidden = false;
            window.showToast?.('success', toastText('notify.update.downloaded', { version: info?.version || '' }, 'Güncelleme yüklendi.'), {
                action: { label: toastText('notify.update.restart', null, 'Şimdi yeniden başlat'), fn: () => doInstall() },
                ttlMs: 0,
            });
        });
        window.electronAPI?.onUpdateError?.((info) => {
            showUpdateError(info || {});
        });
        // Açılışta sessiz denetim (kullanıcı kapatmadıysa): yalnızca sonuç varsa bildirir.
        // Kullanıcı 3 sn içinde elle denetim yaptıysa sessiz denetim atlanır; bayat
        // sonuç, elle denetimin/kurulum hatasının gösterdiği durumu ezemez.
        if (autoBox?.checked) {
            const seqAtSchedule = updateCheckSeq;
            setTimeout(() => {
                if (updateCheckSeq !== seqAtSchedule) return;
                runCheck({ silent: true }).catch(() => {});
            }, 3000);
        }
    }

    #bindDiagnosticsButton() {
        document.getElementById('btn-export-diagnostics')?.addEventListener('click', () => this.exportDiagnostics());
        document.getElementById('library-export-highlights-btn')?.addEventListener('click', () => this.#exportLibraryHighlightsFlow());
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
                btn.textContent = 'Kopyalandı ✓';
                setTimeout(() => { btn.textContent = old; }, 1500);
            }
        });
    }

    // Yer imi düğmesi: mevcut konumu ekler/siler
    #bindBookmarkButton() {
        document.getElementById('bookmark-toggle-btn')?.addEventListener('click', () => {
            const r = this.toggleBookmark();
            const btn = document.getElementById('bookmark-toggle-btn');
            if (btn) {
                const t = window.I18n?.t?.(r.added ? 'bookmark.toggle.on' : 'bookmark.toggle.off') || '';
                btn.title = t;
                setTimeout(() => { btn.title = window.I18n?.t?.('bookmark.toggle.title') || ''; }, 1500);
            }
        });
    }

    #bindBackupButtons() {
        document.getElementById('backup-export-btn')?.addEventListener('click', () => this.#exportBackup());
        document.getElementById('backup-full-btn')?.addEventListener('click', () => this.#exportBackup(true));
        const syncPasswordVisibility = () => {
            const input = document.getElementById('backup-password');
            if (!input) return;
            input.hidden = !(document.getElementById('backup-encrypt-check')?.checked
                || document.getElementById('backup-auto-encrypt-check')?.checked);
        };
        document.getElementById('backup-encrypt-check')?.addEventListener('change', syncPasswordVisibility);
        const autoBox = document.getElementById('backup-auto-encrypt-check');
        (async () => {
            try {
                const settings = await window.electronAPI?.backupAutoEncryptionGet?.();
                if (!autoBox || !settings) return;
                autoBox.checked = !!settings.enabled;
                autoBox.disabled = settings.encryptionAvailable === false;
                if (settings.enabled) syncPasswordVisibility();
            } catch (_) {}
        })();
        autoBox?.addEventListener('change', async (e) => {
            const status = document.getElementById('backup-status');
            const failWith = (msg) => {
                e.target.checked = !e.target.checked;
                if (status) status.textContent = msg;
                window.showToast?.('error', msg);
                syncPasswordVisibility();
            };
            try {
                if (!e.target.checked) {
                    const off = await window.electronAPI?.backupAutoEncryptionSet?.(false);
                    if (!off?.success) throw new Error(off?.error || 'bilinmeyen hata');
                    const msg = toastText('lib.backup.autoEncryptOff', null, 'Otomatik yedek parolasız kaydedilecek');
                    if (status) status.textContent = msg;
                    window.showToast?.('success', msg);
                } else {
                    const password = document.getElementById('backup-password')?.value || '';
                    if (!password.trim()) {
                        failWith(toastText('lib.backup.autoPasswordEmpty', null, 'Otomatik şifreleme için parola girin'));
                        return;
                    }
                    const on = await window.electronAPI?.backupAutoEncryptionSet?.(true, password);
                    if (!on?.success) throw new Error(on?.error || 'bilinmeyen hata');
                    const msg = toastText('lib.backup.autoEncryptOn', null, 'Otomatik yedek parolayla korunacak');
                    if (status) status.textContent = msg;
                    window.showToast?.('success', msg);
                }
            } catch (err) {
                failWith(toastText('lib.backup.autoFailed', { error: err?.message || String(err) }));
            }
            syncPasswordVisibility();
        });
        document.getElementById('backup-import-btn')?.addEventListener('click', () => {
            document.getElementById('backup-file-input')?.click();
        });
        document.getElementById('backup-file-input')?.addEventListener('change', (e) => {
            this.#importBackupFile(e.target.files?.[0]);
        });
    }

    async #sha256(buffer) {
        if (!globalThis.crypto?.subtle) throw new Error('SHA-256 desteklenmiyor');
        const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
        return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    }

    // Elle ve otomatik yedek aynı toplama yolu: renderer ham okur, kurallar SharedBackup'ta.
    async #collectBackupData(books) {
        const rawHighlights = {};
        const rawEpubHighlights = {};
        const bookmarks = {};
        const readingStats = {};
        books.forEach(book => {
            rawHighlights[book.id] = Storage.get(`pdf-highlights-${book.id}`, '[]');
            rawEpubHighlights[book.id] = Storage.get(`epub-highlights-${book.id}`, '[]');
            if (window.SharedBookmarks) {
                const bm = SharedBookmarks.load(Storage, book.id);
                if (bm.length) bookmarks[book.id] = bm;
            }
            if (window.SharedReadingStats) {
                const st = SharedReadingStats.load(Storage, book.id);
                if (st) readingStats[book.id] = st;
            }
        });
        const ocrTexts = await this.#library?.getAllOcrText?.() || {};
        return { rawHighlights, rawEpubHighlights, bookmarks, readingStats, ocrTexts };
    }

    // Açılış otomatik yedeği (sıra 2): karar, yalnızca Storage zamanına değil doğrulanmış
    // otomatik yedek dosyasına dayanır. Sağlıklı yedek yok/eskiyse yedek main'de
    // user/backups altına yazılır (otomatik şifreleme açıksa main parola kasasıyla
    // şifreler); hata açılışı bozmaz.
    async #maybeAutoBackup() {
        if (!window.electronAPI?.backupAutoSave || !SharedBackup) return false;
        const fail = (reason) => {
            const error = String(reason || 'bilinmeyen hata');
            diagAction('backup-auto-error', { error });
            const msg = toastText('lib.backup.autoFailed', { error });
            const status = document.getElementById('backup-status');
            if (status) status.textContent = msg;
            window.showToast?.('error', msg);
            return false;
        };
        const storedLast = Number(Storage.get('backup-auto-last', '')) || 0;
        let last = storedLast;
        let health;
        try {
            health = await window.electronAPI.backupHealth?.();
        } catch (err) {
            health = { success: false, healthy: false, latest: null, error: String(err?.message || err) };
        }
        if (health) {
            const goodAt = Number(health.latest?.lastGoodAt) || 0;
            last = goodAt > 0 ? goodAt : 0;
            if (goodAt > storedLast) Storage.set('backup-auto-last', String(goodAt));
        }
        if (!SharedBackup.isAutoBackupDue(last)) {
            if (health?.healthy && health.latest) {
                const whenMs = Date.parse(health.latest.exportedAt || '');
                const when = Number.isFinite(whenMs)
                    ? new Date(whenMs).toLocaleString()
                    : String(health.latest.exportedAt || '');
                const status = document.getElementById('backup-status');
                if (status) {
                    status.textContent = toastText('lib.backup.healthy', {
                        date: when,
                        count: health.latest.bookCount ?? 0,
                    }) + (health.latest.encrypted
                        ? toastText('lib.backup.healthyEncrypted', null, ' (parolayla korumalı)')
                        : '');
                }
            }
            return false;
        }
        try {
            const meta = await window.electronAPI.loadAllBookMetadata();
            if (!meta?.success || !Array.isArray(meta.books) || !meta.books.length) return false;
            if (meta.books.some((book) => !book?.id)) return false;
            const { rawHighlights, rawEpubHighlights, bookmarks, readingStats, ocrTexts } = await this.#collectBackupData(meta.books);
            const backup = SharedBackup.assembleExport({ books: meta.books, rawHighlights, rawEpubHighlights, bookmarks, stats: readingStats, ocrTexts });
            const result = await window.electronAPI.backupAutoSave(
                JSON.stringify(backup, null, 2),
                SharedBackup.autoBackupName());
            if (!result?.success) return fail(result?.error);
            Storage.set('backup-auto-last', String(Date.now()));
            diagAction('backup-auto', { count: meta.books.length });
            window.showToast?.('success', window.I18n?.t?.('lib.backup.autoDone') || 'Otomatik yedek alındı');
            return true;
        } catch (err) {
            return fail(err?.message || err);
        }
    }

    async #exportBackup(full = false) {
        const status = document.getElementById('backup-status');
        if (!window.electronAPI?.backupSave || !SharedBackup) return;
        try {
            const meta = await window.electronAPI.loadAllBookMetadata();
            if (!meta?.success) {
                throw new Error(`Kitaplık verisi okunamadı: ${meta?.error || 'bilinmeyen hata'}`);
            }
            if (!Array.isArray(meta.books)) throw new Error('Kitaplık verisi geçersiz');
            diagAction('backup-export', { full });
            if (meta.books.some(book => !book?.id)) throw new Error('Kitaplıkta kimliği olmayan kayıt var');
            if (meta.books.length === 0) {
                if (status) status.textContent = 'Yedeklenecek kitap yok; dosya oluşturulmadı';
                return;
            }
            const books = meta.books;
            // Toplama kuralları shared/backup assembleExport'ta; burada yalnızca ham okuma yapılır.
            const { rawHighlights, rawEpubHighlights, bookmarks, readingStats, ocrTexts } = await this.#collectBackupData(books);
            const files = {};
            const fileHashes = {};
            let missingFiles = 0;
            if (full) {
                const buffers = {};
                let totalBytes = 0;
                for (const book of books) {
                    const stored = await this.#library?.getBook?.(book.id);
                    if (!stored?.data) {
                        missingFiles += 1;
                        continue;
                    }
                    const buffer = stored.data instanceof ArrayBuffer
                        ? stored.data
                        : new Uint8Array(stored.data).slice().buffer;
                    buffers[book.id] = buffer;
                    totalBytes += buffer.byteLength;
                }
                SharedBackup.validateBackupSize(totalBytes);
                for (const [id, buffer] of Object.entries(buffers)) {
                    files[id] = SharedBase64.arrayBufferToBase64(buffer);
                    fileHashes[id] = await this.#sha256(buffer);
                }
            }
            const backup = SharedBackup.assembleExport({ books, rawHighlights, rawEpubHighlights, bookmarks, stats: readingStats, ocrTexts, files, fileHashes });
            const encrypt = !!document.getElementById('backup-encrypt-check')?.checked;
            const password = encrypt ? (document.getElementById('backup-password')?.value || '') : '';
            if (encrypt && !password.trim()) {
                if (status) status.textContent = 'Şifreleme için parola gerekli';
                return;
            }
            const payload = encrypt
                ? JSON.stringify(await SharedBackupCrypto.encryptObject(backup, password), null, 2)
                : JSON.stringify(backup, null, 2);
            const suffix = full ? '-tam' : '';
            const result = await window.electronAPI.backupSave(
                payload,
                `bookreader${encrypt ? '-sifreli' : ''}-backup${suffix}-${new Date().toISOString().slice(0, 10)}.json`);
            const msg = result.canceled ? 'İptal edildi' :
                (result.success
                    ? `${books.length} kitap yedeklendi` + (encrypt ? ' (parola ile şifreli)' : '') +
                      (full
                          ? ` (${Object.keys(files).length} dosya dahil` +
                            (missingFiles ? `, ${missingFiles} dosya eksik` : '') + ')'
                          : ' (kitap dosyaları dahil değil)')
                    : `Hata: ${result.error || 'bilinmiyor'}`);
            if (status) status.textContent = msg;
            if (result?.success) window.showToast?.('success', msg);
            else if (!result?.canceled) window.showToast?.('error', msg);
        } catch (err) {
            const msg = `Yedek alınamadı: ${err?.message || err}`;
            if (status) status.textContent = msg;
            window.showToast?.('error', msg);
        }
    }

    async #importBackupFile(file) {
        if (!file || !SharedBackup) return;
        const status = document.getElementById('backup-status');
        try {
            // Yazmaya başlamadan önce tüm yedeği doğrula: kısmi geri yükleme olmasın.
            const rawText = await file.text();
            const raw = JSON.parse(rawText);
            let backupData = raw;
            if (raw?.format === SharedBackupCrypto.ENCRYPTED_FORMAT) {
                const typedPassword = document.getElementById('backup-password')?.value || '';
                if (typedPassword.trim()) {
                    backupData = await SharedBackupCrypto.decryptEnvelope(raw, typedPassword);
                } else {
                    // Parola girilmediyse saklı otomatik yedek parolasıyla açmayı dene.
                    const auto = await window.electronAPI?.backupAutoDecrypt?.(rawText);
                    if (!auto?.success) {
                        throw new Error(toastText('lib.backup.autoPasswordEmpty', null, 'Otomatik şifreleme için parola girin'));
                    }
                    backupData = JSON.parse(auto.content);
                }
            }
            const plan = SharedBackup.prepareImport(backupData);
            const hasFiles = Object.keys(plan.files).length > 0;
            // Dosyaları yazmaya başlamadan çöz ve doğrula; bozuk/eksik dosya içe aktarmayı durdurur.
            const fileBuffers = {};
            let totalBytes = 0;
            for (const [id, encoded] of Object.entries(plan.files)) {
                if (!plan.ids.includes(String(id))) throw new Error(`Yedekteki dosya kimliği geçersiz: ${id}`);
                const buffer = SharedBase64.base64ToArrayBuffer(encoded);
                totalBytes += buffer.byteLength;
                const expected = plan.fileHashes[id];
                if (expected && await this.#sha256(buffer) !== expected) {
                    throw new Error(`Kitap dosyası bozuk (${id}): SHA-256 uyuşmadı`);
                }
                fileBuffers[id] = buffer;
            }
            SharedBackup.validateBackupSize(totalBytes);
            if (!confirm(`${plan.books.length} kitap geri yüklenecek. Mevcut kayıtlar güncellenecek. ` +
                (hasFiles
                    ? `${Object.keys(fileBuffers).length} kitap dosyası da geri yüklenecek.`
                    : 'Kitap dosyaları yedeğe dahil değildir; dosyaları yeniden seçmeniz gerekebilir.')
                + ' Devam edilsin mi?')) return;
            const api = window.electronAPI || {};
            if (!api.saveBookMetadata || !api.loadAllBookMetadata || !api.deleteBookMetadata) {
                throw new Error('Yedek için gerekli IPC API kullanılamıyor');
            }
            const lib = this.#library;
            if (!lib?.restoreBookMeta) throw new Error('Kitaplık kayıtları yazılamıyor');

            const result = await SharedBackupImport.restoreBackup({
                plan,
                api,
                lib,
                fileBuffers,
                storage: {
                    get: (key, fallback) => Storage.get(key, fallback),
                    set: (key, value) => Storage.set(key, value),
                    remove: (key) => { try { localStorage.removeItem(key); } catch (err) {} },
                },
            });

            // Yer imlerini yedekten geri yükle
            if (result.success && window.SharedBookmarks && backupData.bookmarks) {
                const imported = SharedBookmarks.importAll(Storage, backupData.bookmarks);
                diagAction('bookmarks-import', { count: imported });
            }
            // Okuma istatistiklerini yedekten geri yükle (süreler toplanır)
            if (result.success && window.SharedReadingStats && backupData.readingStats) {
                const importedStats = SharedReadingStats.importAll(Storage, backupData.readingStats);
                diagAction('reading-stats-import', { count: importedStats });
            }
            this.refreshBookmarksUI?.();

            const msg = result.success
                ? `${result.restored} kitap geri yüklendi` +
                  (result.filesRestored ? ` (${result.filesRestored} dosya dahil)` : '') +
                  (result.missingFiles ? ` — ${result.missingFiles} kitap dosyası yedekte yok; açmak için dosyayı yeniden ekleyin` : '')
                : `Geri yükleme başarısız: ${result.error}` +
                  (result.rollbackErrors?.length
                      ? ` (önceki durum kısmen geri alındı: ${result.rollbackErrors.join(', ')})`
                      : ' — önceki durum geri yüklendi');
            if (status) status.textContent = msg;
            window.showToast?.(result.success ? 'success' : 'error', msg);
        } catch (err) {
            const msg = `Yedek okunamadı: ${err?.message || err}`;
            if (status) status.textContent = msg;
            window.showToast?.('error', msg);
        }
    }

    async #bindSearchLogSettings() {
        const box = document.getElementById('search-log-enabled');
        if (!window.electronAPI?.getSearchLogSettings) return;
        try {
            const settings = await window.electronAPI.getSearchLogSettings();
            if (box) box.checked = settings.enabled !== false;
        } catch (e) {}
        box?.addEventListener('change', () => {
            window.electronAPI.setSearchLogSettings?.(box.checked);
        });
        document.getElementById('clear-search-logs')?.addEventListener('click', () => {
            if (!confirm('Arama günlükleri silinsin mi?')) return;
            window.electronAPI.clearSearchLogs?.();
        });
    }

    #ocrBatchCancel = null; // toplu OCR iptal işareti (arayüz katmanı)

    #updateOcrProgress(info) {
        const el = document.querySelector('#ocr-progress');
        if (!el) return;
        el.hidden = false;
        if (info.status === 'done') el.textContent = `Sayfa ${info.page} tanındı`;
        else if (info.status === 'running') el.textContent = `Sayfa ${info.page} tanınıyor...`;
        else if (info.status === 'cached') el.textContent = `Sayfa ${info.page} önbellekten alındı`;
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
        this.#toggleFocusMode(false);
        try { Storage.set('reader-was-open', '0'); } catch (e) {}
        document.title = 'BookReader - EPUB & PDF';
        this.#flushPendingPositionSave();
        this.#stopReadingStats();
        this.#stopTts(true); // kitaplığa dönünce sesli okuma da durur (denetimler okuyucuda kalıyor)
        this.#ocr?.cancelBook(this.#currentBook?.id);
        this.#pdfViewer?.resetOcrPages?.();
        EpubViewer.instance?.clearSearchHighlights?.();
        // Reset readers
        EpubViewer.instance?.doReset?.();
        this.#pdfViewer?.destroy();
        this.#pdfToolbar?.hide();
        this.#currentBook = null;
        this.#currentFormat = null;

        // Hide reader, show library
        const libraryView = document.getElementById('library-view');
        const readerView = document.getElementById('reader-view');

        libraryView?.classList.remove('hidden');
        readerView?.classList.add('hidden');

        // Refresh library
        this.#library?.renderLibrary();
    }

    #showReader() {
        const libraryView = document.getElementById('library-view');
        const readerView = document.getElementById('reader-view');

        libraryView?.classList.add('hidden');
        readerView?.classList.remove('hidden');
        // Yeni okuma oturumu kullanıcının kayıtlı tercihine göre başlar (#8).
        // Sayfa tıklaması zaten menüyü kapatıyor; tercih kapalıysa varsayılan kapalı.
        setSidebarOpen(SharedSidebarState.read(localStorage).open, false);
    }

    // Public accessor for library
    getLibrary() {
        return this.#library;
    }

    // Public accessor for PDF viewer
    getPdfViewer() {
        return this.#pdfViewer;
    }

    // ISBN çıkarımı (en iyi çaba): EPUB tanımlayıcıları / PDF XMP dc:identifier;
    // ilk açılışta bulunur, kayda işlenir. Hata olursa sessizce geçilir.
    async #extractAndStoreIsbn(book) {
        try {
            if (!book?.id || book.isbn || !window.SharedBookIsbn) return;
            let isbn = null;
            if (book.format === 'epub') {
                const md = EpubViewer.instance?.getBook?.()?.metadata;
                isbn = SharedBookIsbn.isbnFromIdentifiers(md?.identifiers)
                    || SharedBookIsbn.isbnFromDcIdentifiers(md?.dcIdentifiers);
            } else if (book.format === 'pdf') {
                const pdf = this.#pdfViewer?.getPdfDocument?.();
                const meta = await pdf?.getMetadata?.().catch(() => null);
                isbn = SharedBookIsbn.isbnFromDcIdentifiers(meta?.metadata?.get?.('dc:identifier'));
            }
            if (isbn) await this.#library.updateBookMetadata(book.id, { isbn });
        } catch (e) { /* ISBN çıkarımı en iyi çaba */ }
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

    // ---- Yer imleri (bookmarks) ----
    #bookmarkList() {
        const book = this.#currentBook;
        if (!book?.id || !window.SharedBookmarks) return [];
        return SharedBookmarks.load(Storage, book.id);
    }

    // Canlı konum: görüntüleyicinin güncel sayfası/CFI'si (kuyruktaki
    // kayıt gecikse bile toggle doğru sayfayı görür); yoksa saklı konum.
    #currentPosition() {
        const book = this.#currentBook;
        if (!book) return {};
        if (book.format === 'pdf') {
            const page = this.#pdfViewer?.getCurrentPage?.();
            if (page) return { page };
        } else if (book.format === 'epub') {
            const cfi = EpubViewer.instance?.getRendition?.()?.currentLocation?.()?.start?.cfi;
            if (cfi) return { cfi };
        }
        return book.lastPosition || {};
    }

    // Mevcut konum yer imli mi kontrol eder
    isBookmarked() {
        const book = this.#currentBook;
        if (!book?.id) return false;
        const pos = this.#currentPosition();
        return this.#bookmarkList().some(b =>
            (pos.page && b.page === pos.page) || (pos.cfi && b.cfi === pos.cfi));
    }

    // Mevcut konumu yer imine ekler veya varsa siler (toggle). Dönüş: { added: bool }
    toggleBookmark() {
        const book = this.#currentBook;
        if (!book?.id || !window.SharedBookmarks) return { added: false };
        const pos = this.#currentPosition();
        const list = SharedBookmarks.load(Storage, book.id);
        const existing = list.find(b =>
            (pos.page && b.page === pos.page) || (pos.cfi && b.cfi === pos.cfi));
        if (existing) {
            SharedBookmarks.remove(Storage, book.id, existing.id);
            diagAction('bookmark-remove', { bookId: book.id });
            this.#renderBookmarks();
            this.#updateBookmarkButton();
            return { added: false };
        }
        const entry = book.format === 'pdf'
            ? { page: pos.page || 1, label: '' }
            : { cfi: pos.cfi || '', label: '' };
        SharedBookmarks.add(Storage, book.id, entry);
        diagAction('bookmark-add', { bookId: book.id, page: entry.page || null, cfi: entry.cfi || null });
        this.#renderBookmarks();
        this.#updateBookmarkButton();
        return { added: true };
    }

    #updateBookmarkButton() {
        const btn = document.getElementById('bookmark-toggle-btn');
        if (!btn) return;
        const icon = btn.querySelector('.icon');
        const bookmarked = this.isBookmarked();
        if (icon) icon.textContent = bookmarked ? 'bookmark' : 'bookmark_border';
        btn.classList.toggle('active', bookmarked);
        btn.setAttribute('aria-pressed', String(bookmarked));
        // Odak modu yer imi düğmesi aynı durumu yansıtır.
        const focusBtn = document.getElementById('focus-bookmark-btn');
        if (focusBtn) {
            const focusIcon = focusBtn.querySelector('.icon, i');
            if (focusIcon) focusIcon.textContent = bookmarked ? 'bookmark' : 'bookmark_border';
            focusBtn.classList.toggle('active', bookmarked);
            focusBtn.setAttribute('aria-pressed', String(bookmarked));
        }
    }

    // Yer imleri listesini TOC sekmesindeki bölüme çizer
    #renderBookmarks() {
        const container = document.querySelector('.bookmarks-list');
        if (!container) return;
        const list = this.#bookmarkList();
        const t = (k, vars) => {
            let s = window.I18n?.t?.(k) || k;
            if (vars) for (const [key, val] of Object.entries(vars)) s = s.replace(`{${key}}`, String(val));
            return s;
        };
        container.replaceChildren();
        if (!list.length) {
            const empty = document.createElement('div');
            empty.className = 'bookmark-empty';
            empty.setAttribute('role', 'listitem');
            empty.textContent = t('bookmarks.empty');
            container.appendChild(empty);
            return;
        }
        const frag = document.createDocumentFragment();
        for (const bm of list) {
            const item = document.createElement('div');
            item.className = 'bookmark-item';
            item.setAttribute('role', 'listitem');

            const label = document.createElement('button');
            label.type = 'button';
            label.className = 'bookmark-label link-button';
            const posText = bm.page ? t('bookmarks.page', { page: bm.page }) : t('bookmarks.chapter');
            label.textContent = bm.label ? `${bm.label} — ${posText}` : posText;
            label.title = bm.createdAt ? new Date(bm.createdAt).toLocaleString() : '';
            label.addEventListener('click', () => this.#goToBookmark(bm));
            item.appendChild(label);

            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'bookmark-delete link-button danger';
            del.textContent = '✕';
            del.setAttribute('aria-label', t('bookmarks.delete'));
            del.title = t('bookmarks.delete');
            del.addEventListener('click', (e) => {
                e.stopPropagation();
                if (!window.SharedBookmarks || !this.#currentBook?.id) return;
                SharedBookmarks.remove(Storage, this.#currentBook.id, bm.id);
                diagAction('bookmark-remove', { bookId: this.#currentBook.id, id: bm.id });
                this.#renderBookmarks();
                this.#updateBookmarkButton();
            });
            item.appendChild(del);
            frag.appendChild(item);
        }
        container.appendChild(frag);
    }

    #goToBookmark(bm) {
        const book = this.#currentBook;
        if (!book) return;
        if (book.format === 'pdf' && bm.page) {
            this.#pdfViewer?.goToPage(bm.page);
        } else if (book.format === 'epub' && bm.cfi) {
            try { this.#epubViewer?.getRendition?.()?.display(bm.cfi); }
            catch (e) { console.warn('[App] Yer imine gidilemedi:', e); }
        }
        diagAction('bookmark-go', { bookId: book.id, page: bm.page || null, cfi: bm.cfi || null });
    }

    // Kitap açıldığında yer imi düğmesini ve listeyi güncelle
    refreshBookmarksUI() {
        this.#updateBookmarkButton();
        this.#renderBookmarks();
    }

    // ---- Okuma istatistikleri (reading stats) ----
    // Kitap açıkken her 10 sn'de görünür durumdaysa süre biriktirir; 10+ sn'de storage'a yazar.
    #startReadingStats(bookId) {
        this.#stopReadingStats();
        if (!bookId || !window.SharedReadingStats) return;
        this.#statsBookId = bookId;
        this.#statsAccum = 0;
        this.#statsLastTick = Date.now();
        if (SharedReadingStats.beginSession) SharedReadingStats.beginSession(Storage, bookId);
        this.#statsTimer = setInterval(() => this.#tickReadingStats(), 10000);
        this.#statsFlushBound = () => this.#stopReadingStats();
        window.addEventListener('beforeunload', this.#statsFlushBound);
        diagAction('stats-session-start', { bookId });
    }

    async #tickReadingStats() {
        const now = Date.now();
        const delta = Math.round((now - (this.#statsLastTick || now)) / 1000);
        this.#statsLastTick = now;
        if (delta <= 0) return;
        // Sekme arka plandayken süre duraklatılır (yalnızca görünürken say)
        if (document.visibilityState !== 'visible') return;
        this.#statsAccum = (this.#statsAccum || 0) + delta;
        if (this.#statsAccum >= 10 && this.#statsBookId && window.SharedReadingStats) {
            SharedReadingStats.addTime(Storage, this.#statsBookId, this.#statsAccum);
            this.#statsAccum = 0;
            // Günlük hedef ilk kez aşılırsa bildir (günde bir kez)
            const goalMin = Number(Storage.get('reading-goal', '0')) || 0;
            if (goalMin > 0 && window.SharedReadingStats?.goalProgress && window.SharedReadingStats?.dayKey) {
                const todayK = SharedReadingStats.dayKey();
                const flagKey = `goal-toast-${todayK}`;
                if (!Storage.get(flagKey, '')) {
                    const st = SharedReadingStats.load(Storage, this.#statsBookId);
                    const gp = SharedReadingStats.goalProgress(st?.days?.[todayK] || 0, goalMin);
                    if (gp.met) {
                        Storage.set(flagKey, '1');
                        window.showToast?.('success', toastText('notify.goalMet', { minutes: goalMin }, `Günlük hedefe ulaştınız (${goalMin} dk)!`));
                    }
                }
                // Haftalık hedef + seri kilometre taşları (aynı özet üzerinden; bayraklar bağımsız)
                const weekFlagKey = `goal-week-toast-${SharedReadingStats.weekKey ? SharedReadingStats.weekKey() : todayK}`;
                if (window.SharedReadingStats?.summarize && window.SharedReadingStats?.loadAll) {
                    try {
                        const books = await this.#library?.getAllBooks?.().catch(() => []);
                        const ids = (books || []).map(b => b.id).filter(Boolean);
                        const sum = SharedReadingStats.summarize(SharedReadingStats.loadAll(Storage, ids));
                        if (!Storage.get(weekFlagKey, '')) {
                            const gpWeek = SharedReadingStats.goalProgress(sum.weekSeconds || 0, goalMin * 7);
                            if (gpWeek.met) {
                                Storage.set(weekFlagKey, '1');
                                window.showToast?.('success', toastText('notify.goalWeekMet', { minutes: goalMin * 7 }, `Haftalık hedefe ulaştınız (${goalMin * 7} dk)!`));
                            }
                        }
                        // Aylık hedef ilk kez aşılırsa bildir (ayda bir kez)
                        const monthFlagKey = `goal-month-toast-${todayK.slice(0, 7)}`;
                        if (!Storage.get(monthFlagKey, '')) {
                            const gpMonth = SharedReadingStats.goalProgress(sum.monthSeconds || 0, goalMin * 30);
                            if (gpMonth.met) {
                                Storage.set(monthFlagKey, '1');
                                window.showToast?.('success', toastText('notify.goalMonthMet', { minutes: goalMin * 30 }, `Aylık hedefe ulaştınız (${goalMin * 30} dk)!`));
                            }
                        }
                        // Okuma serisi kilometre taşları (7/30 gün): aynı seride bir kez bildirilir
                        const streak = sum.currentStreakDays || 0;
                        for (const ms of [7, 30]) {
                            if (streak < ms) continue;
                            const startDate = new Date();
                            startDate.setDate(startDate.getDate() - (streak - 1));
                            const sFlag = `streak-toast-${ms}-${SharedReadingStats.dayKey(startDate)}`;
                            if (!Storage.get(sFlag, '')) {
                                Storage.set(sFlag, '1');
                                window.showToast?.('success', toastText('notify.streakMet', { days: ms }, 'Harika! {days} günlük okuma serisine ulaştınız.'));
                            }
                        }
                    } catch { /* yoksay */ }
                }
            }
        }
    }

    #stopReadingStats() {
        if (this.#statsTimer) { clearInterval(this.#statsTimer); this.#statsTimer = null; }
        if (this.#statsFlushBound) {
            window.removeEventListener('beforeunload', this.#statsFlushBound);
            this.#statsFlushBound = null;
        }
        if (this.#statsAccum > 0 && this.#statsBookId && window.SharedReadingStats) {
            SharedReadingStats.addTime(Storage, this.#statsBookId, this.#statsAccum);
        }
        this.#statsAccum = 0;
        this.#statsBookId = null;
    }

    // İstatistikler sekmesini çizer: açık kitap + genel özet
    async #renderStats() {
        const container = document.querySelector('.sidebar .stats-list');
        if (!container) return;
        const token = (this.#statsRenderToken = (this.#statsRenderToken || 0) + 1);
        const t = (k, vars) => {
            let s = window.I18n?.t?.(k) || k;
            if (vars) for (const [key, val] of Object.entries(vars)) s = s.replace(`{${key}}`, String(val));
            return s;
        };
        const lang = window.I18n?.current?.() || 'tr';
        const fmtDur = (sec) => window.SharedReadingStats?.formatDuration(sec, lang) || '—';

        const row = (label, value) => {
            const r = document.createElement('div');
            r.className = 'stat-row';
            const l = document.createElement('span');
            l.className = 'stat-label';
            l.textContent = label;
            const v = document.createElement('span');
            v.className = 'stat-value';
            v.textContent = value;
            r.appendChild(l);
            r.appendChild(v);
            return r;
        };
        const section = (label) => {
            const h = document.createElement('div');
            h.className = 'stat-section';
            h.textContent = label;
            return h;
        };

        const frag = document.createDocumentFragment();

        // Açık kitap bölümü
        frag.appendChild(section(t('stats.currentBook')));
        const book = this.#currentBook;
        if (book?.id && window.SharedReadingStats) {
            const st = SharedReadingStats.load(Storage, book.id);
            const pct = SharedReadingProgress.percentFromPosition(book.lastPosition, book.totalPages);
            frag.appendChild(row(`${book.title || book.id} — ${t('stats.progress')}`, `%${pct}`));
            frag.appendChild(row(t('stats.timeSpent'), fmtDur(st?.totalSeconds || 0)));
            frag.appendChild(row(t('stats.sessions'), String(st?.sessions || 0)));
            frag.appendChild(row(t('stats.lastRead'), st?.lastReadAt ? new Date(st.lastReadAt).toLocaleString() : t('stats.lastReadNever')));
            let hl = 0;
            try { hl += JSON.parse(Storage.get(`pdf-highlights-${book.id}`, '[]')).length; } catch (e) {}
            try { hl += JSON.parse(Storage.get(`epub-highlights-${book.id}`, '[]')).length; } catch (e) {}
            frag.appendChild(row(t('stats.highlights'), String(hl)));
            frag.appendChild(row(t('stats.bookmarks'), String(window.SharedBookmarks?.load(Storage, book.id)?.length || 0)));
        } else {
            const empty = document.createElement('div');
            empty.className = 'stat-empty';
            empty.textContent = t('stats.noBook');
            frag.appendChild(empty);
        }

        // Genel özet bölümü
        frag.appendChild(section(t('stats.overall')));
        try {
            const meta = await window.electronAPI?.loadAllBookMetadata?.();
            if (token !== this.#statsRenderToken) return; // bayat render iptal
            const books = Array.isArray(meta?.books) ? meta.books : [];
            const ids = books.map(b => b.id).filter(Boolean);
            const allStats = window.SharedReadingStats ? SharedReadingStats.loadAll(Storage, ids) : {};
            const sum = window.SharedReadingStats ? SharedReadingStats.summarize(allStats) : null;
            let finished = 0;
            let totalHl = 0;
            let totalBm = 0;
            for (const b of books) {
                const p = SharedReadingProgress.percentFromPosition(b.lastPosition, b.totalPages);
                if (p >= 100) finished++;
                try { totalHl += JSON.parse(Storage.get(`pdf-highlights-${b.id}`, '[]')).length; } catch (e) {}
                try { totalHl += JSON.parse(Storage.get(`epub-highlights-${b.id}`, '[]')).length; } catch (e) {}
                totalBm += window.SharedBookmarks?.load(Storage, b.id)?.length || 0;
            }
            frag.appendChild(row(t('stats.totalBooks'), String(books.length)));
            frag.appendChild(row(t('stats.finished'), String(finished)));
            frag.appendChild(row(t('stats.totalTime'), fmtDur(sum?.totalSeconds || 0)));
            frag.appendChild(row(t('stats.sessions'), String(sum?.totalSessions || 0)));
            frag.appendChild(row(t('stats.today'), fmtDur(sum?.todaySeconds || 0)));
            // Günlük hedef satırı (hedef kapalıysa gösterilmez)
            const goalMin = Number(Storage.get('reading-goal', '0')) || 0;
            if (goalMin > 0 && window.SharedReadingStats?.goalProgress) {
                const gp = SharedReadingStats.goalProgress(sum?.todaySeconds || 0, goalMin);
                frag.appendChild(row(t('stats.goal'), `${fmtDur(gp.todaySeconds)} / ${fmtDur(gp.goalSeconds)} (%${gp.percent})`));
                const gpWeek = SharedReadingStats.goalProgress(sum?.weekSeconds || 0, goalMin * 7);
                frag.appendChild(row(t('stats.goalWeek'), `${fmtDur(gpWeek.todaySeconds)} / ${fmtDur(gpWeek.goalSeconds)} (%${gpWeek.percent})`));
                const gpMonth = SharedReadingStats.goalProgress(sum?.monthSeconds || 0, goalMin * 30);
                frag.appendChild(row(t('stats.goalMonth'), `${fmtDur(gpMonth.todaySeconds)} / ${fmtDur(gpMonth.goalSeconds)} (%${gpMonth.percent})`));
            }
            frag.appendChild(row(t('stats.streak'), `${sum?.currentStreakDays || 0}`));
            frag.appendChild(row(t('stats.activeDays'), String(sum?.activeDays || 0)));
            frag.appendChild(row(t('stats.highlights'), String(totalHl)));
            frag.appendChild(row(t('stats.bookmarks'), String(totalBm)));
        } catch (e) {
            console.warn('[App] İstatistikler yüklenemedi:', e);
        }

        // Depolama bölümü (meta kayıtlarındaki fileSize üzerinden)
        if (window.SharedStorageStats && token === this.#statsRenderToken) {
            try {
                const entries = await this.#library?.getAllBooks?.().catch(() => null);
                if (token !== this.#statsRenderToken) return;
                if (Array.isArray(entries)) {
                    const st = SharedStorageStats.summarize(entries);
                    frag.appendChild(section(t('stats.storage')));
                    frag.appendChild(row(t('stats.storageTotal'), SharedStorageStats.formatBytes(st.totalBytes, lang)));
                    frag.appendChild(row(t('stats.storageSized'), `${st.sizedCount}/${st.bookCount}`));
                    for (const fmt of ['pdf', 'epub']) {
                        const f = st.byFormat[fmt];
                        if (f) frag.appendChild(row(fmt.toUpperCase(), `${f.count} · ${SharedStorageStats.formatBytes(f.bytes, lang)}`));
                    }
                    for (const b of st.largest.slice(0, 3)) {
                        const label = b.title.length > 26 ? b.title.slice(0, 25) + '…' : b.title;
                        frag.appendChild(row(label, SharedStorageStats.formatBytes(b.bytes, lang)));
                    }
                }
            } catch (e) { console.warn('[App] stats storage failed:', e); }
        }

        if (token !== this.#statsRenderToken) return;
        container.replaceChildren(frag);
    }

    // Arama vurgularını iki okuyucuda da temizler (X kısayolu ve diğer çağrıcılar)
    clearSearchHighlights() {
        this.#pdfViewer?.clearSearchHighlights?.();
        EpubViewer.instance?.clearSearchHighlights?.();
    }

    // Tanılama raporu nesnesini kurar: sürümler, kitaplık özeti, ayarlar, log halkası.
    // Gizlilik: SharedDiagnostics yolları yalnızca dosya adına indirger.
    async collectDiagnostics() {
        if (typeof SharedDiagnostics === 'undefined' || !SharedDiagnostics) return null;
        let appVersion = null;
        let books = [];
        let diagInfo = null;
        try { appVersion = await window.electronAPI?.getAppVersion?.() || null; } catch { /* yoksay */ }
        try { books = (await this.#library?.getAllBooks?.()) || []; } catch { /* yoksay */ }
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
                ocrLanguage: this.#ocrLanguage || '',
            },
            currentBook: this.#currentBook || null,
            logs: diagCollector?.entries?.() || [],
            extra: {
                readerMode: this.#currentBook?.format || null,
                pdfPages: this.#pdfViewer?.getTotalPages?.() || 0,
                update: diagInfo?.update || null,
                backupHealth: diagInfo?.backup || null,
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

    // Duman testi için: açık kitabın vurgularını md/csv/json olarak metne çevirir.
    // Kitaplık geneli vurgu dışa aktarma: tüm kitaplardaki (PDF+EPUB) vurguları tek dosyada toplar.
    async exportLibraryHighlights(format = 'md') {
        const lib = this.#library;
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

    async #exportLibraryHighlightsFlow() {
        const status = document.getElementById('backup-status');
        const setStatus = (text) => { if (status) status.textContent = text; };
        try {
            const content = await this.exportLibraryHighlights('md');
            if (!content) {
                setStatus('Dışa aktarılacak vurgu yok');
                window.showToast?.('warning', 'Dışa aktarılacak vurgu yok');
                return;
            }
            if (!window.electronAPI?.exportHighlightsFile) {
                setStatus('Dışa aktarma kullanılamıyor');
                return;
            }
            const defaultName = `vurgular-kitaplik-${new Date().toISOString().slice(0, 10)}.md`;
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

    exportHighlights(format = 'md') {
        return this.#pdfViewer?.renderHighlights?.(format) ?? null;
    }

    // OCR: yalnızca seçili sayfa için, araç çubuğu düğmesiyle başlatılır
    startOcr() { diagAction('ocr-start', { lang: this.#ocrLanguage }); return this.#pdfViewer?.recognizeCurrentPage(); }

    // Toplu OCR: aralık ('all' | 'remaining' | 'missing-text' | {from,to}) için kitabı tarar.
    // İlerleme araç çubuğundaki #ocr-progress satırında; aynı anda tek iş çalışır.
    async startOcrBatch(range = 'remaining') {
        const viewer = this.#pdfViewer;
        if (!viewer?.recognizePages) return null;
        diagAction('ocr-batch-start', { lang: this.#ocrLanguage, range });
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
            if (cancelBtn) cancelBtn.hidden = !this.#ocrBatchCancel;
        };
        this.#ocrBatchCancel = { aborted: false };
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
        this.#ocrBatchCancel = null;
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

    cancelOcr() {
        const bookId = SharedOcrLanguages.cacheBookId(this.#currentBook?.id || '', this.#ocrLanguage);
        this.#ocr?.cancelBook(bookId);
        this.#pdfViewer?.cancelOcrBatch?.();
    }

    // Kullanıcı sözlüğüne özel adlar ekler; sonraki OCR'larda kullanılır
    addOcrWords(words) {
        const c = window.BookOcrCorrection;
        if (!c) return [];
        const merged = c.addUserWords(words);
        this.#ocrDictionary = [...(c.DEFAULT_DICTIONARY || []), ...merged];
        return merged;
    }
};
