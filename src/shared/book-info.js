// PDF "Bilgi" sekmesi alanları: pdf.js metadata'sını görüntülenebilir satırlara çevirir.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedBookInfo = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const EMPTY = '—';

    function display(value) {
        const text = String(value == null ? '' : value).trim();
        return text || EMPTY;
    }

    // PDF tarihleri "D:YYYYMMDDHHmmSS+HH'mm'" biçimindedir.
    function formatPdfDate(value) {
        const text = String(value == null ? '' : value).trim();
        const match = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(text);
        if (!match) return display(text);
        const [, year, month, day, hour, minute, second] = match;
        const date = [year, month, day].filter(Boolean).join('-');
        const time = hour ? ` ${hour}:${minute || '00'}${second ? `:${second}` : ''}` : '';
        return date + time;
    }

    function pdfRows({ book = {}, info = {}, readingTime = '' } = {}) {
        const totalPages = Number(book.totalPages);
        return [
            { label: 'Dosya', value: display(book.title) },
            { label: 'Biçim', value: 'PDF' },
            {
                label: 'Sayfa sayısı',
                value: Number.isFinite(totalPages) && totalPages > 0 ? String(totalPages) : EMPTY,
            },
            { label: 'Başlık', value: display(info.Title || book.title) },
            { label: 'Yazar', value: display(info.Author || book.author) },
            { label: 'Konu', value: display(info.Subject) },
            { label: 'Anahtar kelimeler', value: display(info.Keywords) },
            { label: 'Oluşturan', value: display(info.Creator) },
            { label: 'Üretici', value: display(info.Producer) },
            { label: 'Oluşturma tarihi', value: formatPdfDate(info.CreationDate) },
            { label: 'Değiştirme tarihi', value: formatPdfDate(info.ModDate) },
            { label: 'PDF sürümü', value: display(info.PDFFormatVersion) },
            { label: 'Dil', value: display(info.Language) },
            { label: 'Tahmini okuma süresi', value: readingTime ? String(readingTime) : EMPTY },
        ];
    }

    // EPUB "Bilgi" sekmesi alanları: epub.js metadata'sını görüntülenebilir satırlara çevirir.
    function epubRows({ book = {}, metadata = {}, readingTime = '' } = {}) {
        return [
            { label: 'Dosya', value: display(book.title) },
            { label: 'Biçim', value: 'EPUB' },
            { label: 'Başlık', value: display(metadata.title || book.title) },
            { label: 'Yazar', value: display(metadata.creator || book.author) },
            { label: 'Yayıncı', value: display(metadata.publisher) },
            { label: 'Dil', value: display(metadata.language) },
            { label: 'Konu', value: display(metadata.subject) },
            { label: 'Tahmini okuma süresi', value: readingTime ? String(readingTime) : EMPTY },
        ];
    }

    return { EMPTY, display, formatPdfDate, pdfRows, epubRows };
});
