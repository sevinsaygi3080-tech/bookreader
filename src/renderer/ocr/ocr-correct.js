/**
 * OCR son işlemi: bilinen kelime listesiyle û/ü, î/i/ı, â/a gibi ayırt edici
 * harfleri geri getirir. Yalnızca sözlükte karşılığı olan kelimeler değiştirilir.
 */
(function (root) {
  'use strict';

  // Tek kaynak: src/shared/text.js
  const trLower = (typeof module !== 'undefined' && module.exports)
    ? require('../../shared/text.js').trLower
    : (root.SharedText && root.SharedText.trLower);

  const STORAGE_KEY = 'ocr-user-dictionary';

  // Tesseract'ın Türkçede sık karıştırdığı harfler ve adayları
  const VARIANTS = {
    'ü': ['û'], 'û': ['ü'],
    'i': ['î', 'ı'], 'î': ['i', 'ı'], 'ı': ['i', 'î'],
    'a': ['â'], 'â': ['a'],
    'o': ['ô'], 'ô': ['o'],
    'u': ['û', 'ü'],
  };

  // Varsayılan sözlük: akademik metinlerde sık geçen özel adlar
  const DEFAULT_DICTIONARY = ['Kûfe', 'Akîl', 'Müslim', 'İmam', 'Âlim', 'Şûra'];

  /** Bir kelimenin olası yazımlarını (küçük harf) üretir. */
  function buildVariants(word) {
    const base = trLower(word);
    const out = new Set([base]);
    for (let i = 0; i < base.length; i++) {
      const alts = VARIANTS[base[i]] || [];
      for (const alt of alts) {
        out.add(base.slice(0, i) + alt + base.slice(i + 1));
      }
    }
    return [...out];
  }

  function buildIndex(dictionary) {
    const index = new Map();
    (dictionary || []).forEach((word) => {
      const canonical = String(word).trim();
      if (!canonical) return;
      buildVariants(canonical).forEach((v) => {
        if (!index.has(v)) index.set(v, canonical);
      });
    });
    return index;
  }

  function matchCase(token, canonical) {
    if (token === token.toLocaleUpperCase('tr') && token.length > 1) {
      return canonical.toLocaleUpperCase('tr');
    }
    if (token === token.toLocaleLowerCase('tr')) {
      return trLower(canonical);
    }
    if (token[0] === token[0].toLocaleUpperCase('tr')) {
      return canonical[0].toLocaleUpperCase('tr') + canonical.slice(1);
    }
    return canonical;
  }

  /** Metindeki sözlük kelimelerini düzeltir; boşluk ve noktalama korunur. */
  function createCorrector(dictionary) {
    const index = buildIndex(dictionary);
    if (index.size === 0) return (text) => text;
    return (text) => String(text || '').replace(/[\p{L}\p{M}]+/gu, (token) => {
      const lower = trLower(token);
      if (index.has(lower)) return matchCase(token, index.get(lower));
      for (const variant of buildVariants(token)) {
        if (index.has(variant)) return matchCase(token, index.get(variant));
      }
      return token;
    });
  }

  function correctWords(words, dictionary) {
    const correct = createCorrector(dictionary);
    return (words || []).map(w => ({ ...w, text: correct(w.text) }));
  }

  /** Tesseract sonucunu ({words,text}) düzeltir; bbox'lar değişmez. */
  function correctOcrResult(result, dictionary) {
    if (!result) return result;
    const correct = createCorrector(dictionary);
    return {
      words: correctWords(result.words, dictionary),
      text: correct(result.text || ''),
      width: result.width,
      height: result.height,
    };
  }

  function loadUserDictionary() {
    try {
      const raw = globalThis.localStorage?.getItem?.(STORAGE_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.filter(w => typeof w === 'string') : [];
    } catch (e) {
      return [];
    }
  }

  function addUserWords(words) {
    const current = loadUserDictionary();
    const added = (Array.isArray(words) ? words : [words]).filter(w => typeof w === 'string' && w.trim());
    const merged = [...new Set([...current, ...added.map(w => w.trim())])];
    try { globalThis.localStorage?.setItem?.(STORAGE_KEY, JSON.stringify(merged)); } catch (e) {}
    return merged;
  }

  const api = {
    DEFAULT_DICTIONARY, VARIANTS, trLower, buildVariants, createCorrector,
    correctWords, correctOcrResult, loadUserDictionary, addUserWords,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.BookOcrCorrection = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
