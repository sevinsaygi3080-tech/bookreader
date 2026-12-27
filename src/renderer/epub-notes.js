// EPUB notları: renk/arama filtreleri, silme + geri al ve çöp geri yükleme.
// bookreader-epub-notes module.
class EpubNotesController {
    #epubUndo = null;
    #epubUndoTimer = null;
    #notesFilter = 'all';
    #notesSearch = '';
    #getCurrentBook = null;

    init({ getCurrentBook } = {}) {
        this.#getCurrentBook = getCurrentBook || null;
    }

    #getBook() {
        return this.#getCurrentBook?.() || null;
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
        if (status) status.textContent = window.I18n?.t?.('notes.undo.done') || (globalThis.I18n?.t?.('hl.undone') ?? 'Vurgu geri alındı.');
        return true;
    }

    // Silme sonrası durum satırında "Geri al" bağlantısı (PDF paneliyle aynı yer ve süre).
    #renderEpubUndoAffordance() {
        const t = (key, fallback) => window.I18n?.t?.(key) || fallback;
        const status = document.querySelector('.sidebar .notes-status');
        if (!status) return;
        status.replaceChildren();
        if (!this.#epubUndo) return;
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
        const t = (key, fallback) => window.I18n?.t?.(key) || fallback;
        const listEl = document.querySelector('.sidebar .notes-list');
        const book = this.#getBook();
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
                    ? t('notes.search.empty', (globalThis.I18n?.t?.('notes.noMatch') ?? 'Aramada eşleşen not yok.'))
                    : t('notes.color.empty', (globalThis.I18n?.t?.('hl.noneInColor') ?? 'Seçili renkte vurgu yok.')))
                : t('notes.empty', (globalThis.I18n?.t?.('hl.emptyShort') ?? 'Henüz vurgu yok.'));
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
            edit.textContent = h.note ? t('notes.edit', 'Notu düzenle') : t('notes.add', 'Not ekle');
            edit.addEventListener('click', async () => {
                const val = await window.askText(t('notes.prompt', 'Vurgu notu:'), h.note || '');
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
            del.textContent = t('notes.delete', 'Sil');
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
        const book = this.#getBook();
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
        const t = (key, fallback) => window.I18n?.t?.(key) || fallback;
        const book = this.#getBook();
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
        if (status) status.textContent = t('notes.trash.restored', (globalThis.I18n?.t?.('hl.restored') ?? 'Vurgu çöp kutusundan geri yüklendi.'));
        return true;
    }

    // Dışa açılan bağlamalar (app.js facade'i için)
    deleteHighlight(bookId, cfi) {
        return this.#deleteEpubHighlight(bookId, cfi);
    }

    clearUndo() {
        this.#clearEpubUndo();
    }

    renderNotes() {
        this.#renderEpubNotes();
    }

    // EPUB çöpünü boşaltır; geri alma kuyruğuna dokunmaz.
    clearEpubTrash() {
        const book = this.#getBook();
        if (!book?.id) return 0;
        const removed = SharedHighlightTrash.clear(Storage, book.id, 'epub');
        this.#renderEpubNotes();
        const status = document.querySelector('.sidebar .notes-status');
        if (status) status.textContent = window.I18n?.t?.('notes.trash.cleared') || (globalThis.I18n?.t?.('trash.emptied') ?? 'Çöp kutusu boşaltıldı.');
        return removed;
    }
}

window.EpubNotes = new EpubNotesController();