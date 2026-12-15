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
        deleteBookMetadata: async (id) => {
            api.calls.push(['toml-delete', id]);
            return { success: false, error: 'silinemedi' };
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
    assert.ok(result.rollbackErrors.includes('TOML:b1') && result.rollbackErrors.includes('TOML:b2'),
        `rollback silme hataları etiketlenmedi: ${JSON.stringify(result.rollbackErrors)}`);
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

test('dosyalı sağlıklı geri yükleme: filesRestored ve missingFiles sayımı', async () => {
    const lib = makeLib({
        restoreBookMeta: async (meta) => {
            lib.calls.push(['meta-write', meta.id]);
            return { id: meta.id, needsFile: meta.id !== 'b1' };
        },
        getBook: async (id) => (id === 'b1' ? { data: new ArrayBuffer(4) } : undefined),
    });
    const result = await restoreBackup({
        plan: makePlan(),
        api: makeApi(),
        lib,
        storage: makeStorage(),
        fileBuffers: { b1: new ArrayBuffer(4) },
    });
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.filesRestored, 1);
    assert.strictEqual(result.missingFiles, 0);
    assert.ok(lib.calls.some(([name, id]) => name === 'file-write' && id === 'b1'));
});

test('en eski v1 yedeği eksik opsiyonel alanlarla geri yüklenir', async () => {
    const plan = SharedBackup.prepareImport({
        format: SharedBackup.FORMAT,
        version: SharedBackup.VERSION,
        books: [{ id: 'legacy-1', title: 'Eski', format: 'pdf', last_page: 3 }],
        highlights: { 'legacy-1': [{ page: 3, text: 'v' }] },
    });
    const storage = makeStorage();
    const lib = makeLib();
    const result = await restoreBackup({ plan, api: makeApi(), lib, storage });
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.restored, 1);
    assert.strictEqual(result.missingFiles, 1);
    assert.ok(storage.map.has('pdf-highlights-legacy-1'), 'eski yedeğin vurgusu yazılmadı');
    assert.ok(lib.calls.some(([name, id]) => name === 'meta-write' && id === 'legacy-1'));
});

test('mevcut kayıtlar okunamazsa hiçbir şey yazılmadan hata verilir', async () => {
    const api = makeApi({
        loadAllBookMetadata: async () => ({ success: false, error: 'disk okunamadı' }),
    });
    const lib = makeLib();
    await assert.rejects(
        () => restoreBackup({ plan: makePlan(), api, lib, storage: makeStorage() }),
        /Mevcut kayıtlar okunamadı: disk okunamadı/
    );
    assert.ok(!lib.calls.some(([name]) => name === 'meta-write'), 'yazma yapılmamalı');
});

test('rollback sırasında her bölüm hatası etiket olarak toplanır', async () => {
    let tomlCalls = 0;
    const api = makeApi({
        loadAllBookMetadata: async () => ({ success: true, books: [{ id: 'b1', title: 'Eski A' }] }),
        saveBookMetadata: async (book) => {
            api.calls.push(['toml', book.id]);
            tomlCalls++;
            if (tomlCalls > 1) throw new Error('TOML yazılamadı');
            return { success: true };
        },
        deleteBookMetadata: async (id) => {
            api.calls.push(['toml-delete', id]);
            return { success: false, error: 'silinemedi' };
        },
    });
    const lib = makeLib({
        restoreBookMetaSnapshot: async () => { throw new Error('meta geri yüklenemedi'); },
        getAllOcrText: async () => { throw new Error('OCR okunamadı'); },
        attachBookFile: async () => { throw new Error('disk dolu'); },
        getBook: async () => ({ data: new ArrayBuffer(4) }),
    });
    const storage = makeStorage();
    storage.remove = () => { throw new Error('kayıt silinemedi'); };
    const result = await restoreBackup({
        plan: makePlan(),
        api,
        lib,
        storage,
        fileBuffers: { b1: new ArrayBuffer(4) },
    });
    assert.strictEqual(result.success, false);
    for (const label of ['TOML', 'kitaplık', 'vurgular', 'OCR', 'dosyalar']) {
        assert.ok(result.rollbackErrors.includes(label), `rollback etiketi yok: ${label} (${JSON.stringify(result.rollbackErrors)})`);
    }
    // b1'in özgün TOML kaydı rollback'te geri yazılmaya çalışılmalı
    assert.ok(api.calls.filter(([name]) => name === 'toml').length >= 2);
});

test('rollback önceki vurgu değerlerini geri yazar (set yolu)', async () => {
    const storage = makeStorage();
    storage.set('pdf-highlights-b1', 'eski-pdf');
    storage.set('epub-highlights-b1', 'eski-epub');
    const lib = makeLib({
        attachBookFile: async (id) => {
            lib.calls.push(['file-write', id]);
            throw new Error('disk dolu');
        },
    });
    const result = await restoreBackup({
        plan: makePlan(),
        api: makeApi(),
        lib,
        storage,
        fileBuffers: { b1: new ArrayBuffer(4) },
    });
    assert.strictEqual(result.success, false);
    assert.strictEqual(storage.map.get('pdf-highlights-b1'), 'eski-pdf', 'PDF vurgu anlık görüntüsü geri yazılmalı');
    assert.strictEqual(storage.map.get('epub-highlights-b1'), 'eski-epub', 'EPUB vurgu anlık görüntüsü geri yazılmalı');
    assert.ok(!storage.map.has('pdf-highlights-b2'), 'önceden olmayan kayıt geri alma ile kalkmalı');
});
