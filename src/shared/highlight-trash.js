// Silinen vurguların kalıcı çöpü: 12 saniyelik "Geri al" penceresi kaçırılsa da kayıt
// localStorage'da kalır. PDF ve EPUB kayıtları ayrı anahtarlarda tutulur; kitap başına
// en yeni MAX_ENTRIES silme saklanır. Bozuk çöp verisi boş liste sayılır (ana kayda dokunmaz).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedHighlightTrash = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    'use strict';

    const MAX_ENTRIES = 50;
    const KINDS = ['pdf', 'epub'];

    function storageKey(bookKey, kind) {
        return `highlight-trash-${kind}-${String(bookKey || '')}`;
    }

    // Depo iki biçimde gelir: renderer Storage'ı (get/set/remove) ve localStorage (getItem/...).
    function readRaw(storage, key) {
        try {
            return typeof storage?.getItem === 'function' ? storage.getItem(key) : storage?.get?.(key, null) ?? null;
        } catch (_) {
            return null;
        }
    }

    function writeRaw(storage, key, value) {
        try {
            if (typeof storage?.setItem === 'function') storage.setItem(key, value);
            else storage?.set?.(key, value);
            return true;
        } catch (_) {
            return false;
        }
    }

    function removeRaw(storage, key) {
        try {
            if (typeof storage?.removeItem === 'function') storage.removeItem(key);
            else storage?.remove?.(key);
            return true;
        } catch (_) {
            return false;
        }
    }

    // Kayıt biçimi: [{ id, text, items: [...] }] — en yeni başta.
    function normalize(parsed) {
        if (!Array.isArray(parsed)) return [];
        return parsed
            .filter((entry) => entry && typeof entry.id === 'string' && entry.id && Array.isArray(entry.items) && entry.items.length)
            .slice(0, MAX_ENTRIES);
    }

    function load(storage, bookKey, kind) {
        const raw = readRaw(storage, storageKey(bookKey, kind));
        if (!raw) return [];
        try {
            return normalize(JSON.parse(raw));
        } catch (_) {
            return [];
        }
    }

    function save(storage, bookKey, kind, list) {
        const safe = normalize(list);
        if (!safe.length) return removeRaw(storage, storageKey(bookKey, kind));
        return writeRaw(storage, storageKey(bookKey, kind), JSON.stringify(safe));
    }

    // Silinen kayıtları çöpe ekler; dönen kayıt geri yükleme ve "Geri al" için kimlik taşır.
    function add(storage, bookKey, kind, items) {
        const list = Array.isArray(items) ? items.filter((item) => item && typeof item === 'object') : [];
        if (!list.length) return null;
        const entry = {
            id: `trash-${Date.now()}-${String(Math.random()).slice(2, 8)}`,
            text: (list.length === 1 ? String(list[0].text || '') : `${list.length} vurgu`).slice(0, 200),
            items: list,
        };
        return save(storage, bookKey, kind, [entry, ...load(storage, bookKey, kind)]) ? entry : null;
    }

    // Çöpten tek kaydı alır ve döndürür; depoda kalmaz.
    function removeEntry(storage, bookKey, kind, id) {
        const entries = load(storage, bookKey, kind);
        const entry = entries.find((item) => item.id === id) || null;
        if (!entry) return { ok: false, entry: null };
        const ok = save(storage, bookKey, kind, entries.filter((item) => item.id !== id));
        return { ok, entry };
    }

    function clear(storage, bookKey, kind) {
        const entries = load(storage, bookKey, kind);
        removeRaw(storage, storageKey(bookKey, kind));
        return entries.length;
    }

    // Kitap silinince iki tür çöp anahtarını da temizler.
    function purgeBook(storage, bookKey) {
        let removed = 0;
        for (const kind of KINDS) {
            const key = storageKey(bookKey, kind);
            if (readRaw(storage, key)) removed++;
            removeRaw(storage, key);
        }
        return removed;
    }

    function labels(t) {
        const tr = typeof t === 'function' ? t : () => '';
        return {
            title: tr('notes.trash.title') || 'Silinenler',
            clear: tr('notes.trash.clear') || 'Çöpü boşalt',
            restore: tr('notes.trash.restore') || 'Geri yükle',
        };
    }

    // Notlar panelinin altına çöp bölümünü çizer; çöp boşsa hiçbir şey eklemez.
    function renderInto({ document: doc = null, container = null, entries = [], labels: text = {}, onRestore = null, onClear = null } = {}) {
        if (!doc || !container || !Array.isArray(entries) || !entries.length) return;
        const box = doc.createElement('div');
        box.className = 'notes-trash';

        const head = doc.createElement('div');
        head.className = 'notes-trash-head';
        const title = doc.createElement('span');
        title.textContent = `${text.title || 'Silinenler'} (${entries.length})`;
        head.appendChild(title);
        if (typeof onClear === 'function') {
            const clearButton = doc.createElement('button');
            clearButton.type = 'button';
            clearButton.className = 'link-button';
            clearButton.textContent = text.clear || 'Çöpü boşalt';
            clearButton.addEventListener('click', () => onClear());
            head.appendChild(clearButton);
        }
        box.appendChild(head);

        for (const entry of entries) {
            const row = doc.createElement('div');
            row.className = 'note-item trash-item';
            const label = doc.createElement('span');
            label.className = 'note-trash-text';
            label.textContent = String(entry.text || '').slice(0, 80);
            row.appendChild(label);
            const button = doc.createElement('button');
            button.type = 'button';
            button.className = 'link-button';
            button.textContent = text.restore || 'Geri yükle';
            button.setAttribute('aria-label', `${text.restore || 'Geri yükle'}: ${label.textContent}`);
            button.addEventListener('click', () => {
                if (typeof onRestore === 'function') onRestore(entry.id);
            });
            row.appendChild(button);
            box.appendChild(row);
        }
        container.appendChild(box);
    }

    return { MAX_ENTRIES, storageKey, load, add, removeEntry, clear, purgeBook, labels, renderInto };
});
