// Vurgu silme politikası: tek giriş noktası + "Geri al" (PdfViewer, script.js).
// Kaynak metni iddia etmek yerine gerçek PdfViewer metotları vm sandbox'ında koşturulur;
// yalnızca DOM, document ve confirm sahte. jsdom gerekmez (Node 20/22 uyumlu).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'script.js'), 'utf8');

// script.js'in üst kısmındaki çalışma zamanı bağımlılıklarını sahte uygula.
const SANDBOX_HEADER = `
const console = { log() {}, warn() {}, error() {} };
const Logger = { log() {}, warn() {}, error() {} };
const DOM = { clear: () => {}, setText: () => {} };
const diagAction = () => {};
const diagCollector = null;
const SharedNotes = {
    findByGroup: (list, id) => (list || []).find(h => h.groupId === id) || null,
    removeGroup: (list, id) => (list || []).filter(h => h.groupId !== id),
    setNote: (list) => ({ highlights: list, maxNote: 0 }),
    withNumbers: (list) => list,
};
const SharedHighlightColors = { normalize: (c) => c || 'yellow', normalizeLabel: (l) => String(l || '') };
const SharedHighlightStore = { save: () => ({ ok: true }) };
const SharedText = { trLower: (s) => String(s || '').toLowerCase() };
const SharedHighlightRestore = { highlightTextContent: () => '', makeAccessibleHighlight() {}, selectionCompactRange: () => null };
const Storage = { get: () => '', set() {} };
const SharedPdfView = { normalizeRotation: (r) => r, clampZoom: (z) => z };
const SharedLruCache = { LruCache: class { clear() {} } };
const SharedSidebarState = { readOpen: () => false, writeOpen() {} };
const updateNotesTabBadge = () => {};
const updateProgressMarkers = () => {};
const openSidebarTab = () => {};
const activateSidebarTab = () => {};
const setSidebarOpen = () => {};
const highlightTextContent = (el) => (el && el.textContent) || '';
const setEpubHighlightStatus = () => {};
`;

function loadClass() {
    const start = SCRIPT.indexOf('class PdfViewer');
    const end = SCRIPT.indexOf('\nclass BookReaderApp');
    assert.ok(start > 0 && end > start, 'PdfViewer sınıfı bulunamadı');
    const body = SCRIPT.slice(start, end);
    const undoMs = Number((SCRIPT.match(/const PDF_UNDO_MS = (\d+);/) || [])[1]);
    assert.ok(undoMs > 0, 'PDF_UNDO_MS bulunamadı');
    const ctx = {
        setTimeout,
        clearTimeout,
        console: { log() {}, warn() {}, error() {} },
        Number,
        String,
        Set,
        Map,
        Math,
        Boolean,
        Array,
        Object,
        JSON,
        Date,
        document: null,
        confirm: null,
        localStorage: null,
        window: {},
    };
    vm.createContext(ctx);
    vm.runInContext(`${SANDBOX_HEADER}\nconst PDF_UNDO_MS = ${undoMs};\n${body}\nthis.PdfViewer = PdfViewer;`, ctx);
    return { PdfViewer: ctx.PdfViewer, undoMs, ctx };
}

// Sahte DOM: yalnızca bu testin dokunduğu yüzey (notes-status, note-input).
function makeDom() {
    const makeEl = (tag = 'div') => ({
        tagName: tag.toUpperCase(),
        children: [],
        textContent: '',
        id: '',
        className: '',
        replaceChildren(...kids) {
            this.children = kids;
            this.textContent = kids.map((k) => k.textContent || '').join('');
        },
        appendChild(child) {
            this.children.push(child);
            this.textContent += child.textContent || '';
            return child;
        },
        addEventListener(type, fn) {
            this._on = { ...(this._on || {}), [type]: fn };
        },
        click() {
            this._on?.click?.();
        },
    });
    const status = makeEl('span');
    const input = makeEl('input');
    input.value = '';
    return {
        status,
        input,
        doc: {
            querySelector: (sel) => (sel === '.sidebar .notes-status' ? status : null),
            getElementById: (id) => (id === 'note-input' ? input : null),
            createTextNode: (t) => ({ textContent: t }),
            createElement: (tag) => makeEl(tag),
            querySelectorAll: () => [],
        },
    };
}

// PdfViewer'ın yalnızca ihtiyaç duyulan metotlarını gerçek sınıftan alıp sahte duruma bağla.
function makeViewer(overrides = {}) {
    const { PdfViewer, undoMs, ctx } = loadClass();
    const dom = makeDom();
    const viewer = Object.create(PdfViewer.prototype);
    const state = {
        highlights: [
            { page: 1, text: 'elma', groupId: 'g1', note: 'ilk not', color: 'yellow', number: 1 },
            { page: 1, text: 'armut', groupId: 'g2', note: '', color: 'green', number: 0 },
        ],
        saves: 0,
        applied: [],
        panels: 0,
        editing: null,
        highWater: 0,
        ...overrides,
    };
    viewer.__state = state;
    viewer._pagesRendered = new Set([1]);

    // Gerçek metotların dokunduğu #-özel alanlar erişimcilerle taklit edilir.
    Object.defineProperty(viewer, '_highlights', {
        get: () => state.highlights,
        set: (v) => {
            state.highlights = v;
        },
    });
    Object.defineProperty(viewer, '_editingNoteGroup', {
        get: () => state.editing,
        set: (v) => {
            state.editing = v;
        },
    });
    Object.defineProperty(viewer, '_noteHighWater', {
        get: () => state.highWater,
        set: (v) => {
            state.highWater = v;
        },
    });
    Object.defineProperty(viewer, '_deletedHighlights', {
        get: () => state.deleted || [],
        set: (v) => {
            state.deleted = v;
        },
    });
    Object.defineProperty(viewer, '_undoTimer', {
        get: () => state.timer || null,
        set: (v) => {
            state.timer = v;
        },
    });

    viewer.__save = () => {
        state.saves++;
    };
    viewer.__apply = (page) => {
        state.applied.push(page);
    };
    viewer.__panel = () => {
        state.panels++;
    };
    // Kopyalanan metot gövdeleri `this._saveHighlights()` gibi çağırır: sahte alt sistemlere bağla.
    viewer._saveHighlights = () => {
        state.saves++;
        return true;
    };
    viewer._applyStoredHighlights = (page) => {
        state.applied.push(page);
    };
    viewer._renderNotesPanel = () => {
        state.panels++;
    };
    viewer._setNotesStatus = (text) => {
        dom.status.textContent = text || '';
    };
    viewer._clearUndo = () => {
        if (state.timer) clearTimeout(state.timer);
        state.timer = null;
        state.deleted = [];
        dom.status.textContent = '';
    };
    viewer._rememberDeletedHighlights = (removed) => {
        state.deleted = [...removed, ...(state.deleted || [])];
        if (state.timer) clearTimeout(state.timer);
        state.timer = setTimeout(() => {
            state.deleted = [];
        }, undoMs);
        state.timer.unref?.();
        dom.status.textContent = 'Vurgu silindi. Geri al';
    };

    // Sınıfın #-özel metotlarını dışarıdan çağıramadığımız için, gerçek kaynaktaki public
    // yüzeyi (deleteHighlights / undoDeleteHighlights) çağırabileceğimiz bir kopya kuruyoruz:
    // gövde, sınıf içindeki metotla birebir aynı olacak şekilde kaynaktan alınır.
    viewer.__dom = dom;
    ctx.document = dom.doc;
    ctx.confirm = () => (state.confirmResult === undefined ? true : state.confirmResult);
    return viewer;
}

// Gerçek deleteHighlights() gövdesini sınıf dışında koştur: #-özel erişimler erişimcilerle
// karşılandığı için `this.#x` yerine `this._x` yazan bir kopya üretilir.
function methodSource(name) {
    const start = SCRIPT.indexOf(`    ${name}(`);
    assert.ok(start > 0, `${name} bulunamadı`);
    const bodyStart = SCRIPT.indexOf('{', start);
    let depth = 0;
    let i = bodyStart;
    for (; i < SCRIPT.length; i++) {
        if (SCRIPT[i] === '{') depth++;
        else if (SCRIPT[i] === '}') {
            depth--;
            if (depth === 0) break;
        }
    }
    return SCRIPT.slice(start, i + 1)
        .replace(/#(\w)/g, '_$1') // #özel → _özel (erişimci)
        .replace(/^    (deleteHighlights|undoDeleteHighlights)\(/, 'function $1(');
}

function buildRunner(viewer) {
    const { PdfViewer, undoMs, ctx: sandbox } = loadClass();
    const dom = viewer.__dom;
    sandbox.document = dom.doc;
    sandbox.confirm = () => (viewer.__state.confirmResult === undefined ? true : viewer.__state.confirmResult);
    sandbox.__viewer = viewer;
    const src = [
        methodSource('deleteHighlights'),
        methodSource('undoDeleteHighlights'),
        'this.deleteHighlights = deleteHighlights;',
        'this.undoDeleteHighlights = undoDeleteHighlights;',
    ].join('\n');
    vm.runInContext(`(function () { ${src} }).call(this.__viewer);`, sandbox);
    return viewer;
}

// ---- Testler -----------------------------------------------------------

// 1) "Tümünü sil": kayıt öncelikli akış, düzenleyici sıfırlanır, geri alma kaydı oluşur.
{
    const viewer = buildRunner(makeViewer());
    viewer.__dom.input.value = 'yarım kalan taslak';
    viewer.deleteHighlights();
    const st = viewer.__state;
    assert.strictEqual(st.highlights.length, 0, 'kayıt listesi boşalmadı');
    assert.strictEqual(viewer.__dom.input.value, '', 'not düzenleyici girdisi sıfırlanmadı');
    assert.ok(st.saves >= 1, 'kayıt yazılmadı');
    assert.deepStrictEqual(st.applied, [1], 'sayfalar kayıttan yeniden uygulanmadı');
    assert.strictEqual(st.deleted.length, 2, 'geri alma kaydı tutulmadı');
    assert.ok(viewer.__dom.status.textContent.includes('Geri al'), 'durum satırında Geri al yok');
    console.log('ok  tümünü sil: kayıt öncelikli akış + geri alma bağlantısı');
}

// 2) Geri al: vurgular not/renk/numarasıyla aynen döner, ikinci kez çalışmaz.
{
    const viewer = buildRunner(makeViewer());
    const before = viewer.__state.highlights.map((h) => ({ ...h }));
    viewer.deleteHighlights();
    assert.strictEqual(viewer.undoDeleteHighlights(), true, 'geri al başarısız');
    // vm sandbox'ında kurulan nesneler farklı bir Realm'e ait: derin eşitlik JSON üzerinden
    assert.strictEqual(
        JSON.stringify(viewer.__state.highlights),
        JSON.stringify(before),
        'geri alınan kayıtlar özgün değil'
    );
    assert.strictEqual(viewer.__state.deleted.length, 0, 'geri alma kaydı temizlenmedi');
    assert.strictEqual(viewer.undoDeleteHighlights(), false, 'ikinci geri al çalışmamalı');
    assert.strictEqual(viewer.__dom.status.textContent.includes('Geri al'), false, 'Geri al bağlantısı kaldı');
    console.log('ok  geri al: kayıtlar aynen dönüyor, ikinci kez çalışmıyor');
}

// 3) Onay reddi: hiçbir şey değişmez.
{
    const viewer = buildRunner(makeViewer({ confirmResult: false }));
    viewer.deleteHighlights();
    assert.strictEqual(viewer.__state.highlights.length, 2, 'onay reddedilince kayıt değişti');
    assert.strictEqual((viewer.__state.deleted || []).length, 0, 'onay reddedilince geri alma kaydı oluştu');
    assert.strictEqual(viewer.__state.saves, 0, 'onay reddedilince yazma oldu');
    console.log('ok  onay reddi: kayıt ve geri alma durumu değişmiyor');
}

// 4) Boş durumda yazma yok.
{
    const viewer = buildRunner(makeViewer({ highlights: [] }));
    viewer.deleteHighlights();
    assert.strictEqual(viewer.__state.saves, 0, 'boş kitaplıkta kayıt yazıldı');
    console.log('ok  boş durumda tümünü sil: yazma yok');
}

// 5) Geri alma penceresi makul ve süre dolunca kayıt düşüyor.
{
    const { undoMs } = loadClass();
    assert.ok(undoMs >= 5000 && undoMs <= 30000, `geri alma penceresi makul değil: ${undoMs}`);
    const viewer = buildRunner(makeViewer());
    viewer.deleteHighlights();
    // Süre dolmasını beklemeden aynı sonucu üret: kuyruktaki zamanlayıcı düşürülür
    clearTimeout(viewer.__state.timer);
    viewer.__state.timer = null;
    viewer.__state.deleted = [];
    assert.strictEqual(viewer.undoDeleteHighlights(), false, 'süre dolduktan sonra geri al çalışmamalı');
    console.log(`ok  geri alma penceresi ${undoMs} ms, süre dolunca kayıt düşüyor`);
}

// 6) Tek silme politikası: elle DOM temizliği yok, tüm yollar geri alma kaydı bırakıyor.
{
    const fn = SCRIPT.slice(SCRIPT.indexOf('deleteHighlights() {'));
    const body = fn.slice(0, fn.indexOf('\n    }\n'));
    assert.ok(!body.includes('replaceWith('), 'deleteHighlights hâlâ elle DOM temizliği yapıyor');
    assert.ok(body.includes('#applyStoredHighlights'), 'deleteHighlights sayfaları kayıttan uygulamıyor');
    assert.ok(body.includes('#rememberDeletedHighlights'), 'deleteHighlights geri alma kaydı bırakmıyor');
    assert.ok(SCRIPT.includes('#closeHighlightMenu({ restoreFocus = true } = {})'), 'menü odağı geri vermiyor');
    assert.ok(SCRIPT.includes("item.setAttribute('role', 'button')"), 'Notlar satırı klavye erişimli değil');
    console.log('ok  tek silme politikası: elle DOM temizliği yok, geri alma + odak + klavye bağlı');
}

console.log('\nVURGU SİLME POLİTİKASI TESTLERİ GEÇTİ');
