// SharedTextSummary: cumle puanlama, ozet, anahtar kelime, soru-cevap
const assert = require('assert');
const test = require('node:test');
const S = require('../src/shared/text-summary.js');

test('summary: splitSentences cumleleri ayirir', () => {
    const s = S.splitSentences('Merhaba dunya. Bu bir test! Nasilsin?');
    assert.strictEqual(s.length, 3);
    assert.strictEqual(s[0], 'Merhaba dunya.');
    assert.strictEqual(s[1], 'Bu bir test!');
    assert.strictEqual(s[2], 'Nasilsin?');
});

test('summary: tokenize durak kelimelerini cikarir', () => {
    const tokens = S.tokenize('Bu bir test cumlesidir, kelimeleri cikarir.');
    assert.ok(!tokens.includes('bir'));
    assert.ok(!tokens.includes('ve'));
    assert.ok(tokens.includes('test'));
    assert.ok(tokens.includes('cumlesidir'));
});

test('summary: summarize kisa metin dondurur', () => {
    const r = S.summarize('Tek cumlelik metin.', 3);
    assert.strictEqual(r.summary, 'Tek cumlelik metin.');
    assert.strictEqual(r.sentences.length, 1);
});

test('summary: summarize uzun metini ozetler', () => {
    const text = 'Ilk cumle cok onemli. Ikinci cumle orta seyde. Ucuncu cumle gereksiz detaydir. Dorduncu cumle cok onemli bilgi icerir.';
    const r = S.summarize(text, 2);
    assert.ok(r.summary.length < text.length, 'Ozet orijinalden kisa olmali');
    assert.strictEqual(r.sentences.length, 2);
});

test('summary: extractKeywords anahtar kelimeler dondurur', () => {
    const kws = S.extractKeywords('Elma elma elma armut muz muz cilek', 3);
    assert.ok(kws.includes('elma'), 'En sik kelime secilmeli');
    assert.ok(kws.length <= 3);
});

test('summary: answerQuestion alarakli cumle bulur', () => {
    const text = 'Istanbul Turkiyenin baskenti cok buyuk bir sehir. Ankara da onemli bir sehirdir.';
    const r = S.answerQuestion(text, 'buyuk', 2);
    assert.ok(r.score > 0, 'Alakali cumle bulunmali');
});

test('summary: answerQuestion yoksa bos dondurur', () => {
    const r = S.answerQuestion('Merhaba dunya', 'xyzabc', 2);
    assert.strictEqual(r.answer, '');
    assert.strictEqual(r.score, 0);
});

test('summary: compressionRatio yuzde dondurur', () => {
    const orig = 'Bu cok uzun bir metin olup nombreux kelime icerir. Ozet ise kisa.';
    const sum = 'Ozet ise kisa.';
    const ratio = S.compressionRatio(sum, orig);
    assert.ok(ratio > 0 && ratio <= 100);
    assert.strictEqual(S.compressionRatio('', ''), 0);
});

test('summary: bos girisler guvenli', () => {
    assert.strictEqual(S.summarize('', 3).summary, '');
    assert.deepStrictEqual(S.extractKeywords('', 3), []);
    assert.deepStrictEqual(S.answerQuestion('', 'sorgu', 3).answer, '');
    assert.deepStrictEqual(S.splitSentences(''), []);
    assert.deepStrictEqual(S.tokenize(''), []);
});

// ---------- 2027-01: TextRank motoru + Türkçe stem (yeni yetenekler) ----------

test('splitSentences: üç nokta, ondalık, kısaltma, baş harfi, ardışık noktalama, tırnak', () => {
    // Üç nokta: büyük harfle devam ediyorsa böl, küçükse birleştir.
    assert.strictEqual(S.splitSentences('Bir... İki geldi.').length, 2);
    assert.strictEqual(S.splitSentences('bir... iki geldi.').length, 1);
    // Ondalık: '3.14' bölünmez; sonraki gerçek cümle sonu bölünür.
    assert.deepStrictEqual(S.splitSentences('Fiyat 3.14. Sonra baktı.'), ['Fiyat 3.14.', 'Sonra baktı.']);
    // Kısaltmalar: 'Doç.' ve 'Dr.' cümle sonu değildir.
    assert.deepStrictEqual(S.splitSentences('Doç. Dr. Ali geldi. Sonra ayrıldı.'),
        ['Doç. Dr. Ali geldi.', 'Sonra ayrıldı.']);
    // Tek harfli baş harf: 'A.' kısaltma sayılır.
    assert.strictEqual(S.splitSentences('A. Yılmaz yazdı. Kitap çıktı.').length, 2);
    // Ardışık noktalama: '?!' tek bitiş.
    assert.deepStrictEqual(S.splitSentences('Ne?! Sessizlik oldu.'), ['Ne?!', 'Sessizlik oldu.']);
    // Tırnakla başlayan cümle bölünür.
    assert.strictEqual(S.splitSentences('Devam etti. "Yeter," dedi. Gitti.').length, 3);
});

test('stem: Türkçe ad çekim ekleri (eşleştirme katmanı)', () => {
    assert.strictEqual(S.stem('kitaplarında'), 'kitap', 'çoğul+iyelik+hâl katmanları');
    assert.strictEqual(S.stem('evlerde'), 'ev');
    assert.strictEqual(S.stem('babası'), 'baba', 'III. teklik iyelik (-sı)');
    assert.strictEqual(S.stem('kitapları'), 'kitap', 'çoğul+iyelik (yumuşamasız)');
    assert.strictEqual(S.stem('kitabımız'), 'kitab', 'p→b yumuşaması SINIR: familya-içi tutarlı (bkz. modül yorumu)');
    assert.strictEqual(S.stem('kitabı'), 'kitab', 'yumuşamış aile: kitabı=kitabında=kitabımız → kitab');
    assert.strictEqual(S.stem('kitapta'), 'kitap', 'bulunma hâli (-da, yumuşamasız)');
    assert.strictEqual(S.stem('kitaptan'), 'kitap', 'ayrılma hâli (-dan)');
    assert.strictEqual(S.stem('kitaplık'), 'kitap', 'güvenli türetme (-lık)');
    // Tampon-y: sesli-bitişli gövdede ek başındaki -y- de soyma birlikte:
    assert.strictEqual(S.stem('babayı'), 'baba', 'tampon-y birlikte soyulur (baba+yı → baba)');
    // Aşırı soyma BİLİNÇLİ ve TUTARLI: 'bilgi'→'bilg', 'bilgiyi'→'bilg' —
    // sorgu ve metin aynı yoldan geçtiği için aile içi eşleşme korunur
    // ('bilgiler'→'ler'→'bilg' ✓). Tek sesli ekleri kaldırmak türemiş
    // ailesini bölerdi ('kitabı' vs 'kitapta'); tutarlılık daha değerli.
    assert.strictEqual(S.stem('bilgiyi'), 'bilg', 'tampon-y + tek sesli ek (tutarlı aşırı soyma)');
    assert.strictEqual(S.stem('bilgiler'), 'bilg', 'aynı aile: çoğul da aynı köke iner');
    assert.strictEqual(S.stem('kitap'), 'kitap', 'kök soymaz');
    assert.strictEqual(S.stem('ev'), 'ev', 'MIN_STEM koruması');
    assert.strictEqual(S.stem('muz'), 'muz', 'MIN_STEM: -uz soyması reddedilir');
    // Bilinçli kapsam dışı (kaçırmak, yanlış birleştirmekten iyi — modül yorumu):
    assert.strictEqual(S.stem('film'), 'film', 'çıplak -im soyması yok (film ≠ fil)');
    assert.strictEqual(S.stem('kan'), 'kan', 'çıplak -n/-ın soyması yok');
});

test('rankSentences: merkez cümle (TextRank)alakasız cümleden öne çıkar', () => {
    const hub = 'Enerji güneş paneli verimlilik.';
    const text = [
        'Giriş cümlesi burada.',
        hub,
        'Güneş paneli verimlilik arttı.',
        'Enerji tüketimi azaldı panel ile.',
        'Verimlilik düşüşü enerji fiyatları.',
        'Maaş zammı açıklandı.',
    ].join(' ');
    const ranked = S.rankSentences(text);
    const byIndex = new Map(ranked.map((r) => [r.index, r.score]));
    const hubScore = byIndex.get(1);
    const unrelated = byIndex.get(5);
    assert.ok(hubScore > unrelated, `merkez cümle (${hubScore}) alakasızdan (${unrelated}) öne çıkmalı`);
    // Merkez cümle ilk iki içinde olmalı.
    const top2 = ranked.slice().sort((a, b) => b.score - a.score).slice(0, 2).map((r) => r.index);
    assert.ok(top2.includes(1), `merkez cümle ilk ikide olmalı: ${JSON.stringify(top2)}`);
});

test('summarize: MMR yinelenme elemesi — aynı cümlenin kopyaları seçilmez', () => {
    const s1 = 'Kitap okumak bilgi artırır ve düşünmeyi geliştirir.';
    const s2 = 'Kitap okumak bilgiyi artırır ve düşünmeyi geliştirir.'; //=near-duplicate
    const s3 = 'Yürüyüş yapmak sağlığı iyileştirir ve uykuyu düzenler.';
    const r = S.summarize([s1, s2, s3].join(' '), 2);
    assert.strictEqual(r.sentences.length, 2);
    assert.ok(r.sentences.includes(s3), 'alakasız asıl cümle seçilmeli');
    const dupCount = r.sentences.filter((s) => s === s1 || s === s2).length;
    assert.strictEqual(dupCount, 1, `duplicate çifti seçilmemeli: ${JSON.stringify(r.sentences)}`);
});

test('rankSentences: konum eğilimi — grafik sinyali yokken ilk cümle öne geçer', () => {
    const text = [
        'Kırmızı balon uçtu gökyüzünde.',
        'Mavi deniz dalgaları kıyıya vurdu.',
        'Yeşil ormanlarda kuşlar ötüşüyordu.',
        'Kahve fincanında buhar yükseliyordu.',
        'Saat yedinci çanları çaldı.',
        'Postane kapısı ansızın kapandı.',
    ].join(' ');
    const ranked = S.rankSentences(text);
    const first = ranked.find((r) => r.index === 0).score;
    const last = ranked.find((r) => r.index === 5).score;
    assert.ok(first > last, `ilk cümle konum eğilimiyle öne çıkmalı (${first} > ${last})`);
});

test('extractKeywords: stem gruplaması — baskın yüzey biçimi gösterilir', () => {
    const kws = S.extractKeywords('Kitap kitap kitap kitapta kitapları', 5);
    assert.ok(kws.includes('kitap'), `baskın yüzey 'kitap' olmalı: ${JSON.stringify(kws)}`);
    assert.strictEqual(kws[0], 'kitap');
});

test('answerQuestion: stem eşleşmesi — çekimli sorgu köke iner', () => {
    const text = 'Tarih boyunca kitaplar kütüphanelerde saklanır ve kopyalanır.';
    const r = S.answerQuestion(text, 'kitapların', 2);
    assert.ok(r.score > 0, `çekimli sorgu ('kitapların') stem ile eşleşmeli: ${JSON.stringify(r)}`);
});

test('summarize: deterministik — iki koşu birebir aynı', () => {
    const text = 'Birinci cümle önemli. İkinci cümle açıklayıcı. Üçüncü cümle örnek verir. ' +
        'Dördüncü cümle sonuç bildirir. Beşinci cümle tekrar eder önemli konuyu.';
    const a = S.summarize(text, 2);
    const b = S.summarize(text, 2);
    assert.deepStrictEqual(a, b);
});

test('summarize: sayfa ölçeği — 300 cümlede makul koşum + 3 cümle döner', () => {
    const parts = [];
    for (let i = 0; i < 300; i++) {
        parts.push(`Madde ${i} hakkında kısa açıklama cümlesi ${i % 7} numaralı kavramla ilişkili.`);
    }
    const text = parts.join(' ');
    const r = S.summarize(text, 3);
    assert.strictEqual(r.sentences.length, 3);
    assert.ok(r.summary.length > 0);
});
