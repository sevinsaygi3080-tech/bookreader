const assert = require('assert');
const { FORMAT, VERSION, MAX_FULL_BACKUP_BYTES, validateBackupSize, createBackup, assembleExport, normalizeBackup, toLibraryMeta, prepareImport, AUTO_BACKUP_PREFIX, AUTO_BACKUP_INTERVAL_MS, AUTO_BACKUP_KEEP, AUTO_BACKUP_MAX_TOTAL_BYTES, autoBackupName, isAutoBackupDue, planAutoBackupPrune } = require('../src/shared/backup.js');

const backup = createBackup({
    books: [{ id: 'b1', title: 'Kitap' }],
    highlights: { b1: [{ page: 1, text: 'test' }] },
    epubHighlights: { b1: [{ cfi: 'epubcfi(/6/2!/1)', text: 'epub vurgu' }] },
    ocrTexts: { 'b1:1': { text: 'OCR', words: [] } },
});
assert.equal(backup.format, FORMAT);
assert.equal(backup.version, VERSION);
assert.ok(backup.exportedAt);

const parsed = normalizeBackup(JSON.parse(JSON.stringify(backup)));
assert.equal(parsed.books.length, 1);
assert.equal(parsed.highlights.b1[0].text, 'test');
assert.equal(parsed.epubHighlights.b1[0].cfi, 'epubcfi(/6/2!/1)');
assert.equal(parsed.ocrTexts['b1:1'].text, 'OCR');

assert.throws(() => normalizeBackup(null), /Geçersiz yedek/);
assert.throws(() => normalizeBackup({ format: 'baska', version: 1, books: [] }), /BookReader yedeği değil/);
assert.throws(() => normalizeBackup({ format: FORMAT, version: 99, books: [] }), /Desteklenmeyen yedek sürümü/);
assert.throws(() => normalizeBackup({ format: FORMAT, version: VERSION }), /kitap listesi yok/);

const missing = normalizeBackup({ format: FORMAT, version: VERSION, books: [], highlights: null, ocrTexts: 'bozuk' });
assert.deepStrictEqual(missing.highlights, {});
assert.deepStrictEqual(missing.epubHighlights, {});
assert.deepStrictEqual(missing.ocrTexts, {});
assert.deepStrictEqual(missing.files, {});
assert.deepStrictEqual(missing.fileHashes, {});

const full = createBackup({
    books: [{ id: 'b1', title: 'Kitap' }],
    files: { b1: 'YWJj' },
    fileHashes: { b1: 'abc-hash' },
});
const fullParsed = normalizeBackup(JSON.parse(JSON.stringify(full)));
assert.strictEqual(fullParsed.files.b1, 'YWJj');
assert.strictEqual(fullParsed.fileHashes.b1, 'abc-hash');
assert.strictEqual(prepareImport(JSON.parse(JSON.stringify(full))).files.b1, 'YWJj');
const hashed = prepareImport({ format: FORMAT, version: VERSION, books: [{ id: 'b1', file_hash: 'abc123' }] });
assert.strictEqual(hashed.toml[0].file_hash, 'abc123');
assert.strictEqual(hashed.metas[0].fileHash, 'abc123');

assert.strictEqual(validateBackupSize(1024), true);
assert.throws(() => validateBackupSize(MAX_FULL_BACKUP_BYTES + 1), /çok büyük/);

const meta = toLibraryMeta({
    id: 'b1', title: 'Kitap', author: 'Yazar', format: 'epub',
    total_pages: 12, last_page: 3, last_cfi: '/body/chapter[1]',
    added_at: '2026-01-02T03:04:05.000Z', last_read_at: '',
});
assert.strictEqual(meta.id, 'b1');
assert.strictEqual(meta.format, 'epub');
assert.strictEqual(meta.totalPages, 12);
assert.deepStrictEqual(meta.lastPosition, { cfi: '/body/chapter[1]', page: 3 });
assert.deepStrictEqual(meta.tags, []);
assert.ok(meta.addedAt > 0);
assert.strictEqual(meta.lastReadAt, null);
assert.strictEqual(meta.needsFile, true);

// Etiketler yedek turunda korunur: metin -> dizi (IndexedDB), dizi -> virgüllü metin (TOML).
const tagged = toLibraryMeta({ id: 't1', format: 'pdf', tags: 'Kanıt, deneme, KANIT' });
assert.deepStrictEqual(tagged.tags, ['kanıt', 'deneme']);
const taggedToml = prepareImport({ format: FORMAT, version: VERSION, books: [{ id: 't1', tags: ['kanıt', 'deneme'] }] });
assert.equal(taggedToml.toml[0].tags, 'kanıt, deneme');
assert.deepStrictEqual(taggedToml.metas[0].tags, ['kanıt', 'deneme']);
// ISBN de yedek turunda korunur (IndexedDB ve TOML karşılıkları).
const isbnMeta = toLibraryMeta({ id: 't2', format: 'epub', isbn: '9789750712345' });
assert.strictEqual(isbnMeta.isbn, '9789750712345');
const isbnPlan = prepareImport({ format: FORMAT, version: VERSION, books: [{ id: 't2', isbn: '9789750712345' }] });
assert.strictEqual(isbnPlan.toml[0].isbn, '9789750712345');
assert.strictEqual(isbnPlan.metas[0].isbn, '9789750712345');

const pdfMeta = toLibraryMeta({ id: '2', format: 'pdf', last_page: 5, added_at: 'gecersiz' });
assert.deepStrictEqual(pdfMeta.lastPosition, { page: 5 });
assert.ok(pdfMeta.addedAt > 0);
assert.throws(() => toLibraryMeta({}), /kitap kimliği/);

const plan = prepareImport(JSON.parse(JSON.stringify(backup)));
assert.deepStrictEqual(plan.ids, ['b1']);
assert.equal(plan.metas[0].id, 'b1');
assert.equal(plan.toml[0].id, 'b1');
assert.equal(plan.toml[0].file_hash, '');
assert.equal(plan.toml[0].total_pages, 0);
assert.throws(() => prepareImport({ format: FORMAT, version: VERSION, books: [{ id: 'x' }, { id: 'x' }] }),
    /yinelenen kitap kimliği/);
assert.throws(() => prepareImport({ format: FORMAT, version: VERSION, books: [{ id: '' }] }),
    /kimliği olmayan/);

// Dışa aktarma toplama planı: ayrıştırma yedekleri + dahil etme kuralları
const assembled = assembleExport({
    books: [{ id: 'b1' }, { id: 'b2' }],
    rawHighlights: { b1: '[{"page":1}]', b2: 'bozuk json' },
    rawEpubHighlights: { b1: '{"tekil":true}', b2: '[{"cfi":"x"}]' },
    bookmarks: { b1: [{ page: 2 }], b2: [] },
    stats: { b1: { totalSeconds: 0, sessions: 0 }, b2: { totalSeconds: 0, sessions: 3 } },
    ocrTexts: { 'b1:1': { text: 'OCR' } },
});
assert.deepStrictEqual(assembled.highlights.b1, [{ page: 1 }]);
assert.deepStrictEqual(assembled.highlights.b2, [], 'bozuk JSON boş listeye düşmeli');
assert.deepStrictEqual(assembled.epubHighlights.b1, [], 'dizi olmayan vurgu boş listeye düşmeli');
assert.deepStrictEqual(assembled.epubHighlights.b2, [{ cfi: 'x' }]);
assert.deepStrictEqual(assembled.bookmarks, { b1: [{ page: 2 }] }, 'boş yer imi alınmamalı');
assert.deepStrictEqual(assembled.readingStats, { b2: { totalSeconds: 0, sessions: 3 } }, 'sıfır istatistik alınmamalı');
assert.equal(assembled.files, undefined, 'dosyasız yedekte files alanı olmamalı');

console.log('ok  yedek biçimi: doğrulama, kitaplık kaydı ve içe aktarma planı');
console.log('ok  yedek dışa aktarma toplaması: ayrıştırma ve dahil etme kuralları');

// Otomatik yedek kararı (sıra 2): vade hiç yoksa / 7 günden eskiyse dolu, değilse boş.
const now = Date.parse('2026-12-12T12:00:00Z');
assert.strictEqual(AUTO_BACKUP_KEEP, 3);
assert.strictEqual(isAutoBackupDue(0, now), true, 'hiç yedek yoksa vade dolu');
assert.strictEqual(isAutoBackupDue('', now), true);
assert.strictEqual(isAutoBackupDue(now - AUTO_BACKUP_INTERVAL_MS + 1, now), false, '7 günden yeniyse vade dolu değil');
assert.strictEqual(isAutoBackupDue(now - AUTO_BACKUP_INTERVAL_MS, now), true, 'tam 7 gün dolmuşsa vade dolu');
assert.strictEqual(isAutoBackupDue(now - AUTO_BACKUP_INTERVAL_MS - 1, now), true);
assert.strictEqual(autoBackupName(new Date('2026-12-12T23:59:00Z')), 'bookreader-backup-otomatik-2026-12-12.json');
assert.ok(autoBackupName().startsWith(AUTO_BACKUP_PREFIX));
// Budama: yalnızca otomatik önekli .json'lar, en yeni 3 tutulur, sıralı geri kalan döner.
const names = [
    'bookreader-backup-otomatik-2026-12-01.json',
    'bookreader-backup-otomatik-2026-12-08.json',
    'bookreader-backup-otomatik-2026-12-05.json',
    'bookreader-backup-otomatik-2026-12-12.json',
    'bookreader-backup-2026-12-12.json',
    'baska.json',
];
assert.deepStrictEqual(planAutoBackupPrune(names), ['bookreader-backup-otomatik-2026-12-01.json']);
assert.deepStrictEqual(planAutoBackupPrune(names.slice(0, 3)), []);
assert.deepStrictEqual(planAutoBackupPrune(null), []);
// Bayt kotası: en eski silinir; yazılan dosya korunur, sayı sınırı aynen uygulanır.
const sizedNames = [
    { name: 'bookreader-backup-otomatik-2026-12-01.json', size: 7 * 1024 * 1024 },
    { name: 'bookreader-backup-otomatik-2026-12-08.json', size: 7 * 1024 * 1024 },
    { name: 'bookreader-backup-otomatik-2026-12-12.json', size: 6 * 1024 * 1024 },
    { name: 'bookreader-backup-otomatik-2026-12-15.json', size: 6 * 1024 * 1024 },
];
assert.strictEqual(AUTO_BACKUP_MAX_TOTAL_BYTES, 32 * 1024 * 1024);
assert.deepStrictEqual(planAutoBackupPrune(sizedNames, { maxTotalBytes: 19 * 1024 * 1024 }),
    ['bookreader-backup-otomatik-2026-12-01.json'], 'toplam 19 MiB için yalnız en eski silinmeli');
assert.deepStrictEqual(planAutoBackupPrune(sizedNames, { maxTotalBytes: 12 * 1024 * 1024 }),
    ['bookreader-backup-otomatik-2026-12-01.json', 'bookreader-backup-otomatik-2026-12-08.json'],
    'iki en eski dosya kota için silinmeli');
assert.deepStrictEqual(planAutoBackupPrune(sizedNames, {
    maxTotalBytes: 10 * 1024 * 1024,
    protectName: 'bookreader-backup-otomatik-2026-12-12.json',
}), [
    'bookreader-backup-otomatik-2026-12-01.json',
    'bookreader-backup-otomatik-2026-12-08.json',
    'bookreader-backup-otomatik-2026-12-15.json',
], 'yazılan eski adlı dosya korunmalı, daha yeni eski dosya silinmelidir');
assert.deepStrictEqual(planAutoBackupPrune(sizedNames, {
    maxTotalBytes: 1024,
    protectName: 'bookreader-backup-otomatik-2026-12-15.json',
}), [], 'korunan dosya tek başına kotayı aşarsa diğer sağlam yedekler silinmemeli');
assert.deepStrictEqual(planAutoBackupPrune(sizedNames, {
    maxTotalBytes: 1024,
    protectName: 'bookreader-backup-otomatik-2026-12-12.json',
}), [], 'korunan eski kayıt tek başına kotayı aşarsa diğer sağlam yedekler silinmemeli');
assert.deepStrictEqual(planAutoBackupPrune(names), ['bookreader-backup-otomatik-2026-12-01.json'],
    'eski imza geriye uyumlu kalmalı');
console.log('ok  otomatik yedek: vade kararı, tarih adı, sayı ve toplam bayt kotası planı');
