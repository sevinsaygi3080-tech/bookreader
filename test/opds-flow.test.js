// OPDS tarayıcısının gerçek DOM akışı: katalog ekle -> feed'e göz at -> kitap indir -> kitaplığa ekle.
// jsdom bu ortamda (Node 20) çalışmadığı için modül vm sandbox'ında sahte DOM ile koşturulur.
// Sahte opdsFetch main sürecin ağ katmanını taklit eder; gerçek SharedOpds/SharedI18n kullanılır.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)); };

// ---------- minimal DOM ----------
function makeNode(tag) {
    const node = {
        tagName: String(tag).toUpperCase(),
        children: [], parentNode: null,
        textContent: '', value: '', placeholder: '', title: '', disabled: false, type: '',
        dataset: {}, style: { setProperty() {} }, attrs: {}, listeners: {}, focused: false,
        setAttribute(k, v) { node.attrs[k] = String(v); },
        getAttribute(k) { return node.attrs[k]; },
        appendChild(c) { c.parentNode = node; node.children.push(c); return c; },
        prepend(c) { c.parentNode = node; node.children.unshift(c); },
        replaceChildren(...cs) {
            node.children.forEach(c => { c.parentNode = null; });
            node.children = [];
            cs.forEach(c => node.appendChild(c));
        },
        addEventListener(type, fn) { (node.listeners[type] ||= []).push(fn); },
        dispatch(type, ev = {}) {
            ev.target ||= node;
            (node.listeners[type] || []).forEach(fn => fn(ev));
        },
        click() { node.dispatch('click', { target: node }); },
        focus() { node.focused = true; },
        closest() { return null; },
        querySelector() { return null; },
        querySelectorAll() { return []; },
    };
    const classes = new Set();
    node.classList = {
        add(...cs) { cs.forEach(c => classes.add(c)); },
        remove(...cs) { cs.forEach(c => classes.delete(c)); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
            const want = force === undefined ? !classes.has(c) : !!force;
            if (want) classes.add(c); else classes.delete(c);
            return want;
        },
    };
    Object.defineProperty(node, 'className', {
        get() { return [...classes].join(' '); },
        set(v) { classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach(c => classes.add(c)); },
    });
    return node;
}

function findAll(node, cls, out = []) {
    if (node.classList?.contains(cls)) out.push(node);
    for (const c of node.children || []) findAll(c, cls, out);
    return out;
}
const findWithin = (root, cls) => findAll(root, cls);
const within = (node, cls) => findAll(node, cls);

function createBrowser({ feeds = {}, fetchImpl = null } = {}) {
    const documentListeners = {};
    const document = {
        body: makeNode('body'),
        createElement: (tag) => makeNode(tag),
        addEventListener: (type, fn) => { (documentListeners[type] ||= []).push(fn); },
        dispatch: (type, ev = {}) => { (documentListeners[type] || []).forEach(fn => fn(ev)); },
    };
    const store = new Map();
    const localStorage = {
        getItem: k => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: k => store.delete(k),
    };
    const calls = [];
    const loaded = [];
    const actions = [];

    const sandbox = {
        console, document, localStorage, URL, URLSearchParams, setTimeout, clearTimeout,
        electronAPI: {
            opdsFetch: fetchImpl || (async ({ url, responseType }) => {
                calls.push({ url, responseType });
                if (responseType === 'arraybuffer') {
                    return { success: true, buffer: Uint8Array.from([1, 2, 3]).buffer, bytes: 3, finalUrl: url };
                }
                const text = feeds[url];
                if (!text) return { success: false, error: 'feed bulunamadı: ' + url };
                return { success: true, text, finalUrl: url };
            }),
        },
        bookReaderApp: {
            loadBookFromBuffer: async (buffer, fileName, format) => { loaded.push({ buffer, fileName, format }); },
        },
        diagAction: (name, data) => actions.push({ name, data }),
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(read('src/shared/opds.js'), sandbox, { filename: 'shared/opds.js' });
    vm.runInContext(read('src/shared/i18n.js'), sandbox, { filename: 'shared/i18n.js' });
    vm.runInContext(read('src/renderer/opds-browser.js'), sandbox, { filename: 'opds-browser.js' });
    return { sandbox, document, calls, loaded, actions, store };
}

const ROOT_FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Katalog</title>
  <entry>
    <title>Alt Katalog</title>
    <link rel="subsection" href="/sub.xml" type="application/atom+xml;type=feed"/>
  </entry>
  <entry>
    <title>Örnek Kitap</title>
    <author><name>Yazar A</name></author>
    <link rel="http://opds-spec.org/acquisition" href="/books/ornek.epub" type="application/epub+zip"/>
  </entry>
</feed>`;
const SUB_FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Alt Katalog</title>
  <entry>
    <title>Dergi</title>
    <link rel="http://opds-spec.org/acquisition" href="/books/dergi.pdf" type="application/pdf"/>
  </entry>
</feed>`;
const FEEDS = {
    'https://catalog.example.com/opds.xml': ROOT_FEED,
    'https://catalog.example.com/sub.xml': SUB_FEED,
};

test('OPDS akışı: katalog ekle -> feed listele -> alt katalog -> geri -> indir -> kitaplığa ekle', async () => {
    const { sandbox, document, calls, loaded, actions, store } = createBrowser({ feeds: FEEDS });
    const t = (k) => sandbox.I18n.t(k);
    sandbox.OpdsBrowser.open();

    // modal iskeleti / boş durum
    assert.ok(findWithin(document.body, 'opds-modal').length === 1, 'modal açılmadı');
    assert.equal(findWithin(document.body, 'opds-empty').length, 1, 'boş katalog durumu yok');

    // katalog ekle (input'a yaz + düğmeye bas)
    const input = findWithin(document.body, 'opds-url-input')[0];
    input.value = 'https://catalog.example.com/opds.xml';
    findWithin(document.body, 'opds-add-btn')[0].click();
    assert.ok(input.value === '', 'eklendikten sonra input temizlenmeli');
    assert.ok(JSON.parse(store.get('opds-catalogs'))[0].url === 'https://catalog.example.com/opds.xml', 'katalog kalıcı hale gelmedi');
    assert.equal(findWithin(document.body, 'opds-catalog-name').length, 1, 'katalog listelenmedi');
    assert.ok(actions.some(a => a.name === 'opds-catalog-add'), 'katalog ekleme olayı kaydedilmedi');

    // katalog adına tıkla -> opdsFetch(text) -> feed ayrıştırıldı
    findWithin(document.body, 'opds-catalog-name')[0].click();
    await flush();
    assert.ok(calls.some(c => c.url === 'https://catalog.example.com/opds.xml' && c.responseType === 'text'), 'feed isteği yapılmadı');
    assert.equal(findWithin(document.body, 'opds-feed-title')[0].textContent, 'Katalog', 'feed başlığı görünmedi');
    assert.equal(findWithin(document.body, 'opds-entry').length, 2, 'feed entry listesi çizilmedi');
    assert.equal(findWithin(document.body, 'opds-entry-feed').length, 1, 'alt katalog girişi yok');
    assert.equal(findWithin(document.body, 'opds-entry-book').length, 1, 'kitap girişi yok');
    assert.ok(actions.some(a => a.name === 'opds-feed' && a.data.entries === 2), 'feed olayı kaydedilmedi');

    // alt katalog girişine tıkla -> sub feed
    within(findWithin(document.body, 'opds-entry-feed')[0], 'opds-entry-main')[0].click();
    await flush();
    assert.ok(calls.some(c => c.url === 'https://catalog.example.com/sub.xml'), 'alt katalog isteği yapılmadı');
    assert.equal(findWithin(document.body, 'opds-feed-title')[0].textContent, 'Alt Katalog');
    assert.equal(findWithin(document.body, 'opds-entry').length, 1, 'alt feed girişi çizilmedi');

    // geri düğmesi -> kök feed
    findWithin(document.body, 'opds-back-btn')[0].click();
    await flush();
    assert.equal(findWithin(document.body, 'opds-feed-title')[0].textContent, 'Katalog', 'geri gezinme çalışmadı');

    // kitabı indir -> opdsFetch(arraybuffer) -> loadBookFromBuffer
    const bookRow = findWithin(document.body, 'opds-entry-book')[0];
    within(bookRow, 'opds-download-btn')[0].click();
    await flush();
    assert.ok(calls.some(c => c.url === 'https://catalog.example.com/books/ornek.epub' && c.responseType === 'arraybuffer'), 'kitap ikili isteği yapılmadı');
    assert.equal(loaded.length, 1, 'kitap kitaplığa eklenmedi');
    assert.equal(loaded[0].fileName, 'ornek.epub', 'dosya adı yanlış');
    assert.equal(loaded[0].format, 'epub', 'format yanlış');
    assert.equal(loaded[0].buffer.byteLength, 3, 'buffer aktarılmadı');
    assert.equal(findWithin(document.body, 'opds-status')[0].textContent, t('opds.added'));
    assert.ok(actions.some(a => a.name === 'opds-download' && a.data.format === 'epub'), 'indirme olayı kaydedilmedi');

    // ikinci geri -> katalog listesine dönüş
    findWithin(document.body, 'opds-back-btn')[0].click();
    await flush();
    assert.equal(findWithin(document.body, 'opds-catalog-name').length, 1, 'katalog listesine dönülemedi');
});

test('OPDS akışı: oturum parolası feed ve indirme isteklerine gider, diske yazılmaz', async () => {
    const seen = [];
    const fetchImpl = async (args) => {
        seen.push(args);
        if (args.responseType === 'arraybuffer') {
            return { success: true, buffer: Uint8Array.from([1, 2, 3]).buffer, bytes: 3, finalUrl: args.url };
        }
        const text = FEEDS[args.url];
        if (!text) return { success: false, error: 'feed bulunamadı: ' + args.url };
        return { success: true, text, finalUrl: args.url };
    };
    const { sandbox, document, loaded, store } = createBrowser({ feeds: FEEDS, fetchImpl });
    sandbox.OpdsBrowser.open();
    findWithin(document.body, 'opds-url-input')[0].value = 'https://catalog.example.com/opds.xml';
    findWithin(document.body, 'opds-user-input')[0].value = 'kullanici';
    findWithin(document.body, 'opds-password-input')[0].value = 'sifre42';
    findWithin(document.body, 'opds-add-btn')[0].click();
    await flush();
    const stored = store.get('opds-catalogs') || '';
    assert.ok(!stored.includes('sifre42'), 'parola localStorage kataloglarına yazıldı');
    assert.ok(JSON.parse(stored)[0].username === 'kullanici', 'kullanıcı adı katalogla saklanmadı');
    assert.strictEqual(findWithin(document.body, 'opds-password-input')[0].value, '', 'parola alanı temizlenmeli');

    findWithin(document.body, 'opds-catalog-name')[0].click();
    await flush();
    const feedCall = seen.find((c) => c.url === 'https://catalog.example.com/opds.xml');
    assert.ok(feedCall?.username === 'kullanici' && feedCall?.password === 'sifre42',
        `feed isteğine oturum kimliği gitmedi: ${JSON.stringify(feedCall)}`);

    const bookRow = findWithin(document.body, 'opds-entry-book')[0];
    within(bookRow, 'opds-download-btn')[0].click();
    await flush();
    const dlCall = seen.find((c) => c.responseType === 'arraybuffer');
    assert.ok(dlCall?.username === 'kullanici' && dlCall?.password === 'sifre42',
        `indirme isteğine oturum kimliği gitmedi: ${JSON.stringify(dlCall)}`);
    assert.equal(loaded.length, 1, 'kimlikli akışta kitap kitaplığa eklenmedi');
});

test('OPDS akışı: hatalı/tekrar katalog ve başarısız istek durum satırında görünür', async () => {
    const { sandbox, document, store } = createBrowser({ feeds: FEEDS });
    const t = (k) => sandbox.I18n.t(k);
    sandbox.OpdsBrowser.open();
    const input = findWithin(document.body, 'opds-url-input')[0];
    const add = () => findWithin(document.body, 'opds-add-btn')[0].click();
    const status = () => findWithin(document.body, 'opds-status')[0].textContent;

    // geçersiz URL
    input.value = 'notaurl';
    add();
    assert.equal(status(), t('opds.invalidUrl'));
    assert.equal(store.has('opds-catalogs'), false, 'geçersiz katalog kaydedildi');

    // Enter tuşuyla geçerli katalog ekle
    input.value = 'https://catalog.example.com/opds.xml';
    input.dispatch('keydown', { key: 'Enter' });
    assert.equal(findWithin(document.body, 'opds-catalog-name').length, 1, 'Enter ile katalog eklenmedi');

    // tekrar ekleme
    input.value = 'https://catalog.example.com/opds.xml';
    add();
    assert.equal(status(), t('opds.alreadyAdded'));
    assert.equal(findWithin(document.body, 'opds-catalog-name').length, 1, 'yinelenen katalog eklendi');

    // opdsFetch başarısız -> hata mesajı görünür, sayfa boş kalmaz
    const { sandbox: s2, document: d2 } = createBrowser({
        fetchImpl: async () => ({ success: false, error: 'sunucu hatası' }),
    });
    s2.OpdsBrowser.open();
    const input2 = findWithin(d2.body, 'opds-url-input')[0];
    input2.value = 'https://catalog.example.com/opds.xml';
    findWithin(d2.body, 'opds-add-btn')[0].click();
    findWithin(d2.body, 'opds-catalog-name')[0].click();
    await flush();
    const status2 = findWithin(d2.body, 'opds-status')[0].textContent;
    assert.ok(status2.includes(s2.I18n.t('opds.error')) && status2.includes('sunucu hatası'), 'fetch hatası gösterilmedi: ' + status2);
});

test('OPDS akışı: Escape ile kapanır, tekrar open() modalı yeniden kurmaz', async () => {
    const { sandbox, document } = createBrowser({ feeds: FEEDS });
    sandbox.OpdsBrowser.open();
    assert.equal(findWithin(document.body, 'opds-modal').length, 1);
    const modal = findWithin(document.body, 'opds-modal')[0];

    // init() document.click/keydown dinleyicilerini kurar; Escape modalı kapatır
    sandbox.OpdsBrowser.init();
    sandbox.document.dispatch('keydown', { key: 'Escape', target: { closest: () => null } });
    assert.ok(modal.classList.contains('hidden'), 'Escape modalı kapatmadı');

    sandbox.OpdsBrowser.open();
    assert.equal(findWithin(document.body, 'opds-modal').length, 1, 'yeniden open() ikinci modal oluşturdu');
    assert.equal(modal.classList.contains('hidden'), false, 'yeniden açılmadı');
});

test('OPDS odağı: Tab modal içinde sarılır, gizli bölüm dışarıda kalır, kapanış odağı açana döner', async () => {
    const { sandbox, document } = createBrowser({ feeds: FEEDS });
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    document.activeElement = opener;

    sandbox.OpdsBrowser.open();
    sandbox.OpdsBrowser.init();
    const modal = findWithin(document.body, 'opds-modal')[0];
    const closeBtn = findWithin(document.body, 'opds-close')[0];
    const input = findWithin(document.body, 'opds-url-input')[0];
    const addBtn = findWithin(document.body, 'opds-add-btn')[0];
    assert.ok(input.focused, 'açılışta odak URL alanına gitmedi');

    const keydown = (ev) => {
        ev.preventDefault = () => { ev.defaultPrevented = true; };
        document.dispatch('keydown', ev);
        return ev;
    };

    // Son görünür öğedeyken Tab ilk öğeye sarılır (gizli feed'deki geri düğmesi listede yok).
    document.activeElement = addBtn;
    closeBtn.focused = false;
    let ev = keydown({ key: 'Tab' });
    assert.ok(ev.defaultPrevented, 'son öğede Tab engellenmedi');
    assert.ok(closeBtn.focused, 'Tab ilk öğeye sarmadı');

    // İlk öğedeyken Shift+Tab son görünür öğeye sarılır.
    document.activeElement = closeBtn;
    addBtn.focused = false;
    ev = keydown({ key: 'Tab', shiftKey: true });
    assert.ok(ev.defaultPrevented, 'ilk öğede Shift+Tab engellenmedi');
    assert.ok(addBtn.focused, 'Shift+Tab son öğeye sarmadı');

    // Odak modal dışındaysa Tab ilk öğeye alınır.
    document.activeElement = opener;
    closeBtn.focused = false;
    ev = keydown({ key: 'Tab' });
    assert.ok(ev.defaultPrevented && closeBtn.focused, 'dışarıdaki odak içeri alınmadı');

    // Ortadaki öğede Tab doğal akışa bırakılır.
    document.activeElement = input;
    input.focused = false;
    ev = keydown({ key: 'Tab' });
    assert.ok(!ev.defaultPrevented && !input.focused, 'orta öğede tuzak gereksiz müdahale etti');

    // Escape kapanınca odak açan düğmeye döner.
    opener.focused = false;
    keydown({ key: 'Escape' });
    assert.ok(modal.classList.contains('hidden'), 'Escape modalı kapatmadı');
    assert.ok(opener.focused, 'kapanışta odak açana dönmedi');
});

test('OPDS feed yarışı: geç gelen eski yanıt yeni feed\'i ezmez', async () => {
    let resolveSlow = null;
    const { sandbox, document } = createBrowser({
        fetchImpl: ({ url }) => {
            if (url.includes('slow.example.com')) {
                return new Promise((resolve) => {
                    resolveSlow = () => resolve({ success: true, text: ROOT_FEED, finalUrl: url });
                });
            }
            return Promise.resolve({ success: true, text: SUB_FEED, finalUrl: url });
        },
    });
    sandbox.OpdsBrowser.open();
    const addCatalog = (url) => {
        const input = findWithin(document.body, 'opds-url-input')[0];
        input.value = url;
        findWithin(document.body, 'opds-add-btn')[0].click();
    };
    addCatalog('https://slow.example.com/opds.xml');
    addCatalog('https://catalog.example.com/sub.xml');

    // Yavaş kataloga gir (yanıt beklemede), geri dön, hızlı kataloğa gir.
    findWithin(document.body, 'opds-catalog-name')[0].click();
    findWithin(document.body, 'opds-back-btn')[0].click();
    findWithin(document.body, 'opds-catalog-name')[1].click();
    await flush();
    assert.equal(findWithin(document.body, 'opds-feed-title')[0].textContent, 'Alt Katalog');
    assert.equal(findWithin(document.body, 'opds-entry').length, 1);

    // Eski yanıt geç gelince görünüm yeni feed'de kalmalı.
    resolveSlow();
    await flush();
    assert.equal(findWithin(document.body, 'opds-feed-title')[0].textContent, 'Alt Katalog', 'eski yanıt başlığı ezdi');
    assert.equal(findWithin(document.body, 'opds-entry').length, 1, 'eski yanıt girdileri ezdi');
    assert.equal(within(findWithin(document.body, 'opds-entry')[0], 'opds-entry-title')[0].textContent, 'Dergi');
});
