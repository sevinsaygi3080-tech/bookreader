// Tesseract wasm.js yanlış pozitif kaydı: dosya vendored Emscripten çıktısıdır.
// Kanıt zinciri: assets/build-assets.sh node_modules'tan kopyalar,
// assets/integrity.sha256 hash'i sabitler (SECURITY.md "Bilinen yanlış pozitifler").
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REPO_ROOT = path.join(__dirname, '..');
const WASM_REL = 'libs/ocr/tesseract-core-lstm.wasm.js';

function integrityHashFor(rel) {
    const manifest = fs.readFileSync(path.join(REPO_ROOT, 'assets', 'integrity.sha256'), 'utf8');
    for (const line of manifest.split(/\r?\n/)) {
        const m = /^([0-9a-f]{64})\s+(\S+)$/.exec(line.trim());
        if (m && m[2] === rel) return m[1];
    }
    return null;
}

test('Tesseract wasm.js: vendored kaynak ve integrity hash kaydı tutarlı', () => {
    const wasmPath = path.join(REPO_ROOT, WASM_REL);
    assert.ok(fs.existsSync(wasmPath), `${WASM_REL} bulunmalı (sessizce geçilmez)`);

    // Dosya elle yazılmaz: build-assets.sh tesseract.js-core paketinden kopyalar.
    const buildAssets = fs.readFileSync(path.join(REPO_ROOT, 'assets', 'build-assets.sh'), 'utf8');
    assert.ok(
        buildAssets.includes('tesseract.js-core/tesseract-core-lstm.wasm.js'),
        'build-assets.sh vendored kaynağı kopyalamıyor'
    );

    // Hash manifest ile birebir eşleşmeli; değişirse SECURITY.md de güncellenmelidir.
    const expected = integrityHashFor(WASM_REL);
    assert.ok(expected, `assets/integrity.sha256 içinde ${WASM_REL} kaydı yok`);
    const actual = crypto.createHash('sha256').update(fs.readFileSync(wasmPath)).digest('hex');
    assert.strictEqual(actual, expected, 'wasm.js hash uyumsuz — SECURITY.md yanlış pozitif kaydı yenilenmeli');
});

test('Tesseract wasm.js: satır 14 uzun binary veri satırıdır', () => {
    const lines = fs.readFileSync(path.join(REPO_ROOT, WASM_REL), 'utf8').split('\n');
    assert.ok(lines[13] && lines[13].length > 1000000, 'satır 14 milyon karakterlik veri satırı olmalı');
});
