// EPUB Viewer - Clean Version
const Logger = {
    enabled: true,
    epubEnabled: false, // Set to true to enable EPUB logs
    log: function(...a) {
        if (!this.enabled || !this.epubEnabled) return;
        console.log("[ePub]", ...a);
    },
    warn: (...a) => console.warn("[ePub]", ...a),
    error: (...a) => console.error("[ePub]", ...a)
};
const DOM = { clear: (e) => e && (e.innerHTML = ""), setText: (e, t) => e && (e.textContent = t) };

// Vurgu silmeden sonra "Geri al" penceresi (ms). Süre dolunca silme kalıcı olur.
const PDF_UNDO_MS = 12000;
const NOTE_DRAFT_DEBOUNCE_MS = 600; // not yazılırken taslağın kayda yazılma gecikmesi
// Yinelenen kitap taramasında hash'siz kayıtlar için en fazla kaç kitabın verisi okunur.
const DUPLICATE_SCAN_LIMIT = 50;

// Tanılama log toplayıcısı: konsol hataları + yakalanamayan olaylar halka arabelleğe akar
// (rapor boyutu sınırlıdır; bkz. SharedDiagnostics). Tanılama raporu dışa aktarımında kullanılır.
const diagCollector = (typeof SharedDiagnostics !== 'undefined' && SharedDiagnostics)
    ? SharedDiagnostics.createLogCollector() : null;
if (diagCollector && typeof SharedDiagnostics.installGlobalCapture === 'function') {
    SharedDiagnostics.installGlobalCapture(window, diagCollector);
}

// Tanılama raporu için kullanıcı eylemlerini log halkasına yazar (raporun recentActions bölümü).
function diagAction(name, detail) {
    try {
        const d = detail == null ? '' : (typeof detail === 'string' ? detail : JSON.stringify(detail));
        diagCollector?.add('action', [`${name}${d ? ' ' + d : ''}`]);
    } catch { /* yoksay */ }
}

// Sidebar sekmeleri format bağımsız olarak her zaman çalışır (EPUB/PDF/kitaplık)
function activateSidebarTab(tabName) {
    SharedTabs.activateTab(document, tabName);
    SharedSidebarState.writeTab(localStorage, tabName); // #8: son sekme kalıcı
}

// Kenar menüsünü aç/kapat; persist=true ise tercihi kaydeder (#8).
function setSidebarOpen(open, persist = true) {
    const wrapper = document.querySelector('.sidebar-wrapper');
    if (!wrapper) return;
    wrapper.classList.toggle('out', !open);
    if (persist) SharedSidebarState.writeOpen(localStorage, open);
}

// Programatik sekme açılışı (vurgu/not tıklaması): sekme seçilirken kapalı kenar menüsü de açılır.
function openSidebarTab(tabName) {
    activateSidebarTab(tabName);
    const wrapper = document.querySelector('.sidebar-wrapper');
    if (wrapper && wrapper.classList.contains('out')) setSidebarOpen(true);
    // #15: menü zaten açıkken de moda özgü hazırlık her sekme geçişinde çalışır
    window.bookReaderApp?.prepareSidebar?.(tabName);
}

// Vurgu metnini okurken sağ üstteki not rozetini dahil etme (sayfa metni bozulmasın)
function highlightTextContent(el) {
    return SharedHighlightRestore.highlightTextContent(el);
}

// EPUB vurgu kayıt hatalarını (bozuk kayıt / kota) Notlar sekmesinin durum satırında göster.
function setEpubHighlightStatus(text) {
    const el = document.querySelector('.sidebar .notes-status');
    if (el) el.textContent = text || '';
    if (text) window.showToast?.('error', text);
}

// Notlar sekmesi rozeti: aktif kitabın toplam vurgu sayısını gösterir (0 ise gizli).
function updateNotesTabBadge(count) {
    const badge = document.getElementById('notes-tab-badge');
    if (!badge) return;
    const n = Math.floor(Number(count));
    if (Number.isFinite(n) && n > 0) {
        badge.textContent = String(n);
        badge.hidden = false;
    } else {
        badge.textContent = '';
        badge.hidden = true;
    }
}

// Bildirim katmanı (toast): SharedNotify kuyruğu -> #toasts. Hata yolları ve güncelleme akışı buradan görünür.
const notifyQueue = window.SharedNotify?.createNotifier?.() || null;
let notifyTimer = null;

// Sonraki kareyi bekler; rAF arka plan/penceresiz bağlamda gelmezse
// zaman aşımı devralır. Sınırsız rAF beklemesi yüklemeyi sonsuza asar.
// (Kalıcı koruma raf-watchdog.js'tedir; buradaki yarış yerel yedektir.)
function waitNextFrame(timeoutMs = 100) {
    return Promise.race([
        new Promise(resolve => requestAnimationFrame(resolve)),
        new Promise(resolve => setTimeout(resolve, timeoutMs)),
    ]);
}

function toastText(key, vars, fallback) {
    let s = window.I18n?.t?.(key) || fallback || key;
    if (vars) {
        for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    }
    return s;
}

function renderToasts() {
    const wrap = document.getElementById('toasts');
    if (!wrap || !notifyQueue) return;
    const items = notifyQueue.list();
    wrap.replaceChildren();
    for (const item of items) {
        const el = document.createElement('div');
        el.className = `toast toast-${item.level}`;
        el.dataset.id = String(item.id);
        el.setAttribute('role', 'status');
        const msg = document.createElement('span');
        msg.className = 'toast-message';
        msg.textContent = item.message;
        el.appendChild(msg);
        if (item.action?.label) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'toast-action';
            btn.textContent = item.action.label;
            btn.addEventListener('click', () => {
                try { item.action.fn?.(); } finally { notifyQueue.dismiss(item.id); }
            });
            el.appendChild(btn);
        }
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'toast-close';
        close.setAttribute('aria-label', 'Kapat');
        close.textContent = '×';
        close.addEventListener('click', () => notifyQueue.dismiss(item.id));
        el.appendChild(close);
        wrap.appendChild(el);
    }
    if (notifyTimer) { clearTimeout(notifyTimer); notifyTimer = null; }
    const expiryTimes = items.filter(i => i.expiresAt).map(i => i.expiresAt);
    if (expiryTimes.length) {
        const delay = Math.max(50, Math.min(...expiryTimes) - Date.now());
        notifyTimer = setTimeout(renderToasts, delay);
    }
}

function showToast(level, message, opts = {}) {
    if (!notifyQueue || !message) return null;
    return notifyQueue.push({ level, message, action: opts.action || null, ttlMs: opts.ttlMs });
}

if (notifyQueue) notifyQueue.subscribe(renderToasts);

// Sağ tık bağlam menüsü: kitap kartları, metin seçimi ve girdiler ortak kullanır.
// items: [{ label, danger?, action }] | 'separator'. Klavye: Esc kapatır (odağı tetikleyene
// geri verir), ↑/↓ öğeler arası gezinir.
let activeContextMenu = null;
function closeContextMenu() {
    if (!activeContextMenu) return;
    const { menu, cleanup, trigger } = activeContextMenu;
    activeContextMenu = null;
    menu.remove();
    cleanup?.();
    if (trigger?.isConnected) trigger.focus?.();
}

function showContextMenu(x, y, items, { trigger = null } = {}) {
    closeContextMenu();
    const menu = document.createElement('div');
    menu.className = 'context-menu';
    menu.setAttribute('role', 'menu');
    const buttons = [];
    for (const item of items) {
        if (item === 'separator') {
            const sep = document.createElement('div');
            sep.className = 'context-menu-separator';
            sep.setAttribute('role', 'separator');
            menu.appendChild(sep);
            continue;
        }
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'context-menu-item' + (item.danger ? ' danger' : '');
        btn.setAttribute('role', 'menuitem');
        btn.textContent = item.label;
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            closeContextMenu();
            item.action?.();
        });
        menu.appendChild(btn);
        buttons.push(btn);
    }
    if (!buttons.length) return null;
    document.body.appendChild(menu);
    const vw = window.innerWidth || document.documentElement.clientWidth;
    const vh = window.innerHeight || document.documentElement.clientHeight;
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(x, vw - rect.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, vh - rect.height - 8))}px`;
    const onOutside = (e) => { if (!menu.contains(e.target)) closeContextMenu(); };
    const onKey = (e) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            closeContextMenu();
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const idx = buttons.indexOf(document.activeElement);
            const next = e.key === 'ArrowDown'
                ? buttons[(idx + 1) % buttons.length] || buttons[0]
                : buttons[(idx - 1 + buttons.length) % buttons.length] || buttons[buttons.length - 1];
            next?.focus();
        }
    };
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey, true);
    activeContextMenu = {
        menu,
        trigger,
        cleanup: () => {
            document.removeEventListener('pointerdown', onOutside, true);
            document.removeEventListener('keydown', onKey, true);
        },
    };
    buttons[0].focus();
    return menu;
}

// Okuma ilerlemesi çubuğuna vurgu işaretleri basar (marks: [{ percent, color }]).
function updateProgressMarkers(marks) {
    const wrap = document.getElementById('reading-progress');
    if (!wrap) return;
    wrap.querySelectorAll('.progress-marker').forEach(el => el.remove());
    for (const m of Array.isArray(marks) ? marks : []) {
        const p = Number(m?.percent);
        if (!Number.isFinite(p)) continue;
        const el = document.createElement('span');
        el.className = 'progress-marker';
        el.style.left = `${Math.max(0, Math.min(100, p))}%`;
        if (m.color) el.style.setProperty('--pm', String(m.color));
        if (Number.isInteger(m.page) && m.page > 0) el.dataset.page = String(m.page);
        if (typeof m.cfi === 'string' && m.cfi) el.dataset.cfi = m.cfi;
        el.title = `%${window.SharedReadingProgress?.clampPercent?.(p) ?? Math.round(p)}`;
        wrap.appendChild(el);
    }
}

// Bölüm çentikleri: ilerleme çubuğuna içindekiler adımları basar (ticks: [{ percent, label, href?/page?/cfi? }]).
function updateChapterTicks(ticks) {
    const wrap = document.getElementById('reading-progress');
    if (!wrap) return;
    wrap.querySelectorAll('.progress-chapter').forEach(el => el.remove());
    for (const t of Array.isArray(ticks) ? ticks : []) {
        const p = Number(t?.percent);
        if (!Number.isFinite(p)) continue;
        const el = document.createElement('span');
        el.className = 'progress-chapter';
        el.style.left = `${Math.max(0, Math.min(100, p))}%`;
        if (typeof t.href === 'string' && t.href) el.dataset.href = t.href;
        if (Number.isInteger(t.page) && t.page > 0) el.dataset.page = String(t.page);
        if (typeof t.cfi === 'string' && t.cfi) el.dataset.cfi = t.cfi;
        const pct = window.SharedReadingProgress?.clampPercent?.(p) ?? Math.round(p);
        el.title = t.label ? `${t.label} — %${pct}` : `%${pct}`;
        wrap.appendChild(el);
    }
}

function bindSidebarTabs() {
    document.querySelectorAll('.tab-list .item').forEach(el => {
        if (el._tabBound) return;
        el._tabBound = true;
        el.addEventListener('click', () => {
            activateSidebarTab(el.dataset.tab);
            // #15: menü açıkken elle sekme değişiminde de moda özgü hazırlık
            const wrapper = document.querySelector('.sidebar-wrapper');
            if (wrapper && !wrapper.classList.contains('out')) {
                window.bookReaderApp?.prepareSidebar?.(el.dataset.tab);
            }
        });
    });
    const list = document.querySelector('.tab-list');
    if (list && !list._keyBound) {
        list._keyBound = true;
        list.addEventListener('keydown', (e) => {
            const items = [...list.querySelectorAll('.item')]
                .filter(el => getComputedStyle(el).display !== 'none');
            if (!items.length) return;
            const current = items.findIndex(el => el.classList.contains('active'));
            let target = null;
            if (e.key === 'ArrowRight') target = SharedNavigation.nextIndex(current, 1, items.length);
            else if (e.key === 'ArrowLeft') target = SharedNavigation.nextIndex(current, -1, items.length);
            else if (e.key === 'Home') target = 0;
            else if (e.key === 'End') target = items.length - 1;
            if (target === null) return;
            e.preventDefault();
            items[target].focus();
            items[target].click();
        });
    }
    // #8: başlarken kayıtlı sekme ve açık/kapalı durumu geri yüklenir
    const saved = SharedSidebarState.read(localStorage);
    const validTabs = [...document.querySelectorAll('.tab-list .item')].map(el => el.dataset.tab);
    activateSidebarTab(SharedSidebarState.normalizeTab(saved.tab, validTabs, 'toc'));
    const sidebarWrapper = document.querySelector('.sidebar-wrapper');
    if (sidebarWrapper) sidebarWrapper.classList.toggle('out', !saved.open);
}
// Yerel depolama sarmalayıcısı: eski get/set/remove API'si + standart Storage API'si
// (getItem/setItem/removeItem/length/key) — paylaşılan modüller (ör. SharedEpubHighlights)
// doğrudan localStorage ile aynı arayüzü kullanabilsin diye (#1 EPUB tarafı düzeltmesi).
const Storage = {
    get: (k, d = "") => { try { return localStorage.getItem(k) || d; } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
    remove: (k) => { try { localStorage.removeItem(k); } catch {} },
    getItem: (k) => localStorage.getItem(k),
    setItem: (k, v) => localStorage.setItem(k, v),
    removeItem: (k) => localStorage.removeItem(k),
    get length() { return localStorage.length; },
    key: (i) => localStorage.key(i),
};

// Güvenlik yardımcıları (K2, Y8)
function escapeHtmlText(value) {
    return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
function sanitizeEpubHtml(html) {
    const raw = String(html ?? '');
    if (typeof sanitizeHtml !== 'function') return escapeHtmlText(raw);
    return sanitizeHtml(raw, {
        allowedTags: ['p', 'br', 'b', 'i', 'em', 'strong', 'u', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'span', 'div', 'a'],
        allowedAttributes: { a: ['href'] },
        allowedSchemes: ['http', 'https', 'mailto'],
        allowProtocolRelative: false
    });
}
function isTypingTarget(el) {
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable === true);
}

// Y9: Türkçe'ye duyarlı küçük harf - I->ı, İ->i (uzunluk korunur)
function trLower(str) {
    return SharedText.trLower(str); // tek kaynak: src/shared/text.js
}

class ErrorBoundary {
    static handle(context, error) {
        let safeError = error || new Error("Unknown");
        if (!safeError.message) safeError.message = String(error);
        Logger.error(context, safeError);
        const errorEl = document.querySelector(".app .error");
        if (errorEl) {
            errorEl.classList.remove("hidden");
            const titleEl = errorEl.querySelector(".error-title");
            const infoEl = errorEl.querySelector(".error-info");
            if (titleEl) titleEl.textContent = "Hata Olustu";
            if (infoEl) infoEl.textContent = `${context}: ${safeError.message}`;
        }
    }
}

window.onerror = (msg, url, line, col, err) => {
    ErrorBoundary.handle("Beklenmeyen hata", err || new Error(String(msg)));
    return true;
};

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

class EpubViewer {
    #rootEl; #state; #domCache = new Map(); #bookMetadata = {};
    #searchResults = []; #searchIndex = -1; #searchQuery = '';
    #tocEntries = []; // içindekiler girdileri (bölüm çentikleri için: { label, href })
    #epubBookId = null; // kitaplık kimliği (vurgu anahtarı ve yedek için)
    #highlightDeleteHandler = null; // vurgu silme (BookReaderApp kurar: tek silme politikası)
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
                empty.textContent = "Sonuç bulunamadı";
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
            for (let i = 0; i < 50; i++) {
                const ranges = SearchHighlight.findHighlightRanges(doc.body, this.#searchQuery, i, { document: doc, NodeFilter });
                if (!ranges.length) break;
                ranges.forEach(r => hl.add(r));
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
        for (let i = 0; i < 50; i++) {
            if (!SearchHighlight.highlightOccurrence(doc.body, this.#searchQuery, i, { document: doc, NodeFilter })) break;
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

    onLocationClick() {
        try {
            const total = this.#state.book?.locations?.length() || 0;
            const current = this.#state.rendition?.currentLocation?.()?.start?.location || 0;
            let answer = prompt(`Konuma git (1-${total})?`, current);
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
            alert(err.toString());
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
        const chips = ["theme", "font", "font-size", "line-spacing", "margin", "progress"];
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
        // Kitaplık kimliği varsa vurgu anahtarı olarak kullan (yedekle hizalı)
        this.#epubBookId = opts?.bookId || null;
        Logger.log("Loading book", opts);
        const bookEl = document.getElementById('epub-container') || this.#getEl(".book");
        DOM.setText(bookEl, "Yukleniyor...");
        this.doReset();

        try {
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
                Logger.log("Navigation loaded", nav);
                this.onNavigationLoaded(nav);
            }).catch(err => Logger.warn("Error loading TOC:", err));
            
            this.#state.book.loaded.metadata.then((metadata) => {
                Logger.log("Metadata loaded", metadata);
                this.onBookMetadataLoaded(metadata);
            }).catch(err => Logger.warn("Error loading metadata:", err));
            
            this.#state.book.loaded.cover.then((url) => {
                Logger.log("Cover loaded", url);
                this.onBookCoverLoaded(url);
            }).catch(err => Logger.warn("Error loading cover:", err));
            
            this.#state.book.ready.then(() => {
                Logger.log("Book ready");
                Logger.log("Book archive:", this.#state.book.archive);
                Logger.log("Book resources:", this.#state.book.resources);
                Logger.log("Spine items:", this.#state.book.spine?.spineItems?.length);
                
                const hasSpine = this.#state.book.spine?.spineItems?.length > 0;
                if (!hasSpine) { ErrorBoundary.handle("EPUB hatasi", new Error("Spine bulunamadi")); return; }
                
                // Find first section with valid href (skip broken ones like cover without manifest entry)
                // Also skip nav.xhtml since it's navigation, not content
                let firstValidSection = null;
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
                
                // Generate page locations
                this.generateLocations(1600);
                
                DOM.clear(bookEl);
                Logger.log("Creating rendition...");
                this.#state.rendition = this.#state.book.renderTo(bookEl, { width: "100%", height: "100%" });
                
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
                    if (contents?.document) setupDictionaryPopup(contents.document);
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
                    Logger.log("Displayed from section:", firstValidSection?.href); 
                    this.onBookReady();
                    this.applyTheme();
                    this.#applyIframeA11y();
                    const currentLoc = this.#state.rendition?.currentLocation?.();
                    if (currentLoc) {
                        this.updatePageIndicator(currentLoc);
                    }
                }).catch(err => {
                    Logger.error("Display error:", err);
                    // Try displaying from firstValidSection index as fallback
                    const fallbackIndex = firstValidSection?.index || 2;
                    Logger.log("Trying fallback display at index:", fallbackIndex);
                    this.#state.rendition.display(fallbackIndex).then(() => {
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
        
        this.#state.book.locations.generate(chars).then(() => {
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
        updateChapterTicks([]);
        this.#domCache.clear();
        
        // Hide navigation buttons like original
        const sidebarBtn = this.#getEl(".sidebar-button");
        const prevBtn = this.#getEl(".bar button.prev");
        const nextBtn = this.#getEl(".bar button.next");
        sidebarBtn?.classList.add("hidden");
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
        
        handleItems(nav.toc, 0);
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
        
        // Show navigation buttons like original
        const sidebarBtn = this.#getEl(".sidebar-button");
        const prevBtn = this.#getEl(".bar button.prev");
        const nextBtn = this.#getEl(".bar button.next");
        
        Logger.log("Buttons found:", { sidebar: !!sidebarBtn, prev: !!prevBtn, next: !!nextBtn });
        
        sidebarBtn?.classList.remove("hidden");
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
}

// ============================================
// PDF Viewer Class
// ============================================

class PdfViewer {
    #container = null;
    #pdf = null;
    #currentPage = 1;
    #totalPages = 0;
    #zoom = 1.0;
    #rotation = 0;
    #fitMode = null; // 'width' | 'page' | null: son kullanılan sığdırma kipi (döndürmede yeniden uygulanır)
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
    #undoTimer = null;
    #editingNoteGroup = null;
    #noteDraftTimer = null; // yazarken otomatik kaydın bekleyen zamanlayıcısı
    #activeColor = 'yellow';
    #notesFilter = 'all';
    #notesOverride = null; // EPUB modunda Notlar sekmesi BookReaderApp tarafından doldurulur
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
            this.#totalPages = this.#pdf.numPages;
            diagAction('pdf-open', { bookId, pages: this.#totalPages });

            // PDF içindekilerini (outline) yükle
            if (this.#onOutline) {
                this.#pdf.getOutline().then(items => this.#onOutline(items)).catch(() => this.#onOutline([]));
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
        for (let i = 1; i <= this.#totalPages; i++) {
            const size = this.#pageSizes[i - 1] || { height: 842, width: 595 }; // A4 yer tutucu
            const pageContainer = document.createElement('div');
            pageContainer.className = 'pdf-page-container';
            pageContainer.dataset.page = i;
            // safe center: sayfa kapsayıcıdan geniş olursa (örn. döndürülmüş sayfa) sola taşma
            // kırpılmaz, baştan hizalanır ve yatay kaydırma ile tümü erişilir olur.
            pageContainer.style.cssText = `height: ${size.height}px; width: 100%; display: flex; justify-content: safe center; position: relative;`;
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
            this.#container.innerHTML = `<div style="color: red; padding: 20px;">PDF yüklenemedi: ${err.message}</div>`;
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
        SharedHighlightRestore.applyStoredHighlights({
            container: this.#container,
            highlights: this.#highlights,
            document,
            NodeFilter,
            onClick: (groupId, page, event) => this.#handleHighlightClick(groupId, page, event),
        }, pageNum);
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
            container.style.cssText = `height: ${viewport.height}px; width: 100%; display: flex; justify-content: safe center; align-items: flex-start; position: relative; overflow: visible;`;
            wrapper.style.margin = '0 auto';
            container.dataset.baseHeight = viewport.height;
            wrapper.appendChild(canvas);
            container.appendChild(wrapper);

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
            container.innerHTML = `<div style="color: red; padding: 20px;">Sayfa ${pageNum} yüklenemedi</div>`;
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
        container.appendChild(div);

        // Basit linkService: PDF.js annotation katmanının beklediği arayüz
        const linkService = {
            goToDestination: (dest) => {
                try {
                    const ref = Array.isArray(dest) ? dest[0] : dest;
                    this.#pdf.getPageIndex(ref).then(idx => this.goToPage(idx + 1)).catch(() => {});
                } catch (e) {}
            },
            openExternal: (url) => {
                try {
                    const u = new URL(url, window.location.href);
                    if (u.protocol === 'http:' || u.protocol === 'https:') {
                        window.electronAPI?.openExternal?.(u.toString());
                    }
                } catch (e) {}
            }
        };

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
    }

    // #13 derin bağlantı: hedef vurgunun sayfasına gider, vurguyu kaydırıp kısa süre yanıp söndürür.
    focusHighlight(groupId) {
        const h = this.#highlights.find(item => item.groupId === groupId);
        if (!h) return false;
        this.goToPage(h.page);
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
        this.#pdf.getPage(1).then(page => {
            // Döndürmede genişlik ile yükseklik yer değiştirir: viewport rotasyonsuz
            // alınırsa 90°/270°'de sayfa yanlış ölçeklenir.
            const viewport = page.getViewport({ scale: 1.0, rotation: this.#rotation });
            this.#zoom = SharedPdfView.clampZoom((containerWidth / viewport.width) * 0.95);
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
        this.#pdf.getPage(1).then(page => {
            const viewport = page.getViewport({ scale: 1.0, rotation: this.#rotation });
            const scale = Math.min(containerWidth / viewport.width, containerHeight / viewport.height) * 0.95;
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
            const baseDims = [];
            for (const container of containers) {
                const pageNum = parseInt(container.dataset.page);
                const page = await this.#pdf.getPage(pageNum);
                const vp = page.getViewport({ scale: this.#zoom, rotation: this.#rotation });
                container.style.height = `${vp.height}px`;
                container.dataset.baseHeight = vp.height / this.#zoom;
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
        if (!trLower(matchedText).includes(trLower(query))) {
            issues.push(`Text mismatch: expected "${query}", got "${matchedText}"`);
        }
        
        // Check 2: Length consistency (allowing for case differences)
        if (Math.abs(matchedText.length - query.length) > 2) {
            issues.push(`Length mismatch: query=${query.length}, matched=${matchedText.length}`);
        }
        
        // Check 3: Character similarity
        const similarity = this.#calculateSimilarity(trLower(matchedText), trLower(query));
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
        // Not listesinden veya sayfadaki vurgudan açıldığında vurgunun sayfasına git
        if (!isNew && stored.page && stored.page !== this.#currentPage) {
            this.goToPage(stored.page);
        }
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

    // EPUB modunda Notlar sekmesini başka bir fonksiyon doldurur (BookReaderApp).
    setNotesOverride(fn) {
        this.#notesOverride = typeof fn === 'function' ? fn : null;
    }

    #renderNotesPanel() {
        const list = document.querySelector('.sidebar .notes-list');
        if (!list) return;
        list.replaceChildren();
        // Bozuk kayıt karantinadayken kurtarma satırı en üstte durur.
        if (this.#highlightsLoadFailed) {
            list.appendChild(this.#quarantineRow());
            if (!this.#highlights.length) return;
        }
        // Tüm vurgular listelenir (notu olmayanlar da); boş durum yalnızca hiç vurgu yokken gösterilir.
        // Numaralar tüm listeden türetilir, sonra renk filtresi uygulanır: filtre numarayı değiştirmez.
        const items = SharedHighlightColors.filter(SharedNotes.withNumbers(this.#highlights), this.#notesFilter);
        if (!items.length) {
            const empty = document.createElement('div');
            empty.className = 'note-item';
            empty.textContent = this.#highlights.length
                ? 'Seçili renkte vurgu yok.'
                : 'Henüz vurgu yok. PDF\'de metin seçip vurgulayın; not yazmak için vurguya tıklayın.';
            list.appendChild(empty);
            return;
        }
        items.forEach(h => {
            const item = document.createElement('div');
            item.className = 'note-item' + (h.groupId === this.#editingNoteGroup ? ' active' : '');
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
    }

    // Sayfadaki vurguya tıklanınca menü açılır: notlu vurguda "Notu aç", notsuzda "Not ekle".
    // Böylece sayfadan not yazmaya giriş var ve silme bloklayan onay sormuyor.
    #handleHighlightClick(groupId, pageNum, event) {
        const stored = this.#highlights.find(h => h.groupId === groupId);
        if (stored) this.#showHighlightMenu(stored, pageNum, event);
    }

    // Silme politikası tek: her yol (vurgu menüsü, Notlar panelindeki ×, "tümünü sil")
    // #deleteHighlightGroup üzerinden geçer. Silme anında kalıcı değildir:
    // grup bellekte tutulur ve durum satırındaki "Geri al" ile geri yazılır. Yeni bir vurgu
    // eklendiğinde, kitap kapandığında veya süre dolduğunda geri alma düşer.
    #deleteHighlightGroup(groupId, { remember = true } = {}) {
        const removed = (this.#highlights || []).filter(h => h.groupId === groupId);
        if (!removed.length) return null;
        this.#highlights = SharedNotes.removeGroup(this.#highlights, groupId);
        if (this.#editingNoteGroup === groupId) {
            this.#editingNoteGroup = null;
            const input = document.getElementById('note-input');
            if (input) input.value = '';
        }
        this.#saveHighlights();
        this.#pagesRendered.forEach(page => this.#applyStoredHighlights(page));
        this.#renderNotesPanel();
        if (remember) this.#rememberDeletedHighlights(removed);
        console.log(`[PDFViewer] Highlight group deleted: ${groupId}`);
        return removed;
    }

    // Silinen vurgu gruplarını kısa süre bellekte tutar ve "Geri al" bağlantısını gösterir.
    // Tanılama/test: bekleyen "Geri al" kayıtlarını döndürür (kopya).
    getDeletedHighlights() {
        return this.#deletedHighlights.slice();
    }

    #rememberDeletedHighlights(removed) {
        this.#deletedHighlights = [...removed, ...this.#deletedHighlights];
        this.#scheduleUndoExpiry();
        this.#renderUndoAffordance();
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
        this.#renderUndoAffordance();
    }

    // Son silmeyi geri yazar: kayıt listesi eski hâline döner, sayfalar ve panel yeniden çizilir.
    undoDeleteHighlights() {
        if (!this.#deletedHighlights.length) return false;
        const restored = this.#deletedHighlights;
        this.#clearUndo();
        const existing = new Set(this.#highlights.map(h => h.groupId));
        const back = restored.filter(h => !existing.has(h.groupId));
        if (!back.length) return false;
        this.#highlights = [...this.#highlights, ...back];
        this.#saveHighlights();
        this.#pagesRendered.forEach(page => this.#applyStoredHighlights(page));
        this.#renderNotesPanel();
        this.#setNotesStatus(window.I18n?.t?.('notes.undo.done') || 'Vurgu geri alındı.');
        return true;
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
            this.#setNotesStatus('Karantinada kurtarılabilir vurgu yok.');
            return 0;
        }
        this.#highlights = salvaged.map((h, i) =>
            (h.groupId ? h : { ...h, groupId: `h-legacy-${h?.page ?? 'x'}-${i}` }));
        this.#highlightsLoadFailed = false;
        this.#renderNotesPanel();
        this.#pagesRendered.forEach(page => this.#applyStoredHighlights(page));
        if (this.#saveHighlights()) this.#setNotesStatus('Vurgular karantinadan kurtarıldı.');
        return this.#highlights.length;
    }

    // Notlar panelindeki kurtarma satırı: karantinadaki kayıttan okunabilen vurguları geri yükler.
    #quarantineRow() {
        const row = document.createElement('div');
        row.className = 'note-item quarantine';
        row.textContent = 'Bozuk vurgu kaydı karantinada.';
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
    #showHighlightMenu(stored, pageNum, event) {
        const groupId = stored.groupId;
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
        const openItem = makeItem(stored.note ? 'Notu aç' : 'Not ekle', () => {
            openSidebarTab('notes');
            this.#openNoteEditor(groupId);
        });
        // #13: bu vurguya gotüren paylaşılabilir derin bağlantı (epubviewer://...&highlight=<groupId>)
        const linkItem = makeItem('Bağlantıyı kopyala', () => {
            const link = SharedDeepLink.build(this.#bookId, { page: pageNum, highlight: groupId });
            if (link && navigator.clipboard?.writeText) {
                navigator.clipboard.writeText(link).then(
                    () => this.#setNotesStatus('Vurgu bağlantısı panoya kopyalandı'),
                    () => this.#setNotesStatus('Panoya yazılamadı')
                );
            } else {
                this.#setNotesStatus('Bağlantı üretilemedi');
            }
        });
        menu.append(openItem, linkItem, makeItem('Vurguyu sil', () => this.#deleteHighlightGroup(groupId)));

        menu.style.left = `${Math.max(8, Math.min(event?.clientX ?? 0, window.innerWidth - 150))}px`;
        menu.style.top = `${Math.max(8, Math.min(event?.clientY ?? 0, window.innerHeight - 110))}px`;
        (document.querySelector('.app') || document.body).appendChild(menu);
        this.#highlightMenu = menu;
        openItem.focus();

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
            alert('Dışa aktarılacak vurgu yok.');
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
            setStatus('Dışa aktarılacak vurgu yok');
            return { success: false, error: 'vurgu yok' };
        }
        if (!window.electronAPI?.exportHighlightsFile) {
            setStatus('Dışa aktarma kullanılamıyor');
            return { success: false, error: 'API yok' };
        }
        const defaultName = SharedHighlightExport.defaultFileName(this.#pdfFileName || 'kitap', format);
        setStatus('Kaydediliyor...');
        const result = await window.electronAPI.exportHighlightsFile(content, defaultName);
        if (result?.success) setStatus('Dışa aktarıldı');
        else if (!result?.canceled) setStatus('Dışa aktarma hatası');
        return result;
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
            setStatus('PDF açık değil');
            return;
        }
        if (!this.#highlights.length) {
            setStatus('Dışa aktarılacak vurgu yok');
            return;
        }
        if (!save) {
            setStatus('Dışa aktarma kullanılamıyor');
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

            const numbered = SharedNotes.withNumbers(this.#highlights);
            const summary = [...this.#highlights]
                .sort((a, b) => a.page - b.page)
                .map(highlight => ({
                    page: highlight.page,
                    text: highlight.text,
                    note: highlight.note || '',
                    label: SharedHighlightColors.normalizeLabel(highlight.label),
                    color: SharedHighlightColors.normalize(highlight.color),
                    number: numbered.find(item => item.groupId === highlight.groupId)?.number || 0,
                }));

            const result = await save(this.#sourceBytes, {
                fileName: this.#pdfFileName,
                annotations,
                summary,
            });
            if (result?.canceled) setStatus('İptal edildi');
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
        this.#renderNotesPanel();
        this.#rememberDeletedHighlights(removed);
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
            this.#setNotesStatus('Bozuk vurgu kaydı: yeni değişiklikler kaydedilmiyor (veri karantinada).');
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
        const input = window.prompt('Yazdırılacak sayfa aralığı (örn. 1-3, 5, 8-10 — boş bırakırsanız tüm sayfaler yazdırılır):', '');
        if (input === null) return; // kullanıcı iptal etti
        const { ranges, error } = SharedPrintRange.parse(input, this.#totalPages);
        if (error) {
            alert(`Geçersiz sayfa aralığı: "${error}" (örn. 1-3, 5, 8-10 kullanın)`);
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
            alert('Yazdırma hatası: ' + error.message);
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

class BookReaderApp {
    #library = null;
    #pdfLoadToken = 0; // #loadPdf çağrıları arasında sıra: eski yükleme sonucu ezilmesin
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

        this.#bindEpubLocation();
        this.#bindDropZone();
        this.#bindCrashRecovery();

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
    }

    async #loadEpub(book) {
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

            // Restore position if available
            if (book.lastPosition && book.lastPosition.cfi) {
                setTimeout(() => {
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

    // EPUB silme politikası PDF ile aynı: onay penceresi yok; son silme 12 saniye "Geri al" ile döner.
    // Bozuk kayıtta üzerine yazmaz (karantinadaki ham veri korunur).
    #deleteEpubHighlight(bookId, cfi) {
        const cur = SharedEpubHighlights.load(Storage, bookId);
        if (cur.corrupt) { setEpubHighlightStatus(cur.error); return false; }
        const next = SharedEpubHighlights.remove(cur.list, cfi);
        if (next.length === cur.list.length) return false;
        const saved = SharedEpubHighlights.save(Storage, bookId, next);
        if (!saved.ok) { setEpubHighlightStatus(saved.error); return false; }
        if (this.#epubUndoTimer) clearTimeout(this.#epubUndoTimer);
        this.#epubUndo = { bookId, list: cur.list };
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
    }

    // Son EPUB silmesini geri yazar: liste eski hâline döner, bölüm ve panel yeniden çizilir.
    undoEpubDelete() {
        const pending = this.#epubUndo;
        this.#clearEpubUndo();
        if (!pending) return false;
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
        if (!status || !this.#epubUndo) return;
        const t = (key, fallback) => window.I18n?.t?.(key) || fallback;
        status.textContent = t('notes.deleted', 'Vurgu silindi.');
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
        // Renk filtresi PDF notas paneliyle aynı davranışla uygulanır (#notesFilter).
        const list = SharedHighlightColors.filter(res.list, this.#notesFilter);
        listEl.replaceChildren();
        if (!list.length) {
            const empty = document.createElement('div');
            empty.className = 'notes-empty';
            empty.textContent = res.list.length
                ? 'Seçili renkte vurgu yok.'
                : 'Henüz vurgu yok';
            listEl.appendChild(empty);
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
        if (strip.hidden) return;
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
            main.setAttribute('role', 'tab');
            main.setAttribute('aria-selected', String(String(tab.id) === activeId));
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
        // Kurulum: indirilmediyse main indirir (pending); indirilmişse quitAndInstall.
        const doInstall = async () => {
            const r = await window.electronAPI?.installUpdate?.().catch(() => null);
            if (r?.pending) {
                window.showToast?.('info', toastText('notify.update.downloading', null, 'Güncelleme indiriliyor…'));
            } else if (r && !r.success) {
                window.showToast?.('error', toastText('notify.error', { error: r.error || '' }));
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
        const runCheck = async ({ silent = false } = {}) => {
            if (!window.electronAPI?.checkForUpdates) return;
            try {
                const result = await window.electronAPI.checkForUpdates();
                if (!result.configured) {
                    if (status) status.textContent = result.reason || 'Güncelleme kanalı yapılandırılmadı.';
                    if (install) install.hidden = true;
                } else if (result.error) {
                    if (status) status.textContent = `Hata: ${result.error}`;
                    if (!silent) window.showToast?.('error', toastText('notify.error', { error: result.error }, `Hata: ${result.error}`));
                } else if (result.available) {
                    if (status) status.textContent = `Sürüm ${result.version} hazır.`;
                    if (install) install.hidden = false;
                    window.showToast?.('info', toastText('notify.update.available', { version: result.version }, `Yeni sürüm hazır: ${result.version}`), {
                        action: { label: toastText('notify.update.install', null, 'Yükle'), fn: () => doInstall() },
                        ttlMs: 0,
                    });
                } else {
                    if (status) status.textContent = 'Güncel sürümdesiniz.';
                    if (!silent) window.showToast?.('success', toastText('notify.update.upToDate', null, 'Güncel sürümdesiniz.'));
                }
            } catch (err) {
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
            window.showToast?.('error', toastText('notify.error', { error: info?.error || '' }));
        });
        // Açılışta sessiz denetim (kullanıcı kapatmadıysa): yalnızca sonuç varsa bildirir.
        if (autoBox?.checked) {
            setTimeout(() => { runCheck({ silent: true }).catch(() => {}); }, 3000);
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
        document.getElementById('backup-encrypt-check')?.addEventListener('change', (e) => {
            const input = document.getElementById('backup-password');
            if (input) input.hidden = !e.target.checked;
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
            const raw = JSON.parse(await file.text());
            const backupData = raw?.format === SharedBackupCrypto.ENCRYPTED_FORMAT
                ? await SharedBackupCrypto.decryptEnvelope(
                    raw,
                    document.getElementById('backup-password')?.value || '',
                )
                : raw;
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

    // Mevcut konum yer imli mi kontrol eder
    isBookmarked() {
        const book = this.#currentBook;
        if (!book?.id) return false;
        const pos = book.lastPosition || {};
        return this.#bookmarkList().some(b =>
            (pos.page && b.page === pos.page) || (pos.cfi && b.cfi === pos.cfi));
    }

    // Mevcut konumu yer imine ekler veya varsa siler (toggle). Dönüş: { added: bool }
    toggleBookmark() {
        const book = this.#currentBook;
        if (!book?.id || !window.SharedBookmarks) return { added: false };
        const pos = book.lastPosition || {};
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

    #tickReadingStats() {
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
        try { appVersion = await window.electronAPI?.getAppVersion?.() || null; } catch { /* yoksay */ }
        try { books = (await this.#library?.getAllBooks?.()) || []; } catch { /* yoksay */ }
        return SharedDiagnostics.buildDiagnostics({
            app: {
                version: appVersion,
                platform: navigator.platform || null,
                arch: navigator.userAgentData?.architecture || null,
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
}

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
// Hem ana belge (PDF) hem EPUB iframe içinde çalışır.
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
