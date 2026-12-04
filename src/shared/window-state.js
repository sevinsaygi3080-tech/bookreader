// Pencere durumu: kaydedilen boyut/konumun geçerli ve ekranda görünür olmasını sağlar (saf mantık).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedWindowState = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const DEFAULTS = { width: 1200, height: 800, x: null, y: null, maximized: false };
    const MIN = { width: 800, height: 600 };
    const MARGIN = 40; // ekran kenarından boşluk

    function clampNumber(value, fallback) {
        const n = Number(value);
        return Number.isFinite(n) ? n : fallback;
    }

    // display: { x, y, width, height } (çalışma alanı). state geçersizse varsayılan döner.
    function sanitize(state, display) {
        const d =
            display && Number.isFinite(Number(display.width)) && Number(display.width) > 0
                ? {
                      x: clampNumber(display.x, 0),
                      y: clampNumber(display.y, 0),
                      width: Number(display.width),
                      height: Number(display.height),
                  }
                : null;
        const s = state && typeof state === 'object' ? state : {};
        const width = Math.round(clampNumber(s.width, DEFAULTS.width));
        const height = Math.round(clampNumber(s.height, DEFAULTS.height));
        const result = {
            width: Math.max(MIN.width, width),
            height: Math.max(MIN.height, height),
            x: Number.isFinite(Number(s.x)) ? Math.round(Number(s.x)) : null,
            y: Number.isFinite(Number(s.y)) ? Math.round(Number(s.y)) : null,
            maximized: s.maximized === true,
        };
        if (d) {
            // pencere çalışma alanının dışına tamamen taşmasın
            result.width = Math.min(result.width, Math.floor(d.width));
            result.height = Math.min(result.height, Math.floor(d.height));
            if (result.x !== null) {
                if (result.x + MARGIN > d.x + d.width) result.x = Math.round(d.x + d.width - MARGIN - result.width);
                if (result.x + result.width < d.x + MARGIN) result.x = Math.round(d.x);
                result.x = Math.max(
                    Math.round(d.x - result.width + MARGIN),
                    Math.min(result.x, Math.round(d.x + d.width - MARGIN))
                );
            }
            if (result.y !== null) {
                if (result.y + MARGIN > d.y + d.height) result.y = Math.round(d.y + d.height - MARGIN - result.height);
                if (result.y + result.height < d.y + MARGIN) result.y = Math.round(d.y);
                result.y = Math.max(Math.round(d.y), Math.min(result.y, Math.round(d.y + d.height - MARGIN)));
            }
        }
        return result;
    }

    return { DEFAULTS, MIN, MARGIN, sanitize };
});
