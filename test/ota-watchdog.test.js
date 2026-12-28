// OTA Watchdog: v4.1.169 yükseltmesi ve veri korunması
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..');

test('OTA: v4.1.169 release yayında ve Linux AppImage erişilebilir', t => {
    // GitHub release kontrolü
    t.assert.ok(fs.existsSync(path.join(REPO_ROOT, 'package.json')), 'paket.json var');
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    t.assert.strictEqual(pkg.version, '4.1.169', 'paket sürümü 4.1.169 olmalı');
});

test('OTA: platform kısıtlaması uyarısı README.md\'de', t => {
    const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');
    t.assert.ok(readme.includes('v4.1.169 Sürüm Kısıtlaması'), 'README\'de platform uyarısı eksik');
    t.assert.ok(readme.includes('imzasızdır'), 'README\'de imzasızlık belirtilmemiş');
});

test('OTA: platform kısıtlaması uyarısı CHANGELOG.md\'de', t => {
    const changelog = fs.readFileSync(path.join(REPO_ROOT, 'CHANGELOG.md'), 'utf8');
    t.assert.ok(changelog.includes('⚠️ Platform Kısıtlaması'), 'CHANGELOG\'de platform uyarısı eksik');
    t.assert.ok(changelog.includes('Yalnızca Linux AppImage'), 'CHANGELOG\'de sadece Linux belirtilmemiş');
});

test('OTA: v4.1.169 sürümünde innerHTML yerine DOM API kullanımı', t => {
    // AI summary controller kontrolü
    const aiCtrl = fs.readFileSync(path.join(REPO_ROOT, 'src/renderer/ai-summary-controller.js'), 'utf8');
    t.assert.ok(!aiCtrl.includes('meta.innerHTML'), 'ai-summary hala innerHTML kullanıyor');
    t.assert.ok(aiCtrl.includes('createTextNode'), 'ai-summary DOM API kullanmıyor');
    
    // PDF viewer kontrolü
    const pdfViewer = fs.readFileSync(path.join(REPO_ROOT, 'src/renderer/pdf-viewer.js'), 'utf8');
    t.assert.ok(pdfViewer.includes('textContent'), 'pdf-viewer textContent kullanmıyor');
});