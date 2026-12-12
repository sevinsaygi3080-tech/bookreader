// Uçtan uca vurgu akışı: geri yükle -> tıkla -> menü -> sil -> geri al.
// Gerçek PdfViewer metot gövdeleri ve gerçek modüller kullanılır; DOM mini-dom'dur.
// Böylece test jsdom'a bağlı değildir ve Node 20'de de koşar.
const assert = require('assert');
const test = require('node:test');
const { setup } = require('./mini-dom.js');
const { methodSource } = require('./script-source.js');
const SharedNotes = require('../src/shared/notes.js');
const SharedHighlightColors = require('../src/shared/highlight-colors.js');
const SharedHighlightRestore = require('../src/shared/highlight-restore.js');
const SharedHighlightTrash = require('../src/shared/highlight-trash.js');

const METHODS = [
    '#handleHighlightClick',
    '#showHighlightMenu',
    '#closeHighlightMenu',
    '#deleteHighlightGroup',
    '#rememberDeletedHighlights',
    '#clearUndo',
    '#renderUndoAffordance',
    '#renderNotesPanel',
    '#renderTrash',
    '#setNotesStatus',
    'undoDeleteHighlights',
];

const privates = (fns) => ({
    _handleHighlightClick: fns.handleHighlightClick,
    _showHighlightMenu: fns.showHighlightMenu,
    _closeHighlightMenu: fns.closeHighlightMenu,
    _deleteHighlightGroup: fns.deleteHighlightGroup,
    _rememberDeletedHighlights: fns.rememberDeletedHighlights,
    _clearUndo: fns.clearUndo,
    _renderUndoAffordance: fns.renderUndoAffordance,
    _renderNotesPanel: fns.renderNotesPanel,
    _renderTrash: fns.renderTrash,
    _setNotesStatus: fns.setNotesStatus,
    _undoDeleteHighlights: fns.undoDeleteHighlights,
});

function build() {
    const { doc, container, layer, NodeFilter } = setup('elma', 'armut', 'kiraz');
    const list = doc.createElement('div');
    const status = doc.createElement('div');
    doc.querySelector = (sel) => {
        if (sel === '.sidebar .notes-list') return list;
        if (sel === '.sidebar .notes-status') return status;
        return null;
    };
    doc.getElementById = () => null;
    doc.activeElement = null;

    const log = { saves: 0, opened: [], tabs: [], clip: [] };
    const source = [
        ...METHODS.map(methodSource),
        `return { ${METHODS.map((name) => name.replace(/^#?(\w+)$/, '$1')).join(', ')} };`,
    ].join('\n');
    // `confirm` bilinçli olarak verilmez: silme yolunda çağrılırsa test ReferenceError ile düşer.
    const fns = new Function(
        'document',
        'window',
        'openSidebarTab',
        'SharedDeepLink',
        'navigator',
        'SharedNotes',
        'SharedHighlightColors',
        'Storage',
        'SharedHighlightTrash',
        source
    )(
        doc,
        { innerWidth: 1000, innerHeight: 800 },
        (name) => log.tabs.push(name),
        { build: () => 'epubviewer://vurgu' },
        { clipboard: { writeText: (text) => { log.clip.push(text); return Promise.resolve(); } } },
        SharedNotes,
        SharedHighlightColors,
        { getItem: () => null, setItem() {}, removeItem() {} },
        SharedHighlightTrash
    );

    const viewer = {
        _bookId: 'b1',
        _currentPage: 1,
        _notesFilter: 'all',
        _notesSearch: '',
        _highlightsLoadFailed: false,
        _editingNoteGroup: null,
        _deletedHighlights: [],
        _undoTrashIds: [],
        _undoTimer: null,
        _highlightMenu: null,
        _highlightMenuTrigger: null,
        _highlightMenuCleanup: null,
        _pagesRendered: new Set([1]),
        // Belge sırası: elma (start 0) önce, armut (start 4) sonra.
        _highlights: [
            { page: 1, text: 'armut', groupId: 'gA', note: 'nA', start: 4, end: 9, color: 'yellow' },
            { page: 1, text: 'elma', groupId: 'gB', note: 'nE', start: 0, end: 4, color: 'yellow' },
        ],
        _saveHighlights() {
            log.saves++;
            return true;
        },
        _scheduleUndoExpiry() {},
        _openNoteEditor(groupId) {
            log.opened.push(groupId);
        },
    };
    Object.assign(viewer, privates(fns));
    viewer._applyStoredHighlights = (page) =>
        SharedHighlightRestore.applyStoredHighlights(
            {
                container,
                highlights: viewer._highlights,
                document: doc,
                NodeFilter,
                onClick: (groupId, pageNum, event) => viewer._handleHighlightClick(groupId, pageNum, event),
            },
            page
        );

    const highlights = () => layer.querySelectorAll('span.user-highlight');
    const byGroup = (groupId) => highlights().find((el) => el.dataset.group === groupId) || null;
    const panelNumbers = () =>
        list.childNodes.map((item) => item.querySelector('.note-num')?.textContent || '');
    const panelTexts = () =>
        list.childNodes.map((item) => item.querySelector('.note-body')?.textContent || '');
    const undoButton = () => status.childNodes.find((node) => node.id === 'notes-undo-btn') || null;
    const click = (el, extra = {}) =>
        el.listeners.click[0]({ stopPropagation() {}, target: el, clientX: 12, clientY: 12, ...extra });

    return { viewer, log, list, status, layer, highlights, byGroup, panelNumbers, panelTexts, undoButton, click };
}

test('restore -> tıkla -> menü -> sil -> geri al akışı bozulmadan döner', () => {
    const { viewer, log, status, layer, highlights, byGroup, panelNumbers, panelTexts, undoButton, click } =
        build();

    // 1) Kayıttan geri yükleme: iki notlu vurgu yerleşir, panel belge sırasıyla numaralanır.
    viewer._applyStoredHighlights(1);
    viewer._renderNotesPanel();
    assert.strictEqual(highlights().length, 2, 'iki vurgu yerleşmedi');
    assert.deepStrictEqual(panelNumbers(), ['1.', '2.'], 'paneller belge sırasıyla numaralanmadı');
    assert.deepStrictEqual(panelTexts(), ['elma', 'armut'], 'panel sırası belge sırası değil');
    assert.strictEqual(byGroup('gB').querySelector('.highlight-note-badge').textContent, '1');
    assert.strictEqual(SharedHighlightRestore.highlightTextContent(byGroup('gA')), 'armut', 'vurgu metni bozuldu');

    // 2) Vurguya tıklama menüyü açar (bloklayan onay yok).
    click(byGroup('gA'));
    assert.ok(viewer._highlightMenu, 'menü açılmadı');
    assert.deepStrictEqual(
        viewer._highlightMenu.childNodes.map((node) => node.textContent),
        ['Notu aç', 'Bağlantıyı kopyala', 'Vurguyu sil']
    );

    // 3) Menüden silme: kayıt, sayfa ve panel aynı anda güncellenir; geri alma sunulur.
    click(viewer._highlightMenu.childNodes[2]);
    assert.strictEqual(viewer._highlightMenu, null, 'menü kapanmadı');
    assert.deepStrictEqual(viewer._highlights.map((h) => h.groupId), ['gB'], 'kayıt silinmedi');
    assert.strictEqual(highlights().length, 1, 'sayfadaki vurgu kaldırılmadı');
    assert.strictEqual(byGroup('gA'), null);
    assert.deepStrictEqual(panelNumbers(), ['1.'], 'panel yeniden numaralanmadı');
    assert.deepStrictEqual(panelTexts(), ['elma']);
    const undo = undoButton();
    assert.ok(undo, '"Geri al" bağlantısı yok');
    assert.strictEqual(undo.textContent, 'Geri al');
    assert.ok(String(status.textContent).includes('Vurgu silindi.'), 'silme durumu bildirilmedi');
    assert.strictEqual(log.saves, 1, 'silme kaydedilmedi');

    // 4) Geri al: silinen vurgu belgedeki yerine, numarasıyla döner.
    assert.strictEqual(viewer._undoDeleteHighlights(), true, 'geri alma çalışmadı');
    assert.deepStrictEqual(viewer._highlights.map((h) => h.groupId).sort(), ['gA', 'gB']);
    assert.strictEqual(highlights().length, 2, 'vurgu sayfaya geri dönmedi');
    assert.strictEqual(SharedHighlightRestore.highlightTextContent(byGroup('gA')), 'armut');
    assert.deepStrictEqual(panelNumbers(), ['1.', '2.'], 'geri alınan vurgu numarası yanlış');
    assert.deepStrictEqual(panelTexts(), ['elma', 'armut']);
    assert.strictEqual(undoButton(), null, '"Geri al" bağlantısı kalkmadı');
    assert.strictEqual(status.textContent, 'Vurgu geri alındı.');
    assert.strictEqual(log.saves, 2, 'geri alma kaydedilmedi');
});

test('paneldeki Kopyala düğmesi vurgu, sayfa ve notu tek metinde kopyalar', async () => {
    const { viewer, log, list, status, click } = build();
    viewer._renderNotesPanel();
    const rows = list.childNodes.filter((node) => String(node.className).includes('note-item'));
    assert.strictEqual(rows.length, 2, 'iki not satırı yok');

    click(rows[0].querySelector('.note-copy'));
    await Promise.resolve();
    assert.deepStrictEqual(log.clip, ['elma\ns. 1\nNot: nE'], 'alıntı metni yanlış');
    assert.strictEqual(status.textContent, 'Alıntı panoya kopyalandı');
    // Kopyalama satır tıklamasını tetiklemez: not düzenleyicisi açılmaz.
    assert.deepStrictEqual(log.opened, [], 'kopyalama not düzenleyicisini açtı');

    // Panel çizildikten sonra yazılan not da kopyalanır (eski hâl değil).
    viewer._highlights = SharedNotes.setNote(viewer._highlights, 'gB', 'sonradan yazıldı');
    click(rows[0].querySelector('.note-copy'));
    await Promise.resolve();
    assert.strictEqual(log.clip[1], 'elma\ns. 1\nNot: sonradan yazıldı', 'sonradan yazılan not kopyalanmadı');

    // Notu olmayan vurguda "Not:" satırı yazılmaz.
    assert.strictEqual(SharedNotes.quoteText({ page: 2, text: 'kiraz' }), 'kiraz\ns. 2');
});

test('panelde nota tıklama vurguya gider: göz atma yolu focusHighlight çağırır', () => {
    const source = [methodSource('#openNoteEditor'), 'return { openNoteEditor };'].join('\n');
    const fns = new Function('document', 'window', 'SharedNotes', 'SharedHighlightColors', source)(
        { getElementById: () => null, querySelectorAll: () => [] },
        {},
        SharedNotes,
        SharedHighlightColors
    );
    const calls = [];
    const viewer = {
        _editingNoteGroup: null,
        _currentPage: 1,
        _activeColor: null,
        _highlights: [{ page: 3, text: 'elma', groupId: 'g1', note: 'n' }],
        _saveNoteFromInput() { calls.push('save'); },
        focusHighlight(groupId) { calls.push(`focus:${groupId}`); },
        _renderNotesPanel() { calls.push('panel'); },
        _openNoteEditor: fns.openNoteEditor,
    };
    viewer._openNoteEditor('g1');
    assert.deepStrictEqual(calls, ['save', 'focus:g1', 'panel'], 'vurguya gidilmedi');

    // Aynı sayfadaki not da vurguya kaydırılır (eski kod sayfa değişmedikçe atlıyordu).
    viewer._currentPage = 3;
    calls.length = 0;
    viewer._openNoteEditor('g1');
    assert.deepStrictEqual(calls, ['focus:g1', 'panel'], 'aynı sayfada vurguya gidilmedi');

    // Yeni vurgu: düzenleyici açılır, sayfa atlanmaz (kullanıcı zaten orada).
    calls.length = 0;
    viewer._openNoteEditor('g1', true);
    assert.deepStrictEqual(calls, ['panel'], 'yeni vurguda gereksiz atlama');

    // Kaydı olmayan kimlik: atlama yok, çökme yok.
    calls.length = 0;
    viewer._openNoteEditor('yok');
    assert.deepStrictEqual(calls, ['save', 'panel'], 'bilinmeyen kimlikte atlama denendi');
});

test('notlar arasında klavye dolaşması: sıra panel sırasıdır, uçta döner', () => {
    const source = [methodSource('focusAdjacentNote'), 'return { focusAdjacentNote };'].join('\n');
    const rows = [
        { dataset: { groupId: 'gB' }, focused: false, focus() { this.focused = true; } },
        { dataset: { groupId: 'gA' }, focused: false, focus() { this.focused = true; } },
    ];
    const fns = new Function('document', 'openSidebarTab', 'SharedNotes', 'SharedHighlightColors', source)(
        { querySelectorAll: () => rows },
        () => {},
        SharedNotes,
        SharedHighlightColors
    );
    const opened = [];
    const viewer = {
        _editingNoteGroup: null,
        _notesFilter: 'all',
        _notesSearch: '',
        // Dizi sırası bilinçli karışık: belge sırası elma (gB) sonra armut (gA).
        _highlights: [
            { page: 1, text: 'armut', groupId: 'gA', note: 'nA', start: 4 },
            { page: 1, text: 'elma', groupId: 'gB', note: 'nE', start: 0 },
        ],
        _openNoteEditor(groupId) { opened.push(groupId); },
        focusAdjacentNote: fns.focusAdjacentNote,
    };

    // Seçim yokken ileri: panelin ilk satırı (belge sırası).
    assert.strictEqual(viewer.focusAdjacentNote(1), 'gB');
    assert.deepStrictEqual(opened, ['gB'], 'ilk not açılmadı');
    assert.strictEqual(rows[0].focused, true, 'odak panel satırına gitmedi');

    // Seçimden sonra ileri: sonraki not; uçta başa döner.
    viewer._editingNoteGroup = 'gB';
    assert.strictEqual(viewer.focusAdjacentNote(1), 'gA');
    viewer._editingNoteGroup = 'gA';
    assert.strictEqual(viewer.focusAdjacentNote(1), 'gB', 'sondan sonra başa dönmedi');

    // Geri: ilk nottan son nota döner.
    viewer._editingNoteGroup = 'gB';
    assert.strictEqual(viewer.focusAdjacentNote(-1), 'gA');

    // Vurgu yoksa sessizce hiçbir şey yapmaz.
    viewer._highlights = [];
    assert.strictEqual(viewer.focusAdjacentNote(1), null);
});

test('dışa aktarılan özet belge sırasında: numaralar satır sırasıyla aynı', async () => {
    const SharedPdfAnnotations = require('../src/shared/pdf-annotations.js');
    const source = [methodSource('exportAnnotatedPdf'), 'return { exportAnnotatedPdf };'].join('\n');
    const fns = new Function('document', 'window', 'SharedNotes', 'SharedHighlightColors', 'SharedPdfAnnotations', source)(
        { querySelector: () => null, getElementById: () => null },
        {},
        SharedNotes,
        SharedHighlightColors,
        SharedPdfAnnotations
    );
    // Dizi sırası bilinçli karışık: aynı sayfada sonra gelen vurgu önce yazılmış.
    const viewer = {
        _sourceBytes: new Uint8Array([1]),
        _pdfFileName: 'kitap.pdf',
        _bookId: 'b1',
        _highlights: [
            { page: 2, text: 'kiraz', groupId: 'g3', note: 'n3' },
            { page: 1, text: 'armut', groupId: 'g2', note: 'n2', start: 4 },
            { page: 1, text: 'elma', groupId: 'g1', note: 'n1', start: 0 },
        ],
        _pdf: { getPage: async () => ({ getTextContent: async () => ({ items: [] }), cleanup() {}, getViewport: () => ({ width: 1, height: 1 }) }) },
        exportAnnotatedPdf: fns.exportAnnotatedPdf,
    };
    let captured = null;
    await viewer.exportAnnotatedPdf({ save: async (bytes, payload) => { captured = payload; return { success: true }; } });
    assert.ok(captured, 'kaydetme çağrılmadı');
    assert.deepStrictEqual(
        captured.summary.map((row) => `${row.number}:${row.page}:${row.text}`),
        ['1:1:elma', '2:1:armut', '3:2:kiraz'],
        'özet numara ile sayfa sırası uyuşmuyor'
    );
});

test('focusHighlight aynı sayfada sayfayı yeniden ortalaz, vurguyu yine gösterir', async () => {
    const source = [methodSource('focusHighlight'), 'return { focusHighlight };'].join('\n');
    const fns = new Function('document', source)({});
    const calls = [];
    const added = [];
    let scrolled = 0;
    const span = {
        classList: { add: (c) => added.push(c), remove: () => {} },
        scrollIntoView: () => { scrolled++; },
    };
    const viewer = {
        _currentPage: 3,
        _highlights: [{ page: 3, text: 'elma', groupId: 'g1' }],
        _container: { querySelectorAll: () => [span] },
        goToPage(page) { calls.push(page); },
        focusHighlight: fns.focusHighlight,
    };

    // Aynı sayfa: sayfa ortalama yok, yalnız vurgu kaydırılır ve yanar.
    assert.strictEqual(viewer.focusHighlight('g1'), true);
    await new Promise((r) => setTimeout(r, 400));
    assert.deepStrictEqual(calls, [], 'aynı sayfada gereksiz goToPage');
    assert.deepStrictEqual(added, ['flash'], 'vurgu yanmadı');
    assert.strictEqual(scrolled, 1, 'vurgu görünüme kaydırılmadı');

    // Farklı sayfa: sayfaya gidilir, sonra vurgu kaydırılır.
    viewer._currentPage = 1;
    viewer.focusHighlight('g1');
    assert.deepStrictEqual(calls, [3], 'farklı sayfada sayfaya gidilmedi');

    // Kayıt yok: atlama yok.
    assert.strictEqual(viewer.focusHighlight('yok'), false);
    assert.deepStrictEqual(calls, [3], 'bilinmeyen kimlikte atlama denendi');
});

test('yeri bulunamayan kayıt haritaya yazılır; küme değişince panel yeniden çizilir', () => {
    const { doc, container, NodeFilter } = setup('elma', 'armut');
    const source = [methodSource('#applyStoredHighlights'), 'return { applyStoredHighlights };'].join('\n');
    const fns = new Function('document', 'NodeFilter', 'SharedHighlightRestore', source)(
        doc, NodeFilter, SharedHighlightRestore
    );
    const log = { panels: 0 };
    const viewer = {
        _container: container,
        _unplaced: new Map(),
        _highlights: [
            { page: 1, text: 'armut', groupId: 'g-var' },
            { page: 1, text: 'kiraz', groupId: 'g-yok' },
        ],
        _renderNotesPanel() { log.panels++; },
    };
    viewer._applyStoredHighlights = fns.applyStoredHighlights;

    viewer._applyStoredHighlights(1);
    assert.deepStrictEqual([...viewer._unplaced.get(1)], ['g-yok'], 'yeri bulunamayan kayıt haritada yok');
    assert.strictEqual(log.panels, 1, 'küme değişince panel yeniden çizilmedi');

    // Aynı kayıtlar: ikinci uygulama paneli boşuna çizmez.
    viewer._applyStoredHighlights(1);
    assert.strictEqual(log.panels, 1, 'değişmeyen kümede panel yeniden çizildi');

    // Kayıt yerine oturunca etiket kalkar: harita boşalır, panel bir kez daha çizilir.
    viewer._highlights = [{ page: 1, text: 'armut', groupId: 'g-var' }];
    viewer._applyStoredHighlights(1);
    assert.strictEqual(viewer._unplaced.get(1).size, 0, 'düzelen kayıt haritadan düşmedi');
    assert.strictEqual(log.panels, 2, 'etiket kalkarken panel yenilenmedi');
});

test('notlarda metin arama: panel satırları sorguyla daralır, numaralar korunur', () => {
    const { viewer, list, panelNumbers, panelTexts } = build();
    viewer._highlights = [
        { page: 1, start: 0, text: 'elma', groupId: 'gB', note: 'nE', color: 'yellow', label: 'delil' },
        { page: 2, start: 0, text: 'armut', groupId: 'gA', note: 'nA', color: 'green' },
        { page: 3, start: 0, text: 'kiraz', groupId: 'gC', note: 'özel not', color: 'yellow' },
    ];

    // Sorgu yok: üç satır, belge sırasıyla.
    viewer._renderNotesPanel();
    assert.deepStrictEqual(panelTexts(), ['delilelma', 'armut', 'kiraz']); // satır metni etiketi de içerir

    // Not metninde arama: yalnız eşleşen satır; numara belge sırasındaki yeriyle kalır.
    viewer._notesSearch = 'özel';
    viewer._renderNotesPanel();
    assert.deepStrictEqual(panelTexts(), ['kiraz']);
    assert.deepStrictEqual(panelNumbers(), ['3.'], 'süzülmüş satırda numara korunmadı');

    // Etikette arama.
    viewer._notesSearch = 'delil';
    viewer._renderNotesPanel();
    assert.deepStrictEqual(panelTexts(), ['delilelma']);

    // Sayfada arama.
    viewer._notesSearch = '2';
    viewer._renderNotesPanel();
    assert.deepStrictEqual(panelTexts(), ['armut']);

    // Renk filtresiyle birlikte: sarı + "elma" yalnız elmayı gösterir.
    viewer._notesFilter = 'yellow';
    viewer._notesSearch = 'elma';
    viewer._renderNotesPanel();
    assert.deepStrictEqual(panelTexts(), ['delilelma']);

    // Eşleşme yoksa boş durum satırı (sıfır vurgu mesajı değil).
    viewer._notesSearch = 'yokboyle';
    viewer._renderNotesPanel();
    assert.strictEqual(list.childNodes.length, 1);
    assert.ok(String(list.childNodes[0].textContent).includes('eşleşen not yok'), 'boş durum metni yanlış');
});

test('JSON vurgu dosyası içe aktarılır: aynı kayıt iki kez yazılmaz, panel güncellenir', async () => {
    const SharedHighlightExport = require('../src/shared/highlight-export.js');
    const source = [methodSource('#importHighlightsFile'), 'return { importHighlightsFile };'].join('\n');
    const fns = new Function('SharedHighlightExport', 'window', source)(SharedHighlightExport, { I18n: null });

    const { doc, list, status } = (() => {
        const { setup: mini } = require('./mini-dom.js');
        const made = mini('elma', 'armut', 'kiraz');
        const listEl = made.doc.createElement('div');
        const statusEl = made.doc.createElement('div');
        made.doc.querySelector = (sel) => {
            if (sel === '.sidebar .notes-list') return listEl;
            if (sel === '.sidebar .notes-status') return statusEl;
            return null;
        };
        return { doc: made.doc, list: listEl, status: statusEl };
    })();

    const fileJson = SharedHighlightExport.toJson({
        title: 'Kitap',
        highlights: [
            { groupId: 'gB', page: 1, text: 'elma', note: 'nE', color: 'yellow', start: 0, end: 4, occurrence: 0 },
            { groupId: 'gA', page: 1, text: 'armut', note: 'nA', color: 'yellow', start: 5, end: 10, occurrence: 1 },
        ],
    });
    const file = { text: async () => fileJson };

    let saves = 0;
    let panels = 0;
    const viewer = {
        _highlights: [{ page: 1, text: 'elma', groupId: 'gB', note: 'nE', start: 0, end: 4, color: 'yellow' }],
        _pagesRendered: new Set(),
        _saveHighlights() { saves++; return true; },
        _setNotesStatus(text) { status.textContent = text || ''; },
        _applyStoredHighlights() {},
        _renderNotesPanel() {
            panels++;
            list.replaceChildren();
            SharedNotes.withNumbers(this._highlights).forEach((h) => {
                const row = doc.createElement('div');
                row.className = 'note-item';
                row.textContent = h.text;
                list.appendChild(row);
            });
        },
        importHighlightsFile: fns.importHighlightsFile,
    };

    const first = await viewer.importHighlightsFile(file);
    assert.strictEqual(first.added, 1, 'yalnız yeni vurgu eklenmeli');
    assert.strictEqual(first.skipped, 1);
    assert.strictEqual(viewer._highlights.length, 2);
    assert.strictEqual(saves, 1, 'kayıt yazılmadı');
    assert.strictEqual(panels, 1, 'panel yenilenmedi');
    assert.deepStrictEqual(list.childNodes.map(n => n.textContent), ['elma', 'armut']);
    assert.ok(String(status.textContent).includes('1 vurgu içe aktarıldı'), 'durum bildirilmedi');

    // Konum verisi kayıtla birlikte gelir: yeni kayıt doğru yere döner.
    const imported = viewer._highlights.find((h) => h.groupId === 'gA');
    assert.deepStrictEqual(
        { start: imported.start, end: imported.end, occurrence: imported.occurrence },
        { start: 5, end: 10, occurrence: 1 }
    );

    // Aynı dosya ikinci kez: hiçbiri eklenmez, kayıt değişmez.
    const second = await viewer.importHighlightsFile(file);
    assert.strictEqual(second.added, 0);
    assert.strictEqual(second.skipped, 2);
    assert.strictEqual(viewer._highlights.length, 2);
    assert.strictEqual(saves, 1, 'yeniden yazıldı');

    // Geçersiz dosya: hata durum satırına yazılır, kayıt bozulmaz.
    const bad = await viewer.importHighlightsFile({ text: async () => '{"x":1}' });
    assert.strictEqual(bad.added, 0);
    assert.strictEqual(viewer._highlights.length, 2);
    assert.ok(String(status.textContent).includes('İçe aktarma hatası'), 'hata bildirilmedi');
});

test('not düzenlemesine geri al: son kayıt önceki notu geri getirir, panel ve giriş güncellenir', () => {
    const source = [
        methodSource('#saveNoteFromInput'),
        methodSource('undoNoteEdit'),
        'return { saveNoteFromInput, undoNoteEdit };',
    ].join('\n');
    const { doc, container, layer } = require('./mini-dom.js').setup('elma', 'armut');
    const noteInput = doc.createElement('input');
    const labelInput = doc.createElement('input');
    doc.getElementById = (id) => (id === 'note-input' ? noteInput : id === 'highlight-label-input' ? labelInput : null);
    doc.querySelectorAll = () => [];
    doc.querySelector = () => null;

    const fns = new Function(
        'document', 'window', 'SharedNotes', 'SharedHighlightColors', 'NOTE_DRAFT_DEBOUNCE_MS', source
    )(
        doc,
        { I18n: null },
        SharedNotes,
        SharedHighlightColors,
        1000
    );

    let saves = 0;
    let panels = 0;
    const viewer = {
        _editingNoteGroup: 'g1',
        _activeColor: 'yellow',
        _noteDraftTimer: null,
        _highlights: [{ page: 1, text: 'elma', groupId: 'g1', note: 'eski not', color: 'yellow', label: '' }],
        _saveHighlights() { saves++; return true; },
        _renderNotesPanel() { panels++; },
        _applyStoredHighlights() {},
        _setNotesStatus(text) { this._status = text; },
        saveNoteFromInput: fns.saveNoteFromInput,
        undoNoteEdit: fns.undoNoteEdit,
    };

    // Yanlış yaz: kaydet (renk/etiket aynı kalır, öncekisi bellekte tutulur).
    noteInput.value = 'yanlış yazıldı';
    assert.strictEqual(viewer.saveNoteFromInput(), true);
    assert.strictEqual(viewer._highlights[0].note, 'yanlış yazıldı');
    assert.strictEqual(saves, 1);

    // Değişiklik yoksa ikinci kayıt önceki notu ezmez.
    noteInput.value = 'yanlış yazıldı';
    assert.strictEqual(viewer.saveNoteFromInput(), false);

    // Geri al: önceki not döner, giriş ve panel güncellenir, tek adımda biter.
    assert.strictEqual(viewer.undoNoteEdit(), true);
    assert.strictEqual(viewer._highlights[0].note, 'eski not');
    assert.strictEqual(noteInput.value, 'eski not');
    assert.strictEqual(saves, 2);
    assert.strictEqual(panels, 2);
    assert.strictEqual(viewer.undoNoteEdit(), false, 'ikinci geri al çalıştı');

    // Yeni düzenleme yeniden geri alınabilir.
    noteInput.value = 'üçüncü yazı';
    assert.strictEqual(viewer.saveNoteFromInput(), true);
    assert.strictEqual(viewer.undoNoteEdit(), true);
    assert.strictEqual(viewer._highlights[0].note, 'eski not');
});

test('not düzenlemesine geri al: grup silinmişse dokunmaz; kitap yüklenince kopya temizlenir', () => {
    const source = [
        methodSource('#saveNoteFromInput'),
        methodSource('undoNoteEdit'),
        methodSource('#loadHighlights'),
        'return { saveNoteFromInput, undoNoteEdit, loadHighlights };',
    ].join('\n');
    const { doc } = require('./mini-dom.js').setup('elma');
    const noteInput = doc.createElement('input');
    const labelInput = doc.createElement('input');
    doc.getElementById = (id) => (id === 'note-input' ? noteInput : id === 'highlight-label-input' ? labelInput : null);
    doc.querySelectorAll = () => [];
    doc.querySelector = () => null;

    const store = {
        load: () => ({ highlights: [{ page: 1, text: 'armut', groupId: 'g2', note: 'yeni kitap notu' }], corrupt: false, error: '' }),
        save: () => ({ ok: true }),
    };
    const fns = new Function(
        'document', 'window', 'SharedNotes', 'SharedHighlightColors', 'SharedHighlightStore',
        'localStorage', 'updateNotesTabBadge', 'updateProgressMarkers', 'NOTE_DRAFT_DEBOUNCE_MS', source
    )(
        doc, { I18n: null }, SharedNotes, SharedHighlightColors, store,
        {}, () => {}, () => {}, 1000
    );

    const viewer = {
        _editingNoteGroup: 'g1',
        _activeColor: 'yellow',
        _noteDraftTimer: null,
        _highlights: [{ page: 1, text: 'elma', groupId: 'g1', note: 'eski', color: 'yellow', label: '' }],
        _highlightsLoadFailed: false,
        _highlightsLoadWarning: false,
        _bookId: 'b2',
        _unplaced: new Map([['x', ['g1']]]),
        _saveHighlights() { return true; },
        _loadHighlights: fns.loadHighlights,
        _renderNotesPanel() {},
        _updateThumbHighlights() {},
        _applyStoredHighlights() {},
        _setNotesStatus() {},
        getProgressMarks() { return []; },
        saveNoteFromInput: fns.saveNoteFromInput,
        undoNoteEdit: fns.undoNoteEdit,
    };

    noteInput.value = 'yanlış';
    assert.strictEqual(viewer.saveNoteFromInput(), true);

    // Grup silinmişse geri alma yazmaz ve kopyayı düşürür.
    viewer._highlights = viewer._highlights.filter((h) => h.groupId !== 'g1');
    assert.strictEqual(viewer.undoNoteEdit(), false);
    assert.strictEqual(viewer._highlights.length, 0);

    // Yeni kitapta eski kopya taşınmaz.
    noteInput.value = 'yanlış2';
    viewer._highlights = [{ page: 1, text: 'elma', groupId: 'g1', note: 'eski2', color: 'yellow', label: '' }];
    viewer._editingNoteGroup = 'g1';
    assert.strictEqual(viewer.saveNoteFromInput(), true);
    viewer._loadHighlights();
    assert.strictEqual(viewer.undoNoteEdit(), false, 'yeni kitapta eski not geri alındı');
    assert.strictEqual(viewer._highlights[0].note, 'yeni kitap notu');
    assert.strictEqual(viewer._unplaced.size, 0);
});
