'use strict';
// Belge ↔ kod denetiminin kendisi için regresyon testi: sapmaları gerçekten yakalıyor mu?
// Gerçek depo dosyalarına dokunmadan, geçici bir kök üzerinde denetim kuralları sınanır.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const CHECK = path.join(__dirname, 'docs-check.js');

function makeRepo({ version = '4.0.5', docs = {}, library = 'const DB_VERSION = 3;\n', scripts = { test: 'node --test' } } = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-check-'));
    fs.mkdirSync(path.join(root, 'test'), { recursive: true });
    fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
    fs.mkdirSync(path.join(root, 'src', 'renderer'), { recursive: true });
    fs.writeFileSync(path.join(root, 'test', 'docs-check.js'), fs.readFileSync(CHECK, 'utf8'));
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version, scripts }, null, 2));
    fs.writeFileSync(path.join(root, 'src', 'renderer', 'library.js'), library);
    for (const [name, text] of Object.entries(docs)) {
        fs.writeFileSync(path.join(root, name), text);
    }
    return root;
}

function run(root) {
    try {
        const out = execFileSync(process.execPath, [path.join(root, 'test', 'docs-check.js'), '--json'], { encoding: 'utf8' });
        return { code: 0, data: JSON.parse(out) };
    } catch (e) {
        return { code: e.status, data: JSON.parse(e.stdout) };
    }
}

test('sapma yoksa denetim geçer', () => {
    const root = makeRepo({
        docs: {
            'README.md': 'npm test  # tüm testler\n./dist/ePubViewer-4.0.5.AppImage\n',
            'docs/ARCHITECTURE.md': '### IndexedDB (`BookLibrary`, sürüm 3)\n',
        },
    });
    const { code, data } = run(root);
    assert.strictEqual(code, 0, JSON.stringify(data.problems));
    assert.strictEqual(data.problems.length, 0);
});

test('eski AppImage sürümü yakalanır', () => {
    const root = makeRepo({ docs: { 'README.md': 'node test/smoke-appimage.js dist/ePubViewer-4.0.0.AppImage\n' } });
    const { code, data } = run(root);
    assert.strictEqual(code, 1);
    assert.ok(data.problems.some((p) => p.actual.includes('4.0.0')), JSON.stringify(data.problems));
});

test('sabit test sayısı iddiası yakalanır', () => {
    const root = makeRepo({ docs: { 'README.md': 'npm test  # 375 test\n' } });
    const { code, data } = run(root);
    assert.strictEqual(code, 1);
    assert.ok(data.problems.some((p) => p.claim.includes('test sayısı')), JSON.stringify(data.problems));
});

test('IndexedDB şema sürümü uyuşmazlığı yakalanır', () => {
    const root = makeRepo({
        docs: { 'docs/ARCHITECTURE.md': '### IndexedDB (`BookLibrary`, sürüm 2)\n' },
        library: 'const DB_VERSION = 3;\n',
    });
    const { code, data } = run(root);
    assert.strictEqual(code, 1);
    assert.ok(data.problems.some((p) => p.claim.includes('IndexedDB sürüm 3')), JSON.stringify(data.problems));
});

test('belgede geçip depoda olmayan dosya yolu yakalanır', () => {
    const root = makeRepo({ docs: { 'README.md': 'test/smoke-appimage.js ve test/yok-boyle-dosya.js\n' } });
    const { code, data } = run(root);
    assert.strictEqual(code, 1);
    assert.ok(data.problems.some((p) => p.actual.includes('test/yok-boyle-dosya.js')), JSON.stringify(data.problems));
});

test('tanımsız npm run adı yakalanır', () => {
    const root = makeRepo({ docs: { 'README.md': 'npm run olmayan-ad\n' } });
    const { code, data } = run(root);
    assert.strictEqual(code, 1);
    assert.ok(data.problems.some((p) => p.actual.includes('olmayan-ad')), JSON.stringify(data.problems));
});
