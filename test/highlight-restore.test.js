// highlight-restore: kaydedilmiş vurguları sayfa metin katmanına geri uygular.
const assert = require('assert');
const test = require('node:test');
const { makeDocument } = require('./mini-dom.js');
const H = require('../src/shared/highlight-restore.js');

test('highlight-restore: highlightTextContent notepad rozetini kaldırır', () => {
    const { document } = makeDocument();
    const span = document.createElement('span');
    span.className = 'user-highlight';
    span.appendChild(document.createTextNode('merhaba dünya'));
    const badge = document.createElement('sup');
    badge.className = 'highlight-note-badge';
    badge.textContent = '1';
    span.appendChild(badge);
    const text = H.highlightTextContent(span);
    assert.strictEqual(text, 'merhaba dünya');
});

test('highlight-restore: boundaryCompactIndex metin düğümü', () => {
    const { document } = makeDocument();
    const div = document.createElement('div');
    div.className = 'textLayer';
    const textNode = document.createTextNode('merhaba dünya');
    div.appendChild(textNode);
    const nodeFilter = { SHOW_TEXT: 4 };
    const idx = H.boundaryCompactIndex(div, textNode, 3, document, nodeFilter);
    assert.strictEqual(idx, 3); // 'mer' = 3 non-space chars
});

test('highlight-restore: boundaryCompactIndex boşlukları atlar', () => {
    const { document } = makeDocument();
    const div = document.createElement('div');
    div.className = 'textLayer';
    const textNode = document.createTextNode('a b c');
    div.appendChild(textNode);
    const nodeFilter = { SHOW_TEXT: 4 };
    const idx = H.boundaryCompactIndex(div, textNode, 4, document, nodeFilter);
    // 'a b ' -> non-space: a, b = 2; offset 4 is the space after b
    assert.strictEqual(idx, 2);
});

test('highlight-restore: selectionCompactRange null girişler', () => {
    assert.strictEqual(H.selectionCompactRange(null, null, null, null), null);
    assert.strictEqual(H.selectionCompactRange({}, null, null, null), null);
});

test('highlight-restore: selectionCompactRange geçersiz aralık', () => {
    const { document } = makeDocument();
    const div = document.createElement('div');
    div.className = 'textLayer';
    div.appendChild(document.createTextNode('merhaba'));
    const range = { startContainer: div, startOffset: 0, endContainer: div, endOffset: 0 };
    const nodeFilter = { SHOW_TEXT: 4 };
    assert.strictEqual(H.selectionCompactRange(div, range, document, nodeFilter), null);
});

test('highlight-restore: applyStoredHighlights boş container', () => {
    const result = H.applyStoredHighlights({ container: null, highlights: [] }, 1);
    assert.ok(result.missing);
    assert.deepStrictEqual(result.missing, []);
});

test('highlight-restore: applyStoredHighlights eşleşme yok', () => {
    const { document } = makeDocument();
    const container = document.createElement('div');
    container.className = 'pdf-page-container';
    container.setAttribute('data-page', '1');
    const textLayer = document.createElement('div');
    textLayer.className = 'textLayer';
    const t = document.createTextNode('merhaba dünya');
    textLayer.appendChild(t);
    container.appendChild(textLayer);
    document.body.appendChild(container);

    const result = H.applyStoredHighlights(
        { container, highlights: [{ groupId: 'g1', text: 'yoksa', page: 1 }], document },
        1
    );
    assert.ok(Array.isArray(result.missing));
    assert.strictEqual(result.missing.length, 1);
    assert.strictEqual(result.missing[0], 'g1');
});

test('highlight-restore: makeAccessibleHighlight erişilebilirlik özellikleri', () => {
    const { document } = makeDocument();
    const el = document.createElement('span');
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
