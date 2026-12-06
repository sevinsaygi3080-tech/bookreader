// Vurgu notları: numaralandırma ve güncelleme (saf, doğrudan test edilir).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedNotes = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    function withNumbers(highlights) {
        let n = 0;
        return (highlights || []).map(h => ({
            ...h,
            note: String(h.note || '').trim(),
            number: String(h.note || '').trim() ? ++n : 0,
        }));
    }

    function setNote(highlights, groupId, text) {
        const note = String(text || '').trim();
        let found = false;
        const next = (highlights || []).map(h => {
            if (h.groupId !== groupId) return h;
            found = true;
            return note ? { ...h, note } : (({ note, ...rest }) => rest)(h);
        });
        return { highlights: next, found };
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
