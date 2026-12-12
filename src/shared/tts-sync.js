// TTS senkronlu vurgulama: sesli okuma (Web Speech API) sırasında okunan
// metin parçasını (chunk) EPUB iframe içinde vurgular — Media Overlays benzeri
// "read-aloud" deneyimi. PDF tarafı zaten highlightSpokenText ile kapsanıyor.
// CSP: style-src-elem/style-src-attr 'unsafe-inline' olduğu için <style> enjekte edilebilir.
// Saf mantık (normalizeMatch, needleCandidates, findInNormalized) test edilebilir;
// DOM glue (highlightInDocument/clearHighlights/ensureStyle) ince tutulur.
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const api = factory();
    if (node) module.exports = api;
    if (root) root.SharedTtsSync = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const HIGHLIGHT_CLASS = 'tts-sync-highlight';
    const STYLE_ID = 'tts-sync-style';

    // Eşleştirme için normalize: kontrol karakterleri ve boşluklar tek ' ' olur, küçük harf.
    function normalizeMatch(text) {
        return String(text == null ? '' : text)
            .replace(/[‑-‒–—―]/g, '-') // tire varyantları
            .replace(/\s+/g, ' ')
            .trim()
            .toLowerCase();
    }

    // Chunk'ın aranacak aday önekleri: tam metin, sonra ilk 8/6/4/2 kelime.
    // (Uzun chunk'ın tamamı sayfada bitişik bulunamayabilir.)
    function needleCandidates(chunk, maxWords = 8) {
        const norm = normalizeMatch(chunk);
        if (!norm) return [];
        const words = norm.split(' ');
        const out = [norm];
        for (const len of [maxWords, 6, 4, 2]) {
            if (len < words.length) out.push(words.slice(0, len).join(' '));
        }
        return out;
    }

    // Normalize edilmiş metin içinde chunk'ı bulur; {start,end} (normalize koordinatta) veya -1.
    function findInNormalized(haystack, chunk) {
        const hay = normalizeMatch(haystack);
        if (!hay) return -1;
        for (const needle of needleCandidates(chunk)) {
            const idx = hay.indexOf(needle);
            if (idx >= 0) return { start: idx, end: idx + needle.length };
        }
        return -1;
    }

    // iframe'e enjekte edilen stil (CSP uyumlu: <style> elemanı)
    function styleText(className = HIGHLIGHT_CLASS) {
        return `.${className}{background:rgba(59,130,246,.38);border-radius:2px;box-shadow:0 0 0 1px rgba(59,130,246,.45);}`;
    }

    function ensureStyle(doc, className = HIGHLIGHT_CLASS) {
        if (!doc || !doc.createElement) return false;
        if (doc.getElementById && doc.getElementById(STYLE_ID)) return true;
        try {
            const style = doc.createElement('style');
            style.id = STYLE_ID;
            style.textContent = styleText(className);
            (doc.head || doc.documentElement)?.appendChild(style);
            return true;
        } catch (e) {
            return false;
        }
    }

    // Vurgu span'lerini kaldırır (metni düz hale getirir, normalize eder)
    function clearHighlights(doc, className = HIGHLIGHT_CLASS) {
        if (!doc || !doc.querySelectorAll) return 0;
        let count = 0;
        doc.querySelectorAll('.' + className).forEach((el) => {
            const parent = el.parentNode;
            if (!parent) return;
            while (el.firstChild) parent.insertBefore(el.firstChild, el);
            parent.removeChild(el);
            count++;
        });
        try { doc.body?.normalize?.(); } catch (e) {}
        return count;
    }

    // Metin düğümleri üzerinde normalize edilmiş dizin kurar: {chars:[{node,offset,ch}], norm, map}
    function buildIndex(doc) {
        const body = doc.body;
        if (!body || !doc.createTreeWalker) return null;
        const walker = doc.createTreeWalker(body, 4 /* NodeFilter.SHOW_TEXT */);
        const nodes = [];
        let n;
        while ((n = walker.nextNode())) {
            const p = n.parentElement;
            if (p && p.closest && p.closest('script,style,noscript,textarea')) continue;
            if (!n.nodeValue || !n.nodeValue.trim()) continue;
            nodes.push(n);
        }
        const chars = [];
        for (const node of nodes) {
            const text = node.nodeValue;
            for (let i = 0; i < text.length; i++) chars.push({ node, offset: i, ch: text[i] });
        }
        let norm = '';
        const map = [];
        let prevSpace = true;
        for (let i = 0; i < chars.length; i++) {
            const c = chars[i].ch;
            const isSpace = /\s/.test(c);
            if (isSpace && prevSpace) continue; // ardışık boşlukları tek ' ' yap
            const lowered = isSpace ? ' ' : c.toLowerCase();
            norm += lowered;
            // 'İ' gibi karakterler küçük harfte iki birime genişler: norm indeksi
            // kaymasın diye her birim aynı kaynak karaktere eşlenir.
            for (let k = 0; k < lowered.length; k++) map.push(i);
            prevSpace = isSpace;
        }
        return { chars, norm, map };
    }

    // doc içinde chunk metnini bulup vurgular. Dönüş: true (vurgulandı) / false.
    function highlightInDocument(doc, chunk, className = HIGHLIGHT_CLASS) {
        if (!doc || !chunk) return false;
        clearHighlights(doc, className);
        const idx = buildIndex(doc);
        if (!idx || !idx.norm) return false;
        const found = findInNormalized(idx.norm, chunk);
        if (!found || found.start < 0) return false;
        const startChar = idx.chars[idx.map[found.start]];
        const endChar = idx.chars[idx.map[found.end - 1]];
        if (!startChar || !endChar) return false;
        try {
            const range = doc.createRange();
            range.setStart(startChar.node, startChar.offset);
            range.setEnd(endChar.node, endChar.offset + 1);
            const span = doc.createElement('span');
            span.className = className;
            range.surroundContents(span); // sınır text node içindeyse çalışır
            return true;
        } catch (e) {
            // Kısmi seçim/beklenmeyen durum: extractContents ile sar
            try {
                const range = doc.createRange();
                range.setStart(startChar.node, startChar.offset);
                range.setEnd(endChar.node, endChar.offset + 1);
                const span = doc.createElement('span');
                span.className = className;
                span.appendChild(range.extractContents());
                range.insertNode(span);
                return true;
            } catch (e2) {
                return false;
            }
        }
    }

    return {
        HIGHLIGHT_CLASS, STYLE_ID,
        normalizeMatch, needleCandidates, findInNormalized,
        styleText, ensureStyle, clearHighlights, highlightInDocument,
    };
});
