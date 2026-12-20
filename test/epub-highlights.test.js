const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const H = require('../src/shared/epub-highlights.js');

const ROOT = path.join(__dirname, '..');
const SCRIPT = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'script.js'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.js'), 'utf8');
const LOADER = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'book-loader-controller.js'), 'utf8');
const LIBRARY = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'library.js'), 'utf8');

function memStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        map,
        get length() { return map.size; },
        key(i) { return [...map.keys()][i] ?? null; },
        getItem(k) { return map.has(k) ? map.get(k) : null; },
        get(k, d) { return map.has(k) ? map.get(k) : d; },
        setItem(k, v) { map.set(k, String(v)); },
        set(k, v) { map.set(k, String(v)); },
        removeItem(k) { map.delete(k); },
    };
}

test('storageKey kitap anahtarını içerir', () => {
    assert.strictEqual(H.storageKey('epub-1'), 'epub-highlights-epub-1');
    assert.strictEqual(H.storageKey(''), 'epub-highlights-');
    assert.strictEqual(H.quarantineKeyFor('epub-1', 42), 'epub-highlights-broken-epub-1-42');
});

test('load/save round-trip; save { ok, error } döner', () => {
    const s = memStorage();
    assert.deepStrictEqual(H.load(s, 'k'), { list: [], corrupt: false, quarantined: false, quarantineKey: '', error: '' });
    const saved = H.save(s, 'k', [{ cfi: 'epubcfi(/6/2!/1)', text: 'abc' }]);
    assert.deepStrictEqual(saved, { ok: true, error: '' });
    const res = H.load(s, 'k');
    assert.equal(res.corrupt, false);
    assert.equal(res.list.length, 1);
});

test('load: bozuk JSON karantinaya alınır, asıl anahtar korunur, liste boş döner (#1 EPUB)', () => {
    const s = memStorage({ [H.storageKey('k')]: '{bozuk' });
    const res = H.load(s, 'k', { now: () => 99 });
    assert.equal(res.corrupt, true);
    assert.equal(res.quarantined, true);
    assert.equal(res.quarantineKey, 'epub-highlights-broken-k-99');
    assert.deepStrictEqual(res.list, []);
    assert.ok(res.error.includes('epub-highlights-broken-k-99'));
    // Asıl anahtar ve karantina kopyası depoda durur — veri kaybı yok
    assert.equal(s.map.get(H.storageKey('k')), '{bozuk');
    assert.equal(s.map.get('epub-highlights-broken-k-99'), '{bozuk');
    // Dizi olmayan geçerli JSON da karantinaya düşer
    const s2 = memStorage({ [H.storageKey('k2')]: '{"a":1}' });
    const res2 = H.load(s2, 'k2', { now: () => 7 });
    assert.equal(res2.corrupt, true);
    assert.equal(s2.map.get('epub-highlights-broken-k2-7'), '{"a":1}');
});

test('save: kota hatası insan okunur metinle { ok: false } döner', () => {
    const s = memStorage();
    s.setItem = () => { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; };
    const res = H.save(s, 'k', [{ cfi: 'a', text: 'x' }]);
    assert.equal(res.ok, false);
    assert.ok(res.error.includes('depolama alanı doldu'));
});

test('purgeBook: ana kayıt + karantina temizlenir, başka kitap kalır (#14 EPUB)', () => {
    const s = memStorage({
        [H.storageKey('b10')]: '[]',
        'epub-highlights-broken-b10-1': '{bozuk}',
        'epub-highlights-broken-b10-2': '{bozuk2}',
        [H.storageKey('b11')]: '[{"cfi":"a"}]',
        'epub-highlights-broken-b11-9': '{diğer}',
        'baska': 'kalsın',
    });
    const removed = H.purgeBook(s, 'b10');
    assert.equal(removed, 3);
    assert.equal(s.map.has(H.storageKey('b10')), false);
    assert.equal(s.map.has('epub-highlights-broken-b10-1'), false);
    assert.ok(s.map.has(H.storageKey('b11')));
    assert.ok(s.map.has('epub-highlights-broken-b11-9'));
    assert.equal(s.map.get('baska'), 'kalsın');
});

test('load: okuma hatası bozuk sayılır ama karantina denenmez', () => {
    const s = memStorage({ [H.storageKey('k')]: '[]' });
    s.getItem = () => { throw new Error('disk hatası'); };
    const res = H.load(s, 'k');
    assert.equal(res.corrupt, true);
    assert.equal(res.quarantined, false);
    assert.ok(res.error.includes('okunamadı'), `hata metni yok: ${res.error}`);
});

test('load: karantina kopyası yazılamazsa quarantined false ve asıl veri korunur', () => {
    const s = memStorage({ [H.storageKey('k')]: '{bozuk' });
    s.setItem = () => { throw new Error('kota dolu'); };
    const res = H.load(s, 'k', { now: () => 5 });
    assert.equal(res.corrupt, true);
    assert.equal(res.quarantined, false);
    assert.equal(res.quarantineKey, '');
    assert.ok(res.error.includes('Karantina kopyası yazılamadı'), `hata metni yok: ${res.error}`);
    assert.equal(s.map.get(H.storageKey('k')), '{bozuk');
});

test('purgeBook: length/key sunmayan depoda yalnız ana kayıt silinir', () => {
    const map = new Map(Object.entries({
        [H.storageKey('b1')]: '[]',
        'epub-highlights-broken-b1-1': '{bozuk}',
        [H.storageKey('b2')]: '[]',
    }));
    const legacy = {
        get: (k, d = '') => (map.has(k) ? map.get(k) : d),
        set: (k, v) => map.set(k, String(v)),
        remove: (k) => map.delete(k),
    };
    assert.equal(H.purgeBook(legacy, 'b1'), 1);
    assert.ok(!map.has(H.storageKey('b1')));
    assert.ok(map.has('epub-highlights-broken-b1-1'), 'anahtar listelenemediği için karantina kalır');
    assert.ok(map.has(H.storageKey('b2')));
});

test('eski Storage sarmalayıcısı (get/set/remove, getItem yok) yanlış "bozuk" sayılmaz', () => {
    const map = new Map();
    const legacy = {
        get: (k, d = '') => (map.has(k) ? map.get(k) : d),
        set: (k, v) => map.set(k, String(v)),
        remove: (k) => map.delete(k),
    };
    assert.equal(H.save(legacy, 'k', [{ cfi: 'a', text: 'x' }]).ok, true);
    const res = H.load(legacy, 'k');
    assert.equal(res.corrupt, false, 'getItem olmadığı için kayıt bozuk sanıldı — duman testi düşer');
    assert.equal(res.list.length, 1);
});

test('add: yinelenen cfi+metin eklenmez, yenisi eklenir', () => {
    let { list, added } = H.add([], { cfi: 'epubcfi(/6/2!/1)', text: 'merhaba' });
    assert.ok(added && list.length === 1 && list[0].color === 'yellow');
    const again = H.add(list, { cfi: 'epubcfi(/6/2!/1)', text: 'merhaba' });
    assert.strictEqual(again.added, false);
    assert.strictEqual(again.list.length, 1);
    const other = H.add(list, { cfi: 'epubcfi(/6/4!/2)', text: 'diger' });
    assert.ok(other.added && other.list.length === 2);
});

test('add: cfi veya metin yoksa eklemez', () => {
    assert.strictEqual(H.add([], { cfi: '', text: 'x' }).added, false);
    assert.strictEqual(H.add([], { cfi: 'epubcfi(/1)', text: '  ' }).added, false);
});

test('remove ve setNote CFI ile çalışır', () => {
    const list = [{ cfi: 'a', text: '1', note: '' }, { cfi: 'b', text: '2', note: 'eski' }];
    assert.strictEqual(H.remove(list, 'a').length, 1);
    const noted = H.setNote(list, 'a', 'yeni not');
    assert.strictEqual(noted.find(h => h.cfi === 'a').note, 'yeni not');
    const cleared = H.setNote(list, 'b', '  ');
    assert.ok(!('note' in cleared.find(h => h.cfi === 'b')));
});

test('filterByColor: all ve renk filtresi', () => {
    const list = [{ cfi: 'a', color: 'yellow' }, { cfi: 'b', color: 'green' }];
    assert.strictEqual(H.filterByColor(list, 'all').length, 2);
    assert.strictEqual(H.filterByColor(list, null).length, 2);
    assert.deepStrictEqual(H.filterByColor(list, 'green').map(h => h.cfi), ['b']);
});

test('kablo: bozuk kayıt koruması ve kitap silme temizliği bağlı (#1/#14 EPUB)', () => {
    // modül: karantina + purgeBook tanımlı
    const mod = fs.readFileSync(path.join(ROOT, 'src', 'shared', 'epub-highlights.js'), 'utf8');
const EPUBVIEWER = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'epub-viewer.js'), 'utf8');
    assert.ok(mod.includes('quarantineKeyFor') && mod.includes('purgeBook'));
    // renderer: her mutation öncesi corrupt kontrolü, save ok kontrolü, görünür durum
    assert.ok(EPUBVIEWER.includes('if (res.corrupt) { setEpubHighlightStatus(res.error); return; }'), 'corrupt kontrolü yok');
    assert.ok(EPUBVIEWER.includes('if (!saved.ok) { setEpubHighlightStatus(saved.error); return; }'), 'save hata kontrolü yok');
    assert.ok(fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'notes-helpers.js'), 'utf8').includes('function setEpubHighlightStatus(text)'), 'durum yardımcısı yok');
    // Storage sarmalayıcısı standart arayüzü de sunmalı (yoksa load her kaydı bozuk sanır)
    assert.ok(fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'storage.js'), 'utf8').includes('getItem: (k) => localStorage.getItem(k)'), 'Storage.getItem yok');
    assert.ok(fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'storage.js'), 'utf8').includes('setItem: (k, v) => localStorage.setItem(k, v)'), 'Storage.setItem yok');
    const NOTES = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'epub-notes.js'), 'utf8');
    assert.ok(NOTES.includes("SharedEpubHighlights.load(Storage, book.id)"), 'renderEpubNotes load çağrısı yok');
    assert.ok(NOTES.includes('SharedEpubHighlights.remove(cur.list, cfi)'));
    // Silme tek politikada: EpubViewer silmez, BookReaderApp'in "Geri al" akışını çağırır.
    assert.ok(EPUBVIEWER.includes('if (!this.#highlightDeleteHandler?.(key, cfi)) return;'), 'silme kancası bağlı değil');
    assert.ok(LOADER.includes('setHighlightDeleteHandler((bookId, cfi) => window.EpubNotes?.deleteHighlight(bookId, cfi))'), 'silme kancası kurulmuyor');
    // kitap silme: EPUB anahtarları da temizleniyor
    assert.ok(LIBRARY.includes('window.SharedEpubHighlights.purgeBook(window.localStorage, key)'), 'deleteBook EPUB temizliği yok');
});
