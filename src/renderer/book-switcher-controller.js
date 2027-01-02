// Hızlı kitap geçişi paleti (Ctrl+K / Cmd+K): kitaplıkta puanlı fuzzy arama
// (prefix > alt-dize > subsequence) + Enter ile aç. Klavye-odaklı akış (kısayol
// paneli F1 ile aynı ruh) — grid'i taramaya gerek yok, klavyeden anında aç.
// Diyalog ask-text/shortcuts kalıbıyla (<dialog> + stopPropagation + showModal);
// kitaplar getLibrary().getAllBooks(), açma bookReaderApp.openBookById(id) (tek
// çağrı, temiz entegrasyon). Eşleşmeler puana göre sıralanır (en iyi eşleşme üstte).
// Kapsam: yalnız kitaplar (eylem kayıt defteri yok — basitlik + tamamlanabilirlik).
window.BookSwitcher = (function () {
    'use strict';

    let isOpen = false;

    // Puanlı eşleşme (komut paleti geleneği): prefix > alt-dize > alt-dizi
    // (subsequence). case-insensitive; 0 = eşleşmez. Başlık yazardan ağır
    // basılır; en iyi eşleşme üstte (puana göre sırala).
    //   prefix (1000) > substring (600-konum) > subsequence (100) > yok (0).
    function scoreMatch(query, text) {
        const t = String(text || '').toLowerCase();
        if (!query) return 1;
        const idx = t.indexOf(query);
        if (idx === 0) return 1000;
        if (idx > 0) return 600 - idx;
        let ti = 0;
        for (let i = 0; i < query.length; i++) {
            const f = t.indexOf(query[i], ti);
            if (f === -1) return 0;
            ti = f + 1;
        }
        return 100;
    }

    function bookScore(book, q) {
        if (!q) return 1;
        return Math.max(scoreMatch(q, book.title), scoreMatch(q, book.author) * 0.9);
    }

    function show() {
        if (isOpen) return;
        isOpen = true;
        const t = (key) => window.I18n?.t?.(key) || key;
        const dialog = document.createElement('dialog');
        dialog.className = 'book-switcher';
        const titleId = 'book-switcher-title';
        dialog.setAttribute('aria-labelledby', titleId);

        const title = document.createElement('h2');
        title.id = titleId;
        title.className = 'book-switcher-title';
        title.textContent = t('bookSwitcher.title');
        dialog.appendChild(title);

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'book-switcher-input';
        input.placeholder = t('bookSwitcher.placeholder');
        input.setAttribute('aria-label', t('bookSwitcher.placeholder'));
        input.autocomplete = 'off';
        dialog.appendChild(input);

        const list = document.createElement('div');
        list.className = 'book-switcher-list';
        list.setAttribute('role', 'listbox');
        dialog.appendChild(list);

        const hint = document.createElement('div');
        hint.className = 'book-switcher-hint';
        hint.textContent = t('bookSwitcher.hint');
        dialog.appendChild(hint);

        let books = [];
        let selected = 0;
        let filtered = [];

        function render() {
            const q = input.value.trim().toLowerCase();
            filtered = books
                .map((b) => ({ b, score: bookScore(b, q) }))
                .filter((x) => x.score > 0)
                .sort((x, y) => y.score - x.score)
                .map((x) => x.b);
            if (selected >= filtered.length) selected = 0;
            list.textContent = '';
            if (!filtered.length) {
                const empty = document.createElement('div');
                empty.className = 'book-switcher-empty';
                empty.textContent = t('bookSwitcher.empty');
                list.appendChild(empty);
                return;
            }
            filtered.forEach((book, i) => {
                const item = document.createElement('div');
                item.className = 'book-switcher-item' + (i === selected ? ' selected' : '');
                item.setAttribute('role', 'option');
                item.setAttribute('aria-selected', i === selected ? 'true' : 'false');
                const name = document.createElement('span');
                name.className = 'book-switcher-item-title';
                name.textContent = book.title || t('bookSwitcher.untitled');
                item.appendChild(name);
                if (book.author) {
                    const author = document.createElement('span');
                    author.className = 'book-switcher-item-author';
                    author.textContent = book.author;
                    item.appendChild(author);
                }
                item.addEventListener('click', () => open(filtered[i]));
                item.addEventListener('mousemove', () => {
                    if (selected !== i) { selected = i; paint(); }
                });
                list.appendChild(item);
            });
        }

        function paint() {
            [...list.querySelectorAll('.book-switcher-item')].forEach((el, i) => {
                const on = i === selected;
                el.classList.toggle('selected', on);
                el.setAttribute('aria-selected', on ? 'true' : 'false');
                if (on) el.scrollIntoView?.({ block: 'nearest' });
            });
        }

        function move(delta) {
            if (!filtered.length) return;
            selected = (selected + delta + filtered.length) % filtered.length;
            paint();
        }

        function open(book) {
            if (!book) return;
            dialog.close();
            window.bookReaderApp?.openBookById?.(book.id);
        }

        input.addEventListener('input', () => { selected = 0; render(); });
        // Palet açıkken okuyucu/uygulama kısayolları tetiklenmesin (ask-text deseni);
        // ok tuşları + Enter yönetilir, Esc'i native <dialog> kapatır.
        dialog.addEventListener('keydown', (e) => {
            e.stopPropagation();
            if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
            else if (e.key === 'Enter') { e.preventDefault(); open(filtered[selected]); }
        });
        dialog.addEventListener('close', () => {
            isOpen = false;
            dialog.remove();
        });

        document.body.appendChild(dialog);
        dialog.showModal();
        input.focus();

        Promise.resolve()
            .then(() => window.bookReaderApp?.getLibrary?.()?.getAllBooks?.())
            .then((all) => { books = (all || []).filter((b) => b && !b.deleted); render(); })
            .catch(() => { books = []; render(); });
    }

    // Ctrl/Cmd+K: komut paleti geleneği; metin girişlerinde standart bir işlevi
    // yok, mevcut bağlama çakışmıyor. Shift/Alt ile tetiklenmez.
    document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'k' || e.key === 'K')) {
            e.preventDefault();
            show();
        }
    });

    return { show };
})();