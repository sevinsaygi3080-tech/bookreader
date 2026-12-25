// search-pages: PDF sayfa arama döngüsü (saf, test edilebilir, DOM/pdf.js bağımlılığı yok).
const assert = require('assert');
const test = require('node:test');
const P = require('../src/shared/search-pages.js');

test('search-pages: boş sorgu veya eksik callback → boş sonuç', async () => {
    const r1 = await P.searchPages({ totalPages: 5, getPageText: async () => 'merhaba' }, '');
    assert.deepStrictEqual(r1, []);

    const r2 = await P.searchPages({ totalPages: 5 }, 'merhaba');
    assert.deepStrictEqual(r2, []);

    const r3 = await P.searchPages({ totalPages: 5, getPageText: async () => 'merhaba', findMatches: null }, 'merhaba');
    assert.deepStrictEqual(r3, []);
});

test('search-pages: tüm sayfaları tarar ve eşleşenleri toplar', async () => {
    const getPageText = async (p) => p === 2 ? 'merhaba dünya' : 'foobar';
    const findMatches = (text, query, queryLower) => {
        const re = new RegExp(queryLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
        const m = [...text.matchAll(re)];
        return m.map((mt) => ({ text: mt[0], index: mt.index }));
    };
    const r = await P.searchPages(
        { totalPages: 3, getPageText, findMatches },
        'merhaba'
    );
    assert.strictEqual(r.length, 1);
    assert.strictEqual(r[0].page, 2);
    assert.strictEqual(r[0].totalMatches, 1);
});

test('search-pages: metin önbelleğini kullanır (getPageText bir kez çağrılır)', async () => {
    let calls = 0;
    const getPageText = async (p) => { calls++; return p === 1 ? 'merhaba' : 'merhaba'; };
    const findMatches = (text, query, queryLower) => {
        const re = new RegExp(queryLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
        return [...text.matchAll(re)].map((mt) => ({ text: mt[0], index: mt.index }));
    };
    const r = await P.searchPages(
        { totalPages: 2, getPageText, findMatches },
        'merhaba'
    );
    assert.strictEqual(calls, 2, 'her sayfa bir kez okunur');
    assert.strictEqual(r.length, 2);
});

test('search-pages: signal iptalı → hata fırlatır', async () => {
    const signal = { aborted: true };
    const getPageText = async () => 'merhaba';
    const findMatches = (text) => [{ text: 'merhaba', index: 0 }];
    let threw = false;
    try {
        await P.searchPages(
            { totalPages: 10, getPageText, findMatches },
            'merhaba',
            { signal }
        );
    } catch (e) {
        threw = e.name === 'AbortError' || e.name === 'DOMException';
    }
    assert.ok(threw, 'AbortError fırlatılmalı');
});

test('search-pages: onProgress çağrılır', async () => {
    const progress = [];
    const getPageText = async (p) => 'merhaba';
    const findMatches = (text) => [{ text: 'merhaba', index: 0 }];
    await P.searchPages(
        { totalPages: 3, getPageText, findMatches },
        'merhaba',
        { onProgress: (p) => progress.push(p) }
    );
    assert.strictEqual(progress.length, 3);
    assert.strictEqual(progress[0].page, 1);
    assert.strictEqual(progress[2].page, 3);
});

test('search-pages: validateFn ile filtreleme', async () => {
    const getPageText = async () => 'merhaba dünya';
    const findMatches = (text, query, queryLower, { validateFn, pageNum }) => {
        if (validateFn && !validateFn('merhaba', query, pageNum, 0)) return [];
        return [{ text: 'merhaba', index: 0 }];
    };
    const r = await P.searchPages(
        { totalPages: 2, getPageText, findMatches, validateFn: (t, q, pn) => pn === 1 },
        'merhaba'
    );
    assert.strictEqual(r.length, 1);
    assert.strictEqual(r[0].page, 1);
});

test('search-pages: debug modu logger çağrısı', async () => {
    const logs = [];
    const getPageText = async () => 'merhaba';
    const findMatches = (text) => [{ text: 'merhaba', index: 0 }];
    await P.searchPages(
        { totalPages: 1, getPageText, findMatches, logger: { log: (m) => logs.push(m) } },
        'merhaba',
        { debug: true }
    );
    assert.ok(logs.some((l) => l.includes('Searching for')));
    assert.ok(logs.some((l) => l.includes('Found')));
});

test('search-pages: abortError türü', () => {
    const err = P.abortError();
    assert.strictEqual(err.name, 'AbortError');
    assert.strictEqual(err.message, 'Arama iptal edildi');
});
