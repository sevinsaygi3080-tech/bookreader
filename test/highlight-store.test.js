const assert = require('assert');
const { load, save, purgeBook, listQuarantine, salvage } = require('../src/shared/highlight-store.js');

function makeStorage(initial = {}, failSetItem = null) {
    const map = new Map(Object.entries(initial));
    return {
        map,
        get length() { return map.size; },
        key(i) { return [...map.keys()][i] ?? null; },
        getItem(key) {
            return map.has(key) ? map.get(key) : null;
        },
        setItem(key, value) {
            if (failSetItem) failSetItem(key, value);
            map.set(key, String(value));
        },
        removeItem(key) { map.delete(key); },
    };
}

// Sağlam kayıt normal yüklenir.
const good = makeStorage({ 'pdf-highlights-b1': JSON.stringify([{ page: 1, text: 'a', groupId: 'g1' }]) });
const loaded = load(good, 'b1');
assert.equal(loaded.corrupt, false);
assert.equal(loaded.error, '');
assert.equal(loaded.highlights.length, 1);

// Bozuk JSON karantinaya alınır; asıl anahtar olduğu gibi kalır.
const brokenJson = makeStorage({ 'pdf-highlights-b2': '{bozuk' });
const brokenResult = load(brokenJson, 'b2', { now: () => 123 });
assert.equal(brokenResult.corrupt, true);
assert.equal(brokenResult.quarantined, true);
assert.ok(brokenResult.error.includes('yedeklendi'));
assert.equal(brokenJson.map.get('pdf-highlights-broken-b2-123'), '{bozuk');
assert.equal(brokenJson.map.get('pdf-highlights-b2'), '{bozuk');

// Dizi olmayan JSON da karantinaya alınır.
const notArray = makeStorage({ 'pdf-highlights-b3': '{"vurgu":1}' });
const notArrayResult = load(notArray, 'b3', { now: () => 456 });
assert.equal(notArrayResult.corrupt, true);
assert.equal(notArray.map.get('pdf-highlights-broken-b3-456'), '{"vurgu":1}');

// Karantina yazılamazsa hata yine bildirilir ve asıl veri korunur.
const noWrite = makeStorage({ 'pdf-highlights-b4': '{bozuk' }, () => {
    throw new Error('depolama kapalı');
});
const noWriteResult = load(noWrite, 'b4');
assert.equal(noWriteResult.corrupt, true);
assert.equal(noWriteResult.quarantined, false);
assert.ok(noWriteResult.error.includes('Karantina kopyası yazılamadı'));
assert.equal(noWrite.map.get('pdf-highlights-b4'), '{bozuk');

// Kota hatası sessizce yutulmaz.
const quota = makeStorage({}, (key) => {
    if (key === 'pdf-highlights-b5') {
        const error = new Error('quota exceeded');
        error.name = 'QuotaExceededError';
        throw error;
    }
});
const quotaResult = save(quota, 'b5', [{ page: 1, text: 'a' }]);
assert.equal(quotaResult.ok, false);
assert.ok(quotaResult.error.includes('depolama alanı doldu'));

// Başarılı kayıt veriyi yazar.
const okStorage = makeStorage();
assert.equal(save(okStorage, 'b6', [{ page: 2, text: 'b' }]).ok, true);
assert.equal(JSON.parse(okStorage.map.get('pdf-highlights-b6'))[0].page, 2);

// #14: kitap silinince tüm vurgu anahtarları (ana, seq, karantina) temizlenir; başka kitap kalır.
{
    const s = makeStorage({
        'pdf-highlights-b10': '[{"page":1}]',
        'pdf-highlights-seq-b10': '3',
        'pdf-highlights-broken-b10-99': '{bozuk}',
        'pdf-highlights-broken-b10-100': '{bozuk2}',
        'pdf-highlights-b11': '[{"page":2}]',
        'pdf-highlights-seq-b11': '1',
        'baska-anahtar': 'kalsın',
    });
    const removed = purgeBook(s, 'b10');
    assert.equal(removed, 4);
    assert.equal(s.map.has('pdf-highlights-b10'), false);
    assert.equal(s.map.has('pdf-highlights-seq-b10'), false);
    assert.equal(s.map.has('pdf-highlights-broken-b10-99'), false);
    assert.ok(s.map.has('pdf-highlights-b11'), 'başka kitabın kaydı kalmalı');
    assert.ok(s.map.has('pdf-highlights-seq-b11'));
    assert.equal(s.map.get('baska-anahtar'), 'kalsın');
    // Bozuk depoda hata fırlatmaz.
    const broken = { get length() { throw new Error('no'); }, key() { throw new Error('no'); }, removeItem() { throw new Error('no'); } };
    assert.equal(purgeBook(broken, 'b12'), 0);
}

// Karantina anahtarları en yeniden eskiye listelenir; yalnız bu kitabın kopyaları.
{
    const s = makeStorage({
        'pdf-highlights-broken-b20-100': 'a',
        'pdf-highlights-broken-b20-200': 'b',
        'pdf-highlights-broken-b21-300': 'c',
        'pdf-highlights-b20': '[]',
    });
    assert.deepStrictEqual(listQuarantine(s, 'b20'), ['pdf-highlights-broken-b20-200', 'pdf-highlights-broken-b20-100']);
}

// Kurtarma: kirpılmış dizideki sağlam vurgu nesneleri çıkarılır; bozuk/alakasız parçalar atlanır.
{
    const raw = '[{"page":1,"text":"a","groupId":"g1","note":"n1"},{"page":1,"text":"b","groupId":"g2"},{"page":2,"tex';
    assert.deepStrictEqual(salvage(raw).map(h => h.groupId), ['g1', 'g2']);
    assert.strictEqual(salvage('[{"groupId":"g1"},{"groupId":"g1"}]').length, 1, 'aynı grup iki kez döndü');
    assert.deepStrictEqual(salvage('[{"foo":1}]'), [], 'vurguya benzemeyen nesne alındı');
    assert.deepStrictEqual(salvage(''), [], 'boş girdi sonuç verdi');
    assert.deepStrictEqual(salvage(null), [], 'null girdi sonuç verdi');
    assert.deepStrictEqual(salvage('[{"groupId":"g1","text":"a\\"b"}]').map(h => h.text), ['a"b'], 'kaçışlı tırnak bozuldu');
    assert.deepStrictEqual(salvage('[{"groupId":"g1","rects":{"x":1}}]').length, 1, 'iç içe nesne atıldı');
}

// Okuma hatası: bozuk sayılır, karantina denenmez.
{
    const s = makeStorage({ 'pdf-highlights-b30': '[]' });
    s.getItem = () => { throw new Error('disk hatası'); };
    const res = load(s, 'b30');
    assert.equal(res.corrupt, true);
    assert.equal(res.quarantined, false);
    assert.ok(res.error.includes('Vurgular okunamadı'), `hata metni yok: ${res.error}`);
}

// Karantina listeleme depoya erişemezse boş döner.
{
    const broken = { get length() { throw new Error('no'); }, key() { throw new Error('no'); } };
    assert.deepStrictEqual(listQuarantine(broken, 'b31'), []);
}

// salvage: dengsiz kapanış sıfırlanır, dize içindeki süslü parantezler nesneyi bölmez.
{
    assert.deepStrictEqual(salvage('}}garbage{"groupId":"g9"}').map(h => h.groupId), ['g9']);
    assert.deepStrictEqual(salvage('[{"groupId":"g1","text":"a{b}c"}]').map(h => h.text), ['a{b}c']);
    assert.deepStrictEqual(salvage(42), [], 'dize olmayan girdi sonuç verdi');
}

// purgeBook: bir anahtar silinemezse sayım yalnız başarılılardan oluşur.
{
    const s = makeStorage({
        'pdf-highlights-b40': '[]',
        'pdf-highlights-seq-b40': '1',
        'pdf-highlights-broken-b40-7': '{bozuk}',
    });
    const originalRemove = s.removeItem;
    s.removeItem = (k) => {
        if (k.includes('seq-')) throw new Error('silinemedi');
        return originalRemove(k);
    };
    assert.equal(purgeBook(s, 'b40'), 2, 'yalnız başarıyla silinenler sayılmalı');
    assert.ok(s.map.has('pdf-highlights-seq-b40'));
    assert.ok(!s.map.has('pdf-highlights-b40'));
}

// Boş dize ve undefined ham veri "kayıt yok" sayılır (bozuk değil).
{
    const empty = makeStorage({ 'pdf-highlights-b50': '' });
    assert.deepStrictEqual(load(empty, 'b50'), { highlights: [], corrupt: false, quarantined: false, quarantineKey: '', error: '' });
    const undef = makeStorage();
    undef.getItem = () => undefined;
    const res = load(undef, 'b51');
    assert.equal(res.corrupt, false);
    assert.equal(res.highlights.length, 0);
}

console.log('ok  vurgu deposu: bozuk kayıt karantinası, kota hatası, kurtarma, kitap silme temizliği');
