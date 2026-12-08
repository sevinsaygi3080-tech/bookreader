// Library Module - IndexedDB + Book Library UI
// Handles book storage, retrieval, cover extraction, and library view

const DB_NAME = 'BookLibrary';
const DB_VERSION = 3;
const STORE_NAME = 'books';
const FILE_STORE = 'bookFiles'; // Y16: kitap verisi (ArrayBuffer) ayrı store'da
const OCR_STORE = 'ocrText';    // OCR: anahtar "bookId:page", değer {words,text,width,height}

// Kart şablonunda kullanılan HTML kaçışı (K2)
function libEscapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

class BookLibrary {
    #db = null;
    #containerEl = null;
    #onBookOpen = null;
    #editingBookId = null;
    #globalSearchAbort = null;
    #globalSearchBooks = new Map();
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
        await this.renderLibrary();
    }

    #coverObserver = null; // kitaplık kapakları için IntersectionObserver
    #coverCache = new Map(); // kapak blob anahtarı -> base64 (kitap başına tekrar çevrilmesin)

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

    #setupLibraryUI() {
        if (!this.#containerEl) return;

        this.#containerEl.innerHTML = `
            <div class="library-header">
                <h1 class="library-title" data-i18n="lib.title">Kitaplık</h1>
                <div class="library-controls">
                    <input type="search" id="library-search" class="library-search" placeholder="Kitap ara..." autocomplete="off" data-i18n-placeholder="lib.search.placeholder" data-i18n-aria="lib.search.aria">
                    <select id="library-sort" class="library-sort" title="Sıralama" data-i18n-title="lib.sort.title" data-i18n-aria="lib.sort.title">
                        <option value="added" data-i18n="lib.sort.added">Eklenme tarihi</option>
                        <option value="recent" data-i18n="lib.sort.recent">Son okunan</option>
                        <option value="title" data-i18n="lib.sort.titleOption">Başlık (A-Z)</option>
                    </select>
                    <select id="library-format-filter" class="library-sort" title="Biçime göre filtrele" aria-label="Biçime göre filtrele" data-i18n-title="lib.filter.title" data-i18n-aria="lib.filter.aria">
                        <option value="all" data-i18n="lib.filter.all">Tümü</option>
                        <option value="pdf">PDF</option>
                        <option value="epub">EPUB</option>
                    </select>
                    <button class="library-add-btn" id="library-add-btn">
                        <i class="material-icons-outlined">add</i>
                        <span data-i18n="lib.add">Kitap Ekle</span>
                    </button>
                    <button class="library-add-btn" id="opds-open-btn" data-i18n="opds.button" data-i18n-title="opds.button" title="OPDS Katalogları">
                        <i class="material-icons-outlined">rss_feed</i>
                        <span data-i18n="opds.button">OPDS Katalogları</span>
                    </button>
                    <button class="library-add-btn" id="backup-export-btn" data-i18n="lib.backup.export">Yedek Al</button>
                    <button class="library-add-btn" id="backup-full-btn" title="Kitap dosyalarını da içeren yedek" data-i18n="lib.backup.full" data-i18n-title="lib.backup.full.title">Tam Yedek Al</button>
                    <label class="backup-encrypt-label">
                        <input type="checkbox" id="backup-encrypt-check"> <span data-i18n="lib.backup.encrypt">Parola ile şifrele</span>
                    </label>
                    <input type="password" id="backup-password" class="backup-password" placeholder="Parola" aria-label="Yedek parolası" autocomplete="off" hidden data-i18n-placeholder="lib.backup.password.placeholder" data-i18n-aria="lib.backup.password.aria">
                    <button class="library-add-btn" id="backup-import-btn" data-i18n="lib.backup.import">Yedeği Yükle</button>
                    <button class="library-add-btn danger" id="library-delete-selected" hidden>
                        <span data-i18n="lib.deleteSelected">Seçilenleri Sil</span> (<span id="library-selected-count">0</span>)
                    </button>
                    <input type="file" id="backup-file-input" accept="application/json,.json" hidden>
                    <button class="library-add-btn" id="btn-export-diagnostics" title="Hata bildirimine eklemek için log + sürüm + kitaplık özeti JSON" data-i18n="lib.diagnostics" data-i18n-title="lib.diagnostics.title">Tanılama Raporu</button>
                    <span id="backup-status" class="library-backup-status"></span>
                    <span id="diagnostics-status" class="library-backup-status"></span>
                </div>
            </div>
            <div class="library-global-search" id="library-global-search-panel">
                <input type="search" id="library-global-search" class="library-search" placeholder="Tüm kitaplarda ara..." aria-label="Tüm kitaplarda metin ara" autocomplete="off" data-i18n-placeholder="lib.globalSearch.placeholder" data-i18n-aria="lib.globalSearch.aria">
                <button type="button" id="library-global-search-btn" class="library-add-btn" data-i18n="lib.globalSearch.btn">Kitaplarda Ara</button>
                <button type="button" id="library-global-search-cancel" class="library-add-btn danger" hidden data-i18n="lib.globalSearch.cancel">İptal</button>
                <button type="button" id="library-global-search-close" class="link-button" hidden data-i18n="lib.globalSearch.close">Kapat</button>
                <span id="library-global-status" class="library-backup-status" aria-live="polite"></span>
                <div id="library-global-results" class="library-global-results" hidden></div>
            </div>
            <div class="book-edit-panel" id="book-edit-panel" hidden>
                <input type="text" id="book-edit-title" class="book-edit-input" placeholder="Kitap başlığı" aria-label="Kitap başlığı" autocomplete="off" data-i18n-placeholder="lib.edit.title.placeholder" data-i18n-aria="lib.edit.title.aria">
                <input type="text" id="book-edit-author" class="book-edit-input" placeholder="Yazar" aria-label="Yazar" autocomplete="off" data-i18n-placeholder="lib.edit.author.placeholder" data-i18n-aria="lib.edit.author.aria">
                <input type="text" id="book-edit-tags" class="book-edit-input" placeholder="Etiketler (virgülle)" aria-label="Etiketler" autocomplete="off" data-i18n-placeholder="lib.edit.tags.placeholder" data-i18n-aria="lib.edit.tags.aria">
                <button type="button" class="library-add-btn" id="book-edit-save" data-i18n="lib.edit.save">Kaydet</button>
                <button type="button" class="library-add-btn" id="book-edit-cancel" data-i18n="lib.edit.cancel">Vazgeç</button>
            </div>
            <div class="library-grid" id="library-grid"></div>
            <div class="library-empty" id="library-empty">
                <i class="material-icons-outlined">menu_book</i>
                <p data-i18n="lib.empty">Kitaplık boş. Kitap eklemek için yukarıdaki butona tıklayın.</p>
            </div>
        `;
        // Kitaplık şablonu JS ile kurulduğu için çeviriyi şablona uygula
        window.I18n?.applyDom(this.#containerEl);

        const addBtn = this.#containerEl.querySelector('#library-add-btn');
        addBtn?.addEventListener('click', () => this.#handleAddBook());

        // Kütüphane arama ve sıralama
        this.#containerEl.querySelector('#library-search')?.addEventListener('input', () => this.renderLibrary());
        this.#containerEl.querySelector('#library-global-search-btn')?.addEventListener('click', () => this.#runGlobalSearch());
        this.#containerEl.querySelector('#library-global-search')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') this.#runGlobalSearch();
        });
        this.#containerEl.querySelector('#library-global-search-cancel')?.addEventListener('click', () => this.#globalSearchAbort?.abort());
        this.#containerEl.querySelector('#library-global-search-close')?.addEventListener('click', () => {
            this.#globalSearchAbort?.abort();
            const panel = this.#containerEl.querySelector('#library-global-search-panel');
            if (panel) panel.hidden = true;
        });
        this.#containerEl.querySelector('#library-sort')?.addEventListener('change', () => this.renderLibrary());
        this.#containerEl.querySelector('#library-format-filter')?.addEventListener('change', () => this.renderLibrary());

        // Toplu silme düğmesi (başlık statik; kartlardaki kutular renderLibrary'de bağlanır)
        this.#containerEl.querySelector('#library-delete-selected')?.addEventListener('click', async () => {
            const ids = [...this.#containerEl.querySelectorAll('.book-select:checked')]
                .map(box => this.#normalizeId(box.dataset.id));
            if (!ids.length) return;
            if (!confirm(this.#t('lib.delete.confirm', { count: ids.length }))) return;
            for (const id of ids) {
                try { await this.deleteBook(id); } catch (err) { console.error('[Library] Toplu silme hatası:', err); }
            }
            await this.renderLibrary();
        });

        // Başlık/yazar düzenleme paneli
        document.getElementById('book-edit-save')?.addEventListener('click', () => this.#saveBookEdit());
        document.getElementById('book-edit-cancel')?.addEventListener('click', () => {
            const panel = document.getElementById('book-edit-panel');
            if (panel) panel.hidden = true;
            this.#editingBookId = null;
        });

        // F6: sürükle-bırak ile kitap ekleme (EPUB ve PDF)
        const root = this.#containerEl;
        const isBookFile = (f) => /\.(epub|pdf)$/i.test(f.name);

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
            for (const file of files) {
                try {
                    await this.#processAndSaveBook(file);
                } catch (err) {
                    console.error('Error processing dropped book:', file.name, err);
                    alert(this.#t('lib.add.error', { file: file.name, error: err.message }));
                }
            }
            await this.renderLibrary();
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

                for (const filePath of filePaths) {
                    try {
                        const buffer = await window.electronAPI.readFile(filePath);
                        const fileName = filePath.split(/[\\/]/).pop();
                        await this.#processAndSaveBookFromBuffer(buffer, fileName);
                    } catch (err) {
                        console.error('Error processing book:', filePath, err);
                        alert(this.#t('lib.add.error', { file: filePath, error: err.message }));
                    }
                }
                await this.renderLibrary();
            } catch (err) {
                console.error('Dialog error:', err);
            }
            return;
        }

        // Fallback to HTML file input for web
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.epub,.pdf,application/epub+zip,application/pdf';
        input.multiple = true;

        input.onchange = async () => {
            const files = Array.from(input.files);
            if (files.length === 0) return;

            for (const file of files) {
                try {
                    await this.#processAndSaveBook(file);
                } catch (err) {
                    console.error('Error processing book:', file.name, err);
                    alert(this.#t('lib.add.error', { file: file.name, error: err.message }));
                }
            }
            await this.renderLibrary();
        };

        input.click();
    }

    async #processAndSaveBook(file) {
        const buffer = await file.arrayBuffer();
        return this.#processAndSaveBookFromBuffer(buffer, file.name);
    }

    async #processAndSaveBookFromBuffer(buffer, fileName) {
        // CRITICAL: Clone buffer immediately for IndexedDB storage
        // EPUB.js and PDF.js may detach the original buffer during metadata extraction
        const dataForStorage = buffer.slice(0);

        const header = new Uint8Array(buffer.slice(0, 8));
        const magicBytes = Array.from(header.slice(0, 4)).map(b => b.toString(16).padStart(2, '0')).join('');

        let format, metadata, coverBlob;

        // Detect format by magic bytes
        if (magicBytes.startsWith('504b')) {
            format = 'epub';
            const result = await this.#extractEpubMetadata(buffer);
            metadata = result.metadata;
            coverBlob = result.coverBlob;
        } else if (magicBytes.startsWith('25504446')) {
            format = 'pdf';
            const result = await this.#extractPdfMetadata(buffer);
            metadata = result.metadata;
            coverBlob = result.coverBlob;
        } else {
            throw new Error(this.#t('lib.unsupportedFormat'));
        }

        const book = {
            title: metadata.title || fileName.replace(/\.[^/.]+$/, ''),
            author: metadata.author || 'Bilinmeyen Yazar',
            format: format,
            coverBlob: coverBlob,
            data: dataForStorage,
            fileSize: dataForStorage.byteLength,
            addedAt: Date.now(),
            lastReadAt: null,
            lastPosition: null,
            totalPages: metadata.totalPages || 0
        };

        const bookId = await this.#saveBook(book);
        book.id = bookId;
        
        // Save metadata to TOML
        await this.#saveMetadataToToml(book);
    }

    async #saveMetadataToToml(book) {
        try {
            if (window.electronAPI?.saveBookMetadata) {
                const tomlData = {
                    id: String(book.id),
                    title: book.title,
                    author: book.author,
                    format: book.format,
                    total_pages: book.totalPages || 0,
                    last_page: book.lastPosition?.page || 1,
                    last_cfi: book.lastPosition?.cfi || '',
                    added_at: new Date(book.addedAt).toISOString(),
                    last_read_at: book.lastReadAt ? new Date(book.lastReadAt).toISOString() : '',
                    file_hash: book.fileHash || ''
                };
                
                const result = await window.electronAPI.saveBookMetadata(tomlData);
                if (result.success) {
                    console.log('[Library] Metadata saved to TOML:', result.filePath);
                } else {
                    console.error('[Library] Failed to save metadata:', result.error);
                }
            }
        } catch (error) {
            console.error('[Library] Error saving metadata to TOML:', error);
        }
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
        console.log('[Library] PDF worker path:', workerUrl);

        const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;

        const metadata = await pdf.getMetadata().catch(() => ({}));
        const info = metadata.info || {};
        
        // Get total pages from PDF
        const totalPages = pdf.numPages || 0;
        console.log('[Library] PDF total pages:', totalPages);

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

        pdf.destroy();

        return {
            metadata: {
                title: info.Title,
                author: info.Author,
                totalPages: totalPages
            },
            coverBlob
        };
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
            const transaction = this.#db.transaction([STORE_NAME, FILE_STORE], 'readwrite');
            const store = transaction.objectStore(STORE_NAME);
            const files = transaction.objectStore(FILE_STORE);
            const request = store.add(meta);
            let newId;
            request.onsuccess = () => {
                newId = request.result;
                if (data !== undefined) files.put({ id: newId, data });
            };
            transaction.oncomplete = () => resolve(newId);
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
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

        // Save metadata to TOML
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
        await new Promise((resolve, reject) => {
            const transaction = this.#db.transaction([STORE_NAME], 'readwrite');
            transaction.objectStore(STORE_NAME).put(record);
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });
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
            await new Promise((resolve, reject) => {
                const transaction = this.#db.transaction([STORE_NAME], 'readwrite');
                transaction.objectStore(STORE_NAME).put(meta);
                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(transaction.error);
                transaction.onabort = () => reject(transaction.error);
            });
        }
        return key;
    }

    // Kitap metaverisini parça parça okur (imleç + sayfa boyutu). getAllBooks() binlerce
    // kitapta tüm metaveriyi tek istekte belleğe alıyordu; bu yol kitaplık ekranını
    // parça parça besler. `onChunk` ile akan sonuç, aynı zamanda ilerleme göstermeyi sağlar.
    async getAllBooksPaged({ pageSize = 200, onChunk = null } = {}) {
        const size = Math.max(1, Math.floor(Number(pageSize) || 200));
        const all = [];
        let lastKey = null;
        for (;;) {
            const chunk = await new Promise((resolve, reject) => {
                const store = this.#db.transaction([STORE_NAME], 'readonly').objectStore(STORE_NAME);
                const index = store.index('addedAt');
                const range = lastKey === null ? null : IDBKeyRange.lowerBound(lastKey, true);
                const request = index.openCursor(range);
                const rows = [];
                request.onsuccess = () => {
                    const cursor = request.result;
                    if (!cursor) { resolve(rows); return; }
                    rows.push(cursor.value);
                    lastKey = cursor.key;
                    if (rows.length >= size) { resolve(rows); return; }
                    cursor.continue();
                };
                request.onerror = () => reject(request.error);
            });
            if (!chunk.length) break;
            all.push(...chunk);
            if (typeof onChunk === 'function') onChunk(chunk, all.length);
            if (chunk.length < size) break;
        }
        return all;
    }

    async getAllBooks() {
        return new Promise((resolve, reject) => {
            const transaction = this.#db.transaction([STORE_NAME], 'readonly');
            const store = transaction.objectStore(STORE_NAME);
            const index = store.index('addedAt');
            const request = index.getAll();

            request.onsuccess = () => resolve(request.result);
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
        const input = this.#containerEl.querySelector('#library-global-search');
        const searchBtn = this.#containerEl.querySelector('#library-global-search-btn');
        const cancelBtn = this.#containerEl.querySelector('#library-global-search-cancel');
        const closeBtn = this.#containerEl.querySelector('#library-global-search-close');
        const status = this.#containerEl.querySelector('#library-global-status');
        const resultsEl = this.#containerEl.querySelector('#library-global-results');
        const query = (input?.value || '').trim();
        if (!query || !resultsEl || searchBtn?.disabled) return;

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
                        resources.set(book.id, { pdf });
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
                    if (res?.pdf) await res.pdf.destroy();
                    else res?.epub?.destroy?.();
                },
                onProgress: ({ done, total, found }) => {
                    if (status) status.textContent = this.#t('lib.search.searching', { done, total, found });
                },
            });
            this.#renderGlobalResults(resultsEl, results, query);
            if (status) status.textContent = this.#t('lib.search.done', { count: results.length });
        } catch (err) {
            if (err?.name === 'AbortError') {
                if (status) status.textContent = this.#t('lib.search.cancelled');
            } else {
                if (status) status.textContent = this.#t('lib.search.error', { error: err?.message || err });
                console.error('[Library] Kitaplık arama hatası:', err);
            }
        } finally {
            for (const [id, res] of resources) {
                try { res.pdf ? await res.pdf.destroy() : res.epub?.destroy?.(); } catch {}
                resources.delete(id);
            }
            this.#globalSearchAbort = null;
            if (searchBtn) searchBtn.disabled = false;
            if (cancelBtn) cancelBtn.hidden = true;
            if (closeBtn) closeBtn.hidden = false;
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

    #openBookEdit(book) {
        if (!book) return;
        this.#editingBookId = book.id;
        const titleInput = document.getElementById('book-edit-title');
        const authorInput = document.getElementById('book-edit-author');
        if (titleInput) titleInput.value = book.title || '';
        if (authorInput) authorInput.value = book.author || '';
        const tagsInput = document.getElementById('book-edit-tags');
        if (tagsInput) tagsInput.value = (book.tags || []).join(', ');
        const panel = document.getElementById('book-edit-panel');
        if (panel) panel.hidden = false;
        titleInput?.focus();
    }

    async #saveBookEdit() {
        const id = this.#editingBookId;
        if (!id) return;
        const title = document.getElementById('book-edit-title')?.value || '';
        const author = document.getElementById('book-edit-author')?.value || '';
        const tags = SharedBookTags.parseTags(document.getElementById('book-edit-tags')?.value || '');
        try {
            await this.updateBookMetadata(id, { title, author, tags });
            const panel = document.getElementById('book-edit-panel');
            if (panel) panel.hidden = true;
            this.#editingBookId = null;
            await this.renderLibrary();
        } catch (err) {
            alert(this.#t('lib.edit.save.error', { error: err?.message || err }));
        }
    }

    // Başlık/yazar güncellemesi: IndexedDB ve TOML aynı anda güncellenir.
    async updateBookMetadata(id, { title, author, tags } = {}) {
        const meta = await this.#getBookMeta(id);
        if (!meta) throw new Error('Kitap bulunamadı');
        const nextTitle = String(title ?? '').trim();
        if (nextTitle) meta.title = nextTitle;
        meta.author = String(author ?? '').trim();
        if (tags !== undefined) meta.tags = SharedBookTags.parseTags(tags);
        await new Promise((resolve, reject) => {
            const transaction = this.#db.transaction([STORE_NAME], 'readwrite');
            transaction.objectStore(STORE_NAME).put(meta);
            transaction.oncomplete = () => resolve();
            transaction.onerror = () => reject(transaction.error);
            transaction.onabort = () => reject(transaction.error);
        });
        await this.#saveMetadataToToml(meta);
        return meta;
    }

    async updateBookPosition(id, position) {
        const meta = await this.#getBookMeta(id);
        if (!meta) return;

        // F1: kısmi güncellemelerde mevcut cfi/page korunur
        meta.lastPosition = { ...(meta.lastPosition || {}), ...(position || {}) };
        meta.lastReadAt = Date.now();

        // Yalnızca meta kaydı yazılır; kitap verisi (bookFiles) dokunulmaz (Y16)
        await new Promise((resolve, reject) => {
            const transaction = this.#db.transaction([STORE_NAME], 'readwrite');
            const request = transaction.objectStore(STORE_NAME).put(meta);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
        });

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
        // #14: kitap silinince localStorage'daki vurgu kayıtları (ana, seq, karantina) da temizlenir
        if (typeof window !== 'undefined' && window.SharedHighlightStore) {
            window.SharedHighlightStore.purgeBook(window.localStorage, key);
        }
        // #14 EPUB tarafı: epub-highlights-<id> ve karantina kopyaları da temizlenir
        if (typeof window !== 'undefined' && window.SharedEpubHighlights) {
            window.SharedEpubHighlights.purgeBook(window.localStorage, key);
        }
        return { success: true };
    }

    async renderLibrary() {
        const grid = this.#containerEl?.querySelector('#library-grid');
        const empty = this.#containerEl?.querySelector('#library-empty');
        if (!grid) return;

        // Y16: önceki kart kapak URL'lerini serbest bırak
        grid.querySelectorAll('img[src^="blob:"]').forEach(img => URL.revokeObjectURL(img.src));

        const allBooks = await this.getAllBooks();
        let books = allBooks;

        // Son açılanlar şeridi
        let recentStrip = this.#containerEl.querySelector('#recent-strip');
        if (!recentStrip) {
            recentStrip = document.createElement('div');
            recentStrip.id = 'recent-strip';
            recentStrip.className = 'recent-strip';
            this.#containerEl.insertBefore(recentStrip, grid);
        }
        try {
            const recentIds = JSON.parse(localStorage.getItem('recent-books') || '[]');
            const recentBooks = recentIds.map(id => allBooks.find(b => b.id === id)).filter(Boolean);
            recentStrip.innerHTML = recentBooks.length
                ? `<span class="recent-label">${this.#t('lib.recent')}</span> ` +
                  recentBooks.map(b => `<button class="recent-btn" data-id="${b.id}">${libEscapeHtml(b.title)}</button>`).join('')
                : '';
            recentStrip.querySelectorAll('.recent-btn').forEach(btn => {
                btn.addEventListener('click', () => this.#openBook(this.#normalizeId(btn.dataset.id)));
            });
        } catch (e) {
            recentStrip.innerHTML = '';
        }

        // Arama filtresi: '#etiket' ile etiket, diğerinde başlık/yazar
        const query = (this.#containerEl.querySelector('#library-search')?.value || '').trim().toLocaleLowerCase('tr-TR');
        if (query.startsWith('#')) {
            books = SharedBookTags.filterByTag(books, query.slice(1));
        } else if (query) {
            books = books.filter(b =>
                String(b.title || '').toLocaleLowerCase('tr-TR').includes(query) ||
                String(b.author || '').toLocaleLowerCase('tr-TR').includes(query));
        }

        // Biçim filtresi: PDF / EPUB
        const formatFilter = this.#containerEl.querySelector('#library-format-filter')?.value || 'all';
        if (formatFilter !== 'all') books = books.filter(b => b.format === formatFilter);

        // Sıralama
        const sort = this.#containerEl.querySelector('#library-sort')?.value || 'added';
        if (sort === 'title') {
            books.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'tr'));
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
                    : this.#t('lib.empty');
            }
            return;
        }

        empty?.classList.add('hidden');
        // Kartlar 60'lık parçalar hâlinde sırayla üretilir: binlerce kitapta tek seferde
        // dev bir HTML dizisi ve tek uzun Promise.all yerine kısa aralarda çizim yapılır.
        grid.innerHTML = '';
        const CHUNK = 60;
        for (let i = 0; i < books.length; i += CHUNK) {
            const slice = books.slice(i, i + CHUNK);
            const chunkCards = [];
            for (const book of slice) chunkCards.push(await this.#createBookCard(book));
            grid.insertAdjacentHTML('beforeend', chunkCards.join(''));
        }
        // Kapaklar yalnızca görünür kartlar için data URL'a çevrilir (kitap başına bir kez).
        this.#observeCoverLazy(books, grid);

        // Add click handlers
        grid.querySelectorAll('.book-card').forEach(card => {
            card.addEventListener('click', () => {
                const id = this.#normalizeId(card.dataset.id);
                this.#openBook(id);
            });
        });

        // Toplu silme seçim kutuları (karta tıklamayı engellemez, sayacı günceller)
        grid.querySelectorAll('.book-select').forEach(box => {
            box.addEventListener('click', (e) => e.stopPropagation());
            box.addEventListener('change', () => this.#updateSelectedCount());
        });
        this.#updateSelectedCount();

        // Add edit handlers
        grid.querySelectorAll('.book-edit').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const book = await this.getBook(this.#normalizeId(btn.dataset.id));
                this.#openBookEdit(book);
            });
        });

        // Add delete handlers
        grid.querySelectorAll('.book-delete').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const id = this.#normalizeId(btn.dataset.id);
                if (!confirm(this.#t('lib.delete.one.confirm'))) {
                    try {
                        const result = await this.deleteBook(id);
                        if (result?.success === false) {
                            throw new Error(result.error || 'Silme başarısız');
                        }
                    } catch (err) {
                        alert(this.#t('lib.delete.error', { error: err?.message || err }));
                    }
                    await this.renderLibrary();
                }
            });
        });
    }

    // Seçili kart sayısını güncelle ve toplu silme düğmesini göster/gizle
    #updateSelectedCount() {
        const count = this.#containerEl.querySelectorAll('.book-select:checked').length;
        const btn = this.#containerEl.querySelector('#library-delete-selected');
        const label = this.#containerEl.querySelector('#library-selected-count');
        if (label) label.textContent = String(count);
        if (btn) btn.hidden = count === 0;
    }

    // Görünür kartların kapağını yükler. Kapak verisi kitap kaydında hazır (coverBlob);
    // pahalı olan kısmı data URL'a çevirmek olduğu için yalnızca görünürken yapılır.
    #observeCoverLazy(books, grid) {
        const byId = new Map(books.map(b => [String(b.id), b]));
        const boxes = [...grid.querySelectorAll('.book-cover[data-lazy-cover="1"]')];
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

    async #loadCoverInto(box, book) {
        if (!box || !book?.coverBlob) return;
        const url = await this.#blobToDataUrl(book.coverBlob);
        if (!url) return;
        const img = document.createElement('img');
        img.src = url;
        img.alt = String(book.title || '');
        img.loading = 'lazy';
        box.querySelector('.book-cover-loading')?.remove();
        box.insertBefore(img, box.firstChild);
    }

    // Blob'u data URL'a çevir (app:// şemasında blob: çözümlenemiyor)
    async #blobToDataUrl(blob) {
        if (!blob) return '';
        try {
            const buffer = await blob.arrayBuffer();
            const bytes = new Uint8Array(buffer);
            let binary = '';
            for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
            return `data:${blob.type || 'image/jpeg'};base64,${btoa(binary)}`;
        } catch (e) {
            return '';
        }
    }

    // Kapak verisini base64'e çevirir (data URL öneki olmadan). Blob'u data URL'a çevirmek
    // kitap başına ~25 ms sürüyor; kitaplıkta aynı kapak birden çok kitapta geçebildiği
    // için sonuçlar önbelleklenir ve base64 üretimi parça parça yapılır (tek dev döngü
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

    async #createBookCard(book) {
        // Kapak base64'ü burada, önbellekli ve parçalı olarak hazırlanır; kart HTML'i
        // data URL taşımaz (binlerce kartta dev HTML dizisi ve donma olmasın).
        await this.#coverBase64(book.coverBlob);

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
        const hasCover = Boolean(book.coverBlob);
        return `
            <div class="book-card" data-id="${book.id}">
                <div class="book-cover" data-lazy-cover="${hasCover ? '1' : '0'}">
                    <div class="book-cover-placeholder${hasCover ? ' book-cover-loading' : ''}"><i class="material-icons-outlined">${formatIcon}</i></div>
                    <div class="book-format-badge">${book.format.toUpperCase()}</div>
                    <input type="checkbox" class="book-select" data-id="${book.id}" title="${this.#t('lib.card.select.title')}" aria-label="${this.#t('lib.card.select.aria')}">
                    <button class="book-edit" data-id="${book.id}" title="${this.#t('lib.card.edit.title')}">
                        <i class="material-icons-outlined">edit</i>
                    </button>
                    <button class="book-delete" data-id="${book.id}" title="${this.#t('lib.card.delete.title')}">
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
                alert(this.#t('lib.attach.error', { error: err?.message || err }));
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

