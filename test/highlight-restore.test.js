// highlight-restore: kaydedilmiş vurguları sayfa metin katmanına geri uygular.
const assert = require('assert');
const test = require('node:test');
const { setup, NodeFilter } = require('./mini-dom.js');
const H = require('../src/shared/highlight-restore.js');

test('highlight-restore: highlightTextContent notepad rozetini kaldırır', () => {
    const { doc } = setup('merhaba dünya');
    const span = doc.createElement('span');
    span.className = 'user-highlight';
    span.appendChild(doc.createTextNode('merhaba dünya'));
    const badge = doc.createElement('sup');
    badge.className = 'highlight-note-badge';
    badge.textContent = '1';
    span.appendChild(badge);
    const text = H.highlightTextContent(span);
    assert.strictEqual(text, 'merhaba dünya');
});

test('highlight-restore: boundaryCompactIndex metin düğümü', () => {
    const { doc, page, layer, NodeFilter } = setup('merhaba dünya');
    const textNode = layer.childNodes[0]; // span containing 'merhaba dünya'
    // Actually layer has span children; let's find the text node
    const span = layer.childNodes[0];
    const textNode = span.childNodes[0];
    const idx = H.boundaryCompactIndex(layer, textNode, 3, doc, NodeFilter);
    assert.strictEqual(idx, 3); // 'mer' = 3 non-space chars
});

test('highlight-restore: boundaryCompactIndex boşlukları atlar', () => {
    const { doc, layer, NodeFilter } = setup('a b c');
    const span = layer.childNodes[0];
    const textNode = span.childNodes[0];
    const idx = H.boundaryCompactIndex(layer, textNode, 4, doc, NodeFilter);
    // 'a b ' -> non-space: a, b = 2; offset 4 is the space after b
    assert.strictEqual(idx, 2);
});

test('highlight-restore: selectionCompactRange null girişler', () => {
    assert.strictEqual(H.selectionCompactRange(null, null, null, null), null);
    assert.strictEqual(H.selectionCompactRange({}, null, null, null), null);
});

test('highlight-restore: selectionCompactRange geçersiz aralık', () => {
    const { doc, layer, NodeFilter } = setup('merhaba');
    const range = { startContainer: layer, startOffset: 0, endContainer: layer, endOffset: 0 };
    assert.strictEqual(H.selectionCompactRange(layer, range, doc, NodeFilter), null);
});

test('highlight-restore: applyStoredHighlights boş container', () => {
    const result = H.applyStoredHighlights({ container: null, highlights: [] }, 1);
    assert.ok(result.missing);
    assert.deepStrictEqual(result.missing, []);
});

test('highlight-restore: applyStoredHighlights eşleşme yok', () => {
    const { doc, container, page, layer, NodeFilter } = setup('merhaba dünya');
    const result = H.applyStoredHighlights(
        { container, highlights: [{ groupId: 'g1', text: 'yoksa', page: 1 }], doc, NodeFilter },
        1
    );
    assert.ok(Array.isArray(result.missing));
    assert.strictEqual(result.missing.length, 1);
    assert.strictEqual(result.missing[0], 'g1');
});

test('highlight-restore: makeAccessibleHighlight erişilebilirlik özellikleri', () => {
    const { doc } = setup('x');
    const el = doc.createElement('span');
    let called = false;
    H.makeAccessibleHighlight(el, 'Test vurgu', (e) => { called = true; });
    assert.strictEqual(el.tabIndex, 0);
    assert.strictEqual(el.getAttribute('role'), 'button');
    assert.strictEqual(el.getAttribute('aria-label'), 'Test vurgu');

    // click
    const clickEvent = { stopPropagation: () => {} };
    el.listeners.click[0](clickEvent);
    assert.ok(called);

    // Enter key
    called = false;
    const keyEvent = { key: 'Enter', preventDefault: () => {}, stopPropagation: () => {} };
    el.listeners.keydown[0](keyEvent);
    assert.ok(called);
});
