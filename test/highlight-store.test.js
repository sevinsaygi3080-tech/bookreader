const assert = require('assert');
const { load, save, loadSeq, saveSeq } = require('../src/shared/highlight-store.js');

function makeStorage(initial = {}, failSetItem = null) {
    const map = new Map(Object.entries(initial));
    return {
        map,
        getItem(key) {
            return map.has(key) ? map.get(key) : null;
        },
        setItem(key, value) {
            if (failSetItem) failSetItem(key, value);
            map.set(key, String(value));
        },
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

// Not numarası high-water'ı ayrı anahtarda tutulur (#5).
const seqStorage = makeStorage({ 'pdf-highlights-seq-b7': '4' });
assert.equal(loadSeq(seqStorage, 'b7'), 4);
assert.equal(loadSeq(makeStorage(), 'b7'), 0);
assert.equal(loadSeq(makeStorage({ 'pdf-highlights-seq-b8': 'bozuk' }), 'b8'), 0);
assert.equal(saveSeq(seqStorage, 'b7', 7), true);
assert.equal(seqStorage.map.get('pdf-highlights-seq-b7'), '7');
const seqFull = makeStorage({}, () => { throw new Error('quota'); });
assert.equal(saveSeq(seqFull, 'b9', 3), false);
assert.equal(loadSeq(seqFull, 'b9'), 0);

console.log('ok  vurgu deposu: bozuk kayıt karantinası, görünür kayıt/kota hataları, not numarası high-water');
