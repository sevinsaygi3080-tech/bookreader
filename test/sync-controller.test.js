// Konum senkronizasyonu (sync-controller.js) birim testleri: saf mantık,
// Blob/URL dışa aktarma yolu global stub ile sınanır.
const assert = require('assert');
const test = require('node:test');
const SharedSync = require('../src/shared/../renderer/sync-controller.js');

test('collectPositions: konumu/okuma zamanı olan kitapları alanlarla eşler', async () => {
    const books = [
        { id: 'a', title: 'Kitap A', author: 'Yazar', format: 'epub', lastPosition: { page: 3 }, lastReadAt: 111 },
        { id: 'b', title: 'Kitap B' }, // ne konum ne okuma zamanı: dışarıda kalır
        { id: 'c', format: 'pdf', lastReadAt: 222 }, // konum yok ama okuma zamanı var: girer
    ];
    let calledWith = null;
    const out = await SharedSync.collectPositions(async (opts) => {
        calledWith = opts;
        return books;
    });
    assert.deepEqual(calledWith, { includeTrashed: false });
    assert.equal(out.length, 2);
    assert.deepEqual(out[0], { id: 'a', title: 'Kitap A', author: 'Yazar', format: 'epub', lastPosition: { page: 3 }, lastReadAt: 111 });
    assert.equal(out[1].id, 'c');
    assert.equal(out[1].lastPosition, null); // eksik alanlar null ile tamamlanır
});

test('collectPositions: erişim fonksiyonu yoksa boş döner', async () => {
    assert.deepEqual(await SharedSync.collectPositions(null), []);
    assert.deepEqual(await SharedSync.collectPositions('fonksiyon değil'), []);
});

test('exportPositions: sürümlü JSON blob üretir', async () => {
    // Blob ve URL.createObjectURL globalleri test ortamına taklit edilir
    let blobText = '';
    class FakeBlob {
        constructor(parts) { blobText = parts.join(''); }
    }
    const savedBlob = global.Blob;
    const savedURL = global.URL;
    global.Blob = FakeBlob;
    global.URL.createObjectURL = () => 'blob:fake';
    try {
        const url = await SharedSync.exportPositions(async () => [
            { id: 'a', title: 'A', lastPosition: { page: 1 }, lastReadAt: 5 },
        ]);
        assert.equal(url, 'blob:fake');
        const parsed = JSON.parse(blobText);
        assert.equal(parsed.version, 1);
        assert.equal(parsed.count, 1);
        assert.equal(parsed.positions[0].id, 'a');
        assert.ok(typeof parsed.exportedAt === 'number');
    } finally {
        global.Blob = savedBlob;
        global.URL = savedURL;
    }
});

function fakeFile(obj) {
    return { text: async () => (typeof obj === 'string' ? obj : JSON.stringify(obj)) };
}

test('importPositions: geçerli dosya kitaplığa uygulanır, yabancı kimlik atlanır', async () => {
    const applied = [];
    const data = {
        version: 1,
        positions: [
            { id: 'a', lastPosition: { page: 7 }, lastReadAt: 9 },
            { id: 'yok', lastPosition: { page: 1 } }, // kitaplıkta yok: skipped
            { lastPosition: { page: 2 } }, // id bile yok: skipped
        ],
    };
    const res = await SharedSync.importPositions(
        fakeFile(data),
        async () => [{ id: 'a' }, { id: 'b' }],
        async (id, pos) => { applied.push([id, pos]); }
    );
    assert.deepEqual(applied, [['a', { page: 7 }]]);
    assert.equal(res.imported, 1);
    assert.equal(res.skipped, 2);
    assert.deepEqual(res.errors, []);
});

test('importPositions zaman damgası: yerel daha yeniyse eski konum atlanır, yazma yok', async () => {
    const applied = [];
    const res = await SharedSync.importPositions(
        fakeFile({
            positions: [
                { id: 'a', lastPosition: { page: 1 }, lastReadAt: 500 }, // yerel 1000 > gelen 500: atla
                { id: 'b', lastPosition: { page: 2 }, lastReadAt: 500 }, // yerel 100 < gelen 500: uygula
            ],
        }),
        async () => [
            { id: 'a', lastReadAt: 1000 },
            { id: 'b', lastReadAt: 100 },
        ],
        async (id, pos, ts) => { applied.push([id, pos, ts]); }
    );
    assert.deepEqual(applied, [['b', { page: 2 }, 500]]);
    assert.equal(res.imported, 1);
    assert.equal(res.skipped, 1);
    assert.deepEqual(res.errors, []);
});

test('importPositions zaman damgası: eşit damga ve damgasız gelen uygulanır, damga iletilir', async () => {
    const applied = [];
    const res = await SharedSync.importPositions(
        fakeFile({
            positions: [
                { id: 'a', lastPosition: { page: 5 }, lastReadAt: 700 }, // eşit: uygula (tekrar içe aktarma)
                { id: 'b', lastPosition: { page: 6 } }, // damgasız (eski dosya): uygula, damga undefined
            ],
        }),
        async () => [
            { id: 'a', lastReadAt: 700 },
            { id: 'b', lastReadAt: 900 },
        ],
        async (id, pos, ts) => { applied.push([id, pos, ts]); }
    );
    assert.deepEqual(applied, [['a', { page: 5 }, 700], ['b', { page: 6 }, undefined]]);
    assert.equal(res.imported, 2);
    assert.equal(res.skipped, 0);
});

test('importPositions: bozuk JSON ve geçersiz yapı hata döndürür, yazma yapmaz', async () => {
    let wrote = 0;
    const badJson = await SharedSync.importPositions(
        { text: async () => '{bozuk' },
        async () => [{ id: 'a' }],
        async () => { wrote++; }
    );
    assert.equal(badJson.imported, 0);
    assert.equal(badJson.errors.length, 1);
    assert.match(badJson.errors[0], /JSON çözümlenemedi/);

    const badShape = await SharedSync.importPositions(
        fakeFile({ foo: 1 }),
        async () => [{ id: 'a' }],
        async () => { wrote++; }
    );
    assert.match(badShape.errors[0], /Geçersiz senkronizasyon dosyası/);
    assert.equal(wrote, 0);
});

test('importPositions: kitaplık/güncelleyici erişimi yoksa hata döner', async () => {
    const file = fakeFile({ positions: [{ id: 'a', lastPosition: {} }] });
    const noLib = await SharedSync.importPositions(file, null, async () => {});
    assert.match(noLib.errors[0], /Kitaplık erişimi yok/);
    const noUpdater = await SharedSync.importPositions(file, async () => [{ id: 'a' }], null);
    assert.match(noUpdater.errors[0], /Konum güncelleme erişimi yok/);
});

test('importPositions: tek kitabın yazma hatası akışı durdurmaz, errors listelenir', async () => {
    const res = await SharedSync.importPositions(
        fakeFile({ positions: [{ id: 'a', lastPosition: {} }, { id: 'b', lastPosition: {} }] }),
        async () => [{ id: 'a' }, { id: 'b' }],
        async (id) => { if (id === 'a') throw new Error('disk dolu'); }
    );
    assert.equal(res.imported, 1);
    assert.deepEqual(res.errors, ['Kitap a: disk dolu']);
});

test('importPositions: dosya yoksa nötr sonuç döner', async () => {
    const res = await SharedSync.importPositions(null, async () => [], async () => {});
    assert.deepEqual(res, { imported: 0, skipped: 0, errors: [] });
});
