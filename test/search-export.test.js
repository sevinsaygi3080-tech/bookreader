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
