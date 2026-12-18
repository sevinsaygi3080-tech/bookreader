// SharedBookmarks: yer imi ekleme/silme/listeleme + yedek dışa/içe aktarma
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const BM = require('../src/shared/bookmarks.js');
const Backup = require('../src/shared/backup.js');

// Sahte storage (Map tabanlı)
function memStorage() {
    const m = new Map();
    return {
        get: (k) => (m.has(k) ? m.get(k) : null),
        set: (k, v) => m.set(k, String(v)),
        remove: (k) => m.delete(k),
        _map: m,
    };
}

const HTML = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/index.html'), 'utf8');
const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/script.js'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/app.js'), 'utf8');
const STYLE = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/style.css'), 'utf8');
const I18N = fs.readFileSync(path.join(__dirname, '..', 'src/shared/i18n.js'), 'utf8');
const BACKUP = fs.readFileSync(path.join(__dirname, '..', 'src/shared/backup.js'), 'utf8');

test('bookmarks: add + load — sayfa ve cfi yer imleri saklanır', () => {
    const s = memStorage();
    const r1 = BM.add(s, 'book-1', { page: 42, label: 'Önemli yer' });
    assert.ok(r1.added);
    assert.ok(r1.entry.id.startsWith('bm-'));
    assert.strictEqual(r1.entry.page, 42);
    assert.strictEqual(r1.entry.label, 'Önemli yer');
    assert.ok(r1.entry.createdAt);

    BM.add(s, 'book-1', { cfi: 'epubcfi(/6/4!/2)' });
    const list = BM.load(s, 'book-1');
    assert.strictEqual(list.length, 2);
    // En yeni başta
    assert.ok(list[0].cfi);
});

test('bookmarks: aynı konumda yinelenme olmaz (güncelleme)', () => {
    const s = memStorage();
    BM.add(s, 'b', { page: 10 });
    const r = BM.add(s, 'b', { page: 10, label: 'yeni etiket' });
    assert.strictEqual(r.added, false);
    const list = BM.load(s, 'b');
    assert.strictEqual(list.length, 1);
    assert.strictEqual(list[0].label, 'yeni etiket');
});

test('bookmarks: add geçersiz konumda eklemez', () => {
    const s = memStorage();
    const r = BM.add(s, 'b', { label: 'konumsuz' });
    assert.strictEqual(r.added, false);
    assert.strictEqual(BM.load(s, 'b').length, 0);
});

test('bookmarks: remove + removeAll + findById', () => {
    const s = memStorage();
    const r1 = BM.add(s, 'b', { page: 1 });
    const r2 = BM.add(s, 'b', { page: 2 });
    assert.strictEqual(BM.findById(BM.load(s, 'b'), r1.entry.id)?.page, 1);
    const after = BM.remove(s, 'b', r1.entry.id);
    assert.strictEqual(after.length, 1);
    assert.strictEqual(after[0].page, 2);
    BM.removeAll(s, 'b');
    assert.strictEqual(BM.load(s, 'b').length, 0);
    assert.strictEqual(r2.entry.page, 2);
});

test('bookmarks: üst sınır (MAX_BOOKMARKS_PER_BOOK) aşılınca eski kırpılır', () => {
    const s = memStorage();
    for (let i = 1; i <= BM.MAX_BOOKMARKS_PER_BOOK + 10; i++) BM.add(s, 'b', { page: i });
    const list = BM.load(s, 'b');
    assert.strictEqual(list.length, BM.MAX_BOOKMARKS_PER_BOOK);
    // En yenisi başta kalmalı
    assert.strictEqual(list[0].page, BM.MAX_BOOKMARKS_PER_BOOK + 10);
});

test('bookmarks: bozuk JSON karşısında boş liste döner (güvenli)', () => {
    const s = memStorage();
    s.set(BM.storageKey('b'), '{bozuk json');
    assert.deepStrictEqual(BM.load(s, 'b'), []);
    s.set(BM.storageKey('b'), '{"x":1}');
    assert.deepStrictEqual(BM.load(s, 'b'), []);
});

test('bookmarks: exportAll/importAll — yedek dışa/içe aktarma çalışır, id çakışmasında korunur', () => {
    const s1 = memStorage();
    BM.add(s1, 'a', { page: 5, label: 'A5' });
    BM.add(s1, 'b', { cfi: 'epubcfi(/2)' });
    const data = BM.exportAll(s1, ['a', 'b', 'yok']);
    assert.ok(data.a?.length === 1);
    assert.ok(data.b?.length === 1);
    assert.ok(!data.yok);

    const s2 = memStorage();
    const same = BM.add(s2, 'a', { page: 99 });
    const count = BM.importAll(s2, data);
    assert.strictEqual(count, 2, 'a zaten farklı konumda, b yeni -> 2 eklenmeli');
    const listA = BM.load(s2, 'a');
    assert.strictEqual(listA.length, 2);

    // Aynı id tekrar içe aktarılırsa eklenmez
    const count2 = BM.importAll(s2, data);
    assert.strictEqual(count2, 0);
    assert.strictEqual(BM.load(s2, 'a').length, 2);
    assert.ok(same.entry.id);
});

test("bookmarks: kablo — script etiketi, düğme, liste, bağlamalar tanımlı", () => {
    assert.ok(HTML.includes('../shared/bookmarks.js'), 'index.html script etiketi yok');
    assert.ok(HTML.includes('bookmark-toggle-btn'), 'üst bar yer imi düğmesi yok');
    assert.ok(HTML.includes('bookmarks-list'), 'yer imi listesi yok');
    assert.ok(HTML.includes('bookmarks-section'), 'yer imi bölümü yok');
    const CONTROLLER = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'bookmark-controller.js'), 'utf8');
    assert.ok(APP.includes('toggleBookmark()'), 'toggleBookmark cephesi yok');
    assert.ok(APP.includes('refreshBookmarksUI'), 'UI güncelleme cephesi yok');
    assert.ok(CONTROLLER.includes('SharedBookmarks.add'), 'add çağrısı yok');
    assert.ok(CONTROLLER.includes('SharedBookmarks.remove'), 'remove çağrısı yok');
    assert.ok(APP.includes("#bindBookmarkButton()"), 'düğme bağlama yok');
    assert.ok(HTML.includes('src="bookmark-ui.js"'), 'bookmark-ui.js script etiketi yok');
    assert.ok(CONTROLLER.includes("diagAction('bookmark-add'"), 'log kaydı yok');
    assert.ok(STYLE.includes('.bookmark-item'), 'liste CSS yok');
    assert.ok(STYLE.includes('.bookmark-toggle-btn.active'), 'aktif düğme CSS yok');
    // i18n anahtarları her iki dilde de var
    for (const key of ['bookmark.toggle.title', 'bookmarks.header', 'bookmarks.empty', 'bookmarks.page', 'bookmarks.delete']) {
        const occurrences = I18N.split(`'${key}'`).length - 1;
        assert.strictEqual(occurrences, 2, `i18n anahtarı her iki dilde olmalı: ${key}`);
    }
});

test('bookmarks: yedek entegrasyonu — createBackup/normalizeBackup bookmarks alanı içerir', () => {
    const s = memStorage();
    BM.add(s, 'a', { page: 3 });
    const data = BM.exportAll(s, ['a']);
    const backup = Backup.createBackup({ books: [{ id: 'a' }], bookmarks: data });
    assert.ok(backup.bookmarks.a?.length === 1);
    const norm = Backup.normalizeBackup(backup);
    assert.ok(norm.bookmarks.a?.length === 1);
    // Eski yedek (bookmarks alanı yok) geriye dönük uyumlu
    const old = Backup.normalizeBackup({ format: Backup.FORMAT, version: Backup.VERSION, books: [] });
    assert.deepStrictEqual(old.bookmarks, {});
    // UI kablosu: dışa/içe aktarmada SharedBookmarks çağrısı var
    const Controller = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'backup-controller.js'), 'utf8');
    assert.ok(Controller.includes('SharedBookmarks.load(Storage, book.id)'), 'dışa aktarma kablosu yok');
    assert.ok(Controller.includes('SharedBookmarks.importAll(Storage, backupData.bookmarks)'), 'içe aktarma kablosu yok');
    assert.ok(BACKUP.includes('bookmarks'), 'backup.js bookmarks alanı yok');
});
