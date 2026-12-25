// text: Türkçe duyarlı metin işlemleri (saf mantık, DOM yok).
const assert = require('assert');
const test = require('node:test');
const T = require('../src/shared/text.js');

test('text: trLower İ/I dönüşümü', () => {
    assert.strictEqual(T.trLower('İstanbul'), 'istanbul');
    assert.strictEqual(T.trLower('ISTANBUL'), 'ıstanbul');
    assert.strictEqual(T.trLower('Merhaba'), 'merhaba');
    assert.strictEqual(T.trLower(''), '');
});

test('text: stripMarkup etiketleri kaldırır', () => {
    assert.strictEqual(T.stripMarkup('<b>merhaba</b>'), 'merhaba');
    assert.strictEqual(T.stripMarkup('<div>a</div><p>b</p>'), 'a b');
    assert.strictEqual(T.stripMarkup('merhaba&amp;dünya'), 'merhaba&dünya');
    assert.strictEqual(T.stripMarkup(''), '');
});
