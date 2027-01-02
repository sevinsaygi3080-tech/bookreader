// EPUB vurgu metin-bulucu (YEDEK çözümleme): CFI çözümlenemediğinde
// kayıtlı metni içeren ilk metin düğümünü bulur.
//
// Neden? Sabit yerleşimli (pre-paginated) EPUB'larda epub.js CFI gidiş-dönüş
// asimetrisi kanıtlandı (2027-01 #4 derin doğrulama): cfiFromRange üretimi
// ile Contents.range()/findNode tüketimi aynı DOM yapısında tutarsız —
// kayıtlı CFI "No startContainer found" ile çözümsüz kalıyor, vurgu
// yeniden gösterilemiyordu. Yedek: CFI BİRİNCİL kalır (reflowable + kesin);
// yalnız CFI null/throw dönerse metin-tabanlı bulma devreye girer.
//
// Sınırlar (dürüstçe): metin yedeği ilk eşleşmeyi alır (yinelenen metinlerde
// yanlış düğüm olası — sınırlı ve belgeli); zaten .user-highlight içindeki
// metinler atlanır (idempotent); needle tek metin düğümünde bulunamazsa null.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedEpubTextLocate = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // doc + needle (kayıtlı vurgu metni) → { node, start, end } | null.
    // NodeFilter enjekte edilebilir (highlight-restore deseni — jsdom/test).
    function locateTextNode(doc, needle, NodeFilterArg) {
        if (!doc || !needle) return null;
        const NF = NodeFilterArg || (typeof NodeFilter !== 'undefined' ? NodeFilter : null);
        if (!NF || !doc.createTreeWalker) return null;
        const target = String(needle).trim();
        if (!target) return null;
        const walker = doc.createTreeWalker(doc.body || doc.documentElement, NF.SHOW_TEXT, {
            acceptNode(node) {
                // Zaten vurgulanmış metin: atla (idempotent uygulama).
                const parent = node.parentElement;
                if (parent && typeof parent.closest === 'function' && parent.closest('.user-highlight')) {
                    return NF.FILTER_REJECT;
                }
                return (node.textContent || '').includes(target) ? NF.FILTER_ACCEPT : NF.FILTER_SKIP;
            },
        });
        let node;
        while ((node = walker.nextNode())) {
            const idx = (node.textContent || '').indexOf(target);
            if (idx >= 0) return { node, start: idx, end: idx + target.length };
        }
        return null;
    }

    return { locateTextNode };
});