// SharedTextSummary: cumle puanlama, ozet, anahtar kelime, soru-cevap
const assert = require('assert');
const test = require('node:test');
const S = require('../src/shared/text-summary.js');

test('summary: splitSentences cumleleri ayirir', () => {
    const s = S.splitSentences('Merhaba dunya. Bu bir test! Nasilsin?');
    assert.strictEqual(s.length, 3);
    assert.strictEqual(s[0], 'Merhaba dunya.');
    assert.strictEqual(s[1], 'Bu bir test!');
    assert.strictEqual(s[2], 'Nasilsin?');
});

test('summary: tokenize durak kelimelerini cikarir', () => {
    const tokens = S.tokenize('Bu bir test cumlesidir, kelimeleri cikarir.');
    assert.ok(!tokens.includes('bir'));
    assert.ok(!tokens.includes('ve'));
    assert.ok(tokens.includes('test'));
    assert.ok(tokens.includes('cumlesidir'));
});

test('summary: summarize kisa metin dondurur', () => {
    const r = S.summarize('Tek cumlelik metin.', 3);
    assert.strictEqual(r.summary, 'Tek cumlelik metin.');
    assert.strictEqual(r.sentences.length, 1);
});

test('summary: summarize uzun metini ozetler', () => {
    const text = 'Ilk cumle cok onemli. Ikinci cumle orta seyde. Ucuncu cumle gereksiz detaydir. Dorduncu cumle cok onemli bilgi icerir.';
    const r = S.summarize(text, 2);
    assert.ok(r.summary.length < text.length, 'Ozet orijinalden kisa olmali');
    assert.strictEqual(r.sentences.length, 2);
});

test('summary: extractKeywords anahtar kelimeler dondurur', () => {
    const kws = S.extractKeywords('Elma elma elma armut muz muz cilek', 3);
    assert.ok(kws.includes('elma'), 'En sik kelime secilmeli');
    assert.ok(kws.length <= 3);
});

test('summary: answerQuestion alarakli cumle bulur', () => {
    const text = 'Istanbul Turkiyenin baskenti cok buyuk bir sehir. Ankara da onemli bir sehirdir.';
    const r = S.answerQuestion(text, 'buyuk', 2);
    assert.ok(r.score > 0, 'Alakali cumle bulunmali');
});

test('summary: answerQuestion yoksa bos dondurur', () => {
    const r = S.answerQuestion('Merhaba dunya', 'xyzabc', 2);
    assert.strictEqual(r.answer, '');
    assert.strictEqual(r.score, 0);
});

test('summary: compressionRatio yuzde dondurur', () => {
    const orig = 'Bu cok uzun bir metin olup nombreux kelime icerir. Ozet ise kisa.';
    const sum = 'Ozet ise kisa.';
    const ratio = S.compressionRatio(sum, orig);
    assert.ok(ratio > 0 && ratio <= 100);
    assert.strictEqual(S.compressionRatio('', ''), 0);
});

test('summary: bos girisler guvenli', () => {
    assert.strictEqual(S.summarize('', 3).summary, '');
    assert.deepStrictEqual(S.extractKeywords('', 3), []);
    assert.deepStrictEqual(S.answerQuestion('', 'sorgu', 3).answer, '');
    assert.deepStrictEqual(S.splitSentences(''), []);
    assert.deepStrictEqual(S.tokenize(''), []);
});
