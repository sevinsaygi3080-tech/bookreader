// Sözlük bağlantısı: seçili kelime için TDK (Türkçe) veya Wiktionary (İngilizce) URL'si üretir.
// Dış tarayıcıda açılır (openExternalSafe) — CSP connect-src'i gevşetmez.
// Saf mantık: test edilebilir, DOM yok.
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const api = factory();
    if (node) module.exports = api;
    if (root) root.SharedDictionary = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // Seçim metninden tek kelime çıkarır (boşluk/noktalama temizler).
    function extractWord(selectionText) {
        const raw = String(selectionText || '').trim();
        if (!raw) return '';
        // Birden fazla kelime seçildiyse ilk kelimeyi al (sözlük tek kelime arar)
        const first = raw.split(/\s+/)[0];
        // Baştaki/sondaki noktalama işaretlerini temizle
        return first.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    }

    // Kelime geçerli mi (en az 1 harf, en fazla 60 karakter)
    function isValidWord(word) {
        if (!word) return false;
        if (word.length > 60) return false;
        return /[\p{L}]/u.test(word);
    }

    // Sözlük URL'si üretir. lang: 'tr' -> TDK, 'en' -> Wiktionary.
    function dictionaryUrl(word, lang) {
        const w = String(word || '');
        if (!isValidWord(w)) return null;
        if (String(lang).toLowerCase() === 'en') {
            return `https://en.wiktionary.org/wiki/${encodeURIComponent(w)}`;
        }
        // TDK SPA'sı /kelime/<kelime> yolunu kullanır; ?kelime=... eski biçimi
        // sayfa içi replace ile yönlendirip bazı ortamlarda boş sayfaya düşebiliyor.
        return `https://sozluk.gov.tr/kelime/${encodeURIComponent(w)}`;
    }

    // Sözlük penceresi izin listesi: yalnızca üretilen kökler (TDK/Wiktionary)
    // ve yalnızca https. Alt alan adları kök üzerinden kabul edilir; kimlik
    // bilgisi taşıyan veya köke benzer sahte adresler reddedilir.
    const DICTIONARY_ROOT_HOSTS = ['sozluk.gov.tr', 'wiktionary.org', 'tureng.com'];

    function isAllowedDictionaryUrl(url) {
        try {
            const parsed = new URL(url);
            if (parsed.protocol !== 'https:') return false;
            if (parsed.username || parsed.password) return false;
            const host = parsed.hostname.toLowerCase();
            return DICTIONARY_ROOT_HOSTS.some((root) => host === root || host.endsWith('.' + root));
        } catch {
            return false;
        }
    }

    // Çeviri sözlüğü (Tureng): Türkçe arayüzde TR→EN, İngilizce arayüzde EN→TR.
    function translationUrl(word, lang) {
        const w = String(word || '');
        if (!isValidWord(w)) return null;
        return String(lang).toLowerCase() === 'en'
            ? `https://tureng.com/en/english-turkish/${encodeURIComponent(w)}`
            : `https://tureng.com/tr/turkce-ingilizce/${encodeURIComponent(w)}`;
    }

    // Seçim + dilden hazır sorgu nesnesi: { word, url, valid }
    function lookup(selectionText, lang) {
        const word = extractWord(selectionText);
        const valid = isValidWord(word);
        return { word, url: valid ? dictionaryUrl(word, lang) : null, valid };
    }

    function translationLookup(selectionText, lang) {
        const word = extractWord(selectionText);
        const valid = isValidWord(word);
        return { word, url: valid ? translationUrl(word, lang) : null, valid };
    }

    return { extractWord, isValidWord, dictionaryUrl, translationUrl, lookup, translationLookup, isAllowedDictionaryUrl };
});
