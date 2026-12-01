// Sesli okuma için saf yardımcılar: metin temizleme, parçalama ve ses seçimi.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedTts = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    function sanitizeText(value, maxChars = 20000) {
        return String(value == null ? '' : value)
            .replace(/[\u0000-\u001f\u007f]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, maxChars);
    }

    // Uzun metinleri cümle/kelime sınırlarından böler (utterance sınırlarını aşmamak için).
    function speechChunks(text, maxChars = 200) {
        const clean = sanitizeText(text, maxChars * 100);
        if (!clean) return [];
        const chunks = [];
        let current = '';
        const flush = () => {
            const part = current.trim();
            if (part) chunks.push(part);
            current = '';
        };
        for (const token of clean.split(/(?<=[.!?。！？])\s+|\s+/)) {
            if (!token) continue;
            if (current.length + token.length + 1 <= maxChars) {
                current += (current ? ' ' : '') + token;
            } else {
                flush();
                if (token.length <= maxChars) {
                    current = token;
                } else {
                    for (let i = 0; i < token.length; i += maxChars) {
                        chunks.push(token.slice(i, i + maxChars));
                    }
                }
            }
        }
        flush();
        return chunks;
    }

    function pickVoice(voices, lang = 'tr') {
        const list = Array.isArray(voices) ? voices : [];
        if (!list.length) return null;
        const wanted = String(lang || 'tr').toLowerCase();
        const base = wanted.split('-')[0];
        const normalized = (voice) => String(voice?.lang || '').toLowerCase();
        return (
            list.find((voice) => normalized(voice) === wanted) ||
            list.find((voice) => normalized(voice).startsWith(`${base}-`)) ||
            list.find((voice) => normalized(voice) === base) ||
            list.find((voice) => normalized(voice).startsWith('tr')) ||
            list.find((voice) => voice?.default) ||
            list[0]
        );
    }

    return { sanitizeText, speechChunks, pickVoice };
});
