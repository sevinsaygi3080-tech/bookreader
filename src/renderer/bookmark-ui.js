// Yer imi UI: düğme/focus düğmesi durumu ve TOC listesi çizimi.
// app.js'teki BookReaderApp yer-imi metotları buraya taşındı (davranış aynı).
(function () {
    function updateBookmarkButton({ bookmarked }) {
        const btn = document.getElementById('bookmark-toggle-btn');
        if (!btn) return;
        const icon = btn.querySelector('.icon');
        if (icon) icon.textContent = bookmarked ? 'bookmark' : 'bookmark_border';
        btn.classList.toggle('active', bookmarked);
        btn.setAttribute('aria-pressed', String(bookmarked));
        // Odak modu yer imi düğmesi aynı durumu yansıtır.
        const focusBtn = document.getElementById('focus-bookmark-btn');
        if (focusBtn) {
            const focusIcon = focusBtn.querySelector('.icon, i');
            if (focusIcon) focusIcon.textContent = bookmarked ? 'bookmark' : 'bookmark_border';
            focusBtn.classList.toggle('active', bookmarked);
            focusBtn.setAttribute('aria-pressed', String(bookmarked));
        }
    }

    function renderBookmarks(list, { t, onGoTo, onRemove } = {}) {
        const container = document.querySelector('.bookmarks-list');
        if (!container) return;
        const tr = (key, vars) => {
            let s = window.I18n?.t?.(key) || key;
            if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
            return s;
        };
        const text = typeof t === 'function' ? t : tr;
        container.replaceChildren();
        if (!list.length) {
            const empty = document.createElement('div');
            empty.className = 'bookmark-empty';
            empty.setAttribute('role', 'listitem');
            empty.textContent = text('bookmarks.empty');
            container.appendChild(empty);
            return;
        }
        const frag = document.createDocumentFragment();
        for (const bm of list) {
            const item = document.createElement('div');
            item.className = 'bookmark-item';
            item.setAttribute('role', 'listitem');

            const label = document.createElement('button');
            label.type = 'button';
            label.className = 'bookmark-label link-button';
            const posText = bm.page ? text('bookmarks.page', { page: bm.page }) : text('bookmarks.chapter');
            label.textContent = bm.label ? `${bm.label} — ${posText}` : posText;
            label.title = bm.createdAt ? new Date(bm.createdAt).toLocaleString() : '';
            label.addEventListener('click', () => onGoTo?.(bm));
            item.appendChild(label);

            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'bookmark-delete link-button danger';
            del.textContent = '✕';
            del.setAttribute('aria-label', text('bookmarks.delete'));
            del.title = text('bookmarks.delete');
            del.addEventListener('click', (e) => {
                e.stopPropagation();
                onRemove?.(bm);
            });
            item.appendChild(del);
            frag.appendChild(item);
        }
        container.appendChild(frag);
    }

    window.BookmarkUI = { updateBookmarkButton, renderBookmarks };
})();
