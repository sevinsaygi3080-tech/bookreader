// Kenar menüsü kromu: sekme etkinleştirme, aç/kapat kalıcılığı, sekme
// tıklama/klavye bağlamaları. script.js'ten ayrıldı (#7 ayrıştırma);
// window.activateSidebarTab/setSidebarOpen/openSidebarTab/bindSidebarTabs
// olarak dışa açılır. prepareSidebar çağrısı çalışma anında yapılır
// (BookReaderApp henüz kurulmamış olabilir).
(function () {
    // Sidebar sekmeleri format bağımsız olarak her zaman çalışır (EPUB/PDF/kitaplık)
    function activateSidebarTab(tabName) {
        SharedTabs.activateTab(document, tabName);
        SharedSidebarState.writeTab(localStorage, tabName); // #8: son sekme kalıcı
    }

    // Kenar menüsünü aç/kapat; persist=true ise tercihi kaydeder (#8).
    function setSidebarOpen(open, persist = true) {
        const wrapper = document.querySelector('.sidebar-wrapper');
        if (!wrapper) return;
        wrapper.classList.toggle('out', !open);
        if (persist) SharedSidebarState.writeOpen(localStorage, open);
    }

    // Programatik sekme açılışı (vurgu/not tıklaması): sekme seçilirken kapalı kenar menüsü de açılır.
    function openSidebarTab(tabName) {
        activateSidebarTab(tabName);
        const wrapper = document.querySelector('.sidebar-wrapper');
        if (wrapper && wrapper.classList.contains('out')) setSidebarOpen(true);
        // #15: menü zaten açıkken de moda özgü hazırlık her sekme geçişinde çalışır
        window.bookReaderApp?.prepareSidebar?.(tabName);
    }

    function bindSidebarTabs() {
        document.querySelectorAll('.tab-list .item').forEach(el => {
            if (el._tabBound) return;
            el._tabBound = true;
            el.addEventListener('click', () => {
                activateSidebarTab(el.dataset.tab);
                // #15: menü açıkken elle sekme değişiminde de moda özgü hazırlık
                const wrapper = document.querySelector('.sidebar-wrapper');
                if (wrapper && !wrapper.classList.contains('out')) {
                    window.bookReaderApp?.prepareSidebar?.(el.dataset.tab);
                }
            });
        });
        const list = document.querySelector('.tab-list');
        if (list && !list._keyBound) {
            list._keyBound = true;
            list.addEventListener('keydown', (e) => {
                const items = [...list.querySelectorAll('.item')]
                    .filter(el => getComputedStyle(el).display !== 'none');
                if (!items.length) return;
                const current = items.findIndex(el => el.classList.contains('active'));
                let target = null;
                if (e.key === 'ArrowRight') target = SharedNavigation.nextIndex(current, 1, items.length);
                else if (e.key === 'ArrowLeft') target = SharedNavigation.nextIndex(current, -1, items.length);
                else if (e.key === 'Home') target = 0;
                else if (e.key === 'End') target = items.length - 1;
                if (target === null) return;
                e.preventDefault();
                items[target].focus();
                items[target].click();
            });
        }
        // #8: başlarken kayıtlı sekme ve açık/kapalı durumu geri yüklenir
        const saved = SharedSidebarState.read(localStorage);
        const validTabs = [...document.querySelectorAll('.tab-list .item')].map(el => el.dataset.tab);
        activateSidebarTab(SharedSidebarState.normalizeTab(saved.tab, validTabs, 'toc'));
        const sidebarWrapper = document.querySelector('.sidebar-wrapper');
        if (sidebarWrapper) sidebarWrapper.classList.toggle('out', !saved.open);
    }

    window.activateSidebarTab = activateSidebarTab;
    window.setSidebarOpen = setSidebarOpen;
    window.openSidebarTab = openSidebarTab;
    window.bindSidebarTabs = bindSidebarTabs;
})();
