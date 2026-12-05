// OTA feed üretimi: latest-linux.yml + SHA512SUMS (electron-updater Generic formatı).
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const O = require('../src/shared/ota-feed.js');
const { makeOtaFeed } = require('./make-ota-feed.js');

test('parseVersionFromTag: v önekini temizler, geçersizleri reddeder', () => {
    assert.strictEqual(O.parseVersionFromTag('v4.0.0'), '4.0.0');
    assert.strictEqual(O.parseVersionFromTag('4.1.2-beta.1'), '4.1.2-beta.1');
    assert.strictEqual(O.parseVersionFromTag('release-4'), null);
    assert.strictEqual(O.parseVersionFromTag(''), null);
    assert.strictEqual(O.parseVersionFromTag('v4.0'), null);
});

test('buildLatestLinuxYml: electron-updater beklediği alanları üretir', () => {
    const sha = crypto.createHash('sha512').update('x').digest('base64');
    const yml = O.buildLatestLinuxYml({
        version: '4.0.0', fileName: 'ePubViewer-4.0.0.AppImage',
        size: 123, sha512Base64: sha, releaseDate: '2026-12-05T10:00:00.000Z',
    });
    assert.ok(yml.startsWith('version: 4.0.0\n'));
    assert.ok(yml.includes('  - url: ePubViewer-4.0.0.AppImage\n'));
    assert.ok(yml.includes(`    sha512: ${sha}\n`));
    assert.ok(yml.includes('    size: 123\n'));
    assert.ok(yml.includes('path: ePubViewer-4.0.0.AppImage\n'));
    assert.ok(yml.includes("releaseDate: '2026-12-05T10:00:00.000Z'\n"));
    // Geçersiz girdiler hata vermeli
    assert.throws(() => O.buildLatestLinuxYml({ version: 'abc', fileName: 'x', size: 1, sha512Base64: sha }));
    assert.throws(() => O.buildLatestLinuxYml({ version: '1.0.0', fileName: 'x', size: 1, sha512Base64: '!!!' }));
    assert.throws(() => O.buildLatestLinuxYml({ version: '1.0.0', fileName: '', size: 1, sha512Base64: sha }));
});

test('buildSha512Sums: sha256sum uyumlu satırlar', () => {
    const hex = crypto.createHash('sha512').update('data').digest('hex');
    const sums = O.buildSha512Sums([{ fileName: 'a.AppImage', sha512Hex: hex }]);
    assert.strictEqual(sums, `${hex}  a.AppImage\n`);
    assert.throws(() => O.buildSha512Sums([]));
    assert.throws(() => O.buildSha512Sums([{ fileName: 'x' }]));
});

test('makeOtaFeed: gerçek dosyadan feed yazar ve sha512 doğrular', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-feed-'));
    try {
        const appImage = path.join(dir, 'ePubViewer-9.9.9.AppImage');
        fs.writeFileSync(appImage, Buffer.from('PDF-1.7 sahte appimage'));
        const outDir = path.join(dir, 'feed');
        const r = makeOtaFeed({ appImagePath: appImage, tag: 'v9.9.9', outDir });
        assert.strictEqual(r.version, '9.9.9');
        const yml = fs.readFileSync(r.ymlPath, 'utf8');
        const sums = fs.readFileSync(r.sumsPath, 'utf8');
        const expected = crypto.createHash('sha512').update(fs.readFileSync(appImage)).digest('base64');
        assert.strictEqual(r.sha512Base64, expected);
        assert.ok(yml.includes(`sha512: ${expected}`));
        assert.ok(yml.includes('url: ePubViewer-9.9.9.AppImage'));
        assert.ok(/^[0-9a-f]{128}  ePubViewer-9\.9\.9\.AppImage$/m.test(sums), 'SHA512SUMS satırı hatalı');
        // Olmayan dosya / çözülemeyen sürüm hata vermeli
        assert.throws(() => makeOtaFeed({ appImagePath: path.join(dir, 'yok.AppImage'), tag: 'v1.0.0' }));
        assert.throws(() => makeOtaFeed({ appImagePath: appImage, tag: 'bozuk' }));
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
