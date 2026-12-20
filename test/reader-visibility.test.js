// Okuyucu görünürlüğü denetleyicisi davranış testi (jsdom yok).
// Gerçek modül vm sandbox'ında fake DOM + fake localStorage ile çalıştırılır.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const CODE = fs.readFileSync(path.join(ROOT, 'src/renderer/reader-visibility-controller.js'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'src/renderer/app.js'), 'utf8');
const SharedSidebarState = require('../src/shared/sidebar-state.js');

function makeEnv() {
    function view() {
        const classes = new Set(['hidden']);
        return { classes, classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } };
    }
    const library = view();
    const reader = view();
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
    };
    const ctx = {
        document: {
            getElementById: (id) => ({ 'library-view': library, 'reader-view': reader }[id] || null),
        },
        window: {},
        localStorage,
        console,
    };
    vm.runInNewContext(CODE, ctx);
    return { ctx, library, reader, store };
}

function initController(ctx, applied) {
    ctx.window.ReaderVisibilityController.init({
        getSidebarOpen: () => SharedSidebarState.read(ctx.localStorage).open,
        setSidebarOpen: (open, persist) => applied.push([open, persist]),
    });
}

test('showReader görünümleri değiştirir ve kapalı kenar menüsü tercihini geri yükler', () => {
    const { ctx, library, reader, store } = makeEnv();
    store.set('sidebar-open', '0');
    const applied = [];
    initController(ctx, applied);
    ctx.window.ReaderVisibilityController.showReader();
    assert(library.classes.has('hidden'), 'kitaplık gizlenmeli');
    assert(!reader.classes.has('hidden'), 'okuyucu görünür olmalı');
    assert.deepStrictEqual(applied, [[false, false]], 'kapalı tercihi boolean olarak, kalıcı yazmadan uygulamalı');
});

test('showReader kayıtlı açık tercihini uygular', () => {
    const { ctx, store } = makeEnv();
    store.set('sidebar-open', '1');
    const applied = [];
    initController(ctx, applied);
    ctx.window.ReaderVisibilityController.showReader();
    assert.deepStrictEqual(applied, [[true, false]]);
});

test('showReader tercih Yoksa varsayılan kapalı uygular', () => {
    const { ctx } = makeEnv();
    const applied = [];
    initController(ctx, applied);
    ctx.window.ReaderVisibilityController.showReader();
    assert.deepStrictEqual(applied, [[false, false]]);
});

test('showLibrary okuyucuyu gizler, kenar menüsü tercihine dokunmaz', () => {
    const { ctx, library, reader } = makeEnv();
    const applied = [];
    initController(ctx, applied);
    ctx.window.ReaderVisibilityController.showLibrary();
    assert(!library.classes.has('hidden'), 'kitaplık görünür olmalı');
    assert(reader.classes.has('hidden'), 'okuyucu gizlenmeli');
    assert.deepStrictEqual(applied, [], 'kitaplığa dönüş sidebar tercihini değiştirmemeli');
});

test('app.js denetleyiciyi doğru bağımlılıklarla kuruyor', () => {
    assert.ok(APP.includes('ReaderVisibilityController?.init({'), 'init çağrısı yok');
    assert.ok(APP.includes('getSidebarOpen: () => SharedSidebarState.read(localStorage).open'),
        'getSidebarOpen boolean döndürmeli (nesne değil)');
    assert.ok(APP.includes('setSidebarOpen: (open, persist) => setSidebarOpen(open, persist)'),
        'setSidebarOpen bağlanmalı');
});
