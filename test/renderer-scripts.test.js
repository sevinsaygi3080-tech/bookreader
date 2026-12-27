// Taze gözle inceleme sözleşmesi: eski script.js (#7 ayrıştırması) yalnızca yorum ve
// stream-polyfill.js ile yinelenen ReadableStream polyfill'i içeriyordu. Tekrar
// sürüklenmemesi için polyfill'in tek yerde tanımlı olduğunu ve index.html'de
// gereksiz script yüklenmediğini sabitleriz.
const assert = require('assert');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const HTML = read('src/renderer/index.html');
const POLYFILL = read('src/renderer/stream-polyfill.js');

test('eski script.js kaldırıldı ve index.html onu yüklemiyor', () => {
    assert.equal(fs.existsSync(path.join(ROOT, 'src/renderer/script.js')), false, 'script.js geri gelmiş');
    assert.ok(!HTML.includes('src="script.js"'), 'index.html hâlâ script.js yüklüyor');
});

test('ReadableStream asyncIterator polyfill tek yerde tanımlı ve yüklü', () => {
    assert.ok(HTML.includes('src="stream-polyfill.js"'), 'stream-polyfill.js yüklenmiyor');
    const srcs = HTML.match(/src="[^"]+\.js"/g) || [];
    const polyfillSources = srcs.filter((s) => s.includes('stream-polyfill'));
    assert.equal(polyfillSources.length, 1, 'polyfill birden fazla kez yüklenmiş');
    // Tüm renderer js dosyalarında polyfill tanımı yalnızca stream-polyfill.js'de olmalı
    const dir = path.join(ROOT, 'src', 'renderer');
    const defining = fs.readdirSync(dir)
        .filter((f) => f.endsWith('.js'))
        .filter((f) => read(path.join('src', 'renderer', f)).includes('ReadableStream.prototype[Symbol.asyncIterator] ='));
    assert.deepEqual(defining, ['stream-polyfill.js']);
    assert.match(POLYFILL, /Symbol\.asyncIterator/);
});

// v4.1.164 release'ı axe 'select-name' (kritik) ihlaliyle düştü: seçim öğelerinin
// erişilebilir adı olmalı. OCR dil seçicisi için aria adı + i18n anahtarı sabitlenir.
test('OCR dil seçicisinin erişilebilir adı var (axe select-name)', () => {
    const m = HTML.match(/<select id="ocr-language-select"[^>]*>/);
    assert.ok(m, '#ocr-language-select bulunamadı');
    assert.match(m[0], /aria-label="[^"]+"/, 'aria-label yok');
    assert.ok(m[0].includes('data-i18n-aria="ocr.language.aria"'), 'data-i18n-aria yok');
    const i18n = read('src/shared/i18n.js');
    assert.ok(i18n.includes("'ocr.language.aria': 'OCR dili'"), 'tr anahtarı yok');
    assert.ok(i18n.includes("'ocr.language.aria': 'OCR language'"), 'en anahtarı yok');
});
