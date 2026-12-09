// Bildirim kuyruğu: toast'ların saf durumu (DOM yok, zamanlayıcı yok).
// Renderer bunu #toasts katmanına çizer; süre dolumu list() çağrısında budanır.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedNotify = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const LEVELS = ['info', 'success', 'warning', 'error'];

    function createNotifier({ max = 4, defaultTtlMs = 6000 } = {}) {
        let nextId = 1;
        let clock = 0; // görülen en büyük zaman (emit budaması tutarlı saat kullansın)
        const items = [];
        const subs = new Set();

        function normalizeLevel(level) {
            return LEVELS.includes(level) ? level : 'info';
        }

        function prune(now) {
            if (now > clock) clock = now;
            for (let i = items.length - 1; i >= 0; i--) {
                if (items[i].expiresAt && items[i].expiresAt <= clock) items.splice(i, 1);
            }
        }

        function list(now = Date.now()) {
            prune(now);
            return items.map(item => ({ ...item }));
        }

        function emit() {
            const snapshot = list(clock);
            for (const fn of subs) {
                try { fn(snapshot); } catch (e) { void e; }
            }
        }

        function push({ level = 'info', message = '', action = null, ttlMs, now = Date.now() } = {}) {
            const text = String(message || '').trim();
            if (!text) return null;
            const lvl = normalizeLevel(level);
            const ttl = ttlMs === undefined ? defaultTtlMs : ttlMs;
            const expiresAt = ttl && ttl > 0 ? now + ttl : 0;
            const existing = items.find(item => item.level === lvl && item.message === text);
            if (existing) {
                existing.expiresAt = expiresAt;
                if (action) existing.action = action;
                emit();
                return existing.id;
            }
            const item = { id: nextId++, level: lvl, message: text, action, createdAt: now, expiresAt };
            items.push(item);
            while (items.length > max) items.shift();
            emit();
            return item.id;
        }

        function dismiss(id) {
            const i = items.findIndex(item => item.id === id);
            if (i === -1) return false;
            items.splice(i, 1);
            emit();
            return true;
        }

        function subscribe(fn) {
            if (typeof fn !== 'function') return () => {};
            subs.add(fn);
            return () => subs.delete(fn);
        }

        return { push, dismiss, list, subscribe };
    }

    return { createNotifier, LEVELS };
});
