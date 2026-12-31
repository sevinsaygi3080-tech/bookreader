// pdf.js LinkService sözleşmesi — AnnotationLayer'ın link/form katmanı bu metodları
// KOŞULSUZ çağırır (pdf.js 5.x ve 6.x aynı): addLinkAttributes (harici URI linkleri),
// getDestinationHash + goToDestination (iç /Dest linkleri), getAnchorUrl +
// executeNamedAction (named action'lar). Eksik metod → _bindLink throw eder → çağırıcı
// console.warn ile yutar → linkli PDF'lerde katman SESSİZCE ölür. Bu boşluk 2026-12-31'de
// pdf.js 6.x kapsama çalışmasında bulundu (böcek 5.7'den beri mevcuttu; hiç linkli PDF
// fixture'ı olmadığı için yakalanmamıştı).
// Saf mantık: tüm bağımlılıklar enjekte edilir (pageIndex/goToPage/getCurrentPage/
// getTotalPages/openExternalUrl/warn); UMD (window.SharedPdfLinkService + module.exports)
// — birim testler doğrudan içe aktarır (test/pdf-link-service.test.js).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedPdfLinkService = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    function createPdfLinkService(deps) {
        const d = deps || {};
        const pageIndex = d.pageIndex || (() => Promise.resolve(-1));
        const goToPage = d.goToPage || (() => {});
        const getCurrentPage = d.getCurrentPage || (() => 1);
        const getTotalPages = d.getTotalPages || (() => 0);
        const openExternalUrl = d.openExternalUrl || (() => {});
        const warn = d.warn || ((...a) => console.warn(...a));

        const service = {
            // İç link: tıklama → hedef referans → sayfa indeksi → goToPage (1 tabanlı).
            goToDestination(dest) {
                try {
                    const ref = Array.isArray(dest) ? dest[0] : dest;
                    if (ref == null) return;
                    Promise.resolve(pageIndex(ref))
                        .then((idx) => { if (Number.isInteger(idx) && idx >= 0) goToPage(idx + 1); })
                        .catch(() => {});
                } catch (e) { /* geçersiz hedef: yoksay */ }
            },

            // İç link href'i (görünüm/kopya için; gezinme goToDestination'da).
            // pdf.js viewer deseni: '#' ile başlayan hash.
            getDestinationHash(dest) {
                try {
                    return '#dest=' + encodeURIComponent(JSON.stringify(dest ?? null));
                } catch (e) {
                    return '#';
                }
            },

            // Harici (URI) link: href görünüm içindir; tıklama UYGULAMA İÇİ gezinme
            // YAPMAZ — openExternal'a (yalnız http/https) düşer, sistem tarayıcısına.
            addLinkAttributes(link, url, newWindow) {
                try {
                    const href = String(url ?? '');
                    link.href = href;
                    if (newWindow) link.target = '_blank';
                    link.addEventListener('click', (event) => {
                        if (event && typeof event.preventDefault === 'function') event.preventDefault();
                        service.openExternal(href);
                    });
                } catch (e) { /* ignore */ }
            },

            openExternal(url) {
                try {
                    const base = (typeof window !== 'undefined' && window.location && window.location.href) || 'app://bundle/';
                    const u = new URL(String(url ?? ''), base);
                    if (u.protocol === 'http:' || u.protocol === 'https:') {
                        openExternalUrl(u.toString());
                    } else {
                        warn('[PdfLinkService] Harici link reddedildi (şema):', u.protocol);
                    }
                } catch (e) { /* geçersiz URL: yoksay */ }
            },

            // Named action href'i ('#' tabanlı — görünüm içindir).
            getAnchorUrl(hash) {
                return '#' + String(hash ?? '');
            },

            // Named action → sayfa gezinme (pdf.js adlandırması; worker /S /Named /N
            // şekilinden serileştirir). Bilinmeyen aksiyon: no-op + warn (katman yaşar).
            executeNamedAction(action) {
                const name = typeof action === 'string' ? action : ((action && (action.name || action.id)) || '');
                const cur = getCurrentPage();
                const total = getTotalPages();
                switch (name) {
                    case 'GoToNextPage': goToPage(total >= 1 ? Math.min(cur + 1, total) : cur + 1); break;
                    case 'GoToPrevPage': goToPage(Math.max(cur - 1, 1)); break;
                    case 'GoToFirstPage': goToPage(1); break;
                    case 'GoToLastPage': if (total >= 1) goToPage(total); break;
                    default: warn('[PdfLinkService] Bilinmeyen named action:', name);
                }
            },
        };
        return service;
    }

    return { createPdfLinkService };
});