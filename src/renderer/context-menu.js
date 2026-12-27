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

    // Sağ tık: girdi (kes/kopyala/yapıştır), PDF vurgusu ve metin seçimi.
    // Kenar menüsü karartması tüm pencereyi kapladığında olayı alttaki ögeye aktarır.
    function bindContextMenus({ getCurrentFormat, getPdfViewer } = {}) {
        document.addEventListener('contextmenu', (e) => {
            const target = e.target;
            // Kenar menüsü karartması (backdrop) fixed + inset:0 ile tüm pencereyi kaplar:
            // sağ tık buraya gelince menü hiç açılmıyordu (vurgu/seçim hedefi arkada kalıyordu).
            // Davranış: dış tıklama kuralıyla aynı şekilde menüyü kapat, olayı alttaki gerçek
            // ögeye aktar; EPUB iframe'inde koordinatlar iframe'e çevrilerek iletilir.
            if (target?.classList?.contains?.('sidebar-wrapper')) {
                e.preventDefault();
                setSidebarOpen(false);
                const under = document.elementFromPoint(e.clientX, e.clientY);
                if (under && !under.classList.contains('sidebar-wrapper')) {
                    const opts = { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY };
                    if (under.tagName === 'IFRAME' && under.contentDocument) {
                        try {
                            const frameRect = under.getBoundingClientRect();
                            opts.clientX = e.clientX - Math.round(frameRect.left);
                            opts.clientY = e.clientY - Math.round(frameRect.top);
                            const inner = under.contentDocument.elementFromPoint(opts.clientX, opts.clientY);
                            (inner || under.contentDocument.documentElement).dispatchEvent(new MouseEvent('contextmenu', opts));
                        } catch (err) { /* iframe erişilemezse yoksay */ }
                    } else {
                        under.dispatchEvent(new MouseEvent('contextmenu', opts));
                    }
                }
                return;
            }
            const input = target?.closest?.('input, textarea');
            if (input && !input.disabled && !input.readOnly) {
                e.preventDefault();
                const hasSel = (input.selectionStart ?? 0) !== (input.selectionEnd ?? 0);
                const items = [];
                if (hasSel) {
                    items.push({ label: toastText('ctx.cut', null, 'Kes'), action: () => { input.focus(); document.execCommand('cut'); } });
                    items.push({ label: toastText('ctx.copy', null, 'Kopyala'), action: () => { input.focus(); document.execCommand('copy'); } });
                }
                items.push({
                    label: toastText('ctx.paste', null, (globalThis.I18n?.t?.('menu.paste') ?? 'Yapıştır')),
                    action: async () => {
                        input.focus();
                        if (document.execCommand('paste')) return;
                        try {
                            const text = await navigator.clipboard.readText();
                            input.setRangeText(text, input.selectionStart ?? 0, input.selectionEnd ?? 0, 'end');
                            input.dispatchEvent(new Event('input', { bubbles: true }));
                        } catch (err) {
                            window.showToast?.('error', toastText('ctx.pasteFailed', null, (globalThis.I18n?.t?.('menu.pasteFailed') ?? 'Yapıştırılamadı')));
                        }
                    },
                });
                window.showContextMenu?.(e.clientX, e.clientY, items, { trigger: input });
                return;
            }
            const hlSpan = target?.closest?.('.user-highlight');
            if (hlSpan && getCurrentFormat?.() === 'pdf' && hlSpan.dataset.group) {
                if (getPdfViewer?.()?.showHighlightMenuAt?.(hlSpan.dataset.group, e.clientX, e.clientY)) {
                    e.preventDefault();
                    return;
                }
            }
            const sel = window.getSelection?.();
            const text = sel?.toString?.() || '';
            if (!text.trim()) return;
            e.preventDefault();
            const items = [{
                label: toastText('ctx.copy', null, 'Kopyala'),
                action: () => {
                    if (window.electronAPI?.copyText) window.electronAPI.copyText(text);
                    else navigator.clipboard?.writeText?.(text)?.catch?.(() => {});
                },
            }];
            if (getCurrentFormat?.() === 'pdf' && target?.closest?.('#pdf-container')) {
                items.push({ label: toastText('ctx.highlight', null, 'Vurgula'), action: () => getPdfViewer?.()?.highlightSelection?.() });
            }
            window.showContextMenu?.(e.clientX, e.clientY, items, { trigger: target });
        });
    }

    window.bindContextMenus = bindContextMenus;
})();
