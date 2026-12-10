// Karantinaya alınan bozuk vurgu kaydı için görünür kurtarma: panel satırı + kurtarma metodu.
// Gerçek metot gövdeleri kaynaktan alınır; DOM mini-dom'dur (jsdom gerekmez).
const assert = require('assert');
const test = require('node:test');
const { makeDocument } = require('./mini-dom.js');
const { methodSource } = require('./script-source.js');
const SharedHighlightStore = require('../src/shared/highlight-store.js');

function makeStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        map,
        get length() { return map.size; },
        key(i) { return [...map.keys()][i] ?? null; },
        getItem(key) { return map.has(key) ? map.get(key) : null; },
        setItem(key, value) { map.set(key, String(value)); },
        removeItem(key) { map.delete(key); },
    };
}

const buildRecover = new Function('SharedHighlightStore', 'localStorage', `${methodSource('recoverQuarantinedHighlights')}
return recoverQuarantinedHighlights;`);

function makeViewer(storage, initialHighlights = []) {
    const state = {
        highlights: initialHighlights,
        loadFailed: true,
        saves: 0,
        applied: [],
        panels: 0,
        status: '',
    };
    const viewer = {
        _bookId: 'b1',
        _pagesRendered: new Set([1]),
        _saveHighlights() {
            state.saves++;
            return true;
        },
        _applyStoredHighlights(page) { state.applied.push(page); },
        _renderNotesPanel() { state.panels++; },
        _setNotesStatus(text) { state.status = text || ''; },
    };
    Object.defineProperty(viewer, '_highlights', {
        get: () => state.highlights,
        set: (v) => { state.highlights = v; },
    });
    Object.defineProperty(viewer, '_highlightsLoadFailed', {
        get: () => state.loadFailed,
        set: (v) => { state.loadFailed = v; },
    });
    const recover = buildRecover(SharedHighlightStore, storage);
    return { viewer, state, run: () => recover.call(viewer) };
}

test('karantinadaki okunabilir vurgular kurtarılır, kayıt yeniden yazılır', () => {
    const raw = '[{"page":1,"text":"a","groupId":"g1","note":"n1"},{"page":1,"text":"b","groupId":"g2"},{"page":2,"tex';
    const storage = makeStorage({ 'pdf-highlights-broken-b1-200': raw, 'pdf-highlights-b1': raw });
    const { viewer, state, run } = makeViewer(storage);
    const count = run();
    assert.strictEqual(count, 2, 'kurtarılan vurgu sayısı yanlış');
    assert.deepStrictEqual(state.highlights.map(h => h.groupId), ['g1', 'g2']);
    assert.strictEqual(state.highlights[0].note, 'n1', 'not kurtarılmadı');
    assert.strictEqual(state.loadFailed, false, 'kayıt hatası bayrağı temizlenmedi');
    assert.strictEqual(state.saves, 1, 'kurtarılan kayıt yazılmadı');
    assert.deepStrictEqual(state.applied, [1], 'sayfa yeniden çizilmedi');
    assert.strictEqual(state.panels, 1, 'panel yenilenmedi');
    assert.strictEqual(state.status, 'Vurgular karantinadan kurtarıldı.');
    assert.ok(storage.map.has('pdf-highlights-broken-b1-200'), 'karantina kopyası silinmemeli');
    assert.ok(storage.map.get('pdf-highlights-b1').startsWith('[{"page":1'), 'kurtarılan liste yazılmadı');
});

test('kurtarılacak kayıt yoksa hiçbir şey yazılmaz, durum bildirilir', () => {
    const storage = makeStorage({ 'pdf-highlights-broken-b1-300': '[{"foo":1}]' });
    const { viewer, state, run } = makeViewer(storage, [{ page: 1, text: 'kalan', groupId: 'g9' }]);
    const count = run();
    assert.strictEqual(count, 0);
    assert.deepStrictEqual(state.highlights.map(h => h.groupId), ['g9'], 'liste değişmemeli');
    assert.strictEqual(state.loadFailed, true, 'karantina durumu korunmalı');
    assert.strictEqual(state.saves, 0, 'boş kurtarma yazmamalı');
    assert.strictEqual(state.status, 'Karantinada kurtarılabilir vurgu yok.');
});

test('kimliksiz kurtarılan vurguya deterministik kimlik verilir', () => {
    const storage = makeStorage({ 'pdf-highlights-broken-b1-400': '[{"page":1,"text":"eski"}]' });
    const { state, run } = makeViewer(storage);
    assert.strictEqual(run(), 1);
    assert.strictEqual(state.highlights[0].groupId, 'h-legacy-1-0');
});

test('panel satırı kurtarma düğmesi taşır ve tıklanınca kurtarmayı çağırır', () => {
    const doc = makeDocument();
    const rowFn = new Function('document', `${methodSource('#quarantineRow')}
return quarantineRow;`)(doc);
    let calls = 0;
    const row = rowFn.call({ recoverQuarantinedHighlights: () => { calls++; } });
    assert.strictEqual(row.className, 'note-item quarantine');
    const button = row.childNodes.find((node) => node.tagName === 'BUTTON');
    assert.ok(button, 'kurtarma düğmesi yok');
    assert.strictEqual(button.id, 'notes-recover-btn');
    assert.strictEqual(button.textContent, 'Kurtarmayı dene');
    button.listeners.click[0]();
    assert.strictEqual(calls, 1, 'düğme kurtarmayı çağırmadı');
    assert.ok(String(row.textContent).includes('Bozuk vurgu kaydı karantinada.'), 'satır açıklaması yok');
});
