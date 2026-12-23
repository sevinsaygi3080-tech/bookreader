// SharedBookDoi: DOI normalize + EPUB/PDF tanımlayıcılarından çıkarım (saf testler).
const assert = require('assert');
const test = require('node:test');
const { normalizeDoi, doiFromIdentifiers, doiFromDcIdentifiers, parseDoiResponse } = require('../src/shared/book-doi.js');

test('normalizeDoi: https/dx.doi.org/doi: önekleri ve sondaki noktalama temizlenir', () => {
    assert.strictEqual(normalizeDoi('https://doi.org/10.5281/zenodo.25546885'), '10.5281/zenodo.25546885');
    assert.strictEqual(normalizeDoi('http://dx.doi.org/10.5281/zenodo.25546885.'), '10.5281/zenodo.25546885');
    assert.strictEqual(normalizeDoi('DOI: 10.5281/zenodo.25546885'), '10.5281/zenodo.25546885');
    assert.strictEqual(normalizeDoi('10.5281/zenodo.25546885'), '10.5281/zenodo.25546885');
});

test('normalizeDoi: geçersiz şekiller null', () => {
    assert.strictEqual(normalizeDoi('9789750800001'), null);
    assert.strictEqual(normalizeDoi('https://example.com/book'), null);
    assert.strictEqual(normalizeDoi('10.5281'), null);
    assert.strictEqual(normalizeDoi(''), null);
    assert.strictEqual(normalizeDoi(null), null);
});

test('doiFromIdentifiers: scheme=DOI öncelikli', () => {
    assert.strictEqual(doiFromIdentifiers([
        { identifier: '10.1000/other' },
        { scheme: 'DOI', identifier: 'https://doi.org/10.5281/zenodo.25546885' },
    ]), '10.5281/zenodo.25546885');
    assert.strictEqual(doiFromIdentifiers(['https://doi.org/10.5281/zenodo.25546885']), '10.5281/zenodo.25546885');
    assert.strictEqual(doiFromIdentifiers([]), null);
    assert.strictEqual(doiFromIdentifiers(null), null);
});

test('doiFromDcIdentifiers: dize/dizi girdileri', () => {
    assert.strictEqual(doiFromDcIdentifiers('https://doi.org/10.5281/zenodo.25546885'), '10.5281/zenodo.25546885');
    assert.strictEqual(doiFromDcIdentifiers(['urn:isbn:9789750800001', 'https://doi.org/10.5281/zenodo.25546885']), '10.5281/zenodo.25546885');
    assert.strictEqual(doiFromDcIdentifiers(undefined), null);
});

test('parseDoiResponse: DataCite (Zenodo) yanıtı', () => {
    const info = parseDoiResponse({
        data: { attributes: {
            titles: [{ title: 'Kerbelâ Öncesinde Kûfe' }],
            creators: [{ name: 'ŞAHBAZ, VEDAT' }],
            subjects: [{ subject: 'Kerbelâ' }],
        } },
    }, 'datacite');
    assert.deepStrictEqual(info, { title: 'Kerbelâ Öncesinde Kûfe', author: 'ŞAHBAZ, VEDAT', subjects: ['Kerbelâ'] });
});

test('parseDoiResponse: Crossref yedeği', () => {
    const info = parseDoiResponse({
        message: { title: ['Sample'], author: [{ given: 'Ada', family: 'Lovelace' }], subject: ['Computing'] },
    }, 'crossref');
    assert.deepStrictEqual(info, { title: 'Sample', author: 'Ada Lovelace', subjects: ['Computing'] });
    assert.strictEqual(parseDoiResponse({}, 'datacite'), null);
});
