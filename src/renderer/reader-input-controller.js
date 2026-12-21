// Okuyucu girdileri: dosya bırakma ve EPUB konum olayı.
// bookreader-reader-input-controller module.
class ReaderInputController {
    #epubLocationHandler = null;
    #loadBookFromBuffer = null;

    init({ epubLocationHandler, loadBookFromBuffer } = {}) {
        this.#epubLocationHandler = epubLocationHandler || null;
        this.#loadBookFromBuffer = loadBookFromBuffer || null;
    }

    // Sürükle-bırak: .pdf/.epub/.docx dosyaları pencereye bırakılınca kitaplıkta açılır.
    // BookReaderApp örneği 'book-reader-app' etiketi ile ilgili pencerede olmalı.
    bindDropZone() {
        const accepted = (name) => /\.(pdf|epub|docx)$/i.test(String(name || ''));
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
                    const lname = String(file.name || '').toLowerCase();
                    const format = lname.endsWith('.epub') ? 'epub' : (lname.endsWith('.docx') ? 'docx' : 'pdf');
                    // app.js cephesi üzerinden (init parametresi) — diğer denetleyicilerle aynı desen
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
            this.#epubLocationHandler?.(e);
        });
    }
}

window.ReaderInputController = new ReaderInputController();