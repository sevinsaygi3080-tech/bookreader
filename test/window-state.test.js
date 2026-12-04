const assert = require('assert');
const test = require('node:test');
const WindowState = require('../src/shared/window-state.js');

const DISPLAY = { x: 0, y: 0, width: 1920, height: 1080 };

test('sanitize geçerli durumu korur', () => {
    const s = WindowState.sanitize({ width: 1000, height: 700, x: 100, y: 50, maximized: false }, DISPLAY);
    assert.deepStrictEqual(s, { width: 1000, height: 700, x: 100, y: 50, maximized: false });
});

test('sanitize mínimo boyut uygular ve varsayılan döner', () => {
    const s = WindowState.sanitize({ width: 100, height: 100 }, DISPLAY);
    assert.strictEqual(s.width, WindowState.MIN.width);
    assert.strictEqual(s.height, WindowState.MIN.height);
    assert.strictEqual(s.x, null);
    const d = WindowState.sanitize(null, DISPLAY);
    assert.strictEqual(d.width, WindowState.DEFAULTS.width);
    assert.strictEqual(d.height, WindowState.DEFAULTS.height);
});

test('sanitize pencereyi ekranın dışına tamamen taşımaz', () => {
    const s = WindowState.sanitize({ width: 1000, height: 700, x: 5000, y: 5000 }, DISPLAY);
    assert.ok(s.x + s.width > DISPLAY.x, 'pencere yatayda tamamen ekran dışı');
    assert.ok(s.y + s.height > DISPLAY.y, 'pencere dikeyde tamamen ekran dışı');
    assert.ok(s.x >= DISPLAY.x - s.width + WindowState.MARGIN);
    assert.ok(s.y <= DISPLAY.y + DISPLAY.height - WindowState.MARGIN);
});

test('sanitize ekran büyüklüğünü aşan boyutu kırpar', () => {
    const s = WindowState.sanitize({ width: 99999, height: 99999, x: 10, y: 10 }, DISPLAY);
    assert.strictEqual(s.width, DISPLAY.width);
    assert.strictEqual(s.height, DISPLAY.height);
});

test('sanitize geçersiz tipleri temizler', () => {
    const s = WindowState.sanitize({ width: 'abc', height: NaN, x: 'k', y: Infinity, maximized: 'evet' }, DISPLAY);
    assert.strictEqual(s.width, WindowState.DEFAULTS.width);
    assert.strictEqual(s.x, null);
    assert.strictEqual(s.y, null);
    assert.strictEqual(s.maximized, false);
});

test('sanitize display yoksa yalnızca sınır uygular', () => {
    const s = WindowState.sanitize({ width: 500, height: 500, x: -9999, y: -9999 }, null);
    assert.strictEqual(s.width, WindowState.MIN.width);
    assert.strictEqual(s.x, -9999);
});
