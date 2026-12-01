const assert = require('assert');
const { LANGUAGES, normalize, label, assetPath, cacheBookId } = require('../src/shared/ocr-languages.js');

assert.deepStrictEqual(
    LANGUAGES.map((item) => item.code),
    ['tur', 'eng']
);
assert.strictEqual(normalize('eng'), 'eng');
assert.strictEqual(normalize('EN'), 'eng');
assert.strictEqual(normalize('tr-TR'), 'tur'); // tr kodu destekli değil; Türkçe'ye düşer
assert.strictEqual(normalize('bilinmeyen'), 'tur');
assert.strictEqual(label('eng'), 'English');
assert.strictEqual(label('xx'), 'Türkçe');
assert.strictEqual(assetPath('eng'), 'app://bundle/libs/ocr/lang/eng.traineddata.gz');
assert.strictEqual(assetPath('tur'), 'app://bundle/libs/ocr/lang/tur.traineddata.gz');
assert.strictEqual(cacheBookId('book-1', 'eng'), 'book-1@eng');
assert.strictEqual(cacheBookId('book-1', 'xx'), 'book-1@tur');

console.log('ok  çok dilli OCR dilleri ve önbellek anahtarları');
