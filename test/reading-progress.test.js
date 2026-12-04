const assert = require('assert');
const test = require('node:test');
const SharedReadingProgress = require('../src/shared/reading-progress.js');

test('clampPercent sınırları yuvarlar ve geçersizleri 0 yapar', () => {
    assert.strictEqual(SharedReadingProgress.clampPercent(-5), 0);
    assert.strictEqual(SharedReadingProgress.clampPercent(150), 100);
    assert.strictEqual(SharedReadingProgress.clampPercent(42.6), 43);
    assert.strictEqual(SharedReadingProgress.clampPercent(NaN), 0);
    assert.strictEqual(SharedReadingProgress.clampPercent(undefined), 0);
    assert.strictEqual(SharedReadingProgress.clampPercent('33'), 33);
});

test('PDF konumundan yüzde hesaplanır', () => {
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ page: 5, totalPages: 10 }, 10), 50);
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ page: 1 }, 200), 1); // %0.5 -> yuvarlama ile 1
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ page: 3, totalPages: 4 }), 75);
});

test('EPUB yüzdesi (0..1) normalize edilir; >1 already-yüzde sayılır', () => {
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ percentage: 0.42 }), 42);
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ percentage: 0.999 }), 100);
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ percentage: 55 }), 55);
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ percentage: 0 }), 0);
});

test('geçersiz konumlar 0 döner', () => {
    assert.strictEqual(SharedReadingProgress.percentFromPosition(null), 0);
    assert.strictEqual(SharedReadingProgress.percentFromPosition({}), 0);
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ page: 5, totalPages: 0 }, 0), 0);
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ page: -2, totalPages: 10 }), 0);
});

test('yüzde öncelikli kullanılır (hem page hem percentage varsa)', () => {
    assert.strictEqual(SharedReadingProgress.percentFromPosition({ page: 1, totalPages: 100, percentage: 0.8 }), 80);
});

test('describe Türkçe metin üretir', () => {
    assert.strictEqual(SharedReadingProgress.describe(0), 'Okuma henüz başlamadı');
    assert.strictEqual(SharedReadingProgress.describe(42), '%42 okundu');
    assert.strictEqual(SharedReadingProgress.describe(100), 'Kitap tamamlandı');
    assert.strictEqual(SharedReadingProgress.describe(250), 'Kitap tamamlandı');
});
