const assert = require('assert');
const test = require('node:test');
const V = require('../src/shared/pdf-view.js');

test('normalizeRotation: [0,360) aralığına indirger, geçersiz 0', () => {
    assert.strictEqual(V.normalizeRotation(0), 0);
    assert.strictEqual(V.normalizeRotation(90), 90);
    assert.strictEqual(V.normalizeRotation(360), 0);
    assert.strictEqual(V.normalizeRotation(-90), 270);
    assert.strictEqual(V.normalizeRotation(450), 90);
    assert.strictEqual(V.normalizeRotation('180'), 180);
    assert.strictEqual(V.normalizeRotation(NaN), 0);
    assert.strictEqual(V.normalizeRotation(undefined), 0);
    assert.strictEqual(V.normalizeRotation('abc'), 0);
});

test('clampZoom: [0.5, 3.0] aralığına kıstırır, geçersiz 1.0', () => {
    assert.strictEqual(V.clampZoom(1.0), 1.0);
    assert.strictEqual(V.clampZoom(0.1), V.ZOOM_MIN);
    assert.strictEqual(V.clampZoom(99), V.ZOOM_MAX);
    assert.strictEqual(V.clampZoom(NaN), 1.0);
    assert.strictEqual(V.clampZoom(2, 1, 2.5), 2);
    assert.strictEqual(V.clampZoom(9, 1, 2.5), 2.5);
});

// Döndürülmüş PDF'te metin katmanının geometrisi: pdf.js TextLayer, span'e
// --rotate = atan2(tx[1], tx[0]) yazar; tx = viewport.transform × geom.transform.
// Bu test libs/pdf.mjs'teki GERÇEK PageViewport'u kullanır (uydurma formül değil):
// sayfa 90° döndürüldüğünde span'ler 90° döner, 0°'de dönmez. Seçim bu yüzden
// dikine olur; "düz seçiliyor" görüntüsü span'lerin dönmemesinden kaynaklanırdı.
const fs = require('fs');
const path = require('path');

function loadPageViewport() {
    const src = fs.readFileSync(path.join(__dirname, '..', 'libs', 'pdf.mjs'), 'utf8');
    const start = src.indexOf('class PageViewport');
    assert.ok(start >= 0, 'libs/pdf.mjs içinde "class PageViewport" bulunamadı');
    // Gövdeyi süslü parantez eşleştirmesiyle çıkar: pdf.js sürümleri arası sınıf
    // sırası değişebiliyor (5.7'de PageViewport, RenderingCancelledException'dan
    // önceydi; 6.x'te ters) — komşu sınıfa bağlı kesim kırılgandı.
    let depth = 0;
    let end = -1;
    for (let i = src.indexOf('{', start); i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}' && --depth === 0) { end = i + 1; break; }
    }
    assert.ok(end > start, 'PageViewport sınıf gövdesi çıkarılamadı');
    return new Function(src.slice(start, end) + '; return PageViewport;')();
}

// pdf.js Util.transform (matris çarpımı)
function mul(m1, m2) {
    return [
        m1[0] * m2[0] + m1[2] * m2[1],
        m1[1] * m2[0] + m1[3] * m2[1],
        m1[0] * m2[2] + m1[2] * m2[3],
        m1[1] * m2[2] + m1[3] * m2[3],
        m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
        m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
    ];
}

function spanRotate(PageViewport, rotation) {
    const vp = new PageViewport({
        viewBox: [0, 0, 595, 842], scale: 1, rotation, userUnit: 1, offsetX: 0, offsetY: 0,
    });
    // Yatay metin parçası (12pt): pdf uzayında [12, 0, 0, 12, x, y]
    const tx = mul(vp.transform, [12, 0, 0, 12, 100, 700]);
    const deg = Math.atan2(tx[1], tx[0]) * 180 / Math.PI;
    return { deg: ((Math.round(deg) % 360) + 360) % 360, width: Math.round(vp.width), height: Math.round(vp.height) };
}

test('döndürme: metin katmanı span açısı sayfa döndürmesiyle döner (dikine seçim)', () => {
    const PV = loadPageViewport();
    const flat = spanRotate(PV, 0);
    assert.deepStrictEqual(flat, { deg: 0, width: 595, height: 842 }, '0° sayfada span dönmemeli');
    const right = spanRotate(PV, 90);
    assert.deepStrictEqual(right, { deg: 90, width: 842, height: 595 }, '90° sayfada span 90° dönmeli');
    const upside = spanRotate(PV, 180);
    assert.deepStrictEqual(upside, { deg: 180, width: 595, height: 842 }, '180° sayfada span ters dönmeli');
    const left = spanRotate(PV, 270);
    assert.deepStrictEqual(left, { deg: 270, width: 842, height: 595 }, '270° sayfada span -90° (270°) dönmeli');
});

test('döndürme: uygulama açısı normalize edilir ve text layer ile aynı kaynaktan gelir', () => {
    const PV = loadPageViewport();
    // PdfViewer.rotateRight/rotateLeft SharedPdfView.normalizeRotation kullanır; pdf.js de
    // negatif açıyı kendi içinde [0,360)'a indirger. İkisi aynı sonucu vermeli.
    for (const raw of [-90, -180, -270, -450, 450]) {
        const norm = V.normalizeRotation(raw);
        const spanDeg = spanRotate(PV, raw).deg;
        assert.strictEqual(spanDeg, norm, `${raw}° için span açısı ${spanDeg}, beklenen ${norm}`);
    }
});
