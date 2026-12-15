// Vurgulu PDF'in dış okuyucularda da gerçek Highlight annotasyonu taşıdığını
// doğrular: pdf-lib geri okuma (her zaman) + pypdf (varsa) + Ghostscript render
// piksel denetimi (varsa). Araç yoksa o katman atlanır, yapı denetimi kalır.
const assert = require('node:assert');
const test = require('node:test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { PDFDocument, StandardFonts, PDFName, PDFDict } = require('pdf-lib');
const { createAnnotatedPdf } = require('../src/main/annotated-pdf.js');

async function makeAnnotatedFixture() {
    const src = await PDFDocument.create();
    const font = await src.embedFont(StandardFonts.Helvetica);
    const page = src.addPage([595, 842]);
    page.drawText('Dis okuyucu vurgu testi metni', { x: 50, y: 700, size: 14, font });
    const srcBytes = await src.save();
    return createAnnotatedPdf(srcBytes, {
        title: 'Test',
        annotations: [
            { page: 1, rects: [{ x: 50, y: 695, width: 180, height: 20, color: 'yellow' }] },
            { page: 1, rects: [{ x: 50, y: 650, width: 120, height: 18, color: 'green' }] },
        ],
        summary: [
            { page: 1, number: 1, text: 'vurgu metni', note: 'notum var' },
            { page: 1, number: 2, text: 'ikinci vurgu', note: '' },
        ],
    });
}

test('vurgulu PDF gerçek Highlight annotasyonları taşır (pdf-lib geri okuma)', async () => {
    const out = await makeAnnotatedFixture();
    const doc = await PDFDocument.load(out);
    const pages = doc.getPages();
    const annots = pages[0].node.Annots();
    assert.ok(annots, '/Annots dizisi yok');
    assert.strictEqual(annots.size(), 2);
    const first = annots.lookup(0, PDFDict);
    assert.strictEqual(first.lookup(PDFName.of('Subtype')).decodeText(), 'Highlight');
    const rect = first.lookup(PDFName.of('Rect')).asArray().map((n) => Number(n.asNumber()));
    assert.deepStrictEqual(rect, [50, 695, 230, 715]);
    const contents = first.lookup(PDFName.of('Contents')).decodeText();
    assert.ok(contents.includes('vurgu metni') && contents.includes('notum var'),
        `Contents eksik: ${contents}`);
    const quad = first.lookup(PDFName.of('QuadPoints')).asArray();
    assert.strictEqual(quad.length, 8);
    const second = annots.lookup(1, PDFDict);
    assert.strictEqual(second.lookup(PDFName.of('Subtype')).decodeText(), 'Highlight');
});

test('dış okuyucu (pypdf) annotasyonları görür', async (t) => {
    const probe = spawnSync('python3', ['-c', 'import pypdf'], { encoding: 'utf8' });
    if (probe.status !== 0) { t.skip('pypdf yok, dış Python denetimi atlandı'); return; }
    const out = await makeAnnotatedFixture();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'annot-ext-'));
    try {
        const file = path.join(dir, 'vurgulu.pdf');
        fs.writeFileSync(file, out);
        const script = [
            'import json,sys',
            'from pypdf import PdfReader',
            'r=PdfReader(sys.argv[1])',
            'rows=[]',
            'for p in r.pages:',
            '    annots=p.get("/Annots") or []',
            '    for a in annots:',
            '        o=a.get_object()',
            '        rows.append({"subtype":str(o.get("/Subtype")),"rect":[float(x) for x in o.get("/Rect")],"contents":str(o.get("/Contents") or "")})',
            'print(json.dumps(rows))',
        ].join('\n');
        const run = spawnSync('python3', ['-c', script, file], { encoding: 'utf8' });
        assert.strictEqual(run.status, 0, run.stderr);
        const rows = JSON.parse(run.stdout.trim());
        assert.strictEqual(rows.length, 2);
        assert.strictEqual(rows[0].subtype, '/Highlight');
        assert.deepStrictEqual(rows[0].rect, [50, 695, 230, 715]);
        assert.ok(rows[0].contents.includes('vurgu metni'));
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('Ghostscript renderında vurgulanan alan sarı görünür', async (t) => {
    const probe = spawnSync('gs', ['--version'], { encoding: 'utf8' });
    if (probe.status !== 0) { t.skip('gs yok, piksel denetimi atlandı'); return; }
    const out = await makeAnnotatedFixture();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'annot-ext-'));
    try {
        const file = path.join(dir, 'vurgulu.pdf');
        const ppm = path.join(dir, 'out.ppm');
        fs.writeFileSync(file, out);
        const run = spawnSync('gs', [
            '-dNOPAUSE', '-dBATCH', '-sDEVICE=ppmraw', '-r72', '-dFirstPage=1', '-dLastPage=1',
            `-sOutputFile=${ppm}`, file,
        ], { encoding: 'utf8', timeout: 60000 });
        assert.strictEqual(run.status, 0, run.stderr);
        const data = fs.readFileSync(ppm);
        // PPM başlığı: P6, yorum satırları atlanır, sonra genişlik/yükseklik/maxval.
        let idx = 0;
        const tokens = [];
        while (tokens.length < 4) {
            while (data[idx] === 0x23) { idx = data.indexOf(0x0a, idx) + 1; }
            if (/\s/.test(String.fromCharCode(data[idx]))) { idx += 1; continue; }
            const start = idx;
            while (idx < data.length && !/\s/.test(String.fromCharCode(data[idx]))) idx += 1;
            tokens.push(data.toString('ascii', start, idx));
        }
        idx += 1;
        const [magic, wText, hText] = tokens;
        assert.strictEqual(magic, 'P6');
        const w = Number(wText);
        const h = Number(hText);
        const pix = data.subarray(idx);
        const yellowAt = (x, y) => {
            const i = (y * w + x) * 3;
            return pix[i] > 200 && pix[i + 1] > 200 && pix[i + 2] < 215;
        };
        let inRect = 0;
        for (let y = h - 715; y <= h - 695; y++) {
            for (let x = 50; x <= 230; x++) if (yellowAt(x, y)) inRect += 1;
        }
        let control = 0;
        for (let y = 10; y <= 30; y++) {
            for (let x = 400; x <= 580; x++) if (yellowAt(x, y)) control += 1;
        }
        assert.ok(inRect > 500, `vurgu alanında sarı piksel yetersiz: ${inRect}`);
        assert.strictEqual(control, 0, `kontrol köşesinde sarı piksel var: ${control}`);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
