const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const vm = require('vm');

const CODE = fs.readFileSync(require.resolve('../src/renderer/raf-watchdog.js'), 'utf8');

function makeWindow({ syncNative = false } = {}) {
    const native = new Map();
    const timers = new Map();
    const cleared = [];
    let nextTimer = 1;
    const window = {
        __rafWatchdog: false,
        performance: { now: () => 100 },
        requestAnimationFrame(cb) {
            const id = Symbol('native-raf');
            native.set(id, cb);
            if (syncNative) cb(123); // standart dışı eşzamanlı ateşleme
            return id;
        },
        cancelAnimationFrame(id) { native.delete(id); },
        setTimeout(fn, ms) {
            const id = nextTimer++;
            timers.set(id, { fn, ms });
            return id;
        },
        clearTimeout(id) { cleared.push(id); timers.delete(id); },
    };
    const ctx = { window, performance: window.performance, setTimeout: window.setTimeout, clearTimeout: window.clearTimeout, console };
    vm.createContext(ctx);
    vm.runInContext(CODE, ctx);
    return { window, native, timers, cleared };
}

test('rAF bekçisi: yerel rAF gelmeyince yedek 50 ms içinde çalışır', () => {
    const { window, timers } = makeWindow();
    let calls = 0;
    const id = window.requestAnimationFrame(() => { calls++; });
    assert.strictEqual(timers.size, 1);
    assert.strictEqual(timers.get(1).ms, 50);
    timers.get(1).fn();
    assert.strictEqual(calls, 1);
    assert.ok(id);
});

test('rAF bekçisi: yedek ateşlenince zamanlayıcı ve kayıt temizlenir', () => {
    const { window, timers, cleared } = makeWindow();
    let calls = 0;
    window.requestAnimationFrame(() => { calls++; });
    timers.get(1).fn();
    assert.strictEqual(calls, 1);
    assert.deepStrictEqual(cleared, [1], 'tamamlanan yedek zamanlayıcı clearTimeout ile kapanmalı');
    assert.strictEqual(timers.size, 0, 'tamamlanan iş Mapte kalmamalı');
});

test('rAF bekçisi: iptal edilen kare yedekten de iptal edilir', () => {
    const { window, native, timers } = makeWindow();
    let calls = 0;
    const id = window.requestAnimationFrame(() => { calls++; });
    window.cancelAnimationFrame(id);
    assert.strictEqual(native.size, 0);
    assert.strictEqual(timers.size, 0);
    assert.strictEqual(calls, 0);
});

test('rAF bekçisi: yerel callback eşzamanlı ateşlenirse kayıt arkada kalmaz', () => {
    const { window, timers } = makeWindow({ syncNative: true });
    let calls = 0;
    window.requestAnimationFrame(() => { calls++; });
    assert.strictEqual(calls, 1);
    assert.strictEqual(timers.size, 0, 'eşzamanlı ateşlemede yedek zamanlayıcı temizlenmeli');
});

test('rAF bekçisi: yerel callback ile yedek yarışırsa callback bir kez çalışır', () => {
    const { window, native, timers } = makeWindow();
    let calls = 0;
    const id = window.requestAnimationFrame(() => { calls++; });
    const fallback = timers.get(1).fn;
    native.get(id)(100);
    fallback(); // yedek zamanlayıcı sonradan da tetiklense aynı iş ikinci kez yapılmaz
    assert.strictEqual(calls, 1, 'yerel ve yedek birlikte aynı işi iki kez yapmamalı');
});
