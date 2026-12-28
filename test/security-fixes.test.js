// Kapanış flush'ı, IPv6 SSRF filtresi ve boyut sınırı regresyonları.
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { validateFetchUrl } = require('../src/shared/opds.js');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

test('IPv6 yerel adres aralıkları engellenir', () => {
    for (const host of ['fd12:3456::1', 'fc00:1::5', 'fe80:1:2::1', 'febf::1', 'fec0::1', 'ff02::1', '::1']) {
        assert.strictEqual(validateFetchUrl(`http://[${host}]/`).ok, false, host);
    }
});

test('genel IPv6 ve fc/fd ile başlayan alan adları serbest kalır', () => {
    for (const url of ['http://[2001:4860:4860::8888]/', 'https://fdroid.org/', 'https://fcbook.example.com/']) {
        assert.strictEqual(validateFetchUrl(url).ok, true, url);
    }
});

test('kapanış onayı, süren konum kaydı bitmeden gönderilmez', async () => {
    let quit;
    let release;
    let done = 0;
    const ctx = {
        window: {
            addEventListener: () => {},
            electronAPI: {
                onFlushBeforeQuit: (cb) => { quit = cb; },
                flushBeforeQuitDone: () => { done++; },
            },
        },
        document: { addEventListener: () => {} },
        setInterval: () => 1, setTimeout: () => 1, clearTimeout: () => {},
        diagAction: () => {}, console,
    };
    vm.runInNewContext(read('src/renderer/position-controller.js'), ctx);
    const controller = ctx.window.PositionController;
    controller.init({
        getLibrary: () => ({ updateBookPosition: () => new Promise((resolve) => { release = resolve; }) }),
    });
    controller.bindCrashRecovery();
    controller.queuePositionSave('1', { page: 2 });
    controller.flushPendingPositionSave(); // debounce yazmayı kapanıştan önce başlatmış
    const closing = quit();
    await new Promise((resolve) => setImmediate(resolve));
    assert.strictEqual(done, 0, 'yazma sürerken onay gitmemeli');
    release();
    await closing;
    assert.strictEqual(done, 1);
});

test('readCapped sınır aşılınca indirmeyi keser', async () => {
    const source = read('src/main/main.js').match(/async function readCapped[\s\S]*?\n}\n/)[0];
    const readCapped = vm.runInNewContext(`(${source})`, { Buffer });
    let reads = 0;
    let cancelled = false;
    const res = { body: { getReader: () => ({
        read: async () => { reads++; return { done: false, value: new Uint8Array(4) }; },
        cancel: async () => { cancelled = true; },
    }) } };
    const out = await readCapped(res, 10);
    assert.strictEqual(out.buf, null);
    assert.strictEqual(reads, 3);
    assert.strictEqual(cancelled, true);
});

test('XSS: güvenilmeyen veri innerHTML yerine textContent/DOM ile yazılır (SAST regresyonu)', () => {
    // AI anahtar sözcükleri kitap metninden gelir; meta.innerHTML ile basılmamalı.
    const ai = read('src/renderer/ai-summary-controller.js');
    assert.ok(!ai.includes('meta.innerHTML'), 'ai-summary meta hâlâ innerHTML kullanıyor');
    assert.ok(ai.includes('createTextNode'), 'ai-summary DOM text node kullanmıyor');
    // PDF hata iletileri dosya içeriği/iç hata metni taşıyabilir; innerHTML'e gömülmez.
    const pdf = read('src/renderer/pdf-viewer.js');
    assert.ok(!pdf.includes("PDF yüklenemedi: ${err.message}</div>"), 'pdf-viewer hata iletisi innerHTML');
    assert.ok(pdf.includes('errEl.textContent'), 'pdf-viewer hata iletisi textContent olmalı');
    // Kart/recent kimlikleri öznitelik bağlamında kaçışlanır (ithal yedekten gelebilir).
    const lib = read('src/renderer/library.js');
    assert.ok(lib.includes('const escId = libEscapeHtml(book.id)'), 'kart kimliği kaçışlanmıyor');
    assert.ok(!lib.includes('data-id="${book.id}"'), 'kartta kaçışsız data-id kaldı');
    assert.ok(!lib.includes('data-id="${b.id}"'), 'recent şeridinde kaçışsız data-id kaldı');
});
