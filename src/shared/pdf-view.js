// PDF görünüm ayarları: döndürme açısı ve zoom sınırları (saf mantık).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedPdfView = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    const ZOOM_MIN = 0.5;
    const ZOOM_MAX = 3.0;

    // Herhangi bir açıyı [0, 360) aralığına indirger; geçersiz girdi 0 olur.
    function normalizeRotation(deg) {
        const n = Number(deg);
        if (!Number.isFinite(n)) return 0;
        return ((Math.round(n) % 360) + 360) % 360;
    }

    // Zoom ölçeğini [ZOOM_MIN, ZOOM_MAX] aralığına kıstırır; geçersiz girdi 1 olur.
    function clampZoom(scale, min = ZOOM_MIN, max = ZOOM_MAX) {
        const n = Number(scale);
        if (!Number.isFinite(n)) return 1.0;
        return Math.min(max, Math.max(min, n));
    }

    return { ZOOM_MIN, ZOOM_MAX, normalizeRotation, clampZoom };
});
