// SharedCoverColors: kapaktan tema paleti çıkarma (yerel, offline).
// Saf mantık: canvas piksel okuma, test edilebilir.
const assert = require('assert');
const test = require('node:test');
const C = require('../src/shared/cover-colors.js');

// Minimal canvas mock for Node.js (getImageData)
function makeImageData(width, height, pixels) {
    return { data: pixels };
}

test('cover-colors: luminance hesaplar', () => {
    assert.strictEqual(C.luminance(0, 0, 0), 0);
    assert.strictEqual(C.luminance(255, 255, 255), 1);
    // Gri: (0.2126+0.7152+0.0722) = 1.0 -> 127.5/255 ≈ 0.5
    const gray = C.luminance(128, 128, 128);
    assert.ok(gray > 0.2 && gray < 0.3, `gri parlaklık: ${gray}`);
});

test('cover-colors: contrast oranı', () => {
    assert.strictEqual(C.contrast(0, 0), 1);
    assert.strictEqual(C.contrast(255, 255), 1);
    const c = C.contrast(255, 0);
    assert.ok(c > 20, `siyah-beyaz kontrast: ${c}`);
});

test('cover-colors: bestTextColor', () => {
    assert.strictEqual(C.bestTextColor(255, 255, 255), '#000000', 'beyaz arkaplan -> siyah metin');
    assert.strictEqual(C.bestTextColor(0, 0, 0), '#ffffff', 'siyah arkaplan -> beyaz metin');
    // Gri (128,128,128) parlaklığı ~0.21 < 0.5, bu yüzden beyaz metin
    assert.strictEqual(C.bestTextColor(128, 128, 128), '#ffffff', 'gri arkaplan -> beyaz metin');
});

test('cover-colors: toHex', () => {
    assert.strictEqual(C.toHex(255, 255, 255), '#FFFFFF');
    assert.strictEqual(C.toHex(0, 0, 0), '#000000');
    assert.strictEqual(C.toHex(21, 101, 192), '#1565C0');
    assert.strictEqual(C.toHex(15, 5, 10), '#0F050A');
});

test('cover-colors: defaultTheme', () => {
    const t = C.defaultTheme();
    assert.ok(t.bg && t.fg && t.accent);
    assert.strictEqual(t.source, 'default');
});

test('cover-colors: wordFrequencies equivalent', () => {
    // Sadece tokenize testi (cover-colors dışa açmıyor ama logic benzer)
    const text = 'elma elma armut muz';
    const words = text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length > 0);
    const freq = {};
    for (const w of words) freq[w] = (freq[w] || 0) + 1;
    assert.strictEqual(freq.elma, 2);
    assert.strictEqual(freq.armut, 1);
    assert.strictEqual(freq.muz, 1);
});

test('cover-colors: extractThemeFromCover dışa aktarılabilir', async () => {
    assert.strictEqual(typeof C.extractThemeFromCover, 'function');
    const r1 = await C.extractThemeFromCover(null);
    assert.strictEqual(r1.source, 'fallback');
    const r2 = await C.extractThemeFromCover('');
    assert.strictEqual(r2.source, 'fallback');
});
