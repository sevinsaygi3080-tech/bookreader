// OPDS katalog tarayıcısı: kitaplık ekranında modal olarak açılır.
// Ağ erişimi main süreçteki 'opds-fetch' IPC'si ile yapılır (renderer CSP'si korunur).
// Akış: katalog listesi -> feed'e göz at (breadcrumb) -> kitap indir -> kitaplığa ekle.
(function () {
    'use strict';

    const STORAGE_KEY = 'opds-catalogs';
    const O = () => window.SharedOpds;

    let modal = null;
    let stack = [];      // [{ url, title }] — geri gezinme için
    let catalogs = [];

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
        const s = modal?.querySelector('.opds-status');
        if (s) s.textContent = text || '';
    }

    // ---------- modal iskelet ----------
    function buildModal() {
        modal = el('div', 'opds-modal');
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-label', t('opds.title'));
        const panel = el('div', 'opds-panel');
        panel.innerHTML = `
            <div class="opds-header">
                <h2 class="opds-title"></h2>
                <button type="button" class="opds-close link-button" aria-label="${t('opds.close')}">✕</button>
            </div>
            <div class="opds-catalogs">
                <div class="opds-section-label"></div>
                <div class="opds-add-row">
                    <input type="url" class="opds-url-input" autocomplete="off" spellcheck="false">
                    <button type="button" class="library-add-btn opds-add-btn"></button>
                </div>
                <div class="opds-catalog-list" role="list"></div>
            </div>
            <div class="opds-feed hidden">
                <div class="opds-breadcrumb">
                    <button type="button" class="link-button opds-back-btn"></button>
                    <span class="opds-feed-title"></span>
                </div>
                <div class="opds-entries" role="list" aria-live="polite"></div>
            </div>
            <div class="opds-status" role="status" aria-live="polite"></div>
        `;
        panel.querySelector('.opds-title').textContent = t('opds.title');
        panel.querySelector('.opds-section-label').textContent = t('opds.catalogs');
        const input = panel.querySelector('.opds-url-input');
        input.placeholder = t('opds.addPlaceholder');
        input.setAttribute('aria-label', t('opds.addPlaceholder'));
        panel.querySelector('.opds-add-btn').textContent = t('opds.add');
        panel.querySelector('.opds-back-btn').textContent = `← ${t('opds.back')}`;

        panel.querySelector('.opds-close').addEventListener('click', closeModal);
        modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
        panel.querySelector('.opds-add-btn').addEventListener('click', addCatalogFromInput);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') addCatalogFromInput(); });
        panel.querySelector('.opds-back-btn').addEventListener('click', goBack);
        modal.appendChild(panel);
        document.body.appendChild(modal);
        return panel;
    }

    function addCatalogFromInput() {
        const input = modal.querySelector('.opds-url-input');
        const url = input.value.trim();
        const res = O().addCatalog(catalogs, '', url);
        if (!res.added) { setStatus(t(res.error === 'Bu katalog zaten kayıtlı' ? 'opds.alreadyAdded' : 'opds.invalidUrl')); return; }
        saveCatalogs(res.list);
        input.value = '';
        setStatus('');
        renderCatalogList();
        window.diagAction?.('opds-catalog-add', { url: res.catalog.url });
    }

    function renderCatalogList() {
        const listEl = modal.querySelector('.opds-catalog-list');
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
        stack = [];
        modal.querySelector('.opds-feed').classList.add('hidden');
        modal.querySelector('.opds-catalogs').classList.remove('hidden');
        renderCatalogList();
        setStatus('');
    }

    async function loadFeed(url, isBack = false) {
        const feedBox = modal.querySelector('.opds-feed');
        const catBox = modal.querySelector('.opds-catalogs');
        catBox.classList.add('hidden');
        feedBox.classList.remove('hidden');
        const titleEl = modal.querySelector('.opds-feed-title');
        const entriesEl = modal.querySelector('.opds-entries');
        entriesEl.replaceChildren();
        titleEl.textContent = stack[stack.length - 1]?.title || url;
        setStatus(t('opds.loading'));
        let res;
        try {
            res = await window.electronAPI?.opdsFetch({ url, responseType: 'text' });
        } catch (e) {
            setStatus(`${t('opds.error')}: ${e?.message || e}`);
            return;
        }
        if (!res?.success) {
            setStatus(`${t('opds.error')}: ${res?.error || 'bilinmeyen hata'}`);
            return;
        }
        let feed;
        try {
            feed = O().parseFeed(res.text, res.finalUrl || url);
        } catch (e) {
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
        const kind = O().entryKind(entry);
        const row = el('div', `opds-entry opds-entry-${kind}`);
        row.setAttribute('role', 'listitem');
        const main = el('button', 'opds-entry-main link-button');
        const title = el('span', 'opds-entry-title', entry.title);
        main.appendChild(title);
        if (entry.authors?.length) main.appendChild(el('span', 'opds-entry-author', entry.authors.join(', ')));
        if (entry.summary) main.appendChild(el('span', 'opds-entry-summary', entry.summary.slice(0, 120)));

        if (kind === 'feed') {
            const link = O().feedLink(entry);
            main.addEventListener('click', () => link && browse(link.href, entry.title));
            row.appendChild(main);
        } else if (kind === 'book') {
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
        const link = O().acquisitionLink(entry);
        if (!link) { setStatus(t('opds.error')); return; }
        let format = O().formatFromLink(link);
        if (!format) {
            const href = String(link.href || '').toLowerCase().split('?')[0];
            if (href.endsWith('.epub')) format = 'epub';
            else if (href.endsWith('.pdf')) format = 'pdf';
        }
        if (!format) { setStatus(t('opds.unsupportedFormat')); return; }
        const fileName = O().fileNameFromUrl(link.href, entry.title.replace(/\s+/g, '-').slice(0, 40) || 'kitap');
        setStatus(`${t('opds.downloading')} ${entry.title}`);
        let res;
        try {
            res = await window.electronAPI?.opdsFetch({ url: link.href, responseType: 'arraybuffer' });
        } catch (e) {
            setStatus(`${t('opds.error')}: ${e?.message || e}`);
            return;
        }
        if (!res?.success || !res.buffer) {
            setStatus(`${t('opds.error')}: ${res?.error || 'bilinmeyen hata'}`);
            return;
        }
        try {
            await window.bookReaderApp?.loadBookFromBuffer(res.buffer, fileName, format);
            setStatus(t('opds.added'));
            window.diagAction?.('opds-download', { title: entry.title, bytes: res.bytes, format });
        } catch (e) {
            setStatus(`${t('opds.error')}: ${e?.message || e}`);
        }
    }

    function openModal() {
        if (!modal) buildModal();
        catalogs = loadCatalogs();
        showCatalogs();
        modal.classList.remove('hidden');
        modal.querySelector('.opds-url-input')?.focus();
    }

    function closeModal() {
        if (modal) modal.classList.add('hidden');
        stack = [];
        setStatus('');
    }

    window.OpdsBrowser = {
        init() {
            document.addEventListener('click', (e) => {
                if (e.target.closest?.('#opds-open-btn')) openModal();
            });
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && modal && !modal.classList.contains('hidden')) closeModal();
            });
        },
        open: openModal,
    };

    document.addEventListener('DOMContentLoaded', () => window.OpdsBrowser.init());
})();
