const assert = require('assert');
const test = require('node:test');
const backup = require('../src/shared/backup.js');
const { restoreBackup } = require('../src/shared/backup-import.js');

const book = { id: 'b1', title: 'Kitap', format: 'pdf' };
const drawings = { 'drawing-b1-p2': '{"strokes":[]}', 'auto-theme': 'x', 'drawing-b2-p1': 'y' };

function env(failOcr = false) {
    const map = new Map();
    const storage = {
        get: (k, d) => (map.has(k) ? map.get(k) : d),
        set: (k, v) => map.set(k, v),
        remove: (k) => map.delete(k),
    };
    const api = { loadAllBookMetadata: async () => ({ success: true, books: [] }), saveBookMetadata: async () => ({ success: true }), deleteBookMetadata: async () => ({ success: true }) };
    const noop = async () => {};
    const lib = { getBookMetaSnapshot: async () => [], restoreBookMetaSnapshot: noop, restoreBookMeta: async () => ({}), getOcrTextEntries: async () => ({}), getAllOcrText: async () => ({}), deleteOcrKeys: noop, restoreOcrText: async (v) => { if (failOcr && v.fail) throw new Error('ocr'); }, renderLibrary: noop };
    return { map, storage, api, lib };
}
const plan = (extra = {}) => backup.prepareImport(JSON.parse(JSON.stringify(
    { ...backup.assembleExport({ books: [book], drawings }), ...extra })));

test('çizimler yedekten yalnız ilgili kitabın anahtarlarına yazılır', async () => {
    const e = env();
    const res = await restoreBackup({ plan: plan(), ...e });
    assert.equal(res.success, true);
    assert.deepEqual([...e.map.keys()].filter((k) => !k.includes('highlights')), ['drawing-b1-p2']);
});

test('geri yükleme hata verirse çizimler eski haline döner', async () => {
    const e = env(true);
    e.map.set('drawing-b1-p2', 'eski');
    const res = await restoreBackup({ plan: plan({ ocrTexts: { fail: 1 } }), ...e });
    assert.equal(res.success, false);
    assert.equal(e.map.get('drawing-b1-p2'), 'eski');
});
