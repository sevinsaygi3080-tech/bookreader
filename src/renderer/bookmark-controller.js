// Yer imleri: mevcut konumu ekle/sil, düğme durumu, TOC listesi ve konuma gitme.
// bookreader-bookmark-controller module.
class BookmarkController {
    #getCurrentBook = null;
    #getPdfViewer = null;
    #getEpubViewer = null;

    init({ getCurrentBook, getPdfViewer, getEpubViewer } = {}) {
        this.#getCurrentBook = getCurrentBook || null;
        this.#getPdfViewer = getPdfViewer || null;
        this.#getEpubViewer = getEpubViewer || null;
    }

    #book() {
        return this.#getCurrentBook?.() || null;
    }

    #bookmarkList() {
        const book = this.#book();
        if (!book?.id || !window.SharedBookmarks) return [];
        return SharedBookmarks.load(Storage, book.id);
    }

    // Canlı konum: görüntüleyicinin güncel sayfası/CFI'si (kuyruktaki
    // kayıt gecikse bile toggle doğru sayfayı görür); yoksa saklı konum.
    #currentPosition() {
        const book = this.#book();
        if (!book) return {};
        if (book.format === 'pdf') {
            const page = this.#getPdfViewer?.()?.getCurrentPage?.();
            if (page) return { page };
        } else if (book.format === 'epub') {
            const cfi = this.#getEpubViewer?.()?.getRendition?.()?.currentLocation?.()?.start?.cfi;
            if (cfi) return { cfi };
        }
        return book.lastPosition || {};
    }

    // Mevcut konum yer imli mi kontrol eder
    isBookmarked() {
        const book = this.#book();
        if (!book?.id) return false;
        const pos = this.#currentPosition();
        return this.#bookmarkList().some(b =>
            (pos.page && b.page === pos.page) || (pos.cfi && b.cfi === pos.cfi));
    }

    // Mevcut konumu yer imine ekler veya varsa siler (toggle). Dönüş: { added: bool }
    toggleBookmark() {
        const book = this.#book();
        if (!book?.id || !window.SharedBookmarks) return { added: false };
        const pos = this.#currentPosition();
        const list = SharedBookmarks.load(Storage, book.id);
        const existing = list.find(b =>
            (pos.page && b.page === pos.page) || (pos.cfi && b.cfi === pos.cfi));
        if (existing) {
            SharedBookmarks.remove(Storage, book.id, existing.id);
            diagAction('bookmark-remove', { bookId: book.id });
            this.#renderBookmarks();
            this.refreshBookmarkButton();
            return { added: false };
        }
        const entry = book.format === 'pdf'
            ? { page: pos.page || 1, label: '' }
            : { cfi: pos.cfi || '', label: '' };
        SharedBookmarks.add(Storage, book.id, entry);
        diagAction('bookmark-add', { bookId: book.id, page: entry.page || null, cfi: entry.cfi || null });
        this.#renderBookmarks();
        this.refreshBookmarkButton();
        return { added: true };
    }

    // Yer imi düğmesinin aktif durumunu günceller (konum değişiminde de çağrılır).
    refreshBookmarkButton() {
        window.BookmarkUI?.updateBookmarkButton?.({ bookmarked: this.isBookmarked() });
    }

    // Yer imleri listesini TOC sekmesindeki bölüme çizer
    #renderBookmarks() {
        window.BookmarkUI?.renderBookmarks?.(this.#bookmarkList(), {
            onGoTo: (bm) => this.#goToBookmark(bm),
            onRemove: (bm) => {
                const book = this.#book();
                if (!window.SharedBookmarks || !book?.id) return;
                SharedBookmarks.remove(Storage, book.id, bm.id);
                diagAction('bookmark-remove', { bookId: book.id, id: bm.id });
                this.#renderBookmarks();
                this.refreshBookmarkButton();
            },
        });
    }

    #goToBookmark(bm) {
        const book = this.#book();
        if (!book) return;
        if (book.format === 'pdf' && bm.page) {
            this.#getPdfViewer?.()?.goToPage?.(bm.page);
        } else if (book.format === 'epub' && bm.cfi) {
            try { this.#getEpubViewer?.()?.getRendition?.()?.display(bm.cfi); }
            catch (e) { console.warn('[App] Yer imine gidilemedi:', e); }
        }
        diagAction('bookmark-go', { bookId: book.id, page: bm.page || null, cfi: bm.cfi || null });
    }

    // Kitap açıldığında/yedekten dönünce düğme ve liste güncellenir
    refreshBookmarksUI() {
        this.refreshBookmarkButton();
        this.#renderBookmarks();
    }
}

window.BookmarkController = new BookmarkController();
