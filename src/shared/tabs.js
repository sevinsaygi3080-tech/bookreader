// Sidebar sekmelerinin görünür durumuyla erişilebilirlik durumunu tek yerde tutar.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedTabs = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    function activateTab(root, tabName) {
        if (!root) return;
        const items = [...root.querySelectorAll('.tab-list .item')];
        const panels = [...root.querySelectorAll('.tab-container .tab')];
        items.forEach(item => {
            const active = item.dataset.tab === tabName;
            item.classList.toggle('active', active);
            item.setAttribute('aria-selected', String(active));
            item.tabIndex = active ? 0 : -1;
        });
        panels.forEach(panel => {
            const active = panel.dataset.tab === tabName;
            panel.classList.toggle('hidden', !active);
            panel.setAttribute('aria-hidden', String(!active));
            if (active) panel.removeAttribute('hidden');
            else panel.setAttribute('hidden', '');
        });
        const container = root.querySelector('.tab-container');
        if (container) container.scrollTop = 0;
    }
    return { activateTab };
});
