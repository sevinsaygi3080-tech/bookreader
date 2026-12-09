// Vurgu/not dışa aktarma: kitap + vurgu listesini MD/CSV/JSON metne çevirir (saf mantık).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedHighlightExport = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    function csvCell(value) {
        return `"${String(value ?? '').replace(/"/g, '""')}"`;
    }

    function normalize(highlights) {
        return (Array.isArray(highlights) ? highlights : [])
            .filter((h) => h && (h.text || h.note))
            .map((h) => ({
                page: Number(h.page) || 1,
                text: String(h.text || ''),
                color: String(h.color || ''),
                label: String(h.label || ''),
                note: String(h.note || ''),
            }))
            .sort((a, b) => a.page - b.page);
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

    return { csvCell, normalize, toMarkdown, toCsv, toJson, render, slugify, defaultFileName, FORMATS, libraryEntries, toLibraryMarkdown, toLibraryCsv, toLibraryJson, renderLibrary };
});
