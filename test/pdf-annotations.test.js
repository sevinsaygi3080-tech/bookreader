const assert = require('assert');
const { buildTextModel, findRects } = require('../src/shared/pdf-annotations.js');

const item = (str, x, width, y = 700) => ({
    str,
    transform: [16, 0, 0, 16, x, y],
    width,
    height: 16,
});

const model = buildTextModel([item('Hello test world', 50, 109.36)]);
assert.strictEqual(model.lower, 'hellotestworld');

const rects = findRects('test', model, new Set());
assert.strictEqual(rects.length, 1);
assert.ok(Math.abs(rects[0].x - (50 + (6 / 16) * 109.36)) < 0.01);
assert.ok(Math.abs(rects[0].width - (4 / 16) * 109.36) < 0.01);
assert.ok(Math.abs(rects[0].height - 16) < 0.01);
assert.strictEqual(rects[0].rotate, 0);

// Döndürülmüş metin: transform açısı korunur.
const rotatedModel = buildTextModel([{
    str: 'dikey test',
    transform: [0, 16, -16, 0, 50, 700],
    width: 80,
    height: 16,
}]);
const rotated = findRects('test', rotatedModel, new Set());
assert.strictEqual(rotated[0].rotate, 90);
assert.ok(Math.abs(rotated[0].y - (700 - 16 * 0.22)) < 0.01);

// Boşluk farkı eşleşmeyi bozmaz.
const spaced = findRects('Hello   test', model, new Set());
assert.strictEqual(spaced.length, 1);

// Türkçe büyük harf eşleşmesi.
const turkish = buildTextModel([item('İSTANBUL', 50, 80)]);
assert.ok(findRects('istanbul', turkish, new Set()));

// Aynı metnin ikinci tekrarı, kullanılmamış eşleşmeye gider.
const repeated = buildTextModel([item('kelime', 50, 40), item('kelime', 100, 40)]);
const used = new Set();
const first = findRects('kelime', repeated, used);
const second = findRects('kelime', repeated, used);
assert.strictEqual(first[0].x, 50);
assert.strictEqual(second[0].x, 100);
assert.strictEqual(findRects('kelime', repeated, used), null);

// Farklı öğelere yayılan vurgu tek dikdörtgende birleşir.
const split = buildTextModel([item('foo', 50, 30), item('bar', 80, 30)]);
const joined = findRects('foobar', split, new Set());
assert.strictEqual(joined.length, 1);
assert.strictEqual(joined[0].x, 50);
assert.strictEqual(joined[0].width, 60);

assert.strictEqual(findRects('yok', model, new Set()), null);

console.log('ok  PDF vurgu dikdörtgenleri: eşleşme, tekrar, birleştirme');
