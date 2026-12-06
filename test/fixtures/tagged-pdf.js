// Gerçek etiketli (tagged) PDF fixture'ı üreteci.
// El ile yazılmış ham PDF: /MarkInfo << /Marked true >>, /StructTreeRoot ve içerik akışında
// /P <</MCID 0>> BDC ... EMC işaretli içerik var. pdf.js bunu .markedContent sarmalayıcılı
// metin katmanına çevirir — bu dosya tam da o regresyonu test eder.
// Çıktı: Uint8Array (xref tablosu doğru hesaplanmış).
'use strict';

// Sayfa geometrisi ve metin yerleşimi tek yerde tutulur; testler beklenen metin katmanı
// konumlarını bu sabitlerden türetir (uydurma yüzde değerleri yok).
const TAGGED_PDF_LAYOUT = Object.freeze({
    pageWidth: 612,
    pageHeight: 792,
    x: 72,
    firstBaselineY: 720,
    lineGap: 30,
    fontSize: 18,
});

// WinAnsi (CP1254) kodlamasında >255 olan Türkçe karakterlerin bayt karşılığı.
const WINANSI_TURKISH = {
    'İ': 0xDD, 'ı': 0xFD, 'ğ': 0xF0, 'Ğ': 0xD0, 'ü': 0xFC, 'Ü': 0xDC,
    'ş': 0xFE, 'Ş': 0xDE, 'ö': 0xF6, 'Ö': 0xD6, 'ç': 0xE7, 'Ç': 0xC7,
    'â': 0xE2, 'î': 0xEE, 'û': 0xFB,
};

// PDF literal string: özel karakterleri oktal kaçışa çevirir (WinAnsi bayt).
function pdfEscape(s) {
    let out = '';
    for (const ch of String(s)) {
        const code = ch.codePointAt(0);
        if (ch === '\\' || ch === '(' || ch === ')') out += '\\' + ch;
        else if (code > 255 && WINANSI_TURKISH[ch] != null) out += '\\' + WINANSI_TURKISH[ch].toString(8).padStart(3, '0');
        else if (code > 255) out += '?';
        else out += ch;
    }
    return out;
}

function buildTaggedPdf(lines = ['Merhaba dünya', 'Ikinci satir etiketli']) {
    const { x, firstBaselineY, lineGap, fontSize } = TAGGED_PDF_LAYOUT;
    const textOps = lines.map((line, i) => {
        const y = firstBaselineY - i * lineGap;
        return `BT /F1 ${fontSize} Tf ${x} ${y} Td /P <</MCID ${i}>> BDC (${pdfEscape(line)}) Tj EMC ET`;
    }).join('\n');
    const content = `${textOps}\n`;

    // Nesne numaraları: 1 catalog, 2 pages, 3 page, 4 font, 5 structtree, 6 contents,
    // 7 document structelem, 8 parenttree, 10+ satır structelem'leri.
    const mcr = lines.map((_, i) => `<< /Type /MCR /Pg 3 0 R /MCID ${i} >>`).join(' ');
    const elemRefs = lines.map((_, i) => `${10 + i} 0 R`).join(' ');
    const objects = {
        1: '<< /Type /Catalog /Pages 2 0 R /MarkInfo << /Marked true >> /StructTreeRoot 5 0 R /Lang (tr) >>',
        2: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${TAGGED_PDF_LAYOUT.pageWidth} ${TAGGED_PDF_LAYOUT.pageHeight}] /Resources << /Font << /F1 4 0 R >> >> /Contents 6 0 R /StructParents 0 >>`,
        4: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
        5: `<< /Type /StructTreeRoot /K [7 0 R] /ParentTree 8 0 R /RoleMap << /P /P >> >>`,
        6: `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}endstream`,
        7: `<< /Type /StructElem /S /Document /P 5 0 R /K [${elemRefs}] >>`,
        8: `<< /Nums [0 [${elemRefs}]] >>`,
    };
    lines.forEach((_, i) => {
        objects[10 + i] = `<< /Type /StructElem /S /P /P 3 0 R /K [${mcr.split(' ')[i]}] >>`;
    });

    let pdf = '%PDF-1.7\n%\xE2\xE3\xCF\xD3\n';
    const offsets = {};
    const maxObj = 9 + lines.length;
    for (let n = 1; n <= maxObj; n++) {
        if (!objects[n]) continue;
        offsets[n] = Buffer.byteLength(pdf, 'latin1');
        pdf += `${n} 0 obj\n${objects[n]}\nendobj\n`;
    }

    const xrefPos = Buffer.byteLength(pdf, 'latin1');
    let xref = `xref\n0 ${maxObj + 1}\n0000000000 65535 f \n`;
    for (let n = 1; n <= maxObj; n++) {
        xref += `${String(offsets[n] || 0).padStart(10, '0')} 00000 n \n`;
    }
    pdf += xref;
    pdf += `trailer\n<< /Size ${maxObj + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
    return new Uint8Array(Buffer.from(pdf, 'latin1'));
}

module.exports = { buildTaggedPdf, TAGGED_PDF_LAYOUT };
