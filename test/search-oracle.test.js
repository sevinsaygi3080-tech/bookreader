// Sabit arama senaryolarını (test/fixtures/search-oracle.json) gerçek modüllerle doğrular.
// Beklenen sonuçlar dosyada tutulur; kod değişince oracle aynı kalır, sapma testi düşürür.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { searchPages } = require('../src/shared/search-pages.js');

const oracle = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'search-oracle.json'), 'utf8'));

test('search oracle şeması ve sayfa sayısı', () => {
    assert.equal(oracle.version, 1);
    assert.ok(Array.isArray(oracle.pages) && oracle.pages.length > 0);
    assert.ok(Array.isArray(oracle.scenarios) && oracle.scenarios.length > 0);
    const ids = oracle.scenarios.map((item) => item.id);
    assert.equal(new Set(ids).size, ids.length, 'senaryo kimlikleri benzersiz olmalı');
});

for (const scenario of oracle.scenarios) {
    test(`search oracle: ${scenario.id}`, async () => {
        const readPages = [];
        const ctx = {
            totalPages: oracle.pages.length,
            textCache: new Map(),
            logger: { log: () => {} },
            validateFn: () => ({ valid: true }),
            getPageText: async (pageNum) => {
                readPages.push(pageNum);
                return oracle.pages[pageNum - 1];
            },
        };
        const results = await searchPages(ctx, scenario.query, scenario.options || {});
        assert.deepEqual(
            results.map((result) => result.page),
            scenario.expected.pages
        );
        assert.deepEqual(
            results.map((result) => result.totalMatches),
            scenario.expected.matchCounts
        );
        results.forEach((result) => {
            assert.equal(result.matches.length, result.totalMatches);
            assert.equal(result.pageText, oracle.pages[result.page - 1]);
        });
        if (!String(scenario.query).trim()) assert.equal(readPages.length, 0, 'boş sorgu sayfa okumamalı');
    });
}
