// Kalıcı arama metni endeksi (SharedSearchIndex): önbellek, sınır, geçersiz kılma
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const S = require('../src/shared/search-index.js');
const LS = require('../src/shared/library-search.js');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/index.html'), 'utf8');
const LIB = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/library.js'), 'utf8');

test('search-index: keyOf formatı ve sınırlar', () => {
    assert.strictEqual(S.keyOf('b1', 'hash1', 3), 'b1::hash1::3');
    assert.strictEqual(S.keyOf('b1', '', 1), 'b1::nohash::1');
    assert.ok(S.MAX_PAGES_PER_BOOK > 0);
    assert.ok(S.MAX_CHARS_PER_PAGE > 0);
});

test('search-index: memory store ile getPageText önbelleği çalışır', async () => {
    const store = S.createMemoryStore();
    const idx = S.createSearchIndex(store);
    let extractCalls = 0;
    const extract = async (page) => { extractCalls++; return `sayfa ${page} metni`; };

    const t1 = await idx.getPageText('b1', 'h1', 1, extract);
    const t2 = await idx.getPageText('b1', 'h1', 1, extract); // önbellekten
    assert.strictEqual(t1, 'sayfa 1 metni');
    assert.strictEqual(t2, 'sayfa 1 metni');
    assert.strictEqual(extractCalls, 1, 'ikinci okuma çıkarım yapmamalı');

    // farklı sayfa -> yeni çıkarım
    await idx.getPageText('b1', 'h1', 2, extract);
    assert.strictEqual(extractCalls, 2);

    // farklı hash -> ayrı önbellek (eski kayıt kullanılmaz)
    const t3 = await idx.getPageText('b1', 'h2', 1, extract);
    assert.strictEqual(extractCalls, 3);
    assert.strictEqual(t3, 'sayfa 1 metni');
});

test('search-index: metin kırpma sınırı uygulanır', async () => {
    const store = S.createMemoryStore();
    const idx = S.createSearchIndex(store);
    const longText = 'x'.repeat(S.MAX_CHARS_PER_PAGE + 5000);
    const t = await idx.getPageText('b1', 'h', 1, async () => longText);
    assert.strictEqual(t.length, S.MAX_CHARS_PER_PAGE);
});

test('search-index: invalidateBook önbelleği ve store kaydını temizler', async () => {
    const store = S.createMemoryStore();
    const idx = S.createSearchIndex(store);
    await idx.getPageText('b1', 'h1', 1, async () => 'metin1');
    await idx.getPageText('b1', 'h1', 2, async () => 'metin2');
    await idx.getPageText('b2', 'h1', 1, async () => 'metin3');
    assert.strictEqual(await store.get(S.keyOf('b1', 'h1', 1)), 'metin1');

    await idx.invalidateBook('b1', 'h1');
    assert.strictEqual(await store.get(S.keyOf('b1', 'h1', 1)), null, 'store temizlenmeli');
    assert.strictEqual(await store.get(S.keyOf('b1', 'h1', 2)), null);
    assert.strictEqual(await store.get(S.keyOf('b2', 'h1', 1)), 'metin3', 'diğer kitap kalmalı');

    // yeniden çıkarım çalışır
    let calls = 0;
    await idx.getPageText('b1', 'h1', 1, async () => { calls++; return 'yeni'; });
    assert.strictEqual(calls, 1);
});

test('search-index: clearCache oturum önbelleğini temizler (store korunur)', async () => {
    const store = S.createMemoryStore();
    const idx = S.createSearchIndex(store);
    await idx.getPageText('b1', 'h', 1, async () => 'a');
    idx.clearCache();
    let calls = 0;
    // clearCache sonrası store hâlâ dolu: çıkarım YENİDEN yapılmaz, store'dan okunur
    const t = await idx.getPageText('b1', 'h', 1, async () => { calls++; return 'b'; });
    assert.strictEqual(calls, 0, 'store korunduğu için çıkarım yapılmamalı');
    assert.strictEqual(t, 'a');
});

test('search-index: invalidateBook sonrası yeniden çıkarım (store da temiz)', async () => {
    const store = S.createMemoryStore();
    const idx = S.createSearchIndex(store);
    await idx.getPageText('b1', 'h', 1, async () => 'eski');
    await idx.invalidateBook('b1', 'h');
    let calls = 0;
    const t = await idx.getPageText('b1', 'h', 1, async () => { calls++; return 'yeni'; });
    assert.strictEqual(calls, 1, 'invalidate sonrası yeniden çıkarım');
    assert.strictEqual(t, 'yeni');
});

test('library-search: index parametresi ile önbellekli arama (tek çıkarım)', async () => {
    const store = S.createMemoryStore();
    const idx = S.createSearchIndex(store);
    let extractCalls = 0;
    const pageText = (page) => { extractCalls++; return `sayfa ${page}: merhaba dünya`; };

    const mkCtx = (index) => ({
        books: [{ id: 'b1', title: 'Test', format: 'pdf', fileHash: 'h1' }],
        query: 'merhaba',
        getTotalPages: async () => 2,
        getPageText: async (book, page) => pageText(page),
        index,
        logger: { log: () => {} },
    });

    // ilk arama: endeks boş, 2 sayfa çıkarılır
    const r1 = await LS.searchLibrary(mkCtx(idx));
    assert.strictEqual(r1.length, 2, '2 sayfa eşleşmeli');
    assert.strictEqual(extractCalls, 2);

    // ikinci arama: endeks dolu, çıkarım tekrarlanmaz
    const r2 = await LS.searchLibrary(mkCtx(idx));
    assert.strictEqual(r2.length, 2);
    assert.strictEqual(extractCalls, 2, 'tekrar aramada çıkarım yapılmamalı (endeks)');

    // endekssiz arama: her seferinde çıkarım
    extractCalls = 0;
    await LS.searchLibrary(mkCtx(null));
    assert.strictEqual(extractCalls, 2, 'endekssiz her aramada çıkarım');
});

test('search-index: kablo — index.html script etiketi ve library.js entegrasyonu tanımlı', () => {
    assert.ok(HTML.includes('../shared/search-index.js'), 'index.html script etiketi yok');
    assert.ok(LIB.includes('#getSearchIndex'), 'library.js endeks başlatma yok');
    assert.ok(LIB.includes('index,'), 'searchLibrary çağrısına index parametresi yok');
    assert.ok(LIB.includes('invalidateBook'), 'kitap silmede endeks temizliği yok');
    const lsr = fs.readFileSync(path.join(__dirname, '..', 'src/shared/library-search.js'), 'utf8');
    assert.ok(lsr.includes('index.getPageText'), 'library-search endeks kullanımı yok');
});
