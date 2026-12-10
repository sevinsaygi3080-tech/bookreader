// SharedSearchState: arama durumu kararları (saf birim testleri).
const assert = require('assert');
const test = require('node:test');
const S = require('../src/shared/search-state.js');

test('search-state: capResults üst sınıra kırpar, dizi değilse boş döner', () => {
    assert.strictEqual(S.MAX_RESULTS, 200);
    const many = Array.from({ length: 250 }, (_, i) => ({ page: i }));
    assert.strictEqual(S.capResults(many).length, 200);
    assert.strictEqual(S.capResults(many, 3).length, 3);
    assert.deepStrictEqual(S.capResults(null), []);
    assert.deepStrictEqual(S.capResults('metin'), []);
    assert.deepStrictEqual(S.capResults([]), []);
});

test('search-state: initialIndex ve hasResults', () => {
    assert.strictEqual(S.initialIndex(5), 0);
    assert.strictEqual(S.initialIndex(1), 0);
    assert.strictEqual(S.initialIndex(0), -1);
    assert.strictEqual(S.initialIndex(-3), -1);
    assert.strictEqual(S.initialIndex(NaN), -1);
    assert.strictEqual(S.hasResults([{}]), true);
    assert.strictEqual(S.hasResults([]), false);
    assert.strictEqual(S.hasResults(null), false);
    assert.strictEqual(S.hasResults('x'), false);
});

test('search-state: counterText 1 tabanlıdır, kırpar ve 0/0 üretir', () => {
    assert.strictEqual(S.counterText(0, 12), '1/12');
    assert.strictEqual(S.counterText(11, 12), '12/12');
    assert.strictEqual(S.counterText(-1, 0), '0/0');
    assert.strictEqual(S.counterText(0, 0), '0/0');
    assert.strictEqual(S.counterText(-5, 4), '1/4', 'negatif indeks başa kırpılır');
    assert.strictEqual(S.counterText(99, 4), '4/4', 'taşan indeks sona kırpılır');
    assert.strictEqual(S.counterText(NaN, 3), '1/3');
    assert.strictEqual(S.counterText(0, NaN), '0/0');
    assert.strictEqual(S.counterText(2.9, 5), '3/5', 'ondalıklı indeks tabana iner');
});

test('search-state: activeSearch sonuç yoksa null (R6), varsa { results }', () => {
    const results = [{ page: 1 }];
    assert.deepStrictEqual(S.activeSearch(results), { results });
    assert.strictEqual(S.activeSearch([]), null);
    assert.strictEqual(S.activeSearch(null), null);
    assert.strictEqual(S.activeSearch(undefined), null);
});

test('search-state: clearedState ve planResults', () => {
    assert.deepStrictEqual(S.clearedState(), { query: '', results: [], index: -1 });
    const plan = S.planResults([{ cfi: 'a' }, { cfi: 'b' }]);
    assert.strictEqual(plan.results.length, 2);
    assert.strictEqual(plan.index, 0);
    assert.strictEqual(plan.hasResults, true);
    assert.strictEqual(plan.counter, '1/2');
    const empty = S.planResults([]);
    assert.deepStrictEqual(empty, { results: [], index: -1, hasResults: false, counter: '0/0' });
    const big = S.planResults(Array.from({ length: 500 }, () => ({})));
    assert.strictEqual(big.results.length, 200, 'planResults üst sınırı uygular');
    assert.strictEqual(S.planResults(null).hasResults, false);
});
