// SharedTtsSync: TTS senkronlu vurgulama — saf eşleştirme mantığı + kablo testleri
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const T = require('../src/shared/tts-sync.js');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/index.html'), 'utf8');
const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/script.js'), 'utf8');
const EPUBVIEWER = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/epub-viewer.js'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/app.js'), 'utf8');
const PDFVIEWER = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/pdf-viewer.js'), 'utf8');
const STYLE = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/style.css'), 'utf8');

test('tts-sync: normalizeMatch boşlukları kollapsa eder ve küçük harfe çevirir', () => {
    assert.strictEqual(T.normalizeMatch('  Merhaba   Dünya '), 'merhaba dünya');
    assert.strictEqual(T.normalizeMatch('Satır\n\t sonu'), 'satır sonu');
    assert.strictEqual(T.normalizeMatch('Şeker, Çay!'), 'şeker, çay!');
    assert.strictEqual(T.normalizeMatch(''), '');
    assert.strictEqual(T.normalizeMatch(null), '');
    // tire varyantları normalize edilir
    assert.strictEqual(T.normalizeMatch('well‑known'), 'well-known');
});

test('tts-sync: needleCandidates tam metin + kısa önekler üretir', () => {
    const c = T.needleCandidates('Bir iki üç dört beş altı yedi sekiz dokuz on');
    assert.strictEqual(c[0], 'bir iki üç dört beş altı yedi sekiz dokuz on');
    assert.ok(c.includes('bir iki üç dört beş altı yedi sekiz')); // ilk 8 kelime
    assert.ok(c.includes('bir iki')); // en kısa önek
    // kısa chunk: yalnızca tam metin
    const short = T.needleCandidates('merhaba dünya');
    assert.deepStrictEqual(short, ['merhaba dünya']);
    assert.deepStrictEqual(T.needleCandidates(''), []);
});

test('tts-sync: findInNormalized chunk\'ı sayfa metninde bulur (biçim farklarına duyarsız)', () => {
    const page = 'Başlık. Birinci cümle burada. İkinci cümle follows. Son cümle.';
    const r = T.findInNormalized(page, 'İkinci cümle follows');
    assert.ok(r && r.start >= 0, 'chunk bulunmalı');
    assert.ok(r.end > r.start);
    // Sayfa metni satır sonlarıyla ayrılmış olsa bile eşleşir
    const page2 = 'Başlık.\nBirinci cümle\nburada.\nİkinci   cümle follows.';
    const r2 = T.findInNormalized(page2, 'İkinci cümle follows.');
    assert.ok(r2 && r2.start >= 0, 'boşluk farkına duyarsız olmalı');
    // sayfada yoksa -1
    assert.strictEqual(T.findInNormalized(page, 'olmayan bir metin parçası'), -1);
    // uzun chunk'ın tamamı yoksa kısa öneği dener
    const page3 = 'Alpha beta gamma delta epsilon zeta eta theta.';
    const longChunk = 'epsilon zeta eta theta iota kappa lambda mu (sayfada yok)';
    const r3 = T.findInNormalized(page3, longChunk);
    assert.ok(r3 && r3.start >= 0, 'kısa önekle eşleşmeli');
});

test('tts-sync: styleText CSP uyumlu sınıf CSS\'i üretir', () => {
    const css = T.styleText();
    assert.ok(css.includes(`.${T.HIGHLIGHT_CLASS}`), 'sinif adi CSS icinde olmali');
    assert.ok(css.includes('background'), 'arka plan tanımlı');
    assert.ok(!css.includes('<script'), 'script yok');
    assert.strictEqual(T.HIGHLIGHT_CLASS, 'tts-sync-highlight');
    assert.strictEqual(T.STYLE_ID, 'tts-sync-style');
});

test("tts-sync: kablo — script etiketi, onstart EPUB dalı, temizleme, stil enjeksiyonu tanımlı", () => {
    assert.ok(HTML.includes('../shared/tts-sync.js'), 'index.html script etiketi yok');
    // TTS onstart: PDF + EPUB her ikisi de vurgulanır
    assert.ok(APP.includes("this.#highlightEpubSpoken(chunk)"), 'EPUB onstart vurgusu yok');
    assert.ok(APP.includes("highlightSpokenText?.(chunk)"), 'PDF onstart vurgusu yok');
    // EPUB yardımcı metotları
    assert.ok(APP.includes('#highlightEpubSpoken(chunk)'), 'highlightEpubSpoken yok');
    assert.ok(APP.includes('#clearEpubSpoken()'), 'clearEpubSpoken yok');
    assert.ok(APP.includes('SharedTtsSync.highlightInDocument(doc, chunk)'), 'highlightInDocument çağrısı yok');
    assert.ok(APP.includes('SharedTtsSync.ensureStyle(doc)'), 'ensureStyle çağrısı yok');
    assert.ok(APP.includes('SharedTtsSync.clearHighlights(doc)'), 'clearHighlights çağrısı yok');
    // stopTts EPUB vurgusunu da temizler
    assert.ok(APP.includes("this.#clearEpubSpoken(); // EPUB TTS vurgularını temizle"), 'stopTts temizliği yok');
    // sayfa değişiminde stil tekrar enjekte edilir (content hook)
    assert.ok(EPUBVIEWER.includes('SharedTtsSync.ensureStyle(contents.document)'), 'content hook stil enjeksiyonu yok');
    // ana stil dosyasında da sınıf var
    assert.ok(STYLE.includes('.tts-sync-highlight'), 'style.css sınıfı yok');
    // log kaydı
    assert.ok(APP.includes("diagAction('tts-sync-highlight'"), 'log kaydı yok');
    // CSP: satır içi script yok, style-src-elem unsafe-inline kapalı değil
    assert.ok(HTML.includes("style-src-elem 'self' app: 'unsafe-inline'"), 'CSP style-src-elem değişmiş!');
});
