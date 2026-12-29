// Release hazırlık kapısı: package.json sürümü ↔ CHANGELOG bölümü tutarlılığı.
// Bu dosyada bilinçli olarak sürüme sabitlenmiş iddia YOKTUR: önceki hali
// pkg.version === '4.1.169' ve README'de 'v4.1.169 ...' arıyordu — bir sonraki
// sürüm bump'ında CI kesin şekilde düşerdi. Kural artık sürümden bağımsız:
// sürüm bump'ı CHANGELOG girişiyle aynı commit'te yapılmalı.
// (README/CHANGELOG içerik denetimleri platform-warnings.test.js'te;
//  XSS regresyonu security-fixes.test.js'tedir — burada dublike edilmez.)
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

test('release hazırlığı: package.json sürümünün CHANGELOG bölümü var', () => {
    const pkg = JSON.parse(read('package.json'));
    const version = String(pkg.version || '');
    assert.match(version, /^\d+\.\d+\.\d+$/, 'package.json sürümü semver biçiminde olmalı');
    const sectionRe = new RegExp(`^## ${version.replace(/\./g, '\\.')} \\(`, 'm');
    assert.ok(
        sectionRe.test(read('CHANGELOG.md')),
        `CHANGELOG'ta '## ${version} (<tarih>)' bölümü yok — sürüm bump'ı CHANGELOG girişiyle aynı commit'te yapılmalı`
    );
});
