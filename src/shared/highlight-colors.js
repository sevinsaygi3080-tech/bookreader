// Vurgu renkleri, etiketleri ve filtreleme (saf, doğrudan test edilir).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedHighlightColors = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    // rgb dizisi pdf-lib tarafından da kullanılır; hex değerler CSS'te tanımlıdır.
    const PALETTE = [
        { id: 'yellow', label: 'Sarı', hex: '#ffeb3b', rgb: [1, 0.92, 0.23] },
        { id: 'green', label: 'Yeşil', hex: '#b9f6ca', rgb: [0.73, 0.96, 0.79] },
        { id: 'blue', label: 'Mavi', hex: '#b3e5fc', rgb: [0.7, 0.9, 0.99] },
        { id: 'pink', label: 'Pembe', hex: '#f8bbd0', rgb: [0.97, 0.73, 0.82] },
    ];

    function findById(id) {
        return PALETTE.find((item) => item.id === id) || null;
    }

    function normalize(id) {
        return findById(id) ? id : 'yellow';
    }

    function className(id) {
        return `color-${normalize(id)}`;
    }

    function normalizeLabel(value) {
        return String(value == null ? '' : value)
            .trim()
            .slice(0, 60);
    }

    function normalizeFilter(value) {
        return value === 'all' ? 'all' : normalize(value);
    }

    function filter(highlights, color) {
        const selected = normalizeFilter(color);
        const list = Array.isArray(highlights) ? highlights : [];
        return selected === 'all' ? list.slice() : list.filter((item) => normalize(item?.color) === selected);
    }

    return { PALETTE, findById, normalize, className, normalizeLabel, normalizeFilter, filter };
});
