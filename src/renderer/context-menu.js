// Sağ tık bağlam menüsü: kitap kartları, metin seçimi ve girdiler ortak kullanır.
// items: [{ label, danger?, action }] | 'separator'. Klavye: Esc kapatır (odağı tetikleyene
// geri verir), ↑/↓ öğeler arası gezinir. script.js'ten ayrıldı (#7 ayrıştırma).
(function () {
    let activeContextMenu = null;

    function closeContextMenu() {
        if (!activeContextMenu) return;
        const { menu, cleanup, trigger } = activeContextMenu;
        activeContextMenu = null;
        menu.remove();
        cleanup?.();
        if (trigger?.isConnected) trigger.focus?.();
    }

    function showContextMenu(x, y, items, { trigger = null } = {}) {
        closeContextMenu();
        const menu = document.createElement('div');
        menu.className = 'context-menu';
        menu.setAttribute('role', 'menu');
        const buttons = [];
        for (const item of items) {
            if (item === 'separator') {
                const sep = document.createElement('div');
                sep.className = 'context-menu-separator';
                sep.setAttribute('role', 'separator');
                menu.appendChild(sep);
                continue;
            }
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'context-menu-item' + (item.danger ? ' danger' : '');
            btn.setAttribute('role', 'menuitem');
            btn.textContent = item.label;
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                closeContextMenu();
                item.action?.();
            });
            menu.appendChild(btn);
            buttons.push(btn);
        }
        if (!buttons.length) return null;
        document.body.appendChild(menu);
        const vw = window.innerWidth || document.documentElement.clientWidth;
        const vh = window.innerHeight || document.documentElement.clientHeight;
        const rect = menu.getBoundingClientRect();
        menu.style.left = `${Math.max(8, Math.min(x, vw - rect.width - 8))}px`;
        menu.style.top = `${Math.max(8, Math.min(y, vh - rect.height - 8))}px`;
        const onOutside = (e) => { if (!menu.contains(e.target)) closeContextMenu(); };
        const onKey = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                closeContextMenu();
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const idx = buttons.indexOf(document.activeElement);
                const next = e.key === 'ArrowDown'
                    ? buttons[(idx + 1) % buttons.length] || buttons[0]
                    : buttons[(idx - 1 + buttons.length) % buttons.length] || buttons[buttons.length - 1];
                next?.focus();
            }
        };
        document.addEventListener('pointerdown', onOutside, true);
        document.addEventListener('keydown', onKey, true);
        activeContextMenu = {
            menu,
            trigger,
            cleanup: () => {
                document.removeEventListener('pointerdown', onOutside, true);
                document.removeEventListener('keydown', onKey, true);
            },
        };
        buttons[0].focus();
        return menu;
    }

    window.showContextMenu = showContextMenu;
})();
