// #9/#15 davranış testi: sidebar sekme açma/kapama ve kalıcılık, jsdom OLMADAN test edilir.
// Gerçek fonksiyonlar src/renderer/script.js içinden çıkarılıp vm sandbox'ında fake DOM
// ve fake localStorage ile çalıştırılır — kaynak dizesi değil, gerçek davranış sınanır.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'script.js'), 'utf8');
const SharedSidebarState = require('../src/shared/sidebar-state.js');

function extract(name) {
    const m = SRC.match(new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`));
    assert.ok(m, `${name} kaynakta bulunamadı`);
    return m[0];
}

function makeEnv({ out = false } = {}) {
    const classes = new Set(out ? ['out'] : []);
    const wrapper = {
        classList: {
            contains: (c) => classes.has(c),
            toggle(c, force) {
                const on = force === undefined ? !classes.has(c) : force;
                if (on) classes.add(c); else classes.delete(c);
            },
        },
    };
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const calls = { prepare: [], tabs: [] };
    const ctx = {
        document: { querySelector: (sel) => (sel === '.sidebar-wrapper' ? wrapper : null) },
        window: { bookReaderApp: { prepareSidebar: (t) => calls.prepare.push(t) } },
        localStorage,
        SharedSidebarState,
        SharedTabs: { activateTab: (_doc, tab) => calls.tabs.push(tab) },
        console,
    };
    const fns = ['activateSidebarTab', 'setSidebarOpen', 'openSidebarTab'].map(extract).join('\n');
    vm.runInNewContext(fns, ctx);
    return { ctx, calls, store, classes };
}

test('openSidebarTab kapalı menüyü açar, sekmeyi ve tercihi kalıcı yazar, hazırlığı çağırır', () => {
    const { ctx, calls, store, classes } = makeEnv({ out: true });
    vm.runInNewContext('openSidebarTab("notes")', ctx);
    assert.deepStrictEqual(calls.tabs, ['notes'], 'sekme aktifleşmeli');
    assert.deepStrictEqual(calls.prepare, ['notes'], 'prepareSidebar çağrılmalı');
    assert.equal(classes.has('out'), false, 'menü açılmış olmalı');
    assert.equal(store.get('sidebar-tab'), 'notes', '#8: son sekme kalıcı');
    assert.equal(store.get('sidebar-open'), '1', '#8: açık durum kalıcı');
});

test('openSidebarTab menü açıkken de prepareSidebar çağırır, menüyü bozmadan (#15)', () => {
    const { ctx, calls, classes, store } = makeEnv({ out: false });
    vm.runInNewContext('openSidebarTab("notes")', ctx);
    assert.deepStrictEqual(calls.prepare, ['notes'], 'açık menüde hazırlık atlanmamalı');
    assert.equal(classes.has('out'), false, 'menü açık kalmalı');
    assert.equal(store.get('sidebar-tab'), 'notes');
});

test('setSidebarOpen(false) kapalı durumu kalıcı yazar (#8)', () => {
    const { ctx, store, classes } = makeEnv({ out: false });
    vm.runInNewContext('setSidebarOpen(false)', ctx);
    assert.equal(classes.has('out'), true);
    assert.equal(store.get('sidebar-open'), '0');
});

test('setSidebarOpen(open, false) geçici açar — tercih yazmaz (#showReader senaryosu)', () => {
    const { ctx, store, classes } = makeEnv({ out: true });
    vm.runInNewContext('setSidebarOpen(false, false)', ctx);
    assert.equal(classes.has('out'), true);
    assert.equal(store.has('sidebar-open'), false, 'persist=false ise yazılmamalı');
});
