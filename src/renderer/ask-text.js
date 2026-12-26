// Uygulama içi metin sorma penceresi. Electron window.prompt()'u desteklemez.
// askText(mesaj, başlangıç) -> girilen metin; iptal/Escape ise null.
(function () {
    let open = false;
    function askText(message, initial = '') {
        if (open) return Promise.resolve(null);
        open = true;
        const t = (key, fallback) => window.I18n?.t?.(key) || fallback;
        const dialog = document.createElement('dialog');
        dialog.className = 'ask-text';
        const form = document.createElement('form');
        form.method = 'dialog';
        const label = document.createElement('label');
        label.textContent = message;
        const input = document.createElement('input');
        input.type = 'text';
        input.value = String(initial ?? '');
        label.appendChild(input);
        const row = document.createElement('div');
        row.className = 'ask-text-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'ask-text-cancel';
        cancel.textContent = t('dialog.cancel', 'İptal');
        const ok = document.createElement('button');
        ok.type = 'submit';
        ok.value = 'ok';
        ok.className = 'ask-text-ok';
        ok.textContent = t('dialog.ok', 'Tamam');
        row.append(cancel, ok);
        form.append(label, row);
        dialog.appendChild(form);
        // Yazarken okuyucu kısayolları (ok tuşları, +/-, Ctrl+P) tetiklenmesin.
        dialog.addEventListener('keydown', (e) => e.stopPropagation());
        cancel.addEventListener('click', () => dialog.close(''));
        document.body.appendChild(dialog);
        return new Promise((resolve) => {
            dialog.addEventListener('close', () => {
                open = false;
                dialog.remove();
                resolve(dialog.returnValue === 'ok' ? input.value : null);
            });
            dialog.showModal();
            input.select();
        });
    }
    window.askText = askText;
})();
