// Sabit arama senaryolarını (test/fixtures/search-oracle.json) gerçek modüllerle doğrular.
// Aynı senaryolar PDF sayfa metni, EPUB XHTML bölümü ve OCR katmanlı sayfa üzerinde koşar;
// beklenen sonuçlar dosyada tutulur, kod değişince oracle aynı kalır, sapma testi düşürür.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { searchPages } = require('../src/shared/search-pages.js');
const { stripMarkup } = require('../src/shared/text.js');
const { validateSearchResults } = require('../src/shared/search-validation.js');

const oracle = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'search-oracle.json'), 'utf8'));
const SOURCES = [
    { name: 'pdf', pages: () => oracle.pages },
    { name: 'epub', pages: () => oracle.epubSections.map(stripMarkup) },
    { name: 'ocr', pages: () => oracle.ocrPages },
];

test('search oracle şeması ve kaynak uzunlukları', () => {
    assert.equal(oracle.version, 2);
    assert.ok(Array.isArray(oracle.pages) && oracle.pages.length > 0);
    assert.ok(Array.isArray(oracle.epubSections) && oracle.epubSections.length === oracle.pages.length);
    assert.ok(Array.isArray(oracle.ocrPages) && oracle.ocrPages.length === oracle.pages.length);
    assert.ok(Array.isArray(oracle.scenarios) && oracle.scenarios.length > 0);
    const ids = oracle.scenarios.map((item) => item.id);
    assert.equal(new Set(ids).size, ids.length, 'senaryo kimlikleri benzersiz olmalı');
});

test('EPUB XHTML bölümleri düz metne çevrilir', () => {
    assert.equal(stripMarkup(oracle.epubSections[0]), oracle.pages[0]);
    assert.equal(stripMarkup(oracle.epubSections[1]), oracle.pages[1]);
    assert.equal(stripMarkup('<script>x</script><p> Merhaba &amp; dünya </p>'), 'Merhaba & dünya');
});

for (const source of SOURCES) {
    for (const scenario of oracle.scenarios) {
        test(`search oracle [${source.name}]: ${scenario.id}`, async () => {
            const pages = source.pages();
            const readPages = [];
            const ctx = {
                totalPages: pages.length,
                textCache: new Map(),
                logger: { log: () => {} },
                validateFn: () => ({ valid: true }),
                getPageText: async (pageNum) => {
                    readPages.push(pageNum);
                    return pages[pageNum - 1];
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
                assert.equal(result.pageText, pages[result.page - 1]);
            });
            if (!String(scenario.query).trim()) assert.equal(readPages.length, 0, 'boş sorgu sayfa okumamalı');

            // Ana sürecin günlüklemede kullandığı doğrulama aynı sonuçları kabul etmeli.
            assert.deepEqual(
                validateSearchResults(scenario.query, results.map((r) => ({ page: r.page, text: r.pageText }))),
                []
            );
        });
    }
}
