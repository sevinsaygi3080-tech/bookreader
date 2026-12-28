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

    // Konum listesini senkron JSON metnine çevirir (tek biçim kaynağı)
    function positionsToText(positions) {
        const list = Array.isArray(positions) ? positions : [];
        return JSON.stringify({
            version: 1,
            exportedAt: Date.now(),
            count: list.length,
            positions: list,
        }, null, 2);
    }

    // Konumları JSON metni olarak dışa aktar (WebDAV gibi metin taşıyan kanallar için)
    async function exportPositionsText(getAllBooks) {
        return positionsToText(await collectPositions(getAllBooks));
    }

    // İki konum listesini kitap bazında birleştirir: her kimlik için daha yeni
    // lastReadAt kazanır (eşitlikte gelen taraf). Yalnızca bir tarafta olan
    // kayıtlar korunur; kimliksiz kayıtlar düşer. Saf mantık.
    function mergePositions(localPositions, remotePositions) {
        const ts = (p) => {
            const n = Number(p?.lastReadAt);
            return Number.isFinite(n) && n > 0 ? n : 0;
        };
        const byId = new Map();
        const offer = (entry) => {
            if (!entry?.id) return;
            const id = String(entry.id);
            const cur = byId.get(id);
            if (!cur || ts(entry) >= ts(cur)) byId.set(id, entry);
        };
        for (const p of localPositions || []) offer(p);
        for (const p of remotePositions || []) offer(p);
        return [...byId.values()];
    }

    // JSON dosyasını indirmek için blob URL döner (metin sürümünün üstüne ince sarmal)
    async function exportPositions(getAllBooks) {
        const text = await exportPositionsText(getAllBooks);
        const blob = new Blob([text], { type: 'application/json' });
        return URL.createObjectURL(blob);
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
        const localById = new Map(allBooks.map(b => [String(b.id), b]));

        let imported = 0;
        let skipped = 0;
        const errors = [];

        for (const pos of data.positions) {
            const local = pos.id ? localById.get(String(pos.id)) : null;
            if (!local) {
                skipped++;
                continue;
            }
            // Zaman damgalı birleştirme: iki tarafta da damga varsa yalnızca daha
            // yeni konum uygulanır; eski yedek/bulut kopyası yeni konumu ezmez.
            // Damgasız (eski dosya) ve yerelde damgasız kayıtlar eskisi gibi uygulanır.
            // Atlananlar "atlandı" sayacına girer (bilinmeyen kimlikle aynı kalıp).
            const incomingAt = Number(pos.lastReadAt);
            const localAt = Number(local.lastReadAt);
            const hasIncoming = Number.isFinite(incomingAt) && incomingAt > 0;
            const hasLocal = Number.isFinite(localAt) && localAt > 0;
            if (hasIncoming && hasLocal && incomingAt < localAt) {
                skipped++;
                continue;
            }
            try {
                // Gelen damga korunur (updateBookPosition 3. parametre); yoksa şimdi.
                await updateBookPosition(String(pos.id), pos.lastPosition || {}, hasIncoming ? incomingAt : undefined);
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

    return { collectPositions, exportPositions, exportPositionsText, positionsToText, mergePositions, importPositions, importPositionsFromText };
});
