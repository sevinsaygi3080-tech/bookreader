// Notlar yardımcıları: vurgu metni okuma, EPUB vurgu durum satırı, not rozeti.
// script.js'ten ayrıldı (#7 ayrıştırma);
// window.highlightTextContent/setEpubHighlightStatus/updateNotesTabBadge
// olarak dışa açılır.
(function () {
    // Vurgu metnini okurken sağ üstteki not rozetini dahil etme (sayfa metni bozulmasın)
    function highlightTextContent(el) {
        return SharedHighlightRestore.highlightTextContent(el);
    }

    // EPUB vurgu kayıt hatalarını (bozuk kayıt / kota) Notlar sekmesinin durum satırında göster.
    function setEpubHighlightStatus(text) {
        const el = document.querySelector('.sidebar .notes-status');
        if (el) el.textContent = text || '';
        if (text) window.showToast?.('error', text);
    }

    // Notlar sekmesi rozeti: aktif kitabın toplam vurgu sayısını gösterir (0 ise gizli).
    function updateNotesTabBadge(count) {
        const badge = document.getElementById('notes-tab-badge');
        if (!badge) return;
        const n = Math.floor(Number(count));
        if (Number.isFinite(n) && n > 0) {
            badge.textContent = String(n);
            badge.hidden = false;
        } else {
            badge.textContent = '';
            badge.hidden = true;
        }
    }

    window.highlightTextContent = highlightTextContent;
    window.setEpubHighlightStatus = setEpubHighlightStatus;
    window.updateNotesTabBadge = updateNotesTabBadge;
})();
