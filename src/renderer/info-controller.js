// Bilgi sekmesi: PDF/EPUB metadata satırları ve okuma süresi için kelime sayısı önbelleği.
// bookreader-info-controller module.
class InfoController {
    #lastEpubInfoId = null;
    #getCurrentBook = null;
    #getCurrentFormat = null;
    #getPdfViewer = null;
    #getEpubViewer = null;

    init({ getCurrentBook, getCurrentFormat, getPdfViewer, getEpubViewer } = {}) {
        this.#getCurrentBook = getCurrentBook || null;
        this.#getCurrentFormat = getCurrentFormat || null;
        this.#getPdfViewer = getPdfViewer || null;
        this.#getEpubViewer = getEpubViewer || null;
    }

    #book() {
        return this.#getCurrentBook?.() || null;
    }

    #format() {
        return this.#getCurrentFormat?.() || null;
    }

    #pdfViewer() {
        return this.#getPdfViewer?.() || null;
    }

    // EPUB bilgi satırlarının tek seferlik çizim işareti (aynı kitap yeniden çizilmez).
    resetEpubInfo() {
        this.#lastEpubInfoId = null;
    }

    // PDF Bilgi sekmesini pdf.js metadata'sıyla doldur (eksik alanlar "—")
    async populatePdfInfoDetails(book) {
        const container = document.querySelector('.sidebar .info .info-details');
        if (!container) return;
        if (!book || this.#format() !== 'pdf') {
            container.replaceChildren();
            return;
        }
        let info = {};
        try {
            const pdf = this.#pdfViewer()?.getPdfDocument?.();
            if (pdf) {
                const metadata = await pdf.getMetadata();
                info = metadata?.info || {};
            }
        } catch (err) {
            console.warn('[App] PDF metadata okunamadı:', err);
        }
        if (this.#book() !== book || this.#format() !== 'pdf') return;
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
                .then(words => { if (words > 0) this.populatePdfInfoDetails(book); })
                .catch(() => {});
        }
    }

    // PDF'in tüm sayfalarındaki kelime sayısını sayar ve önbelleğe alır (Bilgi sekmesi için).
    async #countPdfWords(book) {
        const pdf = this.#pdfViewer()?.getPdfDocument?.();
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
    async populateEpubInfoDetails(book) {
        const container = document.querySelector('.sidebar .info .info-details');
        if (!container) return;
        if (!book || this.#format() !== 'epub') {
            if (this.#format() !== 'epub') this.#lastEpubInfoId = null;
            container.replaceChildren();
            return;
        }
        if (this.#lastEpubInfoId === book.id) return;
        this.#lastEpubInfoId = book.id;
        const metadata = EpubViewer.instance?.getBook?.()?.metadata || this.#getEpubViewer?.()?.getBook?.()?.metadata || {};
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
            if (words > 0 && this.#book() === book && this.#format() === 'epub') {
                this.#lastEpubInfoId = null;
                this.populateEpubInfoDetails(book);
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
}

window.InfoController = new InfoController();
