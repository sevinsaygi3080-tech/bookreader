// Okuma konumu kaydı (debounce) ve kilitlenme kurtarma flush dakları.
// bookreader-position-controller module.
class PositionController {
    #getCurrentBook = null;
    #getLibrary = null;
    #getPdfViewer = null;
    #pendingSave = null;
    #crashRecoveryTimer = null;
    #inFlight = new Set();

    init({ getCurrentBook, getLibrary, getPdfViewer } = {}) {
        this.#getCurrentBook = getCurrentBook || null;
        this.#getLibrary = getLibrary || null;
        this.#getPdfViewer = getPdfViewer || null;
    }

    queuePositionSave(bookId, position) {
        if (!bookId) return;
        // Bellekteki konum da hemen güncellenir: yer imi toggle/durum
        // sorguları debounced yazmayı beklemeden güncel sayfayı görür
        // (yoksa eski sayfanın yer imi silinir/yanlış sayfa eklenirdi).
        const book = this.#getCurrentBook?.();
        if (book && String(book.id) === String(bookId)) {
            book.lastPosition = { ...(book.lastPosition || {}), ...position };
        }
        this.#pendingSave = { bookId, position };
        clearTimeout(this._saveTimeout);
        this._saveTimeout = setTimeout(() => this.flushPendingPositionSave(), 1000);
        // Konum değişince yer imi düğmesinin durumunu güncelle (mevcut sayfa yer imli mi)
        window.BookmarkController?.refreshBookmarkButton();
    }

    flushPendingPositionSave() {
        clearTimeout(this._saveTimeout);
        const pending = this.#pendingSave;
        this.#pendingSave = null;
        const lib = this.#getLibrary?.();
        if (pending && lib) {
            const save = lib.updateBookPosition(pending.bookId, pending.position)
                .catch(err => console.error('[App] Konum kaydedilemedi:', err))
                .finally(() => this.#inFlight.delete(save));
            this.#inFlight.add(save);
        }
        // Daha önce başlamış yazmalar da beklenebilsin.
        return Promise.all([...this.#inFlight]);
    }

    // Kilitlenme kurtarma: bekleyen konum kaydını (a) 15 sn'de bir periyodik olarak,
    // (b) sayfa gizlendiğinde/beforeunload'da ve (c) ana süreç kapanışta flush ister
    // ('flush-before-quit') flush eder. Böylece çökme/öldürme anında en fazla 15 sn veri kaybı olur.
    bindCrashRecovery() {
        // (a) periyodik güvenlik kaydı — debounce 1 sn zaten var; bu ek 15 sn üst sınır.
        this.#crashRecoveryTimer = setInterval(() => this.flushPendingPositionSave(), 15000);

        // (b) sayfa gizlendiğinde (sekme arka plana alındığında) veya beforeunload'da en iyi çaba flush.
        // Açık not taslağı da burada kaydedilir; pencere kapanırken yazı kaybolmaz.
        const bestEffort = () => {
            this.#getPdfViewer?.()?.flushNoteDraft?.();
            this.flushPendingPositionSave();
        };
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') bestEffort();
        });
        window.addEventListener('beforeunload', bestEffort);

        // (c) ana süreç kapanışta flush ister; yanıt veririz ki main süreci güvenle çıkabilsin.
        window.electronAPI?.onFlushBeforeQuit?.(async () => {
            try {
                this.#getPdfViewer?.()?.flushNoteDraft?.();
                diagAction('flush-before-quit', {});
                await this.flushPendingPositionSave();
            } finally {
                window.electronAPI?.flushBeforeQuitDone?.();
            }
        });
    }

}

window.PositionController = new PositionController();
