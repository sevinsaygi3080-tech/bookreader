// SharedDictionary: kelime çıkarma, geçerlilik, sözlük URL'si (TDK/Wiktionary)
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const D = require('../src/shared/dictionary.js');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/index.html'), 'utf8');
const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/script.js'), 'utf8');
const POPUP = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/dictionary-popup.js'), 'utf8');
const STYLE = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/style.css'), 'utf8');

test('dictionary: extractWord tek kelime çıkarır, noktalama temizler', () => {
    assert.strictEqual(D.extractWord('merhaba'), 'merhaba');
    assert.strictEqual(D.extractWord('"merhaba,"'), 'merhaba');
    assert.strictEqual(D.extractWord('merhaba dünya'), 'merhaba', 'çok kelimeden ilkini alır');
    assert.strictEqual(D.extractWord('  (test)  '), 'test');
    assert.strictEqual(D.extractWord(''), '');
    assert.strictEqual(D.extractWord('   '), '');
    assert.strictEqual(D.extractWord('...'), '');
});

test('dictionary: isValidWord sınırları', () => {
    assert.ok(D.isValidWord('kitap'));
    assert.ok(!D.isValidWord(''));
    assert.ok(!D.isValidWord('123'), 'sadece rakam geçersiz');
    assert.ok(!D.isValidWord('x'.repeat(61)), '60+ karakter geçersiz');
    assert.ok(D.isValidWord('x'.repeat(60)));
});

test('dictionary: dictionaryUrl tr -> TDK, en -> Wiktionary', () => {
    const tr = D.dictionaryUrl('kitap', 'tr');
    assert.ok(tr.startsWith('https://sozluk.gov.tr/kelime/'), `TDK URL: ${tr}`);
    assert.ok(tr.includes(encodeURIComponent('kitap')));

    const en = D.dictionaryUrl('book', 'en');
    assert.ok(en.startsWith('https://en.wiktionary.org/wiki/'), `Wiktionary URL: ${en}`);

    // Türkçe karakter kodlaması doğru
    const trChar = D.dictionaryUrl('şeker', 'tr');
    assert.ok(trChar.includes(encodeURIComponent('şeker')));

    // geçersiz kelime null
    assert.strictEqual(D.dictionaryUrl('', 'tr'), null);
    assert.strictEqual(D.dictionaryUrl('123', 'tr'), null);
});

test('dictionary: lookup seçim + dilden sorgu nesnesi', () => {
    const r = D.lookup('"merhaba," dünya', 'tr');
    assert.strictEqual(r.word, 'merhaba');
    assert.ok(r.valid);
    assert.ok(r.url.includes('sozluk.gov.tr'));

    const r2 = D.lookup('hello world', 'en');
    assert.strictEqual(r2.word, 'hello');
    assert.ok(r2.url.includes('wiktionary.org'));

    const r3 = D.lookup('', 'tr');
    assert.strictEqual(r3.valid, false);
    assert.strictEqual(r3.url, null);
});

test('dictionary: çeviri sözlüğü Tureng URL’leri (TR→EN / EN→TR)', () => {
    assert.strictEqual(D.translationUrl('kitap', 'tr', 'en'),
        'https://tureng.com/tr/turkce-ingilizce/kitap');
    assert.strictEqual(D.translationUrl('book', 'en', 'tr'),
        'https://tureng.com/en/english-turkish/book');
    assert.ok(D.translationUrl('şeker', 'tr', 'en').includes(encodeURIComponent('şeker')));
    assert.strictEqual(D.translationUrl('', 'tr', 'en'), null);
    assert.strictEqual(D.translationUrl('123', 'tr', 'en'), null);

    const r = D.translationLookup('"kitap," raf', 'tr', 'en');
    assert.strictEqual(r.word, 'kitap');
    assert.ok(r.valid && r.url.includes('tureng.com/tr/turkce-ingilizce/'));
    assert.strictEqual(D.translationLookup('', 'tr', 'en').url, null);
});

test('dictionary: web çeviri URL’si diğer dil çiftleri için (Google Translate)', () => {
    // Almanca kitap, Türkçe arayüz → Google Translate DE→TR
    const deTr = D.translationUrl('buch', 'de', 'tr');
    assert.ok(deTr.startsWith('https://translate.google.com/'));
    assert.ok(deTr.includes('sl=de'));
    assert.ok(deTr.includes('tl=tr'));
    assert.ok(deTr.includes(encodeURIComponent('buch')));

    // Fransızca kitap, İngilizce arayüz → Google Translate FR→EN
    const frEn = D.translationUrl('livre', 'fr', 'en');
    assert.ok(frEn.startsWith('https://translate.google.com/'));
    assert.ok(frEn.includes('sl=fr'));
    assert.ok(frEn.includes('tl=en'));

    // Kaynak dil bilinmiyorsa auto kullanılır
    const auto = D.translationUrl('hola', null, 'tr');
    assert.ok(auto.includes('sl=auto'));

    // Geçersiz kelime null
    assert.strictEqual(D.translationUrl('', 'de', 'tr'), null);
    assert.strictEqual(D.translationUrl('123', 'de', 'tr'), null);

    const r = D.translationLookup('"buch," tisch', 'de', 'tr');
    assert.strictEqual(r.word, 'buch');
    assert.ok(r.valid && r.url.startsWith('https://translate.google.com/'));
    assert.strictEqual(D.translationLookup('', 'de', 'tr').url, null);
});

test('dictionary: izin listesi üretilen sözlük URL’lerini kabul eder', () => {
    assert.ok(D.isAllowedDictionaryUrl(D.dictionaryUrl('kitap', 'tr')));
    assert.ok(D.isAllowedDictionaryUrl(D.dictionaryUrl('book', 'en')));
    assert.ok(D.isAllowedDictionaryUrl(D.translationUrl('kitap', 'tr', 'en')));
    assert.ok(D.isAllowedDictionaryUrl(D.translationUrl('book', 'en', 'tr')));
    assert.ok(D.isAllowedDictionaryUrl('https://www.tureng.com/tr/turkce-ingilizce/kitap'), 'alt alan kabul edilmeli');
    assert.ok(D.isAllowedDictionaryUrl(D.lookup('merhaba dünya', 'tr').url));
    assert.ok(D.isAllowedDictionaryUrl('https://www.sozluk.gov.tr/?kelime=x'), 'alt alan kabul edilmeli');
    assert.ok(D.isAllowedDictionaryUrl('https://tr.wiktionary.org/wiki/kitap'), 'diğer dil alt alanı kabul edilmeli');
});

test('dictionary: izin listesi http, yabancı ve sahte kökleri reddeder', () => {
    const rejected = [
        'http://sozluk.gov.tr/?kelime=x',
        'https://example.com/kitap',
        'https://evilsozluk.gov.tr/kitap',
        'https://sozluk.gov.tr.evil.example/kitap',
        'https://tureng.com.evil.example/kitap',
        'http://tureng.com/tr/turkce-ingilizce/kitap',
        'https://sozluk.gov.tr@evil.example/kitap',
        'https://user:pass@sozluk.gov.tr/kitap',
        'javascript:alert(1)',
        'data:text/html,<b>x</b>',
        'file:///etc/passwd',
        'notaurl',
        '',
    ];
    for (const url of rejected) {
        assert.ok(!D.isAllowedDictionaryUrl(url), `reddedilmeli: ${url}`);
    }
    assert.ok(!D.isAllowedDictionaryUrl(null));
    assert.ok(!D.isAllowedDictionaryUrl(undefined));
});

test("dictionary: kablo — script etiketi, popup HTML, dblclick bağlama tanımlı", () => {
    assert.ok(HTML.includes('../shared/dictionary.js'), 'index.html script etiketi yok');
    assert.ok(HTML.includes('dictionary-lookup-btn'), 'popup lookup düğmesi yok');
    assert.ok(HTML.includes('dictionary-translate-btn'), 'popup çeviri düğmesi yok');
    assert.ok(HTML.includes('dictionary-word'), 'popup kelime alanı yok');
    assert.ok(POPUP.includes('setupDictionaryPopup'), 'popup kurulum fonksiyonu yok');
    assert.ok(POPUP.includes("addEventListener('dblclick'"), 'dblclick handler yok');
    assert.ok(POPUP.includes('SharedDictionary.lookup'), 'lookup çağrısı yok');
    assert.ok(POPUP.includes('SharedDictionary.translationLookup'), 'çeviri lookup çağrısı yok');
    assert.ok(fs.readFileSync(path.join(__dirname, '..', 'src/renderer/epub-viewer.js'), 'utf8').includes("window.setupDictionaryPopup?.(contents.document"), 'EPUB iframe bağlama yok');
    assert.ok(POPUP.includes("diagAction('dictionary-lookup'"), 'log kaydı yok');
    assert.ok(STYLE.includes('.dictionary-word'), 'popup CSS yok');
});
