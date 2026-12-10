// SharedOpenFlow: açılış hedef planı (saf birim testleri).
const assert = require('assert');
const test = require('node:test');
const F = require('../src/shared/open-flow.js');

test('open-flow: spineHrefAt 1 tabanlıdır ve geçersizlerde null döner', () => {
    const hrefs = ['a.xhtml', 'b.xhtml'];
    assert.strictEqual(F.spineHrefAt(hrefs, 1), 'a.xhtml');
    assert.strictEqual(F.spineHrefAt(hrefs, 2), 'b.xhtml');
    assert.strictEqual(F.spineHrefAt(hrefs, 3), null);
    assert.strictEqual(F.spineHrefAt(hrefs, 0), null);
    assert.strictEqual(F.spineHrefAt(hrefs, 1.5), null);
    assert.strictEqual(F.spineHrefAt(null, 1), null);
    assert.strictEqual(F.spineHrefAt(['', 'x'], 1), null);
});

test('open-flow: planOpenTarget — sayfa önceliği ve biçim dalları', () => {
    const hrefs = ['a.xhtml', 'b.xhtml', 'c.xhtml'];
    assert.deepStrictEqual(
        F.planOpenTarget({ format: 'pdf', target: { page: 7 } }),
        [{ kind: 'page', page: 7 }],
    );
    assert.deepStrictEqual(
        F.planOpenTarget({ format: 'epub', target: { page: 2 }, spineHrefs: hrefs }),
        [{ kind: 'href', href: 'b.xhtml' }],
    );
    // Sayfa varsa CFI'a bakılmaz (mevcut öncelik)
    assert.deepStrictEqual(
        F.planOpenTarget({ format: 'epub', target: { page: 1, cfi: 'epubcfi(/6/8!/2)' }, spineHrefs: hrefs }),
        [{ kind: 'href', href: 'a.xhtml' }],
    );
    // TRT dışı sayfa: href yoksa adım üretilmez ve CFI'a düşülmez
    assert.deepStrictEqual(
        F.planOpenTarget({ format: 'epub', target: { page: 99, cfi: 'epubcfi(/6/8!/2)' }, spineHrefs: hrefs }),
        [],
    );
});

test('open-flow: planOpenTarget — CFI dalı yalnızca EPUB ve sayfasız hedefte', () => {
    assert.deepStrictEqual(
        F.planOpenTarget({ format: 'epub', target: { cfi: 'epubcfi(/6/8!/2)' } }),
        [{ kind: 'cfi', cfi: 'epubcfi(/6/8!/2)' }],
    );
    assert.deepStrictEqual(F.planOpenTarget({ format: 'pdf', target: { cfi: 'x' } }), []);
    assert.deepStrictEqual(F.planOpenTarget({ format: 'epub', target: { page: 0, cfi: 'c' } }), [{ kind: 'cfi', cfi: 'c' }], 'page=0 sayfa sayılmaz, CFI dalına düşer');
    assert.deepStrictEqual(F.planOpenTarget({ format: 'epub', target: {} }), []);
    assert.deepStrictEqual(F.planOpenTarget({}), []);
    assert.deepStrictEqual(F.planOpenTarget(), []);
});

test('open-flow: planOpenTarget — vurgu odağı gezinmeden sonra eklenir', () => {
    assert.deepStrictEqual(
        F.planOpenTarget({ format: 'pdf', target: { page: 3, highlight: 'g-1' } }),
        [{ kind: 'page', page: 3 }, { kind: 'focus-pdf-highlight', groupId: 'g-1' }],
    );
    assert.deepStrictEqual(
        F.planOpenTarget({ format: 'epub', target: { cfi: 'epubcfi(/6/4!/2)', highlight: 'epubcfi(/6/4!/2)' } }),
        [{ kind: 'cfi', cfi: 'epubcfi(/6/4!/2)' }, { kind: 'focus-epub-highlight', cfi: 'epubcfi(/6/4!/2)' }],
    );
    assert.deepStrictEqual(
        F.planOpenTarget({ format: 'pdf', target: { highlight: 'g-2' } }),
        [{ kind: 'focus-pdf-highlight', groupId: 'g-2' }],
        'yalnızca vurgu hedefi de çalışır',
    );
    assert.deepStrictEqual(F.planOpenTarget({ format: 'pdf', target: { highlight: '' } }), []);
    assert.deepStrictEqual(F.planOpenTarget({ format: 'epub', target: { highlight: 42 } }), [], 'metin olmayan highlight yok sayılır');
});

test('open-flow: epubHighlightForPosition eşleşme/boş durumları', () => {
    const highlights = [{ cfi: 'epubcfi(/6/4!/2)' }, { cfi: 'epubcfi(/6/8!/2)' }];
    assert.strictEqual(F.epubHighlightForPosition({ cfi: 'epubcfi(/6/8!/2)' }, highlights), 'epubcfi(/6/8!/2)');
    assert.strictEqual(F.epubHighlightForPosition({ cfi: 'epubcfi(/6/99!/2)' }, highlights), null);
    assert.strictEqual(F.epubHighlightForPosition({}, highlights), null);
    assert.strictEqual(F.epubHighlightForPosition(null, highlights), null);
    assert.strictEqual(F.epubHighlightForPosition({ cfi: 'x' }, null), null);
    assert.strictEqual(F.epubHighlightForPosition({ cfi: 'x' }, []), null);
});
