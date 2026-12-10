// SharedBookIsbn: ISBN normalize + EPUB/PDF tanımlayıcılarından çıkarım (saf testler).
const assert = require('assert');
const test = require('node:test');
const { normalizeIsbn, isbnFromIdentifiers, isbnFromDcIdentifiers } = require('../src/shared/book-isbn.js');

test('normalizeIsbn: önekler, tireler ve boşluklar temizlenir', () => {
    assert.strictEqual(normalizeIsbn('urn:isbn:9789750800001'), '9789750800001');
    assert.strictEqual(normalizeIsbn('ISBN-13: 978-975-08-0000-1'), '9789750800001');
    assert.strictEqual(normalizeIsbn('978 975 0800001'), '9789750800001');
    assert.strictEqual(normalizeIsbn('0-975-08-000-X'), '097508000X');
    assert.strictEqual(normalizeIsbn(9789750800001), '9789750800001'); // sayı da kabul
});

test('normalizeIsbn: geçersiz şekiller null', () => {
    assert.strictEqual(normalizeIsbn('abc'), null);
    assert.strictEqual(normalizeIsbn('12345'), null);
    assert.strictEqual(normalizeIsbn(''), null);
    assert.strictEqual(normalizeIsbn(null), null);
    assert.strictEqual(normalizeIsbn(undefined), null);
});

test('isbnFromIdentifiers: scheme=ISBN öncelikli, düz dizeler de kabul', () => {
    assert.strictEqual(isbnFromIdentifiers([
        { scheme: 'DOI', identifier: '10.1000/xyz' },
        { scheme: 'ISBN', identifier: 'urn:isbn:9789750800001' },
    ]), '9789750800001');
    assert.strictEqual(isbnFromIdentifiers(['9789750800001']), '9789750800001');
    assert.strictEqual(isbnFromIdentifiers([{ identifier: '0-975-08-000-X' }]), '097508000X');
    assert.strictEqual(isbnFromIdentifiers([]), null);
    assert.strictEqual(isbnFromIdentifiers(null), null);
    assert.strictEqual(isbnFromIdentifiers('9789750800001'), null, 'dizi değilse null');
});

test('isbnFromDcIdentifiers: dize/dizi girdileri', () => {
    assert.strictEqual(isbnFromDcIdentifiers('urn:isbn:9789750800001'), '9789750800001');
    assert.strictEqual(isbnFromDcIdentifiers(['foo', '978-975-08-0000-1']), '9789750800001');
    assert.strictEqual(isbnFromDcIdentifiers([]), null);
    assert.strictEqual(isbnFromDcIdentifiers(undefined), null);
});
