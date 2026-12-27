// Okuma konumu dışa/içeri aktarma (JSON).
// Kitaplık üzerindeki tüm kitapların son okuma konumlarını tek bir JSON dosyasıyla
// dışa aktarır; başka cihazda içeri aktarılarak devam edilebilir.
// Saf mantık: test edilebilir, DOM yok.
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const api = factory();
    if (node) module.exports = api;
    if (root) root.SharedSyncController = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // Tüm kitapların konumlarını topla: { id, title, format, lastPosition, lastReadAt }
    async function collectPositions(getAllBooks) {
        if (!getAllBooks || typeof getAllBooks !== 'function') return [];
        const books = await getAllBooks({ includeTrashed: false });
        return books
            .filter(b => b.lastPosition || b.lastReadAt)
            .map(b => ({
                id: b.id,
                title: b.title || '',
                author: b.author || '',
                format: b.format || '',
                lastPosition: b.lastPosition || null,
                lastReadAt: b.lastReadAt || null,
            }));
    }

    // JSON dizesini dışa aktar (indirme için blob URL döner)
    async function exportPositions(getAllBooks) {
        const positions = await collectPositions(getAllBooks);
        const data = {
            version: 1,
            exportedAt: Date.now(),
            count: positions.length,
            positions,
        };
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        return URL.createObjectURL(blob);
    }

    // Konumları JSON metni olarak dışa aktar (WebDAV gibi metin taşıyan kanallar için)
    async function exportPositionsText(getAllBooks) {
        const positions = await collectPositions(getAllBooks);
        return JSON.stringify({
            version: 1,
            exportedAt: Date.now(),
            count: positions.length,
            positions,
        }, null, 2);
    }

    // JSON metninden konumları içeri aktar ve kitaplığa uygula
    async function importPositionsFromText(text, getAllBooks, updateBookPosition) {
        let data;
        try {
            data = JSON.parse(text);
        } catch (err) {
            return { imported: 0, skipped: 0, errors: ['JSON çözümlenemedi: ' + err.message] };
        }

        if (!data || !Array.isArray(data.positions)) {
            return { imported: 0, skipped: 0, errors: ['Geçersiz senkronizasyon dosyası'] };
        }

        if (!getAllBooks || typeof getAllBooks !== 'function') {
            return { imported: 0, skipped: 0, errors: ['Kitaplık erişimi yok'] };
        }
        if (!updateBookPosition || typeof updateBookPosition !== 'function') {
            return { imported: 0, skipped: 0, errors: ['Konum güncelleme erişimi yok'] };
        }

        const allBooks = await getAllBooks({ includeTrashed: false });
        const bookIds = new Set(allBooks.map(b => String(b.id)));

        let imported = 0;
        let skipped = 0;
        const errors = [];

        for (const pos of data.positions) {
            if (!pos.id || !bookIds.has(String(pos.id))) {
                skipped++;
                continue;
            }
            try {
                await updateBookPosition(String(pos.id), pos.lastPosition || {});
                if (pos.lastReadAt) {
                    // lastReadAt güncellemesi için doğrudan meta erişimi gerekir;
                    // updateBookPosition zaten lastReadAt'i Date.now() ile set ediyor,
                    // bu yüzden burada sadece position uygulanır.
                }
                imported++;
            } catch (err) {
                errors.push(`Kitap ${pos.id}: ${err.message}`);
            }
        }

        return { imported, skipped, errors };
    }

    // JSON dosyasından konumları içeri aktar (metin sürümüne devreder)
    async function importPositions(file, getAllBooks, updateBookPosition) {
        if (!file) return { imported: 0, skipped: 0, errors: [] };
        let text;
        try {
            text = await file.text();
        } catch (err) {
            return { imported: 0, skipped: 0, errors: ['JSON çözümlenemedi: ' + err.message] };
        }
        return importPositionsFromText(text, getAllBooks, updateBookPosition);
    }

    return { collectPositions, exportPositions, exportPositionsText, importPositions, importPositionsFromText };
});
