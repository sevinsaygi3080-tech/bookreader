// Okuyucu girdileri: dosya bırakma ve EPUB konum olayı.
// bookreader-reader-input-controller module.
class ReaderInputController {
    #getCurrentBook = null;
    #updateReadingProgress = null;
    #queuePositionSave = null;
    #loadBookFromBuffer = null;

    init({ getCurrentBook, updateReadingProgress, queuePositionSave, loadBookFromBuffer } = {}) {
        this.#getCurrentBook = getCurrentBook || null;
        this.#updateReadingProgress = updateReadingProgress || null;
        this.#queuePositionSave = queuePositionSave || null;
        this.#loadBookFromBuffer = loadBookFromBuffer || null;
    }

    // Sürükle-bırak: .pdf/.epub dosyaları pencereye bırakılınca kitaplıkta açılır.
    bindDropZone() {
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
                    await this.#loadBookFromBuffer?.(buffer, file.name, format);
                } catch (err) {
                    console.error('[App] Sürükle-bırak hatası:', err);
                }
            }
        });
    }

    // F1 (Y5): EPUB okuma konumu olayını dinler ve kuyruğa alır.
    bindEpubLocation() {
        window.addEventListener('epub-location', (e) => {
            const book = this.#getCurrentBook?.();
            if (book?.format !== 'epub') return;
            const cfi = e.detail?.cfi;
            const percentage = Number(e.detail?.percentage);
            if (Number.isFinite(percentage) && percentage > 0) {
                this.#updateReadingProgress?.(percentage <= 1 ? percentage * 100 : percentage);
            }
            if (cfi) {
                this.#queuePositionSave?.(book.id,
                    Number.isFinite(percentage) ? { cfi, percentage } : { cfi });
            }
        });
    }
}

window.ReaderInputController = new ReaderInputController();
