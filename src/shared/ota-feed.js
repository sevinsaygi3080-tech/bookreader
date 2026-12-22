// OTA feed (latest-linux.yml) üretimi: electron-updater Generic provider beklediği YAML.
// Saf mantık: UMD (window.SharedOtaFeed + module.exports), testler doğrudan içe aktarır.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedOtaFeed = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // 'v4.0.0' -> '4.0.0'; geçersizse null.
    function parseVersionFromTag(tag) {
        const m = /^v?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)$/.exec(String(tag || '').trim());
        return m ? m[1] : null;
    }

    function yamlQuote(s) {
        return `'${String(s).replace(/'/g, "''")}'`;
    }

    // latest-linux.yml içeriği: electron-updater bunu AppImage ile aynı dizinde bekler.
    function buildLatestLinuxYml({ version, fileName, size, sha512Base64, releaseDate }) {
        if (!version || !/^[0-9]+\.[0-9]+\.[0-9]+/.test(version)) throw new Error('geçersiz sürüm: ' + version);
        if (!fileName) throw new Error('dosya adı yok');
        if (!Number.isFinite(size) || size < 0) throw new Error('geçersiz boyut: ' + size);
        if (!sha512Base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(sha512Base64)) throw new Error('geçersiz sha512');
        const date = releaseDate || new Date().toISOString();
        return [
            `version: ${version}`,
            'files:',
            `  - url: ${fileName}`,
            `    sha512: ${sha512Base64}`,
            `    size: ${size}`,
            `path: ${fileName}`,
            `sha512: ${sha512Base64}`,
            `releaseDate: ${yamlQuote(date)}`,
            '',
        ].join('\n');
    }

    // SHA512SUMS metni: birden fazla artefakt için.
    function buildSha512Sums(entries) {
        if (!Array.isArray(entries) || !entries.length) throw new Error('kayıt yok');
        return entries
            .map(e => {
                if (!e.fileName || !e.sha512Hex) throw new Error('eksik alan');
                return `${e.sha512Hex}  ${e.fileName}`;
            })
            .join('\n') + '\n';
    }

    // Genel (Windows/macOS) feed: YAML biçimi Linux ile aynı; yalnızca çıktı dosya adı platforma göre değişir.
    const buildLatestYml = buildLatestLinuxYml;
    return { parseVersionFromTag, buildLatestLinuxYml, buildLatestYml, buildSha512Sums, yamlQuote };
});
