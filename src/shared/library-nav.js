// Kitaplık ızgarasında klavye gezinmesinin saf indeks hesabı (DOM yok).
// Yatay oklar ±1, dikey oklar ±sütun; sınırlara kırpılır (sarma yok —
// ekran okuyucuda "sondan başa atlama" beklenmedik olur).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedLibraryNav = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const NAV_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];

    function isNavKey(key) {
        return NAV_KEYS.includes(key);
    }

    function move(index, key, count, cols) {
        const total = Math.floor(Number(count));
        if (!Number.isFinite(total) || total < 1) return -1;
        const curRaw = Math.floor(Number(index));
        let cur = Number.isFinite(curRaw) ? curRaw : 0;
        cur = Math.max(0, Math.min(total - 1, cur));
        const stepCols = Math.max(1, Math.floor(Number(cols)) || 1);
        let next;
        switch (key) {
            case 'ArrowRight': next = cur + 1; break;
            case 'ArrowLeft': next = cur - 1; break;
            case 'ArrowDown': next = cur + stepCols; break;
            case 'ArrowUp': next = cur - stepCols; break;
            case 'Home': next = 0; break;
            case 'End': next = total - 1; break;
            default: return cur;
        }
        return Math.max(0, Math.min(total - 1, next));
    }

    return { move, isNavKey, NAV_KEYS };
});
