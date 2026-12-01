const assert = require('assert');
const { EMPTY, display, formatPdfDate, pdfRows } = require('../src/shared/book-info.js');

assert.strictEqual(display('  '), EMPTY);
assert.strictEqual(display('  pdf  '), 'pdf');

assert.strictEqual(formatPdfDate("D:20261130143015+03'00'"), '2026-11-30 14:30:15');
assert.strictEqual(formatPdfDate('D:202611'), '2026-11');
assert.strictEqual(formatPdfDate(''), EMPTY);
assert.strictEqual(formatPdfDate('bilinmeyen'), 'bilinmeyen');

const rows = pdfRows({
    book: { title: 'kitap.pdf', totalPages: 42 },
    info: {
        Title: 'Başlık',
        Author: 'Yazar',
        Subject: 'Konu',
        Keywords: 'anahtar, kelime',
        Creator: 'Uygulama',
        Producer: 'pdf-lib',
        CreationDate: "D:20261130143015+03'00'",
        PDFFormatVersion: '1.7',
    },
});
const byLabel = Object.fromEntries(rows.map((row) => [row.label, row.value]));
assert.strictEqual(byLabel['Dosya'], 'kitap.pdf');
assert.strictEqual(byLabel['Sayfa sayısı'], '42');
assert.strictEqual(byLabel['Başlık'], 'Başlık');
assert.strictEqual(byLabel['Yazar'], 'Yazar');
assert.strictEqual(byLabel['Konu'], 'Konu');
assert.strictEqual(byLabel['Anahtar kelimeler'], 'anahtar, kelime');
assert.strictEqual(byLabel['Oluşturma tarihi'], '2026-11-30 14:30:15');
assert.strictEqual(byLabel['Değiştirme tarihi'], EMPTY);
assert.strictEqual(byLabel['Dil'], EMPTY);

const empty = Object.fromEntries(pdfRows({}).map((row) => [row.label, row.value]));
assert.strictEqual(empty['Sayfa sayısı'], EMPTY);
assert.strictEqual(empty['PDF sürümü'], EMPTY);

console.log('ok  PDF Bilgi sekmesi alanları ve boş değerler');
