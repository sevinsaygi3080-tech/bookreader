// OPDS katalog tarayıcısı: kitaplık ekranında modal olarak açılır.
// Ağ erişimi main süreçteki 'opds-fetch' IPC'si ile yapılır (renderer CSP'si korunur).
// Akış: katalog listesi -> feed'e göz at (breadcrumb) -> kitap indir -> kitaplığa ekle.
(function () {
    'use strict';

    const STORAGE_KEY = 'opds-catalogs';
    const O = () => window.SharedOpds;

    let modal = null;
    let els = null;        // modal içindeki elemanlara doğrudan referanslar (querySelector yok — vm testleri için)
    let stack = [];      // [{ url, title }] — geri gezinme için
    let catalogs = [];
    let returnFocusTo = null; // modalı açan öğe; kapanışta odak ona döner
    let feedLoadToken = 0; // ardışık feed yüklemelerinde eski yanıt yeniyi ezmesin
    // Oturum parolaları yalnızca bellekte tutulur (origin -> {username,password}); diske yazılmaz.
    const sessionCredentials = new Map();

    function originKey(url) {
        try { return new URL(String(url || '')).origin; } catch (_) { return ''; }
    }

    async function fetchWithAuth(args) {
        const creds = sessionCredentials.get(originKey(args.url));
        const payload = creds ? { ...args, username: creds.username, password: creds.password } : args;
        return window.electronAPI?.opdsFetch(payload);
    }

    function t(key, vars) {
        let s = window.I18n?.t?.(key) || key;
        if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
        return s;
    }

    function loadCatalogs() {
        try { return O().parseCatalogs(localStorage.getItem(STORAGE_KEY)); } catch (e) { return []; }
    }

    function saveCatalogs(list) {
        catalogs = list;
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); } catch (e) {}
    }

    function el(tag, className, text) {
        const e = document.createElement(tag);
        if (className) e.className = className;
        if (text !== undefined) e.textContent = text;
        return e;
    }

    function setStatus(text) {
        if (els) els.status.textContent = text || '';
    }

    // ---------- modal iskelet ----------
    // NOT: iskelet innerHTML şablonuyla değil, createElement ile kuruluyor; böylece
    // test/opds-flow.test.js içinde querySelector motoru olmayan sahte DOM ile de koşturulabilir.
    function buildModal() {
        modal = el('div', 'opds-modal');
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-label', t('opds.title'));
        const panel = el('div', 'opds-panel');

        const header = el('div', 'opds-header');
        const title = el('h2', 'opds-title', t('opds.title'));
        const closeBtn = el('button', 'opds-close link-button', '✕');
        closeBtn.type = 'button';
        closeBtn.setAttribute('aria-label', t('opds.close'));
        header.appendChild(title);
        header.appendChild(closeBtn);

        const catBox = el('div', 'opds-catalogs');
        const sectionLabel = el('div', 'opds-section-label', t('opds.catalogs'));
        const addRow = el('div', 'opds-add-row');
        const input = el('input', 'opds-url-input');
        input.type = 'url';
        input.autocomplete = 'off';
        input.spellcheck = false;
        input.placeholder = t('opds.addPlaceholder');
        input.setAttribute('aria-label', t('opds.addPlaceholder'));
        const userInput = el('input', 'opds-user-input');
        userInput.type = 'text';
        userInput.autocomplete = 'username';
        userInput.spellcheck = false;
        userInput.placeholder = t('opds.usernamePlaceholder');
        userInput.setAttribute('aria-label', t('opds.usernamePlaceholder'));
        const passInput = el('input', 'opds-password-input');
        passInput.type = 'password';
        passInput.autocomplete = 'current-password';
        passInput.placeholder = t('opds.passwordPlaceholder');
        passInput.setAttribute('aria-label', t('opds.passwordPlaceholder'));
        const addBtn = el('button', 'library-add-btn opds-add-btn', t('opds.add'));
        addBtn.type = 'button';
        addRow.appendChild(input);
        addRow.appendChild(userInput);
        addRow.appendChild(passInput);
        addRow.appendChild(addBtn);
        const catalogList = el('div', 'opds-catalog-list');
        catalogList.setAttribute('role', 'list');
        catBox.appendChild(sectionLabel);
        catBox.appendChild(addRow);
        catBox.appendChild(catalogList);

        const feedBox = el('div', 'opds-feed hidden');
        const breadcrumb = el('div', 'opds-breadcrumb');
        const backBtn = el('button', 'link-button opds-back-btn', `← ${t('opds.back')}`);
        backBtn.type = 'button';
        const feedTitle = el('span', 'opds-feed-title');
        breadcrumb.appendChild(backBtn);
        breadcrumb.appendChild(feedTitle);
        const entries = el('div', 'opds-entries');
        entries.setAttribute('role', 'list');
        entries.setAttribute('aria-live', 'polite');
        feedBox.appendChild(breadcrumb);
        feedBox.appendChild(entries);

        const status = el('div', 'opds-status');
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');

        panel.appendChild(header);
        panel.appendChild(catBox);
        panel.appendChild(feedBox);
        panel.appendChild(status);
        modal.appendChild(panel);
        document.body.appendChild(modal);

        els = { panel, title, closeBtn, catBox, sectionLabel, addRow, input, userInput, passInput, addBtn, catalogList, feedBox, backBtn, feedTitle, entries, status };

        closeBtn.addEventListener('click', closeModal);
        modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
        addBtn.addEventListener('click', addCatalogFromInput);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') addCatalogFromInput(); });
        userInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') addCatalogFromInput(); });
        passInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') addCatalogFromInput(); });
        backBtn.addEventListener('click', goBack);
        return panel;
    }

    function addCatalogFromInput() {
        const input = els.input;
        const url = input.value.trim();
        const username = (els.userInput?.value || '').trim();
        const password = els.passInput?.value || '';
        const origin = originKey(url);
        if (password && username && origin) {
            sessionCredentials.set(origin, { username, password });
        }
        if (els.passInput) els.passInput.value = '';
        const res = O().addCatalog(catalogs, '', url, username);
        if (!res.added) { setStatus(t(res.error === 'Bu katalog zaten kayıtlı' ? 'opds.alreadyAdded' : 'opds.invalidUrl')); return; }
        saveCatalogs(res.list);
        input.value = '';
        if (els.userInput) els.userInput.value = '';
        setStatus('');
        renderCatalogList();
        window.diagAction?.('opds-catalog-add', { url: res.catalog.url });
    }

    function renderCatalogList() {
        const listEl = els.catalogList;
        listEl.replaceChildren();
        if (!catalogs.length) {
            listEl.appendChild(el('div', 'opds-empty', t('opds.empty')));
            return;
        }
        for (const c of catalogs) {
            const row = el('div', 'opds-catalog-row');
            row.setAttribute('role', 'listitem');
            const name = el('button', 'opds-catalog-name link-button', `${c.name}`);
            name.title = c.url;
            name.addEventListener('click', () => browse(c.url, c.name));
            const rm = el('button', 'opds-catalog-remove link-button danger', '✕');
            rm.setAttribute('aria-label', t('opds.remove'));
            rm.title = t('opds.remove');
            rm.addEventListener('click', () => {
                saveCatalogs(O().removeCatalog(catalogs, c.url));
                renderCatalogList();
                window.diagAction?.('opds-catalog-remove', { url: c.url });
            });
            row.appendChild(name);
            row.appendChild(rm);
            listEl.appendChild(row);
        }
    }

    // ---------- feed gezinme ----------
    function browse(url, title) {
        stack.push({ url, title });
        loadFeed(url);
    }

    function goBack() {
        stack.pop();
        const prev = stack[stack.length - 1];
        if (prev) loadFeed(prev.url, true);
        else showCatalogs();
    }

    function showCatalogs() {
        feedLoadToken++; // bekleyen feed yanıtı katalog listesine yazılmasın
        stack = [];
        els.feedBox.classList.add('hidden');
        els.catBox.classList.remove('hidden');
        renderCatalogList();
        setStatus('');
    }

    async function loadFeed(url, isBack = false) {
        const loadToken = ++feedLoadToken;
        const isCurrent = () => loadToken === feedLoadToken;
        const feedBox = els.feedBox;
        const catBox = els.catBox;
        catBox.classList.add('hidden');
        feedBox.classList.remove('hidden');
        const titleEl = els.feedTitle;
        const entriesEl = els.entries;
        entriesEl.replaceChildren();
        titleEl.textContent = stack[stack.length - 1]?.title || url;
        setStatus(t('opds.loading'));
        let res;
        try {
            res = await fetchWithAuth({ url, responseType: 'text' });
        } catch (e) {
            if (!isCurrent()) return;
            setStatus(`${t('opds.error')}: ${e?.message || e}`);
            return;
        }
        if (!isCurrent()) return;
        if (!res?.success) {
            setStatus(`${t('opds.error')}: ${res?.error || 'bilinmeyen hata'}`);
            return;
        }
        let feed;
        try {
            feed = O().parseFeed(res.text, res.finalUrl || url);
        } catch (e) {
            if (!isCurrent()) return;
            setStatus(`${t('opds.error')}: ${e.message}`);
            return;
        }
        titleEl.textContent = feed.title || titleEl.textContent;
        setStatus('');
        if (!feed.entries.length) {
            entriesEl.appendChild(el('div', 'opds-empty', t('opds.noEntries')));
            return;
        }
        for (const entry of feed.entries) {
            entriesEl.appendChild(renderEntry(entry));
        }
        window.diagAction?.('opds-feed', { url, entries: feed.entries.length });
    }

    function renderEntry(entry) {
        const next = O().nextAction(entry);
        const row = el('div', `opds-entry opds-entry-${next.action === 'browse' ? 'feed' : next.action === 'download' ? 'book' : 'other'}`);
        row.setAttribute('role', 'listitem');
        const main = el('button', 'opds-entry-main link-button');
        const title = el('span', 'opds-entry-title', entry.title);
        main.appendChild(title);
        if (entry.authors?.length) main.appendChild(el('span', 'opds-entry-author', entry.authors.join(', ')));
        if (entry.summary) main.appendChild(el('span', 'opds-entry-summary', entry.summary.slice(0, 120)));

        if (next.action === 'browse') {
            main.addEventListener('click', () => browse(next.url, entry.title));
            row.appendChild(main);
        } else if (next.action === 'download') {
            row.appendChild(main);
            main.addEventListener('click', () => downloadEntry(entry));
            const btn = el('button', 'library-add-btn opds-download-btn', t('opds.download'));
            btn.addEventListener('click', () => downloadEntry(entry));
            row.appendChild(btn);
        } else {
            main.disabled = true;
            row.appendChild(main);
        }
        return row;
    }

    async function downloadEntry(entry) {
        const next = O().nextAction(entry);
        if (next.action !== 'download') { setStatus(t('opds.unsupportedFormat')); return; }
        const { url, format, fileName } = next;
        setStatus(`${t('opds.downloading')} ${entry.title}`);
        let res;
        try {
            res = await fetchWithAuth({ url, responseType: 'arraybuffer' });
        } catch (e) {
            setStatus(`${t('opds.error')}: ${e?.message || e}`);
            return;
        }
        if (!res?.success || !res.buffer) {
            setStatus(`${t('opds.error')}: ${res?.error || 'bilinmeyen hata'}`);
            return;
        }
        const ct = String(res.contentType || '').toLowerCase();
        if (ct.includes('text/html') || ct.includes('application/xhtml+xml')) {
            setStatus(`${t('opds.error')}: ${t('lib.url.notBook') || 'HTML yanıtı'}`);
            return;
        }
        try {
            let sniffed = '';
            try {
                const magic = Array.from(new Uint8Array(res.buffer.slice(0, 4))).map(b => b.toString(16).padStart(2, '0')).join('');
                if (magic.startsWith('25504446')) sniffed = 'pdf';
                else if (magic.startsWith('504b')) sniffed = 'epub';
            } catch {}
            const actualFormat = sniffed || format;
            const betterName = O().fileNameFromUrl
                ? O().fileNameFromUrl(res.finalUrl || url, entry.title || 'kitap', {
                    contentType: res.contentType,
                    contentDisposition: res.contentDisposition,
                    format: actualFormat,
                })
                : fileName;
            await window.bookReaderApp?.loadBookFromBuffer(res.buffer, betterName, actualFormat);
            setStatus(t('opds.added'));
            window.diagAction?.('opds-download', { title: entry.title, bytes: res.bytes, format });
        } catch (e) {
            setStatus(`${t('opds.error')}: ${e?.message || e}`);
        }
    }

    // ---------- odak tuzağı (aria-modal'ın klavye karşılığı) ----------
    function containsNode(root, node) {
        for (let n = node; n; n = n.parentNode) if (n === root) return true;
        return false;
    }

    function isVisibleInModal(node) {
        for (let n = node; n; n = n.parentNode) {
            if (n.classList?.contains('hidden')) return false;
            if (n === modal) break;
        }
        return true;
    }

    // querySelectorAll yerine ağaç gezintisi: sahte DOM'da da aynı sonuç verir.
    function focusableElements() {
        if (!els?.panel) return [];
        const out = [];
        const walk = (node) => {
            for (const child of node.children || []) {
                const tag = child.tagName || '';
                const href = tag === 'A' ? child.getAttribute?.('href') : null;
                const tabbable = (typeof child.tabIndex === 'number' && child.tabIndex >= 0)
                    || tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA'
                    || (tag === 'A' && href);
                if (tabbable && !child.disabled && isVisibleInModal(child)) out.push(child);
                walk(child);
            }
        };
        walk(els.panel);
        return out;
    }

    function trapTab(e) {
        const list = focusableElements();
        if (!list.length) { e.preventDefault?.(); return; }
        const idx = list.indexOf(document.activeElement);
        if (e.shiftKey) {
            if (idx <= 0) { e.preventDefault?.(); list[list.length - 1].focus?.(); }
        } else if (idx === -1 || idx === list.length - 1) {
            e.preventDefault?.(); list[0].focus?.();
        }
    }

    function openModal() {
        if (!modal) buildModal();
        const active = document.activeElement;
        if (active && active !== document.body && !containsNode(modal, active)) returnFocusTo = active;
        catalogs = loadCatalogs();
        showCatalogs();
        modal.classList.remove('hidden');
        els?.input?.focus();
    }

    function closeModal() {
        if (modal) modal.classList.add('hidden');
        stack = [];
        setStatus('');
        const back = returnFocusTo;
        returnFocusTo = null;
        if (back && typeof back.focus === 'function') { try { back.focus(); } catch (err) {} }
    }

    window.OpdsBrowser = {
        init() {
            document.addEventListener('click', (e) => {
                if (e.target.closest?.('#opds-open-btn')) openModal();
            });
            document.addEventListener('keydown', (e) => {
                const isOpen = modal && !modal.classList.contains('hidden');
                if (e.key === 'Escape' && isOpen) closeModal();
                else if (e.key === 'Tab' && isOpen) trapTab(e);
            });
        },
        open: openModal,
    };

    document.addEventListener('DOMContentLoaded', () => window.OpdsBrowser.init());
})();
