// EPUB görüntüleyici sınıfı (epub.js rendition + arama/vurgu/konum köprüleri).
// script.js'ten ayrıldı (#7 ayrıştırma); window.EpubViewer olarak dışa açılır.
window.EpubViewer = class EpubViewer {
    #rootEl; #state; #domCache = new Map(); #bookMetadata = {};
    #searchResults = []; #searchIndex = -1; #searchQuery = '';
    #tocEntries = []; // içindekiler girdileri (bölüm çentikleri için: { label, href })
    #epubBookId = null; // kitaplık kimliği (vurgu anahtarı ve yedek için)
    #loadToken = 0; // ardışık doBook yarışında eski yüklemenin geri çağrıları yenisini ezmesin
    #highlightDeleteHandler = null; // vurgu silme (BookReaderApp kurar: tek silme politikası)
    #preloadedFirstSection = null; // ön yüklü kitaptan gelen ilk bölüm (hızlı açılış)
    constructor(el) { this.#rootEl = el; this.#state = {}; this.#init(); }
    setHighlightDeleteHandler(fn) { this.#highlightDeleteHandler = typeof fn === 'function' ? fn : null; }
    static instance = null;
    static onPositionChange = null; // Y5: EPUB konumunu BookReaderApp'e bildir
    #init() { setTimeout(() => { this.#setupEvents(); this.applyTheme(); }, 100); }
    static eventsSetup = false; // D12: body keyup dinleyicisi bir kez eklenir
    #getEl(s) { if (!this.#domCache.has(s)) { const e = this.#rootEl.querySelector(s); if (e) this.#domCache.set(s, e); return e; } return this.#domCache.get(s); }
    #getEls(s) { return Array.from(this.#rootEl.querySelectorAll(s)); }

    // EPUB iframe'ine erişilebilir ad/dil/yön bilgisi ekle
    #applyIframeA11y() {
        const iframe = document.querySelector('#epub-container iframe');
        if (!iframe) return;
        const attrs = SharedEpubA11y.iframeAttributes({
            title: this.#bookMetadata?.title || this.#state.book?.metadata?.title,
            language: this.#bookMetadata?.language,
            direction: this.#bookMetadata?.direction,
        });
        if (!iframe.id) iframe.id = 'epub-content-frame';
        iframe.setAttribute('title', attrs.title);
        iframe.setAttribute('lang', attrs.lang);
        iframe.setAttribute('dir', attrs.dir);
        const iframeDoc = iframe.contentDocument;
        if (iframeDoc?.documentElement) {
            iframeDoc.documentElement.setAttribute('lang', attrs.lang);
            iframeDoc.documentElement.setAttribute('dir', attrs.dir);
        }
    }

    #setupEvents() {
        const openBtn = this.#getEl("button.open");
        const initOpenBtn = this.#getEl("#init-open-book");
        Logger.log("Buttons:", { open: !!openBtn, initOpen: !!initOpenBtn });
        // Note: prev/next navigation is now handled by BookReaderApp for both EPUB and PDF
        openBtn?.addEventListener("click", () => this.doOpenBook());
        initOpenBtn?.addEventListener("click", () => this.doOpenBook());
        
        // Keyboard navigation - body level like original (D12: bir kez)
        if (!EpubViewer.eventsSetup) {
            document.body.addEventListener("keyup", (e) => this.onKeyUp(e));
            EpubViewer.eventsSetup = true;
        }
        
        // Tab switching — evrensel bağlama (PDF/EPUB fark etmez)
        bindSidebarTabs();
        
        // Close sidebar when clicking outside (on wrapper) - like original
        const sidebarWrapper = this.#getEl(".sidebar-wrapper");
        if (sidebarWrapper) {
            sidebarWrapper.addEventListener("click", (event) => {
                if (event.target.classList.contains("sidebar-wrapper")) {
                    setSidebarOpen(false);
                    // WCAG 2.4.3: dışarı tıklayınca kapanırsa odağı menü düğmesine geri ver
                    document.getElementById('sidebar-toggle-btn')?.focus();
                }
            });
        }
        
        // Search
        const searchBox = this.#getEl(".sidebar .search-bar .search-box");
        const searchBtn = this.#getEl(".sidebar .search-bar .search-button");
        
        if (searchBox) {
            // Fix for Turkish characters - use composition events
            let isComposing = false;
            
            searchBox.addEventListener("compositionstart", () => {
                isComposing = true;
                Logger.log("Composition started");
            });
            
            searchBox.addEventListener("compositionend", (e) => {
                isComposing = false;
                Logger.log("Composition ended, data:", e.data);
            });
            
            // Use keyCode 13 like original code for Enter key
            searchBox.addEventListener("keydown", (e) => {
                Logger.log("Search box keydown:", e.keyCode, "key:", e.key, "isComposing:", isComposing);
                if (e.keyCode === 13 && !isComposing) {
                    e.preventDefault();
                    // PDF modunda arama BookReaderApp.prepareSidebar tarafından bağlanır
                    if (document.body.classList.contains('sidebar-pdf-mode')) return;
                    this.onSearchClick();
                }
            });
            
            // Log input changes for debugging Turkish characters
            searchBox.addEventListener("input", (e) => {
                Logger.log("Search box input value:", searchBox.value, "isComposing:", e.isComposing);
            });
        }
        
        searchBtn?.addEventListener("click", () => {
            if (document.body.classList.contains('sidebar-pdf-mode')) return;
            this.onSearchClick();
        });
        
        // Location prompt
        const locEl = this.#getEl(".bar .loc");
        if (locEl) {
            locEl.style.cursor = "pointer";
            locEl.addEventListener("click", () => this.onLocationClick());
        }
        
        // Chip clicks - bind this correctly
        this.#getEls(".chips[data-chips]").forEach(el => {
            el.querySelectorAll(".chip[data-value]").forEach(cel => {
                cel.addEventListener("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    this.setChipActive(el.dataset.chips, cel.dataset.value);
                    // Kullanıcı el ile tema değiştirdiğinde kapak temasını devre dışı bırak
                    if (el.dataset.chips === 'theme') {
                        window.CoverThemeController?.onUserThemeChanged?.();
                    }
                    // Sayfa düzeni (spread) chip'i rendition API'sine uygulanır
                    if (el.dataset.chips === 'spread') {
                        this.applySpread(cel.dataset.value);
                    }
                });
            });
        });
        
        // Load settings
        this.loadSettingsFromStorage();
        
        // Initial tab - TOC like original
        this.doTab("toc");
    }
    
    onKeyUp(event) {
        const kc = event.keyCode || event.which;
        let b = null;
        if (kc === 37) { // ArrowLeft
            if (this.#state.rendition) {
                this.#state.rendition.prev();
                b = this.#getEl(".bar button.prev");
            }
        } else if (kc === 39) { // ArrowRight
            if (this.#state.rendition) {
                this.#state.rendition.next();
                b = this.#getEl(".bar button.next");
            }
        }
        // Visual feedback like original
        if (b) {
            b.style.transform = "scale(1.15)";
            setTimeout(() => {
                b.style.transform = "";
            }, 100);
        }
    }

    // Tüm spine bölümlerinin metnindeki kelime sayısını döndürür (okuma süresi hesabı için).
    async countWords() {
        const book = this.#state.book;
        if (!book) return 0;
        // Spine hazır olana kadar bekle (doBook anında sayım yapılırsa spine boş olabilir).
        try { await book.ready; } catch (e) { /* yoksay */ }
        if (!book?.spine?.spineItems) return 0;
        let words = 0;
        for (const item of book.spine.spineItems) {
            try {
                // nav/toc bölümleri içerik değil; atla (doBook ile aynı kural)
                const hrefLower = String(item.href || '').toLowerCase();
                if (hrefLower.includes('nav.') || hrefLower.includes('toc.')) continue;
                const el = await item.load(book.load.bind(book));
                // epub.js Section.load, documentElement'i ( <html> ) döndürür; body'ye dokunmadan metni al.
                const text = el?.textContent || el?.body?.textContent || '';
                words += SharedReadingTime.wordCount(text);
                item.unload();
            } catch (e) { /* bölüm okunamadı */ }
        }
        return words;
    }

    doSearch(q) {
        if (!this.#state.book?.spine?.spineItems) {
            return Promise.reject(new Error("Book not loaded"));
        }
        
        Logger.log("doSearch:", q);
        
        return Promise.all(this.#state.book.spine.spineItems.map(item => {
            return item.load(this.#state.book.load.bind(this.#state.book)).then(doc => {
                let results = item.find(q);
                item.unload();
                return Promise.resolve(results);
            });
        })).then(results => Promise.resolve([].concat.apply([], results)));
    }

    onResultClick(href, event) {
        Logger.log("Search result clicked:", href);
        if (this.#state.rendition) {
            // Bölüm değişince iframe içeriği yenilenir ve vurgular silinir:
            // görüntüleme bitince bu bölümdeki eşleşmeleri yeniden vurgula
            Promise.resolve(this.#state.rendition.display(href))
                .then(() => this.#addSearchHighlights())
                .catch(() => this.#addSearchHighlights());
        }
        event.stopPropagation();
        event.preventDefault();
    }

    onSearchClick() {
        const query = this.#getEl(".sidebar .search-bar .search-box")?.value?.trim();
        if (!query) { this.clearSearchHighlights(); return; }
        window.bookReaderApp?.saveSearchQuery?.(query);
        this.#searchQuery = query;
        diagAction('search', { q: query });
        
        Logger.log("onSearchClick, query:", query);
        
        this.doSearch(query).then(results => {
            Logger.log("Search results:", results.length);
            
            const plan = window.SharedSearchState?.planResults?.(results) || {
                results: (Array.isArray(results) ? results : []).slice(0, 200),
                index: results?.length ? 0 : -1,
            };
            this.#searchResults = plan.results;
            this.#searchIndex = plan.index;
            const resultsContainer = this.#getEl(".sidebar .search-results");
            if (!resultsContainer) return;
            
            resultsContainer.replaceChildren();
            if (this.#searchResults.length === 0) {
                const empty = document.createElement("div");
                empty.className = "item";
                empty.textContent = toastText('search.noResults', null, (globalThis.I18n?.t?.('search.none') ?? 'Sonuç bulunamadı'));
                resultsContainer.appendChild(empty);
                this.#updateSearchIndicator();
                return;
            }
            
            const frag = document.createDocumentFragment();
            this.#searchResults.forEach((result, index) => {
                const resultEl = document.createElement("a");
                resultEl.className = "item";
                resultEl.href = result.cfi;
                resultEl.addEventListener("click", (e) => this.#selectSearchResult(index, e));
                
                const textEl = document.createElement("div");
                textEl.className = "text";
                textEl.textContent = String(result.excerpt || "").trim();
                resultEl.appendChild(textEl);
                
                const pbar = document.createElement("div");
                pbar.className = "pbar";
                const pbarInner = document.createElement("div");
                pbarInner.className = "pbar-inner";
                if (this.#state.book?.locations?.percentageFromCfi) {
                    pbarInner.style.width = (this.#state.book.locations.percentageFromCfi(result.cfi) * 100).toFixed(3) + "%";
                }
                pbar.appendChild(pbarInner);
                resultEl.appendChild(pbar);
                
                frag.appendChild(resultEl);
            });
            
            resultsContainer.appendChild(frag);
            this.#updateSearchIndicator();
            // epub.js annotation yalnızca render edilmiş bölüme uygulanır: önce sayfayı göster
            if (this.#searchResults.length) {
                const shown = this.#state.rendition?.display(this.#searchResults[0].cfi);
                Promise.resolve(shown).then(() => this.#addSearchHighlights())
                    .catch(() => this.#addSearchHighlights());
            } else {
                this.#addSearchHighlights();
            }
        }).catch(err => {
            Logger.error("Search error:", err);
            ErrorBoundary.handle("Arama hatasi", err);
        });
    }

    #selectSearchResult(index, event) {
        if (!this.#searchResults[index]) return;
        this.#searchIndex = index;
        this.#updateSearchIndicator();
        this.onResultClick(this.#searchResults[index].cfi, event);
    }

    // EPUB kullanıcı vurgusu: seçim bitince CFI üretip kaydeder (localStorage).
    #bindEpubSelection(contents) {
        let doc = contents?.document;
        if (!doc) {
            doc = document.querySelector('#epub-container iframe')?.contentDocument;
            contents = this.#state.rendition?.getContents?.().find(c => c.document === doc);
        }
        if (!doc || doc.__bookreaderSelBound) return;
        doc.__bookreaderSelBound = true;
        const onSelect = () => this.#onEpubSelection(contents);
        doc.addEventListener('mouseup', onSelect);
        doc.addEventListener('keyup', (e) => { if (e.shiftKey || e.key === 'Shift') onSelect(); });
        // Vurguya tıklamak silme onayı ister (PDF ile aynı davranış)
        doc.addEventListener('click', (e) => this.#onEpubHighlightClick(e));
        // Sağ tık: vurgu menüsü (bağlantı kopyala/sil) veya seçim menüsü (kopyala).
        // Menü üst belgeye çizilir; konum iframe ofsetiyle düzeltilir.
        doc.addEventListener('contextmenu', (e) => {
            const frameRect = doc.defaultView?.frameElement?.getBoundingClientRect?.();
            const x = e.clientX + (frameRect?.left || 0);
            const y = e.clientY + (frameRect?.top || 0);
            const span = e.target?.closest?.('span.user-highlight');
            if (span) {
                e.preventDefault();
                const cfi = span.dataset.cfi || '';
                const items = [];
                if (cfi) {
                    items.push({
                        label: toastText('ctx.copyLink', null, 'Bağlantıyı Kopyala'),
                        action: () => {
                            const bookId = this.#epubBookId || this.#state.book?.key?.();
                            const link = window.SharedDeepLink?.build?.(bookId, { cfi, highlight: cfi });
                            if (link && window.electronAPI?.copyText) window.electronAPI.copyText(link);
                            else if (link && navigator.clipboard?.writeText) navigator.clipboard.writeText(link).catch(() => {});
                        },
                    });
                    items.push('separator');
                }
                items.push({
                    label: toastText('ctx.deleteHighlight', null, 'Vurguyu Sil'),
                    danger: true,
                    action: () => this.#onEpubHighlightClick({ target: span, preventDefault: () => {}, stopPropagation: () => {} }),
                });
                window.showContextMenu?.(x, y, items, { trigger: span });
                return;
            }
            const text = doc.getSelection?.()?.toString?.() || '';
            if (!text.trim()) return;
            e.preventDefault();
            window.showContextMenu?.(x, y, [{
                label: toastText('ctx.copy', null, 'Kopyala'),
                action: () => {
                    if (window.electronAPI?.copyText) window.electronAPI.copyText(text);
                    else navigator.clipboard?.writeText?.(text)?.catch?.(() => {});
                },
            }], { trigger: e.target });
        });
    }

    #onEpubHighlightClick(e) {
        const span = e.target?.closest?.('span.user-highlight');
        if (!span || !this.#state.book) return;
        e.preventDefault();
        e.stopPropagation();
        const cfi = span.dataset.cfi || '';
        if (!cfi) return;
        // Silme tek politika: onay penceresi yok, son silme "Geri al" ile döner.
        const key = this.#epubBookId || this.#state.book.key();
        if (!this.#highlightDeleteHandler?.(key, cfi)) return;
        // Metni koruyarak vurguyu sök
        span.replaceWith(...span.childNodes);
    }

    #onEpubSelection(contents) {
        try {
            const doc = contents?.document;
            if (!doc || !this.#state.book) return;
            const sel = doc.getSelection();
            if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
            const range = sel.getRangeAt(0);
            const text = range.toString().trim();
            if (!text) return;
            let cfi = null;
            try { cfi = contents.cfiFromRange ? contents.cfiFromRange(range) : null; } catch (e) { cfi = null; }
            if (!cfi) return;
            const key = this.#epubBookId || this.#state.book.key();
            const res = SharedEpubHighlights.load(Storage, key);
            if (res.corrupt) { setEpubHighlightStatus(res.error); return; }
            const { list, added } = SharedEpubHighlights.add(res.list, { cfi, text });
            if (added) {
                const saved = SharedEpubHighlights.save(Storage, key, list);
                if (!saved.ok) { setEpubHighlightStatus(saved.error); return; }
                this.#applyEpubHighlights();
                sel.removeAllRanges();
            }
        } catch (err) {
            Logger.warn('EPUB vurgu kaydı hatası:', err);
        }
    }

    // Notlar panelinden gelen silme/geri alma sonrası vurguları bölüme yeniden uygular.
    refreshHighlights() { this.#applyEpubHighlights(); }

    // Kayıtlı EPUB vurgularını geçerli bölüme uygular (yeniden render sonrası çalışır).
    #applyEpubHighlights() {
        try {
            const rendition = this.#state.rendition;
            if (!rendition || !this.#state.book) return;
            const res = SharedEpubHighlights.load(Storage, this.#epubBookId || this.#state.book.key());
            if (res.corrupt) { setEpubHighlightStatus(res.error); return; }
            const list = res.list;
            updateNotesTabBadge(list.length);
            this.#updateTocHighlights();
            updateProgressMarkers(this.progressMarks());
            if (!list.length) return;
            for (const contents of rendition.getContents?.() || []) {
                const doc = contents?.document;
                if (!doc) continue;
                if (!doc.getElementById('bookreader-user-highlight-style')) {
                    const style = doc.createElement('style');
                    style.id = 'bookreader-user-highlight-style';
                    style.textContent = '.user-highlight{background:rgba(255,235,59,.55);border-radius:2px}';
                    doc.head?.appendChild(style);
                }
                for (const h of list) {
                    let range = null;
                    try { range = contents.range ? contents.range(h.cfi) : null; } catch (e) { range = null; }
                    if (!range) {
                        // Yedek (2027-01 #4 derin doğrulama): CFI çözümlenemedi —
                        // sabit yerleşimli (pre-paginated) EPUB'larda epub.js CFI
                        // gidiş-dönüş asimetrisi kanıtlı (cfiFromRange üretimi ile
                        // findNode tüketimi iç içe yapıda anlaşamıyor; teşhis:
                        // "No startContainer found" + range null). Metin-tabanlı
                        // bulma: kayıtlı metin güvenilir çapa. CFI BİRİNCİL kalır
                        // (reflowable + kesin); yedek yalnız CFI başarısızken koşar.
                        // İdempotent: mevcut vurgu içi metin atlanır (locateTextNode).
                        const loc = window.SharedEpubTextLocate?.locateTextNode?.(doc, h.text, window.NodeFilter);
                        if (loc) {
                            try {
                                range = doc.createRange();
                                range.setStart(loc.node, loc.start);
                                range.setEnd(loc.node, loc.end);
                            } catch (e) { range = null; }
                        }
                    }
                    if (!range) continue;
                    if (doc.querySelector(`span.user-highlight[data-cfi="${h.cfi}"]`)) continue;
                    try {
                        const span = doc.createElement('span');
                        span.className = 'user-highlight';
                        span.dataset.cfi = h.cfi;
                        span.appendChild(range.extractContents());
                        range.insertNode(span);
                    } catch (e) { /* aralık sarmalanamadı (sınır ötesinde) */ }
                }
            }
        } catch (err) {
            Logger.warn('EPUB vurgu uygulama hatası:', err);
        }
    }

    // EPUB TOC listesinde bölüme ait vurgu sayısı rozeti (CFI -> spine href -> rozet).
    #updateTocHighlights() {
        const tocList = document.querySelector('.toc-list');
        if (!tocList) return;
        const spineHrefs = (this.#state.book?.spine?.spineItems || []).map(s => s?.href).filter(Boolean);
        const res = SharedEpubHighlights.load(Storage, this.#epubBookId || this.#state.book?.key());
        const map = window.SharedHighlightMap.buildHrefMap(res.list, spineHrefs);
        tocList.querySelectorAll('.item[data-href]').forEach(el => {
            const entry = map.get(el.dataset.href);
            let badge = el.querySelector('.toc-badge');
            if (entry && entry.count > 0) {
                if (!badge) {
                    badge = document.createElement('span');
                    badge.className = 'toc-badge';
                    el.appendChild(badge);
                }
                badge.textContent = String(entry.count);
                el.classList.add('has-highlight');
                if (entry.color) el.style.setProperty('--toc-hl', entry.color);
                else el.style.removeProperty('--toc-hl');
            } else {
                if (badge) badge.remove();
                el.classList.remove('has-highlight');
                el.style.removeProperty('--toc-hl');
            }
        });
    }

    // Derin bağlantı paritesi: CFI ile hedef EPUB vurgusunu bulur, kaydırır ve yanıp söndürür.
    focusHighlight(cfi) {
        if (!cfi || !this.#state.book) return false;
        const res = window.SharedEpubHighlights?.load?.(Storage, this.#epubBookId || this.#state.book?.key?.());
        if (!res?.list?.some(h => h.cfi === cfi)) return false;
        const esc = String(cfi).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        const tryFlash = () => {
            for (const contents of this.#state.rendition?.getContents?.() || []) {
                const doc = contents?.document;
                if (!doc) continue;
                const span = doc.querySelector(`span.user-highlight[data-cfi="${esc}"]`);
                if (!span) continue;
                if (!doc.getElementById('bookreader-hl-flash-style')) {
                    const style = doc.createElement('style');
                    style.id = 'bookreader-hl-flash-style';
                    style.textContent = '.user-highlight.flash{animation:bookreader-hl-flash .8s ease-in-out 3}'
                        + '@keyframes bookreader-hl-flash{0%,100%{background:rgba(255,235,59,.55)}50%{background:#ff7043}}';
                    doc.head?.appendChild(style);
                }
                span.classList.add('flash');
                span.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
                setTimeout(() => span.classList.remove('flash'), 2600);
                return true;
            }
            return false;
        };
        if (tryFlash()) return true;
        // Bölüm henüz çizilmemiş olabilir: sınırlı sayıda yeniden dene (PDF deseni).
        let tries = 0;
        const attempt = () => { if (tryFlash() || ++tries > 20) return; setTimeout(attempt, 150); };
        setTimeout(attempt, 300);
        return true;
    }

    // İlerleme çubuğu için vurgu işaretleri: CFI -> epub.js location yüzdesi.
    progressMarks() {
        const book = this.#state.book;
        const loc = book?.locations;
        if (!loc?.percentageFromCfi || !window.SharedReadingProgress?.markerPercents) return [];
        const res = SharedEpubHighlights.load(Storage, this.#epubBookId || book?.key());
        return window.SharedReadingProgress.markerPercents(res.list, (h) => {
            const p = Number(loc.percentageFromCfi(h.cfi));
            return Number.isFinite(p) ? p * 100 : null;
        }, (h) => ({ cfi: h.cfi }));
    }

    // İlerleme çubuğu bölüm çentikleri: TOC girdisi -> yüzde (href hedefli).
    // Locations hazırsa bölümün ilk konum CFI'sının yüzdesi kullanılır; değilse spine oranı.
    chapterTicks() {
        const items = this.#state.book?.spine?.spineItems || [];
        if (!items.length || !this.#tocEntries?.length || !window.SharedReadingProgress?.chapterTicks) return [];
        const book = this.#state.book;
        let locationCfis;
        try { locationCfis = JSON.parse(book?.locations?.save() || '[]'); } catch { locationCfis = []; }
        const percentOf = window.SharedReadingProgress.epubChapterPercentOf?.({
            spineHrefs: items.map((s) => s?.href),
            locationCfis,
            spineIndexOfCfi: (cfi) => window.SharedHighlightMap?.spineIndexFromCfi?.(cfi) ?? -1,
            percentOfCfi: (cfi) => {
                const loc = book?.locations;
                if (!loc?.percentageFromCfi || !loc.length?.()) return null;
                const p = Number(loc.percentageFromCfi(cfi));
                return Number.isFinite(p) ? p : null;
            },
        });
        return window.SharedReadingProgress.chapterTicks(this.#tocEntries, percentOf || (() => null), (entry) => ({ href: entry.href }));
    }

    // epub.js annotation'ları bu sürümde iframe DOM'una vurgu eklemediği için
    // PDF ile aynı paylaşılan vurgu modülünü iframe içinde kullanıyoruz.
    // CSS Custom Highlight DOM'u bölmez: epub.js CFI aralıkları (çocuk dizinleri)
    // bozulmaz — metin bölmek sonrası CFI->Range hesapları patlıyordu.
    #addSearchHighlights() {
        this.#removeSearchAnnotations();
        const doc = document.querySelector("#epub-container iframe")?.contentDocument;
        if (!doc || !this.#searchQuery) return;
        const view = doc.defaultView;
        const NodeFilter = view?.NodeFilter || globalThis.NodeFilter;
        if (view?.CSS?.highlights && typeof view.Highlight === 'function' && window.SearchHighlight?.findHighlightRanges) {
            if (!doc.getElementById("bookreader-search-highlight-style")) {
                const style = doc.createElement("style");
                style.id = "bookreader-search-highlight-style";
                style.textContent = "::highlight(bookreader-search) { background-color: #ffeb3b; color: #000; }";
                doc.head.appendChild(style);
            }
            const hl = new view.Highlight();
            if (SearchHighlight.findAllHighlightRanges) {
                SearchHighlight.findAllHighlightRanges(doc.body, this.#searchQuery, { document: doc, NodeFilter })
                    .forEach(r => hl.add(r));
            } else {
                for (let i = 0; i < 50; i++) {
                    const ranges = SearchHighlight.findHighlightRanges(doc.body, this.#searchQuery, i, { document: doc, NodeFilter });
                    if (!ranges.length) break;
                    ranges.forEach(r => hl.add(r));
                }
            }
            if (hl.size) view.CSS.highlights.set("bookreader-search", hl);
            return;
        }
        // Yedek yol (CSS highlights desteksizse): eski span sarma davranışı
        if (!doc.getElementById("bookreader-highlight-style")) {
            const style = doc.createElement("style");
            style.id = "bookreader-highlight-style";
            style.textContent = ".search-highlight{background-color:#ffeb3b;color:#000;border-radius:2px}";
            doc.head.appendChild(style);
        }
        if (SearchHighlight.highlightAllOccurrences) {
            SearchHighlight.highlightAllOccurrences(doc.body, this.#searchQuery, { document: doc, NodeFilter });
        } else {
            for (let i = 0; i < 50; i++) {
                if (!SearchHighlight.highlightOccurrence(doc.body, this.#searchQuery, i, { document: doc, NodeFilter })) break;
            }
        }
    }

    #removeSearchAnnotations() {
        const doc = document.querySelector("#epub-container iframe")?.contentDocument;
        if (!doc) return;
        try { doc.defaultView?.CSS?.highlights?.delete("bookreader-search"); } catch { /* yoksay */ }
        doc.querySelectorAll(".search-highlight").forEach(highlight => {
            const parent = highlight.parentNode;
            if (parent) {
                parent.replaceChild(doc.createTextNode(highlight.textContent || ""), highlight);
                parent.normalize();
            }
        });
    }

    #updateSearchIndicator() {
        const nav = document.querySelector(".sidebar .search-nav");
        const counter = document.querySelector(".sidebar .search-counter");
        const hasResults = this.#searchResults.length > 0;
        if (nav) nav.hidden = !hasResults;
        if (counter) {
            counter.textContent = window.SharedSearchState?.counterText?.(this.#searchIndex, this.#searchResults.length)
                ?? (hasResults ? `${this.#searchIndex + 1}/${this.#searchResults.length}` : "0/0");
        }
        document.querySelectorAll(".sidebar .search-results .item").forEach((el, i) => {
            el.classList.toggle("active", i === this.#searchIndex);
        });
    }

    // PDF ile aynı sarmalı gezinme kuralı
    navigateSearchResult(direction) {
        if (!this.#searchResults.length) return;
        this.#searchIndex = SharedNavigation.nextIndex(this.#searchIndex, direction, this.#searchResults.length);
        const result = this.#searchResults[this.#searchIndex];
        if (result) {
            // Tıklamadakiyle aynı: yeni bölümde vurgular yeniden kurulmalı
            Promise.resolve(this.#state.rendition?.display(result.cfi))
                .then(() => this.#addSearchHighlights())
                .catch(() => this.#addSearchHighlights());
        }
        this.#updateSearchIndicator();
    }

    clearSearchHighlights() {
        this.#removeSearchAnnotations();
        const cleared = window.SharedSearchState?.clearedState?.() || { query: '', results: [], index: -1 };
        this.#searchQuery = cleared.query;
        this.#searchResults = cleared.results;
        this.#searchIndex = cleared.index;
        const container = this.#getEl(".sidebar .search-results");
        if (container) container.replaceChildren();
        this.#updateSearchIndicator();
    }

    async onLocationClick() {
        try {
            const total = this.#state.book?.locations?.length() || 0;
            const current = this.#state.rendition?.currentLocation?.()?.start?.location || 0;
            const book = this.#state.book;
            let answer = await window.askText(`Konuma git (1-${total})?`, current);
            if (this.#state.book !== book) return;
            if (!answer) return;
            answer = answer.trim();
            if (answer === "") return;
            
            const parsed = parseInt(answer, 10);
            if (isNaN(parsed) || parsed < 1) throw new Error("Gecersiz konum");
            if (parsed > total) throw new Error("Konum cok buyuk");
            
            const cfi = this.#state.book.locations.cfiFromLocation(parsed);
            if (cfi === -1) throw new Error("Gecersiz konum");
            
            this.#state.rendition.display(cfi);
        } catch (err) {
            window.showToast?.('error', err.toString());
        }
    }

    updatePageIndicator(event) {
                const locEl = this.#getEl(".bar .loc");
        if (!locEl) { Logger.warn("Loc element not found"); return; }
        
        const total = this.#state.book?.locations?.length() || 0;
        let current = event?.start?.location || 0;
        
        // If location is 0 but we have locations generated, calculate from CFI
        if (current === 0 && total > 0 && event?.start?.cfi) {
            try {
                current = this.#state.book.locations.locationFromCfi(event.start.cfi) || 0;
                Logger.log("Location calculated from CFI:", { cfi: event.start.cfi, current });
            } catch (err) {
                Logger.warn("Failed to calculate location from CFI:", err);
            }
        }
        
        Logger.log("Page indicator update:", { total, current, eventLocation: event?.start?.location, cfi: event?.start?.cfi?.substring(0, 30) });
        
        if (total > 0 && current > 0) {
            locEl.textContent = `Sayfa ${current} / ${total}`;
            Logger.log("Page indicator set to:", locEl.textContent);
        } else if (total > 0) {
            locEl.textContent = `Sayfa 1 / ${total}`;
            Logger.log("Page indicator default to 1");
        } else {
            locEl.textContent = "Sayfa yukleniyor...";
        }
    }
    
    loadSettingsFromStorage() {
        const chips = ["theme", "font", "font-size", "line-spacing", "margin", "spread", "progress", "reading-goal"];
        chips.forEach(chip => {
            const saved = Storage.get(chip);
            if (saved) this.setChipActive(chip, saved);
        });
    }

    getChipActive(container) {
        const chipContainer = this.#getEl(`.chips[data-chips='${container}']`);
        if (!chipContainer) return "";
        const active = chipContainer.querySelector(".chip.active[data-value]");
        if (active) return active.dataset.value ?? "";
        const defaultChip = chipContainer.querySelector(".chip[data-default]");
        if (defaultChip) return defaultChip.dataset.value ?? "";
        const firstChip = chipContainer.querySelector(".chip[data-value]");
        return firstChip ? firstChip.dataset.value ?? "" : "";
    }

    setChipActive(container, value) {
        const chipContainer = this.#getEl(`.chips[data-chips='${container}']`);
        if (!chipContainer) return;
        chipContainer.querySelectorAll(".chip[data-value]").forEach(chip => {
            chip.classList.toggle("active", chip.dataset.value === value);
        });
        Storage.set(container, value);
        this.applyTheme();
        Logger.log(`Chip ${container} set to:`, value);
    }

    // EPUB sayfa düzeni (spread): epub.js rendition API — settings + layout +
    // manager.updateLayout (mevcut görünüm yeniden dizilir). 'none' tek sayfa
    // (varsayılan); 'auto' epub.js varsayılan minSpreadWidth=800px eşiğinin
    // üzerinde yayılı mode geçer; 'always' her zaman iki sayfa. Sayfa-spread
    // EPUB3 özellikleri (page-spread-left/right) epub.js içinde dikkate alınır.
    applySpread(mode) {
        const rendition = this.#state.rendition;
        if (!rendition || typeof rendition.spread !== 'function') return;
        try {
            rendition.spread(mode || 'none');
        } catch (err) {
            Logger.warn('Spread uygulanamadı:', err);
        }
    }

    // +/- ile yazı boyutunu bir adım büyüt/küçült (EPUB kısayolu; sınırlarda durur).
    stepFontSize(dir) {
        const chipContainer = this.#getEl(".chips[data-chips='font-size']");
        if (!chipContainer) return;
        const chips = [...chipContainer.querySelectorAll(".chip[data-value]")];
        if (!chips.length) return;
        const active = chips.findIndex(c => c.classList.contains("active"));
        const current = active === -1 ? chips.findIndex(c => c.dataset.default === "true") : active;
        const next = Math.min(chips.length - 1, Math.max(0, current + (dir > 0 ? 1 : -1)));
        if (next === current || next < 0) return;
        this.setChipActive("font-size", chips[next].dataset.value);
    }

    applyTheme() {
        const theme = {
            bg: this.getChipActive("theme").split(";")[0] ?? "#fff",
            fg: this.getChipActive("theme").split(";")[1] ?? "#000",
            ff: this.getChipActive("font"),
            fs: this.getChipActive("font-size"),
            lh: this.getChipActive("line-spacing"),
        };
        this.#rootEl.style.background = theme.bg;
        const contents = this.#state.rendition?.getContents?.();
        if (!contents) return;
        contents.forEach(content => {
            try {
                const doc = content.document;
                if (!doc) return;
                let style = doc.getElementById("epubviewer-theme");
                if (style) style.remove();
                style = doc.createElement("style");
                style.id = "epubviewer-theme";
                // Kitabın kendi p/span CSS'i varsa body'ye uygulanan ayar geçersiz kalır;
                // metin öğelerinin tamamına uygula (kullanıcı font seçimi kitap CSS'ini ezer).
                const rules = [`body { background: ${theme.bg} !important; color: ${theme.fg} !important; }`];
                if (theme.ff) rules.push(`body, body * { font-family: ${theme.ff} !important; }`);
                if (theme.fs) rules.push(`body, body * { font-size: ${theme.fs} !important; }`);
                if (theme.lh) rules.push(`body, body * { line-height: ${theme.lh} !important; }`);
                style.textContent = rules.join('\n');
                doc.head?.appendChild(style);
            } catch (e) {}
        });
    }

    async doBook(url, opts = { encoding: "epub" }) {
        if (typeof ePub !== "function") {
            ErrorBoundary.handle("Kutuphane hatasi", new Error("ePub.js yuklenemedi"));
            return;
        }
        const loadToken = ++this.#loadToken;
        const isCurrent = () => loadToken === this.#loadToken;
        Logger.log("Loading book", opts);
        const bookEl = document.getElementById('epub-container') || this.#getEl(".book");
        DOM.setText(bookEl, "Yukleniyor...");
        // doReset öncekinin kimliğini (#epubBookId) kullanır (evict); yeni kimlik
        // resetten sonra atanır ki yanlış (yeni) kitap önbellekten çıkarılmasın.
        this.doReset();
        // Kitaplık kimliği varsa vurgu anahtarı olarak kullan (yedekle hizalı)
        this.#epubBookId = opts?.bookId || null;

        try {
            // Önceden yüklenmiş EPUB varsa onu kullan (pre-read ön izleme)
            let preloadedEntry = null;
            if (opts?.preloadedBook && opts.preloadedBook.book) {
                preloadedEntry = opts.preloadedBook;
            } else if (opts?.bookId && window.SharedEpubPreload) {
                preloadedEntry = window.SharedEpubPreload.get(opts.bookId);
            }

            // Yok edilmiş ön yükleme örneği (aynı kitap yeniden açılıyorsa doReset
            // az önce destroy() etmiş olabilir; loaded/ready undefined kalır)
            // yeniden kullanılamaz: taze yüklemeye düşülür.
            if (preloadedEntry && !(preloadedEntry.book?.loaded && preloadedEntry.book?.ready)) {
                preloadedEntry = null;
            }

            if (preloadedEntry?.book) {
                this.#state.book = preloadedEntry.book;
                Logger.log("Using preloaded EPUB book", preloadedEntry.bookId);
                // Önceki metadata/navigation/zenginleştirme zaten hazır
                this.onBookMetadataLoaded(preloadedEntry.metadata);
                this.onNavigationLoaded(preloadedEntry.navigation);
                // İlk bölüm konumu varsa kapak yerine direkt oraya git
                if (preloadedEntry.firstSection?.href) {
                    this.#preloadedFirstSection = preloadedEntry.firstSection;
                }
            } else {
                // Y16: Path yaması yalnızca bir kez uygulanır (her doBook'da sarılmasın)
                if (ePub.Path && !ePub.Path.__patched) {
                    const orig = ePub.Path;
                    const patched = function(p) { if (!p || typeof p !== 'string') p = ''; return new orig(p); };
                    patched.prototype = orig.prototype;
                    patched.__patched = true;
                    ePub.Path = patched;
                }
                this.#state.book = ePub(url, opts);
                
                // Load navigation (TOC), metadata, and cover like original
                this.#state.book.loaded.navigation.then((nav) => {
                    if (!isCurrent()) return;
                    Logger.log("Navigation loaded", nav);
                    this.onNavigationLoaded(nav);
                }).catch(err => Logger.warn("Error loading TOC:", err));
                
                this.#state.book.loaded.metadata.then((metadata) => {
                    if (!isCurrent()) return;
                    Logger.log("Metadata loaded", metadata);
                    this.onBookMetadataLoaded(metadata);
                }).catch(err => Logger.warn("Error loading metadata:", err));
                
                this.#state.book.loaded.cover.then((url) => {
                    if (!isCurrent()) return;
                    Logger.log("Cover loaded", url);
                    this.onBookCoverLoaded(url);
                }).catch(err => Logger.warn("Error loading cover:", err));
            }

            // Shared: wait for ready and render (both preloaded and fresh paths)
            this.#state.book.ready.then(() => {
                    if (!isCurrent()) return;
                    Logger.log("Book ready");
                Logger.log("Book archive:", this.#state.book.archive);
                Logger.log("Book resources:", this.#state.book.resources);
                Logger.log("Spine items:", this.#state.book.spine?.spineItems?.length);
                
                const hasSpine = this.#state.book.spine?.spineItems?.length > 0;
                if (!hasSpine) { ErrorBoundary.handle("EPUB hatasi", new Error("Spine bulunamadi")); return; }
                
                // Find first section with valid href (skip broken ones like cover without manifest entry)
                // Ön yüklemeden gelen ilk bölümü tercih et, aksi halde spine'den bul
                let firstValidSection = this.#preloadedFirstSection || null;
                if (!firstValidSection) {
                    for (let i = 0; i < this.#state.book.spine.spineItems.length; i++) {
                        const s = this.#state.book.spine.spineItems[i];
                        if (s.href && s.linear !== false) {
                            // Skip nav and cover files - they are not readable content
                            const hrefLower = s.href.toLowerCase();
                            if (hrefLower.includes('nav.') || hrefLower.includes('toc.') || hrefLower === 'nav.xhtml') {
                                continue;
                            }
                            firstValidSection = s;
                            Logger.log("First valid section at index:", i, "href:", s.href);
                            break;
                        }
                    }
                }
                
                if (!firstValidSection) {
                    // Fallback: use any section with valid href
                    for (let i = 0; i < this.#state.book.spine.spineItems.length; i++) {
                        const s = this.#state.book.spine.spineItems[i];
                        if (s.href) {
                            firstValidSection = s;
                            Logger.log("Fallback section at index:", i, "href:", s.href);
                            break;
                        }
                    }
                }
                
                if (!firstValidSection) {
                    ErrorBoundary.handle("EPUB hatasi", new Error("Gecerli bolum bulunamadi"));
                    return;
                }
                
                // Generate page locations (ön yüklü kitapta da gerekli)
                this.generateLocations(1600);
                
                DOM.clear(bookEl);
                Logger.log("Creating rendition...");
                this.#state.rendition = this.#state.book.renderTo(bookEl, { width: "100%", height: "100%" });

                // Kayıtlı sayfa düzenini ilk görüntülemeden uygula (chip durumu
                // constructor'daki loadSettingsFromStorage ile hazır; varsayılan
                // 'none' — davranış değişmez).
                this.applySpread(this.getChipActive("spread") || "none");

                // Add error handler for display
                this.#state.rendition.on("displayError", (err) => {
                    Logger.error("Rendition display error:", err);
                    ErrorBoundary.handle("Goruntuleme hatasi", err);
                });
                
                this.#state.rendition.hooks.content.register((contents) => {
                    this.applyTheme();
                    this.#applyIframeA11y();
                    this.#bindEpubSelection(contents);
                    // Sözlük popup'ı EPUB iframe içinde de çalışır (çift tıkla kelime ara)
                    // Belge dili Tureng çevirisi yönünü belirler: TR→EN veya EN→TR
                    const docLang = this.#bookMetadata?.language;
                    if (contents?.document) window.setupDictionaryPopup?.(contents.document, docLang);
                    // TTS senkron vurgusu için stil her yeni EPUB sayfasında enjekte edilir
                    if (contents?.document && window.SharedTtsSync) SharedTtsSync.ensureStyle(contents.document);
                });
    
                // Update page indicator on page change
                this.#state.rendition.on("relocated", (location) => {
                    Logger.log("Relocated event:", location);
                    this.#applyEpubHighlights();
                    this.updatePageIndicator(location);
                    if (location?.start?.cfi) {
                        window.dispatchEvent(new CustomEvent('epub-location', {
                            detail: { cfi: location.start.cfi, percentage: location.start.percentage },
                        }));
                    }
    
                    // Çizim katmanı: sayfa değiştiğinde yeniden çiz
                    const pct = location?.start?.percentage;
                    if (Number.isFinite(pct) && window.DrawingController) {
                        // Çizim anahtarı ekranın metin konumu (CFI): yüzde birçok ekranda aynıdır.
                        window.DrawingController.onPageChange?.(
                            location.start.cfi,
                            this.#epubBookId,
                            'epub',
                            { atStart: Math.round(pct * 100) <= 1 }
                        );
                    }
                    
                    // Update TOC active state like original
                    if (location?.start?.href) {
                        this.#getEls(".toc-list .item").forEach(el => {
                            const active = el.dataset.href === location.start.href;
                            el.classList.toggle("active", active);
                            if (active) {
                                el.setAttribute("aria-current", "location");
                                // Uzun listelerde aktif bölümü görünüme kaydır
                                el.scrollIntoView?.({ block: "nearest" });
                            } else el.removeAttribute("aria-current");
                        });
                    }
    
                    // Y5: okuma konumunu kaydet (CFI + ilerleme yüzdesi)
                    const cfi = location?.start?.cfi;
                    if (cfi && EpubViewer.onPositionChange) {
                        EpubViewer.onPositionChange({ cfi, percentage: location?.start?.percentage });
                    }
                });
                
                // Keyboard navigation inside book
                this.#state.rendition.on("keyup", (e) => {
                    if (e.key === "Escape" || e.keyCode === 27) {
                        document.getElementById("skip-to-content")?.focus();
                    }
                    this.onKeyUp(e);
                });
                
                // Close sidebar when clicking on book content - like original
                this.#state.rendition.on("click", () => {
                    const sidebarWrapper = this.#getEl(".sidebar-wrapper");
                    if (sidebarWrapper && !sidebarWrapper.classList.contains("out")) {
                        setSidebarOpen(false);
                    }
                });
                
                this.#state.rendition.display(firstValidSection.href).then(() => {
                    if (!isCurrent()) return;
                    Logger.log("Displayed from section:", firstValidSection?.href); 
                    this.onBookReady();
                    this.applyTheme();
                    this.#applyIframeA11y();
                    const currentLoc = this.#state.rendition?.currentLocation?.();
                    if (currentLoc) {
                        this.updatePageIndicator(currentLoc);
                    }
                }).catch(err => {
                    if (!isCurrent()) return;
                    Logger.error("Display error:", err);
                    // Try displaying from firstValidSection index as fallback
                    const fallbackIndex = firstValidSection?.index || 2;
                    Logger.log("Trying fallback display at index:", fallbackIndex);
                    this.#state.rendition.display(fallbackIndex).then(() => {
                        if (!isCurrent()) return;
                        Logger.log("Fallback display worked at index:", fallbackIndex);
                        this.onBookReady();
                        this.applyTheme();
                        this.#applyIframeA11y();
                    }).catch(err2 => {
                        Logger.error("Fallback display also failed:", err2);
                        ErrorBoundary.handle("Sayfa goruntulenirken hata", err2);
                    });
                });
            }).catch(err => ErrorBoundary.handle("Kitap yuklenirken hata", err));
        } catch (err) {
            ErrorBoundary.handle("doBook hatasi", err);
        }
    }

    generateLocations(chars = 1600) {
        if (!this.#state.book?.locations) return;
        if (this.#state.book.locations.length() > 0) {
            Logger.log("Locations already generated:", this.#state.book.locations.length());
            return;
        }
        
        // Try to load from storage
        const saved = Storage.get(this.#state.book.key() + "_locations");
        if (saved) {
            try {
                this.#state.book.locations.load(saved);
                const count = this.#state.book.locations.length();
                Logger.log("Locations loaded from storage:", count);
                // Force update page indicator with current position
                const currentLoc = this.#state.rendition?.currentLocation?.();
                if (currentLoc) {
                    this.updatePageIndicator(currentLoc);
                }
                updateChapterTicks(this.chapterTicks());
                return;
            } catch (err) {
                Logger.warn("Failed to load saved locations:", err);
            }
        }
        
        // Generate new locations
        Logger.log("Generating locations...");
        
        // Filter out sections with undefined href before generating
        const spineItems = this.#state.book.spine?.spineItems || [];
        const validItems = spineItems.filter(s => s.href);
        Logger.log(`Spine items: ${spineItems.length}, valid: ${validItems.length}`);
        
        if (validItems.length === 0) {
            Logger.warn("No valid spine items for location generation");
            return;
        }
        
        const locToken = this.#loadToken;
        this.#state.book.locations.generate(chars).then(() => {
            if (locToken !== this.#loadToken) return;
            const count = this.#state.book.locations.length();
            Logger.log("Locations generated:", count);
            // Konumlar hazırlanınca ilerleme çubuğu işaretleri hesaplanabilir hale gelir.
            updateProgressMarkers(this.progressMarks());
            // Update page indicator with current position after generation
            const currentLoc = this.#state.rendition?.currentLocation?.();
            if (currentLoc) {
                this.updatePageIndicator(currentLoc);
            }
            updateChapterTicks(this.chapterTicks());
            try {
                Storage.set(this.#state.book.key() + "_locations", this.#state.book.locations.save());
            } catch (err) {}
        }).catch(err => {
            if (locToken !== this.#loadToken) return;
            Logger.warn("Could not generate locations:", err);
            // Try to generate with a higher chars value to skip problematic sections
            Logger.log("Retrying location generation with higher chars value...");
            this.#state.book.locations.generate(chars * 2).catch(err2 => {
                Logger.warn("Location generation failed again:", err2);
            });
        });
    }

    doReset() {
        this.#tocEntries = [];
        this.#preloadedFirstSection = null; // ön yüklü bölüm sıfırlanır
        updateChapterTicks([]);
        this.#domCache.clear();
        
        // PDF gezinme düğmeleri EPUB yüklemesi sırasında gizlenir; ortak kenar menüsü
        // düğmesi (.sidebar-button) gizlenmez: #loadPdf de EPUB'u doReset ile durdurur
        // ve PDF'e dönüşte bu düğmenin görünür kalması gerekir.
        const prevBtn = this.#getEl(".bar button.prev");
        const nextBtn = this.#getEl(".bar button.next");
        prevBtn?.classList.add("hidden");
        nextBtn?.classList.add("hidden");
        
        // Clear book info like original
        DOM.setText(this.#getEl(".bar .book-title"), "");
        DOM.setText(this.#getEl(".bar .book-author"), "");
        DOM.setText(this.#getEl(".bar .loc"), "");
        this.#getEl(".sidebar .search-results") && (this.#getEl(".sidebar .search-results").innerHTML = "");
        const searchBox = this.#getEl(".sidebar .search-box");
        if (searchBox) searchBox.value = "";
        const tocList = this.#getEl(".toc-list");
        if (tocList) tocList.innerHTML = "";
        const cover = this.#getEl(".info .cover");
        if (cover) cover.src = "";
        DOM.setText(this.#getEl(".info .title"), "");
        DOM.setText(this.#getEl(".info .author"), "");
        DOM.setText(this.#getEl(".info .description"), "");
        this.#getEl(".info .info-details")?.replaceChildren();
        
        // Cleanup EPUB - destroy() handles all event cleanup
        if (this.#state.rendition) {
            try {
                // epub.js mayın kaldırma (vendored 0.3.93 kaynak kanıtı):
                // Rendition.destroy() book=undefined YAPAR ama kuyruğu TEMİZLEMEZ
                // (q.clear() satırı kaynakta yorum satırı). book.opened'ı bekleyen
                // start görevi destroy'tan sonra koşarsa → this.book.package
                // → yakalanmamış hata + ErrorBoundary afişi UI'yı örtüyor (smoke
                // 2027-01-01 teşhis kanıtı: "reading 'package'"). Kuyruk önce
                // boşaltılır: çökme ön koşulu yapısal olarak yok olur (timing'e
                // değil). q/clear resmi Queue API'si; zincir savunmacı (epub.js
                // sürüm kaymasında temizlik yine koşar).
                this.#state.rendition.q?.clear?.();
                this.#state.rendition.destroy();
            } catch (e) {
                // Ignore cleanup errors
            }
            this.#state.rendition = null;
        }
        if (this.#state.book) {
            try {
                this.#state.book.destroy && this.#state.book.destroy();
            } catch (e) {
                // Ignore cleanup errors
            }
            this.#state.book = null;
        }
        // Yok edilen kitap ön yükleme önbelleğinde kalmasın (yeniden açılışta
        // loaded/ready undefined olan örnekle karşılaşılmasını önler)
        if (this.#epubBookId) window.SharedEpubPreload?.evict?.(this.#epubBookId);
    }

    onNavigationLoaded(nav) {
        Logger.log("onNavigationLoaded", nav);
        const tocList = this.#getEl(".toc-list");
        if (!tocList) return;
        
        tocList.innerHTML = "";
        const entries = [];

        const handleItems = (items, indent) => {
            items.forEach(item => {
                const a = document.createElement("a");
                a.className = "item";
                a.href = item.href;
                a.dataset.href = item.href;
                a.setAttribute("role", "button");
                a.textContent = "\u00A0".repeat(indent * 4) + String(item.label || "").trim();
                a.addEventListener("click", (e) => this.onTocItemClick(item.href, e));
                tocList.appendChild(a);
                entries.push({ label: String(item.label || "").trim(), href: item.href });
                
                // Handle subitems recursively
                if (item.subitems && item.subitems.length > 0) {
                    handleItems(item.subitems, indent + 1);
                }
            });
        };
        
        handleItems(Array.isArray(nav?.toc) ? nav.toc : [], 0);
        this.#tocEntries = entries;
        updateChapterTicks(this.chapterTicks());
        this.#updateTocHighlights();
    }

    onTocItemClick(href, event) {
        event.preventDefault();
        event.stopPropagation();
        Logger.log("TOC item clicked:", href);
        if (this.#state.rendition) {
            this.#state.rendition.display(href);
        }
        // Update active state
        this.#getEls(".toc-list .item").forEach(el => {
            const active = el.dataset.href === href;
            el.classList.toggle("active", active);
            if (active) el.scrollIntoView?.({ block: "nearest" });
        });
    }

    onBookMetadataLoaded(metadata) {
        Logger.log("onBookMetadataLoaded", metadata);
        this.#bookMetadata = metadata || {};
        this.#applyIframeA11y();

        // Update bar title and author
        DOM.setText(this.#getEl(".bar .book-title"), metadata.title?.trim() || "");
        DOM.setText(this.#getEl(".bar .book-author"), metadata.creator?.trim() || "");
        
        // Update info section
        DOM.setText(this.#getEl(".info .title"), metadata.title?.trim() || "");
        DOM.setText(this.#getEl(".info .author"), metadata.creator?.trim() || "");
        
        // Series info
        const seriesInfo = this.#getEl(".info .series-info");
        if (seriesInfo) {
            if (metadata.series && metadata.series.trim() !== "") {
                seriesInfo.classList.remove("hidden");
                DOM.setText(this.#getEl(".info .series-name"), metadata.series.trim());
                DOM.setText(this.#getEl(".info .series-index"), metadata.seriesIndex?.trim() || "");
            } else {
                seriesInfo.classList.add("hidden");
            }
        }
        
        // Description
        const descEl = this.#getEl(".info .description");
        if (descEl && metadata.description) {
            descEl.innerHTML = sanitizeEpubHtml(metadata.description);
        }

        // Detailed metadata in info panel
        const setInfoField = (cls, value, labelKey) => {
            const el = this.#getEl(`.info .${cls}`);
            if (!el) return;
            if (value && String(value).trim() !== "") {
                el.textContent = String(value).trim();
                el.classList.remove("hidden");
            } else {
                el.classList.add("hidden");
                // Hide corresponding label if value is empty
                const dt = el.previousElementSibling;
                if (dt && dt.tagName === "DT") dt.classList.add("hidden");
            }
        };

        setInfoField("info-publisher", metadata.publisher);
        setInfoField("info-published", metadata.date || metadata.published);
        setInfoField("info-isbn", metadata.identifier || metadata.isbn);
        setInfoField("info-language", metadata.language);
        setInfoField("info-rights", metadata.rights);
    }

    onBookCoverLoaded(url) {
        Logger.log("onBookCoverLoaded", url);
        if (!url) return;
        
        const cover = this.#getEl(".info .cover");
        if (!cover) return;
        
        if (!this.#state.book?.archived) {
            cover.src = url;
            return;
        }
        
        // For archived books, create blob URL
        this.#state.book.archive.createUrl(url).then((blobUrl) => {
            cover.src = blobUrl;
        }).catch(err => {
            Logger.warn("Error creating cover URL:", err);
        });
    }

    onBookReady() {
        Logger.log("Book ready - showing navigation buttons");

        // Kenar menüsü düğmesi ortak olduğu için doReset'te gizlenmez; burada açılacak bir şey yok.
        const prevBtn = this.#getEl(".bar button.prev");
        const nextBtn = this.#getEl(".bar button.next");

        Logger.log("Buttons found:", { prev: !!prevBtn, next: !!nextBtn });

        prevBtn?.classList.remove("hidden");
        nextBtn?.classList.remove("hidden");
        
        // Store book key for localStorage
        const bookKey = this.#state.book?.key();
        Logger.log("Book key:", bookKey);
    }

    async doOpenBook() {
        if (window.electronAPI?.isElectron) {
            try {
                const filePaths = await window.electronAPI.openBookDialog();
                if (!filePaths || filePaths.length === 0) return;
                
                const filePath = filePaths[0];
                const fileName = filePath.split(/[\\/]/).pop();
                const ext = fileName.toLowerCase().split('.').pop();
                
                const arrayBuffer = await window.electronAPI.readFile(filePath);
                
                if (ext === 'pdf') {
                    if (window.bookReaderApp) {
                        await window.bookReaderApp.loadBookFromBuffer(arrayBuffer, fileName, 'pdf');
                    }
                } else if (ext === 'epub') {
                    await this.doBook(arrayBuffer, { encoding: "binary", name: fileName });
                } else {
                    ErrorBoundary.handle("Gecersiz dosya", new Error("Desteklenmeyen format: " + ext));
                }
            } catch (err) {
                console.error("[doOpenBook] Error:", err);
                ErrorBoundary.handle("Dosya acma hatasi", err);
            }
        } else {
            const input = document.createElement("input");
            input.type = "file";
            input.accept = ".epub,.pdf,application/epub+zip,application/pdf";
            input.onchange = async () => {
                const file = input.files?.[0];
                if (!file) return;
                const buffer = await file.arrayBuffer();
                await this.doBook(buffer, { encoding: "binary", name: file.name });
            };
            input.click();
        }
    }

    doTab(tabName) {
        activateSidebarTab(tabName);
        // #15: menü açıkken klavye/menü ile sekme değişiminde de hazırlık
        const wrapper = this.#getEl(".sidebar-wrapper");
        if (wrapper && !wrapper.classList.contains("out")) {
            window.bookReaderApp?.prepareSidebar?.(tabName);
        }
    }

    doSidebar() {
        const wrapper = this.#getEl(".sidebar-wrapper");
        if (wrapper) {
            wrapper.classList.toggle("out");
            SharedSidebarState.writeOpen(localStorage, !wrapper.classList.contains("out")); // #8
            Logger.log("Sidebar toggled, out:", wrapper.classList.contains("out"));
        }
    }

    doFullscreen() {
        if (!document.fullscreenElement) document.documentElement.requestFullscreen();
        else document.exitFullscreen();
    }

    // Public accessor for rendition (used by BookReaderApp)
    getRendition() {
        return this.#state?.rendition;
    }

    // Public accessor for book (used for position saving)
    getBook() {
        return this.#state?.book;
    }
};
