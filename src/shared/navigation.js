// Sonuç listelerinde sarmalı gezinme (PDF ve EPUB aynı kuralı kullanır).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedNavigation = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    function nextIndex(current, direction, count) {
        if (!count || count < 1) return -1;
        let next = current + (direction < 0 ? -1 : 1);
        if (next < 0) next = count - 1;
        else if (next >= count) next = 0;
        return next;
    }
    return { nextIndex };
});
