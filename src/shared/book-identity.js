// Kitap kimliği ve yinelenen dosya algısı (saf, test edilebilir).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedBookIdentity = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    // Aynı fileHash değerine sahip ilk kitabı döndürür; yoksa null.
    function findDuplicateByHash(books, fileHash) {
        const wanted = String(fileHash || '').toLowerCase();
        if (!wanted) return null;
        return (books || []).find((book) => String(book?.fileHash || '').toLowerCase() === wanted) || null;
    }

    return { findDuplicateByHash };
});
