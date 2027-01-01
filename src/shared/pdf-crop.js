// Taranmış PDF kenar kırpma (crop) — SAF mantık (UMD: window.SharedPdfCrop +
// module.exports; testler doğrudan içe aktarır, tarayıcı/Electron gerekmez).
//
// Model: kitap başına tek kırpma, dört yüzde (top,right,bottom,left) — sayfa
// uzayında (rotasyonsuz) oranlar. Depolama biçimi "2.5,1,3,0.5" (tags deseni:
// virgülle tek dize; boş = kırpma yok). Rotasyon değişince rotateCrop ile
// dönüştürülür — kırpma ASLA rotasyonlu uzayda saklanmaz (pdf-viewer deseni).
//
// Algılama (computePageCrop) muhafazakâr tasarımlı:
//   1. Arkaplan sınıflanması köşe örneklemesiyle: dört köşenin ORTALAMA rengi
//      açık (tüm kanallar >= LIGHT_MIN) ise BEYAZ kağıt, koyu (tüm kanallar
//      <= DARK_MAX) ise SİYAH zemin; karışık/fotoğraflar → null (kırpma riskli).
//   2. Eşik TOLERANCE ile: ortalama kağıt renginden kanal başına en fazla
//      TOLERANCE uzaklıktaki piksel "arkaplan" sayılır — tarama gürültüsü,
//      krem kağıt ve hafif lekeler arkaplan sayılır (katı 200/60 eşikleri
//      gürültülü taramalarda kenarı "içerik" sanıp kırpmayı engellerdi).
//   3. Her kenardan içe: satır/sütun en az MARGIN_RATIO oranında arkaplan
//      pikseli taşıyorsa "kenar" sayılır. Metin satırları glif pikselleri
//      nedeniyle bu eşiği asla geçmez (tipik metin satırı ~%70-85 arkaplan).
//   4. Üst sınırlar: taraf başına MAKS_KIRPMA oranı; içerik alanı min.
//      MIN_ICERIK oranının altına düşerse veya DÖRT taraf da tavana vurursa
//      (sayfa büyük ölçüde tek ton) → null. Yanlılık bilinçli: yanlış kırpma
//      (içerik kaybı) yanlış kırpamamaktan kötüdür — eşikler içeriği
//      koruyacak şekilde ayarlı.
//
// Gece modu CSS invert'i canvas piksellerini DEĞİŞTİRMEZ → algılama daima
// orijinal render'dan yapılır (invert view-only'dır).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedPdfCrop = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const LIGHT_MIN = 200;    // ortalama kanal >= bu değer → açık (beyaz) kağıt
    const DARK_MAX = 60;      // ortalama kanal <= bu değer → koyu (siyah) zemin
    const CORNER = 10;        // köşe örneklemesi kenar uzunluğu (px)
    const SPREAD_GATE = 64;   // köşe renk dağılımı tavanı: bu kadar geniş dağılım =
                              // fotoğrafik karışım → arkaplan sınıflanması güvenilmez
    const TOLERANCE = 48;     // arkaplan sayılma toleransı (kağıt renginden kanal farkı)
    const MARGIN_RATIO = 0.97; // satır/sütun "kenar" sayılma arkaplan oranı
    const MAKS_KIRPMA = 0.45;  // taraf başına azami kırpma oranı
    const MIN_ICERIK = 0.25;   // kalan içerik alanının azami oranı (boyut başına)
    const MAKS_YUZDE = 45;     // depolama: taraf başına azami yüzde
    const DETECT_SCALE = 0.5;  // algılama render ölçeği (oranlar ölçek-değişmez;
                               // düşük ölçek = anti-aliasing yaygınlığı artar = muhafazakâr)

    function classifyMean(r, g, b) {
        if (r >= LIGHT_MIN && g >= LIGHT_MIN && b >= LIGHT_MIN) return 'light';
        if (r <= DARK_MAX && g <= DARK_MAX && b <= DARK_MAX) return 'dark';
        return null;
    }

    // Dört köşeden ortalama renk + güvenilirlik: köşe renk dağılımı darse
    // (SPREAD_GATE) sınıflama güvenilir; fotoğrafik karışımda null → kırpma yok.
    function detectBackground(rgba, width, height) {
        const c = Math.min(CORNER, Math.floor(Math.min(width, height) / 4));
        if (c < 2) return null;
        let rs = 0; let gs = 0; let bs = 0;
        let minR = 255; let minG = 255; let minB = 255;
        let maxR = 0; let maxG = 0; let maxB = 0;
        let total = 0;
        const corners = [
            [0, 0], [width - c, 0], [0, height - c], [width - c, height - c],
        ];
        for (const [ox, oy] of corners) {
            for (let y = oy; y < oy + c; y++) {
                for (let x = ox; x < ox + c; x++) {
                    const i = (y * width + x) * 4;
                    const r = rgba[i]; const g = rgba[i + 1]; const b = rgba[i + 2];
                    rs += r; gs += g; bs += b;
                    if (r < minR) minR = r; if (r > maxR) maxR = r;
                    if (g < minG) minG = g; if (g > maxG) maxG = g;
                    if (b < minB) minB = b; if (b > maxB) maxB = b;
                    total++;
                }
            }
        }
        if (!total) return null;
        // Köşe dağılımı genişse (fotoğraf/karışık kenar) sınıflama güvenilmez.
        if ((maxR - minR) > SPREAD_GATE || (maxG - minG) > SPREAD_GATE || (maxB - minB) > SPREAD_GATE) return null;
        const mr = Math.round(rs / total); const mg = Math.round(gs / total); const mb = Math.round(bs / total);
        if (!classifyMean(mr, mg, mb)) return null;
        return { r: mr, g: mg, b: mb };
    }

    // Tek sayfa: piksel verisinden kırpma oranları {top,right,bottom,left} (0-1)
    // veya null (kırpma yok / belirsiz sayfa). rgba: Uint8ClampedArray (Image.data).
    function computePageCrop(rgba, width, height) {
        if (!rgba || !(width > 0) || !(height > 0) || rgba.length < width * height * 4) return null;
        const bg = detectBackground(rgba, width, height);
        if (!bg) return null;
        const { r: br, g: bgg, b: bb } = bg;
        const isBg = (r, g, b) =>
            Math.abs(r - br) <= TOLERANCE && Math.abs(g - bgg) <= TOLERANCE && Math.abs(b - bb) <= TOLERANCE;

        // Satır/sütun arkaplan oranları (tek geçiş).
        const rowBg = new Float64Array(height);
        const colBg = new Float64Array(width);
        for (let y = 0; y < height; y++) {
            let bgCount = 0;
            for (let x = 0; x < width; x++) {
                const i = (y * width + x) * 4;
                if (isBg(rgba[i], rgba[i + 1], rgba[i + 2])) {
                    bgCount++;
                    colBg[x]++;
                }
            }
            rowBg[y] = bgCount / width;
        }

        const maxTop = Math.floor(height * MAKS_KIRPMA);
        const maxBottom = Math.floor(height * MAKS_KIRPMA);
        const maxLeft = Math.floor(width * MAKS_KIRPMA);
        const maxRight = Math.floor(width * MAKS_KIRPMA);

        let top = 0;
        while (top < maxTop && rowBg[top] >= MARGIN_RATIO) top++;
        let bottom = 0;
        while (bottom < maxBottom && rowBg[height - 1 - bottom] >= MARGIN_RATIO) bottom++;
        let left = 0;
        while (left < maxLeft && colBg[left] / height >= MARGIN_RATIO) left++;
        let right = 0;
        while (right < maxRight && colBg[width - 1 - right] / height >= MARGIN_RATIO) right++;

        // Dejenerat korumaları: içerik çok küçükse veya her dört taraf tavandaysa
        // (sayfa büyük ölçüde tek ton) kırpma güvenli değil.
        const contentH = height - top - bottom;
        const contentW = width - left - right;
        if (contentH < height * MIN_ICERIK || contentW < width * MIN_ICERIK) return null;
        if (top >= maxTop && bottom >= maxBottom && left >= maxLeft && right >= maxRight) return null;
        if (!top && !bottom && !left && !right) return null;

        return { top: top / height, right: right / width, bottom: bottom / height, left: left / width };
    }

    // Kitap seviyesi: örnek sayfa kırpmalarından taraf başına MEDYAN (outlier
    // sayfalar — damga/marginalia — dengeyi bozmasın). Yarıdan fazlası null ise
    // (çoğu sayfa kırpılamıyor) → null.
    function computeBookCrop(pageCrops) {
        const all = pageCrops || [];
        const list = all.filter(Boolean);
        if (!list.length) return null;
        if (list.length < all.length / 2) return null;
        const med = (side) => {
            const vals = list.map((c) => c[side]).sort((a, b) => a - b);
            return vals[Math.floor(vals.length / 2)];
        };
        const crop = { top: med('top'), right: med('right'), bottom: med('bottom'), left: med('left') };
        if (!crop.top && !crop.right && !crop.bottom && !crop.left) return null;
        return crop;
    }

    // Rotasyon eşlemesi: kırpma SAYFA uzayında saklanır; görüntülenen
    // rotasyona (0/90/180/270, pdf.js saat-yönü) göre kenar adları permütasy
    // edilir. Oranlar kendi kenar boyutuna göre olduğundan değerler taşınmaz,
    // yalnız adlar döner: 90° saat-yönü döndürmede sayfanın üst kenarı
    // görüntünün SAĞ kenarına, sol kenarı ÜST kenarına düşer.
    // (Eşleme test/pdf-crop.test.js içinde gerçek pdf.js viewport math'i ile
    // kanıtlıdır — bellek konvansiyonuna güvenilmez.)
    function rotateCrop(crop, rotation) {
        if (!crop) return null;
        const r = ((Math.round((rotation || 0) / 90) * 90) % 360 + 360) % 360;
        switch (r) {
            case 90: return { top: crop.left, right: crop.top, bottom: crop.right, left: crop.bottom };
            case 180: return { top: crop.bottom, right: crop.left, bottom: crop.top, left: crop.right };
            case 270: return { top: crop.right, right: crop.bottom, bottom: crop.left, left: crop.top };
            default: return { top: crop.top, right: crop.right, bottom: crop.bottom, left: crop.left };
        }
    }

    // Depolama: oranlar (0-1) → "top,right,bottom,left" YÜZDE (1 ondalık);
    // geçersiz → ''. İç mantık daima oranla çalışır; yüzde yalnız depolama
    // biçimidir (okunabilirlik — tags deseniyle aynı ruh).
    function formatCrop(crop) {
        if (!crop) return '';
        const parts = [crop.top, crop.right, crop.bottom, crop.left].map((v) => {
            const n = Number(v) * 100;
            if (!Number.isFinite(n) || n < 0 || n > MAKS_YUZDE) return null;
            return String(Math.round(n * 10) / 10);
        });
        if (parts.some((p) => p === null)) return '';
        return parts.join(',');
    }

    // Ayrıştırma: yüzde → oran (0-1). Geçersiz/eksik/aralık dışı/tümü-sıfır
    // → null (kırpma yok).
    function parseCrop(str) {
        if (typeof str !== 'string' || !str.trim()) return null;
        const parts = str.split(',').map((p) => Number(p.trim()));
        if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
        if (parts.some((n) => n < 0 || n > MAKS_YUZDE)) return null;
        if (parts.every((n) => n === 0)) return null;
        return { top: parts[0] / 100, right: parts[1] / 100, bottom: parts[2] / 100, left: parts[3] / 100 };
    }

    // Dış yüzey en küçük: fonksiyonlar + test/viewer'ın kullandığı üç sabit.
    // LIGHT_MIN/DARK_MAX/MAKS_KIRPMA/MIN_ICERIK/MAKS_YUZDE iç sabitlerdir
    // (hiçbir tüketici içe aktarmıyor — yüzey küçüklüğü = bakım küçüklüğü).
    return {
        computePageCrop, computeBookCrop, rotateCrop, formatCrop, parseCrop,
        TOLERANCE, MARGIN_RATIO, DETECT_SCALE,
    };
});