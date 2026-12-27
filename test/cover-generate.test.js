// cover-generate: kapaksız kitaplar için otomatik kapak (saf mantık) + bütünleşme sözleşmesi.
const assert = require('assert');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const CoverGenerate = require('../src/shared/cover-generate.js');

function contrast(h1, h2) {
    const l1 = CoverGenerate.luminance(h1);
    const l2 = CoverGenerate.luminance(h2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test('cover-generate: aynı kitap her zaman aynı paleti alır (kararlı)', () => {
    const book = { id: 'book-1', title: 'Savaş ve Barış', author: 'Lev Tolstoy' };
    assert.deepStrictEqual(CoverGenerate.paletteFor(book), CoverGenerate.paletteFor({ ...book }));
});

test('cover-generate: farklı başlıklar farklı palet seçebilir ve metin rengi okunur', () => {
    const palettes = new Set();
    for (let i = 0; i < 40; i++) {
        const p = CoverGenerate.paletteFor({ id: `id-${i}`, title: `Kitap ${i}`, author: 'Yazar' });
        palettes.add(p.bg);
        assert.ok(contrast(p.bg, p.fg) >= 3, `metin kontrastı düşük: ${p.bg}/${p.fg}=${contrast(p.bg, p.fg)}`);
        assert.match(p.accent, /^#[0-9a-f]{6}$/i);
    }
    assert.ok(palettes.size >= 4, `palet çeşitliliği az: ${palettes.size}`);
});

test('cover-generate: baş harfler ve satır sarma', () => {
    assert.strictEqual(CoverGenerate.initialsFor('Savaş ve Barış'), 'SV');
    assert.strictEqual(CoverGenerate.initialsFor('Tek'), 'T');
    assert.strictEqual(CoverGenerate.initialsFor(''), '?');
    assert.strictEqual(CoverGenerate.initialsFor(null), '?');
    const lines = CoverGenerate.wrapTitle('Çok uzun bir kitabın gerçekten çok uzun başlığı burada');
    assert.ok(lines.length >= 2 && lines.length <= 4, JSON.stringify(lines));
    assert.ok(lines.every((l) => l.length <= 19), JSON.stringify(lines));
    assert.deepStrictEqual(CoverGenerate.wrapTitle(''), ['']);
});

test('cover-generate: canvas yoksa null döner (Node ortamı)', () => {
    assert.strictEqual(CoverGenerate.generateCoverDataUrl({ title: 'Deneme', author: 'Yazar' }), null);
});

test('cover-generate: index.html modülü yükler, kütüphane fallback olarak kullanır', () => {
    const html = fs.readFileSync(path.join(ROOT, 'src/renderer/index.html'), 'utf8');
    assert.ok(html.includes('src="../shared/cover-generate.js"'), 'cover-generate.js yüklenmiyor');
    const lib = fs.readFileSync(path.join(ROOT, 'src/renderer/library.js'), 'utf8');
    assert.ok(lib.includes('SharedCoverGenerate'), 'library.js üretilmiş kapağı kullanmıyor');
});
