const assert = require('assert');
const test = require('node:test');
const V = require('../src/shared/pdf-view.js');

test('normalizeRotation: [0,360) aralığına indirger, geçersiz 0', () => {
    assert.strictEqual(V.normalizeRotation(0), 0);
    assert.strictEqual(V.normalizeRotation(90), 90);
    assert.strictEqual(V.normalizeRotation(360), 0);
    assert.strictEqual(V.normalizeRotation(-90), 270);
    assert.strictEqual(V.normalizeRotation(450), 90);
    assert.strictEqual(V.normalizeRotation('180'), 180);
    assert.strictEqual(V.normalizeRotation(NaN), 0);
    assert.strictEqual(V.normalizeRotation(undefined), 0);
    assert.strictEqual(V.normalizeRotation('abc'), 0);
});

test('clampZoom: [0.5, 3.0] aralığına kıstırır, geçersiz 1.0', () => {
    assert.strictEqual(V.clampZoom(1.0), 1.0);
    assert.strictEqual(V.clampZoom(0.1), V.ZOOM_MIN);
    assert.strictEqual(V.clampZoom(99), V.ZOOM_MAX);
    assert.strictEqual(V.clampZoom(NaN), 1.0);
    assert.strictEqual(V.clampZoom(2, 1, 2.5), 2);
    assert.strictEqual(V.clampZoom(9, 1, 2.5), 2.5);
});
