const assert = require('node:assert/strict');
const test = require('node:test');
const L = require('../src/shared/library-search.js');

const books = [
    { id: 'b1', title: 'İlk Kitap', format: 'pdf', pages: ['test bir test', 'başka sayfa'] },
    { id: 'b2', title: 'İkinci Kitap', format: 'epub', pages: ['TEST üç', 'test dört test'] },
];

test('kitaplık geneli arama tüm kitaplarda eşleşme bulur, ilerleme ve kapanış çağrılır', async () => {
    const progress = [];
    const closed = [];
    const results = await L.searchLibrary({
        books,
        query: 'test',
        getTotalPages: async (b) => b.pages.length,
        getPageText: async (b, p) => b.pages[p - 1],
        closeBook: async (b) => { closed.push(b.id); },
        onProgress: (p) => progress.push(p),
    });
    assert.deepEqual(results.map(r => [r.bookId, r.page, r.matchCount]), [
        ['b1', 1, 2], ['b2', 1, 1], ['b2', 2, 2],
    ]);
    assert.equal(results[0].title, 'İlk Kitap');
    assert.equal(results[2].format, 'epub');
    assert.ok(results[0].excerpt.includes('test'));
    assert.deepEqual(progress, [
        { done: 1, total: 2, bookId: 'b1', found: 1 },
        { done: 2, total: 2, bookId: 'b2', found: 2 },
    ]);
    assert.deepEqual(closed, ['b1', 'b2']);
});

test('tam kelime seçeneği motor iletilir (betagamma reddedilir)', async () => {
    const results = await L.searchLibrary({
        books: [{ id: 'b3', pages: ['alpha betagamma delta'] }],
        query: 'beta',
        options: { wholeWord: true },
        getTotalPages: async (b) => b.pages.length,
        getPageText: async (b, p) => b.pages[p - 1],
    });
    assert.deepEqual(results, []);
});

test('iptal aramayı durdurur', async () => {
    const controller = new AbortController();
    await assert.rejects(L.searchLibrary({
        books,
        query: 'test',
        signal: controller.signal,
        getTotalPages: async (b) => b.pages.length,
        getPageText: async (b, p) => { controller.abort(); return b.pages[p - 1]; },
    }), (e) => e?.name === 'AbortError');
});

test('boş sorgu hiçbir kitabı okumaz', async () => {
    let reads = 0;
    const results = await L.searchLibrary({
        books,
        query: '  ',
        getTotalPages: async () => { reads++; return 2; },
        getPageText: async () => { reads++; return 'test'; },
    });
    assert.deepEqual(results, []);
    assert.equal(reads, 0);
});
