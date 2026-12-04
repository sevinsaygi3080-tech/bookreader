// Basit LRU önbellek: kayıt sayısı ve toplam karakter sınırıyla.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedLruCache = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    class LruCache {
        constructor({ maxEntries = 50, maxChars = 2_000_000 } = {}) {
            this.maxEntries = Math.max(1, Number(maxEntries) || 50);
            this.maxChars = Math.max(0, Number(maxChars) || 0);
            this._map = new Map();
            this._chars = 0;
        }

        get size() {
            return this._map.size;
        }

        get(key) {
            if (!this._map.has(key)) return undefined;
            const value = this._map.get(key);
            // Okunan kayıt en yeniye taşınır (gerçek LRU).
            this._map.delete(key);
            this._map.set(key, value);
            return value;
        }

        set(key, value) {
            if (this._map.has(key)) {
                this._chars -= String(this._map.get(key) ?? '').length;
                this._map.delete(key);
            }
            this._map.set(key, value);
            this._chars += String(value ?? '').length;
            this._evict();
            return this;
        }

        has(key) {
            return this._map.has(key);
        }

        delete(key) {
            if (!this._map.has(key)) return false;
            this._chars -= String(this._map.get(key) ?? '').length;
            return this._map.delete(key);
        }

        clear() {
            this._map.clear();
            this._chars = 0;
        }

        _evict() {
            while (this._map.size > this.maxEntries || (this.maxChars > 0 && this._chars > this.maxChars)) {
                const oldest = this._map.keys().next().value;
                this._chars -= String(this._map.get(oldest) ?? '').length;
                this._map.delete(oldest);
            }
        }
    }

    return { LruCache };
});
