// Tanılama (diagnostics) modülü: log halkası, global yakalama, gizlilikli rapor kurma.
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const D = require('../src/shared/diagnostics.js');

test('log toplayıcısı halka arabelleği sınırını korur', () => {
    const c = D.createLogCollector({ maxEntries: 5 });
    for (let i = 0; i < 10; i++) c.add('error', [`hata ${i}`]);
    assert.strictEqual(c.size, 5);
    const list = c.entries();
    assert.strictEqual(list[0].text, 'hata 5');
    assert.strictEqual(list[4].text, 'hata 9');
    assert.ok(list[0].t && list[0].level === 'error');
    c.clear();
    assert.strictEqual(c.size, 0);
});

test('log girdileri kırpılır ve stringleştirilir', () => {
    const c = D.createLogCollector();
    c.add('warning', ['uzun', { a: 1 }, new Error('patlama')]);
    const e = c.entries()[0];
    assert.ok(e.text.includes('"a":1'));
    assert.ok(e.text.includes('patlama'));
    const long = D.truncate('x'.repeat(1000));
    assert.ok(long.length < 600 && long.includes('krk'));
});

test('global yakalama console.error ve olayları toplar, geri yükler', () => {
    const listeners = {};
    const fakeWin = {
        console: {
            error(...a) { this._last = a; },
            warn(...a) { this._lastWarn = a; },
        },
        addEventListener: (n, fn) => { listeners[n] = fn; },
        removeEventListener: (n) => { delete listeners[n]; },
    };
    const c = D.createLogCollector();
    const restore = D.installGlobalCapture(fakeWin, c);
    fakeWin.console.error('konsol hatası', new Error('boom'));
    fakeWin.console.warn('uyarı');
    listeners.error({ message: 'olay hatası', error: new Error('olay') });
    listeners.unhandledrejection({ reason: new Error('red') });
    const list = c.entries();
    assert.strictEqual(list.length, 4);
    assert.deepStrictEqual(list.map(e => e.level), ['error', 'warning', 'error', 'error']);
    assert.ok(list[0].text.includes('konsol hatası'));
    assert.ok(list[3].text.includes('red'));
    restore();
    assert.strictEqual(listeners.error, undefined, 'geri yüklemede olay dinleyicisi kalkmalı');
});

test('mutlak yollar raporda yalnızca dosya adına iner', () => {
    assert.strictEqual(D.basenameOnly('/home/elma/kitaplar/deneme.pdf'), 'deneme.pdf');
    assert.strictEqual(D.basenameOnly('C:\\Users\\x\\a.epub'), 'a.epub');
    assert.strictEqual(D.basenameOnly(''), '');
    const s = D.sanitizeBook({ id: 'b1', title: 'Kitap', format: 'pdf', filePath: '/home/elma/gizli/dosya.pdf', pageCount: 12 });
    assert.strictEqual(s.fileName, 'dosya.pdf');
    assert.ok(!JSON.stringify(s).includes('/home/elma'), 'raporda mutlak yol olmamalı');
    assert.strictEqual(s.pageCount, 12);
    assert.strictEqual(D.sanitizeBook(null), null);
});

test('buildDiagnostics: tüm bölümler ve sınırlar doğru', () => {
    const books = Array.from({ length: 80 }, (_, i) => ({
        id: `b${i}`, title: `Kitap ${i}`, format: i % 2 ? 'epub' : 'pdf', filePath: `/data/k${i}.pdf`,
    }));
    const logs = Array.from({ length: 300 }, (_, i) => ({ t: 't', level: 'error', text: `log ${i}` }));
    const report = D.buildDiagnostics({
        app: { version: '4.0.0', platform: 'linux', locale: 'tr-TR', userAgent: 'UA' },
        libs: { pdfjs: '5.7.284', epubjs: '0.3' },
        library: books,
        settings: { theme: 'dark' },
        currentBook: books[0],
        logs,
    });
    assert.ok(report.generatedAt);
    assert.strictEqual(report.app.version, '4.0.0');
    assert.strictEqual(report.libs.pdfjs, '5.7.284');
    assert.strictEqual(report.library.total, 80);
    assert.strictEqual(report.library.reported, D.MAX_BOOKS, 'rapor kitap sınırı uygulamalı');
    assert.deepStrictEqual(report.library.formats, { pdf: 25, epub: 25 });
    assert.strictEqual(report.logs.length, D.MAX_ENTRIES, 'log sınırı uygulamalı');
    assert.strictEqual(report.currentBook.fileName, 'k0.pdf');
    assert.ok(!JSON.stringify(report).includes('/data/'), 'raporda yol içermemeli');
    assert.deepStrictEqual(report.settings, { theme: 'dark' });
});

test('buildDiagnostics runtime alanlarını korur, eksikleri null yapar', () => {
    const report = D.buildDiagnostics({
        app: {
            version: '4.1.68', electron: '40.0.0', node: '22.0.0', chrome: '140.0.0',
            v8: '14.0.0', platform: 'linux', arch: 'x64', packaged: true,
        },
        extra: {
            update: { configured: true },
            backupHealth: { healthy: true, checked: 3, invalid: 0, latest: { bookCount: 2, encrypted: true } },
        },
    });
    assert.strictEqual(report.app.electron, '40.0.0');
    assert.strictEqual(report.app.node, '22.0.0');
    assert.strictEqual(report.app.chrome, '140.0.0');
    assert.strictEqual(report.app.v8, '14.0.0');
    assert.strictEqual(report.app.packaged, true);
    assert.strictEqual(report.extra.backupHealth.latest.encrypted, true);
    const empty = D.buildDiagnostics();
    assert.strictEqual(empty.app.electron, null);
    assert.strictEqual(empty.app.node, null);
    assert.strictEqual(empty.app.packaged, null);
});

test('buildDiagnostics eksik/girdisiz çağrıda çökmez', () => {
    const report = D.buildDiagnostics();
    assert.strictEqual(report.app.version, null);
    assert.strictEqual(report.library.total, 0);
    assert.deepStrictEqual(report.logs, []);
    const report2 = D.buildDiagnostics({ library: 'bozuk', logs: 'bozuk', settings: 42 });
    assert.strictEqual(report2.library.total, 0);
    assert.deepStrictEqual(report2.logs, []);
    assert.deepStrictEqual(report2.settings, {});
});

test('buildDiagnostics recentActions: action seviyesindeki logları ayırır, 20 ile sınırlar', () => {
    const logs = [];
    for (let i = 0; i < 30; i++) logs.push({ t: 't', level: 'action', text: `eylem-${i}` });
    logs.push({ t: 't', level: 'error', text: 'hata' });
    logs.push({ t: 't', level: 'warning', text: 'uyarı' });
    const report = D.buildDiagnostics({ logs });
    assert.strictEqual(report.recentActions.length, 20, 'son 20 eylem tutulmalı');
    assert.strictEqual(report.recentActions[0].text, 'eylem-10');
    assert.strictEqual(report.recentActions[19].text, 'eylem-29');
    assert.ok(report.recentActions.every(l => l.level === 'action'), 'yalnızca action seviyesi');
    assert.strictEqual(report.logs.length, 32, 'logların tamamı korunmalı');
    // eylem yoksa boş dizi
    assert.deepStrictEqual(D.buildDiagnostics({ logs: [{ t: 't', level: 'error', text: 'x' }] }).recentActions, []);
});

test('renderer exportDiagnostics: var olmayan SharedDiagnostics.collectDiagnostics çağrılmasın', () => {
    // AppImage duman testi bunu yakaladı: SharedDiagnostics sadece buildDiagnostics sağlar.
    assert.strictEqual(D.collectDiagnostics, undefined, 'SharedDiagnostics.collectDiagnostics mevcut olmamalı');
    const script = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/public-api.js'), 'utf8');
    assert.ok(!script.includes('SharedDiagnostics.collectDiagnostics('), 'var olmayan API çağrısı kaldı');
    assert.ok(script.includes('window.bookReaderApp?.collectDiagnostics?.()'), 'rapor üretimi app metoduna bağlı değil');
});
