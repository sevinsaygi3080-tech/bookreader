// Çok dilli OCR dil listesi, varlık yolları ve önbellek anahtarı yardımcıları.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedOcrLanguages = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const LANGUAGES = [
        { code: 'tur', label: 'Türkçe', file: 'tur.traineddata.gz' },
        { code: 'eng', label: 'English', file: 'eng.traineddata.gz' },
    ];

    const ALIASES = { tr: 'tur', en: 'eng', turkish: 'tur', english: 'eng' };

    function normalize(code) {
        const raw = String(code == null ? '' : code)
            .trim()
            .toLowerCase()
            .split(/[-_]/)[0];
        const value = ALIASES[raw] || raw;
        return LANGUAGES.some((item) => item.code === value) ? value : 'tur';
    }

    function label(code) {
        const selected = LANGUAGES.find((item) => item.code === normalize(code));
        return selected ? selected.label : LANGUAGES[0].label;
    }

    function assetPath(code) {
        const selected = LANGUAGES.find((item) => item.code === normalize(code)) || LANGUAGES[0];
        return `app://bundle/libs/ocr/lang/${selected.file}`;
    }

    // Dil değişince eski dildeki OCR sonuçları yeniden kullanılmasın.
    function cacheBookId(bookId, code) {
        return `${bookId}@${normalize(code)}`;
    }

    return { LANGUAGES, normalize, label, assetPath, cacheBookId };
});
