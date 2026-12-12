const assert = require('assert');
const test = require('node:test');
const { createRealInput } = require('./real-input.js');

function fakeDom({ topIsButton = true, visible = true } = {}) {
    const calls = [];
    return {
        calls,
        send(method, params) { calls.push({ method, params }); return Promise.resolve({}); },
        evaluate(expression) {
            if (expression.includes('fromRatio')) {
                return Promise.resolve(JSON.stringify({ left: 10, top: 20, width: 100, height: 40 }));
            }
            if (expression.includes('getBoundingClientRect')) {
                return Promise.resolve(JSON.stringify({
                    x: 120, y: 40, width: visible ? 32 : 0, height: visible ? 32 : 0,
                    display: visible ? 'flex' : 'none', visibility: 'visible',
                    hit: topIsButton, top: topIsButton ? 'BUTTON.zoom' : 'DIV#overlay',
                }));
            }
            return Promise.resolve(false);
        },
    };
}

test('gerçek tıklama: merkez koordinat ve iki fare olayı gönderir', async () => {
    const dom = fakeDom();
    const input = createRealInput(dom);
    const point = await input.click('[data-action="zoom-in"]');
    assert.deepStrictEqual(point, { x: 120, y: 40, width: 32, height: 32, display: 'flex', visibility: 'visible', hit: true, top: 'BUTTON.zoom' });
    assert.deepStrictEqual(dom.calls.map(c => c.params.type), ['mousePressed', 'mouseReleased']);
    assert.ok(dom.calls.every(c => c.params.button === 'left' && c.params.clickCount === 1));
    assert.deepStrictEqual(dom.calls.map(c => [c.params.x, c.params.y]), [[120, 40], [120, 40]]);
});

test('gerçek tıklama: overlay varsa olay gönderilmez', async () => {
    const dom = fakeDom({ topIsButton: false });
    const input = createRealInput(dom);
    await assert.rejects(() => input.click('button'), /üstü kapalı/);
    assert.strictEqual(dom.calls.length, 0);
});

test('gerçek tıklama: görünmez öğe reddedilir, olay gönderilmez', async () => {
    const dom = fakeDom({ visible: false });
    const input = createRealInput(dom);
    await assert.rejects(() => input.click('button'), /görünmez/);
    assert.strictEqual(dom.calls.length, 0);
});

test('gerçek tuş: Shift+R iki aşamalı klavye olayı ve modifier', async () => {
    const dom = fakeDom();
    const input = createRealInput(dom);
    await input.key('R', 'KeyR', 82, { shiftKey: true });
    assert.deepStrictEqual(dom.calls.map(c => c.method), ['Input.dispatchKeyEvent', 'Input.dispatchKeyEvent']);
    assert.deepStrictEqual(dom.calls.map(c => c.params.type), ['keyDown', 'keyUp']);
    assert.deepStrictEqual(dom.calls.map(c => c.params.key), ['R', 'R']);
    assert.ok(dom.calls.every(c => c.params.modifiers === 8 && c.params.windowsVirtualKeyCode === 82));
});

test('sürükleme: basılı sol tuşla hareket, oranlı koordinatlar', async () => {
    const dom = fakeDom();
    const input = createRealInput(dom);
    const points = await input.drag('p', 0.1, 0.9);
    assert.deepStrictEqual(points, { x1: 20, y1: 40, x2: 100 });
    assert.strictEqual(dom.calls[0].params.type, 'mousePressed');
    assert.strictEqual(dom.calls.at(-1).params.type, 'mouseReleased');
    assert.strictEqual(dom.calls.at(-1).params.x, 100);
    assert.ok(dom.calls.slice(1, -1).every(c => c.params.type === 'mouseMoved' && c.params.button === 'left'));
});

test('waitFor: durum sağlanınca değeri verir, zaman aşımında son durumu bildirir', async () => {
    let count = 0;
    const dom = fakeDom();
    dom.evaluate = async (expression) => {
        if (expression.includes('getBoundingClientRect')) throw new Error('çağrılmamalı');
        return ++count >= 3 ? 'hazır' : false;
    };
    const input = createRealInput(dom);
    assert.strictEqual(await input.waitFor('() => window.durum', { timeoutMs: 1000, intervalMs: 1 }), 'hazır');
    const never = fakeDom();
    never.evaluate = async () => false;
    await assert.rejects(() => createRealInput(never).waitFor('() => false', { timeoutMs: 1, intervalMs: 0 }), /zaman aşımı/);
});
