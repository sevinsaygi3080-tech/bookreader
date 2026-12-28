// Dokunmatik çizim ve vurgulama katmanı (tablet/stylus dostu).
// Sayfa bazlı vektör çizim kayıtlarını saklar; PDF/EPUB üzerine şeffaf canvas ile çizim yapar.
// Saf mantık: storage enjekte edilir (testlerde sahte, uygulamada localStorage).
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const api = factory();
    if (node) module.exports = api;
    if (root) root.SharedDrawingAnnotations = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    function storageKey(bookId, pageNum) {
        return `drawing-${String(bookId || '')}-p${String(pageNum || '')}`;
    }

    function empty() {
        return { bookId: '', pageNum: 0, strokes: [], updatedAt: null };
    }

    function normalize(raw) {
        if (!raw || typeof raw !== 'object') return null;
        const strokes = Array.isArray(raw.strokes) ? raw.strokes : [];
        const clean = strokes.filter(s => s && Array.isArray(s.points) && s.points.length > 0);
        return {
            bookId: String(raw.bookId || ''),
            pageNum: raw.pageNum ?? 0, // PDF: sayı; EPUB: CFI dizisi (Number() CFI'ı null'a çevirirdi)
            strokes: clean.map(s => ({
                tool: s.tool || 'pen',
                color: s.color || '#000000',
                width: Number(s.width) || 2,
                opacity: Number(s.opacity) || 1,
                points: s.points.map(p => ({ x: Number(p.x) || 0, y: Number(p.y) || 0 })),
            })),
            updatedAt: raw.updatedAt ? String(raw.updatedAt) : null,
        };
    }

    function load(storage, bookId, pageNum) {
        try {
            const raw = storage.get(storageKey(bookId, pageNum));
            if (!raw) return null;
            return normalize(JSON.parse(raw));
        } catch (e) { return null; }
    }

    function save(storage, bookId, pageNum, data) {
        try {
            storage.set(storageKey(bookId, pageNum), JSON.stringify(data));
        } catch (e) { /* yoksay */ }
    }

    // Yeni çizim ekle (mevcut sayfa verisiyle merge)
    function addStroke(storage, bookId, pageNum, stroke) {
        const cur = load(storage, bookId, pageNum) || empty();
        cur.bookId = String(bookId);
        cur.pageNum = pageNum;
        cur.strokes.push(stroke);
        cur.updatedAt = new Date().toISOString();
        save(storage, bookId, pageNum, cur);
        return cur;
    }

    // Tüm çizimleri temizle (sayfa)
    function clear(storage, bookId, pageNum) {
        try { storage.remove(storageKey(bookId, pageNum)); } catch (e) {}
    }

    // Bir kitabın tüm sayfa çizimlerini topla
    function loadAllForBook(storage, bookId, pageNums) {
        const out = {};
        for (const p of pageNums || []) {
            const d = load(storage, bookId, p);
            if (d && d.strokes.length > 0) out[String(p)] = d;
        }
        return out;
    }

    // Çizim verisini PNG data URL olarak dışa aktar (canvas üzerinden)
    // Bu fonksiyon saf mantık değildir; DOM gerektirir. Çağıcı tarafından DOM context verilmeli.
    function strokesToSVG(strokes, width, height) {
        const lines = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`];
        for (const s of strokes) {
            const pts = s.points.map(p => `${p.x},${p.y}`).join(' ');
            lines.push(
                `<polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="${s.width}" stroke-opacity="${s.opacity}" stroke-linecap="round" stroke-linejoin="round" />`
            );
        }
        lines.push('</svg>');
        return lines.join('\n');
    }

    return {
        storageKey, empty, normalize, load, save,
        addStroke, clear, loadAllForBook, strokesToSVG,
    };
});
