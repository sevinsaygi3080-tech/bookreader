// Platform kısıtlaması uyarıları: README ve CHANGELOG kontrolü
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..');

test('README.md: platform kısıtlaması uyarısı var', t => {
    const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');
    
    // Platform kısıtlaması bölümü
    t.assert.ok(readme.includes('v4.1.169 Sürüm Kısıtlaması'), 'README\'de v4.1.169 kısıtlaması eksik');
    t.assert.ok(readme.includes('Sadece Linux AppImage yayındı'), 'README\'de Linux yalıtımı eksik');
    t.assert.ok(readme.includes('imzasızdır'), 'README\'de imzasızlık belirtilmemiş');
    t.assert.ok(readme.includes('v4.1.156'), 'README\'de önerilen sürüm eksik');
});

test('CHANGELOG.md: v4.1.169 kısıtlama bölümü var', t => {
    const changelog = fs.readFileSync(path.join(REPO_ROOT, 'CHANGELOG.md'), 'utf8');
    
    // Platform kısıtlaması bölümü
    t.assert.ok(changelog.includes('⚠️ Platform Kısıtlaması'), 'CHANGELOG\'de platform uyarısı eksik');
    t.assert.ok(changelog.includes('Yalnızca Linux AppImage'), 'CHANGELOG\'de Linux sürüm belirtilmemiş');
    t.assert.ok(changelog.includes('imzasızdır'), 'CHANGELOG\'de imzasızlık belirtilmemiş');
});

test('CHANGELOG.md: v4.1.169 güvenlik düzeltmeleri belirtilmiş', t => {
    const changelog = fs.readFileSync(path.join(REPO_ROOT, 'CHANGELOG.md'), 'utf8');
    
    t.assert.ok(changelog.includes('SAST XSS'), 'CHANGELOG\'de XSS düzeltmesi eksik');
    t.assert.ok(changelog.includes('SAST path-traversal'), 'CHANGELOG\'de path-traversal düzeltmesi eksik');
});

test('README.md: CSP uyarısı var', t => {
    const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');
    
    t.assert.ok(readme.includes('CSP'), 'README\'de CSP bilgisi eksik');
    t.assert.ok(readme.includes('unsafe-inline') || readme.includes('wasm-unsafe-eval'), 'README\'de CSP sınırlamaları eksik');
});