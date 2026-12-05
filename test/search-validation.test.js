const assert = require('node:assert/strict');
const test = require('node:test');
const { validateSearchResults } = require('../src/shared/search-validation.js');

test('geçerli sonuçlar doğrulamadan geçer (Türkçe büyük/küçük harf duyarsız)', () => {
    assert.deepEqual(validateSearchResults('istanbul', [
        { page: 1, text: 'İstanbul İSTANBUL' },
        { page: 2, text: 'istanbul' },
    ]), []);
    assert.deepEqual(validateSearchResults('kûfe', [{ page: 1, text: 'Kûfe ve Akîl' }]), []);
    assert.deepEqual(validateSearchResults('test', []), []);
});

test('bozuk sonuçlar MISMATCH / INVALID_PAGE / EMPTY_TEXT üretir', () => {
    const issues = validateSearchResults('istanbul', [
        { page: 1, text: 'İstanbul' },
        { page: 3, text: 'yanlis metin' },   // MISMATCH
        { page: 0, text: 'istanbul' },       // INVALID_PAGE
        { page: 4, text: '   ' },            // MISMATCH + EMPTY_TEXT
    ]);
    assert.deepEqual(issues.map(i => i.type), ['MISMATCH', 'INVALID_PAGE', 'MISMATCH', 'EMPTY_TEXT']);
    assert.equal(issues[0].index, 2);
    assert.equal(issues[0].query, 'istanbul');
});

test('null/eksik alanlar güvenli doğrulanır (hata fırlatmaz)', () => {
    const issues = validateSearchResults('x', [null, {}, { page: 1, text: 'x' }]);
    assert.deepEqual(issues.map(i => i.type), ['MISMATCH', 'INVALID_PAGE', 'EMPTY_TEXT', 'MISMATCH', 'INVALID_PAGE', 'EMPTY_TEXT']);
});
