// PDF görüntüleyici sınıfı (pdf.js render + metin katmanı + OCR köprüsü + vurgular).
// script.js'ten ayrıldı (#7 ayrıştırma); window.PdfViewer olarak dışa açılır.
(function () {
    const PDF_UNDO_MS = 12000;
    const NOTE_DRAFT_DEBOUNCE_MS = 600;

    function waitNextFrame(timeoutMs = 100) {
        return Promise.race([
            new Promise(resolve => requestAnimationFrame(resolve)),
            new Promise(resolve => setTimeout(resolve, timeoutMs)),
        ]);
    }
    window.waitNextFrame = waitNextFrame;
    window.PDF_UNDO_MS = PDF_UNDO_MS;

    window.PdfViewer = class PdfViewer {
    #container = null;
    #pdf = null;
    #currentPage = 1;
    #totalPages = 0;
    #zoom = 1.0;
    #rotation = 0;
    #fitMode = null; // 'width' | 'page' | null: son kullanılan sığdırma kipi (döndürmede yeniden uygulanır)
    #crop = null; // kenar kırpma (SAYFA uzayı oranları; rotasyonda #activeCrop() dönüştürür)
    #cropDetecting = false; // kırpma taraması çift-tıklama koruması
    #nightMode = false;
    #bookId = null;
    #onPositionChange = null;
    #onOutline = null; // PDF içindekiler (outline) callback
    #pagesRendered = new Set();
    #pageSizes = [];       // R1: sayfa boyutları (render etmeden)
    #thumbObserver = null; // minyatürler için IntersectionObserver (tembel çizim)
    #activeSearch = null;  // R6: aktif arama, sonradan render edilen sayfalara uygulanır
    #panMode = false;      // fare ile sayfa sürükleme (el işareti)
    #annotationLayers = new Map(); // sayfa bazlı annotation katmanları
    #ocr = null;           // taranmış sayfalar için OCR yöneticisi (sayfa bazlı, toplu değil)
    #ocrLanguage = 'tur';
    #ocrViewports = new Map(); // sayfa -> CSS px viewport (kelime kutularını ölçeklemek için)
    #ocrBatch = null; // süren toplu OCR: { signal, total, done } — aynı anda tek iş
    // Sayfa metinleri aramalar arasında saklanır; büyük kitaplarda bellek sınırlıdır (LRU).
    #textCache = new SharedLruCache.LruCache({ maxEntries: 50, maxChars: 2_000_000 });
    #ocrScannedPages = new Set();  // metin katmanı yetersiz sayfalar
    #ocrTriggeredPages = new Set(); // bu kitap açılışında otomatik OCR istenen sayfalar
    #highlights = [];
    #highlightsLoadFailed = false; // bozuk kayıt: üzerine otomatik kaydetme yapılmaz
    #highlightsLoadWarning = false; // son yükleme uyarı gösterdi mi (yeni kitapta temizle)
    #highlightMenu = null; // sayfadaki vurgu için aç/sil menüsü
    #highlightMenuCleanup = null;
    #highlightMenuTrigger = null; // menüyü açan vurgu (kapanışta odak geri verilir)
    #deletedHighlights = []; // geri alınabilir son silme(ler)
    #undoTrashIds = []; // bu silmelere ait kalıcı çöp kayıtları ("Geri al" bunları kaldırır)
    #undoTimer = null;
    #lastNoteEdit = null; // son not kaydetmesinin önceki notu (geri al; bellek içi, tek adım)
    #editingNoteGroup = null;
    #noteDraftTimer = null; // yazarken otomatik kaydın bekleyen zamanlayıcısı
    #activeColor = 'yellow';
    #notesFilter = 'all';
    #notesSearch = ''; // panel metin araması (renk filtresiyle birlikte)
    #notesOverride = null; // EPUB modunda Notlar sekmesi BookReaderApp tarafından doldurulur
    #unplaced = new Map(); // sayfa -> sayfada yeri bulunamayan vurgu kimlikleri
    #sourceBytes = null;      // vurgulanmış PDF dışa aktarımı için kaynak kopyası
    #pdfFileName = 'belge.pdf';
    #loadToken = 0; // Y15: eski render döngülerini iptal et
    #storedSelectionRange = null; // seçim; renk çipi/not kutusu tıklaması seçimi kaybeder
    _suppressScroll = false;
    _rerendering = false;
    _zoomPending = false;

    constructor(containerSelector, onPositionChange, onOutline = null, ocr = null) {
        this.#container = document.querySelector(containerSelector);
        this.#onPositionChange = onPositionChange;
        this.#onOutline = onOutline;
        this.#ocr = ocr;
        // Y15: scroll dinleyicisi yalnızca bir kez eklenir
        this.#container?.addEventListener('scroll', () => this.#handleScroll());
        // Kullanıcı PDF metnini seçtiğinde Range'i sakla: sağdaki renk çipine veya not
        // kutusuna tıklamak tarayıcı seçimini kaldırır, vurgu yine de uygulanabilsin.
        document.addEventListener('mouseup', (e) => {
            if (document.querySelector('.app.mode-epub')) return;
            if (!this.#container?.contains(e.target)) return;
            const selection = window.getSelection();
            if (!selection || selection.isCollapsed || !selection.rangeCount) return;
            const range = selection.getRangeAt(0);
            if (!this.#container.contains(range.commonAncestorContainer)) return;
            this.#storedSelectionRange = range.cloneRange();
        });
        // Renk çiplerinde mousedown'i engelle: tıklama odağı değiştirip seçimi kaldırmasın.
        document.querySelectorAll('.highlight-colors .color-chip').forEach(chip => {
            chip.addEventListener('mousedown', (e) => e.preventDefault());
        });
        // Fare ile sayfa sürükleme (pan)
        this.#setupPan();

        // Vurgu notları
        document.getElementById('note-save-btn')?.addEventListener('click', () => this.#saveNoteFromInput());
        document.getElementById('note-input')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); this.#saveNoteFromInput(); }
        });
        // Yazarken kısa gecikmeyle kaydet: çökme veya süreç öldürmede son yazı kaybolmaz.
        document.getElementById('note-input')?.addEventListener('input', () => this.#scheduleNoteDraftSave());
        // Etiket alanı düzenleyicinin parçasıdır: odaktan çıkınca/Enter'da aynı kaydetme yolundan geçer.
        document.getElementById('highlight-label-input')?.addEventListener('change', () => this.#saveNoteFromInput());
        document.querySelector('.tab-list .item[data-tab="notes"]')?.addEventListener('click', () => {
            if (this.#notesOverride) this.#notesOverride();
            else this.#renderNotesPanel();
        });
        document.getElementById('export-annotated-pdf-btn')?.addEventListener('click', () => this.exportAnnotatedPdf());
        document.querySelectorAll('[data-highlight-export]').forEach(btn => {
            btn.addEventListener('click', () => this.#exportHighlightsFile(btn.dataset.highlightExport));
        });
        document.getElementById('import-highlights-btn')?.addEventListener('click', () => {
            document.getElementById('import-highlights-input')?.click();
        });
        document.getElementById('import-highlights-input')?.addEventListener('change', (event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) this.#importHighlightsFile(file);
        });

        // Vurgu rengi seçimi (radyo grubu) ve etiket alanı
        const colorChips = [...document.querySelectorAll('.highlight-colors .color-chip')];
        const selectColor = (chip) => {
            colorChips.forEach(item => {
                const active = item === chip;
                item.classList.toggle('active', active);
                item.setAttribute('aria-checked', active ? 'true' : 'false');
            });
            this.#activeColor = SharedHighlightColors.normalize(chip?.dataset.color);
            // Açık bir not düzenleyicisi varsa çip "sonraki vurgu" değil, o vurgunun rengidir:
            // seçim aynı kaydetme yolundan geçer (not metni ve etiketle birlikte yazılır).
            if (this.#editingNoteGroup) this.#saveNoteFromInput();
        };
        colorChips.forEach(chip => {
            chip.addEventListener('click', () => selectColor(chip));
            chip.addEventListener('keydown', (e) => {
                if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
                e.preventDefault();
                const index = colorChips.indexOf(chip);
                const step = e.key === 'ArrowRight' ? 1 : colorChips.length - 1;
                const next = colorChips[(index + step) % colorChips.length];
                next.focus();
                selectColor(next);
            });
        });

        // Not listesini renge göre filtrele
        const filterChips = [...document.querySelectorAll('.notes-filter .filter-chip')];
        filterChips.forEach(chip => {
            chip.addEventListener('click', () => {
                filterChips.forEach(item => {
                    const active = item === chip;
                    item.classList.toggle('active', active);
                    item.setAttribute('aria-pressed', active ? 'true' : 'false');
                });
                this.#notesFilter = SharedHighlightColors.normalizeFilter(chip.dataset.filter);
                if (!document.body.classList.contains('sidebar-epub-mode')) {
                    this.#renderNotesPanel();
                }
                // EPUB notas paneli aynı renk filtresini uygular (BookReaderApp tarafında).
                window.bookReaderApp?.setNotesFilter?.(chip.dataset.filter);
            });
        });

        // Notlarda metin arama: vurgu metni, not, etiket ve sayfa içinde arar.
        const searchInput = document.getElementById('notes-search-input');
        searchInput?.addEventListener('input', () => {
            this.#notesSearch = SharedNotes.normalizeSearch(searchInput.value);
            if (!document.body.classList.contains('sidebar-epub-mode')) {
                this.#renderNotesPanel();
            }
            window.bookReaderApp?.setNotesSearch?.(searchInput.value);
        });
    }

    // Fare ile tutup sürükleyerek sayfada gezinme
    #setupPan() {
        const c = this.#container;
        if (!c) return;
        let panning = false, startX = 0, startY = 0, startTop = 0, startLeft = 0;

        c.addEventListener('mousedown', (e) => {
            // Orta tuş her zaman pan; sol tuş yalnızca pan modunda veya boş alanda
            const onEmpty = !e.target.closest('canvas, .textLayer, button, input');
            if (e.button !== 1 && !(e.button === 0 && (this.#panMode || onEmpty))) return;
            e.preventDefault();
            panning = true;
            startX = e.clientX; startY = e.clientY;
            startTop = c.scrollTop; startLeft = c.scrollLeft;
            c.classList.add('pdf-panning');
        });

        window.addEventListener('mousemove', (e) => {
            if (!panning) return;
            c.scrollTop = startTop - (e.clientY - startY);
            c.scrollLeft = startLeft - (e.clientX - startX);
        });

        window.addEventListener('mouseup', () => {
            if (!panning) return;
            panning = false;
            c.classList.remove('pdf-panning');
        });

        // Orta tuş varsayılan otomatik kaydırmasını engelle
        c.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });
    }

    togglePanMode() {
        this.#panMode = !this.#panMode;
        this.#container?.classList.toggle('pdf-pan-mode', this.#panMode);
        return this.#panMode;
    }

    setDocumentName(name) {
        this.#pdfFileName = String(name || 'belge.pdf');
    }

    setOcrLanguage(code) {
        this.#ocrLanguage = SharedOcrLanguages.normalize(code);
    }

    setOcrManager(manager) {
        this.#ocr = manager;
        this.resetOcrPages();
    }

    #ocrBookId() {
        return SharedOcrLanguages.cacheBookId(this.#bookId, this.#ocrLanguage);
    }

    async loadBook(buffer, bookId, startPage = 1) {
        // Y15: önceki yüklemenin render döngüsünü iptal et
        const loadToken = ++this.#loadToken;

        // Complete reset to prevent previous PDF contamination
        this.#pdf = null;
        this.#totalPages = 0;
        this.#currentPage = 1;
        this.#zoom = 1.0;
        // Y12: döndürme kitap bazında saklanır; yeni kitap 0° ile açılır (kayıt yoksa)
        this.#rotation = SharedPdfView.normalizeRotation(Number(Storage.get(`pdf-rotation-${bookId || ''}`, '0')));
        this.#fitMode = null; // sığdırma kipi oturumluk; yeni kitapta sıfırlanır
        this.#crop = null; // kırpma yeni kitabın kayıtlı değerinden yüklenir
        this.#pagesRendered.clear();
        this.#textCache.clear();
        this.#ocrScannedPages.clear();
        this.#ocrTriggeredPages.clear();
        this.#activeSearch = null;
        this.#sourceBytes = null;
        this.#storedSelectionRange = null;
        // Kitap değişiminde bekleyen "Geri al" kayıtları anlamsız kalır
        this.#clearUndo();

        // Do NOT send a 0-page update here - it leaves "Yükleniyor..." stuck
        // until the user navigates. The real update comes after load completes.
        
        try {
            this.#bookId = bookId;
            // Kitap bazlı zoom kalıcılığı: kayıtlı ölçeği geri yükle (0.5x - 3x aralığına kırp)
            const savedZoom = Number(Storage.get(`pdf-zoom-${bookId}`, ''));
            if (Number.isFinite(savedZoom) && savedZoom > 0) {
                this.#zoom = Math.max(0.5, Math.min(3.0, savedZoom));
            }
            // Kitap bazlı kenar kırpma kalıcılığı (pdf-zoom deseni): sayfa uzayında
            // saklanır; görüntü rotasyonuna göre #activeCrop() dönüştürür.
            this.#crop = SharedPdfCrop.parseCrop(Storage.get(`pdf-crop-${bookId}`, ''));
            this.#updateZoomDisplay();
            this.#loadHighlights(); // kimlik atandıktan sonra yükle (K5)
            this.#currentPage = startPage;

            // Use correct path - go up from src/renderer/ to app root, then to libs/
            const workerUrl = new URL('../../libs/pdf.worker.mjs', window.location.href).href;
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
            console.log('[PDFViewer] PDF worker path:', workerUrl);
            
            // Vurgulanmış PDF dışa aktarımı için kaynağın bir kopyasını sakla:
            // pdf.js veriyi worker'a aktardığı için asıl buffer kullanılamaz hale gelir.
            this.#sourceBytes = buffer instanceof Uint8Array
                ? new Uint8Array(buffer)
                : new Uint8Array(buffer.slice(0));

            // Load PDF document (Türkçe/CJK karakterler için cMap + font verisi)
            const loadingTask = window.pdfjsLib.getDocument({
                data: buffer,
                cMapUrl: new URL('../../libs/cmaps/', window.location.href).href,
                cMapPacked: true,
                standardFontDataUrl: new URL('../../libs/standard_fonts/', window.location.href).href,
                useSystemFonts: true
            });
            this.#pdf = await loadingTask.promise;
            if (loadToken !== this.#loadToken) return; // arada yeni kitap açıldı: durumunu ezme
            this.#totalPages = this.#pdf.numPages;
            diagAction('pdf-open', { bookId, pages: this.#totalPages });

            // PDF içindekilerini (outline) yükle
            if (this.#onOutline) {
                this.#pdf.getOutline().then(items => {
                    if (loadToken === this.#loadToken) this.#onOutline(items);
                }).catch(() => {
                    if (loadToken === this.#loadToken) this.#onOutline([]);
                });
            }

            // Clear container
            this.#container.innerHTML = '<div class="pdf-loading">PDF yükleniyor...</div>';
            this.#pagesRendered.clear();

            // Setup container
            this.#container.innerHTML = '';
            this.#container.classList.add('pdf-container');

            // Create pages container
            const pagesWrapper = document.createElement('div');
            pagesWrapper.className = 'pdf-pages-wrapper';
            pagesWrapper.style.cssText = 'display: flex; flex-direction: column; align-items: center; gap: 20px; width: 100%;';
            this.#container.appendChild(pagesWrapper);

        // R1: sayfa boyutlarını render etmeden hesapla (190+ sayfada hızlı açılış).
        // #11: ardışık 770 await yerine sınırlı işçi havuzu (8) — worker round-trip'leri örtüşür.
        this.#pageSizes = await SharedPdfLoad.collectPageSizes(
            this.#totalPages,
            8,
            async (i) => {
                const sizePage = await this.#pdf.getPage(i);
                const vp = sizePage.getViewport({ scale: this.#zoom, rotation: this.#rotation });
                sizePage.cleanup();
                return vp;
            },
            () => loadToken === this.#loadToken
        );
        if (loadToken !== this.#loadToken) return;

        const pageContainers = [];
        const openCrop = this.#activeCrop(); // kırpma açıkken kapsayıcı yüksekliği görünür pencerenin
        for (let i = 1; i <= this.#totalPages; i++) {
            const size = this.#pageSizes[i - 1] || { height: 842, width: 595 }; // A4 yer tutucu
            const shownH = openCrop ? Math.round(size.height * (1 - openCrop.top - openCrop.bottom)) : size.height;
            const pageContainer = document.createElement('div');
            pageContainer.className = 'pdf-page-container';
            pageContainer.dataset.page = i;
            // safe center: sayfa kapsayıcıdan geniş olursa (örn. döndürülmüş sayfa) sola taşma
            // kırpılmaz, baştan hizalanır ve yatay kaydırma ile tümü erişilir olur.
            pageContainer.style.cssText = `height: ${shownH}px; width: 100%; display: flex; justify-content: safe center; position: relative;`;
            pagesWrapper.appendChild(pageContainer);
            pageContainers.push(pageContainer);
        }

            // Y15: scroll dinleyicisi constructor'da bir kez ekleniyor
        
        // Scroll to start page (last read position)
        this.#currentPage = startPage;
        // Minyatür paneli açıksa yeni kitap için yeniden çiz
        this._thumbsRendered = false;
        this.#thumbObserver?.disconnect();
        this.#thumbObserver = null;
        if (!document.getElementById('pdf-thumbs')?.classList.contains('hidden')) this.#renderThumbs();
        if (startPage > 1) {
            // Scroll to the specific page container
            const targetContainer = pageContainers[startPage - 1];
            if (targetContainer) {
                targetContainer.scrollIntoView({ behavior: 'instant', block: 'start' });
                console.log('[PDFViewer] Scrolled to page:', startPage);
            }
        } else {
            this.#container.scrollTop = 0;
        }

        // R1: yalnızca görünen sayfaları render et, kalanı scroll ile gelsin
        await this.#renderVisiblePages();
        if (loadToken !== this.#loadToken) return;

        // Notify position change
        if (this.#onPositionChange) {
            this.#onPositionChange({ page: startPage, totalPages: this.#totalPages });
        }

        return {
            title: '',
            author: '',
            totalPages: this.#totalPages
        };
        } catch (err) {
            console.error('[PDF] Error details:', err.message);
            console.error('[PDF] Error stack:', err.stack);
            const errEl = document.createElement('div');
            errEl.style.cssText = 'color: red; padding: 20px;';
            errEl.textContent = `PDF yüklenemedi: ${err.message}`;
            this.#container.replaceChildren(errEl);
        }
    }

    async #handleScroll() {
        if (this._suppressScroll || this._rerendering) return;
        await this.#renderVisiblePages();
        this.#updateCurrentPageFromScroll();
    }

    #updateCurrentPageFromScroll() {
        const containers = this.#container.querySelectorAll('.pdf-page-container');
        const containerRect = this.#container.getBoundingClientRect();
        const containerCenter = containerRect.top + containerRect.height / 2;

        let closestPage = 1;
        let closestDistance = Infinity;

        containers.forEach((el) => {
            const rect = el.getBoundingClientRect();
            const distance = Math.abs(rect.top + rect.height / 2 - containerCenter);
            if (distance < closestDistance) {
                closestDistance = distance;
                closestPage = parseInt(el.dataset.page);
            }
        });

        if (closestPage !== this.#currentPage) {
            this.#currentPage = closestPage;
            this.#updateThumbActive();
            if (this.#onPositionChange) {
                this.#onPositionChange({ page: this.#currentPage, totalPages: this.#totalPages });
            }
            // Yalnızca seçilen bu sayfa için OCR başlat (toplu tarama yok)
            this.#autoOcrForPage(closestPage);
        }
    }

    async #renderVisiblePages() {
        const containers = this.#container.querySelectorAll('.pdf-page-container');
        const containerRect = this.#container.getBoundingClientRect();

        // Use for...of instead of forEach to handle async properly
        for (const el of containers) {
            const pageNum = parseInt(el.dataset.page);
            const rect = el.getBoundingClientRect();

            // Check if page is visible (with buffer)
            const isVisible = rect.top < containerRect.bottom + 500 &&
                              rect.bottom > containerRect.top - 500;

            if (isVisible && !this.#pagesRendered.has(pageNum)) {
                this.#pagesRendered.add(pageNum);
                // Remove temporary zoom CSS transform before real render
                const wrapper = el.firstElementChild;
                if (wrapper) {
                    wrapper.style.transform = '';
                    wrapper.style.transformOrigin = '';
                }
                await this.#renderPage(pageNum, el);
            } else if (!isVisible && this.#pagesRendered.has(pageNum)) {
                // R2: ekrandan 1500px'ten uzak sayfaların canvas belleğini bırak
                const farAway = rect.bottom < containerRect.top - 1500 ||
                                rect.top > containerRect.bottom + 1500;
                if (farAway) {
                    this.#annotationLayers.get(pageNum)?.destroy?.();
                    this.#annotationLayers.delete(pageNum);
                    el.innerHTML = '';
                    this.#pagesRendered.delete(pageNum);
                }
            }
        }
    }

    #applyStoredHighlights(pageNum) {
        const result = SharedHighlightRestore.applyStoredHighlights({
            container: this.#container,
            highlights: this.#highlights,
            document,
            NodeFilter,
            onClick: (groupId, page, event) => this.#handleHighlightClick(groupId, page, event),
        }, pageNum);
        const next = new Set(result?.missing || []);
        const prev = this.#unplaced.get(pageNum);
        this.#unplaced.set(pageNum, next);
        // Panel etiketi bayat kalmasın: yalnız küme değiştiyse yeniden çiz.
        const changed = !prev || prev.size !== next.size || [...next].some(id => !prev.has(id));
        if (changed) this.#renderNotesPanel();
    }

    async #renderPage(pageNum, container) {
        try {
            // Yeniden render öncesi eski annotation katmanını kaldır (çift form listener'ı önler)
            this.#annotationLayers.get(pageNum)?.remove?.();
            this.#annotationLayers.delete(pageNum);

            const token = this.#loadToken;
            const page = await this.#pdf.getPage(pageNum);
            if (token !== this.#loadToken) { page.cleanup(); return; } // Y15: iptal
            const viewport = page.getViewport({ scale: this.#zoom, rotation: this.#rotation });

            // Wrapper for canvas and text layer
            const wrapper = document.createElement('div');
            wrapper.style.cssText = 'position: relative; display: inline-block;';

            const canvas = document.createElement('canvas');
            canvas.className = 'pdf-page';
            canvas.style.backgroundColor = 'white';
            canvas.style.display = 'block';
            const ctx = canvas.getContext('2d');
            // R3: ekran yoğunluğuna göre render (Retina'da keskin; en fazla 2x)
            const outputScale = SharedPdfLoad.outputScale(window.devicePixelRatio);
            canvas.width = Math.floor(viewport.width * outputScale);
            canvas.height = Math.floor(viewport.height * outputScale);
            canvas.style.width = `${Math.floor(viewport.width)}px`;
            canvas.style.height = `${Math.floor(viewport.height)}px`;

            container.innerHTML = '';
            // Kenar kırpma VIEW-ONLY bir penceredir: tam sayfa render olduğu gibi
            // kalır (text/annotation katmanları wrapper içinde hizalı → pdf.js
            // geometrisine dokunulmaz); wrapper, overflow:hidden çerçeveye negatif
            // ofsetle yerleşir ve görünen alan kırpılır. Gece modu invert'i de
            // canvas'ı değiştirmez — kırpma render zincirini etkilemez.
            const crop = this.#activeCrop();
            let shownHeight = Math.floor(viewport.height);
            if (crop) {
                const dispW = Math.floor(viewport.width);
                const offL = Math.round(dispW * crop.left);
                const offR = Math.round(dispW * crop.right);
                const offT = Math.round(shownHeight * crop.top);
                const offB = Math.round(shownHeight * crop.bottom);
                const frame = document.createElement('div');
                frame.className = 'pdf-crop-frame';
                frame.style.cssText = `position: relative; overflow: hidden; flex: none; margin: 0 auto; width: ${Math.max(1, dispW - offL - offR)}px; height: ${Math.max(1, shownHeight - offT - offB)}px;`;
                wrapper.style.position = 'absolute';
                wrapper.style.left = `${-offL}px`;
                wrapper.style.top = `${-offT}px`;
                wrapper.style.margin = '0';
                frame.appendChild(wrapper);
                shownHeight = Math.max(1, shownHeight - offT - offB);
                container.appendChild(frame);
            } else {
                wrapper.style.margin = '0 auto';
                container.appendChild(wrapper);
            }
            container.style.cssText = `height: ${shownHeight}px; width: 100%; display: flex; justify-content: safe center; align-items: flex-start; position: relative; overflow: visible;`;
            container.dataset.baseHeight = shownHeight / this.#zoom;
            wrapper.appendChild(canvas);

            // Render page at true zoom scale (sharp, no CSS transform)
            await page.render({
                canvasContext: ctx,
                viewport: viewport,
                transform: [canvas.width / viewport.width, 0, 0, canvas.height / viewport.height, 0, 0]
            }).promise;

            // Add text layer at same scale as canvas
            await this.#renderTextLayer(page, viewport, wrapper, pageNum).catch(err => {
                console.warn(`[PDF] Text layer failed for page ${pageNum}:`, err.message);
            });

            // Add annotation layer (linkler ve formlar)
            await this.#renderAnnotationLayer(page, viewport, wrapper, pageNum).catch(err => {
                console.warn(`[PDF] Annotation layer failed for page ${pageNum}:`, err.message);
            });

            // Re-apply stored user highlights
            this.#applyStoredHighlights(pageNum);
            this.#applySearchHighlightsToPage(pageNum); // R6

            page.cleanup();

            // Kitap açılırken ilk/aktif sayfa seçilmiş sayılır; OCR yalnızca o sayfa için başlar
            if (pageNum === this.#currentPage) setTimeout(() => this.#autoOcrForPage(pageNum), 0);
        } catch (err) {
            console.error('Error rendering page', pageNum, err);
            const errEl = document.createElement('div');
            errEl.style.cssText = 'color: red; padding: 20px;';
            errEl.textContent = `Sayfa ${pageNum} yüklenemedi`;
            container.replaceChildren(errEl);
        }
    }

    // PDF link/form katmanı - harici linkler güvenli açılır, sayfa içi linkler gezinir
    async #renderAnnotationLayer(page, viewport, container, pageNum) {
        if (!window.pdfjsLib.AnnotationLayer) return;

        // #11: annotation içermeyen sayfalarda (taranmış PDF'ler) katman kurma
        const annotations = await page.getAnnotations({ intent: 'display' });
        if (!annotations.length) return;

        const div = document.createElement('div');
        div.className = 'annotationLayer';
        // Katman boyutu pdf.js'in satır içi calc'i ile çözülür (setLayerDimensions:
        // round(down, var(--total-scale-factor) * pageWidth px, var(--scale-round-*))).
        // Bu değişkenler standart izleyicide ortak atadan miras alınır; uygulamanın
        // textLayer'ı div başına alır (R5) — annotation katmanı da aynı şekilde
        // almalı: var() tanımsızsa calc geçersiz → katman 0×0 → section'ların %
        // boyutları ve anchor'lar 0 kalır → linkler tıklanamaz (smoke13/14 +
        // diagnostik kanıtladı). scaleFactor hesabı #renderTextLayer ile aynı.
        const annCanvas = container.querySelector('canvas');
        const annDisplayedWidth = annCanvas ? (annCanvas.clientWidth || annCanvas.getBoundingClientRect().width) : viewport.width;
        const annPageWidth = viewport.width / viewport.scale;
        div.style.setProperty('--total-scale-factor', String(annDisplayedWidth / annPageWidth));
        div.style.setProperty('--scale-round-x', '1px');
        div.style.setProperty('--scale-round-y', '1px');
        // Açık sayfa boyutu (textLayer ile aynı kalıp — R5): calc çözülmeden önceki
        // taban boyut; pdf.js render sırasında calc ile ezer (tutarlılık için birlikte).
        div.style.width = `${viewport.width}px`;
        div.style.height = `${viewport.height}px`;
        container.appendChild(div);

        // LinkService sözleşmesi shared modülde (pdf-link-service.js): pdf.js
        // AnnotationLayer'ın Çağırdığı TÜM metodlar sağlanır. Öncesinde eksik metodlar
        // (getDestinationHash/addLinkAttributes/getAnchorUrl/executeNamedAction) yüzünden
        // katman linkli PDF'lerde sessizce ölüyordu — bkz. shared modül başlığı.
        const linkService = window.SharedPdfLinkService.createPdfLinkService({
            pageIndex: (ref) => this.#pdf.getPageIndex(ref),
            goToPage: (n) => this.goToPage(n),
            getCurrentPage: () => this.#currentPage,
            getTotalPages: () => this.#pdf?.numPages || 0,
            openExternalUrl: (url) => window.electronAPI?.openExternal?.(url),
        });

        const layer = new window.pdfjsLib.AnnotationLayer({
            div,
            page,
            viewport,
            linkService,
            // R2 round-trip: form değerleri doc.annotationStorage'da tutulur,
            // her render'da yeni storage oluşturulursa yazılan değerler kaybolur
            annotationStorage: this.#pdf?.annotationStorage
        });

        await layer.render({
            annotations,
            linkService,
            renderForms: true
        });

        this.#annotationLayers.set(pageNum, layer);
    }

    async #renderTextLayer(page, viewport, container, pageNum) {
        try {
            // Use PDF.js's TextLayer class for proper text rendering
            const textContent = await page.getTextContent({
                includeMarkedContent: true
            });

            // Create text layer container (bu div'e OCR kelimeleri de yazılır — her zaman gerekli)
            const textLayerDiv = document.createElement('div');
            textLayerDiv.className = 'textLayer';
            // R5: metin katmanına açık sayfa boyutu (DPR render'da ölçek uyuşmazlığını önler)
            textLayerDiv.style.width = `${viewport.width}px`;
            textLayerDiv.style.height = `${viewport.height}px`;
            // Döndürülmüş sayfada (90°/270°) pdf.js span'lere --rotate yazar; katmanın
            // kendisi de dönmezse metin düz yerleşir ve seçim düz kalır. Katmanı döndüren
            // CSS kuralı data-main-rotation'ı okur (style.css).
            textLayerDiv.setAttribute('data-main-rotation', String(viewport.rotation || 0));
            container.appendChild(textLayerDiv);

            this.#ocrViewports.set(pageNum, { width: viewport.width, height: viewport.height });
            // Taranmış sayfayı işaretle; seçildiğinde yalnızca bu sayfa için OCR istenecek
            const scanned = !!(window.BookOcr?.needsOcr?.(textContent.items));
            if (scanned) this.#ocrScannedPages.add(pageNum);
            const cachedOverlayPlan = window.SharedOcrPageState?.planCachedOverlay?.({
                scanned, hasManager: !!this.#ocr, hasBookId: !!this.#bookId,
            }) ?? (scanned && this.#ocr && this.#bookId ? 'apply' : 'skip');

            // #11: metin içermeyen (taranmış) sayfalarda pdf.js TextLayer render'ı atla;
            // pahalı render + rAF yerine yalnızca önbellekteki OCR katmanı uygulanır.
            if (!textContent.items.length) {
                if (cachedOverlayPlan === 'apply') {
                    await this.#applyCachedOcr(pageNum, textLayerDiv, { width: viewport.width, height: viewport.height });
                }
                return;
            }

            // Wait for canvas to be laid out (rAF gelmezse zaman aşımı devralır)
            await waitNextFrame();

            // Calculate scale factor to match canvas displayed size
            const canvas = container.querySelector('canvas');
            const displayedWidth = canvas ? (canvas.clientWidth || canvas.getBoundingClientRect().width) : viewport.width;
            const pageWidth = viewport.width / viewport.scale;
            const scaleFactor = displayedWidth / pageWidth;

            // Set CSS variables for TextLayer scaling
            textLayerDiv.style.setProperty('--total-scale-factor', scaleFactor);
            textLayerDiv.style.setProperty('--scale-round-x', '1px');
            textLayerDiv.style.setProperty('--scale-round-y', '1px');

            const textLayer = new window.pdfjsLib.TextLayer({
                textContentSource: textContent,
                container: textLayerDiv,
                viewport: viewport
            });

            await textLayer.render();

            // Make text transparent (canvas shows the text, text layer is for selection)
            const spans = textLayerDiv.querySelectorAll('span');
            spans.forEach(span => {
                span.style.color = 'transparent';
            });

            if (cachedOverlayPlan === 'apply') {
                await this.#applyCachedOcr(pageNum, textLayerDiv, { width: viewport.width, height: viewport.height });
            }
        } catch (err) {
            console.warn('Text layer rendering failed:', err);
        }
    }

    // Önbellekteki OCR sonucunu katmana uygular; motor çağrılmaz.
    async #applyCachedOcr(pageNum, textLayerDiv, viewportSize) {
        const api = window.BookOcr;
        const ov = window.BookOcrOverlay;
        if (!api || !ov || !this.#ocr || !this.#bookId) return;
        const cached = await this.#ocr.getCached(this.#ocrBookId(), pageNum);
        if (!(window.SharedOcrPageState?.hasOcrWords?.(cached) ?? !!cached?.words?.length)) return;
        ov.clearOcrOverlay(textLayerDiv);
        ov.renderOcrOverlay(textLayerDiv, cached.words,
            { width: cached.width, height: cached.height }, viewportSize, api.bboxToViewport);
        this.#applyStoredHighlights(pageNum);
        this.#applySearchHighlightsToPage(pageNum);
    }

    // Yalnızca istenen tek sayfayı tanır; belgenin tamamını işlemez.
    async recognizePage(pageNum) {
        const api = window.BookOcr;
        const ov = window.BookOcrOverlay;
        if (!api || !ov || !this.#ocr || !this.#bookId) return false;
        const container = this.#container.querySelector(`.pdf-page-container[data-page="${pageNum}"]`);
        const textLayerDiv = container?.querySelector('.textLayer');
        const canvas = container?.querySelector('canvas');
        if (!textLayerDiv || !canvas?.width || !canvas.height) return false;

        const result = await this.#ocr.enqueue({
            bookId: this.#ocrBookId(),
            page: pageNum,
            image: canvas.toDataURL('image/png'),
            width: canvas.width,
            height: canvas.height,
        });
        if (!(window.SharedOcrPageState?.hasOcrWords?.(result) ?? !!result?.words?.length)) return false; // iptal edildi

        const current = this.#container.querySelector(`.pdf-page-container[data-page="${pageNum}"] .textLayer`);
        if (!current) return false; // sayfa bu arada yeniden render edildi
        const viewportSize = this.#ocrViewports.get(pageNum) || { width: canvas.width, height: canvas.height };
        ov.clearOcrOverlay(current);
        ov.renderOcrOverlay(current, result.words,
            { width: result.width, height: result.height }, viewportSize, api.bboxToViewport);
        this.#applyStoredHighlights(pageNum);
        this.#applySearchHighlightsToPage(pageNum);
        return true;
    }

    // Seçilen tek sayfa için otomatik OCR; zaten tanınan sayfayı tekrar işlemez.
    #autoOcrForPage(pageNum) {
        // Karar SharedOcrPageState'te (saf); tetik işaretinin takibi burada kalır.
        const plan = window.SharedOcrPageState?.planAutoOcr?.({
            hasManager: !!this.#ocr,
            hasBookId: !!this.#bookId,
            isScanned: this.#ocrScannedPages.has(pageNum),
            alreadyTriggered: this.#ocrTriggeredPages.has(pageNum),
        }) ?? (!this.#ocr || !this.#bookId
            ? 'skip-unavailable'
            : !this.#ocrScannedPages.has(pageNum)
                ? 'skip-not-scanned'
                : this.#ocrTriggeredPages.has(pageNum) ? 'skip-already-triggered' : 'run');
        if (plan !== 'run') return;
        this.#ocrTriggeredPages.add(pageNum);
        this.recognizePage(pageNum).catch(err => {
            console.warn('[OCR] Sayfa tanınamadı:', err?.message || err);
            this.#ocrTriggeredPages.delete(pageNum); // sonraki seçimde yeniden dene
        });
    }

    // Araç çubuğundaki "Bu sayfayı OCR ile tanı" düğmesi burayı çağırır.
    recognizeCurrentPage() { return this.recognizePage(this.#currentPage); }

    // Toplu OCR için sayfanın görüntüsünü üretir. Sayfa henüz çizilmemişse (uzun belgede
    // yalnızca görünen sayfalar DOM'da) sayfa istenen ölçekte ayrıca çizilir.
    async #ocrPageImage(pageNum) {
        const container = this.#container.querySelector(`.pdf-page-container[data-page="${pageNum}"]`);
        const canvas = container?.querySelector('canvas');
        if (canvas?.width && canvas?.height) {
            return { image: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height };
        }
        if (!this.#pdf) return null;
        const page = await this.#pdf.getPage(pageNum);
        const viewport = page.getViewport({ scale: this.#zoom, rotation: this.#rotation });
        const off = document.createElement('canvas');
        off.width = Math.max(1, Math.ceil(viewport.width));
        off.height = Math.max(1, Math.ceil(viewport.height));
        const ctx = off.getContext('2d');
        if (!ctx) return null;
        await page.render({ canvasContext: ctx, viewport }).promise;
        page.cleanup();
        return { image: off.toDataURL('image/png'), width: off.width, height: off.height };
    }

    // Toplu OCR: verilen sayfaları sırayla tanır (kuyruk, önbellek ve iptal OcrManager'da).
    // onProgress: ({ done, total, page, status }) => void; bitince sonuç nesnesi döner.
    async recognizePages(pages, { onProgress = () => {}, range = 'all' } = {}) {
        const api = window.BookOcr;
        const batchApi = window.BookOcrBatch;
        if (!api || !batchApi?.runBatchOcr || !this.#ocr || !this.#bookId) return null;
        if (this.#ocrBatch) return { busy: true, ...this.#ocrBatch };

        const total = Math.max(1, this.#totalPages || 0);
        const list = Array.isArray(pages)
            ? pages
            : batchApi.normalizeRange(range, total, this.#ocrScannedPages);
        if (!list.length) return { total: 0, done: 0, processed: 0, skipped: 0, failed: 0, cancelled: false };

        const signal = { aborted: false };
        this.#ocrBatch = { signal, total: list.length, done: 0 };
        try {
            const out = await batchApi.runBatchOcr({
                manager: this.#ocr,
                bookId: this.#ocrBookId(),
                pages: list,
                getPageImage: (page) => this.#ocrPageImage(page),
                onProgress: (info) => {
                    if (this.#ocrBatch) this.#ocrBatch.done = info.done;
                    onProgress(info);
                },
                signal,
                onPageDone: (page, result) => this.#applyOcrResultToPage(page, result),
            });
            return out;
        } finally {
            this.#ocrBatch = null;
        }
    }

    // Tanınan sonucu o sayfanın metin katmanına uygular (sayfa DOM'da değilse atlanır;
    // sonuç önbellekte olduğu için sayfa çizilince otomatik gelir).
    #applyOcrResultToPage(pageNum, result) {
        const api = window.BookOcr;
        const ov = window.BookOcrOverlay;
        if (!api || !ov || !(window.SharedOcrPageState?.hasOcrWords?.(result) ?? !!result?.words?.length)) return;
        const textLayerDiv = this.#container
            .querySelector(`.pdf-page-container[data-page="${pageNum}"] .textLayer`);
        if (!textLayerDiv) return;
        const viewportSize = this.#ocrViewports.get(pageNum)
            || { width: result.width, height: result.height };
        ov.clearOcrOverlay(textLayerDiv);
        ov.renderOcrOverlay(textLayerDiv, result.words,
            { width: result.width, height: result.height }, viewportSize, api.bboxToViewport);
        this.#applyStoredHighlights(pageNum);
        this.#applySearchHighlightsToPage(pageNum);
    }

    // Süren toplu OCR'ı iptal eder (kitap kapanışı, dil değişimi, kullanıcı düğmesi).
    cancelOcrBatch() {
        const running = this.#ocrBatch;
        if (running) running.signal.aborted = true;
        this.#ocr?.cancelBook(this.#ocrBookId());
        return !!running;
    }

    getOcrBatchState() {
        return this.#ocrBatch ? { ...this.#ocrBatch, signal: undefined } : null;
    }

    // Kitap kapatıldığında otomatik OCR işaretlerini temizler
    resetOcrPages() {
        this.#ocrScannedPages.clear();
        this.#ocrTriggeredPages.clear();
    }

    // Scroll to a page container (shared by goToPage and zoom restore)
    #scrollToPage(pageNum, behavior = 'smooth') {
        const pageContainer = this.#container.querySelector(`.pdf-page-container[data-page="${pageNum}"]`);
        if (!pageContainer) return;
        const align = pageNum === 1 ? 'start' : 'center';
        pageContainer.scrollIntoView({ behavior, block: align });
    }

    goToPage(pageNum) {
        if (pageNum < 1) pageNum = 1;
        if (pageNum > this.#totalPages) pageNum = this.#totalPages;

        this.#scrollToPage(pageNum, 'smooth');
        this.#currentPage = pageNum;
        this.#updateThumbActive();
        if (this.#onPositionChange) {
            this.#onPositionChange({ page: this.#currentPage, totalPages: this.#totalPages });
        }
        this.#autoOcrForPage(pageNum);

        // Çizim katmanı: sayfa değiştiğinde yeniden çiz
        if (window.DrawingController) {
            // bookId'yi #onPositionChange callback üzerinden almayı dene; yoksa null
            window.DrawingController.onPageChange?.(pageNum, null, 'pdf');
        }
    }

    // #13 derin bağlantı: hedef vurgunun sayfasına gider, vurguyu kaydırıp kısa süre yanıp söndürür.
    focusHighlight(groupId) {
        const h = this.#highlights.find(item => item.groupId === groupId);
        if (!h) return false;
        // Zaten o sayfadayız: goToPage sayfayı yeniden ortalardı (ikinci kaydırma).
        // Span'ı ortaya almak yeter; sayfa değişmiyorsa konum/OCR tazelemesi de gerekmez.
        if (h.page !== this.#currentPage) this.goToPage(h.page);
        // Sayfa render'ı async: span'lar hazırolana kadar sınırlı sayıda dener.
        const flash = () => {
            const spans = this.#container.querySelectorAll(`.user-highlight[data-group="${groupId}"]`);
            if (!spans.length) return false;
            spans.forEach(s => {
                s.classList.add('flash');
                s.scrollIntoView({ block: 'center', behavior: 'smooth' });
            });
            setTimeout(() => spans.forEach(s => s.classList.remove('flash')), 2600);
            return true;
        };
        let tries = 0;
        const attempt = () => {
            if (flash() || ++tries > 20) return;
            setTimeout(attempt, 150);
        };
        setTimeout(attempt, 300);
        return true;
    }

    // Sağ tık: vurgu menüsünü imleç konumunda açar (BookReaderApp bağlam menüsünden).
    showHighlightMenuAt(groupId, x, y) {
        const h = this.#highlights.find(item => item.groupId === groupId);
        if (!h) return false;
        const span = this.#container?.querySelector(`.user-highlight[data-group="${groupId}"]`);
        this.#showHighlightMenu(h, h.page, { target: span, clientX: x, clientY: y });
        return true;
    }

    // Sayfa minyatürleri panelini aç/kapat (araç çubuğu düğmesi)
    toggleThumbs() {
        const panel = document.getElementById('pdf-thumbs');
        if (!panel) return;
        const show = panel.classList.contains('hidden');
        panel.classList.toggle('hidden', !show);
        if (show) this.#renderThumbs();
        else {
            this.#updateThumbActive();
            this.#updateThumbHighlights();
        }
    }

    // Minyatürleri oluşturur: tüm sayfa düğmeleri hemen eklenir (ucuz DOM),
    // canvas'lar yalnızca panele görünür girince IntersectionObserver ile çizilir (#11).
    async #renderThumbs() {
        const panel = document.getElementById('pdf-thumbs');
        if (!panel || !this.#pdf || this._thumbsRendered) return;
        this._thumbsRendered = true;
        this.#thumbObserver?.disconnect();
        this.#thumbObserver = null;
        panel.replaceChildren();
        const frag = document.createDocumentFragment();
        for (let i = 1; i <= this.#totalPages; i++) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'pdf-thumb';
            btn.dataset.page = String(i);
            btn.setAttribute('aria-label', `Sayfa ${i}`);
            const label = document.createElement('span');
            label.className = 'pdf-thumb-label';
            label.textContent = String(i);
            btn.appendChild(label);
            btn.addEventListener('click', () => this.goToPage(i));
            frag.appendChild(btn);
        }
        panel.appendChild(frag);
        this.#updateThumbActive();
        this.#updateThumbHighlights();

        // İlk minyatürleri hemen çiz (küçük belgelerde tümü, büyük belgede ilk 12);
        // kalanlar IntersectionObserver ile görünürken çizilir. Böylece panel açılınca
        // kullanıcı boş kutucuklar görmez, 770 sayfalık belgede de 770 canvas çizilmez.
        const thumbs = [...panel.querySelectorAll('.pdf-thumb')];
        for (const btn of thumbs.slice(0, 12)) {
            this.#renderOneThumb(btn).catch(() => { /* etiket kalır */ });
        }

        if (!('IntersectionObserver' in window)) {
            // Fallback: eski davranış — kalanlarını sırayla çiz
            for (const btn of thumbs.slice(12)) await this.#renderOneThumb(btn);
            return;
        }
        const io = new IntersectionObserver((entries) => {
            for (const en of entries) {
                if (!en.isIntersecting) continue;
                const btn = en.target;
                io.unobserve(btn);
                this.#renderOneThumb(btn).catch(() => { /* minyatür çizilemedi, etiket kalır */ });
            }
        }, { root: panel, rootMargin: '400px 0px' });
        this.#thumbObserver = io;
        thumbs.forEach(btn => io.observe(btn));
    }

    // Tek bir minyatürün canvas'ını çizer (IntersectionObserver veya fallback tarafından çağrılır)
    async #renderOneThumb(btn) {
        const i = parseInt(btn?.dataset?.page, 10);
        if (!i || !this.#pdf || btn.querySelector('canvas')) return;
        try {
            const page = await this.#pdf.getPage(i);
            const base = page.getViewport({ scale: 1, rotation: this.#rotation });
            const scale = 96 / Math.max(1, base.width);
            const tvp = page.getViewport({ scale, rotation: this.#rotation });
            const canvas = document.createElement('canvas');
            canvas.className = 'pdf-thumb-canvas';
            canvas.width = Math.max(1, Math.floor(tvp.width));
            canvas.height = Math.max(1, Math.floor(tvp.height));
            btn.prepend(canvas);
            await page.render({ canvasContext: canvas.getContext('2d'), viewport: tvp }).promise;
            page.cleanup();
        } catch (e) { /* minyatür çizilemedi, etiket kalır */ }
    }

    // Aktif sayfadaki minyatürü işaretle
    #updateThumbActive() {
        const panel = document.getElementById('pdf-thumbs');
        if (!panel || panel.classList.contains('hidden')) return;
        panel.querySelectorAll('.pdf-thumb').forEach(el => {
            el.classList.toggle('active', parseInt(el.dataset.page, 10) === this.#currentPage);
        });
    }

    // Vurgu haritası: minyatürlerde hangi sayfalarda kaç vurgu var rozetlenir.
    // Renk ilk vurgunun renginden alınır (--hl), sayı data-count'tadır.
    #updateThumbHighlights() {
        const panel = document.getElementById('pdf-thumbs');
        if (!panel) return;
        const map = window.SharedHighlightMap
            ? window.SharedHighlightMap.buildPageMap(this.#highlights)
            : new Map();
        panel.querySelectorAll('.pdf-thumb').forEach(el => {
            const page = parseInt(el.dataset.page, 10);
            const entry = map.get(page);
            el.classList.toggle('has-highlight', !!entry);
            if (entry) {
                el.dataset.count = String(entry.count);
                if (entry.color) el.style.setProperty('--hl', entry.color);
                else el.style.removeProperty('--hl');
                el.title = `Sayfa ${page} — ${entry.count} vurgu`;
            } else {
                delete el.dataset.count;
                el.style.removeProperty('--hl');
                el.title = '';
            }
        });
    }

    /**
     * Scroll to a specific search result on a page
     * @param {number} pageNum - Page number
     * @param {string} searchText - Text to find and scroll to
     * @public
     */
    scrollToSearchResult(pageNum, searchText, occurrence = 0) {
        SharedSearchScroll.scrollToSearchResult({
            container: this.#container,
            goToPage: (page) => this.goToPage(page),
        }, pageNum, searchText, occurrence);
    }

    nextPage() {
        this.goToPage(this.#currentPage + 1);
    }

    prevPage() {
        this.goToPage(this.#currentPage - 1);
    }

    zoomIn() {
        this.#fitMode = null; // elle zoom: sığdırma kipi artık geçerli değil
        this.#zoom = SharedPdfView.clampZoom(this.#zoom * 1.2);
        this.#requestZoomRender();
        this.#updateZoomDisplay();
    }

    zoomOut() {
        this.#fitMode = null;
        this.#zoom = SharedPdfView.clampZoom(this.#zoom / 1.2);
        this.#requestZoomRender();
        this.#updateZoomDisplay();
    }

    fitToWidth() {
        if (!this.#pdf || !this.#container) return;
        this.#fitMode = 'width';

        const containerWidth = this.#container.clientWidth - 40;
        // Aktif sayfayı ölç: karma boyutlu PDF'te ilk sayfa ölçeği yatay sayfayı taşımaz.
        this.#pdf.getPage(this.#currentPage || 1).then(page => {
            // Döndürmede genişlik ile yükseklik yer değiştirir: viewport rotasyonsuz
            // alınırsa 90°/270°'de sayfa yanlış ölçeklenir.
            const viewport = page.getViewport({ scale: 1.0, rotation: this.#rotation });
            // Kırpma açıkken esas GÖRÜNÜR pencere genişliğidir (zoom tam sayfa
            // ölçeğinde kalır; kırpma view-onlydir — bkz. #renderPage).
            const crop = this.#activeCrop();
            const shownWidth = crop ? viewport.width * (1 - crop.left - crop.right) : viewport.width;
            this.#zoom = SharedPdfView.clampZoom((containerWidth / shownWidth) * 0.95);
            this.#requestZoomRender();
            this.#updateZoomDisplay();
        });
    }

    // Tüm sayfa (genişlik + yükseklik) görünüme sığdırılır; zoom 0.5x-3x aralığına kırpılır.
    fitToPage() {
        if (!this.#pdf || !this.#container) return;
        this.#fitMode = 'page';
        const containerWidth = this.#container.clientWidth - 40;
        const containerHeight = this.#container.clientHeight - 40;
        this.#pdf.getPage(this.#currentPage || 1).then(page => {
            const viewport = page.getViewport({ scale: 1.0, rotation: this.#rotation });
            const crop = this.#activeCrop();
            const shownWidth = crop ? viewport.width * (1 - crop.left - crop.right) : viewport.width;
            const shownHeight = crop ? viewport.height * (1 - crop.top - crop.bottom) : viewport.height;
            const scale = Math.min(containerWidth / shownWidth, containerHeight / shownHeight) * 0.95;
            this.#zoom = SharedPdfView.clampZoom(scale);
            this.#requestZoomRender();
            this.#updateZoomDisplay();
        });
    }

    resetZoom() {
        this.#fitMode = null;
        this.#zoom = 1.0;
        this.#requestZoomRender();
        this.#updateZoomDisplay();
    }

    // --- Taranmış PDF kenar kırpma ---
    // Kitap başına tek kırpma (pdf-zoom kalıcılık deseni): SAYFA uzayında
    // saklanır, rotasyona göre #activeCrop() dönüştürür. Algılama muhafazakârdır:
    // belirsiz arkaplan/içerik korumalarında kırpma YAPILMAZ (yanlış kırpma =
    // içerik kaybı). Ayrıntı + kanıt: shared/pdf-crop.js, test/pdf-crop.test.js.

    // Aktif kırpmanın görüntü rotasyonuna dönüştürülmüş hâli (sayfa uzayı → ekran).
    #activeCrop() {
        if (!this.#crop) return null;
        return SharedPdfCrop.rotateCrop(this.#crop, this.#rotation || 0);
    }

    async toggleCrop() {
        if (!this.#pdf) return;
        if (this.#crop) {
            this.#crop = null;
            if (this.#bookId) Storage.set(`pdf-crop-${this.#bookId}`, '');
            this.#rerenderAfterCropChange();
            window.showToast?.('success', 'Kenar kırpma kapatıldı.');
            return;
        }
        if (this.#cropDetecting) return; // çift tıklamada yinelenen tarama
        this.#cropDetecting = true;
        try {
            const crop = await this.#detectBookCrop();
            if (!crop) {
                window.showToast?.('warning', 'Kırpılabilir kenar bulunamadı — sayfa içerikle dolu veya arkaplan belirsiz olabilir.');
                return;
            }
            this.#crop = crop;
            if (this.#bookId) Storage.set(`pdf-crop-${this.#bookId}`, SharedPdfCrop.formatCrop(crop));
            this.#rerenderAfterCropChange();
            window.showToast?.('success', 'Kenarlar kırpıldı — ayar bu kitap için kaydedildi.');
        } finally {
            this.#cropDetecting = false;
        }
    }

    // Kırpma değişimi: sığdırma kipi varsa yeni görünür boyuta yeniden sığdır,
    // yoksa mevcut zoom ile yeniden çiz (döndürme deseniyle aynı: #rerenderAfterRotate).
    #rerenderAfterCropChange() {
        if (this.#fitMode === 'width') this.fitToWidth();
        else if (this.#fitMode === 'page') this.fitToPage();
        else this.#rerenderAllPages();
    }

    // Örnek sayfalardan kitap kırpması: 5 örnek (baş/çeyrek/yarı/çeyrek/son),
    // taraf başına medyan. Render daima SAYFA uzayında (rotasyon 0) — kırpma
    // sayfa uzayında saklandığı için kitap rotasyonundan bağımsız sonuç verir.
    async #detectBookCrop() {
        const total = this.#totalPages;
        if (!total) return null;
        const token = this.#loadToken;
        const samples = [...new Set([1, Math.ceil(total * 0.25), Math.ceil(total * 0.5), Math.ceil(total * 0.75), total])]
            .filter((n) => n >= 1 && n <= total)
            .sort((a, b) => a - b);
        const pageCrops = [];
        for (const n of samples) {
            if (token !== this.#loadToken) return null; // kitap değişti: iptal
            try {
                const page = await this.#pdf.getPage(n);
                if (token !== this.#loadToken) { page.cleanup(); return null; }
                const vp = page.getViewport({ scale: SharedPdfCrop.DETECT_SCALE, rotation: 0 });
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.floor(vp.width));
                canvas.height = Math.max(1, Math.floor(vp.height));
                const ctx = canvas.getContext('2d');
                // Sayfa arkaplanı içerik akışında çizilmemiş olabilir (şeffaf) →
                // beyaz kağıt varsayımıyla önyulama: şeffaf siyah, koyu zemin
                // sanılıp yanlış algılanmasın.
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                await page.render({ canvasContext: ctx, viewport: vp }).promise;
                if (token !== this.#loadToken) { page.cleanup(); return null; }
                const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
                pageCrops.push(SharedPdfCrop.computePageCrop(rgba, canvas.width, canvas.height));
                page.cleanup();
            } catch (err) {
                pageCrops.push(null); // bozuk sayfa: medyan hesabına null olarak katılır
            }
        }
        return SharedPdfCrop.computeBookCrop(pageCrops);
    }

    // Debounce zoom renders - only one render after user stops clicking
    #requestZoomRender() {
        clearTimeout(this._zoomRenderTimeout);
        this._zoomRenderTimeout = setTimeout(() => {
            this.#rerenderAllPages();
        }, 120);
    }

    // Zoom via CSS transform only - no re-render, no page jump, smooth
    #updateZoomDisplay() {
        const zoomLevelEl = document.getElementById('zoom-level-display');
        if (zoomLevelEl) {
            zoomLevelEl.textContent = `${Math.round(this.#zoom * 100)}%`;
        }
        // Zoomu açık kitaba göre sakla; kitap yeniden açılınca aynı ölçekle başlar.
        if (this.#bookId) Storage.set(`pdf-zoom-${this.#bookId}`, String(this.#zoom));
    }

    // Fast zoom render: update all page heights cheaply, only re-render VISIBLE pages.
    // Off-screen pages are re-rendered on demand by #renderVisiblePages on scroll.
    async #rerenderAllPages() {
        if (!this.#pdf) return;
        if (this._rerendering) {
            this._zoomPending = true; // Y13: son isteği kuyruğa al
            return;
        }
        this._rerendering = true;

        try {
            const activePage = this.#currentPage;
            const containers = Array.from(this.#container.querySelectorAll('.pdf-page-container'));

            // 1) Yeni zoom ölçeğinde sayfa boyutlarını hesapla (gerçek viewport)
            const crop = this.#activeCrop();
            const baseDims = [];
            for (const container of containers) {
                const pageNum = parseInt(container.dataset.page);
                const page = await this.#pdf.getPage(pageNum);
                const vp = page.getViewport({ scale: this.#zoom, rotation: this.#rotation });
                const shownH = crop ? vp.height * (1 - crop.top - crop.bottom) : vp.height;
                container.style.height = `${shownH}px`;
                container.dataset.baseHeight = shownH / this.#zoom;
                baseDims.push({ container, pageNum });
                page.cleanup();
            }

            // 2) Re-render only pages currently in/near the viewport.
            const containerRect = this.#container.getBoundingClientRect();
            for (const { container, pageNum } of baseDims) {
                const rect = container.getBoundingClientRect();
                const isVisible = rect.top < containerRect.bottom + 600 &&
                                  rect.bottom > containerRect.top - 600;
                // Aktif sayfa, yükseklik değişikliği nedeniyle görünüm dışına taşmış olabilir;
                // yine de çizilmezse sayfa boş kalır (kaydırma tetiklenene kadar).
                if (SharedPagination.shouldRenderPage(isVisible, pageNum, activePage)) {
                    this.#pagesRendered.add(pageNum);
                    await this.#renderPage(pageNum, container);
                } else {
                    // Eski ölçekte çizilmiş canvas'ı bırakma - bulanık görünmesin
                    // Scroll ile #renderVisiblePages gerçek zoom'da çizecek
                    this.#pagesRendered.delete(pageNum);
                    container.innerHTML = '';
                    container.style.height = `${parseFloat(container.dataset.baseHeight || '0') * this.#zoom}px`;
                }
            }

            // 3) Restore view to the same page.
            // rAF'ı BEKLE: aksi halde zoom/fit çağrısı bitmeden kaydırma bastırması
            // kalkmaz ve yeni görünen sayfalar (vurgularla birlikte) çizilmeden kalır.
            // Arka plan sekmesinde rAF gelmezse 100 ms güvenlik zaman aşımı.
            this._suppressScroll = true;
            this.#scrollToPage(activePage, 'instant');
            await Promise.race([
                new Promise(resolve => requestAnimationFrame(resolve)),
                new Promise(resolve => setTimeout(resolve, 100)),
            ]);
            this._suppressScroll = false;
            await this.#renderVisiblePages();
        } catch (err) {
            console.error('[PDF] Yeniden render hatası:', err);
        } finally {
            this._rerendering = false; // Y13: hata olsa da kilit açılır
            if (this._zoomPending) {
                this._zoomPending = false;
                this.#rerenderAllPages(); // bekleyen son isteği işle
            }
        }
    }

    getScale() {
        return this.#zoom;
    }

    getPdfDocument() {
        return this.#pdf;
    }

    toggleNightMode() {
        this.#nightMode = !this.#nightMode;
        this.#container.classList.toggle('pdf-night-mode', this.#nightMode);
        return this.#nightMode;
    }

    async searchText(query, options = {}) {
        if (!query || !this.#pdf) return [];
        return SharedSearchPages.searchPages({
            totalPages: this.#totalPages,
            textCache: this.#textCache,
            logger: console,
            validateFn: (matchedText, q, pageNum, index) => this.#validateMatch(matchedText, q, pageNum, index),
            getPageText: async (pageNum) => {
                const page = await this.#pdf.getPage(pageNum);
                try {
                    const textContent = await page.getTextContent();
                    // Taranmış sayfada pdf.js metni yetersizse önbellekteki OCR metnini kullan
                    let ocrResult = null;
                    if (window.BookOcr?.needsOcr(textContent.items) && this.#ocr && this.#bookId) {
                        ocrResult = await this.#ocr.getCached(this.#ocrBookId(), pageNum);
                    }
                    return window.BookOcr?.effectivePageText
                        ? window.BookOcr.effectivePageText(textContent.items, ocrResult)
                        : textContent.items.map(item => item.str).join(' ');
                } finally {
                    page.cleanup();
                }
            },
        }, query, options);
    }

    /**
     * Validate search match consistency
     * @private
     */
    #validateMatch(matchedText, query, pageNum, matchIndex) {
        const issues = [];
        
        // Check 1: Case-insensitive match
        if (!SharedText.trLower(matchedText).includes(SharedText.trLower(query))) {
            issues.push(`Text mismatch: expected "${query}", got "${matchedText}"`);
        }
        
        // Check 2: Length consistency (allowing for case differences)
        if (Math.abs(matchedText.length - query.length) > 2) {
            issues.push(`Length mismatch: query=${query.length}, matched=${matchedText.length}`);
        }
        
        // Check 3: Character similarity
        const similarity = this.#calculateSimilarity(SharedText.trLower(matchedText), SharedText.trLower(query));
        if (similarity < 0.8) {
            issues.push(`Low similarity: ${(similarity * 100).toFixed(1)}%`);
        }
        
        return {
            valid: issues.length === 0,
            issues: issues,
            similarity: similarity,
            page: pageNum,
            matchIndex: matchIndex
        };
    }

    /**
     * Calculate text similarity (0-1)
     * @private
     */
    #calculateSimilarity(str1, str2) {
        const len = Math.max(str1.length, str2.length);
        if (len === 0) return 1;
        
        let matches = 0;
        for (let i = 0; i < Math.min(str1.length, str2.length); i++) {
            if (str1[i] === str2[i]) matches++;
        }
        
        return matches / len;
    }

    // Vurgu konumlandırma mantığı src/renderer/search-highlight.js içinde (doğrudan test edilir)
    #highlightTextInLayer(textLayer, text, occurrence = 0) {
        return window.SearchHighlight?.highlightOccurrence(textLayer, text, occurrence, {
            document,
            NodeFilter,
        }) || 0;
    }

    // R6: aktif aramayı sakla; sonradan render edilen sayfalara da uygula
    #applySearchHighlightsToPage(pageNum) {
        const result = this.#activeSearch?.results?.find(r => r.page === pageNum);
        if (!result) return;
        const container = this.#container.querySelector(`.pdf-page-container[data-page="${pageNum}"]`);
        const textLayer = container?.querySelector('.textLayer');
        if (!textLayer) return;
        result.matches.forEach((match, idx) => {
            const text = typeof match.text === 'string' ? match.text
                : (match.text && match.text.text ? match.text.text : String(match.text));
            if (!text || !text.trim()) return;
            let count = this.#highlightTextInLayer(textLayer, text, idx);
            if (count === 0) {
                text.split(/\s+/).filter(w => w.length > 1).forEach(w => this.#highlightTextInLayer(textLayer, w, idx));
            }
        });
    }

    highlightSearchResults(results, query) {
        this.#activeSearch = window.SharedSearchState?.activeSearch?.(results)
            ?? (results && results.length ? { results } : null); // R6
        console.log(`[PDFViewer] Highlighting ${results.length} pages for query: "${query}"`);
        
        // Clear previous highlights (restore text instead of deleting it)
        const containers = this.#container.querySelectorAll('.pdf-page-container');
        containers.forEach(container => {
            const highlights = container.querySelectorAll('.search-highlight');
            highlights.forEach(highlight => {
                const parent = highlight.parentNode;
                if (parent) {
                    parent.replaceChild(document.createTextNode(highlightTextContent(highlight)), highlight);
                    parent.normalize();
                }
            });
        });
        
        if (!results || results.length === 0) {
            console.warn('[PDFViewer] No results to highlight');
            return;
        }
        
        let totalHighlighted = 0;
        
        // Add new highlights
        results.forEach(result => {
            const container = this.#container.querySelector(`.pdf-page-container[data-page="${result.page}"]`);
            if (!container) {
                console.warn(`[PDFViewer] Page ${result.page} container not found`);
                return;
            }
            
            const textLayer = container.querySelector('.textLayer');
            if (!textLayer) {
                console.warn(`[PDFViewer] textLayer not found on page ${result.page}`);
                return;
            }
            
            result.matches.forEach((match, matchIdx) => {
                // Handle match object structure - match.text might contain validation object
                const searchText = typeof match.text === 'string' ? match.text : 
                                  (match.text && match.text.text ? match.text.text : String(match.text));
                
                if (!searchText || searchText.trim() === '') {
                    console.warn(`[PDFViewer] Empty match text on page ${result.page}, match ${matchIdx}`);
                    return;
                }
                
                // Her eşleşme kendi tekrar sırasına göre vurgulanır (matchIdx)
                let count = this.#highlightTextInLayer(textLayer, searchText, matchIdx);

                // Fallback: çok span'lı eşleşmelerde kelimeleri ayrı ayrı vurgula
                if (count === 0) {
                    const words = searchText.split(/\s+/).filter(w => w.length > 1);
                    for (const word of words) {
                        count += this.#highlightTextInLayer(textLayer, word, matchIdx);
                    }
                }
                
                if (count === 0) {
                    console.warn(`[PDFViewer] Could not find "${searchText}" in textLayer on page ${result.page}`);
                } else {
                    totalHighlighted += count;
                    console.log(`[PDFViewer] Highlighted match on page ${result.page}: "${searchText}"`);
                }
            });
        });
        
        if (totalHighlighted === 0) console.log(`[PDFViewer] No highlights created`);
    }

    clearSearchHighlights() {
        this.#activeSearch = null; // R6
        const highlights = this.#container.querySelectorAll('.search-highlight');
        highlights.forEach(highlight => {
            const parent = highlight.parentNode;
            if (parent) {
                parent.replaceChild(document.createTextNode(highlightTextContent(highlight)), highlight);
                parent.normalize();
            }
        });
    }

    // Highlight the currently selected text in yellow and persist it
    highlightSelection() {
        const selection = window.getSelection();
        // Arayüz etkileşimi seçimi kaldırmış olabilir; son geçerli Range'i kullan.
        const liveRange = selection && selection.rangeCount > 0 && !selection.isCollapsed
            ? selection.getRangeAt(0)
            : null;
        const range = liveRange || this.#storedSelectionRange;
        if (!range) {
            console.warn('[PDFViewer] No text selected to highlight');
            return;
        }

        const text = range.toString().trim();
        if (!text) return;

        // Find the page container of the selection
        const ancestor = range.commonAncestorContainer;
        const startEl = ancestor.nodeType === Node.ELEMENT_NODE
            ? ancestor
            : ancestor.parentElement;
        const textLayer = startEl?.closest('.textLayer');
        if (!textLayer) {
            console.warn('[PDFViewer] Selection is not inside a text layer');
            return;
        }

        const pageContainer = textLayer.closest('.pdf-page-container');
        const pageNum = parseInt(pageContainer?.dataset.page || '1', 10);

        // Şema v2: seçim aralığını sayfa kompakt modelindeki [start, end) olarak kaydet.
        // extractContents'tan ÖNCE hesaplanmalı (sınırlar sonra bozulur). Geri yüklemede
        // metin eşleşmesine bağımlı kalmadan bu aralık kullanılır.
        const compactRange = SharedHighlightRestore.selectionCompactRange(textLayer, range, document, NodeFilter);

        // Seçimi vurgu span'larına sar (birden fazla satır/span'a yayılabilir)
        try {
            const fragment = range.extractContents();
            const wrappedText = fragment.textContent || '';
            const color = SharedHighlightColors.normalize(this.#activeColor);
            const label = SharedHighlightColors.normalizeLabel(document.getElementById('highlight-label-input')?.value);

            // Wrap every text node in its own highlight span
            const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
            const textNodes = [];
            let node;
            while ((node = walker.nextNode())) {
                if (node.textContent && node.textContent.trim()) {
                    textNodes.push(node);
                }
            }

            // Tüm seçim TEK bir vurgu grubu oluşturur - silerken cümlenin tamamı silinir
            const groupId = `h-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

            textNodes.forEach(tn => {
                const partText = tn.textContent;
                const highlight = document.createElement('span');
                highlight.className = `user-highlight ${SharedHighlightColors.className(color)}`;
                highlight.dataset.group = groupId;
                highlight.dataset.color = color;
                highlight.dataset.text = partText;
                highlight.textContent = partText;

                // #7: klavye/ekran okuyucu erişimi (Enter/Space de aynı eylemi yapar)
                SharedHighlightRestore.makeAccessibleHighlight(
                    highlight,
                    `Vurgu: ${String(partText).slice(0, 80)}`,
                    (e) => this.#handleHighlightClick(groupId, pageNum, e)
                );

                tn.parentNode.replaceChild(highlight, tn);
            });

            range.insertNode(fragment);

            // Tek kayıt: tüm cümle. occurrence: aynı sayfadaki aynı metnin kaçıncı vurgusu
            // (geri yüklemede Nth eşleşmeyi hedeflemek için; aynı metin iki kez vurgulanınca
            // biri silinince diğeri kaymasın).
            const compactNew = SharedText.trLower(wrappedText).replace(/\s+/g, '');
            const occurrence = this.#highlights.filter((h) => h.page === pageNum &&
                SharedText.trLower(String(h.text || '')).replace(/\s+/g, '') === compactNew).length;
            this.#highlights.push({
                page: pageNum, text: wrappedText, groupId, color, label, occurrence,
                ...(compactRange || {}), // şema v2: { start, end } kompakt karakter aralığı
            });
            this.#saveHighlights();
            diagAction('highlight', { page: pageNum, color, chars: wrappedText.length });
            // Yeni vurgu için not düzenleyicisini aç
            openSidebarTab('notes');
            this.#openNoteEditor(groupId, true);
            console.log(`[PDFViewer] Highlighted: "${wrappedText}" on page ${pageNum}`);

            this.#storedSelectionRange = null;
            selection?.removeAllRanges();
        } catch (err) {
            console.warn('[PDFViewer] Could not highlight selection:', err);
        }
    }

    #openNoteEditor(groupId, isNew = false) {
        // Başka bir nota/vurguya geçmeden önce açık taslağı kaydet: yazı sessizce kaybolmaz.
        if (this.#editingNoteGroup !== groupId) this.#saveNoteFromInput();
        this.#editingNoteGroup = groupId;
        const stored = SharedNotes.findByGroup(this.#highlights, groupId) || {};
        // Not listesinden veya sayfadaki vurgudan açıldığında vurguya git: sayfa + kısa
        // yanıp sönme. Sayfa çizimi async olduğu için focusHighlight span'i bekler.
        if (!isNew && stored.page) this.focusHighlight(groupId);
        const input = document.getElementById('note-input');
        if (input) {
            input.value = isNew ? '' : (stored.note || '');
            input.focus();
        }
        const labelInput = document.getElementById('highlight-label-input');
        if (labelInput) labelInput.value = SharedHighlightColors.normalizeLabel(stored.label);
        const color = SharedHighlightColors.normalize(stored.color);
        document.querySelectorAll('.highlight-colors .color-chip').forEach(chip => {
            const active = chip.dataset.color === color;
            chip.classList.toggle('active', active);
            chip.setAttribute('aria-checked', active ? 'true' : 'false');
        });
        this.#activeColor = color;
        this.#renderNotesPanel();
    }

    // Yazılan taslağı gecikmeyle kaydeder; her tuş vuruşunda yazmaz, son yazıyı yazar.
    #scheduleNoteDraftSave() {
        if (this.#noteDraftTimer) clearTimeout(this.#noteDraftTimer);
        this.#noteDraftTimer = setTimeout(() => {
            this.#noteDraftTimer = null;
            this.#saveNoteFromInput({ refresh: false });
        }, NOTE_DRAFT_DEBOUNCE_MS);
    }

    // Açık not düzenleyicisindeki taslağı (not metni, renk, etiket) yazan tek yol. Nota geçiş,
    // renk/etiket seçimi, otomatik kayıt ve kitap kapanışı buradan geçer; değişiklik yoksa dokunmaz.
    #saveNoteFromInput({ refresh = true } = {}) {
        if (this.#noteDraftTimer) {
            clearTimeout(this.#noteDraftTimer);
            this.#noteDraftTimer = null;
        }
        const input = document.getElementById('note-input');
        const groupId = this.#editingNoteGroup;
        if (!groupId || !input) return false;
        const stored = SharedNotes.findByGroup(this.#highlights, groupId);
        if (!stored) return false;
        const color = SharedHighlightColors.normalize(this.#activeColor);
        const label = SharedHighlightColors.normalizeLabel(document.getElementById('highlight-label-input')?.value);
        const unchanged = String(input.value || '').trim() === String(stored.note || '') &&
            color === SharedHighlightColors.normalize(stored.color) &&
            label === SharedHighlightColors.normalizeLabel(stored.label);
        if (unchanged) return false;
        this.#lastNoteEdit = { groupId, note: String(stored.note || '') };
        const highlights = SharedNotes.setNote(this.#highlights, groupId, input.value);
        this.#highlights = highlights.map(item => item.groupId === groupId ? { ...item, color, label } : item);
        this.#saveHighlights();
        // refresh=false (otomatik kayıt, kapanış): sayfa/panel çizilmez ve giriş metnine geri
        // yazılmaz; böylece yazarken imleç ve sondaki boşluk korunur.
        if (refresh) {
            this.#applyStoredHighlights(this.#currentPage);
            this.#renderNotesPanel();
            input.value = SharedNotes.findByGroup(this.#highlights, groupId)?.note || '';
        }
        return true;
    }

    // Kitap/pencere kapanışı gibi DOM'un hemen atılacağı yollar için: yeniden çizmeden kaydeder.
    flushNoteDraft() {
        return this.#saveNoteFromInput({ refresh: false });
    }

    // Son not düzenlemesini geri al (not alanında Ctrl/Cmd+Z). Önceki notu
    // yeniden yazar; taslak bekliyorsa önce vazgeçilir.
    undoNoteEdit() {
        const previous = this.#lastNoteEdit;
        if (!previous) return false;
        if (this.#noteDraftTimer) {
            clearTimeout(this.#noteDraftTimer);
            this.#noteDraftTimer = null;
        }
        this.#lastNoteEdit = null;
        if (!SharedNotes.findByGroup(this.#highlights, previous.groupId)) return false;
        this.#highlights = SharedNotes.setNote(this.#highlights, previous.groupId, previous.note || '');
        this.#saveHighlights();
        this.#renderNotesPanel();
        this.#applyStoredHighlights(this.#currentPage);
        if (this.#editingNoteGroup === previous.groupId) {
            const input = document.getElementById('note-input');
            if (input) input.value = SharedNotes.findByGroup(this.#highlights, previous.groupId)?.note || '';
        }
        this.#setNotesStatus(window.I18n?.t?.('notes.edit.undo.done') || (globalThis.I18n?.t?.('notes.editUndone') ?? 'Not düzenlemesi geri alındı.'));
        return true;
    }

    // EPUB modunda Notlar sekmesini başka bir fonksiyon doldurur (BookReaderApp).
    setNotesOverride(fn) {
        this.#notesOverride = typeof fn === 'function' ? fn : null;
    }

    #renderNotesPanel() {
        const list = document.querySelector('.sidebar .notes-list');
        if (!list) return;
        list.replaceChildren();
        // Sayfada yeri bulunamayan kayıtlar tek kümede toplanır: panel satırı etiket alır.
        const unplaced = new Set();
        for (const ids of this.#unplaced?.values?.() || []) for (const id of ids) unplaced.add(id);
        // Bozuk kayıt karantinadayken kurtarma satırı en üstte durur; çöp bölümü yine çizilir.
        if (this.#highlightsLoadFailed) list.appendChild(this.#quarantineRow());
        // Tüm vurgular listelenir (notu olmayanlar da); boş durum yalnızca hiç vurgu yokken gösterilir.
        // Numaralar tüm listeden türetilir, sonra renk filtresi uygulanır: filtre numarayı değiştirmez.
        const items = SharedNotes.search(
            SharedHighlightColors.filter(SharedNotes.withNumbers(this.#highlights), this.#notesFilter),
            this.#notesSearch
        );
        if (!items.length) {
            const empty = document.createElement('div');
            empty.className = 'note-item';
            empty.textContent = this.#highlights.length
                ? (this.#notesSearch
                    ? (window.I18n?.t?.('notes.search.empty') || (globalThis.I18n?.t?.('notes.noMatch') ?? 'Aramada eşleşen not yok.'))
                    : (globalThis.I18n?.t?.('hl.noneInColor') ?? 'Seçili renkte vurgu yok.'))
                : 'Henüz vurgu yok. PDF\'de metin seçip vurgulayın; not yazmak için vurguya tıklayın.';
            list.appendChild(empty);
        }
        items.forEach(h => {
            const item = document.createElement('div');
            item.className = 'note-item' + (h.groupId === this.#editingNoteGroup ? ' active' : '');
            item.dataset.groupId = h.groupId; // klavye dolaşması satırı bu kimlikle bulur
            // Notlar listesi klavyeyle gezilebilir: satır role=button, Enter/Space ile açılır
            item.tabIndex = 0;
            item.setAttribute('role', 'button');
            item.setAttribute('aria-label', `Notu aç: ${h.text}`);
            if (h.number) {
                const num = document.createElement('span');
                num.className = 'note-num';
                num.textContent = `${h.number}.`;
                item.appendChild(num);
            }
            const body = document.createElement('span');
            body.className = 'note-body';
            const label = SharedHighlightColors.normalizeLabel(h.label);
            if (label) {
                const tag = document.createElement('span');
                tag.className = 'note-label';
                tag.textContent = label;
                body.appendChild(tag);
            }
            body.appendChild(document.createTextNode(h.text));
            item.appendChild(body);
            if (h.note) {
                const text = document.createElement('span');
                text.className = 'note-text';
                text.textContent = h.note;
                item.appendChild(text);
            }
            // Vurgu sayfada çizilemediyse not durur ama sessiz kalmaz.
            if (unplaced.has(h.groupId)) {
                const miss = document.createElement('span');
                miss.className = 'note-unplaced';
                miss.textContent = (globalThis.I18n?.t?.('hl.notLocated') ?? 'Sayfada yeri bulunamadı');
                item.appendChild(miss);
            }
            // Tek tık: alıntı metnini (vurgu + sayfa + not) panoya kopyalar.
            const copy = document.createElement('button');
            copy.type = 'button';
            copy.className = 'note-copy';
            copy.textContent = 'Kopyala';
            copy.title = 'Vurguyu, notu ve sayfayı kopyala';
            copy.setAttribute('aria-label', `Alıntıyı kopyala: ${h.text}`);
            copy.addEventListener('click', (e) => {
                e.stopPropagation();
                const fail = () => this.#setNotesStatus((globalThis.I18n?.t?.('quote.copyFailed') ?? 'Alıntı kopyalanamadı'));
                // Kaydı tıklama anında oku: panel çizildikten sonra not yazılmış olabilir.
                const current = SharedNotes.findByGroup(this.#highlights, h.groupId) || h;
                try {
                    const done = navigator.clipboard?.writeText(SharedNotes.quoteText(current));
                    if (done?.then) done.then(() => this.#setNotesStatus((globalThis.I18n?.t?.('quote.copied') ?? 'Alıntı panoya kopyalandı')), fail);
                    else this.#setNotesStatus((globalThis.I18n?.t?.('quote.copied') ?? 'Alıntı panoya kopyalandı'));
                } catch (err) {
                    fail();
                }
            });
            item.appendChild(copy);
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'note-delete';
            remove.textContent = '×';
            remove.title = 'Bu vurguyu sil';
            remove.setAttribute('aria-label', `Vurguyu sil: ${h.text}`);
            remove.addEventListener('click', (e) => {
                e.stopPropagation();
                this.#deleteHighlightGroup(h.groupId);
            });
            item.appendChild(remove);
            item.addEventListener('click', () => this.#openNoteEditor(h.groupId));
            item.addEventListener('keydown', (e) => {
                if (e.target !== item) return; // silme düğmesinin kendi klavye davranışı var
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    this.#openNoteEditor(h.groupId);
                }
            });
            list.appendChild(item);
        });
        this.#renderTrash(list);
    }

    // Notlar panelinin altındaki çöp bölümü: süresi dolan ya da kaçırılan silmeler burada durur.
    #renderTrash(list) {
        const entries = SharedHighlightTrash.load(Storage, this.#bookId, 'pdf');
        SharedHighlightTrash.renderInto({
            document,
            container: list,
            entries,
            labels: SharedHighlightTrash.labels((key) => window.I18n?.t?.(key)),
            onRestore: (trashId) => this.restoreTrashedHighlights(trashId),
            onClear: () => this.clearTrash(),
        });
    }

    // Çöpteki tek silmeyi geri yükler: kayıt listesine ve sayfaya döner, çöpten düşer.
    restoreTrashedHighlights(trashId) {
        const result = SharedHighlightTrash.removeEntry(Storage, this.#bookId, 'pdf', trashId);
        if (!result.ok) return false;
        const existing = new Set(this.#highlights.map(h => h.groupId));
        const back = (result.entry?.items || []).filter(h => h.groupId && !existing.has(h.groupId));
        if (back.length) {
            this.#highlights = [...this.#highlights, ...back];
            this.#saveHighlights();
            this.#pagesRendered.forEach(page => this.#applyStoredHighlights(page));
        }
        this.#renderNotesPanel();
        this.#setNotesStatus(window.I18n?.t?.('notes.trash.restored') || (globalThis.I18n?.t?.('hl.restored') ?? 'Vurgu çöp kutusundan geri yüklendi.'));
        return back.length > 0;
    }

    // Çöpü boşaltır; geri alma kuyruğuna dokunmaz.
    clearTrash() {
        const removed = SharedHighlightTrash.clear(Storage, this.#bookId, 'pdf');
        this.#renderNotesPanel();
        this.#setNotesStatus(window.I18n?.t?.('notes.trash.cleared') || (globalThis.I18n?.t?.('trash.emptied') ?? 'Çöp kutusu boşaltıldı.'));
        return removed;
    }

    // Sayfadaki vurguya tıklanınca menü açılır: notlu vurguda "Notu aç", notsuzda "Not ekle".
    // Böylece sayfadan not yazmaya giriş var ve silme bloklayan onay sormuyor.
    #handleHighlightClick(groupId, pageNum, event) {
        // Aynı aralığa birden çok not düşmüşse span'in dataset.groups değeri tüm kimlikleri taşır.
        const groups = String(event?.currentTarget?.dataset?.groups || '').split(/\s+/).filter(Boolean);
        const ids = groups.length > 1 ? groups : [groupId];
        const stored = ids.map(id => this.#highlights.find(h => h.groupId === id)).filter(Boolean);
        if (stored.length) this.#showHighlightMenu(stored, pageNum, event);
    }

    // Silme politikası tek: her yol (vurgu menüsü, Notlar panelindeki ×, "tümünü sil")
    // #deleteHighlightGroup üzerinden geçer. Silme anında kalıcı değildir:
    // grup bellekte tutulur ve durum satırındaki "Geri al" ile geri yazılır. Yeni bir vurgu
    // eklendiğinde, kitap kapandığında veya süre dolduğunda geri alma düşer.
    // Tek metin aralığında iki not varsa menü kimlik listesi verir: ikisi tek silme sayılır,
    // tek çöp kaydı ve tek "Geri al" oluşur.
    #deleteHighlightGroup(groupIdOrIds) {
        const ids = new Set(Array.isArray(groupIdOrIds) ? groupIdOrIds : [groupIdOrIds]);
        const removed = (this.#highlights || []).filter(h => ids.has(h.groupId));
        if (!removed.length) return null;
        let next = this.#highlights;
        for (const id of ids) next = SharedNotes.removeGroup(next, id);
        this.#highlights = next;
        if (ids.has(this.#editingNoteGroup)) {
            this.#editingNoteGroup = null;
            const input = document.getElementById('note-input');
            if (input) input.value = '';
        }
        this.#saveHighlights();
        this.#pagesRendered.forEach(page => this.#applyStoredHighlights(page));
        this.#rememberDeletedHighlights(removed); // paneli de yeniden çizer
        console.log(`[PDFViewer] Highlight group deleted: ${[...ids].join(', ')}`);
        return removed;
    }

    // Silinen vurgu gruplarını kısa süre bellekte tutar ve "Geri al" bağlantısını gösterir.
    // Tanılama/test: bekleyen "Geri al" kayıtlarını döndürür (kopya).
    getDeletedHighlights() {
        return this.#deletedHighlights.slice();
    }

    #rememberDeletedHighlights(removed) {
        this.#deletedHighlights = [...removed, ...this.#deletedHighlights];
        // Kalıcı çöp: kayıt silme anında yazılır, geri alma penceresi kaçırılsa da kaybolmaz.
        const entry = SharedHighlightTrash.add(Storage, this.#bookId, 'pdf', removed);
        if (entry) this.#undoTrashIds = [...this.#undoTrashIds, entry.id];
        this.#scheduleUndoExpiry();
        this.#renderUndoAffordance();
        this.#renderNotesPanel();
    }

    #scheduleUndoExpiry() {
        if (this.#undoTimer) clearTimeout(this.#undoTimer);
        this.#undoTimer = setTimeout(() => this.#clearUndo(), PDF_UNDO_MS);
    }

    // Bekleyen geri alma kayıtlarını düşürür (kitap değişimi/kapanışı, yeni vurgu, süre dolması).
    #clearUndo() {
        if (this.#undoTimer) clearTimeout(this.#undoTimer);
        this.#undoTimer = null;
        this.#deletedHighlights = [];
        this.#undoTrashIds = [];
        this.#renderUndoAffordance();
    }

    // Son silmeyi geri yazar: kayıt listesi eski hâline döner, sayfalar ve panel yeniden çizilir.
    undoDeleteHighlights() {
        if (!this.#deletedHighlights.length) return false;
        const restored = this.#deletedHighlights;
        const trashIds = this.#undoTrashIds.slice();
        this.#clearUndo();
        // Geri alınan kayıtlar çöpten düşer: aynı vurgu iki yerde görünmez.
        trashIds.forEach((id) => SharedHighlightTrash.removeEntry(Storage, this.#bookId, 'pdf', id));
        const existing = new Set(this.#highlights.map(h => h.groupId));
        const back = restored.filter(h => !existing.has(h.groupId));
        if (!back.length) { this.#renderNotesPanel(); return false; }
        this.#highlights = [...this.#highlights, ...back];
        this.#saveHighlights();
        this.#pagesRendered.forEach(page => this.#applyStoredHighlights(page));
        this.#renderNotesPanel();
        this.#setNotesStatus(window.I18n?.t?.('notes.undo.done') || (globalThis.I18n?.t?.('hl.undone') ?? 'Vurgu geri alındı.'));
        return true;
    }

    // Alt+↓/↑: panelde sıradaki/önceki notu açar (panel sırası, renk + metin filtresi dahil).
    // Uçta başa/sona döner; odak panel satırında kalır, böylece tuş tekrar çalışır.
    focusAdjacentNote(step = 1) {
        const items = SharedNotes.search(
            SharedHighlightColors.filter(SharedNotes.withNumbers(this.#highlights), this.#notesFilter),
            this.#notesSearch
        );
        if (!items.length) return null;
        const current = items.findIndex(h => h.groupId === this.#editingNoteGroup);
        const index = current === -1
            ? (step > 0 ? 0 : items.length - 1)
            : (current + step + items.length) % items.length;
        const target = items[index];
        openSidebarTab('notes');
        this.#openNoteEditor(target.groupId);
        const row = document.querySelectorAll('.sidebar .notes-list .note-item');
        for (const el of row || []) {
            if (el.dataset?.groupId === target.groupId) { el.focus?.(); break; }
        }
        return target.groupId;
    }

    // Karantinaya alınan bozuk kayıttan okunabilen vurguları geri yükler (görünür kurtarma yolu).
    // Ham karantina kopyası silinmez; asıl anahtar ancak kurtarma başarılıysa yeniden yazılır.
    recoverQuarantinedHighlights() {
        const keys = SharedHighlightStore.listQuarantine(localStorage, this.#bookId);
        let salvaged = [];
        for (const key of keys) {
            let raw;
            try { raw = localStorage.getItem(key); } catch (e) { raw = null; }
            salvaged = SharedHighlightStore.salvage(raw);
            if (salvaged.length) break;
        }
        if (!salvaged.length) {
            this.#setNotesStatus((globalThis.I18n?.t?.('hl.nothingToRecover') ?? 'Karantinada kurtarılabilir vurgu yok.'));
            return 0;
        }
        this.#highlights = salvaged.map((h, i) =>
            (h.groupId ? h : { ...h, groupId: `h-legacy-${h?.page ?? 'x'}-${i}` }));
        this.#highlightsLoadFailed = false;
        this.#renderNotesPanel();
        this.#pagesRendered.forEach(page => this.#applyStoredHighlights(page));
        if (this.#saveHighlights()) this.#setNotesStatus((globalThis.I18n?.t?.('hl.recovered') ?? 'Vurgular karantinadan kurtarıldı.'));
        return this.#highlights.length;
    }

    // Notlar panelindeki kurtarma satırı: karantinadaki kayıttan okunabilen vurguları geri yükler.
    #quarantineRow() {
        const row = document.createElement('div');
        row.className = 'note-item quarantine';
        row.textContent = (globalThis.I18n?.t?.('hl.quarantined') ?? 'Bozuk vurgu kaydı karantinada.');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'link-button';
        button.id = 'notes-recover-btn';
        button.textContent = 'Kurtarmayı dene';
        button.addEventListener('click', () => this.recoverQuarantinedHighlights());
        row.appendChild(button);
        return row;
    }

    #renderUndoAffordance() {
        const status = document.querySelector('.sidebar .notes-status');
        if (!status) return;
        status.replaceChildren();
        if (!this.#deletedHighlights.length) return;
        const t = (key, fallback) => window.I18n?.t?.(key) || fallback;
        status.appendChild(document.createTextNode(`${t('notes.deleted', 'Vurgu silindi.')} `));
        const undo = document.createElement('button');
        undo.type = 'button';
        undo.className = 'link-button';
        undo.id = 'notes-undo-btn';
        undo.textContent = t('notes.undo', 'Geri al');
        undo.title = t('notes.undo.title', 'Son silinen vurguları geri yükle');
        undo.addEventListener('click', () => this.undoDeleteHighlights());
        status.appendChild(undo);
    }

    // Vurgu menüsünü kendi kaydıyla açar (not durumu çağıranda okunmuş olur).
    // Aynı aralıkta birden çok kayıt varsa her not ayrı satırdır.
    #showHighlightMenu(storedOrList, pageNum, event) {
        const list = (Array.isArray(storedOrList) ? storedOrList : [storedOrList]).filter(Boolean);
        if (!list.length) return;
        const groupIds = list.map(h => h.groupId);
        this.#closeHighlightMenu();
        // WCAG 2.4.3: menü kapanınca odak menüyü açan vurguya geri döner
        const trigger = event?.target?.closest?.('.user-highlight') || document.activeElement;
        this.#highlightMenuTrigger = trigger && trigger !== document.body ? trigger : null;
        const menu = document.createElement('div');
        menu.className = 'highlight-menu';
        menu.setAttribute('role', 'menu');
        const makeItem = (text, action) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.setAttribute('role', 'menuitem');
            button.textContent = text;
            button.addEventListener('click', (e) => {
                e.stopPropagation();
                // Eylem kendi odağını kurar (düzenleyici girdisi, silme sonrası durum satırı)
                this.#closeHighlightMenu({ restoreFocus: false });
                action();
            });
            return button;
        };
        // Tek notta menü kısa kalır; aynı aralıkta iki not varsa etiket not metniyle ayrılır.
        const noteItem = (h) => makeItem(
            list.length > 1
                ? `${h.note ? 'Notu aç' : 'Not ekle'}: ${String(h.text || '').slice(0, 40)}`
                : (h.note ? 'Notu aç' : 'Not ekle'),
            () => { openSidebarTab('notes'); this.#openNoteEditor(h.groupId); }
        );
        // #13: bu vurguya götüren paylaşılabilir derin bağlantı (epubviewer://...&highlight=<groupId>)
        const linkItem = makeItem((globalThis.I18n?.t?.('link.copy') ?? 'Bağlantıyı kopyala'), () => {
            const link = SharedDeepLink.build(this.#bookId, { page: pageNum, highlight: groupIds[0] });
            if (link && navigator.clipboard?.writeText) {
                navigator.clipboard.writeText(link).then(
                    () => this.#setNotesStatus((globalThis.I18n?.t?.('hl.linkCopied') ?? 'Vurgu bağlantısı panoya kopyalandı')),
                    () => this.#setNotesStatus((globalThis.I18n?.t?.('clipboard.failed') ?? 'Panoya yazılamadı'))
                );
            } else {
                this.#setNotesStatus((globalThis.I18n?.t?.('link.failed') ?? 'Bağlantı üretilemedi'));
            }
        });
        // Bağlantı ve silme bütün aralık için geçerlidir: iki not tek kayıt olarak silinir.
        menu.append(
            ...list.map(noteItem),
            linkItem,
            makeItem('Vurguyu sil', () => this.#deleteHighlightGroup(groupIds))
        );

        menu.style.left = `${Math.max(8, Math.min(event?.clientX ?? 0, window.innerWidth - 150))}px`;
        menu.style.top = `${Math.max(8, Math.min(event?.clientY ?? 0, window.innerHeight - 110))}px`;
        (document.querySelector('.app') || document.body).appendChild(menu);
        this.#highlightMenu = menu;
        (menu.firstChild || menu).focus?.();

        const onOutside = (e) => { if (!menu.contains(e.target)) this.#closeHighlightMenu(); };
        const onKeyDown = (e) => { if (e.key === 'Escape') this.#closeHighlightMenu(); };
        document.addEventListener('pointerdown', onOutside, true);
        document.addEventListener('keydown', onKeyDown, true);
        this.#highlightMenuCleanup = () => {
            document.removeEventListener('pointerdown', onOutside, true);
            document.removeEventListener('keydown', onKeyDown, true);
        };
    }

    #closeHighlightMenu({ restoreFocus = true } = {}) {
        if (!this.#highlightMenu) return;
        const trigger = this.#highlightMenuTrigger;
        this.#highlightMenu.remove();
        this.#highlightMenu = null;
        this.#highlightMenuCleanup?.();
        this.#highlightMenuCleanup = null;
        this.#highlightMenuTrigger = null;
        // Menü bir eyleme gittiyse (düzenleyici açıldı, silme oldu) odak artık oradadır;
        // yalnızca Escape/dışarı tıklama kapanışında odağı tetikleyene geri ver.
        if (restoreFocus && trigger && trigger.isConnected) trigger.focus();
    }

    // Vurguları düz metin/Markdown olarak dışa aktar (panoya kopyalar, metni döndürür)
    exportHighlights() {
        if (this.#highlights.length === 0) {
            window.showToast?.('warning', (globalThis.I18n?.t?.('export.none') ?? 'Dışa aktarılacak vurgu yok.'));
            return null;
        }
        const markdown = SharedHighlightExport.toMarkdown({
            title: this.#pdfFileName || this.#bookId || 'Kitap',
            highlights: this.#highlights,
        });
        try {
            navigator.clipboard?.writeText(markdown);
        } catch (e) {}
        return markdown;
    }

    getHighlights() {
        return this.#highlights.slice();
    }

    // Vurguları istenen biçimde (md/csv/json) metne çevirir; boşsa null döner.
    renderHighlights(format) {
        if (this.#highlights.length === 0) return null;
        return SharedHighlightExport.render(format, {
            title: this.#pdfFileName || this.#bookId || 'Kitap',
            highlights: this.#highlights,
        });
    }

    // Vurguları dosyaya kaydeder (kaydetme diyaloğu ana süreçte açılır).
    async #exportHighlightsFile(format) {
        const status = document.querySelector('.sidebar .notes-status');
        const setStatus = (text) => { if (status) status.textContent = text; };
        const content = this.renderHighlights(format);
        if (!content) {
            setStatus((globalThis.I18n?.t?.('export.none') ?? 'Dışa aktarılacak vurgu yok'));
            return { success: false, error: 'vurgu yok' };
        }
        if (!window.electronAPI?.exportHighlightsFile) {
            setStatus((globalThis.I18n?.t?.('export.unavailable') ?? 'Dışa aktarma kullanılamıyor'));
            return { success: false, error: 'API yok' };
        }
        const defaultName = SharedHighlightExport.defaultFileName(this.#pdfFileName || 'kitap', format);
        setStatus('Kaydediliyor...');
        const result = await window.electronAPI.exportHighlightsFile(content, defaultName);
        if (result?.success) setStatus((globalThis.I18n?.t?.('export.done') ?? 'Dışa aktarıldı'));
        else if (!result?.canceled) setStatus((globalThis.I18n?.t?.('export.error') ?? 'Dışa aktarma hatası'));
        return result;
    }

    // Daha önce dışa aktarılmış JSON vurgu dosyasını bu kitaba birleştirir.
    // Aynı groupId iki kez yazılmaz; karantinadaki kayıt üzerine yazılmaz.
    async #importHighlightsFile(file) {
        const setStatus = (text) => this.#setNotesStatus(text);
        try {
            const incoming = SharedHighlightExport.parseImportJson(await file.text());
            const { merged, added, skipped } = SharedHighlightExport.mergeImport(this.#highlights, incoming);
            if (!added) {
                setStatus(window.I18n?.t?.('notes.import.done', { added: 0, skipped: skipped ? ` (${skipped})` : '' }) || (globalThis.I18n?.t?.('import.none') ?? 'İçe aktarılacak yeni vurgu yok'));
                return { added: 0, skipped };
            }
            this.#highlights = merged;
            if (!this.#saveHighlights()) return { added: 0, skipped, error: 'kayıt' };
            this.#pagesRendered.forEach(page => this.#applyStoredHighlights(page));
            this.#renderNotesPanel();
            const skippedText = skipped
                ? (window.I18n?.t?.('notes.import.skipped', { skipped }) || '')
                : '';
            setStatus(window.I18n?.t?.('notes.import.done', { added, skipped: skippedText }) || `${added} vurgu içe aktarıldı`);
            return { added, skipped };
        } catch (err) {
            setStatus(`İçe aktarma hatası: ${err?.message || err}`);
            return { added: 0, skipped: 0, error: String(err?.message || err) };
        }
    }

    // Sesli okuma için aktif sayfanın metnini döndürür.
    // Taranmış sayfalarda pdf.js metin katmanı boşsa OCR önbelleğini kullanır.
    async getCurrentPageText() {
        if (!this.#pdf) return '';
        try {
            const page = await this.#pdf.getPage(this.#currentPage);
            const textContent = await page.getTextContent();
            page.cleanup();
            const pdfText = textContent.items.map(item => item.str || '').join(' ');
            if (window.BookOcr?.needsOcr(textContent.items) && this.#ocr && this.#bookId) {
                const ocr = await this.#ocr.getCached(this.#ocrBookId(), this.#currentPage);
                if (ocr?.text?.trim()) return ocr.text.trim();
            }
            return pdfText;
        } catch (err) {
            console.warn('[PDF] Sayfa metni okunamadı:', err);
            return '';
        }
    }

    // Okunan metni sayfa üzerinde vurgular (TTS takibi)
    highlightSpokenText(text) {
        if (!String(text || '').trim()) return;
        this.clearSearchHighlights();
        const container = this.#container.querySelector(`.pdf-page-container[data-page="${this.#currentPage}"]`);
        const textLayer = container?.querySelector('.textLayer');
        if (!textLayer) return;
        this.#highlightTextInLayer(textLayer, SharedTts.firstPhrase(text), 0);
    }

    // Vurguları kaynak PDF'e gömülü olarak dışa aktarır.
    // options.save yalnızca testlerde gerçek kaydetme diyaloğunun yerine geçer.
    async exportAnnotatedPdf(options = {}) {
        const status = document.querySelector('.sidebar .notes-status');
        const button = document.getElementById('export-annotated-pdf-btn');
        const setStatus = (text) => { if (status) status.textContent = text; };
        const save = options.save || window.electronAPI?.exportAnnotatedPdf;
        if (!this.#pdf || !this.#sourceBytes) {
            setStatus((globalThis.I18n?.t?.('pdf.notOpen') ?? 'PDF açık değil'));
            return;
        }
        if (!this.#highlights.length) {
            setStatus((globalThis.I18n?.t?.('export.none') ?? 'Dışa aktarılacak vurgu yok'));
            return;
        }
        if (!save) {
            setStatus((globalThis.I18n?.t?.('export.unavailable') ?? 'Dışa aktarma kullanılamıyor'));
            return;
        }

        if (button) button.disabled = true;
        setStatus('Hazırlanıyor...');
        try {
            const byPage = new Map();
            for (const highlight of this.#highlights) {
                if (!byPage.has(highlight.page)) byPage.set(highlight.page, []);
                byPage.get(highlight.page).push(highlight);
            }

            const annotations = [];
            let annotatedCount = 0;
            for (const [pageNum, highlights] of [...byPage.entries()].sort((a, b) => a[0] - b[0])) {
                const page = await this.#pdf.getPage(pageNum);
                const textContent = await page.getTextContent();
                const model = SharedPdfAnnotations.buildTextModel(textContent.items);
                const used = new Set();
                const usedOcr = new Set();
                const rects = [];
                let ocrModel = null;
                let ocrResult = null;
                let ocrTried = false;
                for (const highlight of highlights) {
                    const found = SharedPdfAnnotations.findRects(highlight.text, model, used);
                    if (found) {
                        const color = SharedHighlightColors.normalize(highlight.color);
                        rects.push(...found.map(rect => ({ ...rect, color })));
                        annotatedCount++;
                        continue;
                    }
                    // Taranmış sayfa: metin katmanında eşleşme yoksa OCR kelime konumlarından çiz.
                    if (!model.lower && this.#ocr && !ocrTried) {
                        ocrTried = true;
                        try { ocrResult = await this.#ocr.getCached(this.#ocrBookId(), pageNum); } catch (e) { ocrResult = null; }
                        if (ocrResult?.words?.length && page.rotate === 0) {
                            ocrModel = SharedPdfAnnotations.buildOcrModel(ocrResult.words);
                        }
                    }
                    if (ocrModel) {
                        const foundOcr = SharedPdfAnnotations.findOcrRects(highlight.text, ocrModel, usedOcr);
                        if (foundOcr) {
                            const color = SharedHighlightColors.normalize(highlight.color);
                            const view = page.getViewport({ scale: 1 });
                            for (const r of foundOcr) {
                                const pdfRect = SharedPdfAnnotations.imageRectToPdf(r, ocrResult.width, ocrResult.height, view.width, view.height);
                                if (pdfRect) rects.push({ ...pdfRect, color });
                            }
                            annotatedCount++;
                        }
                    }
                }
                page.cleanup();
                if (rects.length) {
                    annotations.push({
                        page: pageNum,
                        rects: rects.map(rect => ({
                            x: Math.round(rect.x * 100) / 100,
                            y: Math.round(rect.y * 100) / 100,
                            width: Math.round(rect.width * 100) / 100,
                            height: Math.round(rect.height * 100) / 100,
                            rotate: rect.rotate || 0,
                            color: rect.color,
                        })),
                    });
                }
            }

            // Özet belge sırasında yazılır: numara ile satır sırası aynı kaynaktan gelir
            // (aynı sayfada ayrıca sıralamak "3, 1, 2" görüntüsünü üretiyordu).
            const summary = SharedNotes.withNumbers(this.#highlights).map(h => ({
                page: h.page,
                text: h.text,
                note: h.note,
                label: SharedHighlightColors.normalizeLabel(h.label),
                color: SharedHighlightColors.normalize(h.color),
                number: h.number,
            }));

            const result = await save(this.#sourceBytes, {
                fileName: this.#pdfFileName,
                annotations,
                summary,
            });
            if (result?.canceled) setStatus((globalThis.I18n?.t?.('op.cancelled') ?? 'İptal edildi'));
            else if (result?.success) {
                const missed = this.#highlights.length - annotatedCount;
                const msg = missed > 0
                    ? `PDF kaydedildi (${missed} vurgu çizilemedi)`
                    : 'PDF kaydedildi';
                setStatus(msg);
                if (missed > 0) window.showToast?.('warning', msg);
            }
            else setStatus(`Hata: ${result?.error || 'bilinmeyen'}`);
        } catch (error) {
            console.warn('[PDF] Vurgulanmış PDF dışa aktarılamadı:', error);
            setStatus(`Hata: ${error.message}`);
        } finally {
            if (button) button.disabled = false;
        }
    }

    // Tüm vurguları siler. Diğer silme yollarıyla aynı politika: onay penceresi yok, kayıt
    // önceliklidir, sayfalar kayıttan yeniden uygulanır ve silme "Geri al" ile döner.
    deleteHighlights() {
        if (!this.#highlights.length) return;
        const removed = this.#highlights.slice();
        this.#highlights = [];
        this.#editingNoteGroup = null;
        const input = document.getElementById('note-input');
        if (input) input.value = '';
        this.#saveHighlights();
        this.#pagesRendered.forEach(page => this.#applyStoredHighlights(page));
        this.#rememberDeletedHighlights(removed); // paneli de yeniden çizer
        console.log('[PDFViewer] All highlights deleted');
    }

    #setNotesStatus(text) {
        const status = document.querySelector('.sidebar .notes-status');
        if (status) status.textContent = text || '';
    }

    #saveHighlights() {
        // Minyatür rozetleri her durumda güncel kalsın (kayıt reddedilirse de liste değişmiş olabilir).
        this.#updateThumbHighlights();
        updateNotesTabBadge(this.#highlights.length);
        updateProgressMarkers(this.getProgressMarks());
        // Bozuk kayıt karantinaya alındıysa ham verinin üzerine yazma.
        if (this.#highlightsLoadFailed) {
            this.#setNotesStatus((globalThis.I18n?.t?.('hl.quarantinedNoSave') ?? 'Bozuk vurgu kaydı: yeni değişiklikler kaydedilmiyor (veri karantinada).'));
            return false;
        }
        const result = SharedHighlightStore.save(localStorage, this.#bookId, this.#highlights);
        if (!result.ok) {
            console.warn('[PDF] Vurgular kaydedilemedi:', result.error);
            this.#setNotesStatus(result.error);
            return false;
        }
        return true;
    }

    #loadHighlights() {
        // Yeni kitap: önceki kitabın "yeri bulunamadı" etiketleri taşınmaz.
        this.#unplaced.clear();
        // Yeni kitap: önceki kitabın son not düzenlemesi geri alınmaz.
        this.#lastNoteEdit = null;
        const result = SharedHighlightStore.load(localStorage, this.#bookId);
        this.#highlightsLoadFailed = !!result.corrupt;
        // Eski kayıtlarda groupId yoktu; not düzenleyici/silme grup kimliğiyle çalıştığı için tamamla.
        let changed = false;
        this.#highlights = (result.highlights || []).map((h, i) => {
            if (h?.groupId) return h;
            changed = true;
            // Deterministik kimlik: yazma başarısız olursa kimlik her yüklemede değişmez.
            return { ...h, groupId: `h-legacy-${h?.page ?? 'x'}-${i}` };
        });
        if (result.error) {
            console.warn('[PDF] Vurgular yüklenemedi:', result.error);
            this.#setNotesStatus(result.error);
        } else if (this.#highlightsLoadWarning) {
            this.#setNotesStatus('');
        }
        this.#highlightsLoadWarning = !!result.error;
        if (changed && !this.#highlightsLoadFailed) this.#saveHighlights();
        // Yeni yüklenen kitabın vurgularıyla eşleşmeyen eski düzenleme durumunu bırakma:
        // aksi halde yeniden açılışta panelde eski not "kaydetilmeyi bekliyor" gibi görünür.
        this.#editingNoteGroup = null;
        const noteInput = document.getElementById('note-input');
        if (noteInput) noteInput.value = '';
        this.#renderNotesPanel();
        this.#updateThumbHighlights();
        updateNotesTabBadge(this.#highlights.length);
        updateProgressMarkers(this.getProgressMarks());
    }

    async printPdf() {
        if (!this.#pdf) return;

        // Sayfa aralığı sor: boş = tümü, iptal = yazdırma. Örn. "1-3, 5, 8-10"
        const pdf = this.#pdf;
        const input = await window.askText('Yazdırılacak sayfa aralığı (örn. 1-3, 5, 8-10 — boş bırakırsanız tüm sayfalar yazdırılır):', '');
        if (input === null || this.#pdf !== pdf) return; // iptal ya da kitap değişti
        const { ranges, error } = SharedPrintRange.parse(input, this.#totalPages);
        if (error) {
            window.showToast?.('error', `Geçersiz sayfa aralığı: "${error}" (örn. 1-3, 5, 8-10 kullanın)`);
            return;
        }

        // Y3: window.open ana süreçte engellendiği için IPC ile ana süreçten yazdır
        try {
            if (window.electronAPI?.printPdf) {
                const options = ranges.length ? { pageRanges: ranges } : {};
                Logger.log('PDF yazdırma isteği:', JSON.stringify(options));
                const result = await window.electronAPI.printPdf(options);
                if (!result?.success) {
                    console.warn('[PDF] Yazdırma hatası:', result?.error);
                }
                return;
            }
            // Web modunda tarayıcı yazdırması (aralık web'de desteklenmez, tümü yazdırılır)
            window.print();
        } catch (error) {
            console.error('Print error:', error);
            window.showToast?.('error', 'Yazdırma hatası: ' + error.message);
        }
    }

    // Açık PDF'in kitaplık kimliği (kitap bazlı ayarların anahtarı).
    getBookId() {
        return this.#bookId;
    }

    // Döndürme açısı (0/90/180/270) - duman testi ve dış çağrılar için.
    getRotation() {
        return SharedPdfView.normalizeRotation(this.#rotation || 0);
    }

    rotateLeft() {
        if (!this.#pdf) return;
        this.#rotation = SharedPdfView.normalizeRotation((this.#rotation || 0) - 90);
        this.#saveRotation();
        this.#rerenderAfterRotate();
        this.#refreshThumbsAfterRotate();
    }

    rotateRight() {
        if (!this.#pdf) return;
        this.#rotation = SharedPdfView.normalizeRotation((this.#rotation || 0) + 90);
        this.#saveRotation();
        this.#rerenderAfterRotate();
        this.#refreshThumbsAfterRotate();
    }

    // Döndürme sonrası render: son kullanılan sığdırma kipi (W/F) varsa sayfa yeni
    // yöne yeniden sığdırılır; yoksa mevcut zoom ile yeniden çizilir.
    #rerenderAfterRotate() {
        if (this.#fitMode === 'width') this.fitToWidth();
        else if (this.#fitMode === 'page') this.fitToPage();
        else this.#rerenderAllPages();
    }

    // Döndürme sonrası minyatürler açıksa yeniden çizilir
    #refreshThumbsAfterRotate() {
        const tp = document.getElementById('pdf-thumbs');
        if (tp && !tp.classList.contains('hidden')) {
            this._thumbsRendered = false;
            this.#renderThumbs();
        }
    }

    // Döndürme açısı kitap bazında saklanır (zoom ile aynı anahtar ailesi)
    #saveRotation() {
        if (this.#bookId) Storage.set(`pdf-rotation-${this.#bookId}`, String(this.#rotation));
    }

    destroy() {
        // Kitap kapanırken açık not taslağı (metin/renk/etiket) kaybolmasın.
        this.flushNoteDraft();
        this.#storedSelectionRange = null;
        this.#annotationLayers.forEach(layer => layer.remove?.());
        this.#annotationLayers.clear();
        this.#thumbObserver?.disconnect();
        this.#thumbObserver = null;
        this.#pdf?.destroy?.();
        this.#pdf = null;
        this.#pagesRendered.clear();
        this._thumbsRendered = false;
        document.getElementById('pdf-thumbs')?.classList.add('hidden');
        if (this.#container) {
            this.#container.innerHTML = '';
            this.#container.classList.remove('pdf-container');
        }
    }

    getCurrentPage() {
        return this.#currentPage;
    }

    getTotalPages() {
        return this.#totalPages;
    }

    // İlerleme çubuğu için vurgu işaretleri: sayfa -> kitap yüzdesi.
    getProgressMarks() {
        if (!window.SharedReadingProgress?.markerPercents) return [];
        const total = this.getTotalPages();
        return window.SharedReadingProgress.markerPercents(this.#highlights, (h) => {
            const page = Number(h?.page);
            return total > 0 && page > 0 ? (page / total) * 100 : null;
        }, (h) => ({ page: Number(h?.page) }));
    }
}

// ============================================
// Main Application Class - Coordinates Library and Readers
// ============================================

// Y17: Asenkron başlatma hatalarını kullanıcıya gösterir
function reportFatalError(err) {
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
window.reportFatalError = reportFatalError;
})();
