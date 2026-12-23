// K7 regression test: TOML round-trip with escaped characters.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const MAIN = fs.readFileSync(path.join(__dirname, '..', 'src/main/main.js'), 'utf8');

function extractFunction(src, name) {
    const re = new RegExp(`function\\s+${name}\\s*\\([^)]*\\)\\s*\\{`);
    const m = re.exec(src);
    if (!m) throw new Error(`Function ${name} not found`);
    let i = m.index + m[0].length - 1, depth = 0;
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) { i++; break; } }
    }
    return src.slice(m.index, i);
}

const { escapeTomlString, unescapeTomlString, parseBooksToml, validateBooksToml } = require('../src/main/toml.js');

function serializeBooks(books) {
    let out = '# BookReader Library Metadata\n';
    books.forEach(book => {
        out += '[[books]]\n';
        out += `id = "${escapeTomlString(book.id)}"\n`;
        out += `title = "${escapeTomlString(book.title)}"\n`;
        out += `author = "${escapeTomlString(book.author)}"\n`;
        out += `format = "${escapeTomlString(book.format)}"\n`;
        out += `total_pages = ${book.total_pages}\n`;
        out += `last_page = ${book.last_page}\n`;
        out += `added_at = "${escapeTomlString(book.added_at)}"\n`;
        out += `last_read_at = "${escapeTomlString(book.last_read_at)}"\n\n`;
    });
    return out;
}

const tricky = [
    { id: '1', title: 'Kûfe "Tezi"', author: 'Yazar\\Yardımcı', format: 'pdf', total_pages: 300, last_page: 10, added_at: '2026-01-01', last_read_at: '2026-01-02' },
    { id: '2', title: 'İstanbul\nIRMAK', author: '', format: 'epub', total_pages: 120, last_page: 5, added_at: '2026-02-01', last_read_at: '' },
    { id: '3', title: '', author: 'Bilinmeyen', format: 'pdf', total_pages: 0, last_page: 1, added_at: '', last_read_at: '' }
];

test('TOML round-trip preserves escaped characters over 5 cycles', () => {
    let books = tricky.map(b => ({ ...b }));
    for (let cycle = 0; cycle < 5; cycle++) {
        const content = serializeBooks(books);
        books = parseBooksToml(content);
        assert.equal(books.length, 3, `cycle ${cycle}: book count`);
        assert.equal(books[0].title, 'Kûfe "Tezi"');
        assert.equal(books[0].author, 'Yazar\\Yardımcı');
        assert.equal(books[1].title, 'İstanbul\nIRMAK');
        assert.equal(books[1].author, 'Bilinmeyen'); // empty -> default
        assert.equal(books[2].title, '');
    }
});

test('unescapeTomlString handles known escapes', () => {
    assert.equal(unescapeTomlString('a\\nb'), 'a\nb');
    assert.equal(unescapeTomlString('a\\tb'), 'a\tb');
    assert.equal(unescapeTomlString('a\\rb'), 'a\rb');
    assert.equal(unescapeTomlString('a\\"b'), 'a"b');
    assert.equal(unescapeTomlString('a\\\\b'), 'a\\b');
});

test('parseBooksToml dosya hash alanını korur', () => {
    const books = parseBooksToml('[[books]]\nid = "b1"\nfile_hash = "abc123"\n');
    assert.equal(books[0].file_hash, 'abc123');
    assert.equal(validateBooksToml('[[books]]\nfile_hash = "abc123"\n'), true);
});

test('validateBooksToml bozuk satırları ve alanları reddeder', () => {
    const valid = '# yorum\n[[books]]\nid = "b1"\ntitle = "Kitap"\ntotal_pages = 5\n';
    assert.equal(validateBooksToml(valid), true);
    assert.throws(() => validateBooksToml('[[books]]\ntotal_pages = satir\n'), /Bozuk sayısal alan/);
    assert.throws(() => validateBooksToml('[[books]]\nbilinmeyen = 1\n'), /Beklenmeyen alan/);
    assert.throws(() => validateBooksToml('rastgele satır\n'), /Tanınmayan/);
    assert.throws(() => validateBooksToml('[[books]]\ntitle = "kapalı\n'), /Bozuk dize alanı/);
});

test('etiketler TOML round-trip: normalize edilir, virgülle saklanır, geri dizi olarak okunur', () => {
    const { tagsToString } = require('../src/main/toml.js');
    assert.equal(tagsToString(['Kanıt', ' deneme ', 'KANIT']), 'kanıt, deneme');
    assert.equal(tagsToString('b, a, b'), 'b, a');
    assert.equal(tagsToString(undefined), '');

    const content = '[[books]]\nid = "t1"\ntitle = "Etiketli"\ntags = "kanıt, deneme"\n';
    assert.equal(validateBooksToml(content), true);
    assert.deepStrictEqual(parseBooksToml(content)[0].tags, ['kanıt', 'deneme']);

    // alan yoksa boş dizi (eski dosyalar bozulmadan okunur)
    assert.deepStrictEqual(parseBooksToml('[[books]]\nid = "t2"\n')[0].tags, []);
    // listede olmayan alan hâlâ reddedilir
    assert.throws(() => validateBooksToml('[[books]]\netiket = "x"\n'), /Beklenmeyen alan/);
});

test('isbn alanı TOML round-trip: yazılır, okunur, yoksa boş dize', () => {
    const content = '[[books]]\nid = "i1"\ntitle = "ISBNli"\nisbn = "9789750712345"\n';
    assert.equal(validateBooksToml(content), true);
    assert.equal(parseBooksToml(content)[0].isbn, '9789750712345');

    // eski dosyalar (isbn yok) bozulmadan okunur
    assert.equal(parseBooksToml('[[books]]\nid = "i2"\n')[0].isbn, '');
});

test('doi alanı TOML round-trip: yazılır, okunur, yoksa boş dize', () => {
    const content = '[[books]]\nid = "i1"\ntitle = "Zenodo"\ndoi = "10.5281/zenodo.25546885"\n';
    assert.equal(validateBooksToml(content), true);
    assert.equal(parseBooksToml(content)[0].doi, '10.5281/zenodo.25546885');

    // eski dosyalar (doi yok) bozulmadan okunur
    assert.equal(parseBooksToml('[[books]]\nid = "i2"\n')[0].doi, '');
});
