// Metin özetleme ve anahtar kelime çıkarma (yerel, offline).
// Bulut API anahtarı gerektirmez; SAF mantık: DOM yok, test edilebilir.
//
// Motor (2027-01, "Karar Alanının Dönüşümü" yöntemi turundan sonra):
// frekans-ortalaması puanlamadan GÖZETİMSIZ GRAF özetlemesine geçildi —
// TextRank/LexRank deseni: cümle-cümle benzerlik grafiği belgenin KENDİ
// istatistiklerinden kurulur ("belgeden öğrenme"nın gradient'siz hâli),
// konum eğilimi (tez cümleleri) + MMR yinelenme elemesi ile birleşir.
// Neden gradient-eitimli model değil: bkz. CHANGELOG + sohbet değerlendirmesi
// (cihaz-içi eğitim/korpus-ğırlıklı öğrenme: sinyal yok; hazır mikro model:
// Türkçe kalite/paket maliyeti). Extractive sınırlar: orijinal cümleler
// seçilir, yeniden ifade üretilmez.
//
// Türkçe: hafif ek ayrıştırma (stem) YALNIZ eşleştirme katmanında kullanılır
// (benzerlik, anahtar kelime, soru-cevap); çıktı daima yüzey biçimindedir.
// Adaylık: ad çekim ekleri (çoğul/hâl/iyelik) + güvenli türetmeler
// (-lık/-sız); fiil çekimi ve edatlar kapsam dışı (sözlük gerektirir).
// Ödünş: ek-sonu ödünç sözcükler ('madde' → 'mad') aşırı birleşebilir —
// tutarlı deterministik ayrıştırma, eşleştirmede kaçırmadan çok yanlış
// birleştirmeye yol açar; kabul edildi (mikro ölçek).
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const api = factory();
    if (node) module.exports = api;
    if (root) root.SharedTextSummary = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const STOP_WORDS = new Set([
        // English (function words)
        'a','an','and','are','as','at','be','by','for','from','has','he','in','is','it','its','of','on','or','that','the','to','was','were','will','with',
        'the','a','an','is','are','was','were','be','been','being','have','has','had','do','does','did','will','would','could','should','may','might',
        'in','on','at','to','for','of','with','by','from','as','into','through','during','before','after','above','below','between','under','again',
        'further','then','once','here','there','when','where','why','how','all','each','few','more','most','other','some','such','no','nor','not','only',
        'own','same','so','than','too','very','s','t','can','just','don','should','now',
        'like','way','well','even','get','make','many','much','lot','really','thing','things','something','anything','nothing','ever','never','always','often','sometimes','maybe','probably','actually',
        // Türkçe (edat/bağlaç/sözcükçüler — Set mükerrerleri eler)
        'bir','bu','şu','o','ve','veya','da','de','ile','için','çok','az','var','yok','mı','mu','mü','mıdır','midir',
        'ama','fakat','ancak','çünkü','ise','sadece','yalnız','hem','ne','neden','nasıl','hangi','şey','herşey','hiç',
        'kadar','göre','dolayı','üzere','iken','olarak','diye','gibi','oldu','olan',
    ]);

    // ---------- Cümle bölme ----------
    // İyileştirmeler (2027-01): kesme noktaları/üç nokta (yalnız cümle başlangıcı
    // koşuluyla), ondalık sayılar, yaygın kısaltmalar, tek harfli baş harfler,
    // ardışık noktalama ('?!'), tırnakla başlayan cümleler. Noktalama cümlede
    // korunur (mevcut sözleşme).
    const ABBREV = new Set([
        'dr','prof','doc','doç','yrd','sd','age','vb','vs','yy','no','bkz','çev','haz','örn','ör','artk','krş','yak','ms','mÖ','iÖ','bf','cnr','sf','hz','emir','fy',
    ]);

    function splitSentences(text) {
        if (!text || typeof text !== 'string') return [];
        const t = String(text).replace(/\s+/g, ' ').trim();
        if (!t) return [];
        const out = [];
        let cur = '';
        for (let i = 0; i < t.length; i++) {
            const ch = t[i];
            cur += ch;
            if (ch !== '.' && ch !== '!' && ch !== '?' && ch !== '…') continue;
            // Ardışık noktalama ('?!', '...', '!?') tek bitiş sayılır.
            let j = i;
            while (j + 1 < t.length && '.!?…'.includes(t[j + 1])) cur += t[++j];
            i = j;
            const rest = t.slice(i + 1);
            const restTrimmed = rest.trim();
            if (!restTrimmed) break; // metin sonu: son cümleyi döngü dışı push verir (çift push olmasın)
            const m = rest.match(/^(\s*)(.*)/s);
            const nextChar = m[2][0] || '';
            // Cümle başlangıcı koşulu: büyük harf (tr), tırnak veya parantez.
            const isUpper = nextChar !== '' && nextChar === nextChar.toLocaleUpperCase('tr');
            const isQuote = nextChar === '"' || nextChar === '“' || nextChar === '‘' || nextChar === '(';
            if (!(isUpper || isQuote)) continue; // küçük harf/boşlukla devam: cümle sürer
            // Kısaltma/ondalık koruması: bitiş işaretleri ve boşluklar soyulmuş
            // gövde üzerinden (cur hâl bitiş işaretini içeriyor — 'Fiyat 3.'
            // gövdesi 'Fiyat 3' olmalı, yoksa ondalık denetimi kaçırır).
            const before = cur.replace(/[\s.!?…]+$/, '');
            const lastWord = (before.match(/([\p{L}]+)$/u) || [''])[0].toLocaleLowerCase('tr');
            if (ABBREV.has(lastWord)) continue;
            if (lastWord.length === 1) continue; // baş harfi ('A. Yılmaz')
            // Ondalık koruması: '3.14' bölünmez.
            if (ch === '.' && /\d$/.test(before) && /^\d/.test(restTrimmed)) continue;
            out.push(cur.trim());
            cur = '';
        }
        if (cur.trim()) out.push(cur.trim());
        return out.filter((s) => s.length > 0);
    }

    // ---------- Tokenizasyon (yüzey biçimi — sözleşme: stemLENMEZ) ----------
    function tokenize(text) {
        return String(text || '')
            .toLowerCase()
            .replace(/[^\p{L}\p{N}\s]/gu, ' ')
            .split(/\s+/)
            .filter((w) => w.length > 0 && !STOP_WORDS.has(w));
    }

    function wordFrequencies(words) {
        const freq = {};
        for (const w of words) freq[w] = (freq[w] || 0) + 1;
        return freq;
    }

    // ---------- Türkçe hafif kök ayrıştırma (YALNIZ eşleştirme katmanı) ----------
    // Ekler uzunluğa göre sıralı; yinelemeli (katmanlı) soyma. Sesli-bitişli
    // gövdede ek başındaki -y- TAMPONU da soyma ('bilgiyi'→'bilgi',
    // 'babayı'→'baba'); kısa kalırsa ('ayı', 'oyu') reddedilir.
    const MIN_STEM = 2;
    // Kapsam: çoğul/hâl/3.tekil-çoğul iyelik + iyelik|hâl uzun birleşikleri +
    // güvenli türetmeler (-lık/-sız). BİLİNÇLİ DIŞARI:
    // (1) çıplak 1./2.tekil iyelik ('ım/im', 'ın/in') — 'film'→'fil' gibi
    //     kök-kelime tehlikesi; kaçırmak, yanlış birleştirmekten iyidir.
    // (2) ÜNSÜZ YUMUŞAMASI (p→b: kitap→kitabı/kitabında/kitabımız) — kural
    //     tabanlı soyucu tersine çeviremez; yumuşamış formlar 'kitabi*'
    //     familyasında KENDİ İÇLERİNDE tutarlı eşleşir ('kitabı'='kitabında'
    //     → 'kitab'), yumuşamamış ('kitapta'→'kitap') ailesinden ise kaçar.
    //     Sözlük gerektirir; mikro ölçek kabul etti.
    const SUFFIXES = [
        'larının', 'lerinin',
        'ların', 'lerin',
        'ları', 'leri',
        'lar', 'ler',
        'ının', 'inin', 'unun', 'ünün',
        'ında', 'inde', 'unda', 'ünde',
        'ından', 'inden', 'undan', 'ünden',
        'ına', 'ine', 'una', 'üne',
        'ımız', 'imiz', 'umuz', 'ümüz',
        'ınız', 'iniz', 'unuz', 'ünüz',
        'sı', 'si', 'su', 'sü',
        'dan', 'den', 'tan', 'ten',
        'da', 'de', 'ta', 'te',
        'lık', 'lik', 'luk', 'lük',
        'sız', 'siz', 'uz', 'üz',
        'ı', 'i', 'u', 'ü',
    ];

    function stem(word) {
        let w = String(word || '');
        let changed = true;
        while (changed && w.length > MIN_STEM) {
            changed = false;
            for (const suf of SUFFIXES) {
                if (w.length - suf.length < MIN_STEM) continue;
                if (!w.endsWith(suf)) continue;
                // Tampon-y: sesli-bitişli gövde + sesli-ek başı arada -y- tamponu
                // ('bilgi'+'yi' → 'bilgiyi'). Tek sesli ek 'y' tamponundan önce
                // geliyorsa TAMPOUN DA soyma (iki karakter birlikte):
                // 'bilgiyi'→'bilgi' ✓; kısa kalırsa ('ayı', 'oyu') reddedilir.
                if (suf.length === 1 && w[w.length - 2] === 'y') {
                    if (w.length - 2 < MIN_STEM) continue;
                    w = w.slice(0, w.length - 2);
                    changed = true;
                    break;
                }
                w = w.slice(0, w.length - suf.length);
                changed = true;
                break; // uzun ek önce: listede sıralı
            }
        }
        return w;
    }

    // Cümle için eşleştirme kümesi: tokenlar → stem (tekrarlar tekleşir).
    function stemmedSet(sentence) {
        const set = new Set();
        for (const w of tokenize(sentence)) set.add(stem(w));
        return set;
    }

    function jaccard(a, b) {
        if (!a.size || !b.size) return 0;
        let inter = 0;
        const [small, large] = a.size <= b.size ? [a, b] : [b, a];
        for (const w of small) if (large.has(w)) inter++;
        return inter / (a.size + b.size - inter);
    }

    // ---------- TextRank: belgenin kendi grafiğinden merkezilik ----------
    // Benzerlik = örtüşme katsayısı (shared / min(|Si|,|Sj|)); yüksek df'li
    // (> n/2) sözcükler ayrıştırmadığı için atlanır (gürültü bandı).
    // Güç iterasyonu: d=0.85, ≤20 tur, erken çıkış 1e-5 — deterministik.
    const DAMPING = 0.85;
    const MAX_ITER = 20;

    function textRank(sets) {
        const n = sets.length;
        if (n === 0) return [];
        if (n === 1) return [1];
        const sizes = sets.map((s) => s.size);
        // Ters indeks: sözcük → cümle listeleri.
        const postings = new Map();
        sets.forEach((set, i) => {
            for (const w of set) {
                let list = postings.get(w);
                if (!list) { list = []; postings.set(w, list); }
                list.push(i);
            }
        });
        const dfCap = Math.max(8, Math.ceil(n / 2));
        const shared = new Float64Array(n * n);
        for (const list of postings.values()) {
            if (list.length > dfCap) continue; // ayırt edici değil
            for (let a = 0; a < list.length; a++) {
                for (let b = a + 1; b < list.length; b++) {
                    const i = list[a]; const j = list[b];
                    shared[i * n + j] += 1;
                    shared[j * n + i] += 1;
                }
            }
        }
        // Örtüşme katsayısı matrisi + dış toplam.
        const sim = new Float64Array(n * n);
        const outSum = new Float64Array(n);
        for (let i = 0; i < n; i++) {
            for (let j = 0; j < n; j++) {
                if (i === j || !sizes[i] || !sizes[j]) continue;
                const s = shared[i * n + j] / Math.min(sizes[i], sizes[j]);
                if (s > 0) { sim[i * n + j] = s; outSum[i] += s; }
            }
        }
        let scores = new Float64Array(n).fill(1 / n);
        const next = new Float64Array(n);
        for (let iter = 0; iter < MAX_ITER; iter++) {
            let delta = 0;
            for (let i = 0; i < n; i++) {
                let acc = 0;
                for (let j = 0; j < n; j++) {
                    const s = sim[i * n + j];
                    if (s > 0) acc += (s / outSum[j]) * scores[j];
                }
                next[i] = (1 - DAMPING) / n + DAMPING * acc;
                delta = Math.max(delta, Math.abs(next[i] - scores[i]));
            }
            scores = next.slice();
            if (delta < 1e-5) break;
        }
        return Array.from(scores);
    }

    // ---------- Sıralama: TextRank + konum eğilimi + uzunluk cezası ----------
    // Konum: 1/(1+0.5i) — ilk cümleler tez eğilimi taşır (klasik lead bias).
    // Karışım 0.7 grafik + 0.3 konum; <3 sözcüklü cümle ×0.5 (mevcut davranış).
    function rankSentences(text) {
        const sentences = splitSentences(text);
        if (!sentences.length) return [];
        if (sentences.length === 1) return [{ index: 0, sentence: sentences[0], score: 1 }];
        const sets = sentences.map(stemmedSet);
        const tr = textRank(sets);
        const maxTr = Math.max(...tr) || 1;
        const ranked = sentences.map((sentence, i) => {
            const pos = 1 / (1 + 0.5 * i);
            let score = 0.7 * (tr[i] / maxTr) + 0.3 * pos;
            const wordCount = tokenize(sentence).length;
            if (wordCount < 3) score *= 0.5;
            return { index: i, sentence, score };
        });
        return ranked;
    }

    // ---------- Özet: MMR yinelenme elemesi ile seç ----------
    // İki katman: (1) SERT KAPI — seçilmişlerle Jaccard > DUP_GATE olan
    // adaylar (neredeyse birebir duplicate) normal akışta elenir; yalnız
    // havuzda başka aday kalmazsa son çare olarak kullanılır. (2) YUMUŞAK
    // CEZA — orta benzerlikte normScore * (1 - 0.7 * maxRedundancy).
    // Frekans özetinin klasik tuzağı (aynı cümlenin 3 kopyası) böylece biter.
    const DUP_GATE = 0.75;
    function summarize(text, sentenceCount = 3) {
        if (!text || typeof text !== 'string') return { summary: '', sentences: [], keywords: [] };
        const sentences = splitSentences(text);
        if (sentences.length <= sentenceCount) return { summary: text, sentences, keywords: extractKeywords(text) };

        const ranked = rankSentences(text);
        const maxScore = Math.max(...ranked.map((r) => r.score)) || 1;
        const sets = sentences.map(stemmedSet);
        const pool = ranked.slice();
        const selected = [];
        while (selected.length < sentenceCount && pool.length) {
            let bestAt = -1;
            let bestVal = -Infinity;
            let fallbackAt = -1;
            let fallbackVal = -Infinity;
            for (let i = 0; i < pool.length; i++) {
                const cand = pool[i];
                const norm = cand.score / maxScore;
                let maxRed = 0;
                for (const sel of selected) maxRed = Math.max(maxRed, jaccard(sets[cand.index], sets[sel.index]));
                const val = norm * (1 - 0.7 * maxRed);
                if (maxRed > DUP_GATE) {
                    if (val > fallbackVal) { fallbackVal = val; fallbackAt = i; } // sert kapı: son çare
                } else if (val > bestVal) { bestVal = val; bestAt = i; }
            }
            const pickAt = bestAt >= 0 ? bestAt : fallbackAt;
            selected.push(pool[pickAt]);
            pool.splice(pickAt, 1);
        }
        selected.sort((a, b) => a.index - b.index);
        const summary = selected.map((t) => t.sentence).join(' ');
        return { summary, sentences: selected.map((t) => t.sentence), keywords: extractKeywords(text) };
    }

    // ---------- Anahtar kelime: stem gruplama, yüzey biçimi gösterim ----------
    // Stem'e göre frekans; gösterim = o stem'in en sık yüzey biçimi (metnin
    // kendi yazımı — 'kitapları' dominant'sa o, değilse 'kitap').
    function extractKeywords(text, maxKeywords = 8) {
        if (!text || typeof text !== 'string') return [];
        const words = tokenize(text);
        const byStem = new Map(); // stem → { count, surfaces: Map<word, count> }
        for (const w of words) {
            const s = stem(w);
            let entry = byStem.get(s);
            if (!entry) { entry = { count: 0, surfaces: new Map() }; byStem.set(s, entry); }
            entry.count++;
            entry.surfaces.set(w, (entry.surfaces.get(w) || 0) + 1);
        }
        const scored = [...byStem.entries()]
            .map(([s, e]) => {
                let best = s; let bestCount = -1;
                for (const [word, c] of e.surfaces) if (c > bestCount) { bestCount = c; best = word; }
                return { word: best, score: e.count };
            })
            .sort((a, b) => b.score - a.score || a.word.localeCompare(b.word, 'tr'));
        return scored.slice(0, maxKeywords).map((s) => s.word);
    }

    // ---------- Soru-cevap: stem eşleşmeli örtüşme ----------
    function answerQuestion(text, question, maxAnswers = 3) {
        if (!text || typeof text !== 'string' || !question) return { answer: '', sentences: [], score: 0 };
        const sentences = splitSentences(text);
        const qStems = new Set(tokenize(question).map(stem));
        if (qStems.size === 0) return { answer: '', sentences: [], score: 0 };

        const scored = sentences.map((s, i) => {
            const sStems = stemmedSet(s);
            let matchCount = 0;
            for (const qw of qStems) if (sStems.has(qw)) matchCount++;
            return { index: i, sentence: s, score: matchCount / qStems.size };
        })
            .filter((s) => s.score > 0)
            .sort((a, b) => b.score - a.score || a.index - b.index)
            .slice(0, maxAnswers)
            .sort((a, b) => a.index - b.index);

        const answer = scored.map((s) => s.sentence).join(' ');
        const avgScore = scored.length > 0
            ? scored.reduce((sum, s) => sum + s.score, 0) / scored.length
            : 0;
        return { answer, sentences: scored.map((s) => s.sentence), score: avgScore };
    }

    // Özet kalitesi: cümle sayısı / kelime oranı
    function compressionRatio(summary, original) {
        const origWords = tokenize(original).length;
        const sumWords = tokenize(summary).length;
        if (origWords === 0) return 0;
        return Math.round((sumWords / origWords) * 100);
    }

    return {
        splitSentences,
        tokenize,
        wordFrequencies,
        stem,
        rankSentences,
        summarize,
        extractKeywords,
        answerQuestion,
        compressionRatio,
        STOP_WORDS,
    };
});