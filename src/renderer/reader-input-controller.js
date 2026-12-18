// Okuyucu girdileri: dosya bırakma ve EPUB konum olayı.
// bookreader-reader-input-controller module.
class ReaderInputController {
    #epubLocationHandler = null;

    init({ epubLocationHandler } = {}) {
        this.#epubLocationHandler = epubLocationHandler || null;
    }

    // Sürükle-bırak: .pdf/.epub dosyaları pencereye bırakılınca kitaplıkta açılır.
    // BookReaderApp örneği 'book-reader-app' etiketi ile ilgili pencerede olmalı.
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
                    // BookReaderApp örneği üzerinden doğrudan metodları çağır
                    const app = window.BookReaderApp;
                    if (app) {
                        // Doğrudan özel alanlara erişim (App sınıfı örneği)
                        const bookId = app.id;
                        if (app.loadBookFromBuffer) {
                            // loadBookFromBuffer metodu BookReaderApp'da
                            await app.loadBookFromBuffer(buffer, file.name, format);
                        } else {
                            console.warn('[App] loadBookFromBuffer metodu bulunamadı');
                        }
                    }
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