// Kısayol yardım paneli (F1): USER_GUIDE "Kısayollar" bölümünü yansıtan gruplu
// liste. Diyalog ask-text kalıbıyla (<dialog> + stopPropagation + showModal);
// içerik i18n anahtarlarından (tr/en). Tuş sütunu evrensel semboller/anahtar
// adlarıdır (←, Enter, Esc, Space…) — i18n gerektirmez; açıklamalar çevrilir.
// Kapsam: tüm gruplar tek listede (bağlama duyarlı filtre yok — basitlik).
window.ShortcutsHelp = (function () {
    'use strict';

    // USER_GUIDE Kısayollar tablosunun aynası; satır açıklamaları i18n'de.
    const GROUPS = [
        {
            titleKey: 'shortcuts.group.library',
            rows: [
                { keys: '← → ↑ ↓', descKey: 'shortcuts.library.nav' },
                { keys: 'Home / End', descKey: 'shortcuts.library.homeEnd' },
                { keys: 'Enter / Space', descKey: 'shortcuts.library.open' },
                { keys: 'Ctrl/Cmd + K', descKey: 'shortcuts.library.switcher' },
            ],
        },
        {
            titleKey: 'shortcuts.group.reader',
            rows: [
                { keys: '← / PageUp', descKey: 'shortcuts.reader.prevPage' },
                { keys: '→ / Space / PageDown', descKey: 'shortcuts.reader.nextPage' },
                { keys: 'Home / End', descKey: 'shortcuts.reader.firstLast' },
                { keys: '+ / =', descKey: 'shortcuts.reader.zoomIn' },
                { keys: '- / _', descKey: 'shortcuts.reader.zoomOut' },
                { keys: '0', descKey: 'shortcuts.reader.zoomReset' },
                { keys: 'w / W', descKey: 'shortcuts.reader.fitWidth' },
                { keys: 'f / F', descKey: 'shortcuts.reader.fitPage' },
                { keys: 'r', descKey: 'shortcuts.reader.rotateRight' },
                { keys: 'R', descKey: 'shortcuts.reader.rotateLeft' },
                { keys: 'Enter', descKey: 'shortcuts.reader.searchApply' },
                { keys: '↑ / ↓', descKey: 'shortcuts.reader.searchNav' },
                { keys: 'Esc', descKey: 'shortcuts.reader.searchClose' },
                { keys: 'Alt + ↓ / ↑', descKey: 'shortcuts.reader.noteNav' },
                { keys: 'Ctrl/Cmd + Z', descKey: 'shortcuts.reader.undo' },
                { keys: 'Ctrl/Cmd + P', descKey: 'shortcuts.reader.print' },
                { keys: 'Ctrl/Cmd + H', descKey: 'shortcuts.reader.fullscreen' },
            ],
        },
    ];

    let isOpen = false;

    function show() {
        if (isOpen) return;
        isOpen = true;
        const t = (key) => window.I18n?.t?.(key) || key;
        const dialog = document.createElement('dialog');
        dialog.className = 'shortcuts-help';
        const titleId = 'shortcuts-help-title';
        dialog.setAttribute('aria-labelledby', titleId);

        const title = document.createElement('h2');
        title.id = titleId;
        title.textContent = t('shortcuts.title');
        dialog.appendChild(title);

        for (const group of GROUPS) {
            const heading = document.createElement('h3');
            heading.textContent = t(group.titleKey);
            dialog.appendChild(heading);
            const list = document.createElement('div');
            list.className = 'shortcuts-list';
            for (const row of group.rows) {
                const item = document.createElement('div');
                item.className = 'shortcuts-row';
                const keys = document.createElement('span');
                keys.className = 'shortcuts-keys';
                keys.textContent = row.keys;
                const desc = document.createElement('span');
                desc.className = 'shortcuts-desc';
                desc.textContent = t(row.descKey);
                item.append(keys, desc);
                list.appendChild(item);
            }
            dialog.appendChild(list);
        }

        const actions = document.createElement('div');
        actions.className = 'shortcuts-actions';
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'shortcuts-close';
        close.textContent = t('shortcuts.close');
        close.addEventListener('click', () => dialog.close());
        actions.appendChild(close);
        dialog.appendChild(actions);

        // Yazarken/okurken kısayollar tetiklenmesin (ask-text ile aynı desen).
        dialog.addEventListener('keydown', (e) => e.stopPropagation());
        document.body.appendChild(dialog);
        dialog.showModal();
        close.focus();
        dialog.addEventListener('close', () => {
            isOpen = false;
            dialog.remove();
        });
    }

    // F1: klasik yardım tuşu; metin girişleriyle çakışmaz, mevcut bağlama yok.
    // Ask-text açıkken onun stopPropagation'u bu dinleyiciye ulaşmayı keser.
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'F1' || e.altKey || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        show();
    });

    return { show };
})();