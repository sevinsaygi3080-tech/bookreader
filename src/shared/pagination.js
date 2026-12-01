// Yeniden render sırasında hangi sayfaların çizileceğine dair saf karar.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedPagination = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    function shouldRenderPage(isVisible, pageNum, activePage) {
        // Aktif sayfa görünüm dışında kalsa da çizilir; aksi halde ekran boş kalır.
        return !!isVisible || pageNum === activePage;
    }
    return { shouldRenderPage };
});
