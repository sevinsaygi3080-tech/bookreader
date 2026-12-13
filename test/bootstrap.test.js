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

function loadBootstrap(html, electronAPI, jsdomOpts = {}) {
    const dom = new JSDOM(`<!doctype html><body>${html}</body>`, { url: 'http://127.0.0.1/', ...jsdomOpts });
    globalThis.document = dom.window.document;
    globalThis.window = dom.window;
    globalThis.location = dom.window.location;
    try { globalThis.localStorage = dom.window.localStorage; } catch { globalThis.localStorage = undefined; }
    dom.window.electronAPI = electronAPI;
    delete require.cache[require.resolve('../src/renderer/bootstrap.js')];
    require('../src/renderer/bootstrap.js');
    dom.window.document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    return dom;
}

test('bootstrap: görünümü PDF kaydetme düğmesi durum metinlerini yazar', { skip: !available && 'jsdom yok' }, async () => {
    const html = '<button id="btn-save-view-pdf"></button><span id="save-view-status"></span>';
    const tick = () => new Promise((r) => setImmediate(r));

    // API yok: kullanılamıyor
    let dom = loadBootstrap(html, { isElectron: true });
    dom.window.document.getElementById('btn-save-view-pdf').click();
    await tick();
    assert.equal(dom.window.document.getElementById('save-view-status').textContent, 'Kullanılamıyor');

    // Başarı
    dom = loadBootstrap(html, { isElectron: true, printPageToPdf: async () => ({ success: true, bytes: 2048 }) });
    dom.window.document.getElementById('btn-save-view-pdf').click();
    await tick();
    assert.ok(dom.window.document.getElementById('save-view-status').textContent.includes('Kaydedildi (2 KB)'));

    // İptal
    dom = loadBootstrap(html, { isElectron: true, printPageToPdf: async () => ({ success: false, canceled: true }) });
    dom.window.document.getElementById('btn-save-view-pdf').click();
    await tick();
    assert.equal(dom.window.document.getElementById('save-view-status').textContent, 'İptal edildi');

    // Hata fırlatma
    dom = loadBootstrap(html, { isElectron: true, printPageToPdf: async () => { throw new Error('yazıcı yok'); } });
    dom.window.document.getElementById('btn-save-view-pdf').click();
    await tick();
    assert.ok(dom.window.document.getElementById('save-view-status').textContent.includes('Hata: yazıcı yok'));
});

test('bootstrap: sıfırlama düğmesi okuma ayarlarını siler', { skip: !available && 'jsdom yok' }, async () => {
    const dom = new JSDOM('<!doctype html><body><button id="btn-reset"></button><div class="chips" data-chips="reading-theme"></div><div class="chips" data-chips="font-size"></div></body>', { url: 'http://127.0.0.1/' });
    globalThis.document = dom.window.document;
    globalThis.window = dom.window;
    globalThis.location = dom.window.location;
    globalThis.localStorage = dom.window.localStorage;
    globalThis.confirm = () => true;
    dom.window.localStorage.setItem('reading-theme', 'dark');
    dom.window.localStorage.setItem('font-size', '18');
    dom.window.localStorage.setItem('baska-anahtar', 'kalir');
    dom.window.electronAPI = { isElectron: true };

    delete require.cache[require.resolve('../src/renderer/bootstrap.js')];
    require('../src/renderer/bootstrap.js');
    dom.window.document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    await new Promise((r) => setImmediate(r));

    dom.window.document.getElementById('btn-reset').click();
    assert.equal(dom.window.localStorage.getItem('reading-theme'), null);
    assert.equal(dom.window.localStorage.getItem('font-size'), null);
    assert.equal(dom.window.localStorage.getItem('baska-anahtar'), 'kalir');
});

test('bootstrap: dil çipleri aktif sınıfı ve dil değişimini uygular', { skip: !available && 'jsdom yok' }, async () => {
    const applied = [];
    const setCalls = [];
    const dom = loadBootstrap(
        '<button class="lang-chip" data-value="tr"></button><button class="lang-chip" data-value="en"></button>',
        { isElectron: true }
    );
    dom.window.I18n = {
        current: () => 'tr',
        set: (v) => { setCalls.push(v); return v; },
        applyDom: (doc, lang) => { applied.push(lang || 'current'); },
    };
    // I18n, DCL işleyicisi çalıştığında hazır olmalı: yeniden yükle.
    delete require.cache[require.resolve('../src/renderer/bootstrap.js')];
    require('../src/renderer/bootstrap.js');
    dom.window.document.dispatchEvent(new dom.window.Event('DOMContentLoaded'));
    await new Promise((r) => setImmediate(r));

    const [trChip, enChip] = dom.window.document.querySelectorAll('.lang-chip');
    assert.ok(trChip.classList.contains('active'), 'tr çipi başlangıçta aktif olmalı');
    assert.ok(!enChip.classList.contains('active'));
    enChip.click();
    assert.deepEqual(setCalls, ['en']);
    assert.ok(enChip.classList.contains('active') && !trChip.classList.contains('active'), 'aktif çip değişmeli');
    assert.ok(applied.includes('en'), 'dil değişimi DOMa uygulanmalı');
});

test('bootstrap: onOpenBook pdf/epub dosyalarını doğru yola iletir', { skip: !available && 'jsdom yok' }, async () => {
    const loaded = [];
    const doBookCalls = [];
    let openCb = null;
    const dom = loadBootstrap('', {
        isElectron: true,
        onOpenBook: (cb) => { openCb = cb; },
        readFile: async () => new ArrayBuffer(4),
    });
    dom.window.bookReaderApp = {
        ready: Promise.resolve(),
        loadBookFromBuffer: async (buf, name, format) => { loaded.push([name, format]); },
    };
    globalThis.EpubViewer = { instance: { doBook: async (buf, opts) => { doBookCalls.push(opts); } } };

    await openCb('/tmp/x.pdf');
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(loaded, [['x.pdf', 'pdf']]);
    await openCb('/tmp/y.epub');
    await new Promise((r) => setImmediate(r));
    assert.equal(doBookCalls.length, 1);
    assert.equal(doBookCalls[0].name, 'y.epub');
    assert.equal(doBookCalls[0].encoding, 'binary');
    await openCb('/tmp/z.txt');
    assert.equal(loaded.length, 1, 'txt dosyası açılmamalı');
    assert.equal(doBookCalls.length, 1);
});

test('bootstrap: sürüm etiketi getAppVersion ile doldurulur', { skip: !available && 'jsdom yok' }, async () => {
    const dom = loadBootstrap('<span id="app-version"></span>', {
        isElectron: true,
        getAppVersion: async () => '9.9.9',
    });
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    assert.equal(dom.window.document.getElementById('app-version').textContent, 'BookReader v9.9.9');
});

test('bootstrap: toggleFullscreen yoksa belge tam ekranı yedeğine düşer', { skip: !available && 'jsdom yok' }, async () => {
    const dom = loadBootstrap('<button id="btn-fullscreen"></button>', { isElectron: true });
    let exited = 0;
    let entered = 0;
    Object.defineProperty(dom.window.document, 'fullscreenElement', { value: {}, configurable: true });
    dom.window.document.exitFullscreen = () => { exited++; };
    dom.window.document.documentElement.requestFullscreen = () => { entered++; };

    dom.window.document.getElementById('btn-fullscreen').click();
    assert.equal(exited, 1, 'tam ekran açıksa çıkış istenmeli');
    assert.equal(entered, 0);
});

test('bootstrap: uygulama başlatma hatası hata katmanına yazılır', { skip: !available && 'jsdom yok' }, async () => {
    const dom = loadBootstrap(
        '<div class="app"><div class="error hidden"><span class="error-title"></span><span class="error-info"></span></div></div>',
        { isElectron: true }
    );
    await new Promise((r) => setImmediate(r));
    const errEl = dom.window.document.querySelector('.app .error');
    assert.ok(!errEl.classList.contains('hidden'), 'hata katmanı görünmeli');
    assert.equal(dom.window.document.querySelector('.error-title').textContent, 'Başlatma hatası');
    assert.ok(dom.window.document.querySelector('.error-info').textContent.includes('BookReaderApp'), 'hata bilgisi yazılmalı');
});

test('bootstrap: file:// protokolünde hata katmanı gösterilir ve dinleyiciler kurulmaz', { skip: !available && 'jsdom yok' }, async () => {
    let toggled = 0;
    const dom = loadBootstrap(
        '<div class="app"><div class="error hidden"><span class="error-title"></span><span class="error-description"></span></div></div><button id="btn-fullscreen"></button>',
        { toggleFullscreen: async () => { toggled++; } },
        { url: 'file:///tmp/x.html' }
    );
    await new Promise((r) => setImmediate(r));
    const err = dom.window.document.querySelector('.app .error');
    assert.ok(!err.classList.contains('hidden'), 'hata katmanı görünmeli');
    assert.ok(dom.window.document.querySelector('.error-title').textContent.includes('file://'));
    dom.window.document.getElementById('btn-fullscreen').click();
    assert.equal(toggled, 0, 'erken dönüş sonrası dinleyici kurulmamalı');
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
