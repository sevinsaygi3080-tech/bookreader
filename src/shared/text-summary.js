// Metin özetleme ve anahtar kelime çıkarma (yerel, offline).
// Bulut API anahtarı gerektirmez; cümle puanlama ve TF-IDF benzeri anahtar kelime
// çıkarma kullanır. Saf mantık: DOM yok, test edilebilir.
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const api = factory();
    if (node) module.exports = api;
    if (root) root.SharedTextSummary = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const STOP_WORDS = new Set([
        'a','an','and','are','as','at','be','by','for','from','has','he','in','is','it','its','of','on','or','that','the','to','was','were','will','with',
        'bir','bu','şu','o','ve','veya','da','de','ile','için','bu','şu','o','bir','çok','az','var','yok','var','mı','mu','mü','mış','miş','muş','muş',
        'the','a','an','is','are','was','were','be','been','being','have','has','had','do','does','did','will','would','could','should','may','might',
        'in','on','at','to','for','of','with','by','from','as','into','through','during','before','after','above','below','between','under','again',
        'further','then','once','here','there','when','where','why','how','all','each','few','more','most','other','some','such','no','nor','not','only',
        'own','same','so','than','too','very','s','t','can','just','don','should','now'
    ]);

    // Metni cümlelere ayır (noktalama işaretleriyle)
    function splitSentences(text) {
        if (!text || typeof text !== 'string') return [];
        return String(text)
            // Çoklu boşluğu tek boşluğa çevir
            .replace(/\s+/g, ' ')
            // Cümre bitiş işaretlerini ayırıcı olarak işaretle
            .replace(/([.!??!]+)\s+/g, '$1||SPLIT||')
            .split('||SPLIT||')
            .map(s => s.trim())
            .filter(s => s.length > 0);
    }

    // Kelimeleri çıkar (noktalama temizle, küçük harfe çevir)
    function tokenize(text) {
        return String(text || '')
            .toLowerCase()
            .replace(/[^\p{L}\p{N}\s]/gu, ' ')
            .split(/\s+/)
            .filter(w => w.length > 0 && !STOP_WORDS.has(w));
    }

    // Kelime frekansları
    function wordFrequencies(words) {
        const freq = {};
        for (const w of words) freq[w] = (freq[w] || 0) + 1;
        return freq;
    }

    // Cümle puanı: cümledeki kelimelerin frekans ortalaması + cümle uzunluğu cezası
    function scoreSentence(sentence, wordFreq, totalWords) {
        const words = tokenize(sentence);
        if (words.length === 0) return 0;
        let score = 0;
        for (const w of words) score += wordFreq[w] || 0;
        score = score / words.length;
        // Çok kısa cümleleri cezalandır
        if (words.length < 3) score *= 0.5;
        return score;
    }

    // Özetle: en yüksek puanlı N cümleyi seç, orijinal sırayla sırala
    function summarize(text, sentenceCount = 3) {
        if (!text || typeof text !== 'string') return { summary: '', sentences: [], keywords: [] };
        const sentences = splitSentences(text);
        if (sentences.length <= sentenceCount) return { summary: text, sentences, keywords: extractKeywords(text) };

        const allWords = tokenize(text);
        const wordFreq = wordFrequencies(allWords);
        const totalWords = allWords.length;

        const scored = sentences.map((s, i) => ({
            index: i,
            sentence: s,
            score: scoreSentence(s, wordFreq, totalWords),
        }));

        // En iyi N cümleyi seç
        const topN = scored
            .sort((a, b) => b.score - a.score || a.index - b.index)
            .slice(0, sentenceCount)
            .sort((a, b) => a.index - b.index);

        const summary = topN.map(t => t.sentence).join(' ');
        return { summary, sentences: topN.map(t => t.sentence), keywords: extractKeywords(text) };
    }

    // Anahtar kelime çıkarma: TF-IDF benzeri (sadece tek dökümanda TF)
    function extractKeywords(text, maxKeywords = 8) {
        if (!text || typeof text !== 'string') return [];
        const words = tokenize(text);
        const freq = wordFrequencies(words);
        const total = words.length;
        const scored = Object.entries(freq)
            .map(([word, count]) => ({ word, score: count / total }))
            .sort((a, b) => b.score - a.score)
            .slice(0, maxKeywords);
        return scored.map(s => s.word);
    }

    // Soru-cevap: sorgu ile en alakalı cümleleri bul
    function answerQuestion(text, question, maxAnswers = 3) {
        if (!text || typeof text !== 'string' || !question) return { answer: '', sentences: [], score: 0 };
        const sentences = splitSentences(text);
        const qWords = tokenize(question);
        if (qWords.length === 0) return { answer: '', sentences: [], score: 0 };

        const scored = sentences.map((s, i) => {
            const sWords = tokenize(s);
            let matchCount = 0;
            for (const qw of qWords) {
                if (sWords.includes(qw)) matchCount++;
            }
            return { index: i, sentence: s, score: matchCount / qWords.length };
        })
            .filter(s => s.score > 0)
            .sort((a, b) => b.score - a.score || a.index - b.index)
            .slice(0, maxAnswers)
            .sort((a, b) => a.index - b.index);

        const answer = scored.map(s => s.sentence).join(' ');
        const avgScore = scored.length > 0
            ? scored.reduce((sum, s) => sum + s.score, 0) / scored.length
            : 0;
        return { answer, sentences: scored.map(s => s.sentence), score: avgScore };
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
        summarize,
        extractKeywords,
        answerQuestion,
        compressionRatio,
        STOP_WORDS,
    };
});
