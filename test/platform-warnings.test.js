// Belge tutarlılığı: README/CHANGELOG'daki platform ve güvenlik notları.
// README "şu anki durumu" anlatır — sürüme özel uyarılar yeni sürümle
// kaldırılabilir; bu yüzden README iddiaları KOŞULLUDUR (uyarı yoksa test geçer,
// varsa güncel package.json sürümünü referans almalı). CHANGELOG eklemeli bir
// geçmiş kaydıdır; 4.1.169 bölümündeki notlar sonsuza dek kalır, oradaki
// sabitleme güvenlidir (README'deki zaman bombasından farklı olarak).
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

// CHANGELOG'tan belirli bir sürümün bölümünü alır (bir sonraki ## başlığına dek).
function changelogSection(version) {
    return read('CHANGELOG.md').split(/^## /m).find((s) => s.startsWith(`${version} (`)) || '';
}

test('README: sürüme özel kısıtlama uyarısı varsa güncel sürümle tutarlı', () => {
    const readme = read('README.md');
    const m = /### ⚠️ v(\d+\.\d+\.\d+) Sürüm Kısıtlaması/.exec(readme);
    if (!m) return; // uyarı kaldırıldıysa (kısıtlamasız sürüm yayındaysa) denetim geçer
    const pkg = JSON.parse(read('package.json'));
    assert.strictEqual(
        m[1], pkg.version,
        `README uyarısı v${m[1]} için yazılmış ama package.json sürümü ${pkg.version}; uyarı güncellenmeli ya da kaldırılmalı`
    );
    // Uyarı bölümü iyi biçimli olmalı: Linux-only notu, imzasızlık ve önerilen alternatif sürüm.
    const body = readme.slice(m.index + m[0].length).split(/\n#{2,3} /)[0];
    assert.ok(body.includes('Sadece Linux AppImage'), 'kısıtlama bölümünde Linux-only notu eksik');
    assert.ok(body.includes('imzasızdır'), 'kısıtlama bölümünde imzasızlık notu eksik');
    assert.match(body, /v\d+\.\d+\.\d+[^\n]*önerilir/, 'kısıtlama bölümünde önerilen alternatif sürüm eksik');
});

test('CHANGELOG: 4.1.169 platform kısıtlaması geçmişte kayıtlı', () => {
    const section = changelogSection('4.1.169');
    assert.ok(section, 'CHANGELOG 4.1.169 bölümü yok');
    assert.ok(section.includes('⚠️ Platform Kısıtlaması'), '4.1.169 kısıtlama başlığı eksik');
    assert.ok(section.includes('Yalnızca Linux AppImage'), '4.1.169 Linux-only notu eksik');
    assert.ok(section.includes('imzasızdır'), '4.1.169 imzasızlık notu eksik');
});

test('CHANGELOG: 4.1.169 güvenlik düzeltmeleri kayıtlı', () => {
    const section = changelogSection('4.1.169');
    assert.ok(section, 'CHANGELOG 4.1.169 bölümü yok');
    assert.ok(section.includes('SAST XSS'), '4.1.169 XSS düzeltme kaydı eksik');
    assert.ok(section.includes('SAST path-traversal'), '4.1.169 path-traversal düzeltme kaydı eksik');
});

test('README: CSP sınırlamaları belgeli', () => {
    const readme = read('README.md');
    assert.ok(readme.includes('CSP'), 'README\'de CSP bilgisi eksik');
    assert.ok(
        readme.includes('unsafe-inline') || readme.includes('wasm-unsafe-eval'),
        'README\'de CSP sınırlamaları eksik'
    );
});
