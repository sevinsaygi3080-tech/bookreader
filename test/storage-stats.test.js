const assert = require('assert');
const { summarize, formatBytes } = require('../src/shared/storage-stats.js');

// Temel özet: toplamlar, biçim kırılımı, boyut sıralaması
const s = summarize([
    { id: 1, title: 'A', format: 'pdf', fileSize: 2048 },
    { id: 2, title: 'B', format: 'epub', fileSize: 1024 },
    { id: 3, title: 'C', format: 'pdf', fileSize: 4096 },
    { id: 4, title: 'D', format: 'pdf' },
]);
assert.strictEqual(s.totalBytes, 7168);
assert.strictEqual(s.bookCount, 4);
assert.strictEqual(s.sizedCount, 3);
assert.deepStrictEqual(s.byFormat.pdf, { count: 3, bytes: 6144 });
assert.deepStrictEqual(s.byFormat.epub, { count: 1, bytes: 1024 });
assert.deepStrictEqual(s.largest.map(x => x.title), ['C', 'A', 'B']);

// Boyut yoksa / geçersizse bayta girmez ama sayısı sayılır
const none = summarize([{ id: 1, format: 'pdf' }, { id: 2, format: 'epub', fileSize: 0 }, null, undefined]);
assert.strictEqual(none.totalBytes, 0);
assert.strictEqual(none.sizedCount, 0);
assert.strictEqual(none.bookCount, 4);
assert.deepStrictEqual(none.largest, []);

// Boş/bozuk girdi güvenli
assert.deepStrictEqual(summarize([]), { totalBytes: 0, bookCount: 0, sizedCount: 0, byFormat: {}, largest: [] });
assert.strictEqual(summarize(null).bookCount, 0);
assert.strictEqual(summarize('x').bookCount, 0);

// En büyük listesi üst 5 ile sınırlı, büyükten küçüğe
const many = summarize(Array.from({ length: 8 }, (_, i) => ({ title: 'K' + i, format: 'pdf', fileSize: (i + 1) * 100 })));
assert.strictEqual(many.largest.length, 5);
assert.strictEqual(many.largest[0].title, 'K7');
assert.strictEqual(many.largest[4].title, 'K3');

// formatBytes birimleri ve yerelleştirme
assert.strictEqual(formatBytes(0), '0 B');
assert.strictEqual(formatBytes(-5), '0 B');
assert.strictEqual(formatBytes(NaN), '0 B');
assert.strictEqual(formatBytes(512), '512 B');
assert.strictEqual(formatBytes(1024, 'en'), '1 KB');
assert.strictEqual(formatBytes(1536, 'en'), '1.5 KB');
assert.match(formatBytes(1536, 'tr'), /^1,5 KB$/);
assert.strictEqual(formatBytes(1024 * 1024, 'en'), '1 MB');
assert.strictEqual(formatBytes(2.5 * 1024 * 1024 * 1024, 'en'), '2.5 GB');
// Geçersiz dil etiketinde Intl hatası yedeğe (toFixed) düşer
assert.strictEqual(formatBytes(2048, 'geçersiz_dil!'), '2.0 KB');

console.log('ok  depolama özeti: toplamlar, biçim kırılımı, en büyükler, bayt biçimi');
