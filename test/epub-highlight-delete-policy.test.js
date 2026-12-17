// EPUB vurgu silme: tek politika — onay penceresi yok, son silme "Geri al" ile döner.
// Gerçek metot gövdeleri kaynaktan alınır (jsdom gerekmez).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const test = require('node:test');
const { makeDocument } = require('./mini-dom.js');
const { SCRIPT, methodSource } = require('./script-source.js');
const SharedEpubHighlights = require('../src/shared/epub-highlights.js');
const SharedHighlightTrash = require('../src/shared/highlight-trash.js');

const BUILD = new Function(
    'SharedEpubHighlights', 'SharedHighlightTrash', 'Storage', 'setEpubHighlightStatus', 'EpubViewer', 'window', 'document', 'PDF_UNDO_MS',
    [
        methodSource('#deleteEpubHighlight'),
        methodSource('#clearEpubUndo'),
        methodSource('undoEpubDelete'),
        methodSource('#renderEpubUndoAffordance'),
        'return { deleteEpubHighlight, clearEpubUndo, undoEpubDelete, renderEpubUndoAffordance };',
    ].join('\n')
);

// I18n mock for tests
const I18N_MOCK = {
    DICTS: {
        tr: {
            'notes.deleted': 'Vurgu silindi.',
            'notes.undo': 'Geri al',
            'notes.undo.done': 'Vurgu geri alındı.',
            'notes.color.empty': 'Seçili renkte vurgu yok.',
            'notes.search.empty': 'Aramada eşleşen not yok.',
            'notes.add': 'Not ekle',
            'notes.prompt': 'Vurgu notu:',
            'notes.empty': 'Henüz vurgu yok.',
        },
        en: {
            'notes.deleted': 'Highlight deleted.',
            'notes.undo': 'Undo',
            'notes.undo.done': 'Highlight restored.',
            'notes.color.empty': 'No highlights in the selected color.',
            'notes.search.empty': 'No matching notes.',
            'notes.add': 'Add note',
            'notes.prompt': 'Highlight note:',
            'notes.empty': 'No highlights yet.',
        }
    },
    DEFAULT_LANG: 'tr',
    t(key) { return this.DICTS[this.DEFAULT_LANG][key] || key; }
};

function makeStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        map,
        getItem(key) { return map.has(key) ? map.get(key) : null; },
        setItem(key, value) { map.set(key, String(value)); },
        removeItem(key) { map.delete(key); },
    };
}

function makeViewer(initialList = []) {
    const doc = makeDocument();
    const status = doc.createElement('div');
    status.className = 'notes-status';
    doc.querySelector = (sel) => (sel === '.sidebar .notes-status' ? status : null);
    const storage = makeStorage({ 'epub-highlights-b1': JSON.stringify(initialList) });
    const state = { undo: null, timer: null, renders: 0, errors: [], refreshed: 0 };
    // `confirm` bilinçli olarak verilmez: silme akışına geri gelirse test ReferenceError ile düşer.
    const fns = BUILD(
        SharedEpubHighlights,
        SharedHighlightTrash,
        storage,
        (text) => state.errors.push(text),
        { instance: { refreshHighlights() { state.refreshed++; } } },
        { I18n: I18N_MOCK },
        doc,
        12000
    );
    const viewer = {
        _renderEpubNotes() { state.renders++; },
        _deleteEpubHighlight: fns.deleteEpubHighlight,
        _clearEpubUndo: fns.clearEpubUndo,
        undoEpubDelete: fns.undoEpubDelete,
        _renderEpubUndoAffordance: fns.renderEpubUndoAffordance,
    };
    Object.defineProperty(viewer, '_epubUndo', {
        get: () => state.undo,
        set: (v) => { state.undo = v; },
    });
    Object.defineProperty(viewer, '_epubUndoTimer', {
        get: () => state.timer,
        set: (v) => { state.timer = v; },
    });
    return { viewer, state, storage, status };
}

const LIST = [
    { cfi: 'epubcfi(/6/2!/4/2:0)', text: 'ilk', color: 'yellow' },
    { cfi: 'epubcfi(/6/4!/4/2:0)', text: 'ikinci', color: 'green' },
];

test('EPUB silme onay sormaz, kaydı siler ve "Geri al" bağlantısı gösterir', () => {
    const { viewer, state, storage, status } = makeViewer(LIST);
    assert.strictEqual(viewer._deleteEpubHighlight('b1', LIST[0].cfi), true);
    assert.strictEqual(JSON.parse(storage.map.get('epub-highlights-b1')).length, 1, 'kayıt güncellenmedi');
    assert.strictEqual(state.undo.list.length, 2, 'geri alma kopyası tutulmadı');
    assert.strictEqual(state.renders, 1, 'not paneli yenilenmedi');
    assert.strictEqual(state.refreshed, 1, 'sayfa vurguları yenilenmedi');
    const undo = status.childNodes.find((n) => n.tagName === 'BUTTON');
    assert.ok(undo, 'Geri al düğmesi yok');
    assert.strictEqual(undo.id, 'epub-notes-undo-btn');
    assert.strictEqual(undo.textContent, 'Geri al');
    assert.ok(String(status.textContent).includes('Vurgu silindi.'), 'silme durumu yazılmadı');
    assert.deepStrictEqual(state.errors, [], 'hata bildirildi');
});

test('"Geri al" silinen EPUB vurgusunu geri yazar', () => {
    const { viewer, state, storage, status } = makeViewer(LIST);
    viewer._deleteEpubHighlight('b1', LIST[1].cfi);
    assert.strictEqual(viewer.undoEpubDelete(), true);
    assert.strictEqual(JSON.parse(storage.map.get('epub-highlights-b1')).length, 2, 'liste geri yazılmadı');
    assert.strictEqual(state.undo, null, 'bekleyen geri alma temizlenmedi');
    assert.strictEqual(state.timer, null, 'zamanlayıcı temizlenmedi');
    assert.strictEqual(status.textContent, 'Vurgu geri alındı.');
    assert.strictEqual(state.refreshed, 2, 'geri alma sonrası sayfa yenilenmedi');
});

test('"Geri al" süresi dolunca düğme durum satırından kalkar', () => {
    const { viewer, state, status } = makeViewer(LIST);
    viewer._deleteEpubHighlight('b1', LIST[0].cfi);
    assert.ok(status.childNodes.some((n) => n.tagName === 'BUTTON'), 'Geri al düğmesi yok');
    viewer._clearEpubUndo();
    assert.strictEqual(state.undo, null, 'bekleyen geri alma kalmadı');
    assert.strictEqual(status.childNodes.length, 0, 'durum satırı temizlenmedi');
});

test('olmayan vurgu silinmez, kayıt yazılmaz', () => {
    const { viewer, state, storage } = makeViewer(LIST);
    assert.strictEqual(viewer._deleteEpubHighlight('b1', 'yok'), false);
    assert.strictEqual(JSON.parse(storage.map.get('epub-highlights-b1')).length, 2);
    assert.strictEqual(state.undo, null);
    assert.strictEqual(state.renders, 0);
});

test('bozuk kayıtta silme yapılmaz, hata bildirilir', () => {
    const { viewer, state, storage } = makeViewer();
    storage.map.set('epub-highlights-b1', '{bozuk');
    assert.strictEqual(viewer._deleteEpubHighlight('b1', LIST[0].cfi), false);
    assert.strictEqual(storage.map.get('epub-highlights-b1'), '{bozuk', 'bozuk kayıt üzerine yazıldı');
    assert.strictEqual(state.errors.length, 1, 'hata bildirilmedi');
});

test('kaynakta vurgu silmede confirm() kalmadı', () => {
    assert.ok(!SCRIPT.includes("confirm('Bu vurgu silinsin mi?'"), 'EPUB vurgu silmede confirm() var');
    assert.ok(!SCRIPT.includes("confirm('Tüm vurgular silinsin mi?'"), 'tümünü silmede confirm() var');
    assert.ok(fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'epub-viewer.js'), 'utf8').includes('if (!this.#highlightDeleteHandler?.(key, cfi)) return;'),
        'sayfa tıklaması tek silme yoluna bağlı değil');
});
