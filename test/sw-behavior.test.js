// Service worker davranış testi (jsdom/tarayıcı yok): public/sw.js vm sandbox'ında
// sahte self + caches ile koşturulur; install/offline fetch/activate temizliği
// gerçek olay akışıyla doğrulanır.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const SW_CODE = fs.readFileSync(path.join(__dirname, '..', 'public', 'sw.js'), 'utf8');

// Sahte CacheStorage: Map tabanlı, addAll/keys/delete/match destekli.
function createCacheStub() {
    const stores = new Map(); // cache adı -> Map(url -> response)
    const open = async (name) => {
        if (!stores.has(name)) stores.set(name, new Map());
        const store = stores.get(name);
        return {
            addAll: async (urls) => { for (const u of urls) store.set(u, { url: u, cached: true }); },
            match: async (req) => store.get(new URL(req.url).pathname) || store.get(req.url) || undefined,
            put: async (req, res) => { store.set(new URL(req.url).pathname, res); },
        };
    };
    return {
        stores,
        open,
        match: async (req) => {
            for (const store of stores.values()) {
                const hit = store.get(new URL(req.url).pathname) || store.get(req.url);
                if (hit) return hit;
            }
            return undefined;
        },
        keys: async () => [...stores.keys()],
        delete: async (name) => stores.delete(name),
    };
}

// sw.js'i sandbox'ta koşturur; kaydedilen dinleyiciler ve yardımcılar döner.
function loadSw({ networkOk = true } = {}) {
    const listeners = {};
    const cachesStub = createCacheStub();
    const waitables = [];
    const sandbox = {
        caches: cachesStub,
        fetch: async () => (networkOk ? { url: 'network', ok: true } : Promise.reject(new Error('offline'))),
        console,
        Promise,
    };
    sandbox.self = {
        addEventListener: (name, fn) => { (listeners[name] ??= []).push(fn); },
        skipWaiting: async () => { sandbox.self.__skipped = true; },
        clients: { claim: async () => { sandbox.self.__claimed = true; } },
    };
    vm.createContext(sandbox);
    vm.runInContext(SW_CODE, sandbox);

    const dispatch = async (name, payload = {}) => {
        for (const fn of listeners[name] || []) {
            const event = {
                waitUntil: (p) => waitables.push(Promise.resolve(p).catch((e) => { throw e; })),
                ...payload,
            };
            await fn(event);
        }
        await Promise.all(waitables.splice(0));
    };
    return { sandbox, caches: cachesStub, dispatch };
}

test('install: çekirdek URL listesi cache\'lenir ve skipWaiting çağrılır', async () => {
    const { caches, dispatch, sandbox } = loadSw();
    await dispatch('install', {});
    const names = [...caches.stores.keys()];
    assert.strictEqual(names.length, 1, `tek cache beklenirdi: ${names}`);
    const store = caches.stores.get(names[0]);
    for (const url of ['/', '/index.html', '/src/renderer/app.js']) {
        assert.ok(store.has(url), `önbellekte yok: ${url}`);
    }
    assert.ok(sandbox.self.__skipped, 'skipWaiting çağrılmadı');
});

test('fetch: önbellekteki istek çevrimdışında önbellekten yanıtlanır', async () => {
    const { dispatch, sandbox } = loadSw({ networkOk: false });
    await dispatch('install', {});
    const seen = [];
    await dispatch('fetch', {
        request: { url: 'https://app.test/index.html' },
        respondWith: (p) => seen.push(p),
    });
    const response = await Promise.resolve(seen[0]);
    assert.strictEqual(response.url, '/index.html', 'yanıt önbellekten gelmedi');
});

test('fetch: önbellekte olmayan istek ağa düşer', async () => {
    const { dispatch, sandbox } = loadSw({ networkOk: true });
    await dispatch('install', {});
    const seen = [];
    await dispatch('fetch', {
        request: { url: 'https://app.test/src/renderer/library.js' },
        respondWith: (p) => seen.push(p),
    });
    const response = await Promise.resolve(seen[0]);
    assert.strictEqual(response.url, 'network', 'ağ yedeği çalışmadı');
});

test('activate: eski adlı cache\'ler silinir, güncel kalır', async () => {
    const { caches, dispatch, sandbox } = loadSw();
    caches.stores.set('epub-viewer-v1', new Map([['/eski', { eski: true }]]));
    caches.stores.set('epub-viewer-v2', new Map());
    await dispatch('activate', {});
    assert.ok(!caches.stores.has('epub-viewer-v1'), 'eski cache silinmedi');
    assert.ok(caches.stores.has('epub-viewer-v2'), 'güncel cache silindi');
    assert.ok(sandbox.self.__claimed, 'clients.claim çağrılmadı');
});
