// Crash-recovery davranışı: bindCrashRecovery gövdesi vm sandbox'ında sahte
// zamanlayıcı/belge/pencere ile koşulur (15 sn periyodik flush, visibilitychange,
// beforeunload, ana süreç quit isteğine yanıt). jsdom gerekmez.
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'position-controller.js'), 'utf8');

function loadBindBody() {
    const m = SCRIPT.match(/    bindCrashRecovery\(\) \{[\s\S]*?\n    \}/);
    assert.ok(m, 'bindCrashRecovery kaynakta bulunamadı');
    return m[0]
        .replaceAll('this.#crashRecoveryTimer', 'this.__timer')
        .replaceAll('this.flushPendingPositionSave', 'this.__flushPos')
        .replaceAll('this.#getPdfViewer?.()?.flushNoteDraft?.()', 'this.__pdfViewer.flushNoteDraft?.()')
        .replace('    bindCrashRecovery() {', '')
        .replace(/\n    \}$/, '');
}

function makeEnv() {
    const calls = { pos: 0, draft: 0, quitDone: 0, diag: [] };
    const intervals = [];
    const docListeners = {};
    const winListeners = {};
    let quitCb = null;
    const self = {
        __timer: null,
        __flushPos: () => { calls.pos++; },
        __pdfViewer: { flushNoteDraft: () => { calls.draft++; } },
    };
    const ctx = {
        self,
        document: {
            visibilityState: 'visible',
            addEventListener: (name, fn) => { docListeners[name] = fn; },
        },
        window: {
            addEventListener: (name, fn) => { winListeners[name] = fn; },
            electronAPI: {
                onFlushBeforeQuit: (cb) => { quitCb = cb; },
                flushBeforeQuitDone: () => { calls.quitDone++; },
            },
        },
        setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
        clearInterval: () => {},
        diagAction: (name, payload) => calls.diag.push([name, payload]),
        console,
    };
    vm.runInNewContext(`(function () {\n${loadBindBody()}\n}).call(self)`, ctx);
    return { calls, intervals, docListeners, winListeners, getQuitCb: () => quitCb, ctx, self };
}

test('crash-recovery: 15 sn periyodik flush zamanlayıcısı kurulur ve çalışır', () => {
    const env = makeEnv();
    assert.strictEqual(env.intervals.length, 1);
    assert.strictEqual(env.intervals[0].ms, 15000);
    assert.strictEqual(env.self.__timer, 1);
    env.intervals[0].fn();
    assert.strictEqual(env.calls.pos, 1);
});

test('crash-recovery: visibilitychange yalnızca hidden durumunda flush eder (taslak dahil)', () => {
    const env = makeEnv();
    assert.strictEqual(typeof env.docListeners.visibilitychange, 'function');
    env.ctx.document.visibilityState = 'hidden';
    env.docListeners.visibilitychange();
    assert.strictEqual(env.calls.pos, 1);
    assert.strictEqual(env.calls.draft, 1, 'açık not taslağı da kaydedilmeli');
    env.ctx.document.visibilityState = 'visible';
    env.docListeners.visibilitychange();
    assert.strictEqual(env.calls.pos, 1, 'visible durumunda flush olmamalı');
    assert.strictEqual(typeof env.winListeners.beforeunload, 'function');
    env.winListeners.beforeunload();
    assert.strictEqual(env.calls.pos, 2);
    assert.strictEqual(env.calls.draft, 2);
});

test('crash-recovery: quit flush isteğinde taslak+konum kaydedilir ve done yanıtı verilir', async () => {
    const env = makeEnv();
    const cb = env.getQuitCb();
    assert.strictEqual(typeof cb, 'function', 'onFlushBeforeQuit dinleyicisi yok');
    await cb();
    assert.strictEqual(env.calls.draft, 1);
    assert.strictEqual(env.calls.pos, 1);
    assert.strictEqual(env.calls.diag.length, 1);
    assert.strictEqual(env.calls.diag[0][0], 'flush-before-quit');
    assert.deepStrictEqual(Object.keys(env.calls.diag[0][1]), []);
    assert.strictEqual(env.calls.quitDone, 1);
});
