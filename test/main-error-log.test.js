// main-error-log.js birim testleri (saf mantık; Electron gerekmez, geçici dizin).
// Amaç: main süreç çökme günlüğünün doğruluğu + PII/boyut güvenliği + budama.
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
    readErrors, recordError, errorsFile, MAX_ENTRIES, MAX_MESSAGE, MAX_STACK,
} = require('../src/shared/main-error-log.js');

function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'mel-')); }

test('recordError yazır, readErrors geri okur', () => {
    const dir = tmpDir();
    const entry = recordError(dir, 'uncaughtException', new Error('çökme mesajı'));
    assert.ok(entry, 'entry dönmeli');
    assert.strictEqual(entry.type, 'uncaughtException');
    assert.strictEqual(entry.message, 'çökme mesajı');
    const back = readErrors(dir);
    assert.strictEqual(back.length, 1);
    assert.strictEqual(back[0].message, 'çökme mesajı');
    assert.strictEqual(back[0].type, 'uncaughtException');
    assert.ok(back[0].time, 'zaman damgası olmalı');
    fs.rmSync(dir, { recursive: true, force: true });
});

test('recordError Error olmayan reason\'i de kaydeder', () => {
    const dir = tmpDir();
    const entry = recordError(dir, 'unhandledRejection', 'salt metin');
    assert.ok(entry);
    assert.strictEqual(entry.message, 'salt metin');
    assert.strictEqual(readErrors(dir)[0].message, 'salt metin');
    fs.rmSync(dir, { recursive: true, force: true });
});

test('message/stack kırpılır (PII/boyut güvenliği)', () => {
    const dir = tmpDir();
    const big = new Error('x'.repeat(MAX_MESSAGE + 500));
    big.stack = 'y'.repeat(MAX_STACK + 500);
    const entry = recordError(dir, 'uncaughtException', big);
    assert.strictEqual(entry.message.length, MAX_MESSAGE);
    assert.strictEqual(entry.stack.length, MAX_STACK);
    fs.rmSync(dir, { recursive: true, force: true });
});

test('MAX_ENTRIES aşımında en yeniler tutulur (budama)', () => {
    const dir = tmpDir();
    for (let i = 0; i < MAX_ENTRIES + 10; i++) recordError(dir, 'uncaughtException', new Error('e' + i));
    const all = readErrors(dir);
    assert.strictEqual(all.length, MAX_ENTRIES);
    assert.strictEqual(all[all.length - 1].message, 'e' + (MAX_ENTRIES + 9), 'son kayıt en yeni olmalı');
    fs.rmSync(dir, { recursive: true, force: true });
});

test('dosya yok/bozuksa readErrors toleranslı (asla fırlatmaz)', () => {
    const dir = tmpDir();
    assert.deepStrictEqual(readErrors(dir), [], 'dosya yok → boş');
    fs.writeFileSync(errorsFile(dir), 'bozuk\n{json değil\n{"time":"t"}\n');
    const back = readErrors(dir);
    assert.strictEqual(back.length, 1, 'yalnızca geçerli JSON satırı korunur');
    fs.rmSync(dir, { recursive: true, force: true });
});

test('recordError yazılamayan hedefte asla fırlatmaz (null döner)', () => {
    const dir = tmpDir();
    const blocker = path.join(dir, 'blocker');
    fs.writeFileSync(blocker, 'x'); // dosya; dizin gibi kullanılamaz → mkdir hata
    const res = recordError(blocker, 'uncaughtException', new Error('x'));
    assert.strictEqual(res, null, 'hata yutulup null dönmeli');
    fs.rmSync(dir, { recursive: true, force: true });
});
