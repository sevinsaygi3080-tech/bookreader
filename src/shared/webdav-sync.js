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

    // Konum dosya adresinden aynı klasördeki yedek dosyası adresini türetir.
    // Örn. .../bookreader/positions.json -> .../bookreader/bookreader-backup.json
    function backupUrlFor(urlString) {
        let parsed;
        try {
            parsed = new URL(String(urlString || '').trim());
        } catch (e) {
            return null;
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
        parsed.search = '';
        parsed.hash = '';
        if (parsed.pathname.endsWith('/')) {
            parsed.pathname += 'bookreader-backup.json';
        } else {
            parsed.pathname = parsed.pathname.replace(/[^/]*$/, 'bookreader-backup.json');
        }
        return parsed.href;
    }

    // Otomatik WebDAV yedeği kararı (SAF — birim testli): kullanıcı anahtarı +
    // geçerli yedek URL'si + otomatik-şifre kapısı + cadence (isAutoBackupDue
    // dışarıdan hesaplanır; own-last damgası — paylaşılan damga atlamaya yol
    // açardı). Gizlilik kapısı: otomatik-şifre parolası renderer'da DEĞİL (main
    // kasasında) → otomatik-şifre AÇIKKEN buluta düz metin YÜKLENMEZ; şifreli
    // bulut yedeği main-kasası erişimi gerektirir (ayrı adım adayı).
    function autoBackupPlan({ enabled, hasUrl, autoEncryptionOn, due }) {
        if (!enabled) return { upload: false, reason: 'disabled' };
        if (!hasUrl) return { upload: false, reason: 'no-url' };
        if (autoEncryptionOn) return { upload: false, reason: 'auto-encryption-on' };
        if (!due) return { upload: false, reason: 'not-due' };
        return { upload: true, reason: 'ok' };
    }

    return { MAX_POSITIONS_BYTES, validateWebdavUrl, backupUrlFor, autoBackupPlan };
});
