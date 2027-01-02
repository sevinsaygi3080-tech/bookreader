// PDF test fixture'ları — saf pdf-lib üretimi (birim testler ve duman testi aynı
// kaynağı kullanır; repo'ya ikili dosya girmez, koşum anında ~1 KB üretilir):
// - buildCjkPdf: non-embedded Type0 (CIDFontType0) + UniCNS-UCS2-H encoding →
//   cmaps metin çıkarımı yolu ("中文"). Unicode, encoding CMap'ten geldiği için
//   font dosyası gerekmez (Node probe ile doğrulandı, 2026-12-31).
// - buildLinkPdf: 2 sayfa; 1. sayfada 3 link annotation'ı:
//   iç /Dest (→ sayfa 2 /Fit), harici /URI ve named action (/S /Named /N
//   /GoToNextPage — worker serileştirme şekli: action ad dizesi döner).
// - buildScannedPdf: taranmış sayfa benzeri — beyaz kağıt üzerinde koyu içerik
//   bloğu. Kenar boşlukları ASİMETRİK (sol ~%6.7, sağ ~%15.8, üst ~%14.5, alt
//   ~%9.5) — bilinçli: rotasyon eşlemesi (rotateCrop) gözlenebilir olsun.
//   90° döndürmede görüntüdeki sol ofset, sayfa uzayındaki ALT kenardan
//   türemeli; simetrik fixture'da doğru/yanlış eşleme ayırt edilemezdi.
//   Sürekli blok (anti-aliasing gürültüsü yok, oranlar deterministik).
'use strict';
const {
    PDFDocument, PDFName, PDFRawStream, PDFNumber, PDFString, rgb,
} = require('pdf-lib');

function rectOf(doc, x, y, w, h) {
    return doc.context.obj([
        PDFNumber.of(x), PDFNumber.of(y), PDFNumber.of(x + w), PDFNumber.of(y + h),
    ]);
}

function zeroBorder(doc) {
    return doc.context.obj([PDFNumber.of(0), PDFNumber.of(0), PDFNumber.of(0)]);
}

async function buildCjkPdf() {
    const doc = await PDFDocument.create();
    const page = doc.addPage([595, 842]);

    const cidFont = doc.context.obj({
        Type: 'Font', Subtype: 'CIDFontType0',
        BaseFont: PDFString.of('FixtureCJK'),
        CIDSystemInfo: doc.context.obj({
            Registry: PDFString.of('Adobe'), Ordering: PDFString.of('CNS1'), Supplement: PDFNumber.of(0),
        }),
        DW: PDFNumber.of(1000),
        FontDescriptor: doc.context.obj({
            Type: 'FontDescriptor', Flags: PDFNumber.of(4),
            FontBBox: doc.context.obj([PDFNumber.of(0), PDFNumber.of(-200), PDFNumber.of(1000), PDFNumber.of(800)]),
            ItalicAngle: PDFNumber.of(0), Ascent: PDFNumber.of(800), Descent: PDFNumber.of(-200),
            CapHeight: PDFNumber.of(600), StemV: PDFNumber.of(80),
        }),
    });
    const cidRef = doc.context.register(cidFont);
    const type0 = doc.context.obj({
        Type: 'Font', Subtype: 'Type0',
        BaseFont: PDFString.of('FixtureCJK'),
        Encoding: PDFName.of('UniCNS-UCS2-H'),
        DescendantFonts: doc.context.obj([cidRef]),
    });
    const fontRef = doc.context.register(type0);
    page.node.Resources().set(PDFName.of('Font'), doc.context.obj({ F1: fontRef }));

    const content = 'BT /F1 24 Tf 50 700 Td <4E2D6587> Tj ET'; // 中文 (UCS2)
    const stream = PDFRawStream.of(
        doc.context.obj({ Length: PDFNumber.of(content.length) }),
        Buffer.from(content, 'latin1'),
    );
    page.node.set(PDFName.of('Contents'), doc.context.register(stream));
    return Buffer.from(await doc.save());
}

async function buildLinkPdf() {
    const doc = await PDFDocument.create();
    const p1 = doc.addPage([595, 842]);
    const p2 = doc.addPage([595, 842]);
    // Sayfalara metin: boş sayfalar "taranmış sayfa" yolunu (OCR denemesi) tetikler;
    // duman adımında gereksiz değişkenlik üretmesin diye gerçek metin konur.
    const { StandardFonts } = require('pdf-lib');
    const font = await doc.embedFont(StandardFonts.Helvetica);
    p1.drawText('Link Test Page One', { x: 40, y: 760, size: 16, font });
    p2.drawText('Link Test Page Two', { x: 40, y: 760, size: 16, font });

    const annots = [];
    // İç link: /Dest → sayfa 2 /Fit
    annots.push(doc.context.register(doc.context.obj({
        Type: 'Annot', Subtype: 'Link', Rect: rectOf(doc, 50, 700, 150, 20),
        Border: zeroBorder(doc),
        Dest: doc.context.obj([p2.ref, PDFName.of('Fit')]),
    })));
    // Harici link: /URI
    annots.push(doc.context.register(doc.context.obj({
        Type: 'Annot', Subtype: 'Link', Rect: rectOf(doc, 50, 650, 150, 20),
        Border: zeroBorder(doc),
        A: doc.context.obj({ S: 'URI', URI: PDFString.of('https://example.com/page') }),
    })));
    // Named action: /S /Named /N /GoToNextPage (worker: action = ad dizesi)
    annots.push(doc.context.register(doc.context.obj({
        Type: 'Annot', Subtype: 'Link', Rect: rectOf(doc, 50, 600, 150, 20),
        Border: zeroBorder(doc),
        A: doc.context.obj({ S: 'Named', N: 'GoToNextPage' }),
    })));

    p1.node.set(PDFName.of('Annots'), doc.context.obj(annots));
    return Buffer.from(await doc.save());
}

async function buildScannedPdf() {
    const doc = await PDFDocument.create();
    const page = doc.addPage([595, 842]); // A4
    // Taranmış sayfa benzeri: beyaz kağıt + koyu içerik bloğu. ASİMETRİK
    // kenarlar (bkz. dosya başı not): sol 40pt, sağ 95pt, alt 80pt, üst 122pt.
    // Algılama eşiklerinin (MARGIN_RATIO 0.97, MAKS_KIRPMA 0.45, MIN_ICERIK
    // 0.25) hepsini rahat geçsin; oranlar deterministik (sürekli dolgu).
    page.drawRectangle({
        x: 40, y: 80, width: 460, height: 640,
        color: rgb(0.15, 0.15, 0.15),
    });
    return Buffer.from(await doc.save());
}

module.exports = { buildCjkPdf, buildLinkPdf, buildScannedPdf };