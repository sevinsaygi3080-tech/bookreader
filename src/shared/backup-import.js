// Yedek geri yükleme: fazlı yazım + hata durumunda anlık görüntüden rollback.
// DOM/IPC bağımlılıkları enjekte edilir; Node testleri ve renderer aynı kodu kullanır.
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedBackupImport = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    async function restoreBackup({ plan, api, lib, storage, fileBuffers = {} }) {
        const missingFilesBefore = plan.ids.length;
        const tomlSnapshot = await api.loadAllBookMetadata();
        if (tomlSnapshot?.success === false) {
            throw new Error(`Mevcut kayıtlar okunamadı: ${tomlSnapshot.error || 'bilinmeyen hata'}`);
        }
        const tomlById = new Map((tomlSnapshot?.books || []).map((book) => [String(book.id), book]));
        const metaSnapshot = await lib.getBookMetaSnapshot(plan.ids);
        const highlightSnapshot = new Map(
            plan.ids.map((id) => [String(id), storage.get(`pdf-highlights-${id}`, null)])
        );
        const epubHighlightSnapshot = new Map(
            plan.ids.map((id) => [String(id), storage.get(`epub-highlights-${id}`, null)])
        );
        // Yalnız yedekteki kitaplara ait çizim anahtarları yazılır (başka anahtara izin yok).
        const drawings = Object.entries(plan.drawings || {}).filter(([key, value]) =>
            typeof value === 'string' && plan.ids.some((id) => key.startsWith(`drawing-${id}-p`)));
        const drawingSnapshot = drawings.map(([key]) => [key, storage.get(key, null)]);
        const ocrSnapshot = await lib.getOcrTextEntries(Object.keys(plan.ocrTexts || {}));
        const ocrKeysBefore = new Set(Object.keys(ocrSnapshot));
        const hasFiles = Object.keys(fileBuffers).length > 0;
        const fileSnapshot = {};
        if (hasFiles) {
            for (const id of plan.ids) {
                const stored = await lib.getBook(id);
                if (stored?.data) fileSnapshot[id] = stored.data;
            }
        }

        const rollback = async () => {
            const errors = [];
            try {
                for (const id of plan.ids) {
                    const original = tomlById.get(String(id));
                    const result = original
                        ? await api.saveBookMetadata(original)
                        : await api.deleteBookMetadata(String(id));
                    if (result?.success === false) errors.push(`TOML:${id}`);
                }
            } catch (err) {
                errors.push('TOML');
            }
            try {
                await lib.restoreBookMetaSnapshot(metaSnapshot, plan.ids);
            } catch (err) {
                errors.push('kitaplık');
            }
            try {
                for (const [id, value] of highlightSnapshot) {
                    if (value === null) storage.remove(`pdf-highlights-${id}`);
                    else storage.set(`pdf-highlights-${id}`, value);
                }
                for (const [id, value] of epubHighlightSnapshot) {
                    if (value === null) storage.remove(`epub-highlights-${id}`);
                    else storage.set(`epub-highlights-${id}`, value);
                }
            } catch (err) {
                errors.push('vurgular');
            }
            try {
                for (const [key, value] of drawingSnapshot) {
                    if (value === null) storage.remove(key);
                    else storage.set(key, value);
                }
            } catch (err) {
                errors.push('çizimler');
            }
            try {
                const current = await lib.getAllOcrText();
                const addedKeys = Object.keys(current || {}).filter(
                    (key) => !ocrKeysBefore.has(key) && plan.ids.some((id) => String(key).startsWith(String(id)))
                );
                await lib.deleteOcrKeys(addedKeys);
                await lib.restoreOcrText(ocrSnapshot);
            } catch (err) {
                errors.push('OCR');
            }
            try {
                if (hasFiles) {
                    for (const id of plan.ids) {
                        if (fileSnapshot[id]) await lib.attachBookFile(id, fileSnapshot[id]);
                        else await lib.deleteBookFile(id);
                    }
                }
            } catch (err) {
                errors.push('dosyalar');
            }
            try {
                await lib.renderLibrary();
            } catch (err) {}
            return errors;
        };

        try {
            for (const book of plan.toml) {
                const result = await api.saveBookMetadata(book);
                if (!result?.success) {
                    throw new Error(`TOML yazılamadı (${book.id}): ${result?.error || 'bilinmeyen hata'}`);
                }
            }
            let missingFiles = missingFilesBefore;
            for (const meta of plan.metas) {
                const result = await lib.restoreBookMeta(meta);
                if (result?.needsFile) missingFiles -= 0;
                else missingFiles -= 1;
            }
            for (const [id, list] of Object.entries(plan.highlights || {})) {
                storage.set(`pdf-highlights-${id}`, JSON.stringify(Array.isArray(list) ? list : []));
            }
            for (const [id, list] of Object.entries(plan.epubHighlights || {})) {
                storage.set(`epub-highlights-${id}`, JSON.stringify(Array.isArray(list) ? list : []));
            }
            for (const [key, value] of drawings) storage.set(key, value);
            await lib.restoreOcrText(plan.ocrTexts || {});
            let filesRestored = 0;
            for (const [id, buffer] of Object.entries(fileBuffers)) {
                await lib.attachBookFile(id, buffer);
                filesRestored += 1;
            }
            missingFiles = Math.max(0, missingFiles - filesRestored);
            await lib.renderLibrary();
            return { success: true, restored: plan.books.length, filesRestored, missingFiles };
        } catch (err) {
            const rollbackErrors = await rollback();
            return { success: false, error: err?.message || String(err), rollbackErrors };
        }
    }

    return { restoreBackup };
});
