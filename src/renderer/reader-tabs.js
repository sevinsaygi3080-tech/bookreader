// Okuma sekmeleri: son oturum geri açma dahil sekme durumu ve çizimi.
// app.js'teki BookReaderApp sekme metotları buraya taşındı (davranış aynı);
// uygulama, init() ile verdiği facade üzerinden güncel kitap kimliği,
// kitap açma ve kitaplığa dönüş yollarını sağlar.
(function () {
    let tabs = [];
    let facade = null;

    function currentBookId() {
        try { return facade?.getCurrentBookId?.() ?? null; } catch (_) { return null; }
    }

    function loadTabs() {
        try {
            const raw = Storage.get('reader-tabs', '[]');
            tabs = window.SharedOpenFlow?.parseTabsValue?.(raw) || [];
            return Storage.get('reader-active-tab', '') || null;
        } catch (e) {
            tabs = [];
            return null;
        }
    }

    function saveTabs() {
        try {
            Storage.set('reader-tabs', JSON.stringify(tabs || []));
            const id = currentBookId();
            Storage.set('reader-active-tab', id != null ? String(id) : '');
        } catch (e) { /* depolama en iyi çaba */ }
    }

    function activateTab(book) {
        if (!book?.id) return;
        const tab = { id: book.id, title: book.title || '' };
        tabs = window.SharedOpenFlow?.upsertTab?.(tabs, tab)
            || [...(tabs || []).filter((t) => String(t.id) !== String(book.id)), tab].slice(-12);
        try { Storage.set('reader-was-open', '1'); } catch (e) {}
        saveTabs();
        renderTabs();
    }

    function pruneTabs(validIds) {
        const beforeCount = tabs.length;
        tabs = tabs.filter((t) => validIds.has(String(t.id)));
        if (tabs.length !== beforeCount) saveTabs();
        renderTabs();
    }

    function renderTabs() {
        const strip = document.getElementById('reader-tabs');
        if (!strip) return;
        strip.hidden = tabs.length < 2;
        strip.replaceChildren();
        if (tabs.length) {
            // Kitap değiştirici düğmeler gerçek tab/tabpanel deseni değildir (kapatma
            // düğmesi de taşır); grup rolü + aria-current doğru semantiği verir.
            strip.setAttribute('role', 'group');
            strip.setAttribute('aria-label', window.I18n?.t?.('reader.tabs.aria') || 'reader.tabs.aria');
        } else {
            strip.removeAttribute('role');
            strip.removeAttribute('aria-label');
        }
        const activeId = String(currentBookId() ?? '');
        for (const tab of tabs) {
            const wrap = document.createElement('span');
            wrap.className = 'reader-tab' + (String(tab.id) === activeId ? ' active' : '');
            wrap.dataset.id = String(tab.id);
            const main = document.createElement('button');
            main.type = 'button';
            main.className = 'reader-tab-main';
            main.textContent = tab.title || String(tab.id);
            main.title = tab.title || '';
            if (String(tab.id) === activeId) main.setAttribute('aria-current', 'true');
            main.addEventListener('click', () => {
                if (String(tab.id) !== activeId) facade?.openBookById?.(tab.id)?.catch?.(() => {});
            });
            const close = document.createElement('button');
            close.type = 'button';
            close.className = 'reader-tab-close';
            close.textContent = '×';
            close.setAttribute('aria-label', `${toastText('reader.tab.close', null, 'Kapat')}: ${tab.title || tab.id}`);
            close.addEventListener('click', (e) => {
                e.stopPropagation();
                closeTab(tab.id);
            });
            wrap.append(main, close);
            strip.appendChild(wrap);
        }
    }

    async function closeTab(id) {
        const wasActive = String(currentBookId() ?? '') === String(id);
        const next = window.SharedOpenFlow?.neighborAfterClose?.(tabs, id) || null;
        tabs = window.SharedOpenFlow?.removeTab?.(tabs, id)
            || (tabs || []).filter((t) => String(t.id) !== String(id));
        saveTabs();
        if (!wasActive) {
            renderTabs();
            return;
        }
        if (next) await facade?.openBookById?.(next.id)?.catch?.(() => {});
        else facade?.showLibrary?.();
    }

    window.ReaderTabs = {
        init(nextFacade) { facade = nextFacade || null; },
        load: loadTabs,
        prune: pruneTabs,
        activate: activateTab,
        render: renderTabs,
        close: closeTab,
        getAll: () => [...tabs],
    };
})();
