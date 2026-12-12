// Sürüm yükseltme yardımcısı: geçici kökte package.json/README/CONTRIBUTING/CHANGELOG güncellemesi.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { bumpInRoot } = require('../scripts/bump-version.js');

function fixture({ unpublished = true } = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bump-version-'));
    const write = (rel, content) => fs.writeFileSync(path.join(root, rel), content);
    write('package.json', '{\n  "name": "x",\n  "version": "1.2.3",\n  "scripts": {}\n}\n');
    write('README.md', 'a dist/ePubViewer-1.2.3.AppImage b ./dist/ePubViewer-1.2.3.AppImage\n');
    write('CONTRIBUTING.md', 'varsayılan `dist/ePubViewer-1.2.3.AppImage`\n');
    write('CHANGELOG.md', unpublished
        ? '# Değişiklikler\n\n## Yayınlanmamış\n\n### X\n\n- madde\n'
        : '# Değişiklikler\n\n## 1.2.3 (2026-01-01)\n');
    return root;
}

const read = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('bump: sürüm, AppImage adları ve CHANGELOG başlığı birlikte güncellenir', () => {
    const root = fixture();
    const changed = bumpInRoot(root, '1.2.4', '2026-12-12');
    assert.equal(JSON.parse(read(root, 'package.json')).version, '1.2.4');
    assert.ok(!read(root, 'README.md').includes('1.2.3'));
    assert.equal((read(root, 'README.md').match(/ePubViewer-1\.2\.4\.AppImage/g) || []).length, 2);
    assert.ok(read(root, 'CONTRIBUTING.md').includes('ePubViewer-1.2.4.AppImage'));
    assert.ok(read(root, 'CHANGELOG.md').includes('## 1.2.4 (2026-12-12)'));
    assert.ok(!read(root, 'CHANGELOG.md').includes('## Yayınlanmamış'));
    assert.deepEqual(changed.map(c => c.file), ['package.json', 'README.md', 'CONTRIBUTING.md', 'CHANGELOG.md']);
});

test('bump: geçersiz sürüm reddedilir, dosyalar değişmez', () => {
    const root = fixture();
    assert.throws(() => bumpInRoot(root, '1.2', '2026-12-12'), /geçersiz sürüm/);
    assert.equal(JSON.parse(read(root, 'package.json')).version, '1.2.3');
});

test('bump: Yayınlanmamış bölümü yoksa hata verir ve hiçbir dosyayı yazmaz', () => {
    const root = fixture({ unpublished: false });
    assert.throws(() => bumpInRoot(root, '9.9.9', '2026-12-12'), /Yayınlanmamış/);
    assert.equal(JSON.parse(read(root, 'package.json')).version, '1.2.3');
    assert.ok(read(root, 'README.md').includes('ePubViewer-1.2.3.AppImage'));
});
