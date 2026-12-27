// Okuyucu durumu: yakınlaştırma göstergesi, PDF içindekiler, sayfa göstergesi ve ilerleme çubuğu.
// bookreader-reader-status-controller module.
class ReaderStatusController {
    #getPdfViewer = null;
    #getCurrentBook = null;
    #getFormat = null;
    #queuePositionSave = null;

    init({ getPdfViewer, getCurrentBook, getFormat, queuePositionSave } = {}) {
        this.#getPdfViewer = getPdfViewer || null;
        this.#getCurrentBook = getCurrentBook || null;
        this.#getFormat = getFormat || null;
        this.#queuePositionSave = queuePositionSave || null;
    }

    updateZoomLevel() {
        const zoomLevelEl = document.getElementById('zoom-level-display');
        const pdf = this.#getPdfViewer?.();
        if (zoomLevelEl && pdf) {
            const scale = pdf.getScale();
            zoomLevelEl.textContent = `${Math.round(scale * 100)}%`;
        }
    }

    // PDF içindekilerini (outline) kenar menüsündeki TOC listesine doldur
    renderPdfOutline(outline) {
        const list = document.querySelector('.toc-list');
        if (!list) return;
        list.innerHTML = '';
        if (!outline || outline.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'item';
            empty.textContent = (globalThis.I18n?.t?.('toc.none') ?? 'Bu PDF için içindekiler yok');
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
        const pdf = this.#getPdfViewer?.()?.getPdfDocument?.();
        if (!pdf || !dest) return null;
        return (await window.SharedPdfDestination?.resolveDestPage?.(pdf, dest)) ?? null;
    }

    async #gotoPdfDestination(dest) {
        const pdf = this.#getPdfViewer?.();
        if (!dest || !pdf) return;
        try {
            const page = await this.#pdfDestPage(dest);
            if (page) pdf.goToPage(page);
        } catch (err) {
            console.warn('[App] PDF içindekiler gezinme hatası:', err);
        }
    }

    // PDF bölüm çentikleri: outline girdileri sayfa yüzdesiyle ilerleme çubuğuna basılır.
    async #updatePdfChapterTicks(outline) {
        const total = this.#getPdfViewer?.()?.getTotalPages?.() || 0;
        if (!total || !outline?.length || !window.SharedReadingProgress?.chapterTicks) {
            updateChapterTicks([]);
            return;
        }
        const flat = window.SharedPdfDestination?.flattenOutline?.(outline) || [];
        const pages = await Promise.all(flat.map(async (item) => {
            try { return await this.#pdfDestPage(item.dest); } catch { return null; }
        }));
        if (this.#getFormat?.() !== 'pdf') return; // arada kitap değişti
        flat.forEach((item, i) => { item.page = pages[i]; });
        updateChapterTicks(window.SharedReadingProgress.chapterTicks(flat,
            (item) => (item.page ? (item.page / total) * 100 : null),
            (item) => ({ page: item.page })));
    }

    updatePdfIndicator(position) {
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
        this.updateReadingProgress(
            SharedReadingProgress.percentFromPosition(position, position.totalPages),
        );

        // K6: hedef kitap ve sayfa kayıt kurulduğu anda yakalanır
        const book = this.#getCurrentBook?.();
        if (book?.id) this.#queuePositionSave?.(book.id, { page: position.page });
    }

    // Okuma ilerlemesi çubuğunu günceller (üst ince çubuk + ARIA progressbar).
    updateReadingProgress(percent) {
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

    // İlerleme çubuğundaki vurgu işaretine tıklayınca ilgili sayfaya/CFI'a gider.
    bindProgressMarkerClick() {
        const wrap = document.getElementById('reading-progress');
        if (!wrap || wrap.dataset.markerBound) return;
        wrap.dataset.markerBound = '1';
        wrap.addEventListener('click', (e) => {
            const markerEl = e.target?.closest?.('.progress-marker, .progress-chapter');
            if (!markerEl) return;
            const format = this.#getCurrentBook?.()?.format || this.#getFormat?.();
            const page = markerEl.dataset.page ? Number(markerEl.dataset.page) : null;
            const cfi = markerEl.dataset.cfi || null;
            const href = markerEl.dataset.href || null;
            if (format === 'pdf' && page) {
                this.#getPdfViewer?.()?.goToPage(page);
            } else if (format === 'epub' && cfi) {
                const rendition = EpubViewer.instance?.getRendition?.();
                rendition?.display?.(cfi)?.catch?.(() => {});
            } else if (format === 'epub' && href) {
                const rendition = EpubViewer.instance?.getRendition?.();
                rendition?.display?.(href)?.catch?.(() => {});
            }
        });
    }

}

window.ReaderStatusController = new ReaderStatusController();
