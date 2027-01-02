const assert = require('assert');
const test = require('node:test');
const SharedHighlightExport = require('../src/shared/highlight-export.js');

const sample = [
    { page: 2, text: 'ikinci sayfa metni', color: 'green', label: 'kanıt', note: 'not 2' },
    { page: 1, text: '"tırnaklı" metin', color: 'yellow', label: '', note: '' },
    { page: 1, text: 'ilk vurgu', color: 'blue', label: 'fikir', note: 'düşün' },
];

test('toMarkdown sayfaya göre sıralar, etiket ve notu içerir', () => {
    const md = SharedHighlightExport.toMarkdown({ title: 'Deneme Kitabı', highlights: sample });
    assert.ok(md.includes('# Vurgular — Deneme Kitabı'));
    assert.ok(md.indexOf('## Sayfa 1') < md.indexOf('## Sayfa 2'));
    assert.ok(md.includes('> "tırnaklı" metin'));
    assert.ok(md.includes('> ikinci sayfa metni [kanıt] — Not: not 2'));
});

test('toCsv kaçışları doğru yapar ve başlık satırı içerir', () => {
    const csv = SharedHighlightExport.toCsv({ title: 'Kitap', highlights: sample });
    const lines = csv.split('\n');
    assert.ok(lines[0].includes('"kitap"') && lines[0].includes('"Kitap"'));
    assert.ok(lines[1] === '"sayfa","metin","renk","etiket","not"');
    assert.ok(csv.includes('""tırnaklı""'), 'CSV tırnak kaçışı hatalı');
    assert.strictEqual(lines.length, 2 + 3);
});

test('toJson geçerli JSON ve sayım içerir', () => {
    const json = JSON.parse(SharedHighlightExport.toJson({ title: 'Kitap', highlights: sample }));
    assert.strictEqual(json.book, 'Kitap');
    assert.strictEqual(json.count, 3);
    assert.strictEqual(json.highlights[0].page, 1, 'sayfaya göre sıralı olmalı');
    assert.ok(json.exportedAt);
});

test('render formatı seçer, bilinmeyeni reddeder', () => {
    assert.ok(SharedHighlightExport.render('md', { title: 't', highlights: sample }).startsWith('# Vurgular'));
    assert.ok(SharedHighlightExport.render('JSON', { title: 't', highlights: sample }).startsWith('{'));
    assert.throws(() => SharedHighlightExport.render('xml', {}), /Bilinmeyen/);
});

test('normalize boş/geçersizleri temizler ve sıralar', () => {
    const items = SharedHighlightExport.normalize([
        { page: 3, text: 'c' },
        null,
        { page: 1, text: 'a' },
        { page: 2 },
        { page: 2, note: 'yalnız not' },
    ]);
    assert.strictEqual(items.length, 3);
    assert.deepStrictEqual(
        items.map((i) => i.page),
        [1, 2, 3]
    );
});

test('defaultFileName güvenli uzantı ve slug üretir', () => {
    const name = SharedHighlightExport.defaultFileName('Benim Kitabım/2', 'csv', new Date('2026-12-03T10:00:00Z'));
    assert.strictEqual(name, 'vurgular-benim-kitabım-2-2026-12-03.csv');
    assert.ok(name.endsWith('.csv'));
    assert.ok(!name.includes('/'));
    assert.ok(
        SharedHighlightExport.defaultFileName('', 'md', new Date('2026-01-02T00:00:00Z')).startsWith('vurgular-kitap-')
    );
});

test('renderLibrary kitapları gruplar (MD/CSV/JSON)', () => {
    const books = [
        { title: 'Kitap A', highlights: [{ page: 2, text: 'b metni', note: 'n1' }, { page: 1, text: 'a metni' }] },
        { title: 'Kitap B', highlights: [{ page: 1, text: 'c metni', label: 'etiket' }] },
        { title: 'Boş Kitap', highlights: [] },
    ];
    const md = SharedHighlightExport.renderLibrary('md', { books });
    assert.ok(md.includes('# Vurgular (Kitaplık)'));
    assert.ok(md.includes('Toplam: 3'));
    assert.ok(md.indexOf('## Kitap A') < md.indexOf('## Kitap B'));
    assert.ok(md.indexOf('### Sayfa 1') < md.indexOf('### Sayfa 2'));
    assert.ok(md.includes('> b metni — Not: n1'));
    assert.ok(md.includes('> c metni [etiket]'));
    assert.ok(!md.includes('Boş Kitap'));

    const csv = SharedHighlightExport.renderLibrary('csv', { books });
    const lines = csv.split('\n');
    assert.strictEqual(lines[0], '"kitap","sayfa","metin","renk","etiket","not"');
    assert.strictEqual(lines.length, 1 + 3);
    assert.ok(csv.includes('"Kitap A"'));
    assert.ok(csv.includes('"Kitap B"'));

    const json = JSON.parse(SharedHighlightExport.renderLibrary('json', { books }));
    assert.strictEqual(json.library, true);
    assert.strictEqual(json.count, 3);
    assert.strictEqual(json.highlights[0].book, 'Kitap A');

    assert.throws(() => SharedHighlightExport.renderLibrary('xml', { books }), /Bilinmeyen/);
});

test('toJson groupId taşır; parseImportJson + mergeImport aynı kaydı iki kez yazmaz', () => {
    const source = [
        { groupId: 'h-1', page: 1, text: 'elma', color: 'yellow', note: 'n1' },
        { groupId: 'h-2', page: 2, text: 'armut', color: 'green', note: '' },
    ];
    const json = SharedHighlightExport.toJson({ title: 'Kitap', highlights: source });
    const incoming = SharedHighlightExport.parseImportJson(json);
    assert.deepStrictEqual(incoming.map(h => h.groupId), ['h-1', 'h-2']);

    // Bir kez içe aktar, sonra aynı dosyayı yeniden içe aktar: ikinci kez hiçbiri eklenmez.
    const first = SharedHighlightExport.mergeImport([], incoming);
    assert.strictEqual(first.added, 2);
    assert.strictEqual(first.skipped, 0);
    const second = SharedHighlightExport.mergeImport(first.merged, incoming);
    assert.strictEqual(second.added, 0, 'aynı vurgu iki kez yazıldı');
    assert.strictEqual(second.skipped, 2);
    assert.strictEqual(second.merged.length, 2);

    // Mevcut kayıt korunur; yalnız yeni kimlikler eklenir.
    const partial = SharedHighlightExport.mergeImport(
        [{ groupId: 'h-1', page: 1, text: 'elma', note: 'yerelde düzenlendi' }],
        incoming
    );
    assert.strictEqual(partial.added, 1);
    assert.strictEqual(partial.merged.find(h => h.groupId === 'h-1').note, 'yerelde düzenlendi');
});

test('parseImportJson: groupIdsiz kayıtta kimlik üretir, geçersiz dosyayı reddeder', () => {
    const incoming = SharedHighlightExport.parseImportJson(JSON.stringify({
        highlights: [
            { page: 1, text: 'a' },
            { page: 1, text: 'a' },
            { page: 2 },
        ],
    }));
    assert.strictEqual(incoming.length, 2);
    assert.ok(incoming.every(h => h.groupId), 'üretilen kimlik yok');
    assert.notStrictEqual(incoming[0].groupId, incoming[1].groupId);

    assert.throws(() => SharedHighlightExport.parseImportJson('{"highlights": "x"}'), /highlight/);
    assert.throws(() => SharedHighlightExport.parseImportJson('not json'), SyntaxError);
    assert.throws(
        () => SharedHighlightExport.parseImportJson(JSON.stringify({ library: true, highlights: [] })),
        /tek kitaba/
    );
});

test('mergeImport çiftleri tekilleştirir ve geçersiz girdiyi tolere eder', () => {
    const { merged, added, skipped } = SharedHighlightExport.mergeImport(null, [
        { groupId: 'x', page: 1, text: 'a' },
        { groupId: 'x', page: 1, text: 'a kopya' },
        { page: 1, text: 'kimliksiz' },
        null,
    ]);
    assert.strictEqual(added, 1);
    assert.strictEqual(skipped, 3);
    assert.strictEqual(merged.length, 1);
    assert.strictEqual(merged[0].text, 'a');
});

test('konum alanları korunur: start/end/occurrence dışa/ içe aktarımda kaybolmaz', () => {
    const source = [
        { groupId: 'g1', page: 2, text: 'armut', start: 10, end: 15, occurrence: 1, color: 'yellow', note: 'n' },
        { groupId: 'g2', page: 1, text: 'elma', start: 0, end: 4, occurrence: 0, color: 'green' },
        { groupId: 'g3', page: 1, text: 'kiraz', start: -1, end: 'x', occurrence: 1.5 },
    ];
    const json = JSON.parse(SharedHighlightExport.toJson({ title: 'T', highlights: source }));
    const byId = Object.fromEntries(json.highlights.map((h) => [h.groupId, h]));
    assert.deepStrictEqual(
        { start: byId.g1.start, end: byId.g1.end, occurrence: byId.g1.occurrence },
        { start: 10, end: 15, occurrence: 1 },
    );
    assert.deepStrictEqual(
        { start: byId.g2.start, end: byId.g2.end, occurrence: byId.g2.occurrence },
        { start: 0, end: 4, occurrence: 0 },
    );
    assert.strictEqual('start' in byId.g3, false, 'geçersiz start taşınmamalı');
    assert.strictEqual('end' in byId.g3, false, 'geçersiz end taşınmamalı');
    assert.strictEqual('occurrence' in byId.g3, false, 'geçersiz occurrence taşınmamalı');

    const incoming = SharedHighlightExport.parseImportJson(JSON.stringify(json));
    const merged = SharedHighlightExport.mergeImport([], incoming).merged;
    assert.deepStrictEqual(
        merged.map((h) => [h.groupId, h.start, h.end, h.occurrence]),
        [['g2', 0, 4, 0], ['g3', undefined, undefined, undefined], ['g1', 10, 15, 1]],
    );
});

test('kimliksiz dosya: aynı dosya iki kez aynı kimlikleri üretir; yeni not atlanmaz', () => {
    const file = {
        highlights: [
            { page: 1, text: 'elma', start: 0, end: 4, occurrence: 0 },
            { page: 1, text: 'armut', start: 5, end: 10, occurrence: 0 },
        ],
    };
    const first = SharedHighlightExport.parseImportJson(JSON.stringify(file));
    const secondParse = SharedHighlightExport.parseImportJson(JSON.stringify(file));
    assert.deepStrictEqual(secondParse.map((h) => h.groupId), first.map((h) => h.groupId),
        'aynı dosya aynı kimlikleri üretmeli');

    const merged1 = SharedHighlightExport.mergeImport([], first);
    assert.strictEqual(merged1.added, 2);
    const merged2 = SharedHighlightExport.mergeImport(merged1.merged, secondParse);
    assert.strictEqual(merged2.added, 0, 'aynı dosya yeniden içe alınca yazılmamalı');
    assert.strictEqual(merged2.skipped, 2);

    // Başına yeni not eklenmiş dosya: eskiler atlanır, yeni not eklenir.
    const grownFile = {
        highlights: [
            { page: 1, text: 'kiraz', start: 11, end: 16, occurrence: 0 },
            ...file.highlights,
        ],
    };
    const grown = SharedHighlightExport.parseImportJson(JSON.stringify(grownFile));
    const merged3 = SharedHighlightExport.mergeImport(merged1.merged, grown);
    assert.strictEqual(merged3.added, 1, 'yalnız yeni not eklenmeli');
    assert.strictEqual(merged3.skipped, 2);
    assert.ok(merged3.merged.some((h) => h.text === 'kiraz'));

    // Aynı metin, farklı konum: farklı kimlik.
    const moved = SharedHighlightExport.parseImportJson(JSON.stringify({
        highlights: [{ page: 1, text: 'elma', start: 20, end: 24, occurrence: 1 }],
    }));
    assert.notStrictEqual(moved[0].groupId, first[0].groupId);
});

test('kitaplık vurgu dışa aktarma kablolaması: biçim düğmeleri + akış formatı', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const root = path.join(__dirname, '..');
    const template = fs.readFileSync(path.join(root, 'src/renderer/library-template.js'), 'utf8');
    assert.ok(template.includes('data-library-highlight-export="csv"'), 'kitaplık CSV biçim düğmesi yok');
    assert.ok(template.includes('data-library-highlight-export="json"'), 'kitaplık JSON biçim düğmesi yok');
    assert.ok(template.includes('lib.exportHighlights.formatGroup'), 'biçim grubu aria etiketi yok');
    const controller = fs.readFileSync(path.join(root, 'src/renderer/report-controller.js'), 'utf8');
    assert.ok(controller.includes('data-library-highlight-export'), 'controller biçim düğmelerini bağlamıyor');
    assert.ok(controller.includes('#exportLibraryHighlightsFlow(format'), 'akış format parametresi almıyor');
    assert.ok(controller.includes('exportLibraryHighlights(fmt)'), 'akış biçimi içeriğe iletmiyor');
    assert.ok(controller.includes('.${fmt}'), 'dosya adı uzantısı biçimden üretilmiyor');
});
