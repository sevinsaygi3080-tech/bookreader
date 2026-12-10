// Vurgu notları: numaralandırma ve güncelleme (saf, doğrudan test edilir).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedNotes = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    // Numaralar kayıtta tutulmaz; notu olan vurgular listedeki sırasıyla boşluksuz (1..n)
    // numaralanır. Ortadan bir vurgu silinince kalanlar kaymadan yeniden numaralanır.
    function withNumbers(highlights) {
        let n = 0;
        return (highlights || []).map(h => {
            const note = String(h.note || '').trim();
            return { ...h, note, number: note ? ++n : 0 };
        });
    }

    // Notu yazar; boş metin notu siler. Numaralar withNumbers ile listedeki sıradan türetilir.
    function setNote(highlights, groupId, text) {
        const note = String(text || '').trim();
        return (highlights || []).map(h => (h.groupId === groupId ? { ...h, note } : h));
    }

    function findByGroup(highlights, groupId) {
        return (highlights || []).find(h => h.groupId === groupId) || null;
    }

    // Bir vurgu grubunu (cümlenin tüm parçalarını) listeden çıkarır.
    function removeGroup(highlights, groupId) {
        return (highlights || []).filter(h => h.groupId !== groupId);
    }

    return { withNumbers, setNote, findByGroup, removeGroup };
});
