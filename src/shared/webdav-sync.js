// WebDAV bulut senkronu: URL doğrulama (saf mantık).
// Ağ erişimi main süreçte yapılır (webdav-sync IPC); burada yalnızca kullanıcı deneyimi
// için ön doğrulama vardır. Son savunma main süreçtedir (SharedOpds.validateFetchUrl
// ile SSRF koruması + Basic kimlik doğrulama ayrı alanlardan başlığa gider).
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const api = factory();
    if (node) module.exports = api;
    if (root) root.SharedWebdavSync = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const MAX_POSITIONS_BYTES = 5 * 1024 * 1024;

    // WebDAV dosya adresini doğrula: http/https, gömülü kimlik yok, host var.
    // Hata metni üretilmez: arayüz yerelleştirilmiş genel mesaj gösterir,
    // ayrıntılı/SSRF denetimi main süreçte validateFetchUrl ile yapılır.
    function validateWebdavUrl(urlString) {
        let parsed;
        try {
            parsed = new URL(String(urlString || '').trim());
        } catch (e) {
            return { ok: false };
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { ok: false };
        if (parsed.username || parsed.password) return { ok: false };
        if (!parsed.hostname) return { ok: false };
        return { ok: true, url: parsed.href, hostname: parsed.hostname };
    }

    return { MAX_POSITIONS_BYTES, validateWebdavUrl };
});
