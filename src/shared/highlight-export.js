// Vurgu/not dışa aktarma: kitap + vurgu listesini MD/CSV/JSON metne çevirir (saf mantık).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedHighlightExport = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    function csvCell(value) {
        return `"${String(value ?? '').replace(/"/g, '""')}"`;
    }

    // Dışa aktarma alanları: konum verisi (start/end/occurrence) JSON ile taşınır;
    // MD/CSV insan okumasıdır ve bu alanları kullanmaz. Geçersiz değer atlanır,
    // restore eski metin eşleşmesine dönebilir.
    function positionFields(h) {
        const out = {};
        if (Number.isInteger(h.start) && h.start >= 0) out.start = h.start;
        if (Number.isInteger(h.end) && h.end >= 0) out.end = h.end;
        if (Number.isInteger(h.occurrence) && h.occurrence >= 0) out.occurrence = h.occurrence;
        return out;
    }

    function normalize(highlights) {
        return (Array.isArray(highlights) ? highlights : [])
            .filter((h) => h && (h.text || h.note))
            .map((h) => ({
                ...(h.groupId ? { groupId: String(h.groupId) } : {}),
                ...positionFields(h),
                page: Number(h.page) || 1,
                text: String(h.text || ''),
                color: String(h.color || ''),
                label: String(h.label || ''),
                note: String(h.note || ''),
            }))
            .sort((a, b) => a.page - b.page);
    }

    // Bir dosyadaki kimliksiz kayıtlar için konuma bağlı kararlı kimlik.
    // Aynı dosya ikinci kez içe alınırsa aynı kimlikler üretilir (yanlış atlanır);
    // yeni notlar farklı metin/konum olduğundan farklı kimlik alır.
    function generatedGroupId(h, seen) {
        const textHash = [...String(h.text || '')].reduce(
            (sum, ch) => (sum * 31 + ch.charCodeAt(0)) >>> 0, 0).toString(36);
        const base = `h-import-${h.page}-${textHash}` +
            (Number.isInteger(h.start) ? `-${h.start}-${Number.isInteger(h.end) ? h.end : ''}` : '') +
            (Number.isInteger(h.occurrence) ? `-o${h.occurrence}` : '');
        let id = base;
        let suffix = 2;
        while (seen.has(id)) {
            id = `${base}-${suffix}`;
            suffix++;
        }
        return id;
    }

    // İçe aktarma: dışa aktarılan JSON'u tek kitabın kayıtlarına çevirir (saf).
    // `groupId` yoksa konumdan kararlı kimlik üretilir; aynı dosya iki kez
    // içe alınırsa kayıtlar atlanır, içeriği değişen dosyanın yeni notları eklenir.
    function parseImportJson(text) {
        const data = typeof text === 'string' ? JSON.parse(text) : text;
        if (!data || typeof data !== 'object' || !Array.isArray(data.highlights)) {
            throw new Error('Geçersiz vurgu dosyası: highlights listesi yok');
        }
        if (data.library) {
            throw new Error('Kitaplık dışa aktarımı tek kitaba içe aktarılamaz');
        }
        const seen = new Set();
        const out = [];
        for (const h of normalize(data.highlights)) {
            const groupId = h.groupId || generatedGroupId(h, seen);
            if (seen.has(groupId)) continue;
            seen.add(groupId);
            out.push({ ...h, groupId });
        }
        return out;
    }

    // Birleştirme: `groupId`'si mevcutta olan kayıt atlanır (mevcut kayıt korunur).
    // Yeni kimlikler `existing` sonuna eklenir; sıra `SharedNotes` ile yeniden verilir.
    function mergeImport(existing, incoming) {
        const list = Array.isArray(existing) ? existing : [];
        const ids = new Set(list.map((h) => h?.groupId).filter(Boolean));
        const added = [];
        for (const h of Array.isArray(incoming) ? incoming : []) {
            if (!h?.groupId || ids.has(h.groupId)) continue;
            ids.add(h.groupId);
            added.push(h);
        }
        return { merged: [...list, ...added], added: added.length, skipped: (Array.isArray(incoming) ? incoming.length : 0) - added.length };
    }

    function toMarkdown({ title = '', highlights = [] } = {}) {
        const items = normalize(highlights);
        const lines = [`# Vurgular — ${title || 'Kitap'}`, ''];
        const byPage = new Map();
        items.forEach((h) => {
            if (!byPage.has(h.page)) byPage.set(h.page, []);
            byPage.get(h.page).push(h);
        });
        [...byPage.keys()]
            .sort((a, b) => a - b)
            .forEach((page) => {
                lines.push(`## Sayfa ${page}`);
                byPage.get(page).forEach((h) => {
                    const tag = h.label ? ` [${h.label}]` : '';
                    lines.push(h.note ? `> ${h.text}${tag} — Not: ${h.note}` : `> ${h.text}${tag}`);
                });
                lines.push('');
            });
        return lines.join('\n');
    }

    function toCsv({ title = '', highlights = [] } = {}) {
        const items = normalize(highlights);
        const lines = [
            [csvCell('kitap'), csvCell(title || 'Kitap')].join(','),
            [csvCell('sayfa'), csvCell('metin'), csvCell('renk'), csvCell('etiket'), csvCell('not')].join(','),
        ];
        items.forEach((h) => {
            lines.push(
                [csvCell(h.page), csvCell(h.text), csvCell(h.color), csvCell(h.label), csvCell(h.note)].join(',')
            );
        });
        return lines.join('\n');
    }

    function toJson({ title = '', highlights = [] } = {}) {
        return JSON.stringify(
            {
                book: title || 'Kitap',
                exportedAt: new Date().toISOString(),
                count: normalize(highlights).length,
                highlights: normalize(highlights),
            },
            null,
            2
        );
    }

    const FORMATS = { md: toMarkdown, csv: toCsv, json: toJson };

    function render(format, args) {
        const fn = FORMATS[String(format).toLowerCase()];
        if (!fn) throw new Error(`Bilinmeyen dışa aktarma biçimi: ${format}`);
        return fn(args);
    }

    function slugify(title) {
        return (
            String(title || 'kitap')
                .toLowerCase()
                .replace(/[^a-z0-9çğıöşü]+/gi, '-')
                .replace(/^-+|-+$/g, '')
                .slice(0, 40) || 'kitap'
        );
    }

    function defaultFileName(title, format, date = new Date()) {
        const ext = String(format).toLowerCase() === 'md' ? 'md' : String(format).toLowerCase();
        return `vurgular-${slugify(title)}-${date.toISOString().slice(0, 10)}.${ext}`;
    }

    // Kitaplık geneli dışa aktarma: [{ title, highlights }] -> kitap başlıklı düz kayıtlar.
    function libraryEntries(books) {
        const out = [];
        for (const b of Array.isArray(books) ? books : []) {
            const title = String(b?.title || 'Kitap');
            for (const h of normalize(b?.highlights)) out.push({ ...h, book: title });
        }
        return out;
    }

    function toLibraryMarkdown({ books = [] } = {}) {
        const entries = libraryEntries(books);
        const lines = ['# Vurgular (Kitaplık)', '', `Toplam: ${entries.length}`, ''];
        const byBook = new Map();
        entries.forEach(h => {
            if (!byBook.has(h.book)) byBook.set(h.book, []);
            byBook.get(h.book).push(h);
        });
        for (const [book, items] of byBook.entries()) {
            lines.push(`## ${book}`, '');
            const byPage = new Map();
            items.forEach(h => {
                if (!byPage.has(h.page)) byPage.set(h.page, []);
                byPage.get(h.page).push(h);
            });
            [...byPage.keys()].sort((a, b) => a - b).forEach(page => {
                lines.push(`### Sayfa ${page}`);
                byPage.get(page).forEach(h => {
                    const tag = h.label ? ` [${h.label}]` : '';
                    lines.push(h.note ? `> ${h.text}${tag} — Not: ${h.note}` : `> ${h.text}${tag}`);
                });
                lines.push('');
            });
        }
        return lines.join('\n');
    }

    function toLibraryCsv({ books = [] } = {}) {
        const entries = libraryEntries(books);
        const lines = [
            [csvCell('kitap'), csvCell('sayfa'), csvCell('metin'), csvCell('renk'), csvCell('etiket'), csvCell('not')].join(','),
        ];
        entries.forEach(h => {
            lines.push(
                [csvCell(h.book), csvCell(h.page), csvCell(h.text), csvCell(h.color), csvCell(h.label), csvCell(h.note)].join(',')
            );
        });
        return lines.join('\n');
    }

    function toLibraryJson({ books = [] } = {}) {
        const entries = libraryEntries(books);
        return JSON.stringify(
            {
                library: true,
                exportedAt: new Date().toISOString(),
                count: entries.length,
                highlights: entries,
            },
            null,
            2
        );
    }

    function renderLibrary(format, args) {
        const fn = { md: toLibraryMarkdown, csv: toLibraryCsv, json: toLibraryJson }[String(format).toLowerCase()];
        if (!fn) throw new Error(`Bilinmeyen dışa aktarma biçimi: ${format}`);
        return fn(args);
    }

    return { csvCell, normalize, parseImportJson, mergeImport, generatedGroupId, toMarkdown, toCsv, toJson, render, slugify, defaultFileName, FORMATS, libraryEntries, toLibraryMarkdown, toLibraryCsv, toLibraryJson, renderLibrary };
});
