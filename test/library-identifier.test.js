// Düzenleme panelindeki DOI/ISBN girdisinin normalize edilmesi (saf test).
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const code = fs.readFileSync(path.join(ROOT, 'src/renderer/library.js'), 'utf8');
const ctx = {
    window: {
        SharedBookDoi: require('../src/shared/book-doi.js'),
        SharedBookIsbn: require('../src/shared/book-isbn.js'),
    },
    globalThis: {},
    console,
};
vm.createContext(ctx);
vm.runInContext(code + '\n;this.BookLibrary = BookLibrary;', ctx);
const parseIdentifier = (v) => JSON.parse(JSON.stringify(ctx.BookLibrary.parseIdentifier(v) ?? null));

test('parseIdentifier: DOI bağlantısı ve çıplak DOI', () => {
    assert.deepStrictEqual(parseIdentifier('https://doi.org/10.5281/zenodo.25546885'),
        { type: 'doi', value: '10.5281/zenodo.25546885' });
    assert.deepStrictEqual(parseIdentifier('doi:10.5281/zenodo.25546885'),
        { type: 'doi', value: '10.5281/zenodo.25546885' });
});

test('parseIdentifier: ISBN ve geçersiz girdi', () => {
    assert.deepStrictEqual(parseIdentifier('978-975-08-0000-1'),
        { type: 'isbn', value: '9789750800001' });
    assert.strictEqual(parseIdentifier('rastgele metin'), null);
    assert.strictEqual(parseIdentifier(''), null);
});
