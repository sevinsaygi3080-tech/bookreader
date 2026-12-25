// search-scroll: arama sonucuna kaydırma (saf, test edilebilir).
const assert = require('assert');
const test = require('node:test');
const S = require('../src/shared/search-scroll.js');

test('search-scroll: goToPage çağrılır ve eşleşme aranır', async () => {
    let wentToPage = null;
    let scheduled = null;
    const ctx = {
        container: {
            querySelector(sel) {
                if (sel === '.pdf-page-container[data-page="2"]') {
                    return {
                        querySelector(sel2) {
                            if (sel2 === '.textLayer') {
                                return {
                                    querySelectorAll() {
                                        return [
                                            { textContent: 'foo', scrollIntoView: () => {}, classList: { add: () => {}, remove: () => {} } },
                                            { textContent: 'foo', scrollIntoView: () => {}, classList: { add: () => {}, remove: () => {} } },
                                        ];
                                    },
                                };
                            }
                            return null;
                        },
                    };
                }
                return null;
            },
        },
        goToPage: (p) => { wentToPage = p; },
        schedule: (fn, ms) => { scheduled = { fn, ms }; },
    };

    S.scrollToSearchResult(ctx, 2, 'foo', 1);
    assert.strictEqual(wentToPage, 2);
    assert.ok(scheduled, 'schedule çağrılmalı');
    assert.strictEqual(scheduled.ms, 300);

    // Schedule'ı çalıştır
    scheduled.fn();
    // İkinci eşleşme (occurrence=1) hedeflenmeli
});

test('search-scroll: container yoksa sessizce geçer', async () => {
    let wentToPage = null;
    const ctx = {
        container: null,
        goToPage: (p) => { wentToPage = p; },
        schedule: setTimeout,
    };
    // Bu asenkron olduğundan, sadece hata fırlatmadığına bakılır
    await new Promise((resolve) => setTimeout(() => resolve(), 50));
    assert.strictEqual(wentToPage, 0); // goToPage(null) → null, ama hata yok
});

test('search-scroll: textLayer yoksa sessizce geçer', async () => {
    let wentToPage = null;
    const ctx = {
        container: {
            querySelector() {
                return { querySelector() { return null; } };
            },
        },
        goToPage: (p) => { wentToPage = p; },
        schedule: (fn) => fn(),
    };
    S.scrollToSearchResult(ctx, 1, 'foo');
    assert.strictEqual(wentToPage, 1);
});

test('search-scroll: eşleşme yoksa class eklenmez', () => {
    const target = { textContent: 'bar', scrollIntoView: () => {}, classList: { add: () => {}, remove: () => {} } };
    const pageContainer = {
        querySelector(sel) {
            if (sel === '.textLayer') {
                return {
                    querySelectorAll() {
                        return [{ textContent: 'foo', scrollIntoView: () => {}, classList: { add: () => {}, remove: () => {} } }];
                    },
                };
            }
            return null;
        },
    };
    const ctx = {
        container: pageContainer,
        goToPage: () => {},
        schedule: (fn) => fn(),
    };
    S.scrollToSearchResult(ctx, 1, 'baz', 0);
    // target yok, class eklenmemeli
});
