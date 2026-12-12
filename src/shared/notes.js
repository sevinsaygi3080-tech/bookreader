// Vurgu notları: numaralandırma, güncelleme ve metin arama (saf, doğrudan test edilir).
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const text = node ? require('./text.js') : root && root.SharedText;
    const api = factory(text ? text.trLower : (value) => String(value ?? '').toLowerCase());
    if (node) module.exports = api;
    if (root) root.SharedNotes = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function (trLower) {
    const pageOf = (h) => (Number.isInteger(h.page) ? h.page : 0);
    const startOf = (h) => (Number.isInteger(h.start) ? h.start : Number.POSITIVE_INFINITY);

    // Belge sırası: sayfa, sonra sayfa içi konum (şema v2 `start`). Konum yoksa
    // mevcut sıra korunur: eski kayıtlar kendi aralarında bozulmaz.
    function documentOrder(highlights) {
        return (highlights || [])
            .map((h, index) => ({ h, index }))
            .sort((a, b) =>
                (pageOf(a.h) - pageOf(b.h)) ||
                (startOf(a.h) - startOf(b.h)) ||
                (a.index - b.index))
            .map(({ h }) => h);
    }

    // Numaralar kayıtta tutulmaz; notu olan vurgular belge sırasıyla boşluksuz (1..n)
    // numaralanır. Böylece geri alınan not sona değil, belgedeki yerine düşer.
    function withNumbers(highlights) {
        let n = 0;
        return documentOrder(highlights).map(h => {
            const note = String(h.note || '').trim();
            return { ...h, note, number: note ? ++n : 0 };
        });
    }

    // Notu yazar; boş metin notu siler. Numaralar withNumbers ile belge sırasından türetilir.
    function setNote(highlights, groupId, text) {
        const note = String(text || '').trim();
        return (highlights || []).map(h => (h.groupId === groupId ? { ...h, note } : h));
    }

    // Not düzenlemesine geri al: son kaydetmenin önceki notunu yazar.
    // emergency yanlışlıkla ezmeye karşı tek adım; grup kalmadıysa dokunmaz.
    function undoNoteEdit(highlights, previous) {
        const list = Array.isArray(highlights) ? highlights : [];
        if (!previous || !previous.groupId || !list.some(h => h.groupId === previous.groupId)) {
            return { highlights: list.slice(), restored: false };
        }
        return {
            highlights: setNote(list, previous.groupId, previous.note || ''),
            restored: true,
        };
    }

    // Tek tık kopyalama: vurgu metni, sayfa ve not tek metinde. Not yoksa satırı yazılmaz.
    function quoteText(highlight) {
        const h = highlight || {};
        const lines = [String(h.text || '').trim()];
        if (Number.isInteger(h.page) && h.page > 0) lines.push(`s. ${h.page}`);
        const note = String(h.note || '').trim();
        if (note) lines.push(`Not: ${note}`);
        return lines.filter(Boolean).join('\n');
    }

    // Panel araması: vurgu metni, not, etiket ve sayfa/CFI içinde Türkçe duyarlı eşleşme.
    // Boş sorgu listeyi değiştirmez; numaralar bu filtre öncesi verildiğinden korunur.
    function normalizeSearch(query) {
        return trLower(String(query == null ? '' : query)).trim();
    }

    function matchesSearch(highlight, query) {
        const q = normalizeSearch(query);
        if (!q) return true;
        const h = highlight || {};
        const page = Number.isInteger(h.page) && h.page > 0 ? String(h.page) : '';
        const haystack = trLower([h.text, h.note, h.label, page, h.cfi].map((v) => String(v ?? '')).join(' '));
        return haystack.includes(q);
    }

    function search(highlights, query) {
        const list = Array.isArray(highlights) ? highlights : [];
        return normalizeSearch(query) ? list.filter((h) => matchesSearch(h, query)) : list.slice();
    }

    function findByGroup(highlights, groupId) {
        return (highlights || []).find(h => h.groupId === groupId) || null;
    }

    // Bir vurgu grubunu (cümlenin tüm parçalarını) listeden çıkarır.
    function removeGroup(highlights, groupId) {
        return (highlights || []).filter(h => h.groupId !== groupId);
    }

    return { documentOrder, withNumbers, setNote, undoNoteEdit, findByGroup, removeGroup, quoteText, normalizeSearch, matchesSearch, search };
});
