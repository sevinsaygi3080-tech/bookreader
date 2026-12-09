const assert = require('assert');
const { toMarkdown, toCsv } = require('../src/shared/search-export.js');

const args = {
    query: 'test',
    book: 'Kitap "A"',
    results: [
        { page: 1, index: 1, text: 'test first' },
        { page: 2, index: 2, text: 'test "second"' },
    ],
};

const md = toMarkdown(args);
assert.ok(md.includes('# Arama Sonuçları — test'));
assert.ok(md.includes('Kitap: Kitap "A"'));
assert.ok(md.includes('## Sayfa 1'));
assert.ok(md.includes('test "second"'));
assert.ok(md.includes('Toplam: 2'));

const csv = toCsv(args);
assert.ok(csv.startsWith('page,index,text,book,query'));
assert.ok(csv.includes('"test ""second"""'), 'CSV kaçışı hatalı');
assert.ok(csv.includes('"Kitap ""A"""'));

console.log('ok  arama sonucu dışa aktarma: Markdown ve CSV');

const { toLibraryMarkdown, toLibraryCsv } = require('../src/shared/search-export.js');
const libArgs = {
    query: 'test',
    results: [
        { book: 'Kitap A', page: 2, index: 1, text: 'test ikinci' },
        { book: 'Kitap A', page: 1, index: 2, text: 'test ilk' },
        { book: 'Kitap "B"', page: 5, index: 3, text: 'test "ucuncu"' },
    ],
};
const libMd = toLibraryMarkdown(libArgs);
assert.ok(libMd.includes('# Arama Sonuçları (Kitaplık) — test'));
assert.ok(libMd.includes('## Kitap A'));
assert.ok(libMd.indexOf('## Kitap A') < libMd.indexOf('## Kitap "B"'));
assert.ok(libMd.indexOf('### Sayfa 1') < libMd.indexOf('### Sayfa 2'), 'sayfalar sıralı olmalı');
assert.ok(libMd.includes('Toplam: 3'));
const libCsv = toLibraryCsv(libArgs);
assert.ok(libCsv.startsWith('book,page,index,text,query'));
assert.ok(libCsv.includes('"Kitap ""B"""'), 'CSV kitap kaçışı hatalı');
assert.ok(libCsv.includes('"test ""ucuncu"""'));
assert.ok(toLibraryMarkdown({ query: 'x', results: [] }).includes('Toplam: 0'));
console.log('ok  kitaplık arama dışa aktarma: Markdown gruplama ve CSV');
