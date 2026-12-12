// Vurgu notları: numaralandırma ve güncelleme (saf, doğrudan test edilir).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedNotes = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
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

    // Tek tık kopyalama: vurgu metni, sayfa ve not tek metinde. Not yoksa satırı yazılmaz.
    function quoteText(highlight) {
        const h = highlight || {};
        const lines = [String(h.text || '').trim()];
        if (Number.isInteger(h.page) && h.page > 0) lines.push(`s. ${h.page}`);
        const note = String(h.note || '').trim();
        if (note) lines.push(`Not: ${note}`);
        return lines.filter(Boolean).join('\n');
    }

    function findByGroup(highlights, groupId) {
        return (highlights || []).find(h => h.groupId === groupId) || null;
    }

    // Bir vurgu grubunu (cümlenin tüm parçalarını) listeden çıkarır.
    function removeGroup(highlights, groupId) {
        return (highlights || []).filter(h => h.groupId !== groupId);
    }

    return { documentOrder, withNumbers, setNote, findByGroup, removeGroup, quoteText };
});
