// Not taslağı otomatik kaydı: debounce (tek yazma), sessiz yazma ve açık kaydetmenin
// bekleyen zamanlayıcıyı iptali. Gerçek PdfViewer metot gövdeleri kaynaktan alınır;
// yalnızca DOM ve alt sistemler sahtedir (jsdom gerekmez).
const assert = require('assert');
const test = require('node:test');
const { SCRIPT, methodSource } = require('./script-source.js');
const SharedNotes = require('../src/shared/notes.js');
const SharedHighlightColors = require('../src/shared/highlight-colors.js');

const DEBOUNCE = Number((SCRIPT.match(/const NOTE_DRAFT_DEBOUNCE_MS = (\d+);/) || [])[1]);
assert.ok(DEBOUNCE > 0 && DEBOUNCE <= 2000, `otomatik kayıt gecikmesi makul değil: ${DEBOUNCE}`);
const WAIT = DEBOUNCE + 250;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Metot gövdeleri `document` gibi serbest adları kullanır: parametreyle bağla.
function methodsFor(doc) {
    const src = [
        methodSource('#scheduleNoteDraftSave'),
        methodSource('#saveNoteFromInput'),
        'return { scheduleNoteDraftSave, saveNoteFromInput };',
    ].join('\n');
    return new Function('document', 'SharedNotes', 'SharedHighlightColors', 'NOTE_DRAFT_DEBOUNCE_MS', src)(
        doc, SharedNotes, SharedHighlightColors, DEBOUNCE
    );
}

function makeViewer(note = '') {
    const state = { saves: 0, applied: [], panels: 0 };
    const input = { value: '' };
    const doc = { getElementById: (id) => (id === 'note-input' ? input : null) };
    const methods = methodsFor(doc);
    const viewer = {
        _editingNoteGroup: 'g1',
        _activeColor: 'yellow',
        _currentPage: 1,
        _noteDraftTimer: null,
        _highlights: [{ page: 1, text: 'elma', groupId: 'g1', color: 'yellow', label: '', note }],
        _saveHighlights() { state.saves++; return true; },
        _applyStoredHighlights(page) { state.applied.push(page); },
        _renderNotesPanel() { state.panels++; },
        _scheduleNoteDraftSave: methods.scheduleNoteDraftSave,
        _saveNoteFromInput: methods.saveNoteFromInput,
    };
    return { viewer, state, input };
}

test('her tuş vuruşunda yazmaz; gecikmeden sonra son yazıyı bir kez kaydeder', async () => {
    const { viewer, state, input } = makeViewer();
    input.value = 'ilk';
    viewer._scheduleNoteDraftSave();
    input.value = 'ilk deneme';
    viewer._scheduleNoteDraftSave();

    assert.strictEqual(viewer._highlights[0].note, '', 'gecikme dolmadan yazdı');
    await sleep(WAIT);

    assert.strictEqual(viewer._highlights[0].note, 'ilk deneme', 'son yazı kaydedilmedi');
    assert.strictEqual(state.saves, 1, `beklenen 1 yazma, görülen ${state.saves}`);
    assert.deepStrictEqual(state.applied, [], 'otomatik kayıt sayfayı yeniden çizdi');
    assert.strictEqual(state.panels, 0, 'otomatik kayıt paneli yeniden çizdi');
    assert.strictEqual(input.value, 'ilk deneme', 'otomatik kayıt giriş metnine geri yazdı');
});

test('not değişmediyse otomatik kayıt yazmaz', async () => {
    const { viewer, state, input } = makeViewer('aynı not');
    input.value = 'aynı not';
    viewer._scheduleNoteDraftSave();
    await sleep(WAIT);
    assert.strictEqual(state.saves, 0, 'değişiklik yokken yazdı');
});

test('açık kaydetme bekleyen otomatik kaydı iptal eder', async () => {
    const { viewer, state, input } = makeViewer();
    input.value = 'elle kaydet';
    viewer._scheduleNoteDraftSave();
    viewer._saveNoteFromInput();

    assert.strictEqual(viewer._highlights[0].note, 'elle kaydet', 'açık kaydetme yazmadı');
    assert.strictEqual(state.saves, 1);
    assert.deepStrictEqual(state.applied, [1], 'açık kaydetme sayfayı yeniden çizmedi');

    await sleep(WAIT);
    assert.strictEqual(state.saves, 1, 'iptal edilen otomatik kayıt sonradan yazdı');
});
