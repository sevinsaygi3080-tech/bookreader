const assert = require('assert');
const { documentOrder, withNumbers, setNote, undoNoteEdit, findByGroup, removeGroup, normalizeSearch, matchesSearch, search } = require('../src/shared/notes.js');

const highlights = [
    { page: 1, text: 'ilk', groupId: 'a' },
    { page: 1, text: 'ikinci', groupId: 'b' },
    { page: 2, text: 'üçüncü', groupId: 'c' },
];

assert.deepStrictEqual(withNumbers(highlights).map(h => h.number), [0, 0, 0]);

const added = setNote(highlights, 'b', 'Bu not');
const numbered = withNumbers(added);
assert.deepStrictEqual(numbered.map(h => h.number), [0, 1, 0]);
assert.equal(findByGroup(numbered, 'b').note, 'Bu not');

const updated = setNote(added, 'b', '  Yeni not  ');
assert.equal(findByGroup(updated, 'b').note, 'Yeni not');
assert.deepStrictEqual(withNumbers(updated).map(h => h.number), [0, 1, 0]);

const removed = setNote(updated, 'b', '   ');
assert.equal(findByGroup(removed, 'b').note, '');
assert.deepStrictEqual(withNumbers(removed).map(h => h.number), [0, 0, 0]);

// Bilinmeyen grup listeyi değiştirmez.
assert.deepStrictEqual(setNote(highlights, 'yok', 'not'), highlights);

// Numaralar listedeki sıradan türetilir: 1..n, boşluksuz.
const threeNotes = setNote(setNote(setNote(highlights, 'a', 'A'), 'b', 'B'), 'c', 'C');
assert.deepStrictEqual(withNumbers(threeNotes).map(h => h.number), [1, 2, 3]);

// Ortadan bir vurgu silinince kalanlar boşluksuz yeniden numaralanır (1,3 → 1,2).
const middleGone = removeGroup(threeNotes, 'b');
assert.deepStrictEqual(withNumbers(middleGone).map(h => h.number), [1, 2], 'ortadan silinince numara boşluğu kaldı');
const lastGone = removeGroup(threeNotes, 'c');
assert.deepStrictEqual(withNumbers(lastGone).map(h => h.number), [1, 2], 'sondan silinince numara boşluğu kaldı');
// Panelde görülen durum: kayıtta 1 ve 3 numaralı iki not kalmış olsa da rozetler 1, 2 olur.
assert.deepStrictEqual(
    withNumbers([{ note: 'a', groupId: 'x', number: 1 }, { note: 'b', groupId: 'y', number: 3 }]).map(h => h.number),
    [1, 2],
    'kayıttaki numara boşluğu rozetlere yansıdı'
);

// Notlar paneli önce tüm listeyi numaralar, sonra renk filtresini uygular: filtre numarayı değiştirmez.
const filtered = withNumbers(threeNotes).filter(h => h.groupId === 'c');
assert.deepStrictEqual(filtered.map(h => h.number), [3]);

// Belge sırası: sayfa + sayfa içi konum (start). Liste kayıt sırasından bağımsızdır.
const outOfOrder = [
    { page: 2, start: 40, note: 'C', groupId: 'c' },
    { page: 1, start: 90, note: 'B', groupId: 'b' },
    { page: 1, start: 10, note: 'A', groupId: 'a' },
];
assert.deepStrictEqual(documentOrder(outOfOrder).map(h => h.groupId), ['a', 'b', 'c'], 'belge sırası uygulanmadı');
assert.deepStrictEqual(withNumbers(outOfOrder).map(h => [h.groupId, h.number]), [['a', 1], ['b', 2], ['c', 3]], 'numaralar belge sırasına göre verilmedi');

// Geri alınan not listenin sonuna düşmez: eklenen kayıt belgedeki yerinde numaralanır.
const current = [
    { page: 1, start: 10, note: 'A', groupId: 'a' },
    { page: 1, start: 30, note: 'C', groupId: 'c' },
];
const restored = { page: 1, start: 20, note: 'B', groupId: 'b' };
const afterUndo = withNumbers([...current, restored]);
assert.deepStrictEqual(afterUndo.map(h => h.groupId), ['a', 'b', 'c'], 'geri alınan not sona düştü');
assert.deepStrictEqual(afterUndo.map(h => h.number), [1, 2, 3], 'geri alınan notun numarası yanlış');

// Konum kaydı olmayan (eski) vurgularda sıra bozulmaz.
assert.deepStrictEqual(
    withNumbers([{ page: 1, note: 'X', groupId: 'x' }, { page: 1, note: 'Y', groupId: 'y' }]).map(h => h.groupId),
    ['x', 'y'],
    'konumsuz kayıtta sıra korunmadı'
);

console.log('ok  vurgu notları: boşluksuz yeniden numaralama (belge sırası)');

// Notlarda arama (sıra 7): metin, not, etiket ve sayfa/CFI içinde Türkçe duyarlı.
const searchable = [
    { page: 1, text: 'Elma ağacı', note: 'Kanıt önemli', label: 'delil', groupId: 'a', color: 'yellow' },
    { page: 12, text: 'Armut', note: '', label: '', groupId: 'b', color: 'green' },
    { page: 3, text: 'Kiraz İSTANBUL', note: 'Başkent notu', label: 'şehir', groupId: 'c', cfi: 'epubcfi(/6/2!x)', color: 'yellow' },
];
assert.strictEqual(normalizeSearch('  İSTANBUL '), 'istanbul');
assert.strictEqual(normalizeSearch(null), '');
assert.deepStrictEqual(search(searchable, '').map(h => h.groupId), ['a', 'b', 'c'], 'boş sorgu listeyi değiştirmemeli');
assert.deepStrictEqual(search(searchable, 'elma').map(h => h.groupId), ['a'], 'vurgu metninde arama çalışmadı');
assert.deepStrictEqual(search(searchable, 'KANIT').map(h => h.groupId), ['a'], 'notta arama çalışmadı');
assert.deepStrictEqual(search(searchable, 'delil').map(h => h.groupId), ['a'], 'etikette arama çalışmadı');
assert.deepStrictEqual(search(searchable, '12').map(h => h.groupId), ['b'], 'sayfada arama çalışmadı');
assert.deepStrictEqual(search(searchable, 'istanbul').map(h => h.groupId), ['c'], 'Türkçe İ eşleşmesi çalışmadı');
assert.deepStrictEqual(search(searchable, 'epubcfi').map(h => h.groupId), ['c'], 'CFI araması çalışmadı');
assert.deepStrictEqual(search(searchable, 'yok'), [], 'eşleşme yokken boş liste dönmeli');
assert.strictEqual(matchesSearch({ text: 'x' }, '  '), true, 'boş sorgu her kayıtla eşleşmeli');
assert.notStrictEqual(search(searchable, ''), searchable, 'boş sorguda kopya dönmeli');
console.log('ok  notlarda arama: metin, not, etiket, sayfa ve CFI eşleşmesi');

// Not düzenlemesine geri al (sıra 10): önceki not tek adımda döner.
{
    const base = [
        { page: 1, text: 'elma', groupId: 'g1', note: 'eski not' },
        { page: 1, text: 'armut', groupId: 'g2', note: 'kaldı' },
    ];
    const edited = setNote(base, 'g1', 'yanlış yazıldı');
    const restored = undoNoteEdit(edited, { groupId: 'g1', note: 'eski not' });
    assert.strictEqual(restored.restored, true);
    assert.strictEqual(findByGroup(restored.highlights, 'g1').note, 'eski not');
    assert.strictEqual(findByGroup(restored.highlights, 'g2').note, 'kaldı');
    // Kayıp grupta dokunmaz.
    const missing = undoNoteEdit(base, { groupId: 'yok', note: 'x' });
    assert.strictEqual(missing.restored, false);
    assert.deepStrictEqual(missing.highlights, base);
    assert.strictEqual(undoNoteEdit(base, null).restored, false);
    console.log('ok  not düzenlemesine geri al: önceki not döner, kayıp grupta dokunmaz');
}
