// Şema parite kapısı: kitap metaverisi üç katmanda (TOML dosyası, yedek JSON,
// IndexedDB kaydı) aynı alan kümesini taşımak zorunda.
// Geçmiş ders: etiketler ve ISBN IndexedDB'ye yazılıyor ama TOML'a yazılmıyordu;
// alan sessizce kayboluyordu. Yeni alan eklenirken bu test, unutulan katmanı yakalar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { parseBooksToml, validateBooksToml } = require('../src/main/toml.js');
const { FORMAT, VERSION, toLibraryMeta, toTomlBook, prepareImport } = require('../src/shared/backup.js');

const MAIN = fs.readFileSync(path.join(__dirname, '..', 'src/main/main.js'), 'utf8');
const LIBRARY = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/library.js'), 'utf8');

// TOML tarafındaki kanonik alan kümesi (BOOK_FIELDS ile aynı olmalı).
const TOML_FIELDS = ['added_at', 'author', 'doi', 'file_hash', 'format', 'id', 'isbn', 'last_cfi',
    'last_page', 'last_read_at', 'tags', 'title', 'total_pages'];

const FULL_TOML = [
    '[[books]]',
    'id = "p1"',
    'title = "Parite"',
    'author = "Yazar"',
    'format = "epub"',
    'total_pages = 42',
    'last_page = 7',
    'last_cfi = "/body/ch[1]"',
    'added_at = "2026-01-01T00:00:00.000Z"',
    'last_read_at = "2026-01-02T00:00:00.000Z"',
    'file_hash = "abc123"',
    'isbn = "9789750712345"',
    'doi = "10.5281/zenodo.25546885"',
    'tags = "kanıt, deneme"',
    '',
].join('\n');

test('parite/TOML: parseBooksToml kanonik alan kümesinin tamamını döner ve değerleri korur', () => {
    assert.equal(validateBooksToml(FULL_TOML), true);
    const [book] = parseBooksToml(FULL_TOML);
    assert.deepStrictEqual(Object.keys(book).sort(), TOML_FIELDS);
    assert.equal(book.isbn, '9789750712345');
    assert.equal(book.doi, '10.5281/zenodo.25546885');
    assert.deepStrictEqual(book.tags, ['kanıt', 'deneme']);
    assert.equal(book.file_hash, 'abc123');
    assert.equal(book.total_pages, 42);
});

test('parite/yedek: toTomlBook aynı alan kümesini üretir', () => {
    assert.deepStrictEqual(Object.keys(toTomlBook({})).sort(), TOML_FIELDS);
    const toml = toTomlBook(parseBooksToml(FULL_TOML)[0]);
    assert.equal(toml.isbn, '9789750712345');
    assert.equal(toml.doi, '10.5281/zenodo.25546885');
    assert.equal(toml.tags, 'kanıt, deneme');
    assert.equal(toml.file_hash, 'abc123');
});

test('parite/yedek: toLibraryMeta her TOML alanının IndexedDB karşılığını taşır', () => {
    const meta = toLibraryMeta(parseBooksToml(FULL_TOML)[0]);
    assert.equal(meta.id, 'p1');
    assert.equal(meta.title, 'Parite');
    assert.equal(meta.author, 'Yazar');
    assert.equal(meta.format, 'epub');
    assert.equal(meta.totalPages, 42);
    assert.deepStrictEqual(meta.lastPosition, { cfi: '/body/ch[1]', page: 7 });
    assert.ok(meta.addedAt > 0);
    assert.ok(meta.lastReadAt > 0);
    assert.equal(meta.fileHash, 'abc123');
    assert.equal(meta.isbn, '9789750712345');
    assert.deepStrictEqual(meta.tags, ['kanıt', 'deneme']);
});

test('parite/yedek: prepareImport tam alanlı kitabı metas ve toml tarafında korur', () => {
    const plan = prepareImport({
        format: FORMAT, version: VERSION,
        books: [{ id: 'p1', isbn: '9789750712345', tags: 'kanıt, deneme', file_hash: 'abc123' }],
    });
    assert.equal(plan.metas[0].isbn, '9789750712345');
    assert.equal(plan.toml[0].isbn, '9789750712345');
    assert.deepStrictEqual(plan.metas[0].tags, ['kanıt', 'deneme']);
    assert.equal(plan.toml[0].tags, 'kanıt, deneme');
});

test('parite/kablo: iki TOML yazıcısı da isbn yazar, renderer yükü isbn taşır', () => {
    // save-book-metadata ve delete-book-metadata yazıcıları (ikisi de dosyayı baştan yazar;
    // biri isbn'i unutursa silme işleminde tüm kitapların isbn'i uçar).
    const isbnLines = MAIN.match(/escapeTomlString\(book\.isbn\)/g) || [];
    assert.equal(isbnLines.length, 2, 'main.js iki yazıcısında da isbn satırı olmalı');
    assert.ok(LIBRARY.includes('isbn: book.isbn'), '#saveMetadataToToml yükünde isbn yok');
});
