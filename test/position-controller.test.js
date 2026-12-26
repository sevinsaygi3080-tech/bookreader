// PositionController testleri: anında bellek güncellemesi, 1 sn debounce flush,
// bekleyen yazmaların toplanması ve kilitlenme kurtarma flush akışı.
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'position-controller.js'), 'utf8');

// Zamanlayıcıları elle sürebilen sahte ortam: her test kendi context'inde çalışır.
function makeEnv({ book } = {}) {
    const timers = [];
    let idSeq = 1;
    const docListeners = {};
    const winListeners = {};
    const lib = {
        updateBookPositionCalls: [],
        updateBookPosition: async (bookId, pos) => {
            lib.updateBookPositionCalls.push([bookId, pos]);
        },
    };
    const flushedNoteDrafts = [];
    let flushDoneCalled = false;
    let flushHandler = null;

    const window = {
        PositionController: null,
        BookmarkController: {
            refreshCalls: 0,
            refreshBookmarkButton() { this.refreshCalls++; },
        },
        addEventListener: (name, fn) => { winListeners[name] = fn; },
        electronAPI: {
            onFlushBeforeQuit: (fn) => { flushHandler = fn; },
            flushBeforeQuitDone: () => { flushDoneCalled = true; },
        },
    };
    const document = {
        visibilityState: 'visible',
        addEventListener: (name, fn) => { docListeners[name] = fn; },
    };
    const ctx = {
        window,
        document,
        console,
        diagAction: () => {},
        setTimeout: (fn, ms) => { const id = idSeq++; timers.push({ id, fn, ms, interval: false }); return id; },
        setInterval: (fn, ms) => { const id = idSeq++; timers.push({ id, fn, ms, interval: true }); return id; },
        clearTimeout: (id) => { const i = timers.findIndex(t => t.id === id && !t.interval); if (i >= 0) timers.splice(i, 1); },
        clearInterval: (id) => { const i = timers.findIndex(t => t.id === id && t.interval); if (i >= 0) timers.splice(i, 1); },
        Promise,
        Set,
    };
    vm.runInNewContext(SCRIPT, ctx);
    const ctrl = window.PositionController;
    ctrl.init({
        getCurrentBook: () => book || null,
        getLibrary: () => lib,
        getPdfViewer: () => ({ flushNoteDraft: () => flushedNoteDrafts.push(1) }),
    });
    return {
        ctrl, lib, timers, docListeners, winListeners, flushedNoteDrafts, book, window, document,
        get flushDoneCalled() { return flushDoneCalled; },
        fireFlush: async () => { await flushHandler(); },
        get hasFlushHandler() { return flushHandler !== null; },
    };
}

test('queuePositionSave: konumu anında bellekte birleştirir ve yer imi düğmesini tazeler', () => {
    const env = makeEnv({ book: { id: 'b1', lastPosition: { page: 1 } } });
    env.ctrl.queuePositionSave('b1', { page: 5, scroll: 0.4 });
    assert.deepEqual(env.book.lastPosition, { page: 5, scroll: 0.4 });
    assert.equal(env.window.BookmarkController.refreshCalls, 1);
    // debounce zamanlayıcısı kuruldu (~1000 ms)
    assert.ok(env.timers.some(t => !t.interval && t.ms === 1000));
});

test('queuePositionSave: bookId yoksa hiçbir şey yapmaz', () => {
    const env = makeEnv();
    env.ctrl.queuePositionSave(null, { page: 2 });
    assert.equal(env.timers.length, 0);
    assert.equal(env.window.BookmarkController.refreshCalls, 0);
});

test('debounce: 1 sn sonra tek flush yapılır, ardışık çağrılar beklemeyi kaydırır', async () => {
    const env = makeEnv({ book: { id: 'b1' } });
    env.ctrl.queuePositionSave('b1', { page: 2 });
    env.ctrl.queuePositionSave('b1', { page: 3 }); // ikinci çağrı beklemeyi yeniler
    // ilk zamanlayıcıyı temizle: clear sonrası yalnızca yeni 1000 ms zamanlayıcı kalmalı
    assert.equal(env.timers.filter(t => !t.interval).length, 1);
    const t = env.timers.find(t2 => !t2.interval);
    await t.fn();
    assert.deepEqual(env.lib.updateBookPositionCalls, [['b1', { page: 3 }]]);
});

test('flushPendingPositionSave: bekleyeni yazar ve aynı Promise ile aktif yazmaları bekletir', async () => {
    const env = makeEnv({ book: { id: 'b1' } });
    let release;
    const gate = new Promise((r) => { release = r; });
    env.lib.updateBookPosition = (id, pos) => {
        env.lib.updateBookPositionCalls.push([id, pos]);
        return gate;
    };
    env.ctrl.queuePositionSave('b1', { page: 9 });
    const flushP = env.ctrl.flushPendingPositionSave();
    let settled = false;
    flushP.then(() => { settled = true; });
    await Promise.resolve();
    assert.equal(settled, false); // aktif yazma bitmeden flush dönmez
    release();
    await flushP;
    assert.equal(settled, true);
    assert.deepEqual(env.lib.updateBookPositionCalls, [['b1', { page: 9 }]]);
    await env.ctrl.flushPendingPositionSave(); // bekleyen kalmadı: no-op
    assert.equal(env.lib.updateBookPositionCalls.length, 1);
});

test('bindCrashRecovery: 15 sn periyodik flush kurar', async () => {
    const env = makeEnv({ book: { id: 'b1' } });
    env.ctrl.bindCrashRecovery();
    const interval = env.timers.find(t => t.interval && t.ms === 15000);
    assert.ok(interval, 'periyodik zamanlayıcı yok');
    env.ctrl.queuePositionSave('b1', { page: 11 });
    await interval.fn();
    assert.deepEqual(env.lib.updateBookPositionCalls, [['b1', { page: 11 }]]);
});

test('bindCrashRecovery: sayfa gizlenince not taslağı + flush yapılır', async () => {
    const env = makeEnv({ book: { id: 'b1' } });
    env.ctrl.bindCrashRecovery();
    env.ctrl.queuePositionSave('b1', { page: 12 });
    env.docListeners.visibilitychange({}); // visibilityState hâlâ visible: flush yok
    assert.deepEqual(env.lib.updateBookPositionCalls, []);
    env.document.visibilityState = 'hidden';
    env.docListeners.visibilitychange({});
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(env.flushedNoteDrafts.length, 1);
    assert.deepEqual(env.lib.updateBookPositionCalls, [['b1', { page: 12 }]]);
});

test('bindCrashRecovery: main kapanış flush isterse yanıtlar ve done bildirir', async () => {
    const env = makeEnv({ book: { id: 'b1' } });
    env.ctrl.bindCrashRecovery();
    assert.ok(env.hasFlushHandler, 'onFlushBeforeQuit dinleyicisi kurulmalı');
    env.ctrl.queuePositionSave('b1', { page: 13 });
    await env.fireFlush();
    assert.deepEqual(env.lib.updateBookPositionCalls, [['b1', { page: 13 }]]);
    assert.equal(env.flushDoneCalled, true);
});
