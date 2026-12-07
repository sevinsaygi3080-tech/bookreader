// Vurgu notları: numaralandırma ve güncelleme (saf, doğrudan test edilir).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedNotes = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    // Kayıtlı numaraların en büyüğü (high-water dahil) — bir sonraki numara bunun +1'i.
    function nextNumber(highlights, highWater = 0) {
        let max = Number.isInteger(highWater) && highWater > 0 ? highWater : 0;
        for (const h of highlights || []) {
            if (Number.isInteger(h?.number) && h.number > max) max = h.number;
        }
        return max;
    }

    // Numaralar kayıtta saklanır (#5): notu olan kayıtlar kayıtlı numarasını korur; numarası
    // olmayan eski kayıtlar en büyük numaradan devam eden sırayla numaralanır (geriye uyumlu).
    function withNumbers(highlights, highWater = 0) {
        let n = nextNumber(highlights, highWater);
        return (highlights || []).map(h => {
            const note = String(h.note || '').trim();
            if (!note) return { ...h, note, number: 0 };
            const number = Number.isInteger(h.number) && h.number > 0 ? h.number : ++n;
            return { ...h, note, number };
        });
    }

    // Not eklenince numara atanır ve kayıtta kalır; not silinince numara rezerve kalır
    // (boşluk bırakır, yeniden kullanılmaz). maxNote high-water olarak saklanabilir.
    function setNote(highlights, groupId, text, highWater = 0) {
        const note = String(text || '').trim();
        let max = nextNumber(highlights, highWater);
        let found = false;
        const next = (highlights || []).map(h => {
            if (h.groupId !== groupId) return h;
            found = true;
            if (note) {
                const number = Number.isInteger(h.number) && h.number > 0 ? h.number : ++max;
                return { ...h, note, number };
            }
            const { note: _note, ...rest } = h; // not gider, numara kalır
            return rest;
        });
        return { highlights: next, found, maxNote: max };
    }

    function findByGroup(highlights, groupId) {
        return (highlights || []).find(h => h.groupId === groupId) || null;
    }

    // Bir vurgu grubunu (cümlenin tüm parçalarını) listeden çıkarır.
    function removeGroup(highlights, groupId) {
        return (highlights || []).filter(h => h.groupId !== groupId);
    }

    return { withNumbers, setNote, findByGroup, removeGroup, nextNumber };
});
