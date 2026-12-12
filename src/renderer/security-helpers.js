// Güvenlik yardımcıları (K2, Y8): HTML kaçışı, EPUB açıklama sanitizasyonu,
// yazı alanı hedefi sınaması. script.js'ten ayrıldı (#7 ayrıştırma);
// window.escapeHtmlText/sanitizeEpubHtml/isTypingTarget olarak dışa açılır.
(function () {
    function escapeHtmlText(value) {
        return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    }

    function sanitizeEpubHtml(html) {
        const raw = String(html ?? '');
        if (typeof sanitizeHtml !== 'function') return escapeHtmlText(raw);
        return sanitizeHtml(raw, {
            allowedTags: ['p', 'br', 'b', 'i', 'em', 'strong', 'u', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'span', 'div', 'a'],
            allowedAttributes: { a: ['href'] },
            allowedSchemes: ['http', 'https', 'mailto'],
            allowProtocolRelative: false
        });
    }

    function isTypingTarget(el) {
        return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable === true);
    }

    function isNoteInputTarget(el) {
        return !!el && (el.id === 'note-input' || el.id === 'highlight-label-input');
    }

    window.escapeHtmlText = escapeHtmlText;
    window.sanitizeEpubHtml = sanitizeEpubHtml;
    window.isTypingTarget = isTypingTarget;
    // Not düzenleyicisinin alanları (not ve etiket): not geri alma yalnız buralarda çalışır.
    window.isNoteInputTarget = isNoteInputTarget;
})();
