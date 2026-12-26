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

    // Metinden dil tahmini: 'tr', 'en' veya emin değilse null.
    function detectLanguage(text) {
        const sample = String(text || '').slice(0, 4000);
        const words = sample.toLowerCase().match(/\p{L}+/gu) || [];
        const count = (list) => words.filter((w) => list.includes(w)).length;
        const tr = count(['ve', 'bir', 'bu', 'için', 'ile', 'olarak', 'daha', 'çok', 'gibi', 'değil'])
            + words.filter((w) => /[ğış]/.test(w)).length;
        const en = count(['the', 'and', 'of', 'to', 'is', 'that', 'with', 'for', 'was', 'are']);
        if (tr === en) return null;
        return tr > en ? 'tr' : 'en';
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

    // Sözlük penceresi izin listesi: yalnızca üretilen kökler (TDK/Wiktionary, Tureng)
    // ve web çeviri hizmetleri (Google Translate, Deepl). Yalnızca https.
    // Alt alan adları kök üzerinden kabul edilir; kimlik bilgisi taşıyan veya
    // köke benzer sahte adresler reddedilir.
    const DICTIONARY_ROOT_HOSTS = [
        'sozluk.gov.tr',
        'wiktionary.org',
        'tureng.com',
        'translate.google.com',
    ];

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

    // Çeviri sözlüğü: sourceLang → targetLang yönünde çeviri.
    // TR↔EN için Tureng (kapsamlı çift yönlü sözlük), diğer diller için
    // web çeviri hizmeti (Google Translate) URL'si üretir.
    // sourceLang: belgenin dili (kaynak), targetLang: UI dili (hedef).
    function translationUrl(word, sourceLang, targetLang) {
        const w = String(word || '');
        if (!isValidWord(w)) return null;

        const source = String(sourceLang || '').toLowerCase();
        const target = String(targetLang || 'tr').toLowerCase();

        // Tureng yalnızca Türkçe↔İngilizce çiftini destekler
        if ((source === 'tr' && target === 'en') || (source === 'en' && target === 'tr')) {
            return source === 'tr'
                ? `https://tureng.com/tr/turkce-ingilizce/${encodeURIComponent(w)}`
                : `https://tureng.com/en/turkish-english/${encodeURIComponent(w)}`;
        }

        // Diğer dil çiftleri için Google Translate web URL'si
        return `https://translate.google.com/?sl=${source || 'auto'}&tl=${target}&text=${encodeURIComponent(w)}&op=translate`;
    }

    // Seçim + dilden hazır sorgu nesnesi: { word, url, valid }
    function lookup(selectionText, lang) {
        const word = extractWord(selectionText);
        const valid = isValidWord(word);
        return { word, url: valid ? dictionaryUrl(word, lang) : null, valid };
    }

    function translationLookup(selectionText, sourceLang, targetLang) {
        const word = extractWord(selectionText);
        const valid = isValidWord(word);
        return { word, url: valid ? translationUrl(word, sourceLang, targetLang) : null, valid };
    }

    return { detectLanguage, extractWord, isValidWord, dictionaryUrl, translationUrl, lookup, translationLookup, isAllowedDictionaryUrl };
});
