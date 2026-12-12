// Sayfadaki vurguya tıklama: her vurgu menü açar; notsuz vurguda ilk madde "Not ekle" olur.
// Gerçek PdfViewer metot gövdeleri kaynaktan alınır; DOM mini-dom'dur (jsdom gerekmez).
const assert = require('assert');
const test = require('node:test');
const { makeDocument } = require('./mini-dom.js');
const { methodSource } = require('./script-source.js');

function makeViewer(note = '') {
    const doc = makeDocument();
    const calls = { tabs: [], opened: [], deleted: [] };
    const src = [
        methodSource('#handleHighlightClick'),
        methodSource('#showHighlightMenu'),
        methodSource('#closeHighlightMenu'),
        methodSource('showHighlightMenuAt'),
        'return { handleHighlightClick, showHighlightMenu, closeHighlightMenu, showHighlightMenuAt };',
    ].join('\n');
    // `confirm` bilinçli olarak verilmez: menü akışında çağrılırsa test ReferenceError ile düşer.
    const fns = new Function('document', 'window', 'openSidebarTab', 'SharedDeepLink', 'navigator', src)(
        doc,
        { innerWidth: 1000, innerHeight: 800 },
        (name) => calls.tabs.push(name),
        { build: () => 'epubviewer://vurgu' },
        { clipboard: { writeText: () => Promise.resolve() } }
    );
    const viewer = {
        _bookId: 'b1',
        _highlights: [{ page: 1, text: 'elma', groupId: 'g1', color: 'yellow', note }],
        _highlightMenu: null,
        _openNoteEditor: (id) => calls.opened.push(id),
        _deleteHighlightGroup: (id) => calls.deleted.push(id),
        _handleHighlightClick: fns.handleHighlightClick,
        _showHighlightMenu: fns.showHighlightMenu, // #handleHighlightClick bunu çağırır
        _showHighlightMenuAt: fns.showHighlightMenuAt,
        _closeHighlightMenu: fns.closeHighlightMenu,
    };
    return { viewer, calls };
}

const menuTexts = (viewer) => viewer._highlightMenu.childNodes.map((node) => node.textContent);

test('notsuz vurguya tıklama menü açar, ilk madde "Not ekle" olur', () => {
    const { viewer, calls } = makeViewer('');
    viewer._handleHighlightClick('g1', 1, { clientX: 10, clientY: 10 });
    assert.ok(viewer._highlightMenu, 'menü açılmadı (bloklayan onay kaldırılmadı mı?)');
    assert.strictEqual(viewer._highlightMenu.getAttribute('role'), 'menu', 'menü rolü yok');
    assert.deepStrictEqual(menuTexts(viewer), ['Not ekle', 'Bağlantıyı kopyala', 'Vurguyu sil']);
    assert.deepStrictEqual(calls.deleted, [], 'menü açılırken silme yapıldı');
});

test('notlu vurguda ilk madde "Notu aç" olur', () => {
    const { viewer } = makeViewer('önemli');
    viewer._handleHighlightClick('g1', 1, { clientX: 10, clientY: 10 });
    assert.deepStrictEqual(menuTexts(viewer), ['Notu aç', 'Bağlantıyı kopyala', 'Vurguyu sil']);
});

test('sağ tık yolu (showHighlightMenuAt) aynı menüyü açar', () => {
    const { viewer } = makeViewer('önemli');
    assert.strictEqual(viewer._showHighlightMenuAt('g1', 5, 5), true);
    assert.deepStrictEqual(menuTexts(viewer), ['Notu aç', 'Bağlantıyı kopyala', 'Vurguyu sil']);
    assert.strictEqual(viewer._showHighlightMenuAt('yok', 5, 5), false, 'olmayan grupta menü açılmamalı');
});

test('aynı aralıktaki iki not ayrı satır olur; silme ikisini birden kaldırır', () => {
    const { viewer, calls } = makeViewer('');
    viewer._highlights.push({ page: 1, text: 'armut', groupId: 'g2', color: 'yellow', note: 'ikinci' });
    const click = { clientX: 10, clientY: 10, currentTarget: { dataset: { groups: 'g1 g2' } } };
    viewer._handleHighlightClick('g1', 1, click);
    assert.deepStrictEqual(menuTexts(viewer),
        ['Not ekle: elma', 'Notu aç: armut', 'Bağlantıyı kopyala', 'Vurguyu sil']);
    viewer._highlightMenu.childNodes[1].listeners.click[0]({ stopPropagation() {} });
    assert.deepStrictEqual(calls.opened, ['g2'], 'seçilen not açılmadı');
    viewer._handleHighlightClick('g1', 1, click);
    viewer._highlightMenu.childNodes[3].listeners.click[0]({ stopPropagation() {} });
    assert.deepStrictEqual(calls.deleted, [['g1', 'g2']], 'silme iki kimliği birlikte vermedi');
});

test('"Not ekle" not düzenleyicisini açar ve menüyü kapatır', () => {
    const { viewer, calls } = makeViewer('');
    viewer._handleHighlightClick('g1', 1, { clientX: 10, clientY: 10 });
    viewer._highlightMenu.childNodes[0].listeners.click[0]({ stopPropagation() {} });
    assert.deepStrictEqual(calls.tabs, ['notes'], 'Notlar sekmesi açılmadı');
    assert.deepStrictEqual(calls.opened, ['g1'], 'not düzenleyici açılmadı');
    assert.strictEqual(viewer._highlightMenu, null, 'menü kapanmadı');
});
