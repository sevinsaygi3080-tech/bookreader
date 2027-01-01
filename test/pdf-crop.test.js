// pdf-crop: taranmış PDF kenar kırpma algılama (saf piksel mantığı) + rotasyon
// eşlemesi. Gerekçe: kırpma YANLIŞ yapılırsa içerik kaybı olur — algılama
// muhafazakâr eşiklerle çalışır ve bu testler hem algılamayı hem de rotasyon
// konvansiyonunu kanıtlar. Rotasyon eşlemesi belleğe değil, GERÇEK pdf.js
// viewport math'ine karşı sabitlenir (pdf-link-service.test.js deseni).
const assert = require('assert');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const {
    computePageCrop, computeBookCrop, rotateCrop, formatCrop, parseCrop,
    TOLERANCE, MARGIN_RATIO,
} = require('../src/shared/pdf-crop.js');
const { buildLinkPdf } = require('./pdf-fixtures.js');

const PDF_PATH = path.join(__dirname, '..', 'libs', 'pdf.mjs');

// ---------- Sentetik sayfa üreticileri ----------

function makePage(width, height, color) {
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < rgba.length; i += 4) {
        rgba[i] = color[0]; rgba[i + 1] = color[1]; rgba[i + 2] = color[2]; rgba[i + 3] = 255;
    }
    return rgba;
}

function paintRect(rgba, width, height, x0, y0, x1, y1, color) {
    for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
            const i = (y * width + x) * 4;
            rgba[i] = color[0]; rgba[i + 1] = color[1]; rgba[i + 2] = color[2];
        }
    }
}

const W = 200;
const H = 300;
const WHITE = [255, 255, 255];
const INK = [20, 20, 20];
// İç blok: sol/sağ %20, üst/alt %30 kenar boşluğu (tam sayı oranlar).
const BLOCK = [40, 90, 160, 210]; // x0,y0,x1,y1
const EXPECTED_BLOCK = { top: 0.3, right: 0.2, bottom: 0.3, left: 0.2 };

// ---------- Algılama: temel vaka ----------

test('computePageCrop: beyaz sayfa + ortada koyu blok → tam oran kırpması', () => {
    const rgba = makePage(W, H, WHITE);
    paintRect(rgba, W, H, BLOCK[0], BLOCK[1], BLOCK[2], BLOCK[3], INK);
    assert.deepStrictEqual(computePageCrop(rgba, W, H), EXPECTED_BLOCK);
});

test('computePageCrop: siyah zemin + açık blok (ters kontrast) → aynı oranlar', () => {
    const rgba = makePage(W, H, [10, 10, 10]);
    paintRect(rgba, W, H, BLOCK[0], BLOCK[1], BLOCK[2], BLOCK[3], [240, 240, 240]);
    assert.deepStrictEqual(computePageCrop(rgba, W, H), EXPECTED_BLOCK);
});

test('computePageCrop: krem kağıt + tolere edilen gürültü → kırpma yine bulunur', () => {
    // Tarama gürültüsü simülasyonu: kenarlarda %5 yoğunlukta, kağıt renginden
    // TOLERANCE içinde ama KATI eşikten (LIGHT_MIN) uzak lekeler. Katı eşik
    // bunları "içerik" sanıp satırı eşiğin altına düşürürdü; tolerans kurtarır.
    const paper = [235, 230, 215];
    const speck = [190, 188, 175]; // kağıttan fark: 45/42/40 ≤ TOLERANCE(48); hepsi < LIGHT_MIN(200)
    assert.ok(Math.abs(speck[0] - paper[0]) <= TOLERANCE);
    assert.ok(speck[0] < 200, 'leke katı LIGHT_MIN eşigini geçmemeli (test ayırıcı olmalı)');
    const rgba = makePage(W, H, paper);
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const inBlock = x >= BLOCK[0] && x < BLOCK[2] && y >= BLOCK[1] && y < BLOCK[3];
            if (!inBlock && x % 20 === 0) paintRect(rgba, W, H, x, y, x + 1, y + 1, speck);
        }
    }
    paintRect(rgba, W, H, BLOCK[0], BLOCK[1], BLOCK[2], BLOCK[3], [30, 30, 30]);
    assert.deepStrictEqual(computePageCrop(rgba, W, H), EXPECTED_BLOCK);
});

// ---------- Algılama: reddetme korumaları ----------

test('computePageCrop: karışık/fotoğrafik köşeler → null (belirsiz arkaplan)', () => {
    const rgba = makePage(W, H, WHITE);
    // Köşeler zıt tonda: dağılım geniş → sınıflama güvenilmez.
    paintRect(rgba, W, H, 0, 0, 60, 60, INK);
    paintRect(rgba, W, H, W - 60, H - 60, W, H, INK);
    paintRect(rgba, W, H, BLOCK[0], BLOCK[1], BLOCK[2], BLOCK[3], [128, 128, 128]);
    assert.strictEqual(computePageCrop(rgba, W, H), null);
});

test('computePageCrop: tümü beyaz sayfa → null (dejenerat tek ton)', () => {
    const rgba = makePage(W, H, WHITE);
    assert.strictEqual(computePageCrop(rgba, W, H), null);
});

test('computePageCrop: içerik tüm sayfayı kaplıyorsa → null (kırılacak kenar yok)', () => {
    const rgba = makePage(W, H, WHITE);
    paintRect(rgba, W, H, 0, 0, W, H, INK);
    assert.strictEqual(computePageCrop(rgba, W, H), null);
});

test('computePageCrop: içerik MIN_ICERIK altına düşüyorsa → null (yanlış kırpma koruması)', () => {
    const rgba = makePage(W, H, WHITE);
    // Küçük blok: dört taraf da neredeyse tavan → kalan içerik çok küçük.
    paintRect(rgba, W, H, 80, 130, 120, 170, INK);
    assert.strictEqual(computePageCrop(rgba, W, H), null);
});

test('computePageCrop: geçersiz girdi → null (asla fırlatmaz)', () => {
    assert.strictEqual(computePageCrop(null, W, H), null);
    assert.strictEqual(computePageCrop(new Uint8ClampedArray(10), W, H), null); // kısa tampon
    assert.strictEqual(computePageCrop(new Uint8ClampedArray(W * H * 4), 0, H), null);
    assert.strictEqual(computePageCrop(new Uint8ClampedArray(W * H * 4), W, -1), null);
});

test('computePageCrop: MARGIN_RATIO eşiği — metin satırı glifleri kenar sayılmaz', () => {
    // Tipik metin satırı ~%70-85 arkaplan taşır; MARGIN_RATIO=0.97 eşiğinin
    // altında → satır "kenar" sayılmamalı. Bloğun hemen dışındaki satırlar
    // kırpılmaya dahil edilmez (içerik koruması).
    const rgba = makePage(W, H, WHITE);
    // Üst kenar boşluğu 10 satır, sonra %35 kapalı "metin" bandı:
    for (let x = 0; x < W; x++) {
        if (x % 3 !== 0) paintRect(rgba, W, H, x, 10, x + 1, 30, INK); // ~%67 glif
    }
    const crop = computePageCrop(rgba, W, H);
    assert.ok(crop, 'kırpma bulunmalı');
    assert.ok(crop.top <= 10 / H + 1e-9, `metin bandı kırpılamaz: top=${crop.top}`);
    assert.ok(MARGIN_RATIO > 0.9, 'eşik gevşetilmemeli (test bu sabite bağlı)');
});

// ---------- Kitap seviyesi ----------

test('computeBookCrop: outlier sayfa (damga) medyanla dengelenir', () => {
    const crops = [
        { top: 0.1, right: 0.1, bottom: 0.1, left: 0.1 },
        { top: 0.45, right: 0.45, bottom: 0.45, left: 0.45 }, // damga/marginalia outlier
        { top: 0.12, right: 0.12, bottom: 0.12, left: 0.12 },
    ];
    const crop = computeBookCrop(crops);
    assert.deepStrictEqual(crop, { top: 0.12, right: 0.12, bottom: 0.12, left: 0.12 });
});

test('computeBookCrop: çoğunluk null → null; hepsi null → null; boş → null', () => {
    const c = { top: 0.1, right: 0.1, bottom: 0.1, left: 0.1 };
    assert.strictEqual(computeBookCrop([c, null, null, null]), null); // 1 < 4/2
    assert.strictEqual(computeBookCrop([null, null]), null);
    assert.strictEqual(computeBookCrop([]), null);
    assert.strictEqual(computeBookCrop(null), null);
});

test('computeBookCrop: sıfır kırpma medyanı → null (kaydedilecek bir şey yok)', () => {
    const zero = { top: 0, right: 0, bottom: 0, left: 0 };
    assert.strictEqual(computeBookCrop([zero, zero, zero]), null);
});

// ---------- Depolama biçimi ----------

test('formatCrop/parseCrop: oran ↔ yüzde gidiş-dönüş', () => {
    const ratios = { top: 0.025, right: 0.01, bottom: 0.03, left: 0.005 };
    const str = formatCrop(ratios);
    assert.strictEqual(str, '2.5,1,3,0.5');
    assert.deepStrictEqual(parseCrop(str), ratios);
});

test('parseCrop: geçersiz/eksik/aralık dışı/tümü-sıfır → null', () => {
    assert.strictEqual(parseCrop(''), null);
    assert.strictEqual(parseCrop(null), null);
    assert.strictEqual(parseCrop('1,2'), null);
    assert.strictEqual(parseCrop('1,2,3,abc'), null);
    assert.strictEqual(parseCrop('-1,0,0,0'), null);
    assert.strictEqual(parseCrop('46,0,0,0'), null); // MAKS_YUZDE üstü
    assert.strictEqual(parseCrop('0,0,0,0'), null);
});

test('formatCrop: oran MAKS_YUZDE üstündeyse → "" (kaydetme reddi)', () => {
    assert.strictEqual(formatCrop({ top: 0.5, right: 0, bottom: 0, left: 0 }), '');
    assert.strictEqual(formatCrop(null), '');
});

// ---------- Rotasyon eşlemesi ----------

test('rotateCrop: kenar permütasyonları (sayfa uzayı → görüntü uzayı)', () => {
    const c = { top: 0.1, right: 0.2, bottom: 0.3, left: 0.4 };
    assert.deepStrictEqual(rotateCrop(c, 0), c);
    assert.deepStrictEqual(rotateCrop(c, 90), { top: 0.4, right: 0.1, bottom: 0.2, left: 0.3 });
    assert.deepStrictEqual(rotateCrop(c, 180), { top: 0.3, right: 0.4, bottom: 0.1, left: 0.2 });
    assert.deepStrictEqual(rotateCrop(c, 270), { top: 0.2, right: 0.3, bottom: 0.4, left: 0.1 });
    assert.deepStrictEqual(rotateCrop(c, -90), rotateCrop(c, 270), 'negatif rotasyon normalize edilir');
    assert.deepStrictEqual(rotateCrop(c, 450), rotateCrop(c, 90), '360+ normalize edilir');
    assert.strictEqual(rotateCrop(null, 90), null);
});

test('rotateCrop: permütasyon GERÇEK pdf.js viewport math ile kanıtlı', async () => {
    // Konvansiyon iddiası: pdf.js rotation saat-yönüdür; 90°'de sayfanın üst
    // kenarı görüntünün SAĞ kenarına düşer. Bu test edge noktalarını gerçek
    // viewport'a çevirerek permütasyonu bağımsız doğrular — rotateCrop
    // yanlışsa bu test KIRMIZIya düşer (belleğe güvenmeyeiz).
    const pdfjs = await import(PDF_PATH);
    const bytes = await buildLinkPdf();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1, rotation: 0 });
    const pw = base.width;
    const ph = base.height;

    // User-space (PDF: sol-alt orijin, y yukarı) kenar-ortası noktaları.
    const edgePoints = {
        top: [pw / 2, ph - 1],
        right: [pw - 1, ph / 2],
        bottom: [pw / 2, 1],
        left: [1, ph / 2],
    };
    const expected = {
        0: { top: 'top', right: 'right', bottom: 'bottom', left: 'left' },
        90: { top: 'right', right: 'bottom', bottom: 'left', left: 'top' },
        180: { top: 'bottom', right: 'left', bottom: 'top', left: 'right' },
        270: { top: 'left', right: 'top', bottom: 'right', left: 'bottom' },
    };
    for (const r of [0, 90, 180, 270]) {
        const vp = page.getViewport({ scale: 1, rotation: r });
        for (const [edge, pt] of Object.entries(edgePoints)) {
            const [vx, vy] = vp.convertToViewportPoint(pt[0], pt[1]);
            const side = vx > vp.width * 0.95 ? 'right'
                : vx < vp.width * 0.05 ? 'left'
                    : vy > vp.height * 0.95 ? 'bottom'
                        : vy < vp.height * 0.05 ? 'top' : null;
            assert.ok(side, `rot ${r}: sayfa ${edge} kenarı hiçbiri değil (${vx},${vy})`);
            assert.strictEqual(side, expected[r][edge],
                `rot ${r}: sayfa ${edge} kenarı görüntüde ${side}; beklenen ${expected[r][edge]}`);
        }
    }
    // rotateCrop çıktı alanları bu kanıtla birebir eşleşmeli.
    const c = { top: 0.1, right: 0.2, bottom: 0.3, left: 0.4 };
    for (const r of [0, 90, 180, 270]) {
        const rotated = rotateCrop(c, r);
        for (const edge of Object.keys(expected[r])) {
            assert.strictEqual(rotated[expected[r][edge]], c[edge],
                `rotateCrop rot ${r}: sayfa ${edge} bandı → görüntü ${expected[r][edge]}`);
        }
    }
    page.cleanup();
});