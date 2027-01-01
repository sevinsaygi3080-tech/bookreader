// Library Module - IndexedDB + Book Library UI
// Handles book storage, retrieval, cover extraction, and library view

const DB_NAME = 'BookLibrary';
const DB_VERSION = 4; // v4: normalizeTitle / normalizeAuthor indeksleri (arama+sıralama)
const STORE_NAME = 'books';
const FILE_STORE = 'bookFiles'; // Y16: kitap verisi (ArrayBuffer) ayrı store'da
const OCR_STORE = 'ocrText';    // OCR: anahtar "bookId:page", değer {words,text,width,height}

// Kart şablonunda kullanılan HTML kaçışı (K2)
function libEscapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Arama/sıralama için metin normalizasyonu: Türkçe küçük harf, aksan sadeleştirme,
// boşluk kırpma. İndeks anahtarı olarak kullanılır (IndexedDB anahtarı olabilmesi için
// boş dize '~' ile değiştirilir: boş dize geçerli bir anahtar değildir).
function libNormalizeText(value) {
    const text = String(value ?? '')
        .toLocaleLowerCase('tr')
        .replace(/ı/g, 'i')
        .replace(/ş/g, 's')
        .replace(/ğ/g, 'g')
        .replace(/ü/g, 'u')
        .replace(/ö/g, 'o')
        .replace(/ç/g, 'c')
        .replace(/â/g, 'a')
        .replace(/î/g, 'i')
        .replace(/û/g, 'u')
        .trim();
    return text || '~';
}

class BookLibrary {
    #db = null;
    #containerEl = null;
    #onBookOpen = null;
    #editingBookId = null;
    #editingSnapshot = null; // panel açılışındaki değerler (kirli denetimi için)
    #globalSearchAbort = null;
    #globalSearchBooks = new Map();
    #globalSearchResults = []; // son kitaplık geneli arama sonuçları (dışa aktarma için)
    #globalSearchQuery = '';
    #editingBookIdentifier = null; // düzenleme panelindeki kitabın ISBN/DOI'si (zenginleştirme için)
    #searchIndex = null; // lazy: SharedSearchIndex (kalıcı sayfa metni endeksi)

    constructor(containerSelector, onBookOpen) {
        this.#containerEl = document.querySelector(containerSelector);
        this.#onBookOpen = onBookOpen;
    }

    // i18n yardımcısı: sözlükten çevirir, {degisken} yer tutucularını doldurur.
    #t(key, vars) {
        let s = window.I18n?.t?.(key) || key;
        if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
        return s;
    }

    async init() {
        await this.#openDB();
        this.#setupLibraryUI();
        await this.reconcileTomlMetadata();
        await this.renderLibrary();
        this.#scheduleHashBackfill();
    }

    #coverObserver = null; // kitaplık kapakları için IntersectionObserver
    // Sanallaştırma: yalnızca görünen kartlar DOM'da tutulur (5000 kitapta 15.000 düğüm
    // yerine ~60 kart). Kart yüksekliği sabit varsayılır (kapak 2/3 + bilgi satırları).
    #virtual = null; // { books, grid, cardH, cols, start, end }
    #virtualObserver = null;
    #virtualCardH = 0; // ölçülen kart adımı (yükseklik + satır aralığı)
    #virtualPadTop = 0; // ızgaranın üst iç boşluğu (kaydırma konumu korunurken)
    #navFocusId = null; // klavye gezinmesinin hedef kitabı (roving tabindex giriş noktası)
    #navFocusSeq = 0; // odak taşıma yarışlarını sıraya koyar (son istek kazanır)
    #selectedIds = new Set(); // toplu seçim kimlikleri (sanallaştırma penceresinde de korunur)
    #coverCache = new Map(); // kapak blob anahtarı -> base64 (kitap başına tekrar çevrilmesin)
    #generatedCoverCache = new Map(); // kitap kimliği -> üretilmiş kapak data URL (kart başına bir kez)
    #metaCache = null; // books store metaverisi (kapak blob'u hariç)
    #metaCacheDirty = true; // liste değişti mi (ekleme/silme/güncelleme sonrası true)
    #booksWithCover = new Set(); // kapağı olan kitap kimlikleri
    #trashMode = false; // çöp kutusu görünümü açık mı
    #viewsOpen = false; // görünüm çipleri satırı Araçlar menüsünden açılır (varsayılan kapalı)
    #trashPurgeChecked = false; // süresi dolan çöp kayıtları bu oturumda temizlendi mi
    #tomlToastAt = 0; // son TOML hata toast'ı zamanı (ardışık hataları bastırır)
    #renamingTag = null; // yeniden adlandırma panelinin açık olduğu etiket
    #smartList = null; // seçili akıllı liste kuralı (görünüm durumu ile kaydedilir/geri yüklenir)
    #hashBackfillStarted = false; // eksik fileHash geri doldurma tamamlandı/başladı mı
    #hashBackfillScheduled = false; // geri doldurma boşta çalıştırma kuyruğa alındı mı

    // Eksik fileHash kayıtlarını boşta, küçük parçalar halinde doldurur (bir kez/oturum).
    #scheduleHashBackfill() {
        if (this.#hashBackfillStarted || this.#hashBackfillScheduled) return;
        const run = () => { this.backfillFileHashes().catch(() => {}); };
        if (typeof requestIdleCallback === 'function') {
            this.#hashBackfillScheduled = true;
            requestIdleCallback(() => run(), { timeout: 4000 });
        } else if (typeof setTimeout === 'function') {
            this.#hashBackfillScheduled = true;
            setTimeout(run, 1500);
        }
        // Zamanlayıcı yoksa (kısıtlı ortam) otomatik çalıştırma atlanır; elle çağrılabilir.
    }

    async backfillFileHashes({ budget = 200, signal = null, force = false } = {}) {
        if (this.#hashBackfillStarted && !force) return { scanned: 0, filled: 0, skipped: 0 };
        this.#hashBackfillStarted = true;
        if (!globalThis.crypto?.subtle?.digest) return { scanned: 0, filled: 0, skipped: 0 };
        let books;
        try { books = await this.getAllBooks(); } catch { return { scanned: 0, filled: 0, skipped: 0 }; }
        const known = new Set(books.map(b => b?.fileHash).filter(Boolean));
        const candidates = books.filter(b => b && !b.fileHash && !b.needsFile);
        let scanned = 0, filled = 0, skipped = 0;
        for (let i = 0; i < candidates.length; i++) {
            if (signal?.aborted) { this.#hashBackfillStarted = false; break; } // iptal: sonraki oturum/çağrı tekrar deneyebilir
            const meta = candidates[i];
            scanned++;
            try {
                const file = await this.#getBookFile(meta.id);
                let raw = file?.data;
                if (ArrayBuffer.isView(raw)) raw = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
                const isBuf = raw instanceof ArrayBuffer || Object.prototype.toString.call(raw) === '[object ArrayBuffer]';
                if (!isBuf) { skipped++; continue; }
                const hash = await BookLibrary.computeFileHash(raw);
                if (!hash) { skipped++; continue; }
                if (known.has(hash)) { skipped++; continue; } // çakışma: veri silinmez
                const fresh = await this.#getBookMeta(meta.id);
                if (!fresh || fresh.fileHash || fresh.needsFile) { skipped++; continue; }
                fresh.fileHash = hash;
                if (!fresh.fileSize) fresh.fileSize = raw.byteLength;
                await this.#putBookMeta(fresh);
                known.add(hash);
                filled++;
            } catch {
                skipped++;
            }
            if ((i + 1) % budget === 0) {
                await new Promise(r => setTimeout(r, 0));
            }
        }
        if (filled) this.#metaCacheDirty = true;
        return { scanned, filled, skipped };
    }

    // Kitaplık sağlık denetimi: tarar, eksik özetleri doldurmayı dener, disk varlığını doğrular ve özet döndürür.
    async checkLibraryHealth() {
        let books;
        try { books = await this.getAllBooks(); } catch { books = []; }
        let report = BookLibrary.scanLibraryHealth(books);
        let repairedHashes = 0;
        if (report.missingHash.length) {
            const before = report.missingHash.length;
            try { await this.backfillFileHashes({ force: true }); } catch {}
            try { books = await this.getAllBooks(); } catch {}
            report = BookLibrary.scanLibraryHealth(books);
            repairedHashes = Math.max(0, before - report.missingHash.length);
        }
        // Orijinal kaynak dosyanın diskte hâlâ durup durmadığını kontrol et (yalnızca varlık; içerik okunmaz).
        const pathsToCheck = (Array.isArray(books) ? books : [])
            .filter((b) => b && !b.deleted && !b.needsFile && typeof b.filePath === 'string' && b.filePath)
            .map((b) => b.filePath);
        if (pathsToCheck.length && typeof window.electronAPI?.checkFilePaths === 'function') {
            try {
                const res = await window.electronAPI.checkFilePaths(pathsToCheck);
                const existing = res?.existing && typeof res.existing === 'object' ? res.existing : null;
                if (existing) {
                    // Yalnızca main'in açıkça "yok" dediği yolları eksik say; bilinmeyen/atlanmış yolları koru.
                    const existingPaths = new Set(pathsToCheck.filter((p) => existing[p] !== false));
                    report = BookLibrary.scanLibraryHealth(books, { existingPaths });
                }
            } catch { /* varlık kontrolü isteğe bağlı; başarısızsa raporu bloklamaz */ }
        }
        // Eksik dosya yollarını kullanıcı onayıyla needsFile olarak işaretleyerek arama/vurgu
        // tarafını güvenli biçimde devre dışı bırak (yalnızca etkileşimli ortamda).
        if (report.missingFile.length && typeof window?.confirm === 'function') {
            const ok = window.confirm(this.#t('lib.health.repairPrompt', { count: report.missingFile.length }));
            if (ok) {
                for (const id of report.missingFile) {
                    try {
                        const meta = await this.#getBookMeta(id);
                        if (meta) { meta.needsFile = true; await this.#putBookMeta(meta); }
                    } catch { /* tek kayıt hatası akışı durdurmaz */ }
                }
                this.#metaCacheDirty = true;
                try { books = await this.getAllBooks(); } catch {}
                report = BookLibrary.scanLibraryHealth(books, { existingPaths: new Set() });
            }
        }
        const parts = [];
        if (report.needsFile.length) parts.push(this.#t('lib.health.needsFile', { count: report.needsFile.length }));
        if (report.missingFile.length) parts.push(this.#t('lib.health.missingPath', { count: report.missingFile.length }));
        if (report.missingHash.length) parts.push(this.#t('lib.health.missingHash', { count: report.missingHash.length }));
        if (report.missingTitle.length) parts.push(this.#t('lib.health.missingTitle', { count: report.missingTitle.length }));
        if (report.duplicateHashes.length) parts.push(this.#t('lib.health.duplicates', { count: report.duplicateHashes.length }));
        if (!parts.length) {
            window.showToast?.('success', repairedHashes
                ? this.#t('lib.health.okRepaired', { total: report.total, count: repairedHashes })
                : this.#t('lib.health.ok', { total: report.total }));
        } else {
            window.showToast?.('info', this.#t('lib.health.problems', { summary: parts.join(', ') }));
        }
        return report;
    }

    #openDB() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);

            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
                this.#db = request.result;
                resolve();
            };

            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                const tx = event.target.transaction;
                let store;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    store = db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
                    store.createIndex('title', 'title', { unique: false });
                    store.createIndex('addedAt', 'addedAt', { unique: false });
                } else {
                    store = tx.objectStore(STORE_NAME);
                }
                // Eski kayıtlarda normalize alanları yok: upgrade transaction'ı içinde
                // tek seferde doldurulur (indeksler ancak bu bittikten sonra tutarlı olur).
                if (event.oldVersion > 0 && event.oldVersion < 4) {
                    // İndeks oluşturulmadan ÖNCE var olan kayıtlar doldurulur; aksi halde
                    // IndexedDB yeni indeksi bu transaction içinde eski kayıtlar için
                    // hesaplamaz.
                    const cursorRequest = store.openCursor();
                    cursorRequest.onsuccess = (e) => {
                        const cursor = e.target.result;
                        if (!cursor) return;
                        const record = cursor.value;
                        const title = libNormalizeText(record.title);
                        const author = libNormalizeText(record.author);
                        if (record.normalizeTitle !== title || record.normalizeAuthor !== author) {
                            cursor.update({ ...record, normalizeTitle: title, normalizeAuthor: author });
                        }
                        cursor.continue();
                    };
                }
                // v4: arama ve başlık sıralaması için normalize edilmiş indeksler.
                // (Türkçe küçük harf + sadeleştirilmiş aksan.) Yukarıdaki doldurma
                // bittikten sonra oluşturulur ki mevcut kayıtlar da indekste yer alsın.
                if (!store.indexNames.contains('normalizeTitle')) {
                    store.createIndex('normalizeTitle', 'normalizeTitle', { unique: false });
                }
                if (!store.indexNames.contains('normalizeAuthor')) {
                    store.createIndex('normalizeAuthor', 'normalizeAuthor', { unique: false });
                }
                if (!db.objectStoreNames.contains(FILE_STORE)) {
                    db.createObjectStore(FILE_STORE, { keyPath: 'id' });
                }
                if (!db.objectStoreNames.contains(OCR_STORE)) {
                    db.createObjectStore(OCR_STORE);
                }
                // Y16: v1'de veri meta kaydın içindeydi; her kaydın verisi ayrı store'a taşınır
                if (event.oldVersion > 0 && event.oldVersion < 2) {
                    const files = tx.objectStore(FILE_STORE);
                    store.openCursor().onsuccess = (e) => {
                        const cursor = e.target.result;
                        if (!cursor) return;
                        const record = cursor.value;
                        if (record.data !== undefined) {
                            files.put({ id: record.id, data: record.data });
                            const meta = { ...record };
                            delete meta.data;
                            cursor.update(meta);
                        }
                        cursor.continue();
                    };
                }
            };
        });
    }

    // Sanallaştırılmış ızgarada şu an DOM'da olan kitaplar (seçim/toplu işlem için).
    // Yüklenmemiş kartlar için kayıt `books` dizisinde durur; seçim kutuları DOM'da
    // olmadığından toplu işlem yalnızca yüklü kartları kapsar (kullanıcıya görünenler).
    #visibleBooks() {
        return this.#virtual?.books?.slice(this.#virtual.start, this.#virtual.end) || [];
    }

    #setupLibraryUI() {
        if (!this.#containerEl) return;

        this.#containerEl.innerHTML = window.LibraryTemplate?.html || '';
        // Kitaplık şablonu JS ile kurulduğu için çeviriyi şablona uygula
        window.I18n?.applyDom(this.#containerEl);

        const addBtn = this.#containerEl.querySelector('#library-add-btn');
        addBtn?.addEventListener('click', () => this.#handleAddBook());
        this.#containerEl.querySelector('#library-url-add-btn')?.addEventListener('click', () => this.addBookFromUrl());
        this.#containerEl.querySelector('#library-url-input')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') this.addBookFromUrl();
        });

        // Araçlar menüsü: dışarı tıklama / Escape ile kapanır; eylem düğmeleri menüyü kapatır.
        // Girdi ve onay kutuları (şifre ayarları) menüyü açık tutar.
        const toolsBtn = this.#containerEl.querySelector('#library-tools-btn');
        const toolsMenu = this.#containerEl.querySelector('#library-tools-menu');
        toolsBtn?.addEventListener('click', () => {
            const open = !!toolsMenu && toolsMenu.hidden;
            if (toolsMenu) toolsMenu.hidden = !open;
            toolsBtn.setAttribute('aria-expanded', String(open));
            if (open) toolsMenu?.querySelector('input:not([hidden]), button')?.focus();
        });
        // Görünüm çipleri satırı varsayılan kapalı; Araçlar menüsünden açılır/kapanır.
        this.#containerEl.querySelector('#library-views-toggle')?.addEventListener('click', (e) => {
            this.#viewsOpen = !this.#viewsOpen;
            e.currentTarget?.setAttribute('aria-expanded', String(this.#viewsOpen));
            this.#renderLibraryViews();
        });
        toolsMenu?.addEventListener('click', (e) => {
            if (e.target.closest?.('button.library-add-btn')) this.#closeToolsMenu(true);
        });
        // stopPropagation yerine hedef kontrolü: diğer global click işleyicileri
        // (bağlam menüsü vb.) düğme tıklamasını görmeye devam etsin.
        document.addEventListener('click', (e) => {
            if (e.target.closest?.('.library-tools')) return;
            this.#closeToolsMenu();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !toolsMenu?.hidden) {
                e.preventDefault();
                this.#closeToolsMenu(true);
            }
        });

        // Kütüphane arama ve sıralama
        this.#containerEl.querySelector('#library-search')?.addEventListener('input', () => this.renderLibrary());
        // Bağlantı: kitap aramasında Enter, aynı sorguyu içerik aramasına taşır (#etiket ayrı kalır).
        this.#containerEl.querySelector('#library-search')?.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            const q = e.target.value.trim();
            if (!q || q.startsWith('#')) return;
            const globalInput = this.#containerEl.querySelector('#library-global-search');
            if (globalInput) globalInput.value = q;
            this.#runGlobalSearch();
        });
        // Kitap içi arama paneli varsayılan kapalı; düğmeyle açılır/kapanır.
        const globalSearchToggle = this.#containerEl.querySelector('#library-global-search-toggle');
        const globalSearchPanel = this.#containerEl.querySelector('#library-global-search-panel');
        const syncGlobalAria = () => globalSearchToggle?.setAttribute('aria-expanded',
            String(!(globalSearchPanel?.hidden ?? true)));
        globalSearchToggle?.addEventListener('click', () => {
            if (!globalSearchPanel) return;
            globalSearchPanel.hidden = !globalSearchPanel.hidden;
            syncGlobalAria();
            if (!globalSearchPanel.hidden) globalSearchPanel.querySelector('input')?.focus();
        });
        this.#containerEl.querySelector('#library-global-search-btn')?.addEventListener('click', () => this.#runGlobalSearch());
        this.#containerEl.querySelector('#library-global-export-md')?.addEventListener('click', () => this.#exportGlobalResults('md'));
        this.#containerEl.querySelector('#library-global-export-csv')?.addEventListener('click', () => this.#exportGlobalResults('csv'));
        this.#containerEl.querySelector('#library-global-search')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') this.#runGlobalSearch();
        });
        this.#containerEl.querySelector('#library-global-search-cancel')?.addEventListener('click', () => this.#globalSearchAbort?.abort());
        this.#containerEl.querySelector('#library-global-search-close')?.addEventListener('click', () => {
            this.#globalSearchAbort?.abort();
            const panel = this.#containerEl.querySelector('#library-global-search-panel');
            if (panel) panel.hidden = true;
            this.#containerEl.querySelector('#library-global-search-toggle')
                ?.setAttribute('aria-expanded', 'false');
        });
        this.#containerEl.querySelector('#library-sort')?.addEventListener('change', () => this.renderLibrary());
        this.#containerEl.querySelector('#library-format-filter')?.addEventListener('change', () => this.renderLibrary());

        // Etiket çipleri: çiğe tık '#etiket' filtresi uygular; kalem simgesi yeniden adlandırma panelini açar.
        this.#containerEl.querySelector('#library-tags')?.addEventListener('click', (e) => {
            const renameBtn = e.target.closest?.('[data-tag-rename]');
            if (renameBtn) { this.#openTagRename(renameBtn.dataset.tagRename); return; }
            const filterBtn = e.target.closest?.('[data-tag-filter]');
            if (filterBtn) {
                const search = this.#containerEl.querySelector('#library-search');
                if (search) search.value = `#${filterBtn.dataset.tagFilter}`;
                this.renderLibrary();
            }
        });
        this.#containerEl.querySelector('#tag-rename-save')?.addEventListener('click', () => this.#saveTagRename());
        this.#containerEl.querySelector('#tag-rename-cancel')?.addEventListener('click', () => this.#closeTagRename());
        this.#containerEl.querySelector('#tag-rename-new')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') this.#saveTagRename();
            else if (e.key === 'Escape') this.#closeTagRename();
        });

        // Kayıtlı görünümler: çiğe tık durumu uygular, × kaydı siler; kayıt paneli ad ister.
        this.#containerEl.querySelector('#library-views-chips')?.addEventListener('click', (e) => {
            const smartBtn = e.target.closest?.('[data-smart-rule]');
            if (smartBtn) { this.setSmartList(this.#smartList === smartBtn.dataset.smartRule ? null : smartBtn.dataset.smartRule); return; }
            const removeBtn = e.target.closest?.('[data-view-remove]');
            if (removeBtn) { this.#removeLibraryView(removeBtn.dataset.viewRemove); return; }
            const applyBtn = e.target.closest?.('[data-view-name]');
            if (applyBtn) {
                const api = window.SharedLibraryViews;
                const view = api?.findView?.(api.load(this.#libraryViewStorage()), applyBtn.dataset.viewName);
                if (view) this.#applyLibraryView(view);
            }
        });
        this.#containerEl.querySelector('#library-views-save-open')?.addEventListener('click', () => {
            const panel = this.#containerEl.querySelector('#library-view-save-panel');
            if (!panel) return;
            panel.hidden = !panel.hidden;
            if (!panel.hidden) {
                const status = this.#containerEl.querySelector('#library-view-status');
                if (status) status.textContent = '';
                this.#containerEl.querySelector('#library-view-name')?.focus();
            }
        });
        this.#containerEl.querySelector('#library-view-save-confirm')?.addEventListener('click', () => this.#saveCurrentView());
        this.#containerEl.querySelector('#library-view-save-cancel')?.addEventListener('click', () => {
            const panel = this.#containerEl.querySelector('#library-view-save-panel');
            if (panel) panel.hidden = true;
        });
        this.#containerEl.querySelector('#library-view-name')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') this.#saveCurrentView();
            else if (e.key === 'Escape') this.#containerEl.querySelector('#library-view-save-panel').hidden = true;
        });

        // Toplu taşıma düğmesi: seçilenler çöp kutusuna gider (30 gün içinde geri yüklenebilir);
        // kartlardaki kutular renderLibrary'de bağlanır, başlık statiktir.
        this.#containerEl.querySelector('#library-delete-selected')?.addEventListener('click', async () => {
            const ids = [...this.#selectedIds].map(id => this.#normalizeId(id));
            if (!ids.length) return;
            if (!confirm(this.#t('lib.trash.confirm', { count: ids.length }))) return;
            for (const id of ids) {
                try { await this.trashBook(id); } catch (err) { console.error('[Library] Toplu taşıma hatası:', err); }
            }
            this.#selectedIds.clear();
            await this.renderLibrary();
        });

        // Toplu seçim: görünür filtredeki tüm kitapları seç / seçimi temizle
        this.#containerEl.querySelector('#library-select-all')?.addEventListener('click', async () => {
            const books = this.#virtual?.books || await this.getAllBooks().catch(() => []);
            for (const b of books || []) this.#selectedIds.add(String(b.id));
            await this.renderLibrary();
        });
        this.#containerEl.querySelector('#library-clear-selection')?.addEventListener('click', async () => {
            this.#selectedIds.clear();
            await this.renderLibrary();
        });
        this.#containerEl.querySelector('#library-bulk-tag')?.addEventListener('click', async () => {
            if (!this.#selectedIds.size) return;
            const answer = await window.askText(this.#t('lib.bulkTag.prompt'));
            if (!answer || !answer.trim()) return;
            const done = await this.addTagsToBooks([...this.#selectedIds], answer);
            if (done > 0) window.showToast?.('success', this.#t('lib.bulkTag.done', { count: done }));
            await this.renderLibrary();
        });
        this.#containerEl.querySelector('#library-bulk-untag')?.addEventListener('click', async () => {
            if (!this.#selectedIds.size) return;
            const answer = await window.askText(this.#t('lib.bulkUntag.prompt'));
            if (!answer || !answer.trim()) return;
            const done = await this.removeTagsFromBooks([...this.#selectedIds], answer);
            if (done > 0) window.showToast?.('success', this.#t('lib.bulkUntag.done', { count: done }));
            await this.renderLibrary();
        });

        // Çöp kutusu görünümü aç/kapat + boşaltma (kalıcı silme onayı ayrı).
        this.#containerEl.querySelector('#library-trash-toggle')?.addEventListener('click', () => {
            this.#trashMode = !this.#trashMode;
            this.#selectedIds.clear(); // çöp görünümünde toplu seçim geçersiz
            this.renderLibrary();
        });
        this.#containerEl.querySelector('#library-empty-trash')?.addEventListener('click', async () => {
            if (!confirm(this.#t('lib.purge.all.confirm'))) return;
            const trashed = await this.getTrashedBooks();
            for (const book of trashed) {
                try { await this.deleteBook(book.id); } catch (err) { console.error('[Library] Çöp boşaltma hatası:', err); }
            }
            await this.renderLibrary();
        });
        this.#containerEl.querySelector('#library-enrich-batch-btn')?.addEventListener('click', () => this.enrichMissingBooks());
        this.#containerEl.querySelector('#library-health-btn')?.addEventListener('click', () => this.checkLibraryHealth());

        // Başlık/yazar düzenleme paneli
        document.getElementById('book-edit-save')?.addEventListener('click', () => this.#saveBookEdit());
        document.getElementById('book-edit-cancel')?.addEventListener('click', () => this.#closeBookEdit());
        document.getElementById('book-edit-doi')?.addEventListener('input', () => this.#refreshEnrichState());
        // Panelde Enter kaydeder, Esc vazgeçer (kirli ise onay sorulur).
        document.getElementById('book-edit-panel')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                this.#saveBookEdit();
            } else if (e.key === 'Escape') {
                this.#closeBookEdit();
            }
        });
        document.getElementById('book-enrich-btn')?.addEventListener('click', () => this.#enrichBook());

        // F6: sürükle-bırak ile kitap ekleme (EPUB, PDF ve DOCX)
        const root = this.#containerEl;
        const isBookFile = (f) => /\.(epub|pdf|docx)$/i.test(f.name);

        root.addEventListener('dragover', (e) => {
            e.preventDefault();
            root.classList.add('drop-active');
        });
        root.addEventListener('dragleave', (e) => {
            if (!root.contains(e.relatedTarget)) root.classList.remove('drop-active');
        });
        root.addEventListener('drop', async (e) => {
            e.preventDefault();
            root.classList.remove('drop-active');
            const files = Array.from(e.dataTransfer?.files || []).filter(isBookFile);
            if (files.length === 0) return;
            const addedIds = [];
            for (const file of files) {
                try {
                    const id = await this.#processAndSaveBook(file);
                    if (id != null) addedIds.push(id);
                } catch (err) {
                    console.error('Error processing dropped book:', file.name, err);
                    window.showToast?.('error', this.#t('lib.add.error', { file: file.name, error: err.message }));
                }
            }
            await this.renderLibrary();
            // Tek kitap eklendiyse başlık/yazar/etiket hemen düzeltilebilsin diye panel açılır.
            if (addedIds.length === 1) await this.openBookEditById(addedIds[0]);
        });

        // Kütüphane dışına bırakılan dosyalar pencereyi dosyaya yönlendirmesin
        document.addEventListener('dragover', (e) => e.preventDefault());
        document.addEventListener('drop', (e) => {
            if (!root.contains(e.target)) e.preventDefault();
        });
    }

    async #handleAddBook() {
        // Use Electron file dialog if available
        if (window.electronAPI?.openBookDialog) {
            try {
                const filePaths = await window.electronAPI.openBookDialog();
                if (!filePaths || filePaths.length === 0) return;

                const addedIds = [];
                for (const filePath of filePaths) {
                    try {
                        const buffer = await window.electronAPI.readFile(filePath);
                        const fileName = filePath.split(/[\\/]/).pop();
                        const res = await this.importBookFromBuffer(buffer, fileName);
                        const id = res?.id ?? res;
                        if (id != null) addedIds.push(id);
                    } catch (err) {
                        console.error('Error processing book:', filePath, err);
                        window.showToast?.('error', this.#t('lib.add.error', { file: filePath, error: err.message }));
                    }
                }
                await this.renderLibrary();
                if (addedIds.length === 1) await this.openBookEditById(addedIds[0]);
            } catch (err) {
                console.error('Dialog error:', err);
            }
            return;
        }

        // Fallback to HTML file input for web
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.epub,.pdf,.docx,application/epub+zip,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        input.multiple = true;

        input.onchange = async () => {
            const files = Array.from(input.files);
            if (files.length === 0) return;

            const addedIds = [];
            for (const file of files) {
                try {
                    const id = await this.#processAndSaveBook(file);
                    if (id != null) addedIds.push(id);
                } catch (err) {
                    console.error('Error processing book:', file.name, err);
                    window.showToast?.('error', this.#t('lib.add.error', { file: file.name, error: err.message }));
                }
            }
            await this.renderLibrary();
            if (addedIds.length === 1) await this.openBookEditById(addedIds[0]);
        };

        input.click();
    }

    async #processAndSaveBook(file) {
        const buffer = await file.arrayBuffer();
        const res = await this.importBookFromBuffer(buffer, file.name);
        return res?.id ?? res;
    }

    // Dosya içeriğinin SHA-256 özeti (hex). Yinelenen eklemeyi ve bütünlük
    // denetimini mümkün kılar; crypto.subtle yoksa boş döner (ekleme engellenmez).
    static async computeFileHash(buffer) {
        try {
            if (!buffer) return '';
            const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
            const subtle = globalThis.crypto?.subtle;
            if (!subtle?.digest) return '';
            const digest = await subtle.digest('SHA-256', bytes);
            return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
        } catch {
            return '';
        }
    }

    // Kitaplık bütünlük taraması (saf): needsFile/eksik kaynak yolu/eksik hash/boş başlık/yinelenen özet.
    // existingPaths: diskte varlığı doğrulanmış filePath kümesi (null ise dosya-varlık kontrolü atlanır).
    static scanLibraryHealth(books, { existingPaths = null } = {}) {
        const list = Array.isArray(books) ? books : [];
        const active = list.filter((b) => b && !b.deleted);
        const missingFile = [];
        const needsFile = [];
        const missingHash = [];
        const missingTitle = [];
        const hashToIds = new Map();
        const hasPathSet = existingPaths && typeof existingPaths.has === 'function';
        for (const b of active) {
            const id = String(b.id || '');
            if (!String(b.title || '').trim()) missingTitle.push(id);
            if (b.needsFile) needsFile.push(id);
            const fp = typeof b.filePath === 'string' ? b.filePath : '';
            if (fp && !b.needsFile && hasPathSet && !existingPaths.has(fp)) missingFile.push(id);
            // needsFile değil ama özet yoksa: IDB verisinden geri doldurulabilir.
            if (!b.needsFile && !b.fileHash) missingHash.push(id);
            const hash = String(b.fileHash || '').trim();
            if (hash) {
                const arr = hashToIds.get(hash) || [];
                arr.push(id);
                hashToIds.set(hash, arr);
            }
        }
        const duplicateHashes = [...hashToIds.values()].filter((ids) => ids.length > 1);
        return { total: active.length, missingFile, needsFile, missingHash, missingTitle, duplicateHashes };
    }

    // Aynı içerik özeti taşıyan, çöpte olmayan mevcut kitabı döndürür (yoksa null).
    async findBookByFileHash(fileHash) {
        const hash = String(fileHash || '').trim();
        if (!hash) return null;
        const books = await this.getAllBooks();
        return books.find(b => b?.fileHash === hash) || null;
    }

    // Bayt imzası + dosya adı/ipucu ile biçim tespiti (pdf/epub/docx).
    static detectBookFormat(buffer, fileName = '') {
        try {
            const header = new Uint8Array(buffer.slice(0, 8));
            const magic = Array.from(header.slice(0, 4)).map((b) => b.toString(16).padStart(2, '0')).join('');
            if (magic.startsWith('25504446')) return 'pdf';
            if (magic.startsWith('504b')) {
                const name = String(fileName || '').toLowerCase();
                if (name.endsWith('.docx')) return 'docx';
                if (name.endsWith('.epub')) return 'epub';
                // İçerik kokusu: DOCX merkez dizininde word/ bulunur; EPUB'da container/mimetype vardır.
                const len = buffer.byteLength || buffer.length || 0;
                const sniff = (start, end) => {
                    let s = '';
                    const bytes = new Uint8Array(buffer.slice(start, end));
                    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
                    return s;
                };
                const head = sniff(0, Math.min(len, 65536));
                const tail = sniff(Math.max(0, len - 65536), len);
                const hay = head + tail;
                if (hay.includes('word/document.xml')) return 'docx';
                if (hay.includes('META-INF/container.xml') || hay.includes('mimetypeapplication/epub+zip')) return 'epub';
                return 'epub';
            }
        } catch {}
        return '';
    }

    static docxToPdfName(fileName = '') {
        const name = String(fileName || 'Belge.docx');
        const replaced = name.replace(/\.docx$/i, '.pdf');
        return replaced !== name ? replaced : (name + '.pdf');
    }

    async #handleDuplicateImport(existing, fileName, dataForStorage) {
        if (existing.needsFile) {
            await this.attachBookFile(existing.id, dataForStorage);
            const healed = await this.getBook(existing.id);
            if (healed) await this.#saveMetadataToToml(healed);
            window.showToast?.('success', this.#t('lib.needsFile.repaired', { title: existing.title || fileName }));
            return { id: existing.id, duplicate: true, repaired: true };
        }
        window.showToast?.('info', this.#t('lib.duplicate', { title: existing.title || fileName }));
        return { id: existing.id, duplicate: true, repaired: false };
    }

    async #convertDocxToPdfBuffer(buffer, fileName) {
        const api = window.electronAPI;
        if (!api?.convertDocxToPdf) throw new Error(this.#t('lib.docx.unsupported'));
        window.showToast?.('info', this.#t('lib.docx.converting', { title: String(fileName || 'DOCX') }));
        const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
        let binary = '';
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
        }
        const data = btoa(binary);
        const res = await api.convertDocxToPdf({ data, fileName: String(fileName || 'Belge.docx') });
        if (!res?.success) throw new Error(res?.error || this.#t('lib.docx.failed'));
        if (Array.isArray(res.warnings) && res.warnings.length) {
            window.showToast?.('info', this.#t('lib.docx.convertedWithWarnings', { count: res.warnings.length }));
        }
        const out = res.buffer instanceof ArrayBuffer ? res.buffer
            : (res.data ? (() => { const bin = atob(String(res.data)); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; })() : null);
        if (!out || !(out.byteLength > 0)) throw new Error(this.#t('lib.docx.failed'));
        return out;
    }

    // Dosyadan kitap ekler (yinelenen/needsFile onarımı + metadata/kapak + TOML).
    // Sonuç: { id, duplicate, repaired }
    async importBookFromBuffer(buffer, fileName) {
        // CRITICAL: Clone buffer immediately for IndexedDB storage
        // EPUB.js and PDF.js may detach the original buffer during metadata extraction
        const originalData = buffer.slice(0);
        let detectedFormat = BookLibrary.detectBookFormat(buffer, fileName);
        if (!detectedFormat) throw new Error(this.#t('lib.unsupportedFormat'));

        let workingBuffer = buffer;
        let workingName = fileName;
        let dataForStorage = originalData;
        let fileHash;

        if (detectedFormat === 'docx') {
            // DOCX özeti kararlıdır; PDF çıktısı çalıştırmalar arası değişebildiği için yinelenen denetimi özgün DOCX üzerinden yapılır.
            fileHash = await BookLibrary.computeFileHash(originalData);
            const existing = await this.findBookByFileHash(fileHash);
            if (existing) {
                if (existing.needsFile) {
                    const converted = await this.#convertDocxToPdfBuffer(originalData, fileName);
                    return this.#handleDuplicateImport(existing, fileName, converted);
                }
                return this.#handleDuplicateImport(existing, fileName, originalData);
            }
            const converted = await this.#convertDocxToPdfBuffer(originalData, fileName);
            workingBuffer = converted;
            dataForStorage = converted.slice(0);
            workingName = BookLibrary.docxToPdfName(fileName);
            detectedFormat = 'pdf';
        } else {
            fileHash = await BookLibrary.computeFileHash(originalData);
            const existing = await this.findBookByFileHash(fileHash);
            if (existing) return this.#handleDuplicateImport(existing, fileName, originalData);
        }

        let metadata, coverBlob;
        if (detectedFormat === 'epub') {
            const result = await this.#extractEpubMetadata(workingBuffer);
            metadata = result.metadata;
            coverBlob = result.coverBlob;
        } else {
            const result = await this.#extractPdfMetadata(workingBuffer);
            metadata = result.metadata;
            coverBlob = result.coverBlob;
        }

        const book = {
            title: metadata.title || workingName.replace(/\.[^/.]+$/, ''),
            author: metadata.author || 'Bilinmeyen Yazar',
            format: detectedFormat,
            coverBlob: coverBlob,
            data: dataForStorage,
            fileSize: dataForStorage.byteLength,
            fileHash: fileHash || undefined,
            addedAt: Date.now(),
            lastReadAt: null,
            lastPosition: null,
            totalPages: metadata.totalPages || 0
        };

        const bookId = await this.#saveBook(book);
        book.id = bookId;

        // Save metadata to TOML
        await this.#saveMetadataToToml(book);
        return { id: bookId, duplicate: false, repaired: false };
    }

    // URL/üstbilgilerden dosya adı türetme (saf): Content-Disposition > URL yolu;
    // uzantı yoksa içerik türünden (.pdf/.epub) tamamlanır. Biçim yine de bayt
    // imzasıyla doğrulanır (importBookFromBuffer); bu ad yalnızca başlık yedeğidir.
    static bookFileNameFromUrl(url, contentType = '', contentDisposition = '') {
        const opts = (contentType && typeof contentType === 'object') ? contentType : { contentType, contentDisposition };
        const cd = String(opts.contentDisposition || '');
        const ct = String(opts.contentType || '');
        const forced = String(opts.format || '');
        const sanitize = (s) => {
            let n = String(s || '').split(/[/\\]/).pop() || '';
            n = n.replace(/[\x00-\x1f\x7f:*?"<>|]/g, '-').trim().replace(/^\.+/, '').slice(0, 160);
            return n;
        };
        const fromCd = (header) => {
            const raw = String(header || '');
            if (!raw) return '';
            const pick = (m) => {
                if (!m) return '';
                let v = m[1].trim().replace(/^"(.*)"$/, '$1');
                const star = v.match(/^(?:[\w-]+)?''(.*)$/i);
                if (star) { try { v = decodeURIComponent(star[1]); } catch { v = star[1]; } }
                else { try { v = decodeURIComponent(v); } catch {} }
                return sanitize(v);
            };
            return pick(raw.match(/filename\*\s*=\s*([^;]+)/i)) || pick(raw.match(/filename\s*=\s*([^;]+)/i));
        };
        let name = fromCd(cd);
        if (!name) {
            try { name = decodeURIComponent(new URL(String(url || '')).pathname.split('/').filter(Boolean).pop() || ''); }
            catch { name = ''; }
            name = sanitize(name);
        }
        if (!name) name = 'kitap';
        if (!/\.(epub|pdf)$/i.test(name)) {
            const ext = forced || (/pdf/i.test(ct) ? 'pdf' : (/epub/i.test(ct) ? 'epub' : '')) || 'epub';
            name = `${name.replace(/\.[^/.]+$/, '') || 'kitap'}.${ext}`;
        } else if (forced && !new RegExp(`\\.${forced}$`, 'i').test(name)) {
            name = name.replace(/\.(epub|pdf)$/i, '') + '.' + forced;
        }
        return name;
    }

    // URL'den kitap ekleme: indirme OPDS ile aynı main süreç kanalından
    // (SSRF/boyut/zaman aşımı korumaları hazır); kayıt dosya eklemeyle aynı yoldan.
    async addBookFromUrl() {
        const input = document.getElementById('library-url-input');
        const btn = document.getElementById('library-url-add-btn');
        const url = input?.value?.trim();
        if (!url) { input?.focus(); return null; }
        if (!window.electronAPI?.opdsFetch) {
            window.showToast?.('error', this.#t('lib.url.unavailable'));
            return null;
        }
        if (btn) btn.disabled = true;
        if (input) input.disabled = true;
        try {
            const res = await window.electronAPI.opdsFetch({ url, responseType: 'arraybuffer' });
            if (!res?.success || !res.buffer) throw new Error(res?.error || this.#t('lib.url.unavailable'));
            const ct = String(res.contentType || '').toLowerCase();
            if (ct.includes('text/html') || ct.includes('application/xhtml+xml')) {
                throw new Error(this.#t('lib.url.notBook'));
            }
            // Uzantı/ipucu belirsizse (octet-stream, uzantısız URL) bayt imzasıyla biçimi doğrula.
            let sniffed = '';
            try {
                const magic = Array.from(new Uint8Array(res.buffer.slice(0, 4))).map(b => b.toString(16).padStart(2, '0')).join('');
                if (magic.startsWith('25504446')) sniffed = 'pdf';
                else if (magic.startsWith('504b')) sniffed = 'epub';
            } catch {}
            const fileName = BookLibrary.bookFileNameFromUrl(res.finalUrl || url, {
                contentType: res.contentType,
                contentDisposition: res.contentDisposition,
                format: sniffed || undefined,
            });
            const imported = await this.importBookFromBuffer(res.buffer, fileName);
            const id = imported?.id ?? imported;
            input.value = '';
            await this.renderLibrary();
            if (id != null) await this.openBookEditById(id);
            return id;
        } catch (err) {
            console.error('Error downloading book from URL:', url, err);
            window.showToast?.('error', this.#t('lib.url.failed', { error: err.message }));
            return null;
        } finally {
            if (btn) btn.disabled = false;
            if (input) input.disabled = false;
        }
    }

    // TOML yükü: IndexedDB kaydından tek biçim. Yazma ve açılış uzlaştırması bunu
    // paylaşır ki iki yol alan kümesi bakımından ayrışmasın (bkz. test/schema-parity.test.js).
    #tomlPayload(book) {
        return {
            id: String(book.id),
            title: book.title,
            author: book.author,
            format: book.format,
            total_pages: book.totalPages || 0,
            last_page: book.lastPosition?.page || 1,
            last_cfi: book.lastPosition?.cfi || '',
            added_at: new Date(book.addedAt).toISOString(),
            last_read_at: book.lastReadAt ? new Date(book.lastReadAt).toISOString() : '',
            file_hash: book.fileHash || '',
            isbn: book.isbn || '',
            doi: book.doi || '',
            // Etiketler TOML'de virgüllü tek dizede saklanır (yedek ve geri yükleme de buradan okur).
            tags: SharedBookTags.parseTags(book.tags).join(', ')
        };
    }

    // TOML'a yazma: başarıda true. Başarısızlıkta false döner ve kullanıcıya toast ile
    // duyurulur (30 sn bastırma ile) — yedek TOML'dan beslendiği için sessiz başarısızlık
    // bayat yedek demektir. electronAPI yoksa (web/test) yazacak yer yok, hata sayılmaz.
    async #saveMetadataToToml(book) {
        if (!window.electronAPI?.saveBookMetadata) return true;
        try {
            const result = await window.electronAPI.saveBookMetadata(this.#tomlPayload(book));
            if (result?.success) {
                return true;
            }
            return this.#tomlWriteFailed(result?.error || 'bilinmeyen hata');
        } catch (error) {
            return this.#tomlWriteFailed(error?.message || String(error));
        }
    }

    #tomlWriteFailed(errorText) {
        console.error('[Library] Failed to save metadata to TOML:', errorText);
        const now = Date.now();
        if (now - this.#tomlToastAt > 30000) {
            this.#tomlToastAt = now;
            window.showToast?.('error', this.#t('lib.toml.saveError', { error: errorText }));
        }
        return false;
    }

    // Açılış uzlaştırması: IndexedDB ile library.toml arasında ayrışan kitaplar
    // IndexedDB lehine TOML'a yeniden yazılarak eşitlenir (yarım kalmış ya da sessizce
    // başarısız olmuş yazımlar bir sonraki açılışta düzelir). TOML'da olup IDB'de olmayan
    // kayıtlara dokunulmaz: onlar kurtarma/yedek kaynağıdır.
    async reconcileTomlMetadata() {
        if (!window.electronAPI?.loadAllBookMetadata || !this.#db) return 0;
        let tomlBooks;
        try {
            const res = await window.electronAPI.loadAllBookMetadata();
            if (!res?.success) {
                console.warn('[Library] TOML reconciliation skipped:', res?.error || 'bilinmeyen hata');
                return 0;
            }
            tomlBooks = Array.isArray(res.books) ? res.books : [];
        } catch (err) {
            console.warn('[Library] TOML reconciliation skipped:', err?.message || err);
            return 0;
        }
        const byId = new Map(tomlBooks.map(b => [String(b.id), b]));
        const metas = await this.getAllBooks({ includeTrashed: true }).catch(() => []);
        let healed = 0;
        for (const meta of metas) {
            const toml = byId.get(String(meta.id));
            if (toml && !this.#tomlDiverges(meta, toml)) continue;
            if (await this.#saveMetadataToToml(meta)) healed++;
        }
        if (healed) {
            console.warn('[Library] TOML reconciliation healed:', healed);
            window.showToast?.('success', this.#t('lib.toml.reconciled', { count: healed }));
        }
        return healed;
    }

    #tomlDiverges(meta, toml) {
        // Yazar: boş ile TOML yazıcısının varsayılanı ('Bilinmeyen') eşdeğerdir.
        const metaAuthor = meta.author || '';
        const tomlAuthor = toml.author || '';
        const authorEq = metaAuthor === tomlAuthor
            || (metaAuthor === '' && tomlAuthor === 'Bilinmeyen')
            || (tomlAuthor === '' && metaAuthor === 'Bilinmeyen');
        const tagsOf = (v) => SharedBookTags.parseTags(v).join(', ');
        const ts = (v) => { const n = Date.parse(v || ''); return Number.isFinite(n) ? n : 0; };
        return (meta.title || '') !== (toml.title || '')
            || !authorEq
            || (meta.format || '') !== (toml.format || '')
            || Number(meta.totalPages || 0) !== Number(toml.total_pages || 0)
            || Number(meta.lastPosition?.page || 1) !== Number(toml.last_page || 1)
            || (meta.lastPosition?.cfi || '') !== (toml.last_cfi || '')
            || Number(meta.addedAt || 0) !== ts(toml.added_at)
            || Number(meta.lastReadAt || 0) !== ts(toml.last_read_at)
            || (meta.fileHash || '') !== (toml.fileHash || toml.file_hash || '')
            || (meta.isbn || '') !== (toml.isbn || '')
            || tagsOf(meta.tags) !== tagsOf(toml.tags);
    }

    async #extractEpubMetadata(buffer) {
        return new Promise((resolve, reject) => {
            try {
                const book = ePub(buffer, { encoding: 'binary' });
                let metadata = {};
                let coverBlob = null;

                Promise.all([
                    book.loaded.metadata.then(meta => {
                        metadata = {
                            title: meta.title,
                            author: meta.creator
                        };
                    }).catch(() => {}),
                    book.loaded.cover.then(url => {
                        if (url) {
                            // Fetch cover as blob
                            return fetch(url)
                                .then(r => r.blob())
                                .then(blob => { coverBlob = blob; })
                                .catch(() => {});
                        }
                    }).catch(() => {})
                ]).then(() => {
                    book.destroy?.() || (book.archive = null);
                    resolve({ metadata, coverBlob });
                }).catch(reject);
            } catch (err) {
                reject(err);
            }
        });
    }

    async #extractPdfMetadata(buffer) {
        // Use correct path - go up from src/renderer/ to app root, then to libs/
        const workerUrl = new URL('../../libs/pdf.worker.mjs', window.location.href).href;
        pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

        // pdf.js 6.x: PDFDocumentProxy.destroy kaldırıldı; temizlik loadingTask üzerinden.
        const task = pdfjsLib.getDocument({ data: buffer });
        const pdf = await task.promise;

        const metadata = await pdf.getMetadata().catch(() => ({}));
        const info = metadata.info || {};
        
        // Get total pages from PDF
        const totalPages = pdf.numPages || 0;

        // Render first page as cover
        let coverBlob = null;
        try {
            const page = await pdf.getPage(1);
            const viewport = page.getViewport({ scale: 0.5 });
            const canvas = document.createElement('canvas');
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            const ctx = canvas.getContext('2d');

            await page.render({ canvasContext: ctx, viewport }).promise;

            coverBlob = await new Promise((resolve) => {
                canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.8);
            });

            page.cleanup();
        } catch (e) {
            console.warn('Could not render PDF cover:', e);
        }

        await task.destroy();

        return {
            metadata: {
                title: info.Title,
                author: info.Author,
                totalPages: totalPages
            },
            coverBlob
        };
    }

    #storageWriteError(error) {
        const name = String(error?.name || '');
        const message = String(error?.message || error || '');
        if (name === 'QuotaExceededError'
            || /quota|disk is full|not enough space|no space left|ENOSPC/i.test(`${name} ${message}`)) {
            return new Error(this.#t('lib.storage.full'));
        }
        return error instanceof Error ? error : new Error(message || name || 'IndexedDB write failed');
    }

    #saveBook(book) {
        return new Promise((resolve, reject) => {
            // Ensure buffer is a fresh copy for IndexedDB
            if (book.data instanceof ArrayBuffer) {
                if (typeof structuredClone === 'function') {
                    try {
                        book.data = structuredClone(book.data);
                    } catch (e) {
                        book.data = new Uint8Array(book.data).slice().buffer;
                    }
                } else {
                    book.data = new Uint8Array(book.data).slice().buffer;
                }
            }

            // Y16: meta kaydı 'books', veri 'bookFiles' store'una tek transaction'da yazılır
            const { data, ...meta } = book;
            // Etiketler kayıt anında normalize edilir (dizi ya da virgüllü metin gelebilir).
            meta.tags = SharedBookTags.parseTags(meta.tags);
            // v4: arama/sıralama indeksleri için normalize alanlar
            meta.normalizeTitle = libNormalizeText(meta.title);
            meta.normalizeAuthor = libNormalizeText(meta.author);
            const transaction = this.#db.transaction([STORE_NAME, FILE_STORE], 'readwrite');
            const store = transaction.objectStore(STORE_NAME);
            const files = transaction.objectStore(FILE_STORE);
            let request;
            try {
                request = store.add(meta);
            } catch (error) {
                reject(this.#storageWriteError(error));
                return;
            }
            let newId;
            request.onsuccess = () => {
                try {
                    newId = request.result;
                    if (data !== undefined) files.put({ id: newId, data });
                } catch (error) {
                    reject(this.#storageWriteError(error));
                    try { transaction.abort(); } catch (_) {}
                }
            };
            transaction.oncomplete = () => {
                // Liste hemen geçersizleşsin: TOML yazımı sürerken bile yeni kayıt görünür.
                this.#metaCacheDirty = true;
                resolve(newId);
            };
            transaction.onerror = () => reject(this.#storageWriteError(transaction.error));
            transaction.onabort = () => reject(this.#storageWriteError(transaction.error));
        });
    }

    async addBook(book) {
        // Ensure buffer is a fresh copy for IndexedDB storage
        if (book.data instanceof ArrayBuffer) {
            if (typeof structuredClone === 'function') {
                try {
                    book.data = structuredClone(book.data);
                } catch (e) {
                    book.data = new Uint8Array(book.data).slice().buffer;
                }
            } else {
                book.data = new Uint8Array(book.data).slice().buffer;
            }
        }

        const bookId = await this.#saveBook(book);
        book.id = bookId;

        // Save metadata to TOML (dirty işareti #saveBook'ta IDB yazımı sonrasında konur)
        await this.#saveMetadataToToml(book);

        return bookId;
    }

    // Yedekten gelen kitabı 'books' store'una yazar; mevcut dosya varsa korur.
    async restoreBookMeta(meta) {
        const id = this.#normalizeId(meta?.id);
        if (!id && id !== 0) throw new Error('Kitap kimliği gerekli');
        const file = await this.#getBookFile(id);
        const record = {
            ...meta,
            id,
            addedAt: Number(meta.addedAt) || Date.now(),
            lastReadAt: meta.lastReadAt || null,
            needsFile: !file?.data,
        };
        record.normalizeTitle = libNormalizeText(record.title);
        record.normalizeAuthor = libNormalizeText(record.author);
        await new Promise((resolve, reject) => {
            const transaction = this.#db.transaction([STORE_NAME], 'readwrite');
            transaction.objectStore(STORE_NAME).put(record);
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });
        this.#metaCacheDirty = true;
        return { id, needsFile: record.needsFile };
    }

    // Geri yükleme öncesi mevcut meta kayıtlarını saklar (rollback için).
    async getBookMetaSnapshot(ids) {
        const snapshot = {};
        for (const id of ids || []) {
            const record = await this.#getBookMeta(id);
            if (record) snapshot[String(id)] = record;
        }
        return snapshot;
    }

    // Hata durumunda meta kayıtlarını eski haline getirir; yoksa siler.
    async restoreBookMetaSnapshot(snapshot, ids) {
        await new Promise((resolve, reject) => {
            const transaction = this.#db.transaction([STORE_NAME], 'readwrite');
            const store = transaction.objectStore(STORE_NAME);
            (ids || Object.keys(snapshot || {})).forEach(id => {
                const key = this.#normalizeId(id);
                const record = snapshot[String(id)];
                if (record) store.put(record);
                else store.delete(key);
            });
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });
        this.#metaCacheDirty = true;
    }

    // Rollback için kitap dosyası kaydını siler.
    async deleteBookFile(id) {
        await new Promise((resolve, reject) => {
            const transaction = this.#db.transaction([FILE_STORE], 'readwrite');
            transaction.objectStore(FILE_STORE).delete(this.#normalizeId(id));
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });
    }

    // Yedekte bulunmayan kitap dosyasını kullanıcının seçtiği dosyayla bağlar.
    async attachBookFile(id, data) {
        const key = this.#normalizeId(id);
        if (!data) throw new Error('Kitap dosyası boş');
        await new Promise((resolve, reject) => {
            const transaction = this.#db.transaction([FILE_STORE], 'readwrite');
            transaction.objectStore(FILE_STORE).put({ id: key, data });
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });
        const meta = await this.#getBookMeta(key);
        if (meta) {
            delete meta.needsFile;
            const raw = data instanceof Uint8Array ? data.buffer : data;
            const isArrayBuffer = raw instanceof ArrayBuffer || Object.prototype.toString.call(raw) === '[object ArrayBuffer]';
            if (isArrayBuffer && !meta.fileHash) {
                const hash = await BookLibrary.computeFileHash(raw);
                if (hash) meta.fileHash = hash;
            }
            if (isArrayBuffer && !meta.fileSize) meta.fileSize = raw.byteLength;
            await new Promise((resolve, reject) => {
                const transaction = this.#db.transaction([STORE_NAME], 'readwrite');
                transaction.objectStore(STORE_NAME).put(meta);
                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error);
            });
            this.#metaCacheDirty = true;
        }
        return key;
    }

    // Kapak verisini (base64 JPEG) kitaba bağlar; meta kaydı güncellenir (dirty işaretli).
    async setBookCover(id, dataB64) {
        const key = this.#normalizeId(id);
        const meta = await this.#getBookMeta(key);
        if (!meta) throw new Error('Kitap bulunamadı');
        const binary = atob(String(dataB64 || ''));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        meta.coverBlob = new Blob([bytes], { type: 'image/jpeg' });
        await this.#putBookMeta(meta);
        this.#metaCacheDirty = true;
        return key;
    }

    // Tek kayıt şekillendirme: kapak blob'u listeye taşınmaz (hasCover işaretlenir),
    // eski kayıtta eksik arama/sıralama alanları bir kez doldurulur.
    #shapeBookMeta(record) {
        const { coverBlob, ...rest } = record || {};
        const hadCover = !!coverBlob;
        if (hadCover) rest.hasCover = true;
        if (!rest.normalizeTitle) rest.normalizeTitle = libNormalizeText(rest.title);
        if (!rest.normalizeAuthor) rest.normalizeAuthor = libNormalizeText(rest.author);
        return { meta: rest, hadCover };
    }

    // Kitap metaverisini parça parça okur (imleç + sayfa boyutu). getAllBooks() binlerce
    // kitapta tüm metaveriyi tek istekte belleğe alıyordu; bu yol kitaplık ekranını
    // parça parça besler. `onChunk` ile akan sonuç, aynı zamanda ilerleme göstermeyi sağlar.
    async getAllBooksPaged({ pageSize = 200, onChunk = null } = {}) {
        const size = Math.max(1, Math.floor(Number(pageSize) || 200));
        const all = [];
        const hadCover = new Set();
        let lastKey = null;
        for (;;) {
            const { rows: chunk, done } = await new Promise((resolve, reject) => {
                const store = this.#db.transaction([STORE_NAME], 'readonly').objectStore(STORE_NAME);
                const index = store.index('addedAt');
                const range = lastKey === null ? null : IDBKeyRange.lowerBound(lastKey, true);
                const request = index.openCursor(range);
                const rows = [];
                let scanned = 0;
                request.onsuccess = () => {
                    const cursor = request.result;
                    if (!cursor) { resolve({ rows, done: true }); return; }
                    // Çöp kutusundaki kayıtlar listeye girmez; sayfa boyutu taranan kayda göre sayılır.
                    if (!cursor.value?.deletedAt) {
                        const shaped = this.#shapeBookMeta(cursor.value);
                        if (shaped.hadCover) hadCover.add(String(cursor.value.id));
                        rows.push(shaped.meta);
                    }
                    scanned++;
                    lastKey = cursor.key;
                    if (scanned >= size) { resolve({ rows, done: false }); return; }
                    cursor.continue();
                };
                request.onerror = () => reject(request.error);
            });
            all.push(...chunk);
            if (typeof onChunk === 'function' && chunk.length) onChunk(chunk, all.length);
            if (done) break;
        }
        if (hadCover.size) this.#booksWithCover = hadCover;
        return all;
    }

    // Toplu/dış yazımlarda (test tohumu gibi lib dışı IDB yazımları) önbelleği geçersizler.
    invalidateMetaCache() {
        this.#metaCacheDirty = true;
    }

    async getAllBooks({ includeTrashed = false } = {}) {
        // Sıcak yol: değişiklik yoksa IDB okumadan bellek içi listeyi kopya olarak döndür
        // (arama tuş vuruşları gibi sık renderLibrary çağrılarında tam tarama yapma).
        // includeTrashed her zaman taze okur (çöp görünümü seyrek); boş liste de taze
        // okunur (tohumlama gibi dış yazımların ilk dolumu yakalaması için).
        if (!includeTrashed && !this.#metaCacheDirty && this.#metaCache?.length) {
            return [...this.#metaCache];
        }
        // Kapak blob'ları kart çiziminde kullanılmaz (tembel yüklenir); büyük kütüphanede
        // her kapak blob'unu IndexedDB'den klonlamamak için metaveri kapaksız okunur ve
        // kapak gerektiğinde #getBookCoverBlob(id) ile tek tek alınır.
        // Varsayılan yol sayfalı imleç okumasını kullanır (bellek pikleri sınırlı);
        // çöp dahil yol seyrek olduğu için tek istekte okumaya devam eder.
        let books;
        if (includeTrashed) {
            const all = await new Promise((resolve, reject) => {
                const transaction = this.#db.transaction([STORE_NAME], 'readonly');
                const store = transaction.objectStore(STORE_NAME);
                const index = store.index('addedAt');
                const request = index.getAll();
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });
            const hadCover = new Set();
            books = all.map(record => {
                const shaped = this.#shapeBookMeta(record);
                if (shaped.hadCover) hadCover.add(String(record.id));
                return shaped.meta;
            });
            if (hadCover.size) this.#booksWithCover = hadCover;
        } else {
            books = await this.getAllBooksPaged({ pageSize: 500 });
        }
        // Çöp kutusundaki kitaplar varsayılan listede/arama sonuçlarında görünmez.
        const active = books.filter(book => !book.deletedAt);
        this.#metaCache = active;
        this.#metaCacheDirty = false;
        return includeTrashed ? books : [...active];
    }

    // Çöp kutusundaki kitaplar (deletedAt işaretli), en son atılan önce.
    async getTrashedBooks() {
        const all = await this.getAllBooks({ includeTrashed: true });
        return all.filter(book => book.deletedAt)
            .sort((x, y) => (y.deletedAt || 0) - (x.deletedAt || 0));
    }

    #putBookMeta(meta) {
        return new Promise((resolve, reject) => {
            const transaction = this.#db.transaction([STORE_NAME], 'readwrite');
            transaction.objectStore(STORE_NAME).put(meta);
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });
    }

    // Kitabı çöp kutusuna taşır: dosya, OCR ve vurgu kayıtları dokunulmadan kalır;
    // kitap yalnızca listeden/arama sonuçlarından düşer (30 gün içinde geri yüklenebilir).
    async trashBook(id) {
        const key = this.#normalizeId(id);
        const meta = await this.#getBookMeta(key);
        if (!meta) throw new Error('Kitap bulunamadı');
        meta.deletedAt = Date.now();
        await this.#putBookMeta(meta);
        this.#metaCacheDirty = true;
        return { success: true };
    }

    // Çöp kutusundaki kitabı geri yükler (dosya/OCR/vurgular zaten yerinde).
    async restoreBook(id) {
        const key = this.#normalizeId(id);
        const meta = await this.#getBookMeta(key);
        if (!meta) throw new Error('Kitap bulunamadı');
        delete meta.deletedAt;
        await this.#putBookMeta(meta);
        this.#metaCacheDirty = true;
        return { success: true };
    }

    // Süresi dolan çöp kayıtlarını kalıcı siler (deleteBook). Kaç kaydın silindiğini döner.
    async purgeExpiredTrash(days = 30, now = Date.now()) {
        const cutoff = now - days * 24 * 60 * 60 * 1000;
        const trashed = await this.getTrashedBooks();
        let purged = 0;
        for (const book of trashed) {
            if (book.deletedAt && book.deletedAt <= cutoff) {
                await this.deleteBook(book.id);
                purged++;
            }
        }
        return purged;
    }

    // Etikete göre kitap listesi. IndexedDB'de dizi alanı indeksi yok; bu yüzden
    // yalnızca metaveri taranır (kapak blob'u ve dosya verisi okunmaz) ve SharedBookTags
    // filtresi uygulanır. Sonuç, tam liste okumasına göre çok daha küçük bir maliyettir.
    async #booksMatchingTag(tag) {
        const wanted = SharedBookTags.normalizeTag(tag);
        if (!wanted) return this.getAllBooks();
        const books = await this.getAllBooks();
        // Kart/liste üretiminde kullanılacak normalize etiket listesi hazırlanır:
        // arama sırasında her kitap için parseTags tekrar çalışmaz.
        return books.filter(book => {
            if (!Array.isArray(book.normalizeTags)) book.normalizeTags = SharedBookTags.parseTags(book.tags);
            return book.normalizeTags.includes(wanted);
        });
    }

    // Bir kitabın kapak blob'unu istek üzerine okur (kart kapağı yüklenirken).
    async #getBookCoverBlob(id) {
        const key = this.#normalizeId(id);
        return new Promise((resolve, reject) => {
            const transaction = this.#db.transaction([STORE_NAME], 'readonly');
            const request = transaction.objectStore(STORE_NAME).get(key);
            request.onsuccess = () => resolve(request.result?.coverBlob || null);
            request.onerror = () => reject(request.error);
        });
    }

    // TOML'dan gelen kimlikler metindir; sayısal kimlikler IndexedDB'de sayı olarak tutulur.
    #normalizeId(id) {
        const raw = String(id ?? '');
        return /^\d+$/.test(raw) ? Number(raw) : raw;
    }

    #getBookMeta(id) {
        return new Promise((resolve, reject) => {
            const store = this.#db.transaction([STORE_NAME], 'readonly').objectStore(STORE_NAME);
            const request = store.get(this.#normalizeId(id));
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    #getBookFile(id) {
        return new Promise((resolve, reject) => {
            const store = this.#db.transaction([FILE_STORE], 'readonly').objectStore(FILE_STORE);
            const request = store.get(this.#normalizeId(id));
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    // Kitap dosyası verisi (kitaplık geneli arama için)
    async getBookData(id) {
        return this.#getBookFile(id);
    }

    // Kalıcı arama metni endeksi (lazy başlatılır; IndexedDB destekli).
    async #getSearchIndex() {
        if (this.#searchIndex) return this.#searchIndex;
        if (window.SharedSearchIndex) {
            try {
                const store = await window.SharedSearchIndex.createIdbStore();
                this.#searchIndex = window.SharedSearchIndex.createSearchIndex(store);
            } catch (e) {
                // IndexedDB yoksa (örn. tarayıcı modu) bellek içi endeks kullan
                this.#searchIndex = window.SharedSearchIndex.createSearchIndex(
                    window.SharedSearchIndex.createMemoryStore());
            }
        }
        return this.#searchIndex;
    }

    // ---- Kitaplık geneli metin araması -------------------------------------
    async #runGlobalSearch() {
        const panel = this.#containerEl.querySelector('#library-global-search-panel');
        if (panel) panel.hidden = false; // kitaplık aramasından Enter ile gelindiynde panel görünür olsun
        this.#containerEl.querySelector('#library-global-search-toggle')
            ?.setAttribute('aria-expanded', 'true');
        const input = this.#containerEl.querySelector('#library-global-search');
        const searchBtn = this.#containerEl.querySelector('#library-global-search-btn');
        const cancelBtn = this.#containerEl.querySelector('#library-global-search-cancel');
        const closeBtn = this.#containerEl.querySelector('#library-global-search-close');
        const status = this.#containerEl.querySelector('#library-global-status');
        const resultsEl = this.#containerEl.querySelector('#library-global-results');
        const query = (input?.value || '').trim();
        if (!query || !resultsEl || searchBtn?.disabled) return;
        this.#globalSearchResults = [];
        this.#globalSearchQuery = query;
        this.#setGlobalExportVisible(false);

        const allBooks = await this.getAllBooks();
        const books = allBooks.filter(b => !b.needsFile && b.format);
        this.#globalSearchBooks = new Map(books.map(b => [b.id, b]));
        if (!books.length) {
            if (status) status.textContent = this.#t('lib.search.noBooks');
            return;
        }

        if (panel) panel.hidden = false;
        resultsEl.replaceChildren();
        resultsEl.hidden = false;
        if (status) status.textContent = this.#t('lib.search.searching', { done: 0, total: books.length, found: 0 });
        if (searchBtn) searchBtn.disabled = true;
        if (cancelBtn) cancelBtn.hidden = false;
        if (closeBtn) closeBtn.hidden = true;

        const controller = new AbortController();
        this.#globalSearchAbort = controller;
        const resources = new Map(); // kitap kimliği -> { pdf } veya { epub }
        const bytesOf = (data) => data instanceof ArrayBuffer
            ? new Uint8Array(data.slice(0))
            : new Uint8Array((data?.buffer || data).slice(0));

        try {
            const index = await this.#getSearchIndex();
            const results = await SharedLibrarySearch.searchLibrary({
                books,
                query,
                signal: controller.signal,
                index,
                getTotalPages: async (book) => {
                    const rec = await this.getBookData(book.id);
                    if (!rec?.data) return 0;
                    const bytes = bytesOf(rec.data);
                    if (book.format === 'pdf') {
                        const task = window.pdfjsLib.getDocument({
                            data: bytes,
                            cMapUrl: new URL('../../libs/cmaps/', window.location.href).href,
                            cMapPacked: true,
                            standardFontDataUrl: new URL('../../libs/standard_fonts/', window.location.href).href,
                        });
                        const pdf = await task.promise;
                        // task saklanır: pdf.js 6.x'te proxy.destroy yok, temizlik task üzerinden.
                        resources.set(book.id, { pdf, task });
                        return pdf.numPages;
                    }
                    const epub = (window.ePub || ePub)(bytes);
                    await epub.ready;
                    resources.set(book.id, { epub });
                    return epub.spine?.spineItems?.length || 0;
                },
                getPageText: async (book, pageNum) => {
                    const res = resources.get(book.id);
                    if (!res) return '';
                    if (res.pdf) {
                        const page = await res.pdf.getPage(pageNum);
                        try {
                            const tc = await page.getTextContent();
                            let text = tc.items.map(item => item.str).join(' ');
                            if (window.BookOcr?.needsOcr?.(tc.items)) {
                                const ocr = await this.getOcrText(book.id, pageNum);
                                if (ocr?.text) {
                                    text = window.BookOcr.effectivePageText
                                        ? window.BookOcr.effectivePageText(tc.items, ocr)
                                        : ocr.text;
                                }
                            }
                            return text;
                        } finally {
                            page.cleanup?.();
                        }
                    }
                    const item = res.epub?.spine?.spineItems?.[pageNum - 1];
                    if (!item) return '';
                    const docEl = await item.load(res.epub.load.bind(res.epub));
                    const text = docEl?.textContent || '';
                    item.unload();
                    return text;
                },
                closeBook: async (book) => {
                    const res = resources.get(book.id);
                    resources.delete(book.id);
                    if (res?.task) await res.task.destroy();
                    else res?.epub?.destroy?.();
                },
                onProgress: ({ done, total, found }) => {
                    if (status) status.textContent = this.#t('lib.search.searching', { done, total, found });
                },
            });
            this.#globalSearchResults = results;
            this.#setGlobalExportVisible(results.length > 0);
            this.#renderGlobalResults(resultsEl, results, query);
            if (status) status.textContent = this.#t('lib.search.done', { count: results.length });
        } catch (err) {
            this.#globalSearchResults = [];
            this.#setGlobalExportVisible(false);
            if (err?.name === 'AbortError') {
                if (status) status.textContent = this.#t('lib.search.cancelled');
            } else {
                if (status) status.textContent = this.#t('lib.search.error', { error: err?.message || err });
                console.error('[Library] Kitaplık arama hatası:', err);
            }
        } finally {
            for (const [id, res] of resources) {
                try { res.task ? await res.task.destroy() : res.epub?.destroy?.(); } catch {}
                resources.delete(id);
            }
            this.#globalSearchAbort = null;
            if (searchBtn) searchBtn.disabled = false;
            if (cancelBtn) cancelBtn.hidden = true;
            if (closeBtn) closeBtn.hidden = false;
        }
    }

    #setGlobalExportVisible(visible) {
        for (const id of ['#library-global-export-md', '#library-global-export-csv']) {
            const btn = this.#containerEl.querySelector(id);
            if (btn) btn.hidden = !visible;
        }
    }

    // Kitaplık geneli arama sonuçlarını Markdown/CSV dosyası olarak kaydeder.
    async #exportGlobalResults(format = 'md') {
        const results = this.#globalSearchResults;
        const status = this.#containerEl.querySelector('#library-global-status');
        if (!results?.length || !window.electronAPI?.exportSearchResults || !window.SharedSearchExport) return;
        const mapped = results.map((r, i) => ({
            book: r.title || String(r.bookId || ''),
            page: r.page,
            index: i + 1,
            text: r.excerpt || r.text || '',
        }));
        const isCsv = format === 'csv';
        const content = isCsv
            ? SharedSearchExport.toLibraryCsv({ query: this.#globalSearchQuery, results: mapped })
            : SharedSearchExport.toLibraryMarkdown({ query: this.#globalSearchQuery, results: mapped });
        const defaultName = `arama-kitaplik-${this.#globalSearchQuery || 'sonuclar'}-${new Date().toISOString().slice(0, 10)}.${isCsv ? 'csv' : 'md'}`;
        try {
            const result = await window.electronAPI.exportSearchResults(content, defaultName);
            if (result?.success) {
                if (status) status.textContent = this.#t('lib.globalSearch.exported');
                window.showToast?.('success', this.#t('lib.globalSearch.exported'));
            } else if (!result?.canceled) {
                if (status) status.textContent = this.#t('lib.globalSearch.exportError');
                window.showToast?.('error', this.#t('lib.globalSearch.exportError'));
            }
        } catch (err) {
            if (status) status.textContent = this.#t('lib.globalSearch.exportError');
            window.showToast?.('error', this.#t('lib.globalSearch.exportError'));
        }
    }

    #renderGlobalResults(container, results, query) {
        container.replaceChildren();
        if (!results.length) {
            const empty = document.createElement('p');
            empty.textContent = this.#t('lib.search.noResults', { query });
            container.appendChild(empty);
            return;
        }
        const frag = document.createDocumentFragment();
        for (const result of results) {
            const row = document.createElement('button');
            row.type = 'button';
            row.className = 'library-global-result';
            row.dataset.bookId = result.bookId;
            row.dataset.format = result.format;
            row.dataset.page = String(result.page);
            const title = document.createElement('strong');
            title.textContent = `${result.title} · ${result.format.toUpperCase()} sayfa ${result.page}`;
            const context = document.createElement('span');
            context.textContent = result.excerpt;
            row.append(title, context);
            row.addEventListener('click', () => {
                const book = this.#globalSearchBooks.get(result.bookId);
                if (book && this.#onBookOpen) {
                    const target = result.format === 'epub' ? { page: result.page } : { page: result.page };
                    this.#onBookOpen(book, target);
                }
            });
            frag.appendChild(row);
        }
        container.appendChild(frag);
    }

    // Kitap verisi ayrı store'dan okunur; liste sorguları veriyi yüklemez (Y16)
    async getBook(id) {
        const meta = await this.#getBookMeta(id);
        if (!meta) return undefined;
        const file = await new Promise((resolve, reject) => {
            const store = this.#db.transaction([FILE_STORE], 'readonly').objectStore(FILE_STORE);
            const request = store.get(this.#normalizeId(id));
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        return { ...meta, data: file?.data };
    }

    // Düzenleme paneli kirli denetimi (saf): anlık değerler açılış anlık görüntüsüyle aynı mı?
    static libEditDirty(snapshot, current) {
        if (!snapshot) return false;
        const normTags = (v) => SharedBookTags.parseTags(v).join(', ');
        return (current?.title || '') !== snapshot.title
            || (current?.author || '') !== snapshot.author
            || normTags(current?.tags) !== normTags(snapshot.tags);
    }

    #editCurrentValues() {
        return {
            title: document.getElementById?.('book-edit-title')?.value || '',
            author: document.getElementById?.('book-edit-author')?.value || '',
            tags: document.getElementById?.('book-edit-tags')?.value || '',
            identifier: document.getElementById?.('book-edit-doi')?.value || '',
        };
    }

    #isEditDirty() {
        return BookLibrary.libEditDirty(this.#editingSnapshot, this.#editCurrentValues());
    }

    // Paneli kapatır. force değilse ve kaydedilmemiş değişiklik varsa onay sorar.
    #closeBookEdit(force = false) {
        if (!force && this.#editingBookId != null && this.#isEditDirty()) {
            if (!confirm(this.#t('lib.edit.dirty.confirm'))) return false;
        }
        const panel = document.getElementById('book-edit-panel');
        if (panel) panel.hidden = true;
        this.#editingBookId = null;
        this.#editingBookIdentifier = null;
        this.#editingSnapshot = null;
        return true;
    }

    #openBookEdit(book) {
        if (!book) return;
        // Başka kitabın paneline geçerken kaydedilmemiş değişiklik uyarısı ver;
        // aynı kitabın yenileme açılışı (zenginleştirme sonrası) serbesttir.
        if (this.#editingBookId != null && String(this.#editingBookId) !== String(book.id) && this.#isEditDirty()) {
            if (!confirm(this.#t('lib.edit.dirty.confirm'))) return;
        }
        this.#editingBookId = book.id;
        const titleInput = document.getElementById('book-edit-title');
        const authorInput = document.getElementById('book-edit-author');
        if (titleInput) titleInput.value = book.title || '';
        if (authorInput) authorInput.value = book.author || '';
        const tagsInput = document.getElementById('book-edit-tags');
        if (tagsInput) tagsInput.value = (book.tags || []).join(', ');
        const identifierInput = document.getElementById('book-edit-doi');
        const identifier = book.doi || book.isbn || '';
        if (identifierInput) identifierInput.value = identifier;
        this.#editingSnapshot = {
            title: book.title || '',
            author: book.author || '',
            tags: (book.tags || []).join(', '),
            identifier,
        };
        const panel = document.getElementById('book-edit-panel');
        if (panel) panel.hidden = false;
        this.#editingBookIdentifier = identifier || null;
        this.#refreshEnrichState();
        titleInput?.focus();
    }

    // Kimlikle düzenleme panelini açar (ekleme akışları ve dış çağrıcılar için).
    async openBookEditById(id) {
        const book = await this.getBook(id);
        if (book) this.#openBookEdit(book);
        return book || null;
    }

    // Düzenleme alanındaki DOI/ISBN girdisini normalize eder ({ type, value } | null).
    static parseIdentifier(raw) {
        const text = String(raw || '').trim();
        if (!text) return null;
        const doi = (window.SharedBookDoi || globalThis.SharedBookDoi)?.normalizeDoi?.(text) || null;
        if (doi) return { type: 'doi', value: doi };
        const isbn = (window.SharedBookIsbn || globalThis.SharedBookIsbn)?.normalizeIsbn?.(text) || null;
        if (isbn) return { type: 'isbn', value: isbn };
        return null;
    }

    #refreshEnrichState() {
        const parsed = BookLibrary.parseIdentifier(document.getElementById('book-edit-doi')?.value)
            || BookLibrary.parseIdentifier(this.#editingBookIdentifier);
        const btn = document.getElementById('book-enrich-btn');
        if (btn) btn.disabled = !parsed;
        const statusEl = document.getElementById('book-enrich-status');
        if (statusEl) {
            statusEl.textContent = parsed
                ? `${parsed.type.toUpperCase()}: ${parsed.value}`
                : this.#t('lib.enrich.noIsbn');
        }
    }

    // ISBN/DOI ile üstveri zenginleştirme (opt-in): Open Library / DataCite'tan
    // çeker ve yalnızca dolu alanları yazar; kapak ayrıca bağlanır.
    // Zenginleştirme yazma planı (saf): başlık/yazar yalnızca boş ya da yer-tutu ise
    // doldurulur (elle düzeltmeler ezilmez); konular mevcut etiketlere eklenir.
    static enrichUpdates(book, res) {
        const isBlank = (v) => !String(v || '').trim() || v === 'Bilinmeyen' || v === 'Bilinmeyen Yazar';
        const updates = {};
        if (res?.title && isBlank(book?.title)) updates.title = res.title;
        if (res?.author && isBlank(book?.author)) updates.author = res.author;
        if (Array.isArray(res?.subjects) && res.subjects.length) {
            updates.tags = SharedBookTags.parseTags([...SharedBookTags.parseTags(book?.tags), ...res.subjects]).join(', ');
        }
        return updates;
    }

    #enrichBook() {
        // Düzenleme paneli düğmesinin ince sarmalayıcısı: girdi değeri okunur,
        // akış test edilebilir kamusal yolda yürür.
        return this.enrichBookById(this.#editingBookId, {
            identifierRaw: document.getElementById('book-edit-doi')?.value,
        });
    }

    // Tekli zenginleştirme: identifierRaw verilmezse kayıttaki DOI/ISBN kullanılır.
    // Kullanıcının düzenleme alanına girdiği DOI/ISBN kayda işlenir ki toplu
    // zenginleştirme ve sonraki açılışlar da aynı tanımlayıcıyı kullansın.
    async enrichBookById(id, { identifierRaw } = {}) {
        const statusEl = document.getElementById('book-enrich-status');
        const setStatus = (t) => { if (statusEl) statusEl.textContent = t; };
        const book = id != null ? await this.getBook(id) : null;
        if (!book) return;
        const parsed = BookLibrary.parseIdentifier(identifierRaw)
            || BookLibrary.parseIdentifier(book.doi || book.isbn);
        if (!parsed) {
            setStatus(this.#t('lib.enrich.noIsbn'));
            return;
        }
        if (!window.electronAPI?.fetchIsbnMetadata) {
            setStatus(this.#t('lib.enrich.error', { error: 'API yok' }));
            return;
        }
        // Kullanıcının düzenleme alanına girdiği DOI/ISBN kayda işlenir ki toplu
        // zenginleştirme ve sonraki açılışlar da aynı tanımlayıcıyı kullansın.
        if (parsed.type === 'doi' && book.doi !== parsed.value) await this.updateBookMetadata(id, { doi: parsed.value });
        if (parsed.type === 'isbn' && book.isbn !== parsed.value) await this.updateBookMetadata(id, { isbn: parsed.value });
        setStatus(this.#t('lib.enrich.working'));
        try {
            const res = parsed.type === 'doi'
                ? await window.electronAPI.fetchIsbnMetadata(null, parsed.value)
                : await window.electronAPI.fetchIsbnMetadata(parsed.value);
            if (!res?.success) {
                setStatus(res?.notFound
                    ? this.#t('lib.enrich.noResult')
                    : this.#t('lib.enrich.error', { error: res?.error || '' }));
                return;
            }
            const updates = BookLibrary.enrichUpdates(book, res);
            if (Object.keys(updates).length) await this.updateBookMetadata(id, updates);
            if (res.cover?.data) {
                try { await this.setBookCover(id, res.cover.data); } catch (e) { /* kapak atlandı */ }
            }
            const fresh = await this.getBook(id);
            if (fresh) this.#openBookEdit(fresh);
            if (Object.keys(updates).length || res.cover?.data) {
                setStatus(this.#t('lib.enrich.done'));
                window.showToast?.('success', this.#t('lib.enrich.done'));
            } else {
                setStatus(this.#t('lib.enrich.nothing'));
            }
            await this.renderLibrary();
        } catch (err) {
            setStatus(this.#t('lib.enrich.error', { error: err?.message || err }));
        }
    }

    // Toplu zenginleştirme adayları: ISBN kayıtlı ve yazar/başlığı boş ya da kapağı eksik kitaplar.
    async getEnrichCandidates() {
        const blank = (v) => !String(v || '').trim() || v === 'Bilinmeyen' || v === 'Bilinmeyen Yazar';
        const books = await this.getAllBooks();
        return books.filter((b) => (b.isbn || b.doi) && (blank(b.author) || blank(b.title) || !b.hasCover));
    }

    // Toplu ISBN zenginleştirme (opt-in düğme): adayları sırayla çeker; enrichUpdates
    // doldur-only yazma planını, kapak yalnızca eksikse uygulanır. Özet nesnesi döner.
    async enrichMissingBooks() {
        const statusEl = document.getElementById('library-enrich-batch-status');
        const btn = document.getElementById('library-enrich-batch-btn');
        const setStatus = (t) => { if (statusEl) statusEl.textContent = t; };
        const empty = { updated: 0, skipped: 0, failed: 0, total: 0 };
        if (!window.electronAPI?.fetchIsbnMetadata) {
            setStatus(this.#t('lib.enrich.error', { error: 'API yok' }));
            return empty;
        }
        const candidates = await this.getEnrichCandidates();
        if (!candidates.length) {
            setStatus(this.#t('lib.enrichBatch.none'));
            return empty;
        }
        if (!confirm(this.#t('lib.enrichBatch.confirm', { count: candidates.length }))) {
            return { ...empty, total: candidates.length, cancelled: true };
        }
        if (btn) btn.disabled = true;
        let updated = 0;
        let skipped = 0;
        let failed = 0;
        try {
            for (let i = 0; i < candidates.length; i++) {
                const book = candidates[i];
                setStatus(this.#t('lib.enrichBatch.working', { done: i, total: candidates.length }));
                try {
                    const res = await window.electronAPI.fetchIsbnMetadata(book.isbn, book.doi);
                    if (!res?.success) { failed++; continue; }
                    const updates = BookLibrary.enrichUpdates(book, res);
                    let changed = false;
                    if (Object.keys(updates).length) {
                        await this.updateBookMetadata(book.id, updates);
                        changed = true;
                    }
                    if (res.cover?.data && !book.hasCover) {
                        try { await this.setBookCover(book.id, res.cover.data); changed = true; } catch { /* kapak atlandı */ }
                    }
                    if (changed) updated++; else skipped++;
                } catch { failed++; }
            }
        } finally {
            if (btn) btn.disabled = false;
        }
        const summary = this.#t('lib.enrichBatch.done', { updated, skipped, failed });
        setStatus(summary);
        window.showToast?.(failed && !updated ? 'error' : 'success', summary);
        await this.renderLibrary();
        return { updated, skipped, failed, total: candidates.length };
    }

    async #saveBookEdit() {
        const id = this.#editingBookId;
        if (!id) return;
        const titleEl = document.getElementById('book-edit-title');
        const title = titleEl?.value || '';
        if (!title.trim()) {
            // Boş başlık kabul edilmez: eski başlığı sessizce koruyup "kaydedildi" deme.
            window.showToast?.('error', this.#t('lib.edit.titleRequired'));
            titleEl?.focus();
            return;
        }
        const author = document.getElementById('book-edit-author')?.value || '';
        const tags = SharedBookTags.parseTags(document.getElementById('book-edit-tags')?.value || '');
        const identifierRaw = (document.getElementById('book-edit-doi')?.value || '').trim();
        let identifierUpdate = {};
        if (identifierRaw) {
            const parsed = BookLibrary.parseIdentifier(identifierRaw);
            if (!parsed) {
                window.showToast?.('error', this.#t('lib.edit.identifier.invalid'));
                document.getElementById('book-edit-doi')?.focus();
                return;
            }
            identifierUpdate = { [parsed.type]: parsed.value };
        } else if (this.#editingBookIdentifier) {
            identifierUpdate = { isbn: '', doi: '' };
        }
        try {
            await this.updateBookMetadata(id, { title, author, tags, ...identifierUpdate });
            this.#closeBookEdit(true);
            await this.renderLibrary();
        } catch (err) {
            window.showToast?.('error', this.#t('lib.edit.save.error', { error: err?.message || err }));
        }
    }

    // Başlık/yazar güncellemesi: IndexedDB ve TOML aynı anda güncellenir.
    async updateBookMetadata(id, { title, author, tags, isbn, doi } = {}) {
        const meta = await this.#getBookMeta(id);
        if (!meta) throw new Error('Kitap bulunamadı');
        const nextTitle = String(title ?? '').trim();
        if (nextTitle) meta.title = nextTitle;
        // Kısmi çağrılar (örn. yalnızca ISBN/etiket) yazarı silmesin; bilinçli temizleme '' ile gelir.
        if (author !== undefined) meta.author = String(author ?? '').trim();
        if (tags !== undefined) meta.tags = SharedBookTags.parseTags(tags);
        if (isbn !== undefined) {
            const normalized = (window.SharedBookIsbn || globalThis.SharedBookIsbn)?.normalizeIsbn?.(isbn) || null;
            if (normalized) meta.isbn = normalized;
            else delete meta.isbn;
        }
        if (doi !== undefined) {
            const normalized = (window.SharedBookDoi || globalThis.SharedBookDoi)?.normalizeDoi?.(doi) || null;
            if (normalized) meta.doi = normalized;
            else delete meta.doi;
        }
        meta.normalizeTitle = libNormalizeText(meta.title);
        meta.normalizeAuthor = libNormalizeText(meta.author);
        await new Promise((resolve, reject) => {
            const transaction = this.#db.transaction([STORE_NAME], 'readwrite');
            transaction.objectStore(STORE_NAME).put(meta);
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });
        this.#metaCacheDirty = true;
        // TOML yazılamazsa hata yukarı taşınır: düzenleme paneli açık kalıp bildirir.
        // (IndexedDB çoktan yazıldı; TOML bir sonraki başarılı yazımda ya da açılış
        // uzlaştırmasında eşitlenir.)
        if (!await this.#saveMetadataToToml(meta)) {
            throw new Error(this.#t('lib.toml.saveFailed'));
        }
        return meta;
    }

    // Etiketi tüm kitaplarda (çöptekiler dahil) yeniden adlandırır; dönen değer güncellenen kitap sayısı.
    // TOML yazılamayan kitaplar IDB'ye yazılmış sayılır; ilk hata tur sonunda fırlatılır.
    async renameBookTag(oldTag, newTag) {
        const from = SharedBookTags.normalizeTag(oldTag);
        const to = SharedBookTags.normalizeTag(newTag);
        if (!from || !to) throw new Error(this.#t('lib.tags.renameEmpty'));
        if (from === to) return 0;
        const books = await this.getAllBooks({ includeTrashed: true });
        let updated = 0;
        let firstError = null;
        for (const book of books) {
            const current = SharedBookTags.parseTags(book.tags);
            if (!current.includes(from)) continue;
            try {
                await this.updateBookMetadata(book.id, { tags: SharedBookTags.renameInTags(current, from, to) });
                updated++;
            } catch (err) {
                firstError ||= err;
            }
        }
        if (firstError) throw firstError;
        return updated;
    }

    // Üst çubuk altı etiket çipleri: sayılara göre sıralı; aktif '#etiket' sorgusu vurgulanır.
    // Aynı sayımlar datalist önerisini de besler. Çöp görünümünde gizlenir.
    #renderTagChips(books) {
        const wrap = this.#containerEl?.querySelector?.('#library-tags');
        if (!wrap) return;
        if (this.#trashMode) { wrap.hidden = true; return; }
        const counts = SharedBookTags.tagCounts(books);
        wrap.hidden = !counts.length;
        const query = (this.#containerEl.querySelector('#library-search')?.value || '').trim();
        const activeTag = query.startsWith('#') ? SharedBookTags.normalizeTag(query.slice(1)) : '';
        wrap.innerHTML = counts.map(({ tag, count }) =>
            `<span class="tag-chip${tag === activeTag ? ' active' : ''}">` +
            `<button type="button" class="tag-chip-filter" data-tag-filter="${libEscapeHtml(tag)}" aria-label="${libEscapeHtml(tag)} ${count} — ${libEscapeHtml(this.#t('lib.tags.filter', { tag }))}" aria-pressed="${tag === activeTag ? 'true' : 'false'}" title="#${libEscapeHtml(tag)}">${libEscapeHtml(tag)} <span class="tag-chip-count">${count}</span></button>` +
            `<button type="button" class="tag-chip-rename" data-tag-rename="${libEscapeHtml(tag)}" aria-label="${libEscapeHtml(this.#t('lib.tags.rename'))}" title="${libEscapeHtml(this.#t('lib.tags.rename'))}">✎</button>` +
            `</span>`).join('');
        const list = this.#containerEl.querySelector('#book-edit-tags-list');
        if (list) list.innerHTML = counts.map(({ tag }) => `<option value="${libEscapeHtml(tag)}"></option>`).join('');
    }

    // Satır içi yeniden adlandırma paneli (prompt yerine).
    #openTagRename(tag) {
        const panel = this.#containerEl?.querySelector?.('#tag-rename-panel');
        if (!panel) return;
        this.#renamingTag = tag;
        panel.hidden = false;
        const oldEl = this.#containerEl.querySelector('#tag-rename-old');
        if (oldEl) oldEl.textContent = `#${tag}`;
        const input = this.#containerEl.querySelector('#tag-rename-new');
        if (input) { input.value = tag; input.focus(); input.select?.(); }
        const status = this.#containerEl.querySelector('#tag-rename-status');
        if (status) status.textContent = '';
    }

    #closeTagRename() {
        const panel = this.#containerEl?.querySelector?.('#tag-rename-panel');
        if (panel) panel.hidden = true;
        this.#renamingTag = null;
    }

    async #saveTagRename() {
        const from = this.#renamingTag;
        const input = this.#containerEl?.querySelector?.('#tag-rename-new');
        const status = this.#containerEl?.querySelector?.('#tag-rename-status');
        if (!from || !input) return;
        const to = SharedBookTags.normalizeTag(input.value);
        if (!to) {
            if (status) status.textContent = this.#t('lib.tags.renameEmpty');
            input.focus();
            return;
        }
        try {
            const count = await this.renameBookTag(from, to);
            const msg = count ? this.#t('lib.tags.renamed', { old: from, new: to, count }) : '';
            this.#closeTagRename();
            await this.renderLibrary();
            if (msg) window.showToast?.('success', msg);
        } catch (err) {
            if (status) status.textContent = this.#t('lib.tags.renameError', { error: err?.message || err });
        }
    }

    #libraryViewStorage() {
        try { return window.localStorage; } catch { return null; }
    }

    // Anlık kitaplık durumu (arama/biçim/sıralama/kural): kayıtlı görünümün içeriği budur.
    #captureViewState() {
        const q = (sel) => this.#containerEl?.querySelector?.(sel);
        return {
            query: q('#library-search')?.value || '',
            format: q('#library-format-filter')?.value || 'all',
            sort: q('#library-sort')?.value || 'added',
            rule: this.#smartList || '',
        };
    }

    // Akıllı liste kuralı doğrulaması: tek kaynak SharedLibraryViews.RULES
    // (kural eklemek için iki dosyayı da elle güncellemek gerekmez).
    #normalizeSmartRule(rule) {
        const rules = window.SharedLibraryViews?.RULES || [];
        return rules.includes(rule) ? rule : null;
    }

    // Akıllı liste kuralını seçer ya da kapatır (kayıtlı görünüme dahil edilir).
    setSmartList(rule) {
        this.#smartList = this.#normalizeSmartRule(rule);
        this.renderLibrary();
    }

    #applyLibraryView(view) {
        const search = this.#containerEl?.querySelector?.('#library-search');
        if (search) search.value = view.query || '';
        const format = this.#containerEl?.querySelector?.('#library-format-filter');
        if (format) format.value = view.format || 'all';
        const sort = this.#containerEl?.querySelector?.('#library-sort');
        if (sort) sort.value = view.sort || 'added';
        this.#smartList = this.#normalizeSmartRule(view.rule);
        this.renderLibrary();
    }

    #removeLibraryView(name) {
        const api = window.SharedLibraryViews;
        if (!api) return;
        api.save(this.#libraryViewStorage(), api.removeView(api.load(this.#libraryViewStorage()), name));
        this.#renderLibraryViews();
    }

    // Kayıtlı görünüm çipleri: aktif durumla eşleşen vurgulanır. Çöp görünümünde gizlenir.
    #renderLibraryViews() {
        const bar = this.#containerEl?.querySelector?.('#library-views');
        if (!bar) return;
        if (this.#trashMode) { bar.hidden = true; return; }
        const api = window.SharedLibraryViews;
        if (!api) { bar.hidden = true; return; }
        bar.hidden = !this.#viewsOpen;
        const chips = this.#containerEl.querySelector('#library-views-chips');
        if (!chips) return;
        const views = api.load(this.#libraryViewStorage());
        const current = this.#captureViewState();
        // Sıra = karar akışı: hiç girilmemiş → yarım kalan → yeni eklenen.
        const smartRules = [['unread', 'lib.smart.unread'], ['in-progress', 'lib.smart.inProgress'], ['added-month', 'lib.smart.addedMonth']]
            .filter(([rule]) => (window.SharedLibraryViews?.RULES || []).includes(rule));
        const smartHtml = smartRules
            .map(([rule, key]) => `<span class="view-chip${this.#smartList === rule ? ' active' : ''}"><button type="button" class="view-chip-apply" data-smart-rule="${rule}" aria-pressed="${this.#smartList === rule ? 'true' : 'false'}">${libEscapeHtml(this.#t(key))}</button></span>`).join('');
        chips.innerHTML = smartHtml + views.map((view) =>
            `<span class="view-chip${api.sameState(view, current) ? ' active' : ''}">` +
            `<button type="button" class="view-chip-apply" data-view-name="${libEscapeHtml(view.name)}" aria-label="${libEscapeHtml(this.#t('lib.views.apply', { name: view.name }))}" aria-pressed="${api.sameState(view, current) ? 'true' : 'false'}">${libEscapeHtml(view.name)}</button>` +
            `<button type="button" class="view-chip-remove" data-view-remove="${libEscapeHtml(view.name)}" aria-label="${libEscapeHtml(this.#t('lib.views.remove'))}" title="${libEscapeHtml(this.#t('lib.views.remove'))}">×</button>` +
            `</span>`).join('');
    }

    // Paneldeki adla anlık durumu kaydeder (aynı ad güncellenir).
    #saveCurrentView() {
        const api = window.SharedLibraryViews;
        const panel = this.#containerEl?.querySelector?.('#library-view-save-panel');
        const input = this.#containerEl?.querySelector?.('#library-view-name');
        const status = this.#containerEl?.querySelector?.('#library-view-status');
        if (!api || !panel || !input) return;
        const normalized = api.normalizeView({ name: input.value, ...this.#captureViewState() });
        if (!normalized) {
            if (status) status.textContent = this.#t('lib.views.nameRequired');
            input.focus();
            return;
        }
        const storage = this.#libraryViewStorage();
        if (!api.save(storage, api.upsert(api.load(storage), normalized))) {
            if (status) status.textContent = this.#t('lib.views.saveError');
            return;
        }
        panel.hidden = true;
        input.value = '';
        this.#renderLibraryViews();
        window.showToast?.('success', this.#t('lib.views.saved', { name: normalized.name }));
    }

    // lastReadAt verilirse (senkron içe aktarma) o damga korunur; saat kaymasına
    // karşı geleceğe taşmaz. Verilmezse okuma anı (şimdi) yazılır.
    async updateBookPosition(id, position, lastReadAt) {
        const meta = await this.#getBookMeta(id);
        if (!meta) return;

        // F1: kısmi güncellemelerde mevcut cfi/page korunur
        meta.lastPosition = { ...(meta.lastPosition || {}), ...(position || {}) };
        const ts = Number(lastReadAt);
        meta.lastReadAt = Number.isFinite(ts) && ts > 0 ? Math.min(ts, Date.now()) : Date.now();

        // Yalnızca meta kaydı yazılır; kitap verisi (bookFiles) dokunulmaz (Y16)
        await new Promise((resolve, reject) => {
            const transaction = this.#db.transaction([STORE_NAME], 'readwrite');
            const request = transaction.objectStore(STORE_NAME).put(meta);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });

        this.#metaCacheDirty = true;

        // Also update TOML metadata
        await this.#saveMetadataToToml(meta);
    }

    async loadBookPositionFromToml(bookId) {
        try {
            if (window.electronAPI?.loadBookMetadata) {
                const result = await window.electronAPI.loadBookMetadata(String(bookId));
                if (!result?.success) {
                    console.warn('[Library] TOML konumu okunamadı:', result?.error || 'bilinmeyen hata');
                    return null;
                }
                if (result.book) {
                    console.log('[Library] Loaded position from TOML:', result.book.last_page);
                    return { page: result.book.last_page || 1, cfi: result.book.last_cfi || '' };
                }
            }
        } catch (error) {
            console.error('[Library] Error loading position from TOML:', error);
        }
        return null;
    }

    // OCR önbelleği (kitap kimliği + sayfa)
    async getOcrText(bookId, page) {
        return new Promise((resolve, reject) => {
            const request = this.#db.transaction([OCR_STORE], 'readonly')
                .objectStore(OCR_STORE).get(`${bookId}:${page}`);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }

    async getOcrTextEntries(keys) {
        const uniqueKeys = [...new Set(keys || [])];
        if (!uniqueKeys.length) return {};
        return new Promise((resolve, reject) => {
            const transaction = this.#db.transaction([OCR_STORE], 'readonly');
            const store = transaction.objectStore(OCR_STORE);
            const entries = {};
            let pending = uniqueKeys.length;
            uniqueKeys.forEach(key => {
                const request = store.get(key);
                request.onsuccess = () => {
                    if (request.result !== undefined) entries[String(key)] = request.result;
                    if (--pending === 0) resolve(entries);
                };
                request.onerror = () => reject(request.error);
            });
            transaction.onerror = () => reject(transaction.error);
        });
    }

    // Yedekleme için tüm OCR kayıtları ("bookId:page" -> sonuç)
    async getAllOcrText() {
        return new Promise((resolve, reject) => {
            const keysRequest = this.#db.transaction([OCR_STORE], 'readonly').objectStore(OCR_STORE).getAllKeys();
            keysRequest.onsuccess = () => {
                const keys = keysRequest.result || [];
                const store = this.#db.transaction([OCR_STORE], 'readonly').objectStore(OCR_STORE);
                const out = {};
                let pending = keys.length;
                if (!pending) { resolve(out); return; }
                keys.forEach(key => {
                    const request = store.get(key);
                    request.onsuccess = () => {
                        out[String(key)] = request.result;
                        if (--pending === 0) resolve(out);
                    };
                    request.onerror = () => reject(request.error);
                });
            };
            keysRequest.onerror = () => reject(keysRequest.error);
        });
    }

    async restoreOcrText(entries) {
        return new Promise((resolve, reject) => {
            const transaction = this.#db.transaction([OCR_STORE], 'readwrite');
            const store = transaction.objectStore(OCR_STORE);
            Object.entries(entries || {}).forEach(([key, value]) => store.put(value, key));
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });
    }

    // Rollback sırasında yeni eklenen OCR anahtarlarını siler.
    async deleteOcrKeys(keys) {
        if (!keys?.length) return;
        await new Promise((resolve, reject) => {
            const transaction = this.#db.transaction([OCR_STORE], 'readwrite');
            const store = transaction.objectStore(OCR_STORE);
            keys.forEach(key => store.delete(key));
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });
    }

    async setOcrText(bookId, page, result) {
        return new Promise((resolve, reject) => {
            const transaction = this.#db.transaction([OCR_STORE], 'readwrite');
            transaction.objectStore(OCR_STORE).put(result, `${bookId}:${page}`);
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });
    }

    #toTomlPayload(meta) {
        return {
            id: String(meta.id),
            title: String(meta.title || ''),
            author: String(meta.author || ''),
            format: String(meta.format || ''),
            total_pages: Number(meta.totalPages) || 0,
            last_page: Number(meta.lastPosition?.page) || 1,
            last_cfi: String(meta.lastPosition?.cfi || ''),
            added_at: meta.addedAt ? new Date(meta.addedAt).toISOString() : '',
            last_read_at: meta.lastReadAt ? new Date(meta.lastReadAt).toISOString() : '',
        };
    }

    async #getOcrEntriesFor(id) {
        const all = await this.getAllOcrText();
        const prefix = String(id);
        // Anahtarlar "id:sayfa" veya "id@lang:sayfa" biçiminde; "restore-1",
        // "restore-10:7" ile eşleşmemeli.
        return Object.fromEntries(Object.entries(all || {})
            .filter(([key]) => String(key).startsWith(`${prefix}:`) || String(key).startsWith(`${prefix}@`)));
    }

    async deleteBook(id) {
        const key = this.#normalizeId(id);

        // TOML silmeyi önce dene: bozuksa/yazılamıyorsa yerel veriye dokunma.
        let tomlDeleted = false;
        if (window.electronAPI?.deleteBookMetadata) {
            const result = await window.electronAPI.deleteBookMetadata(String(key));
            if (!result?.success) {
                throw new Error(`TOML kaydı silinemedi: ${result?.error || 'bilinmeyen hata'}`);
            }
            tomlDeleted = true;
        }

        // Yerel silme başarısız olursa TOML kaydını geri yazabilmek için anlık görüntü.
        const meta = await this.#getBookMeta(key);
        const file = await this.#getBookFile(key);
        const ocr = await this.#getOcrEntriesFor(key);
        // Arama endeksindeki sayfa metinlerini de temizle (kitap silindi)
        if (this.#searchIndex && meta?.fileHash) {
            this.#searchIndex.invalidateBook(key, meta.fileHash).catch(() => {});
        }
        try {
            await new Promise((resolve, reject) => {
                const transaction = this.#db.transaction([STORE_NAME, FILE_STORE, OCR_STORE], 'readwrite');
                transaction.objectStore(STORE_NAME).delete(key);
                transaction.objectStore(FILE_STORE).delete(key);
                // Dil ekiyle yazılan OCR anahtarları ("id@lang:page") da silinmeli.
                Object.keys(ocr).forEach((entryKey) => transaction.objectStore(OCR_STORE).delete(entryKey));
                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error);
            });
        } catch (err) {
            if (tomlDeleted && meta && window.electronAPI?.saveBookMetadata) {
                try {
                    await window.electronAPI.saveBookMetadata(this.#toTomlPayload(meta));
                } catch (_) {}
            }
            throw err;
        }
        this.#metaCacheDirty = true; // IDB silme tamam; liste artık kitabı içermemeli
        // #14: kitap silinince localStorage'daki vurgu kayıtları (ana, seq, karantina) da temizlenir
        if (typeof window !== 'undefined' && window.SharedHighlightStore) {
            window.SharedHighlightStore.purgeBook(window.localStorage, key);
        }
        // #14 EPUB tarafı: epub-highlights-<id> ve karantina kopyaları da temizlenir
        if (typeof window !== 'undefined' && window.SharedEpubHighlights) {
            window.SharedEpubHighlights.purgeBook(window.localStorage, key);
        }
        // Silinen vurguların kalıcı çöpü de kitap silinince temizlenir.
        if (typeof window !== 'undefined' && window.SharedHighlightTrash) {
            window.SharedHighlightTrash.purgeBook(window.localStorage, key);
        }
        return { success: true };
    }

    async renderLibrary() {
        const grid = this.#containerEl?.querySelector('#library-grid');
        const empty = this.#containerEl?.querySelector('#library-empty');
        if (!grid) return;

        // Süresi dolan çöp kayıtlarını oturumda bir kez kalıcı temizle.
        if (!this.#trashPurgeChecked) {
            this.#trashPurgeChecked = true;
            await this.purgeExpiredTrash().catch(() => {});
        }
        const trashToggle = this.#containerEl.querySelector('#library-trash-toggle');
        trashToggle?.classList.toggle('active', this.#trashMode);
        const emptyTrashBtn = this.#containerEl.querySelector('#library-empty-trash');
        if (emptyTrashBtn) emptyTrashBtn.hidden = !this.#trashMode;
        grid.classList.toggle('trash-mode', this.#trashMode);

        // Y16: önceki kart kapak URL'lerini serbest bırak
        grid.querySelectorAll('img[src^="blob:"]').forEach(img => URL.revokeObjectURL(img.src));

        const allBooks = this.#trashMode ? await this.getTrashedBooks() : await this.getAllBooks();
        // Toplu seçimde artık var olmayan kimlikleri buda (silinen kitaplar sayaçta hayalet bırakmasın)
        if (this.#selectedIds.size) {
            const alive = new Set(allBooks.map(b => String(b.id)));
            this.#selectedIds = new Set([...this.#selectedIds].filter(id => alive.has(id)));
        }
        this.#updateSelectedCount();
        let books = allBooks;
        this.#renderTagChips(allBooks);
        this.#renderLibraryViews();

        // Son açılanlar şeridi
        let recentStrip = this.#containerEl.querySelector('#recent-strip');
        if (!recentStrip) {
            recentStrip = document.createElement('div');
            recentStrip.id = 'recent-strip';
            recentStrip.className = 'recent-strip';
            this.#containerEl.insertBefore(recentStrip, grid);
        }
        try {
            const recentIds = this.#trashMode ? [] : JSON.parse(localStorage.getItem('recent-books') || '[]');
            const recentBooks = recentIds.map(id => allBooks.find(b => b.id === id)).filter(Boolean);
            // "Devam et" rafı: biten kitaplar gösterilmez; yüzde ilerlemesi düğmede görünür.
            const ongoing = recentBooks
                .map(b => ({ book: b, pct: window.SharedReadingProgress?.percentFromPosition?.(b.lastPosition, b.totalPages) ?? 0 }))
                .filter(x => x.pct < 100);
            recentStrip.innerHTML = ongoing.length
                ? `<span class="recent-label">${this.#t('lib.recent')}</span> ` +
                  ongoing.map(({ book: b, pct }) => `<button class="recent-btn" data-id="${libEscapeHtml(b.id)}" title="${libEscapeHtml(b.title)}${pct > 0 ? ` — %${pct}` : ''}">${libEscapeHtml(b.title)}${pct > 0 ? `<span class="recent-pct">%${pct}</span>` : ''}</button>`).join('')
                : '';
            recentStrip.querySelectorAll('.recent-btn').forEach(btn => {
                btn.addEventListener('click', () => this.#openBook(this.#normalizeId(btn.dataset.id)));
            });
        } catch (e) {
            recentStrip.innerHTML = '';
        }

        // Arama filtresi: '#etiket' ile etiket, diğerinde başlık/yazar.
        // İndeks yardımı: '#' aramasında yalnızca etiketi taşıyan kayıtlar taranır
        // (#booksMatchingTag), metin aramasında da indeksten gelen normalize alanlar
        // kullanılır; biçim filtresi indeksten gelen aday kümesini daraltır.
        const query = (this.#containerEl.querySelector('#library-search')?.value || '').trim();
        const formatFilter = this.#containerEl.querySelector('#library-format-filter')?.value || 'all';
        if (query.startsWith('#')) {
            if (this.#trashMode) {
                const wanted = SharedBookTags.normalizeTag(query.slice(1));
                books = books.filter(b => SharedBookTags.parseTags(b.tags).includes(wanted));
            } else {
                books = await this.#booksMatchingTag(query.slice(1));
            }
        } else if (query) {
            const needle = libNormalizeText(query);
            books = books.filter(b =>
                (b.normalizeTitle || libNormalizeText(b.title)).includes(needle) ||
                (b.normalizeAuthor || libNormalizeText(b.author)).includes(needle));
        }

        // Biçim filtresi: PDF / EPUB
        if (formatFilter !== 'all') books = books.filter(b => b.format === formatFilter);

        // Akıllı liste kuralı (oturumluk): çöp görünümünde uygulanmaz.
        if (!this.#trashMode && this.#smartList && window.SharedLibraryViews) {
            books = books.filter(b => window.SharedLibraryViews.matchesRule(b, this.#smartList));
        }

        // Sıralama
        const sort = this.#containerEl.querySelector('#library-sort')?.value || 'added';
        if (sort === 'title') {
            // İndeksten gelen normalize başlık: Türkçe sıralamaya yakın ve ucuz
            books.sort((a, b) => String(a.normalizeTitle || libNormalizeText(a.title))
                .localeCompare(String(b.normalizeTitle || libNormalizeText(b.title)), 'tr'));
        } else if (sort === 'recent') {
            books.sort((a, b) => (b.lastReadAt || b.addedAt || 0) - (a.lastReadAt || a.addedAt || 0));
        } else {
            books.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
        }

        if (books.length === 0) {
            grid.innerHTML = '';
            if (empty) {
                empty.classList.remove('hidden');
                empty.querySelector('p').textContent = query
                    ? this.#t('lib.emptySearch')
                    : this.#t(this.#trashMode ? 'lib.trash.empty' : (this.#smartList ? 'lib.smart.empty' : 'lib.empty'));
            }
            return;
        }

        empty?.classList.add('hidden');
        // Sanallaştırılmış çizim: DOM'da yalnızca görünen kartlar + birkaç satır fazlası
        // bulunur. Kartlar veri olarak `books` dizisinde tutulur; boşluk (spacer) kaydırma
        // çubuğunun uzunluğunu korur, kaydırma sırasında pencere yeniden doldurulur.
        await this.#renderVirtualGrid(books, grid);
    }

    // Araçlar menüsünü kapatır; aria-expanded durumunu da eşitler. Odak geri istenirse
    // tetikleyici düğmeye döner (eylem düğmesi/Escape yoluyla).
    #closeToolsMenu(focusBack = false) {
        const menu = this.#containerEl?.querySelector('#library-tools-menu');
        if (!menu || menu.hidden) return;
        menu.hidden = true;
        const btn = this.#containerEl.querySelector('#library-tools-btn');
        btn?.setAttribute('aria-expanded', 'false');
        if (focusBack) btn?.focus();
    }

    // Seçili kart sayısını güncelle ve toplu silme düğmesini göster/gizle
    #updateSelectedCount() {
        const count = this.#selectedIds.size;
        const btn = this.#containerEl.querySelector('#library-delete-selected');
        const label = this.#containerEl.querySelector('#library-selected-count');
        const clearBtn = this.#containerEl.querySelector('#library-clear-selection');
        const tagBtn = this.#containerEl.querySelector('#library-bulk-tag');
        const untagBtn = this.#containerEl.querySelector('#library-bulk-untag');
        if (label) label.textContent = String(count);
        if (btn) btn.hidden = count === 0 || this.#trashMode;
        if (clearBtn) clearBtn.hidden = count === 0 || this.#trashMode;
        if (tagBtn) tagBtn.hidden = count === 0 || this.#trashMode;
        if (untagBtn) untagBtn.hidden = count === 0 || this.#trashMode;
        // Toplu seçimde birincil satır yerini bağlam satırına bırakır; çöp kutusunda
        // ikisi de görünür (kutusuna dönüş düğmesi birincil satırda kalır).
        const hasSelection = count > 0 && !this.#trashMode;
        if (hasSelection) this.#closeToolsMenu(); // gizlenen satırda açık menü/bayat aria kalmasın
        const primary = this.#containerEl.querySelector('.library-primary-actions');
        const contextRow = this.#containerEl.querySelector('#library-selection-actions');
        if (primary) primary.hidden = hasSelection;
        if (contextRow) contextRow.hidden = !(hasSelection || this.#trashMode);
    }

    // Seçili kitaplardan etiketleri toplu kaldır (etiketin olduğu kitaplar sayılır)
    async removeTagsFromBooks(ids, tagsInput) {
        const wanted = SharedBookTags.parseTags(tagsInput);
        if (!wanted.length || !ids?.length) return 0;
        let done = 0;
        for (const id of ids) {
            try {
                const meta = await this.#getBookMeta(id);
                if (!meta) continue;
                const current = SharedBookTags.parseTags(meta.tags);
                const next = current.filter(t => !wanted.includes(t));
                if (next.length === current.length) continue;
                await this.updateBookMetadata(id, { tags: next });
                done++;
            } catch (err) { console.error('[Library] Toplu etiket kaldırma hatası:', err); }
        }
        return done;
    }

    // Seçili kitaplara etiketleri toplu ekle (mevcut etiketler korunur, yinelenenler elenir)
    async addTagsToBooks(ids, tagsInput) {
        const wanted = SharedBookTags.parseTags(tagsInput);
        if (!wanted.length || !ids?.length) return 0;
        let done = 0;
        for (const id of ids) {
            try {
                const meta = await this.#getBookMeta(id);
                if (!meta) continue;
                const merged = SharedBookTags.parseTags([...SharedBookTags.parseTags(meta.tags), ...wanted]);
                await this.updateBookMetadata(id, { tags: merged });
                done++;
            } catch (err) { console.error('[Library] Toplu etiket hatası:', err); }
        }
        return done;
    }

    // Sanallaştırılmış kitaplık ızgarası. Sabit kart yüksekliği (CARD_H) varsayılır:
    // görünür pencere + 2 satır fazlası DOM'a yazılır, üstte/altta spacer div'leri
    // kaydırma uzunluğunu korur. Böylece 5000 kitapta DOM düğüm sayısı sabit kalır.
    async #renderVirtualGrid(books, grid) {
        // Kart yüksekliği + satır aralığı: ilk pencerede gerçek karttan ölçülür (CSS'e ve
        // pencere genişliğine göre değişir); ölçüm yoksa 400 px varsayılır.
        const CARD_H = this.#virtualCardH || 400;
        this.#virtualObserver?.disconnect?.();
        this.#virtualObserver = null;
        this.#coverObserver?.disconnect?.();
        this.#coverObserver = null;

        grid.innerHTML = '';
        const spacerTop = document.createElement('div');
        spacerTop.className = 'library-grid-spacer-top';
        const spacerBottom = document.createElement('div');
        spacerBottom.className = 'library-grid-spacer-bottom';
        const row = document.createElement('div');
        row.className = 'library-grid-row';
        // Gerçek pencereyi saran kutu: alt/üst boşluklar bu kutunun İÇİNDE olmalı, yoksa
        // CSS grid kapsayıcısındaki boşluk div'leri satır yerine sütun olarak dizilir.
        const windowEl = document.createElement('div');
        windowEl.className = 'library-grid-window';
        windowEl.append(spacerTop, row, spacerBottom);
        grid.append(windowEl);

        this.#virtual = { books, grid, cardH: CARD_H, cols: 1, start: -1, end: -1 };

        // Izgara kolon sayısı CSS'e göre değişir: gerçek genişlikten ölçülür.
        const measure = () => {
            const w = grid.clientWidth || 0;
            const minCol = w <= 600 ? 140 : (w >= 1200 ? 180 : 160);
            const gap = w <= 600 ? 16 : 24;
            const cols = Math.max(1, Math.floor((w + gap) / (minCol + gap)));
            return { cols, gap };
        };
        let m = measure();
        this.#virtual.cols = m.cols;

        const renderWindow = async (force = false, opts = {}) => {
            const v = this.#virtual;
            if (!v) return;
            const mm = measure();
            if (mm.cols !== v.cols) { v.cols = mm.cols; force = true; }
            const total = v.books.length;
            const rows = Math.max(1, Math.ceil(total / v.cols));
            const totalH = rows * v.cardH;
            // Kaydırılan kabın rect'i sabittir (position: fixed), içeriği scrollTop
            // kadar kayar. Izgaranın içerikteki SABİT üst konumu:
            //     contentTop = (gridRect.top - kapRect.top) + scrollTop
            // Görünür alanın içerik koordinatı da bu değerdir.
            const scroller = this.#containerEl;
            const scrollTop = scroller?.scrollTop || 0;
            const scrollRectTop = scroller ? scroller.getBoundingClientRect().top : 0;
            const gridRectTop = grid.getBoundingClientRect().top;
            const contentTop = (gridRectTop - scrollRectTop) + scrollTop;
            // Görünür alanın içerik koordinatı = ekranın üstünde kalan içerik = scrollTop.
            const viewTop = scrollTop;
            this.lastVirtualCalc2 = { scrollTop, gridRectTop: Math.round(gridRectTop), contentTop: Math.round(contentTop) };
            const viewH = scroller?.clientHeight || 800;
            const extraRows = opts.extraRows ?? 2;
            // viewTop, ızgaranın ilk kartının görünür alana göre konumu. Penceredeki ilk
            // kart firstRow*cols sırasında olduğundan satır konumu doğrudan hesaplanır.
            const firstRow = Math.max(0, Math.floor(viewTop / v.cardH) - extraRows);
            const lastRow = Math.min(rows - 1, Math.ceil((viewTop + viewH) / v.cardH) + extraRows);
            const start = firstRow * v.cols;
            const end = Math.min(total, (lastRow + 1) * v.cols);
            v.startRow = firstRow;
            // Tanılama: pencere hesabı (kaydırma testleri için dışarıdan okunur)
            this.lastVirtualCalc = {
                scrollTop: scroller?.scrollTop || 0,
                gridRectTop: Math.round(gridRectTop),
                scrollRectTop: Math.round(scrollRectTop),
                viewTop: Math.round(viewTop),
                viewH,
                firstRow,
                lastRow,
                rows,
            };
            if (!force && start === v.start && end === v.end) return;
            v.start = start;
            v.end = end;
            this.lastVirtualState = { total, cols: v.cols, start, end, cardH: v.cardH };
            // Boşluk yükseklikleri: üstteki satırlar ve alttaki satırlar.
            const topH = firstRow * v.cardH;
            const bottomH = Math.max(0, totalH - (lastRow + 1) * v.cardH);
            this.lastSpacerHeights = [topH, bottomH];
            // ÖNEMLİ: `style` CSSOM'da canlıdır; çekilen referans aynı öğeyi gösterir.
            // Boşluklar pencere kutusunun DIŞINDA, ızgaranın doğrudan çocuğu olmalı:
            // aksi halde pencere kutusu kaydırma alanı içinde konumlanır ve boşluklar
            // kaydırmayı büyütmez (kaydırma çubuğu boş alanı göstermez).
            if (spacerTop.parentElement !== grid) {
                grid.insertBefore(spacerTop, windowEl);
                grid.append(spacerBottom);
            }
            spacerTop.setAttribute('style', `height: ${topH}px; min-height: ${topH}px; display: block;`);
            spacerBottom.setAttribute('style', `height: ${bottomH}px; min-height: ${bottomH}px; display: block;`);
            // Kullanıcının kaydırma konumu korunur (yeniden çizim konumu geri almasın).
            if (scroller && typeof opts.restoreScroll === 'number' && Math.abs(scroller.scrollTop - opts.restoreScroll) > 2) {
                scroller.scrollTop = opts.restoreScroll;
            }
            const slice = v.books.slice(start, end);
            const cards = [];
            for (const book of slice) cards.push(await this.#createBookCard(book));
            row.innerHTML = cards.join('');
            this.#bindCardHandlers(grid);
            // Kapaklar yalnızca görünür kartlar için yüklenir
            this.#observeCoverLazy(slice, grid);
        };

        // İlk pencere ölçüm için 2 satırlık fazladan çizilir; sonra gerçek kart
        // yüksekliği ölçülür ve pencere doğru adımla yeniden hesaplanır.
        await renderWindow(true, { extraRows: 2 });
        this.#bindCardHandlers(grid);
        const measured = await this.#measureVirtualCard(grid);
        if (measured && Math.abs(measured - CARD_H) > 8) {
            this.#virtualCardH = measured;
            this.#virtual.cardH = measured;
            this.#virtual.start = -1;
            this.#virtual.end = -1;
            await renderWindow(true);
        }
        // Tanılama: sanallaştırma penceresinin durumunu dışarıdan okumak için
        // (kitaplık ölçümü ve kaydırma testleri).
        this.lastVirtualState = {
            total: books.length,
            cols: this.#virtual.cols,
            start: this.#virtual.start,
            end: this.#virtual.end,
            cardH: this.#virtual.cardH,
        };

        // Kaydırma ve pencere boyutu değişiminde pencereyi tazele (rAF ile sınırlanır)
        let scheduled = false;
        const schedule = () => {
            if (scheduled) return;
            scheduled = true;
            const savedScroll = this.#containerEl?.scrollTop || 0;
            requestAnimationFrame(() => {
                scheduled = false;
                renderWindow(false, { restoreScroll: savedScroll }).catch(() => { /* çizim hatası kitaplığı bozmasın */ });
            });
        };
        const scrollTarget = this.#containerEl || window;
        scrollTarget.addEventListener('scroll', schedule, { passive: true });
        window.addEventListener('resize', schedule);
        this.#virtualObserver = {
            disconnect: () => {
                scrollTarget.removeEventListener('scroll', schedule);
                window.removeEventListener('resize', schedule);
            },
        };
    }

    // Izgaranın kaydırma kabı içindeki üst konumu (boşluk yüksekliklerinden bağımsız).
    #gridOffsetTop(grid, scroller) {
        if (!scroller) return grid.getBoundingClientRect().top;
        let top = 0;
        let el = grid;
        while (el && el !== scroller && el.offsetParent) {
            top += el.offsetTop || 0;
            el = el.offsetParent;
        }
        // Kabın üst kenarına ulaşıldıysa (offsetParent zinciri kabı aştıysa) kalan farkı
        // sınırlayıcı kutu farkından al: kaydırılan kabın kendi padding'i/kenarlığı.
        if (el === scroller) {
            const delta = grid.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
            const scrollOffset = delta + (scroller.scrollTop || 0) - top;
            // Küçük ölçüm farkları (padding) içerik konumunu etkilemez; yalnızca
            // kaydırma konumundan bağımsız sabit farkı ekle.
            top += scrollOffset - (scroller.scrollTop || 0);
        }
        return Math.max(0, top);
    }

    // İlk pencerede bir kartın gerçek yüksekliğini ölçer (satır aralığı dahil).
    async #measureVirtualCard(grid) {
        try {
            // rAF gelmezse 100ms zaman aşımı devralır (ölçüm yine de yapılır)
            await Promise.race([
                new Promise(r => requestAnimationFrame(r)),
                new Promise(r => setTimeout(r, 100)),
            ]);
            const row = grid.querySelector('.library-grid-row');
            const cards = row ? [...row.querySelectorAll('.book-card')] : [];
            if (!cards.length) return 0;
            const cols = this.#virtual?.cols || 1;
            const h = cards[0].getBoundingClientRect().height;
            const gap = parseFloat(getComputedStyle(row).rowGap) || 0;
            const step = h + gap;
            // Bir satır tamamlanmışsa satır yüksekliğinden doğrula
            if (cards.length > cols) {
                const rowsH = row.getBoundingClientRect().height;
                const rows = Math.ceil(cards.length / cols);
                return Math.round((rowsH + gap) / rows);
            }
            return Math.round(step);
        } catch (e) {
            return 0;
        }
    }

    // Kart tıklama/seçim/düzenleme/silme bağlayıcıları (sanallaştırmada her pencere için
    // yeniden kurulur; tek yerde tutulur).
    async #trashBookWithConfirm(id) {
        if (!confirm(this.#t('lib.trash.one.confirm'))) return;
        try {
            await this.trashBook(id);
        } catch (err) {
            window.showToast?.('error', this.#t('lib.trash.error', { error: err?.message || err }));
        }
        await this.renderLibrary();
    }

    async #purgeBookWithConfirm(id) {
        if (!confirm(this.#t('lib.purge.confirm'))) return;
        try {
            const result = await this.deleteBook(id);
            if (result?.success === false) throw new Error(result.error || 'Silme başarısız');
        } catch (err) {
            window.showToast?.('error', this.#t('lib.purge.error', { error: err?.message || err }));
        }
        await this.renderLibrary();
    }

    async #restoreBookById(id) {
        try {
            await this.restoreBook(id);
        } catch (err) {
            window.showToast?.('error', this.#t('lib.trash.restoreError', { error: err?.message || err }));
        }
        await this.renderLibrary();
    }

    // Kitabın derin bağlantısını panoya kopyalar (konum: son okunan yer; EPUB'ta vurgu eşleşirse highlight da).
    async #copyBookLink(id) {
        const book = await this.getBook(id);
        if (!book) return;
        const pos = { ...(book.lastPosition || {}) };
        if (book.format === 'epub' && pos.cfi && window.SharedEpubHighlights) {
            const res = SharedEpubHighlights.load(localStorage, book.id);
            if (res.list?.some(h => h.cfi === pos.cfi)) pos.highlight = pos.cfi;
        }
        const link = window.SharedDeepLink?.build?.(book.id, pos);
        if (!link) {
            window.showToast?.('error', this.#t('ctx.linkFailed'));
            return;
        }
        try {
            if (window.electronAPI?.copyText) await window.electronAPI.copyText(link);
            else await navigator.clipboard.writeText(link);
            window.showToast?.('success', this.#t('ctx.linkCopied'));
        } catch (e) {
            window.showToast?.('error', this.#t('ctx.linkFailed'));
        }
    }

    #bindCardHandlers(grid) {
        // Kart düğümleri her kaydırmada yeniden üretildiği için dinleyiciler pencere
        // kapsayıcısına DELEGASYONLA bağlanır (tek sefer; kart sayısından bağımsız).
        const row = grid.querySelector('.library-grid-row');
        if (!row) return;
        // Roving tabindex her çizimde uygulanır (kart düğümleri yeniden üretildi)
        this.#applyRovingTabindex(row);
        if (row.__delegated) return;
        row.__delegated = true;
        row.addEventListener('click', async (e) => {
            const restoreBtn = e.target.closest?.('.book-restore');
            if (restoreBtn) {
                e.stopPropagation();
                await this.#restoreBookById(this.#normalizeId(restoreBtn.dataset.id));
                return;
            }            const editBtn = e.target.closest?.('.book-edit');
            if (editBtn) {
                e.stopPropagation();
                const book = await this.getBook(this.#normalizeId(editBtn.dataset.id));
                this.#openBookEdit(book);
                return;
            }
            const delBtn = e.target.closest?.('.book-delete');
            if (delBtn) {
                e.stopPropagation();
                const id = this.#normalizeId(delBtn.dataset.id);
                if (this.#trashMode) await this.#purgeBookWithConfirm(id);
                else await this.#trashBookWithConfirm(id);
                return;
            }
            if (e.target.closest?.('.book-select')) { e.stopPropagation(); return; }
            const card = e.target.closest?.('.book-card');
            if (card) this.#navFocusId = this.#normalizeId(card.dataset.id);
            if (card && !this.#trashMode) this.#openBook(this.#normalizeId(card.dataset.id));
        });
        // Kitap kartına fare gelindiğinde arka planda ön yükleme başlat (hızlı açılış)
        // mouseover kullanılır çünkü mouseenter/mouseleave kabarcıklanmaz; delegation gerektirir.
        let hoverTimeout = null;
        row.addEventListener('mouseover', (e) => {
            const card = e.target?.closest?.('.book-card');
            if (!card || !window.SharedEpubPreload) return;
            const id = card.dataset.id;
            if (!id) return;
            clearTimeout(hoverTimeout);
            hoverTimeout = setTimeout(() => {
                window.SharedEpubPreload.preload(id, async () => {
                    const fullBook = await this.getBook(id);
                    return fullBook?.data instanceof ArrayBuffer
                        ? fullBook.data.slice(0)
                        : new Uint8Array(fullBook.data).slice().buffer;
                }).catch(() => {}); // ön yükleme başarısız olursa sessiz geç
            }, 300); // 300 ms gecikme: kısa gezintileri ön yükleme tetiklemez
        });
        row.addEventListener('mouseout', (e) => {
            clearTimeout(hoverTimeout);
        });
        // Klavye gezinmesi: odak kartın kendisindeyken ok tuşları ızgarada gezer,
        // Enter/Boşluk kitabı açar. İç düğme/kutu odaktayken tuşlar doğal davranışta kalır.
        row.addEventListener('keydown', (e) => {
            const card = e.target?.closest?.('.book-card');
            if (!card) return;
            const tag = e.target?.tagName;
            if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (!this.#trashMode) this.#openBook(this.#normalizeId(card.dataset.id));
                return;
            }
            const nav = window.SharedLibraryNav;
            const v = this.#virtual;
            if (!nav?.isNavKey?.(e.key) || !v?.books?.length) return;
            e.preventDefault();
            const rendered = [...row.querySelectorAll('.book-card')];
            const domIndex = rendered.indexOf(card);
            if (domIndex < 0) return;
            const current = (v.start < 0 ? 0 : v.start) + domIndex;
            const target = nav.move(current, e.key, v.books.length, v.cols || 1);
            if (target >= 0 && target !== current) this.#focusCardAt(target);
        });
        row.addEventListener('focusin', (e) => {
            // Odak karta geldiğinde roving giriş noktası kartı izler
            if (e.target?.classList?.contains?.('book-card')) {
                this.#navFocusId = this.#normalizeId(e.target.dataset.id);
                this.#applyRovingTabindex(row);
            }
        });
        row.addEventListener('contextmenu', async (e) => {
            const card = e.target?.closest?.('.book-card');
            if (!card || !window.showContextMenu) return;
            e.preventDefault();
            const id = this.#normalizeId(card.dataset.id);
            const book = await this.getBook(id);
            if (!book) return;
            const items = [];
            if (!this.#trashMode) {
                items.push({ label: this.#t('ctx.open'), action: () => this.#openBook(id) });
                items.push({
                    label: this.#t('ctx.edit'),
                    action: () => this.#openBookEdit(book),
                });
                items.push({
                    label: this.#t('lib.enrich.button'),
                    action: async () => { this.#openBookEdit(book); await this.#enrichBook(); },
                });
            }
            items.push({ label: this.#t('ctx.copyLink'), action: () => this.#copyBookLink(id) });
            items.push('separator');
            if (!this.#trashMode) {
                items.push({ label: this.#t('ctx.trash'), danger: true, action: () => this.#trashBookWithConfirm(id) });
            } else {
                items.push({ label: this.#t('ctx.restore'), action: () => this.#restoreBookById(id) });
                items.push({ label: this.#t('ctx.purge'), danger: true, action: () => this.#purgeBookWithConfirm(id) });
            }
            window.showContextMenu(e.clientX, e.clientY, items, { trigger: card });
        });
        row.addEventListener('change', (e) => {
            const box = e.target.closest?.('.book-select');
            if (!box) return;
            const id = String(box.dataset.id);
            if (box.checked) this.#selectedIds.add(id);
            else this.#selectedIds.delete(id);
            this.#updateSelectedCount();
        });
    }

    // Roving tabindex: odak hedefi (veya ilk kart) Tab ile girilebilir tek kart olur;
    // diğerleri yalnızca programatik odakla (ok tuşları) alınır. Kartlar yeniden
    // çizildikçe her seferinde tazelenir.
    #applyRovingTabindex(row) {
        if (!row) return;
        const cards = [...row.querySelectorAll('.book-card')];
        if (!cards.length) return;
        const wanted = cards.find(c => String(c.dataset.id) === String(this.#navFocusId ?? '')) || cards[0];
        for (const c of cards) c.tabIndex = c === wanted ? 0 : -1;
    }

    // Izgara indeksindeki karta odağı taşı. Kart çizili penceredeyse doğrudan,
    // değilse kaydırma kabını satıra getirip yeniden çizimi bekler (sanallaştırma).
    async #focusCardAt(index) {
        const v = this.#virtual;
        if (!v?.books?.length || index < 0 || index >= v.books.length) return;
        const book = v.books[index];
        if (!book) return;
        const seq = ++this.#navFocusSeq;
        this.#navFocusId = this.#normalizeId(book.id);
        const find = () => [...v.grid.querySelectorAll('.book-card')]
            .find(c => String(c.dataset.id) === String(book.id)) || null;
        const scroller = this.#containerEl;
        const row = Math.floor(index / (v.cols || 1));
        const scrollToRow = () => {
            if (scroller) scroller.scrollTop = Math.max(0, row * (v.cardH || 400));
        };
        let el = find();
        if (el && scroller) {
            const er = el.getBoundingClientRect();
            const sr = scroller.getBoundingClientRect();
            const visible = er.bottom > sr.top && er.top < sr.bottom;
            if (!visible) { scrollToRow(); el = null; }
        }
        if (!el) {
            scrollToRow();
            for (let i = 0; i < 40 && !el && seq === this.#navFocusSeq; i++) {
                await new Promise(r => setTimeout(r, 50));
                el = find();
            }
        }
        if (!el || seq !== this.#navFocusSeq) return;
        this.#applyRovingTabindex(v.grid.querySelector('.library-grid-row'));
        el.focus({ preventScroll: true });
    }

    // Görünür kartların kapağını yükler. Kapak verisi kitap kaydında hazır (coverBlob);
    // pahalı olan kısmı data URL'a çevirmek olduğu için yalnızca görünürken yapılır.
    #observeCoverLazy(books, grid) {
        const byId = new Map(books.map(b => [String(b.id), b]));
        // Kapaklı kart gerçek kapağı, kapaksız kart üretilmiş kapağı (fallback) yükler.
        const boxes = [...grid.querySelectorAll('.book-cover[data-lazy-cover]')];
        if (!boxes.length) return;
        const load = (box) => {
            if (box.dataset.coverLoaded) return;
            box.dataset.coverLoaded = '1';
            const card = box.closest('.book-card');
            const book = byId.get(String(card?.dataset?.id));
            this.#loadCoverInto(box, book).catch(() => { /* yer tutucu kalır */ });
        };
        if (!('IntersectionObserver' in window)) {
            boxes.forEach(load);
            return;
        }
        // Önceki gözlemci varsa bırakılır (yeniden çizimde sızıntı olmasın).
        this.#coverObserver?.disconnect?.();
        const io = new IntersectionObserver((entries) => {
            for (const en of entries) {
                if (!en.isIntersecting) continue;
                io.unobserve(en.target);
                load(en.target);
            }
        }, { root: grid, rootMargin: '300px 0px' });
        this.#coverObserver = io;
        boxes.forEach(box => io.observe(box));
    }

    // Kapaksız kitap için başlık+yazar tabanlı üretilmiş kapak (bellek önbellekli).
    // Kalıcı kapak için Ayarlar'daki toplu üretim düğmesi kullanılır; bu yol yalnızca
    // görünür kartta geçici görsel gösterir ve IndexedDB'yi şişirmez.
    #generatedCoverUrl(book) {
        const key = String(book?.id || '');
        if (!key) return null;
        if (this.#generatedCoverCache.has(key)) return this.#generatedCoverCache.get(key);
        let url = null;
        try { url = window.SharedCoverGenerate?.generateCoverDataUrl?.(book) || null; } catch (e) { /* yer tutucu kalır */ }
        this.#generatedCoverCache.set(key, url);
        return url;
    }

    async #loadCoverInto(box, book) {
        if (!box || !book) return;
        // Kapak blob'u liste okumasında taşınmaz; yalnızca görünür kart için istek üzerine
        // okunur. (book.coverBlob varsa — eski çağrılar — doğrudan kullanılır.)
        const blob = book.coverBlob || (book.hasCover ? await this.#getBookCoverBlob(book.id) : null);
        if (!blob) {
            // Kapak yoksa otomatik üretilmiş kapak göster (başlık + renk).
            const generated = this.#generatedCoverUrl(book);
            if (!generated) return;
            const genImg = document.createElement('img');
            genImg.src = generated;
            genImg.alt = String(book.title || '');
            genImg.loading = 'lazy';
            genImg.className = 'generated-cover';
            box.querySelector('.book-cover-loading')?.remove();
            box.insertBefore(genImg, box.firstChild);
            return;
        }
        // Önbellekli, parçalı base64: kitap başına ~25 ms süren btoa yerine bir kez üretilir.
        const b64 = await this.#coverBase64(blob);
        if (!b64) return;
        const url = `data:${blob.type || 'image/jpeg'};base64,${b64}`;
        const img = document.createElement('img');
        img.src = url;
        img.alt = String(book.title || '');
        img.loading = 'lazy';
        box.querySelector('.book-cover-loading')?.remove();
        box.insertBefore(img, box.firstChild);
    }

    // Kapak verisini base64'e çevirir (data URL öneki olmadan). Bu iş kitap başına
    // ~25 ms sürüyor; kitaplıkta aynı kapak birden çok kitapta geçebildiği için
    // sonuçlar önbelleklenir ve base64 üretimi parça parça yapılır (tek dev döngü
    // ana iş parçacığını kilitlemesin).
    async #coverBase64(blob) {
        if (!blob) return '';
        const key = `${blob.size}:${blob.type || ''}:${blob.lastModified || 0}`;
        const cached = this.#coverCache.get(key);
        if (cached) return cached;
        try {
            const bytes = new Uint8Array(await blob.arrayBuffer());
            const CHUNK = 0x8000;
            const parts = [];
            for (let i = 0; i < bytes.length; i += CHUNK) {
                parts.push(String.fromCharCode(...bytes.subarray(i, i + CHUNK)));
                // Uzun işlerde ana iş parçacığını bırak (arayüz donmasın)
                if (parts.length % 4 === 0) await new Promise(r => setTimeout(r, 0));
            }
            const b64 = btoa(parts.join(''));
            this.#coverCache.set(key, b64);
            return b64;
        } catch (e) {
            return '';
        }
    }

    // Tanılama: kart HTML'i üretiminin maliyetini ölçmek için (kitaplık ölçümü testi).
    async createBookCardForTest(book) { return this.#createBookCard(book); }

    // Davranış testi: gerçek Blob'un app:// altında çözümlenebilen data URL'e dönüşümü.
    async loadCoverForTest(box, book) { return this.#loadCoverInto(box, book); }

    async #createBookCard(book) {
        // Kapak base64'ü burada, önbellekli ve parçalı olarak hazırlanır; kart HTML'i
        // data URL taşımaz (binlerce kartta dev HTML dizisi ve donma olmasın).
        if (book.coverBlob) await this.#coverBase64(book.coverBlob);

        const formatIcon = book.format === 'epub' ? 'menu_book' : 'picture_as_pdf';
        const lastRead = book.lastReadAt
            ? new Date(book.lastReadAt).toLocaleDateString('tr-TR')
            : this.#t('lib.neverRead');

        // F5: okuma ilerlemesi (PDF sayfa / EPUB CFI yüzdesi)
        const progressPct = SharedReadingProgress.percentFromPosition(book.lastPosition, book.totalPages);
        const progressHtml = progressPct > 0
            ? `<div class="book-progress" title="${this.#t('lib.progress.title', { pct: progressPct })}"><div class="book-progress-bar" style="width:${progressPct}%"></div></div>`
            : '';

        // Kapak görseli kart HTML'ine KONMAZ: binlerce kartta data URL'lardan oluşan dev
        // bir HTML dizisi oluşuyor ve arayüz donuyordu. Kutu görünür olunca
        // #observeCoverLazy -> #loadCoverInto kapağı yerleştirir.
        const hasCover = Boolean(book.coverBlob || book.hasCover);
        const escId = libEscapeHtml(book.id);
        return `
            <div class="book-card" data-id="${escId}" tabindex="-1" aria-label="${libEscapeHtml([book.title, book.author].filter(Boolean).join(', '))}">
                <div class="book-cover" data-lazy-cover="${hasCover ? '1' : '0'}">
                    <div class="book-cover-placeholder${hasCover ? ' book-cover-loading' : ''}"><i class="material-icons-outlined">${formatIcon}</i></div>
                    <div class="book-format-badge">${libEscapeHtml(String(book.format ?? '').toUpperCase())}</div>
                    <input type="checkbox" class="book-select" data-id="${escId}" ${this.#selectedIds.has(String(book.id)) ? 'checked ' : ''}title="${this.#t('lib.card.select.title')}" aria-label="${this.#t('lib.card.select.aria')}">
                    ${book.deletedAt
                        ? `<button class="book-restore" data-id="${escId}" title="${this.#t('lib.card.restore.title')}">
                               <i class="material-icons-outlined">restore_from_trash</i>
                           </button>`
                        : `<button class="book-edit" data-id="${escId}" title="${this.#t('lib.card.edit.title')}">
                               <i class="material-icons-outlined">edit</i>
                           </button>`}
                    <button class="book-delete" data-id="${escId}" title="${this.#t(book.deletedAt ? 'lib.card.purge.title' : 'lib.card.delete.title')}">
                        <i class="material-icons-outlined">delete</i>
                    </button>
                </div>
                <div class="book-info">
                    <div class="book-title" title="${libEscapeHtml(book.title)}">${libEscapeHtml(book.title)}</div>
                    <div class="book-author" title="${libEscapeHtml(book.author)}">${libEscapeHtml(book.author)}</div>
                    ${(book.tags || []).map(tag => `<span class="book-tag">${libEscapeHtml(tag)}</span>`).join('')}
                    ${progressHtml}
                    ${book.needsFile ? `<div class="book-needs-file" title="${this.#t('lib.card.needsFile.title')}">${this.#t('lib.card.needsFile')}</div>` : ''}
                    <div class="book-meta">${lastRead}</div>
                </div>
            </div>
        `;
    }

    async #openBook(id) {
        const book = await this.getBook(id);
        if (!book) return;

        // Yedek kitap dosyasını içermez: kullanıcıdan dosyayı yeniden seçmesini iste.
        if (book.needsFile || !book.data) {
            if (!confirm(this.#t('lib.needsFile.confirm'))) return;
            try {
                const paths = await window.electronAPI?.openBookDialog?.();
                if (!paths?.length) return;
                const buffer = await window.electronAPI.readFile(paths[0]);
                await this.attachBookFile(book.id, buffer);
                await this.renderLibrary();
                const restored = await this.getBook(book.id);
                if (restored) this.#onBookOpen?.(restored);
            } catch (err) {
                window.showToast?.('error', this.#t('lib.attach.error', { error: err?.message || err }));
            }
            return;
        }

        if (this.#onBookOpen) {
            this.#onBookOpen(book);
        }
    }

    show() {
        this.#containerEl?.classList.remove('hidden');
    }

    hide() {
        this.#containerEl?.classList.add('hidden');
    }
}

