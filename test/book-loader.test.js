// Kitap yükleme denetleyicisi davranış testi (jsdom yok).
// Gerçek modül vm sandbox'ında sahte DOM + sahte global'larla çalıştırılır.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const CODE = fs.readFileSync(path.join(ROOT, 'src/renderer/book-loader-controller.js'), 'utf8');

function view() {
    const classes = new Set(['hidden']);
    const style = {};
    return { classes, style, classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } };
}

function makeEnv() {
    const libraryViews = {
        'library-view': view(),
        'reader-view': view(),
        'reader-empty': view(),
        'epub-container': view(),
        'pdf-container': view(),
        'reader-prev': view(),
        'reader-next': view(),
    };
    const books = new Map();
    let nextId = 1;
    const hashOf = (buf) => {
        const b = Buffer.from(buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf);
        return 'h-' + [...b].map(x => x.toString(16).padStart(2, '0')).join('');
    };
    const library = {
        async getAllBooks() { return [...books.values()]; },
        async getBook(id) { return books.get(id) || null; },
        async addBook(book) { const id = book.id || `b${nextId++}`; const rec = { ...book, id }; books.set(id, rec); return id; },
        async findBookByFileHash(fileHash) {
            if (!fileHash) return null;
            return [...books.values()].find(b => b && !b.deleted && b.needsFile !== true && b.fileHash === fileHash) || null;
        },
        async importBookFromBuffer(buffer, fileName) {
            const fileHash = hashOf(buffer);
            const existing = await this.findBookByFileHash(fileHash);
            if (existing) {
                ctx.window.showToast('info', 'duplicate');
                return { id: existing.id, duplicate: true, repaired: false };
            }
            const ext = String(fileName || '').split('.').pop().toLowerCase();
            const format = ext === 'pdf' ? 'pdf' : 'epub';
            const id = await this.addBook({
                title: String(fileName || '').replace(/\.[^/.]+$/, ''),
                author: '',
                format,
                data: buffer,
                fileSize: buffer?.byteLength,
                fileHash,
                addedAt: Date.now(),
                lastReadAt: null,
                lastPosition: null,
            });
            return { id, duplicate: false, repaired: false };
        },
    };
    const calls = {
        openBookFromLibrary: [],
        setCurrent: [],
        showReader: [],
        prepareSidebar: [],
        updateReadingProgress: [],
        queuePositionSave: [],
        updatePdfIndicator: [],
        readingStatsStart: [],
        diagAction: [],
        toasts: [],
    };
    const ctx = {
        document: {
            getElementById: (id) => libraryViews[id] || null,
            querySelector: () => ({ classList: { add: () => {}, remove: () => {} }, dataset: { tab: 'toc' } }),
        },
        window: {},
        console,
        EpubViewer: { instance: null, doReset: () => {} },
        diagAction: (...args) => calls.diagAction.push(args),
        waitNextFrame: async () => {},
    };

    ctx.window.BackupController = { async sha256() { return 'unused'; } };
    ctx.window.diagAction = (...args) => calls.diagAction.push(args);
    ctx.window.showToast = (type, msg) => calls.toasts.push({ type, msg });
    ctx.window.alert = () => {};
    ctx.window.ReaderTabs = { activate: (b) => calls.setCurrent.push({ activated: b?.id }) };
    ctx.window.ReadingStatsController = { start: (id) => calls.readingStatsStart.push(id) };
    ctx.window.EpubNotes = { deleteHighlight: () => {} };
    ctx.window.InfoController = {
        resetEpubInfo: () => {}, populateEpubInfoDetails: () => {}, populatePdfInfoDetails: () => {},
    };
    ctx.window.BookTts = { stop: () => {} };
    ctx.window.waitNextFrame = async () => {};

    vm.runInNewContext(CODE, ctx);
    return { ctx, calls, books, library, hashOf };
}

async function initLoader(ctx, library, calls) {
    ctx.window.BookLoaderController.init({
        getLibrary: () => library,
        getPdfViewer: () => null,
        getPdfToolbar: () => ({ show: () => {}, setPdfFileName: () => {} }),
        getOcrLanguage: () => 'tur',
        getCurrentBook: () => null,
        setCurrent: (book, format) => calls.setCurrent.push({ id: book?.id, format }),
        showReader: () => calls.showReader.push(true),
        prepareSidebar: (tab) => calls.prepareSidebar.push(tab),
        openBookFromLibrary: (book) => calls.openBookFromLibrary.push(book?.id),
        updateReadingProgress: (percent) => calls.updateReadingProgress.push(percent),
        queuePositionSave: (bookId, position) => calls.queuePositionSave.push([bookId, position]),
        updatePdfIndicator: (position) => calls.updatePdfIndicator.push(position),
    });
}

test('findDuplicateBook: kayıtlı fileHash ile doğrudan eşleşme döner', async () => {
    const { ctx, library, books, calls, hashOf } = makeEnv();
    const data = new Uint8Array([1, 2, 3]).buffer;
    books.set('b1', { id: 'b1', title: 'Mevcut Kitap', fileHash: hashOf(data), data });
    await initLoader(ctx, library, calls);

    const result = await ctx.window.BookLoaderController.findDuplicateBook(hashOf(data));
    assert.strictEqual(result.id, 'b1');
});

test('findDuplicateBook: eşleşme yoksa null döner', async () => {
    const { ctx, library, books, calls, hashOf } = makeEnv();
    books.set('b1', { id: 'b1', title: 'Kitap', fileHash: hashOf(new Uint8Array([1]).buffer) });
    await initLoader(ctx, library, calls);

    const result = await ctx.window.BookLoaderController.findDuplicateBook(hashOf(new Uint8Array([9, 9]).buffer));
    assert.strictEqual(result, null);
});

test('loadBookFromBuffer: yinelenen kitap mevcut kaydı açar, yeni kayıt oluşturmaz', async () => {
    const { ctx, library, books, calls, hashOf } = makeEnv();
    const data = new Uint8Array([1, 2, 3]).buffer;
    books.set('b1', { id: 'b1', title: 'Mevcut Kitap', fileHash: hashOf(data), data, format: 'pdf' });
    await initLoader(ctx, library, calls);

    await ctx.window.BookLoaderController.loadBookFromBuffer(data.slice(0), 'duplicate.pdf', 'pdf');

    assert.deepStrictEqual(calls.openBookFromLibrary, ['b1']);
    assert.strictEqual(books.size, 1, 'yeni kitap oluşturulmamalı');
    assert.ok(calls.toasts.some(t => t.type === 'info'), 'yinelenen bildirimi gösterilmeli');
    assert.strictEqual(calls.showReader.length, 0, 'yinelenende yeni okuyucu akışı başlatılmamalı');
});

test('loadBookFromBuffer: yeni kitap kitaplığa eklenir ve açılır', async () => {
    const { ctx, library, books, calls } = makeEnv();
    await initLoader(ctx, library, calls);

    const buffer = new Uint8Array([5, 6, 7]).buffer;
    await ctx.window.BookLoaderController.loadBookFromBuffer(buffer, 'yeni.pdf', 'pdf');

    assert.strictEqual(books.size, 1);
    const newBook = [...books.values()][0];
    assert.strictEqual(newBook.title, 'yeni');
    assert.strictEqual(newBook.format, 'pdf');
    assert.ok(newBook.fileHash);
    assert.ok(newBook.data instanceof ArrayBuffer);
    assert.ok(calls.showReader.length >= 1);
    assert.ok(calls.setCurrent.some(c => c.format === 'pdf'));
});

test('loadBookFromBuffer: EPUB ve PDF yönlendirmesi farklı kayıtlarla çalışır', async () => {
    const { ctx, library, books, calls } = makeEnv();
    await initLoader(ctx, library, calls);

    await ctx.window.BookLoaderController.loadBookFromBuffer(new Uint8Array([1]).buffer, 'kitap.epub', 'epub');
    assert.ok(calls.showReader.length >= 1);
    const epubBook = [...books.values()].find(b => b.format === 'epub');
    assert.ok(epubBook);

    await ctx.window.BookLoaderController.loadBookFromBuffer(new Uint8Array([2]).buffer, 'kitap.pdf', 'pdf');
    assert.ok(calls.showReader.length >= 2);
    assert.strictEqual(books.size, 2, 'farklı içerikler ayrı kayıt olmalı');
});

test('findDuplicateBook: findBookByFileHash yoksa eski tarama yoluna düşer', async () => {
    const { ctx, books, calls, hashOf } = makeEnv();
    const data = new Uint8Array([7, 8, 9]).buffer;
    const legacyLibrary = {
        async getAllBooks() { return [...books.values()]; },
        async getBook(id) { return books.get(id) || null; },
        async addBook(book) { books.set(book.id, book); return book.id; },
    };
    books.set('old', { id: 'old', title: 'Eski', fileHash: hashOf(data), data });
    await initLoader(ctx, legacyLibrary, calls);

    ctx.window.SharedBookIdentity = { findDuplicateByHash: (all, h) => all.find(b => b.fileHash === h) || null };
    const result = await ctx.window.BookLoaderController.findDuplicateBook(hashOf(data));
    assert.strictEqual(result?.id, 'old');
});
