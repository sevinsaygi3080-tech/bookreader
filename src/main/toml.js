// library.toml / search-*.toml için saf TOML yardımcıları.
// Ana süreç ve testler aynı modülü kullanır; kaynak-metin çıkarımına gerek kalmaz.

const bookTags = require('../shared/book-tags.js');

function escapeTomlString(str) {
    if (!str) return '';
    return str
        .replace(/\\/g, '\\\\')      // Önce backslash
        .replace(/"/g, '\\"')         // Sonra tırnak
        .replace(/\n/g, '\\n')        // Newline
        .replace(/\r/g, '\\r')        // Carriage return
        .replace(/\t/g, '\\t')        // Tab
        .replace(/[\x00-\x08\x0B-\x0C\x0E-\x1F]/g, ''); // Control karakterleri kaldır
}

// Bozuk library.toml'ı tespit etmek için sıkı doğrulama.
// parseBooksToml bilinmeyen satırları atlar; kurtarma ve yazma işlemleri bu fonksiyonu kullanır.
const BOOK_FIELDS = new Set([
    'id', 'title', 'author', 'format', 'total_pages', 'last_page', 'last_cfi', 'added_at', 'last_read_at', 'file_hash', 'tags', 'isbn', 'doi',
]);

// Etiketler tek bir kaçışlı dizede virgülle saklanır (`tags = "kanit, deneme"`).
// Normalizasyon SharedBookTags ile yapılır ki IndexedDB ve TOML aynı kuralları kullansın.
function tagsToString(value) {
    return bookTags.parseTags(value).join(', ');
}

function validateBooksToml(content) {
    let inBook = false;
    for (const raw of String(content ?? '').split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        if (line === '[[books]]') {
            inBook = true;
            continue;
        }
        if (!inBook) throw new Error('Tanınmayan library.toml biçimi');
        const kv = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
        if (!kv) throw new Error(`Tanınmayan TOML satırı: ${line.slice(0, 40)}`);
        const key = kv[1];
        const value = kv[2].trim();
        if (!BOOK_FIELDS.has(key)) throw new Error(`Beklenmeyen alan: ${key}`);
        if (value.startsWith('"')) {
            if (!/^"((?:[^"\\]|\\.)*)"\s*$/.test(value)) throw new Error(`Bozuk dize alanı: ${key}`);
        } else if (!/^-?\d+(?:\.\d+)?$/.test(value)) {
            throw new Error(`Bozuk sayısal alan: ${key}`);
        }
    }
    return true;
}

// K7: library.toml için satır tabanlı ayrıştırıcı (kaçışları çözer)
function unescapeTomlString(str) {
    const map = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\' };
    return str.replace(/\\(.)/g, (m, c) => (c in map ? map[c] : c));
}

function parseBooksToml(content) {
    const books = [];
    let current = null;
    for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (line === '' || line.startsWith('#')) continue;
        if (line === '[[books]]') {
            current = {};
            books.push(current);
            continue;
        }
        if (!current) continue;
        const kv = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
        if (!kv) continue;
        const key = kv[1], raw = kv[2];
        if (raw.startsWith('"')) {
            const str = raw.match(/^"((?:[^"\\]|\\.)*)"/);
            current[key] = str ? unescapeTomlString(str[1]) : '';
        } else {
            current[key] = Number(raw.trim()) || 0;
        }
    }
    return books.map(b => ({
        id: String(b.id ?? ''),
        title: b.title ?? '',
        author: b.author || 'Bilinmeyen',
        format: b.format || 'unknown',
        total_pages: Number(b.total_pages) || 0,
        last_page: Number(b.last_page) || 1,
        last_cfi: b.last_cfi ?? '',
        added_at: b.added_at ?? '',
        last_read_at: b.last_read_at ?? '',
        file_hash: b.file_hash ?? '',
        tags: bookTags.parseTags(b.tags ?? ''),
        isbn: b.isbn ?? '',
        doi: b.doi ?? ''
    }));
}

module.exports = { escapeTomlString, unescapeTomlString, parseBooksToml, validateBooksToml, tagsToString };
