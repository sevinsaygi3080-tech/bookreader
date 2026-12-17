// Kalıcı vurgu çöpü: 12 saniyelik "Geri al" penceresi kaçırılsa da silinen kayıt kalır.
// Gerçek PdfViewer/BookReaderApp metot gövdeleri ve gerçek çöp modülü koşar; DOM mini-dom'dur.
const assert = require('assert');
const test = require('node:test');
const { setup } = require('./mini-dom.js');
const { methodSource } = require('./script-source.js');
const SharedNotes = require('../src/shared/notes.js');
const SharedHighlightColors = require('../src/shared/highlight-colors.js');
const SharedEpubHighlights = require('../src/shared/epub-highlights.js');
const SharedHighlightTrash = require('../src/shared/highlight-trash.js');

// localStorage yerine geçen basit depo (getItem/setItem/removeItem).
function makeStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        map,
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v)),
        removeItem: (k) => map.delete(k),
    };
}

// ---- 1) Modül: ekle, oku, tek kaydı al, boşalt, kitap silinince temizle -----
test('çöp modülü kayıtları saklar, tek tek alır ve temizler', () => {
    const storage = makeStorage();
    const first = SharedHighlightTrash.add(storage, 'b1', 'pdf', [{ groupId: 'g1', text: 'elma' }]);
    const second = SharedHighlightTrash.add(storage, 'b1', 'pdf', [{ groupId: 'g2', text: 'armut' }]);
    assert.ok(first && second, 'çöp kaydı oluşmadı');
    assert.notStrictEqual(first.id, second.id);

    let entries = SharedHighlightTrash.load(storage, 'b1', 'pdf');
    assert.deepStrictEqual(entries.map((e) => e.id), [second.id, first.id], 'en yeni başta değil');
    assert.strictEqual(SharedHighlightTrash.load(storage, 'b2', 'pdf').length, 0, 'başka kitabın çöpü görünüyor');
    assert.strictEqual(SharedHighlightTrash.load(storage, 'b1', 'epub').length, 0, 'türler karıştı');

    const taken = SharedHighlightTrash.removeEntry(storage, 'b1', 'pdf', first.id);
    assert.strictEqual(taken.ok, true);
    assert.strictEqual(taken.entry.items[0].groupId, 'g1');
    assert.deepStrictEqual(SharedHighlightTrash.load(storage, 'b1', 'pdf').map((e) => e.id), [second.id]);
    assert.strictEqual(SharedHighlightTrash.removeEntry(storage, 'b1', 'pdf', 'yok').ok, false);

    assert.strictEqual(SharedHighlightTrash.clear(storage, 'b1', 'pdf'), 1);
    assert.strictEqual(SharedHighlightTrash.load(storage, 'b1', 'pdf').length, 0);

    SharedHighlightTrash.add(storage, 'b1', 'pdf', [{ groupId: 'g3', text: 'kiraz' }]);
    SharedHighlightTrash.add(storage, 'b1', 'epub', [{ cfi: 'cfi(1)', text: 'erik' }]);
    assert.strictEqual(SharedHighlightTrash.purgeBook(storage, 'b1'), 2, 'iki anahtar da temizlenmeli');
    assert.strictEqual(storage.map.size, 0);
});

test('çöp sınırı aşılınca en eski kayıt düşer, bozuk veri boş sayılır', () => {
    const storage = makeStorage();
    for (let i = 0; i < SharedHighlightTrash.MAX_ENTRIES + 5; i++) {
        SharedHighlightTrash.add(storage, 'b1', 'pdf', [{ groupId: `g${i}`, text: `t${i}` }]);
    }
    const entries = SharedHighlightTrash.load(storage, 'b1', 'pdf');
    assert.strictEqual(entries.length, SharedHighlightTrash.MAX_ENTRIES);
    assert.strictEqual(entries[0].items[0].groupId, `g${SharedHighlightTrash.MAX_ENTRIES + 4}`, 'en yeni kayıt başta değil');

    const broken = makeStorage({ [SharedHighlightTrash.storageKey('b9', 'pdf')]: '{bozuk' });
    assert.deepStrictEqual(SharedHighlightTrash.load(broken, 'b9', 'pdf'), []);
});

test('çöp modülü: yazma/okuma/silme hataları sessizce yutulur, eski depo biçimi çalışır', () => {
    // Yazma hatası: add null döner, depo boş kalır.
    const writeFail = makeStorage();
    writeFail.setItem = () => { throw new Error('kota'); };
    assert.strictEqual(SharedHighlightTrash.add(writeFail, 'b1', 'pdf', [{ groupId: 'g1', text: 'x' }]), null);
    assert.deepStrictEqual(SharedHighlightTrash.load(writeFail, 'b1', 'pdf'), []);

    // Okuma hatası: load boş liste sayılır.
    const readFail = makeStorage({ [SharedHighlightTrash.storageKey('b1', 'pdf')]: '[]' });
    readFail.getItem = () => { throw new Error('disk'); };
    assert.deepStrictEqual(SharedHighlightTrash.load(readFail, 'b1', 'pdf'), []);

    // Silme hatası: removeEntry ok:false ama kaydı yine de döndürür; kayıt kalır.
    const storage = makeStorage();
    const entry = SharedHighlightTrash.add(storage, 'b1', 'pdf', [{ groupId: 'g1', text: 'x' }]);
    storage.removeItem = () => { throw new Error('silinemedi'); };
    const taken = SharedHighlightTrash.removeEntry(storage, 'b1', 'pdf', entry.id);
    assert.strictEqual(taken.ok, false);
    assert.strictEqual(taken.entry.id, entry.id);
    assert.strictEqual(SharedHighlightTrash.load(storage, 'b1', 'pdf').length, 1, 'silinemeyen kayıt kalmalı');

    // Eski get/set/remove biçimi (getItem yok) da çalışır.
    const map = new Map();
    const legacy = {
        get: (k, d = null) => (map.has(k) ? map.get(k) : d),
        set: (k, v) => map.set(k, String(v)),
        remove: (k) => map.delete(k),
    };
    const e2 = SharedHighlightTrash.add(legacy, 'b2', 'pdf', [{ groupId: 'g9', text: 'y' }]);
    assert.ok(e2, 'eski biçimle kayıt oluşmadı');
    assert.strictEqual(SharedHighlightTrash.load(legacy, 'b2', 'pdf').length, 1);
    assert.strictEqual(SharedHighlightTrash.removeEntry(legacy, 'b2', 'pdf', e2.id).ok, true);
    assert.strictEqual(SharedHighlightTrash.load(legacy, 'b2', 'pdf').length, 0);
});

// ---- 2) PDF: silinen vurgu penceresi dolsa da çöpte kalır -------------------
const PDF_METHODS = [
    '#deleteHighlightGroup',
    '#rememberDeletedHighlights',
    '#scheduleUndoExpiry',
    '#clearUndo',
    '#renderUndoAffordance',
    '#renderNotesPanel',
    '#quarantineRow',
    '#renderTrash',
    '#setNotesStatus',
    'undoDeleteHighlights',
    'restoreTrashedHighlights',
    'clearTrash',
];

function buildPdf(storage, { bookId = 'b1', highlights = [], doc = null } = {}) {
    const names = PDF_METHODS.map((name) => name.replace(/^#/, ''));
    const source = [
        ...PDF_METHODS.map(methodSource),
        `return { ${names.join(', ')} };`,
    ].join('\n');
    const fns = new Function(
        'document',
        'window',
        'Storage',
        'SharedHighlightTrash',
        'SharedNotes',
        'SharedHighlightColors',
        'openSidebarTab',
        'SharedDeepLink',
        'navigator',
        'PDF_UNDO_MS',
        'setTimeout',
        'clearTimeout',
        source
    )(
        doc,
        { innerWidth: 1000, innerHeight: 800 },
        storage,
        SharedHighlightTrash,
        SharedNotes,
        SharedHighlightColors,
        () => {},
        { build: () => 'epubviewer://vurgu' },
        { clipboard: { writeText: () => Promise.resolve() } },
        12000,
        setTimeout,
        clearTimeout
    );

    const log = { saves: 0, applied: [] };
    const viewer = {
        _bookId: bookId,
        _highlights: highlights,
        _deletedHighlights: [],
        _undoTrashIds: [],
        _undoTimer: null,
        _editingNoteGroup: null,
        _notesFilter: 'all',
        _highlightsLoadFailed: false,
        _pagesRendered: new Set([1]),
        _saveHighlights() {
            log.saves++;
            return true;
        },
        _applyStoredHighlights(page) {
            log.applied.push(page);
        },
    };
    PDF_METHODS.forEach((name) => {
        const fn = name.replace(/^#/, '');
        viewer[name.startsWith('#') ? `_${fn}` : fn] = fns[fn];
    });
    return { viewer, log };
}

function pdfPanel() {
    const { doc } = setup('elma');
    const list = doc.createElement('div');
    const status = doc.createElement('div');
    doc.querySelector = (sel) => {
        if (sel === '.sidebar .notes-list') return list;
        if (sel === '.sidebar .notes-status') return status;
        return null;
    };
    doc.getElementById = () => null;
    doc.activeElement = null;
    return { doc, list, status };
}

test('PDF: silme çöpe yazılır, süre dolsa da kayıt kalır ve geri yüklenir', () => {
    const storage = makeStorage();
    const { doc, list, status } = pdfPanel();
    const { viewer, log } = buildPdf(storage, {
        doc,
        highlights: [
            { page: 1, text: 'elma', groupId: 'gA', note: 'nA', color: 'yellow' },
            { page: 1, text: 'armut', groupId: 'gB', note: '', color: 'green' },
        ],
    });

    viewer._deleteHighlightGroup('gA');
    assert.deepStrictEqual(viewer._highlights.map((h) => h.groupId), ['gB']);
    let trash = SharedHighlightTrash.load(storage, 'b1', 'pdf');
    assert.strictEqual(trash.length, 1, 'silme çöpe yazılmadı');
    assert.strictEqual(trash[0].items[0].groupId, 'gA');
    assert.ok(list.querySelector('.notes-trash'), 'panelde çöp bölümü yok');

    // 12 saniyelik pencere dolar: yalnız bellek kuyruğu düşer, çöp kalır.
    viewer._clearUndo();
    assert.strictEqual(viewer._deletedHighlights.length, 0, 'geri alma kuyruğu temizlenmedi');
    assert.strictEqual(SharedHighlightTrash.load(storage, 'b1', 'pdf').length, 1, 'süre dolunca çöp de kayboldu');

    // Yeniden açılış: aynı depo, boş kayıt listesi; çöp panelde görünür ve geri yüklenir.
    const reopened = buildPdf(storage, { doc });
    reopened.viewer._renderNotesPanel();
    const box = list.querySelector('.notes-trash');
    const row = box?.querySelector('.trash-item');
    assert.ok(row, 'yeniden açılışta çöp satırı yok');
    const restore = row.querySelector('button');
    assert.strictEqual(restore.textContent, 'Geri yükle');
    restore.listeners.click[0]();
    assert.deepStrictEqual(reopened.viewer._highlights.map((h) => h.groupId), ['gA'], 'vurgu geri yüklenmedi');
    assert.strictEqual(reopened.viewer._highlights[0].note, 'nA', 'not geri gelmedi');
    assert.deepStrictEqual(reopened.log.applied, [1], 'sayfa yeniden uygulanmadı');
    assert.strictEqual(reopened.log.saves, 1, 'geri yükleme kaydedilmedi');
    assert.strictEqual(SharedHighlightTrash.load(storage, 'b1', 'pdf').length, 0, 'çöp kaydı kaldı');
    assert.strictEqual(list.querySelector('.notes-trash'), null, 'çöp bölümü kalkmadı');
    assert.ok(String(status.textContent).includes('çöp kutusundan geri yüklendi'), 'durum bildirilmedi');
    assert.ok(log.saves >= 1);
});

test('PDF: geri al çöpten düşürür, çöpü boşalt çalışır', () => {
    const storage = makeStorage();
    const { doc, status } = pdfPanel();
    const { viewer } = buildPdf(storage, {
        doc,
        highlights: [{ page: 1, text: 'elma', groupId: 'gA', note: '', color: 'yellow' }],
    });

    viewer._deleteHighlightGroup('gA');
    assert.strictEqual(SharedHighlightTrash.load(storage, 'b1', 'pdf').length, 1);
    assert.strictEqual(viewer.undoDeleteHighlights(), true);
    assert.strictEqual(SharedHighlightTrash.load(storage, 'b1', 'pdf').length, 0, 'geri alınan kayıt çöpte kaldı');
    assert.strictEqual(status.textContent, 'Vurgu geri alındı.');

    viewer._deleteHighlightGroup('gA');
    assert.strictEqual(viewer.clearTrash(), 1);
    assert.strictEqual(SharedHighlightTrash.load(storage, 'b1', 'pdf').length, 0);
    assert.strictEqual(status.textContent, 'Çöp kutusu boşaltıldı.');

    // Tümünü sil de çöpe tek kayıt olarak yazılır.
    const all = buildPdf(storage, {
        doc,
        highlights: [
            { page: 1, text: 'elma', groupId: 'gA', note: '', color: 'yellow' },
            { page: 1, text: 'armut', groupId: 'gB', note: '', color: 'green' },
        ],
    });
    all.viewer._rememberDeletedHighlights(all.viewer._highlights.slice());
    const trash = SharedHighlightTrash.load(storage, 'b1', 'pdf');
    assert.strictEqual(trash.length, 1);
    assert.strictEqual(trash[0].items.length, 2);
    assert.strictEqual(trash[0].text, '2 vurgu');
});

test('PDF: karantinada çöp bölümü görünür, silme paneli bir kez çizer', () => {
    const storage = makeStorage();
    SharedHighlightTrash.add(storage, 'b1', 'pdf', [{ groupId: 'gC', text: 'kiraz' }]);
    const { doc, list } = pdfPanel();
    const { viewer } = buildPdf(storage, { doc, highlights: [{ page: 1, text: 'elma', groupId: 'gA' }] });

    viewer._highlightsLoadFailed = true;
    viewer._renderNotesPanel();
    assert.ok(list.querySelector('.quarantine'), 'karantina satırı yok');
    assert.ok(list.querySelector('.notes-trash'), 'karantinada çöp bölümü görünmüyor');
    viewer._highlightsLoadFailed = false;

    let renders = 0;
    const render = viewer._renderNotesPanel.bind(viewer);
    viewer._renderNotesPanel = () => {
        renders++;
        render();
    };
    viewer._deleteHighlightGroup('gA');
    assert.strictEqual(renders, 1, 'silmede panel iki kez çizildi');
});

// ---- 3) EPUB: CFI kaydı da çöpten döner ------------------------------------
const EPUB_METHODS = [
    '#deleteEpubHighlight',
    '#clearEpubUndo',
    'undoEpubDelete',
    '#renderEpubUndoAffordance',
    '#renderEpubNotes',
    '#renderEpubTrash',
    'restoreTrashedEpubHighlight',
    'clearEpubTrash',
];

function buildEpub(storage, { doc = null, list = [] } = {}) {
    const names = EPUB_METHODS.map((name) => name.replace(/^#/, ''));
    const source = [
        ...EPUB_METHODS.map(methodSource),
        `return { ${names.join(', ')} };`,
    ].join('\n');
    const log = { refreshed: 0, badge: [] };
    // I18n mock for EPUB tests
    const I18N_MOCK = {
        t: (key) => ({
            'notes.deleted': 'Vurgu silindi.',
            'notes.undo': 'Geri al',
            'notes.undo.done': 'Vurgu geri alındı.',
            'notes.trash.restored': 'Vurgu çöp kutusundan geri yüklendi.',
            'notes.trash.cleared': 'Çöp kutusu boşaltıldı.',
            'notes.edit': 'Notu düzenle',
            'notes.delete': 'Sil',
            'notes.empty': 'Henüz vurgu yok.',
            'notes.color.empty': 'Seçili renkte vurgu yok.',
            'notes.search.empty': 'Aramada eşleşen not yok.',
            'notes.add': 'Not ekle',
            'notes.prompt': 'Vurgu notu:',
        }[key] || key)
    };
    const globals = {
        document: doc,
        window: { innerWidth: 1000, innerHeight: 800, I18n: I18N_MOCK },
        Storage: storage,
        SharedEpubHighlights,
        SharedHighlightTrash,
        SharedHighlightColors,
        setEpubHighlightStatus: () => {},
        updateNotesTabBadge: (n) => log.badge.push(n),
        EpubViewer: { instance: { refreshHighlights: () => log.refreshed++ } },
        PDF_UNDO_MS: 12000,
        setTimeout,
        clearTimeout,
    };
    const names2 = Object.keys(globals);
    const fns = new Function(...names2, source)(...names2.map((n) => globals[n]));
    const viewer = {
        _currentBook: { id: 'b1', format: 'epub' },
        _notesFilter: 'all',
        _getBook: null,
        _epubUndo: null,
        _epubUndoTimer: null,
    };
    viewer._getBook = () => viewer._currentBook;
    EPUB_METHODS.forEach((name) => {
        const fn = name.replace(/^#/, '');
        viewer[name.startsWith('#') ? `_${fn}` : fn] = fns[fn];
    });
    return { viewer, log };
}

test('EPUB: silme çöpe yazılır, süre dolsa da kalır, geri yükleme CFI kaydını döndürür', () => {
    const storage = makeStorage();
    SharedEpubHighlights.save(storage, 'b1', [
        { cfi: 'epubcfi(/6/2!/4/2,/1:0,/1:5)', text: 'merhaba', color: 'yellow', note: 'not' },
    ]);
    const { doc } = setup();
    const listEl = doc.createElement('div');
    const status = doc.createElement('div');
    doc.querySelector = (sel) => {
        if (sel === '.sidebar .notes-list') return listEl;
        if (sel === '.sidebar .notes-status') return status;
        return null;
    };
    const { viewer, log } = buildEpub(storage, { doc });

    assert.strictEqual(viewer._deleteEpubHighlight('b1', 'epubcfi(/6/2!/4/2,/1:0,/1:5)'), true);
    let trash = SharedHighlightTrash.load(storage, 'b1', 'epub');
    assert.strictEqual(trash.length, 1, 'EPUB silmesi çöpe yazılmadı');
    assert.ok(listEl.querySelector('.notes-trash'), 'panelde çöp bölümü yok');

    viewer._clearEpubUndo();
    assert.strictEqual(SharedHighlightTrash.load(storage, 'b1', 'epub').length, 1, 'süre dolunca çöp kayboldu');

    const box = listEl.querySelector('.notes-trash');
    const row = box.querySelector('.trash-item');
    const restore = row.querySelector('button');
    restore.listeners.click[0]();
    const after = SharedEpubHighlights.load(storage, 'b1').list;
    assert.strictEqual(after.length, 1, 'CFI kaydı geri gelmedi');
    assert.strictEqual(after[0].note, 'not', 'not geri gelmedi');
    assert.strictEqual(SharedHighlightTrash.load(storage, 'b1', 'epub').length, 0);
    assert.ok(log.refreshed >= 1, 'bölüm yenilenmedi');

    // Geri al yolu çöpten düşürür.
    viewer._deleteEpubHighlight('b1', after[0].cfi);
    assert.strictEqual(SharedHighlightTrash.load(storage, 'b1', 'epub').length, 1);
    assert.strictEqual(viewer.undoEpubDelete(), true);
    assert.strictEqual(SharedEpubHighlights.load(storage, 'b1').list.length, 1);
    assert.strictEqual(SharedHighlightTrash.load(storage, 'b1', 'epub').length, 0, 'geri alınan kayıt çöpte kaldı');
});
