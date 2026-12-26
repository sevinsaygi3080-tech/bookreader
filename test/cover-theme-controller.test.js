// CoverThemeController testleri: kapaktan tema uygulama, kitap başına kalıcılık,
// kullanıcı tema tercihi önceliği ve aç/kapa davranışı.
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'cover-theme-controller.js'), 'utf8');

function makeEnv({ book, stored = {}, extracted } = {}) {
    const store = new Map(Object.entries(stored));
    const Storage = {
        get: (k, d) => (store.has(k) ? store.get(k) : (d ?? null)),
        set: (k, v) => { store.set(k, String(v)); },
        remove: (k) => { store.delete(k); },
    };
    const cssVars = {};
    const document = {
        documentElement: {
            style: {
                setProperty: (k, v) => { cssVars[k] = v; },
                removeProperty: (k) => { delete cssVars[k]; },
            },
        },
    };
    const window = {
        SharedCoverColors: {
            defaultTheme: () => ({ bg: '#fff', fg: '#000', accent: '#1565c0' }),
            extractThemeFromCover: async () => extracted,
        },
    };
    vm.runInNewContext(SCRIPT, { window, document, Storage, console });
    const facade = { getCurrentBook: () => book || null };
    window.CoverThemeController.init(facade);
    return {
        ctrl: window.CoverThemeController,
        cssVars,
        store,
        facade,
        window,
        Storage,
    };
}

test('init: kullanıcı tercihi yoksa kapak teması etkin başlar', () => {
    const { ctrl } = makeEnv();
    assert.equal(ctrl.isEnabled(), true);
});

test('init: cover-theme-enabled=0 ise devre dışı başlar', () => {
    const { ctrl } = makeEnv({ stored: { 'cover-theme-enabled': '0' } });
    assert.equal(ctrl.isEnabled(), false);
});

test('kapaksız kitap: varsayılan tema uygulanır, kalıcı yazı yazılmaz', async () => {
    const { ctrl, cssVars, store } = makeEnv({ book: { id: 'b1' } });
    await ctrl.onBookOpened({ id: 'b1' });
    assert.equal(cssVars['--cover-bg'], '#fff');
    assert.equal(cssVars['--cover-fg'], '#000');
    assert.equal(cssVars['--cover-accent'], '#1565c0');
    assert.equal(store.has('cover-theme-b1'), false);
});

test('kapaktan tema çıkarma: bulunan tema uygulanır ve saklanır', async () => {
    const extracted = { bg: '#1a237e', fg: '#ffffff', accent: '#ffd54f', source: 'cover' };
    const { ctrl, cssVars, store } = makeEnv({
        book: { id: 'b2', cover: 'blob:kapak' },
        extracted,
    });
    await ctrl.onBookOpened({ id: 'b2', cover: 'blob:kapak' });
    assert.equal(cssVars['--cover-bg'], '#1a237e');
    assert.equal(cssVars['--cover-fg'], '#ffffff');
    assert.equal(cssVars['--cover-accent'], '#ffd54f');
    assert.deepEqual(JSON.parse(store.get('cover-theme-b2')), extracted);
});

test('çıkarım başarısızsa (fallback): varsayılan tema uygulanır, saklanmaz', async () => {
    const { ctrl, cssVars, store } = makeEnv({
        book: { id: 'b3', cover: 'blob:kapak' },
        extracted: { source: 'fallback' },
    });
    await ctrl.onBookOpened({ id: 'b3', cover: 'blob:kapak' });
    assert.equal(cssVars['--cover-bg'], '#fff');
    assert.equal(store.has('cover-theme-b3'), false);
});

test('kayıtlı tema önceliklidir: kapak çıkarımı hiç çağrılmaz', async () => {
    const saved = { bg: '#004d40', fg: '#ffffff', accent: '#ffab91' };
    const env = makeEnv({
        book: { id: 'b4', cover: 'blob:kapak' },
        stored: { 'cover-theme-b4': JSON.stringify(saved) },
        extracted: { bg: 'olmamalı', source: 'cover' },
    });
    await env.ctrl.onBookOpened({ id: 'b4', cover: 'blob:kapak' });
    assert.equal(env.cssVars['--cover-bg'], '#004d40');
    // bozuk JSON kaydı: yok sayılır, varsayılan yol çalışır
    const env2 = makeEnv({
        book: { id: 'b5', cover: 'blob:kapak' },
        stored: { 'cover-theme-b5': '{bozuk' },
        extracted: { source: 'fallback' },
    });
    await env2.ctrl.onBookOpened({ id: 'b5', cover: 'blob:kapak' });
    assert.equal(env2.cssVars['--cover-bg'], '#fff');
});

test('kullanıcı temasını değiştirince kitabın kayıtlı teması silinir', async () => {
    const env = makeEnv({
        book: { id: 'b6' },
        stored: { 'cover-theme-b6': JSON.stringify({ bg: '#111', fg: '#eee' }) },
    });
    await env.ctrl.onBookOpened({ id: 'b6' }); // kayıtlı tema uygulanır
    assert.equal(env.cssVars['--cover-bg'], '#111');
    env.ctrl.onUserThemeChanged();
    assert.equal(env.store.has('cover-theme-b6'), false);
});

test('toggle: kapatınca varsayılan temaya döner; açınca kitap teması yeniden denenir', async () => {
    const extracted = { bg: '#b71c1c', fg: '#fff', accent: '#ffcdd2', source: 'cover' };
    const { ctrl, cssVars, facade } = makeEnv({
        book: { id: 'b7', cover: 'blob:kapak' },
        extracted,
    });
    await ctrl.onBookOpened({ id: 'b7', cover: 'blob:kapak' });
    assert.equal(cssVars['--cover-bg'], '#b71c1c');

    assert.equal(ctrl.toggle(), false); // kapat
    assert.equal(ctrl.isEnabled(), false);
    assert.equal(cssVars['--cover-bg'], '#fff'); // varsayılana döndü

    assert.equal(ctrl.toggle(), true); // aç
    assert.equal(ctrl.isEnabled(), true);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(cssVars['--cover-bg'], '#b71c1c'); // kapak teması geri geldi
});

test('kitap yoksa/etkin değilse onBookOpened no-op', async () => {
    const { ctrl, cssVars } = makeEnv({ book: null });
    await ctrl.onBookOpened(null);
    assert.deepEqual(cssVars, {});
    const env2 = makeEnv({ book: { id: 'x' }, stored: { 'cover-theme-enabled': '0' } });
    await env2.ctrl.onBookOpened({ id: 'x', cover: 'blob:k' });
    assert.deepEqual(env2.cssVars, {});
});
