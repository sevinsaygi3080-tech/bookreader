// Hızlı kitap geçişi paleti (Ctrl+K / Cmd+K): kitaplıkta alt-dize araması +
// Enter ile aç. Klavye-odaklı akış (kısayol paneli F1 ile aynı ruh) — grid'i
// taramaya gerek yok, klavyeden anında aç. Diyalog ask-text/shortcuts kalıbıyla
// (<dialog> + stopPropagation + showModal); kitaplar getLibrary().getAllBooks(),
// açma bookReaderApp.openBookById(id) (tek çağrı, temiz entegrasyon).
// Kapsam v1: yalnız kitaplar (eylem kayıt defteri yok — basitlik + tamamlanabilirlik).
window.BookSwitcher = (function () {
    'use strict';

    let isOpen = false;

    // Case-insensitive alt-dize eşleşmesi (başlık + yazar). v1: öngörülebilir,
    // test edilebilir; subsequence/fuzzy ileride eklenebilir.
    function matches(book, q) {
        if (!q) return true;
        const needle = q.toLowerCase();
        return String(book.title || '').toLowerCase().includes(needle)
            || String(book.author || '').toLowerCase().includes(needle);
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
            const q = input.value.trim();
            filtered = books.filter((b) => matches(b, q));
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