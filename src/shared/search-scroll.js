// Arama sonucuna kaydırma ve kısa vurgu efekti (saf, test edilebilir).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedSearchScroll = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    /**
     * ctx: { container, goToPage(pageNum), schedule(fn, ms), className }
     * `schedule` yalnızca testlerde gerçek zamanlayıcının yerine geçer.
     */
    function scrollToSearchResult(ctx, pageNum, searchText, occurrence = 0) {
        const { container = null, goToPage = null, schedule = setTimeout, className = 'is-active' } = ctx || {};

        goToPage?.(pageNum);

        // Sayfanın yeniden çizilmesini bekle, sonra istenen tekrara kaydır.
        schedule(() => {
            const pageContainer = container?.querySelector(`.pdf-page-container[data-page="${pageNum}"]`);
            if (!pageContainer) return;
            const textLayer = pageContainer.querySelector('.textLayer');
            if (!textLayer) return;

            const matches = [...textLayer.querySelectorAll('.search-highlight')].filter(
                (h) => !searchText || h.textContent === searchText
            );
            const target = matches[Math.min(occurrence, matches.length - 1)] || null;
            if (!target) return;

            target.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
            target.classList.add(className);
            schedule(() => target.classList.remove(className), 300);
        }, 300);
    }

    return { scrollToSearchResult };
});
