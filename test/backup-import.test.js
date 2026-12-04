const assert = require('assert');
const test = require('node:test');
const SharedBackup = require('../src/shared/backup.js');
const { restoreBackup } = require('../src/shared/backup-import.js');

function makePlan() {
    return SharedBackup.prepareImport({
        format: SharedBackup.FORMAT,
        version: SharedBackup.VERSION,
        books: [
            { id: 'b1', title: 'A' },
            { id: 'b2', title: 'B' },
        ],
        highlights: { b1: [{ page: 1, text: 'x' }] },
        epubHighlights: { b1: [{ cfi: 'epubcfi(/6/2!/1)', text: 'epub' }] },
        ocrTexts: { 'b1:1': { text: 'o' } },
    });
}

function makeStorage() {
    const map = new Map();
    return {
        map,
        get(key, fallback) {
            return map.has(key) ? map.get(key) : fallback;
        },
        set(key, value) {
            map.set(key, value);
        },
        remove(key) {
            map.delete(key);
        },
    };
}

function makeLib(overrides = {}) {
    return {
        calls: [],
        async getBookMetaSnapshot(ids) {
            this.calls.push(['snapshot', ids]);
            return {};
        },
        async restoreBookMetaSnapshot() {
            this.calls.push(['restore-meta']);
        },
        async getOcrTextEntries(keys) {
            this.calls.push(['ocr-snapshot', keys]);
            return {};
        },
        async restoreOcrText(entries) {
            this.calls.push(['ocr-write', Object.keys(entries)]);
        },
        async restoreBookMeta(meta) {
            this.calls.push(['meta-write', meta.id]);
            return { id: meta.id, needsFile: true };
        },
        async getAllOcrText() {
            return {};
        },
        async deleteOcrKeys(keys) {
            this.calls.push(['ocr-delete', keys]);
        },
        async attachBookFile(id) {
            this.calls.push(['file-write', id]);
        },
        async deleteBookFile(id) {
            this.calls.push(['file-delete', id]);
        },
        async getBook() {
            return undefined;
        },
        async renderLibrary() {
            this.calls.push(['render']);
        },
        ...overrides,
    };
}

function makeApi(overrides = {}) {
    return {
        calls: [],
        async loadAllBookMetadata() {
            return { success: true, books: [] };
        },
        async saveBookMetadata(book) {
            this.calls.push(['toml', book.id]);
            return { success: true };
        },
        async deleteBookMetadata(id) {
            this.calls.push(['toml-delete', id]);
            return { success: true };
        },
        ...overrides,
    };
}

test('sağlıklı yedek tüm depolara yazar', async () => {
    const storage = makeStorage();
    const lib = makeLib();
    const result = await restoreBackup({ plan: makePlan(), api: makeApi(), lib, storage });
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.restored, 2);
    assert.strictEqual(result.missingFiles, 2);
    assert.ok(storage.map.has('pdf-highlights-b1'));
    assert.ok(storage.map.get('epub-highlights-b1').includes('epubcfi(/6/2!/1)'));
    assert.strictEqual(lib.calls.filter(([name]) => name === 'meta-write').length, 2);
});

test('TOML yazımı başarısızsa rollback yapılır', async () => {
    let fail = true;
    const api = makeApi({
        saveBookMetadata: async (book) => {
            api.calls.push(['toml', book.id]);
            if (fail && book.id === 'b2') return { success: false, error: 'bozuk TOML' };
            return { success: true };
        },
    });
    const lib = makeLib();
    const storage = makeStorage();
    const result = await restoreBackup({ plan: makePlan(), api, lib, storage });
    fail = false;
    assert.strictEqual(result.success, false);
    assert.match(result.error, /TOML yazılamadı/);
    assert.ok(
        lib.calls.some(([name]) => name === 'restore-meta'),
        'meta rollback çağrılmadı'
    );
    assert.strictEqual(storage.map.size, 0, 'vurgu yazımı rollback öncesi yapılmamalı');
});

test('dosya yazımı başarısızsa dosya rollback çalışır', async () => {
    const lib = makeLib({
        attachBookFile: async (id) => {
            lib.calls.push(['file-write', id]);
            throw new Error('disk dolu');
        },
        getBook: async () => ({ data: new ArrayBuffer(4) }),
    });
    const result = await restoreBackup({
        plan: makePlan(),
        api: makeApi(),
        lib,
        storage: makeStorage(),
        fileBuffers: { b1: new ArrayBuffer(4) },
    });
    assert.strictEqual(result.success, false);
    assert.match(result.error, /disk dolu/);
    assert.ok(
        lib.calls.some(([name]) => name === 'file-write'),
        'dosya yazımı denenmedi'
    );
    assert.ok(
        lib.calls.some(([name]) => name === 'file-delete' || name === 'file-write'),
        'dosya rollback yapılmadı'
    );
});
