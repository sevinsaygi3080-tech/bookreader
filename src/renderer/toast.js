// Bildirim katmanı (toast): SharedNotify kuyruğu -> #toasts. Hata yolları ve
// güncelleme akışı buradan görünür. script.js'ten ayrıldı (#7 ayrıştırma);
// window.showToast ve window.toastText olarak dışa açılır.

(function () {
    const notifyQueue = window.SharedNotify?.createNotifier?.() || null;
    let notifyTimer = null;

    function toastText(key, vars, fallback) {
        let s = window.I18n?.t?.(key) || fallback || key;
        if (vars) {
            for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
        }
        return s;
    }
    window.toastText = toastText;

    function renderToasts() {
        const wrap = document.getElementById('toasts');
        if (!wrap || !notifyQueue) return;
        const items = notifyQueue.list();
        wrap.replaceChildren();
        for (const item of items) {
            const el = document.createElement('div');
            el.className = `toast toast-${item.level}`;
            el.dataset.id = String(item.id);
            el.setAttribute('role', 'status');
            const msg = document.createElement('span');
            msg.className = 'toast-message';
            msg.textContent = item.message;
            el.appendChild(msg);
            if (item.action?.label) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'toast-action';
                btn.textContent = item.action.label;
                btn.addEventListener('click', () => {
                    try { item.action.fn?.(); } finally { notifyQueue.dismiss(item.id); }
                });
                el.appendChild(btn);
            }
            const close = document.createElement('button');
            close.type = 'button';
            close.className = 'toast-close';
            close.setAttribute('aria-label', 'Kapat');
            close.textContent = '×';
            close.addEventListener('click', () => notifyQueue.dismiss(item.id));
            el.appendChild(close);
            wrap.appendChild(el);
        }
        if (notifyTimer) { clearTimeout(notifyTimer); notifyTimer = null; }
        const expiryTimes = items.filter(i => i.expiresAt).map(i => i.expiresAt);
        if (expiryTimes.length) {
            const delay = Math.max(50, Math.min(...expiryTimes) - Date.now());
            notifyTimer = setTimeout(renderToasts, delay);
        }
    }

    function showToast(level, message, opts = {}) {
        if (!notifyQueue || !message) return null;
        return notifyQueue.push({ level, message, action: opts.action || null, ttlMs: opts.ttlMs });
    }
    window.showToast = showToast;

    if (notifyQueue) notifyQueue.subscribe(renderToasts);
})();
