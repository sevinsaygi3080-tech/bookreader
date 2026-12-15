// Vurguları PDF'e gömme: kaynak PDF'i pdf-lib ile açar, sayfa koordinatlarındaki
// dikdörtgenleri seçilen renkte çizer, gerçek Highlight annotasyonu ekler
// ve sonuna vurgu özeti ekler.
const { PDFDocument, StandardFonts, PDFName, rgb, degrees } = require('pdf-lib');
const { findById } = require('../shared/highlight-colors.js');

// Helvetica (WinAnsi) Türkçe karakterleri desteklemediği için özet metni sadeleştirilir.
const TRANSLITERATION = {
    ş: 's',
    Ş: 'S',
    ğ: 'g',
    Ğ: 'G',
    ı: 'i',
    İ: 'I',
    ç: 'c',
    Ç: 'C',
    ö: 'o',
    Ö: 'O',
    ü: 'u',
    Ü: 'U',
    û: 'u',
    Û: 'U',
    î: 'i',
    Î: 'I',
    â: 'a',
    Â: 'A',
    '“': '"',
    '”': '"',
    '‘': "'",
    '’': "'",
    '–': '-',
    '—': '-',
    '…': '...',
};

function transliterate(value) {
    const text = String(value == null ? '' : value);
    let out = '';
    for (const ch of text) {
        if (TRANSLITERATION[ch]) {
            out += TRANSLITERATION[ch];
        } else if (ch === '\n' || ch === '\r' || ch === '\t') {
            out += ' ';
        } else {
            const plain = ch
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .replace(/[^\x20-\x7e]/g, '');
            out += plain || '?';
        }
    }
    return out
        .replace(/[\u0000-\u001f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function wrapText(text, font, size, maxWidth) {
    const words = String(text || '')
        .split(/\s+/)
        .filter(Boolean);
    const lines = [];
    let line = '';
    const fits = (candidate) => font.widthOfTextAtSize(candidate, size) <= maxWidth;
    for (const word of words) {
        const candidate = line ? `${line} ${word}` : word;
        if (fits(candidate)) {
            line = candidate;
            continue;
        }
        if (line) lines.push(line);
        if (fits(word)) {
            line = word;
            continue;
        }
        // Çok uzun tek kelime: karakter karakter böl.
        let part = '';
        for (const ch of word) {
            if (fits(part + ch)) {
                part += ch;
            } else {
                if (part) lines.push(part);
                part = ch;
            }
        }
        line = part;
    }
    if (line) lines.push(line);
    return lines.length ? lines : [''];
}

function clampRect(rect, pageWidth, pageHeight) {
    const x = Number(rect?.x);
    const y = Number(rect?.y);
    const width = Number(rect?.width);
    const height = Number(rect?.height);
    if (![x, y, width, height].every(Number.isFinite)) return null;
    const left = Math.max(0, Math.min(x, pageWidth - 1));
    const bottom = Math.max(0, Math.min(y, pageHeight - 1));
    return {
        x: left,
        y: bottom,
        width: Math.max(1, Math.min(width, pageWidth - left)),
        height: Math.max(1, Math.min(height, pageHeight - bottom)),
        rotate: Number(rect?.rotate) || 0,
    };
}

async function createAnnotatedPdf(sourceBytes, options = {}) {
    const doc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
    if (doc.isEncrypted) {
        throw new Error('Şifreli PDF vurgulanarak dışa aktarılamaz.');
    }

    const pages = doc.getPages();
    const annotations = Array.isArray(options.annotations) ? options.annotations : [];
    const summaryEntries = Array.isArray(options.summary) ? options.summary : [];
    for (let annotationIndex = 0; annotationIndex < annotations.length; annotationIndex++) {
        const annotation = annotations[annotationIndex];
        const pageIndex = Number(annotation?.page) - 1;
        const page = pages[pageIndex];
        if (!page) continue;
        const pageWidth = page.getWidth();
        const pageHeight = page.getHeight();
        const clamped = [];
        for (const rawRect of Array.isArray(annotation.rects) ? annotation.rects : []) {
            const rect = clampRect(rawRect, pageWidth, pageHeight);
            if (!rect) continue;
            const palette = findById(rawRect?.color) || findById('yellow');
            const drawOptions = {
                ...rect,
                color: rgb(...palette.rgb),
                opacity: 0.35,
                borderWidth: 0,
            };
            drawOptions.rotate = degrees(Number(rect.rotate) || 0);
            page.drawRectangle(drawOptions);
            clamped.push({ rect, palette });
        }
        if (!clamped.length) continue;
        // Dış okuyucularda seçilebilir gerçek Highlight annotasyonu (çizime ek olarak).
        const entry = summaryEntries[annotationIndex];
        const contents = entry && Number(entry.page || 0) === Number(annotation.page || 0)
            ? [entry.text, entry.note].filter(Boolean).join('\n')
            : '';
        const x1 = Math.min(...clamped.map((c) => c.rect.x));
        const y1 = Math.min(...clamped.map((c) => c.rect.y));
        const x2 = Math.max(...clamped.map((c) => c.rect.x + c.rect.width));
        const y2 = Math.max(...clamped.map((c) => c.rect.y + c.rect.height));
        const annotDict = doc.context.obj({
            Type: PDFName.of('Annot'),
            Subtype: PDFName.of('Highlight'),
            Rect: [x1, y1, x2, y2],
            QuadPoints: clamped.flatMap(({ rect }) => [
                rect.x, rect.y + rect.height, rect.x + rect.width, rect.y + rect.height,
                rect.x, rect.y, rect.x + rect.width, rect.y,
            ]),
            C: clamped[0].palette.rgb,
            CA: 0.35,
            F: 4,
            T: 'BookReader',
            ...(contents ? { Contents: contents } : {}),
        });
        let annots = page.node.Annots();
        if (!annots) {
            annots = doc.context.obj([]);
            page.node.set(PDFName.of('Annots'), doc.context.register(annots));
        }
        annots.push(doc.context.register(annotDict));
    }

    const summary = Array.isArray(options.summary) ? options.summary : [];
    if (summary.length) {
        const regular = await doc.embedFont(StandardFonts.Helvetica);
        const bold = await doc.embedFont(StandardFonts.HelveticaBold);
        const pageWidth = 595.28;
        const pageHeight = 841.89;
        const margin = 48;
        const bodySize = 10.5;
        const lineHeight = 15;
        let page = doc.addPage([pageWidth, pageHeight]);
        let y = pageHeight - margin;

        const ensureSpace = () => {
            if (y >= margin + lineHeight) return;
            page = doc.addPage([pageWidth, pageHeight]);
            y = pageHeight - margin;
        };
        const drawLine = (text, { font = regular, size = bodySize, color = rgb(0.1, 0.1, 0.1) } = {}) => {
            ensureSpace();
            page.drawText(text, { x: margin, y, size, font, color });
            y -= lineHeight;
        };

        const title = transliterate(options.title || 'Belge');
        drawLine(`Vurgular - ${title}`, { font: bold, size: 16 });
        y -= 6;
        drawLine(`${summary.length} vurgu`, { size: 10, color: rgb(0.4, 0.4, 0.4) });
        y -= 4;

        for (const entry of summary) {
            const pageNo = Number(entry?.page) || 0;
            const number = Number(entry?.number) || 0;
            const label = transliterate(entry?.label || '').slice(0, 60);
            const prefix = `${number ? `${number}. ` : ''}s.${pageNo}:${label ? ` [${label}]` : ''} `;
            const body = transliterate(entry?.text || '');
            for (const line of wrapText(prefix + body, regular, bodySize, pageWidth - 2 * margin)) {
                drawLine(line);
            }
            if (entry?.note) {
                const note = transliterate(entry.note);
                for (const line of wrapText(`Not: ${note}`, regular, bodySize, pageWidth - 2 * margin)) {
                    drawLine(line, { size: 9.5, color: rgb(0.35, 0.35, 0.35) });
                }
            }
            y -= 4;
        }
    }

    doc.setCreator('BookReader');
    doc.setProducer('BookReader / pdf-lib');
    doc.setSubject(`${summary.length} vurgu`);
    if (options.title) doc.setTitle(`${transliterate(options.title)} - vurgulanmis`);

    return Buffer.from(await doc.save());
}

module.exports = { createAnnotatedPdf, transliterate, wrapText };
