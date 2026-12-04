const assert = require('assert');
const test = require('node:test');
const RT = require('../src/shared/reading-time.js');

test('wordCount boşlukla ayrılmış kelimeleri sayar', () => {
    assert.strictEqual(RT.wordCount(''), 0);
    assert.strictEqual(RT.wordCount('  '), 0);
    assert.strictEqual(RT.wordCount('bir iki üç'), 3);
    assert.strictEqual(RT.wordCount('a\nb\tc  d'), 4);
});

test('estimateMinutes: 0 girdi 0 döner, aksi halde en az 1 dk', () => {
    assert.strictEqual(RT.estimateMinutes(0), 0);
    assert.strictEqual(RT.estimateMinutes(-5), 0);
    assert.strictEqual(RT.estimateMinutes(NaN), 0);
    assert.strictEqual(RT.estimateMinutes(100), 1); // 100/200 = 0.5 -> max(1, round) = 1
    assert.strictEqual(RT.estimateMinutes(200), 1);
    assert.strictEqual(RT.estimateMinutes(1000), 5);
    assert.strictEqual(RT.estimateMinutes(12000), 60);
    assert.strictEqual(RT.estimateMinutes(1000, 100), 10); // özel hız
    assert.strictEqual(RT.estimateMinutes(1000, 0), 5); // geçersiz hız varsayılana döner
});

test('format Türkçe metin üretir', () => {
    assert.strictEqual(RT.format(0), '—');
    assert.strictEqual(RT.format(-1), '—');
    assert.strictEqual(RT.format(1), 'yaklaşık 1 dk');
    assert.strictEqual(RT.format(45), 'yaklaşık 45 dk');
    assert.strictEqual(RT.format(60), 'yaklaşık 1 sa');
    assert.strictEqual(RT.format(125), 'yaklaşık 2 sa 5 dk');
});
