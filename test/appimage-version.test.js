// Regresyon: AppImage test betikleri ve CI sürümü sabit kodlamıyor; package.json'dan türetmeli.
// (v4.0.1'de duman testi dist/ePubViewer-4.0.0.AppImage dediği için patlamıştı.)
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PKG = require(path.join(ROOT, 'package.json'));

const APPIMAGE_SCRIPTS = [
    'smoke-appimage.js', 'memory-profile-appimage.js', 'ocr-real-appimage.js',
    'perf-large-pdf-appimage.js', 'update-channel-appimage.js', 'benchmark-appimage.js',
    'startup-appimage.js', 'tts-real-appimage.js',
];

test('AppImage betikleri AppImage yolunu package.json sürümünden türetir (sabit 4.0.0 yok)', () => {
    for (const name of APPIMAGE_SCRIPTS) {
        const s = fs.readFileSync(path.join(ROOT, 'test', name), 'utf8');
        assert.ok(!s.includes('ePubViewer-4.0.0.AppImage'), `${name}: sabit 4.0.0 yolu kaldı`);
        assert.ok(s.includes("require('../package.json').version"), `${name}: sürüm package.json'dan türetilmiyor`);
    }
});

test('package.json scriptleri ve ci.yml sabit AppImage yolu içermez', () => {
    const pkgRaw = fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8');
    assert.ok(!pkgRaw.includes('ePubViewer-4.0.0.AppImage'), 'package.json: sabit 4.0.0 AppImage yolu var');
    const ci = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
    assert.ok(!ci.includes('ePubViewer-4.0.0.AppImage'), 'ci.yml: sabit 4.0.0 AppImage yolu var');
});

test('türetilen varsayılan yol geçerli sürümü kullanır', () => {
    const expected = `dist/ePubViewer-${PKG.version}.AppImage`;
    const s = fs.readFileSync(path.join(ROOT, 'test', 'smoke-appimage.js'), 'utf8');
    // Betik içindeki template literal ile aynı ifadeyi üret
    const m = s.match(/`dist\/ePubViewer-\$\{PKG_VERSION\}\.AppImage`/);
    assert.ok(m, 'smoke-appimage.js: PKG_VERSION tabanlı AppImage template\'i yok');
    assert.ok(s.includes("const PKG_VERSION = require('../package.json').version;"), 'PKG_VERSION tanımlı değil');
    // Gerçekten üretulan değer:
    const produced = `dist/ePubViewer-${require(path.join(ROOT, 'package.json')).version}.AppImage`;
    assert.strictEqual(produced, expected);
});

test('smoke-appimage.js tanılama sürüm iddiası sabit 4.0.0 değil, PKG_VERSION kullanır', () => {
    const s = fs.readFileSync(path.join(ROOT, 'test', 'smoke-appimage.js'), 'utf8');
    assert.ok(!s.includes("=== '4.0.0'"), 'smoke-appimage.js: sabit sürüm karşılaştırması kaldı');
    assert.ok(s.includes('dg.version === PKG_VERSION'), 'smoke-appimage.js: PKG_VERSION karşılaştırması yok');
    assert.ok(s.includes('const PKG_VERSION = require'), 'smoke-appimage.js: PKG_VERSION tanımlı değil');
});
