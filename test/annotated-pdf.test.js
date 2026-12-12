const assert = require('assert');
const test = require('node:test');
const zlib = require('zlib');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const { createAnnotatedPdf, transliterate } = require('../src/main/annotated-pdf.js');

function decodedContent(doc, pageIndex) {
    const streams = doc.getPage(pageIndex).node.Contents().asArray();
    return streams
        .map(ref => {
            const stream = doc.context.lookup(ref);
            const raw = Buffer.from(stream.getContents());
            try {
                return zlib.inflateSync(raw).toString('latin1');
            } catch (error) {
                return raw.toString('latin1');
            }
        })
        .join('\n');
}

test('Türkçe özet metni Helvetica için sadeleştirilir', () => {
    assert.strictEqual(transliterate('İşğüçö — "tırnak"'), 'Isguco - "tirnak"');
    assert.strictEqual(transliterate('  çok\nsatır  '), 'cok satir');
});

test('Vurgu dikdörtgenleri ve özet sayfası PDF’e eklenir', async () => {
    const source = await PDFDocument.create();
    const font = await source.embedFont(StandardFonts.Helvetica);
    const first = source.addPage([400, 600]);
    first.drawText('birinci sayfa', { x: 40, y: 500, size: 14, font });
    const second = source.addPage([400, 600]);
    second.drawText('ikinci sayfa', { x: 40, y: 500, size: 14, font });
    const sourceBytes = await source.save();

    const output = await createAnnotatedPdf(sourceBytes, {
        title: 'Kitap İş',
        annotations: [
            { page: 1, rects: [{ x: 40, y: 495, width: 80, height: 14, color: 'green', rotate: 90 }] },
            { page: 2, rects: [{ x: 40, y: 495, width: 80, height: 14 }] },
            { page: 99, rects: [{ x: 0, y: 0, width: 10, height: 10 }] },
        ],
        summary: [
            { page: 1, number: 1, text: 'birinci sayfa', note: 'ilk not', label: 'kanıt' },
            { page: 2, number: 0, text: 'ikinci sayfa', note: '' },
        ],
    });

    assert.ok(Buffer.isBuffer(output));
    assert.ok(output.length > sourceBytes.length, 'çıktı kaynaktan büyük olmalı');

    const loaded = await PDFDocument.load(output);
    assert.strictEqual(loaded.getPageCount(), 3, 'özet sayfası eklenmedi');
    assert.strictEqual(loaded.getSubject(), '2 vurgu');
    assert.strictEqual(loaded.getCreator(), 'BookReader');
    assert.match(loaded.getTitle(), /vurgulanmis/);

    // İçerik akışında seçilen renkte dikdörtgen gerçekten çizilmiş olmalı.
    const firstPageContent = decodedContent(loaded, 0);
    assert.match(firstPageContent, /0\.73 0\.96 0\.79 rg/);
    assert.match(firstPageContent, / 1 -1 /, 'döndürülmüş vurgu matrisi yazılmadı');
    assert.match(firstPageContent, /80 14/);
    assert.match(decodedContent(loaded, 1), /1 0\.92 0\.23 rg/);
    // Helvetica metni PDF içinde hex olarak yazılır: "[kanit]"
    assert.match(decodedContent(loaded, 2), /5B6B616E69745D/);
});

// Şifreli gibi davranan en küçük PDF: son trailer'a sahte /Encrypt sözlüğü eklenir
// (pdf-lib yazma tarafı şifreleme desteklemediğinden elle kurulur).
async function makeEncryptedPdfBytes() {
    const source = await PDFDocument.create();
    const font = await source.embedFont(StandardFonts.Helvetica);
    const page = source.addPage([300, 400]);
    page.drawText('gizli metin', { x: 40, y: 300, size: 14, font });
    const text = Buffer.from(await source.save()).toString('latin1');
    const rootRef = (text.match(/\/Root\s+(\d+)\s+\d+\s+R/) || [])[1];
    const xrefPos = (text.match(/startxref\s+(\d+)/) || [])[1];
    const encObj = '99 0 obj\n<< /Filter /Standard /V 1 /R 2 /Length 40 /P -44 '
        + '/O <0000000000000000000000000000000000000000000000000000000000000000> '
        + '/U <0000000000000000000000000000000000000000000000000000000000000000> >>\nendobj\n';
    const tail = encObj
        + `xref\n99 1\n0000000000 00000 n \n`
        + `trailer\n<< /Size 100 /Root ${rootRef} 0 R /Prev ${xrefPos} /Encrypt 99 0 R `
        + `/ID [<abababababababababababababababab><abababababababababababababababab>] >>\n`
        + `startxref\n${text.length + encObj.length}\n%%EOF\n`;
    return Buffer.from(text + tail, 'latin1');
}

test('Şifreli PDF vurgulanarak dışa aktarma reddedilir', async () => {
    const encrypted = await makeEncryptedPdfBytes();
    await assert.rejects(
        () => createAnnotatedPdf(encrypted, { title: 'Şifreli', annotations: [{ page: 1, rects: [{ x: 1, y: 1, width: 5, height: 5 }] }] }),
        /Şifreli PDF vurgulanarak dışa aktarılamaz/
    );
});

test('Şifreli olmayan ama geçersiz PDF reddedilir', async () => {
    await assert.rejects(() => createAnnotatedPdf(Buffer.from('PDF değil')), /PDF/);
});

test('Tek çok uzun kelime özet sarmalamada karakter karakter bölünür', async () => {
    const source = await PDFDocument.create();
    source.addPage([300, 400]);
    const sourceBytes = await source.save();
    const output = await createAnnotatedPdf(sourceBytes, {
        title: 'Uzun Kelime',
        summary: [
            { page: 1, number: 1, text: 'x'.repeat(400), note: 'kısa not' },
            { page: 1, number: 2, text: 'normal metin', note: 'y'.repeat(300) },
        ],
    });
    const loaded = await PDFDocument.load(output);
    assert.ok(loaded.getPageCount() >= 2, 'özet sayfası eklenmedi');
    const summaryText = decodedContent(loaded, loaded.getPageCount() - 1);
    assert.ok(summaryText.length > 0, 'özet içeriği boş olmamalı');
});

test('Özet metni uzun olsa da sayfa taşması yönetilir', async () => {
    const source = await PDFDocument.create();
    source.addPage([300, 400]);
    const sourceBytes = await source.save();
    const summary = Array.from({ length: 120 }, (_, i) => ({
        page: 1,
        number: i + 1,
        text: `uzun vurgu metni ${i + 1} ${'kelime '.repeat(20)}`,
        note: 'not '.repeat(20),
    }));
    const output = await createAnnotatedPdf(sourceBytes, { title: 'Uzun', summary });
    const loaded = await PDFDocument.load(output);
    assert.ok(loaded.getPageCount() > 2, 'özet birden fazla sayfaya yayılmadı');
});
