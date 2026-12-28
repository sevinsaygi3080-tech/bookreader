// Güvenli yol birleştirme (yalnızca Node: main süreç + betikler).
// Segmentler base dizinin dışına çıkamaz; ../ veya mutlak segment kaçışı reddedilir.
// SAST path-traversal kalıplarını (path.join/resolve + base sınırı denetimi) tek yerde toplar.
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const api = factory();
    if (node) module.exports = api;
    if (root) root.SharedPathSafety = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const nodePath = typeof require !== 'undefined' ? require('path') : null;

    function requirePath() {
        if (!nodePath) throw new Error('path-safety requires Node path module');
        return nodePath;
    }

    // Hedef, base'in kendisi veya base altında mı? (kardeş önek tuzağına karşı sep'li)
    function isWithinBase(base, target) {
        const p = requirePath();
        const resolvedBase = p.resolve(String(base || ''));
        const resolvedTarget = p.resolve(String(target || ''));
        return resolvedTarget === resolvedBase || resolvedTarget.startsWith(resolvedBase + p.sep);
    }

    // base + segments birleşimi; sonuç base dışındaysa fırlatır.
    function joinWithinBase(base, ...segments) {
        const p = requirePath();
        const resolvedBase = p.resolve(String(base || ''));
        const resolved = p.resolve(resolvedBase, ...segments.map((s) => String(s)));
        if (resolved !== resolvedBase && !resolved.startsWith(resolvedBase + p.sep)) {
            throw new Error(`path traversal attempt: ${resolved} is outside ${resolvedBase}`);
        }
        return resolved;
    }

    return { isWithinBase, joinWithinBase };
});
