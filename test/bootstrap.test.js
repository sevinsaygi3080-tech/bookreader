// Bootstrap: Ayarlar tam ekran düğmesi electronAPI.toggleFullscreen çağırır;
// API yoksa document fullscreen yedeğine düşer (jsdom; modül doğrudan yüklenir).
const assert = require('node:assert/strict');
const test = require('node:test');
const { JSDOM, available } = require('./jsdom-env.js');

test('bootstrap: tam ekran düğmesi toggleFullscreen çağırır, yoksa belge tam ekranına düşer', { skip: !available && 'jsdom yok' }, async () => {
    const dom = new JSDOM('<!doctype html><body><button id="btn-fullscreen"></button></body>');
    globalThis.document = dom.window.document;
    globalThis.window = dom.window;
    globalThis.location = dom.window.location;

    const toggled = [];
    dom.window.electronAPI = {
        isElectron: true,
        toggleFullscreen: async () => { toggled.push('ipc'); },
    };
    let docFullscreenCalls = 0;
    dom.window.document.documentElement.requestFullscreen = () => { docFullscreenCalls++; };

    require('../src/renderer/bootstrap.js');
    dom.window.document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    // DOMContentLoaded işleyicisi async; dinleyiciler senkron kurulur (ilk await yok).
    await new Promise((r) => setImmediate(r));

    const btn = dom.window.document.getElementById('btn-fullscreen');
    assert.ok(btn, 'tam ekran düğmesi yok');
    btn.click();
    assert.ok(toggled.length >= 1 && toggled[0] === 'ipc', 'toggleFullscreen IPC çağrılmalı');

    delete dom.window.electronAPI.toggleFullscreen;
    btn.click();
    assert.ok(docFullscreenCalls >= 1, 'IPC yokken belge tam ekranı istenmeli');
});

test('bootstrap: kenar menüsü düğmesi ePubViewer.doSidebar çağırır', { skip: !available && 'jsdom yok' }, async () => {
    const dom = new JSDOM('<!doctype html><body><button id="sidebar-toggle-btn"></button></body>');
    globalThis.document = dom.window.document;
    globalThis.window = dom.window;
    globalThis.location = dom.window.location;
    let sidebarCalls = 0;
    dom.window.ePubViewer = { doSidebar: () => { sidebarCalls++; } };
    dom.window.electronAPI = { isElectron: true };

    delete require.cache[require.resolve('../src/renderer/bootstrap.js')];
    require('../src/renderer/bootstrap.js');
    dom.window.document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    await new Promise((r) => setImmediate(r));

    const btn = dom.window.document.getElementById('sidebar-toggle-btn');
    assert.ok(btn, 'kenar menüsü düğmesi yok');
    btn.click();
    assert.ok(sidebarCalls >= 1, 'düğme doSidebar çağırmalı');
});

test('bootstrap: derin bağlantı ready sonrası openBookById hedefiyle açılır', { skip: !available && 'jsdom yok' }, async () => {
    const dom = new JSDOM('<!doctype html><body></body>');
    globalThis.document = dom.window.document;
    globalThis.window = dom.window;
    globalThis.location = dom.window.location;
    let deepCb = null;
    const opened = [];
    dom.window.electronAPI = {
        isElectron: true,
        onOpenDeepLink: (cb) => { deepCb = cb; },
    };
    dom.window.bookReaderApp = {
        ready: Promise.resolve(),
        openBookById: async (id, target) => { opened.push([id, target]); return true; },
    };

    delete require.cache[require.resolve('../src/renderer/bootstrap.js')];
    require('../src/renderer/bootstrap.js');
    dom.window.document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    await new Promise((r) => setImmediate(r));
    assert.equal(typeof deepCb, 'function', 'onOpenDeepLink kaydedilmeli');

    await deepCb({ bookId: 'b1', page: 2, highlight: 'g1' });
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(opened, [['b1', { page: 2, highlight: 'g1' }]]);
});

test('bootstrap: Ctrl+C seçili metni pano IPCsine gönderir, seçim yoksa dokunmaz', { skip: !available && 'jsdom yok' }, async () => {
    const dom = new JSDOM('<!doctype html><body></body>');
    globalThis.document = dom.window.document;
    globalThis.window = dom.window;
    globalThis.location = dom.window.location;
    const copied = [];
    dom.window.electronAPI = { isElectron: true, copyText: (t) => { copied.push(t); } };
    dom.window.getSelection = () => ({ toString: () => '  merhaba dünya  ' });

    delete require.cache[require.resolve('../src/renderer/bootstrap.js')];
    require('../src/renderer/bootstrap.js');

    const ev = new dom.window.KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true });
    dom.window.document.dispatchEvent(ev);
    assert.deepEqual(copied, ['merhaba dünya']);
    assert.equal(ev.defaultPrevented, true);

    dom.window.getSelection = () => ({ toString: () => '   ' });
    const ev2 = new dom.window.KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true });
    dom.window.document.dispatchEvent(ev2);
    assert.deepEqual(copied, ['merhaba dünya'], 'seçim yokken kopyalama denenmemeli');
    assert.equal(ev2.defaultPrevented, false);

    const ev3 = new dom.window.KeyboardEvent('keydown', { key: 'c', bubbles: true, cancelable: true });
    dom.window.document.dispatchEvent(ev3);
    assert.deepEqual(copied, ['merhaba dünya'], 'Ctrl olmadan kopyalama yok');
});

test('bootstrap: data-external bağlantısı güvenli açmadan gider', { skip: !available && 'jsdom yok' }, async () => {
    const dom = new JSDOM('<!doctype html><body><a data-external href="https://ornek.com/x">git</a></body>');
    globalThis.document = dom.window.document;
    globalThis.window = dom.window;
    globalThis.location = dom.window.location;
    const opened = [];
    dom.window.electronAPI = { isElectron: true, openExternal: (u) => { opened.push(u); } };

    delete require.cache[require.resolve('../src/renderer/bootstrap.js')];
    require('../src/renderer/bootstrap.js');
    dom.window.document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    await new Promise((r) => setImmediate(r));

    dom.window.document.querySelector('a[data-external]').click();
    assert.ok(opened.includes('https://ornek.com/x'), `dış bağlantı açılmalı: ${JSON.stringify(opened)}`);
});
