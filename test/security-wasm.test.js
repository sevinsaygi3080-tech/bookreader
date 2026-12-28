// Tesseract wasm.js güvenlik tespiti: gerçek bir API key içermiyor
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');

const REPO_ROOT = path.join(__dirname, '..');

test('Tesseract wasm.js: gerçek bir API key içermiyor', t => {
    const wasmPath = path.join(REPO_ROOT, 'src/renderer/tesseract-core-lstm.wasm.js');
    
    if (!fs.existsSync(wasmPath)) {
        t.assert.ok(true, 'tesseract-core-lstm.wasm.js dosyası mevcut değil');
        return;
    }
    
    const content = fs.readFileSync(wasmPath, 'utf8');
    
    // Dosya büyük binary içerik içermeli
    t.assert.ok(content.length > 50000, 'Dosya büyük binary içerik olmalı');
    
    // Gerçek API key şablonları bulunmamalı
    t.assert.ok(!content.includes('api-key'), 'API key şablonu yok olmalı');
    t.assert.ok(!content.includes('apiKey'), 'apiKey şablonu yok olmalı');
    t.assert.ok(!content.includes('secret'), 'secret şablonu yok olmalı');
    t.assert.ok(!content.includes('token'), 'token şablonu yok olmalı');
    t.assert.ok(!content.includes('brave'), 'Brave brand şablonu yok olmalı');
    
    // Vendored Emscripten çıktısı: uzun string literal vardır
    t.assert.ok(/%[A-Fa-f0-9]{40,}/.test(content), 'Vendored binary veri formatı yok');
});

test('Tesseract wasm.js: satır 14\'de string literal nüansları', t => {
    const wasmPath = path.join(REPO_ROOT, 'src/renderer/tesseract-core-lstm.wasm.js');
    
    if (!fs.existsSync(wasmPath)) {
        t.assert.ok(true, 'tesseract-core-lstm.wasm.js dosyası mevcut değil');
        return;
    }
    
    const lines = fs.readFileSync(wasmPath, 'utf8').split('\n');
    
    // Satır 14'ün (0-indexed: 13) birçok karakter içerdiğini kontrol et
    if (lines.length > 13) {
        const line14 = lines[13];
        t.assert.ok(line14.length > 100, 'Satır 14 uzun string literal olmalı');
    }
});