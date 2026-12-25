// Kitap kapak resiminden dominante renkleri çıkarır ve tema paleti üretir.
// Saf mantık: canvas üzerinden piksel okuma, test edilebilir.
// CSP: herhangi bir unsafe-inline kullanmaz, sadece style üzerinden renk uygular.
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const api = factory();
    if (node) module.exports = api;
    if (root) root.SharedCoverColors = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // Canvas boyutu: küçülterek hızlı renk çıkarma
    const SAMPLE_SIZE = 50;

    // Renkleri kümelere ayır (basit k-means, k=5)
    function quantize(pixels, k = 5, iterations = 10) {
        if (pixels.length === 0) return [];
        // Rastgele başlangıç merkezleri
        let means = [];
        for (let i = 0; i < k; i++) {
            const idx = Math.floor(Math.random() * pixels.length / 4) * 4;
            means.push([pixels[idx], pixels[idx + 1], pixels[idx + 2]]);
        }
        for (let it = 0; it < iterations; it++) {
            const clusters = Array.from({ length: k }, () => [0, 0, 0, 0]); // r,g,b,count
            for (let i = 0; i < pixels.length; i += 4) {
                const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
                if (r === 0 && g === 0 && b === 0 && pixels[i + 3] === 0) continue; // şeffaf
                let best = 0, bestDist = Infinity;
                for (let m = 0; m < k; m++) {
                    const d = (r - means[m][0]) ** 2 + (g - means[m][1]) ** 2 + (b - means[m][2]) ** 2;
                    if (d < bestDist) { bestDist = d; best = m; }
                }
                clusters[best][0] += r; clusters[best][1] += g; clusters[best][2] += b; clusters[best][3] += 1;
            }
            for (let m = 0; m < k; m++) {
                if (clusters[m][3] > 0) {
                    means[m] = [
                        clusters[m][0] / clusters[m][3],
                        clusters[m][1] / clusters[m][3],
                        clusters[m][2] / clusters[m][3],
                    ];
                }
            }
        }
        // Küme büyüklüğüne göre sırala (en çok pikseli olan önce)
        const counts = clusters.map(c => c[3]);
        return means
            .map((m, i) => ({ color: m, count: counts[i] }))
            .sort((a, b) => b.count - a.count);
    }

    // Renk parlaklığı (relative luminance, WCAG)
    function luminance(r, g, b) {
        const sRGB = (c) => {
            c = c / 255;
            return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * sRGB(r) + 0.7152 * sRGB(g) + 0.0722 * sRGB(b);
    }

    // Kontrast oranı
    function contrast(l1, l2) {
        const light = Math.max(l1, l2);
        const dark = Math.min(l1, l2);
        return (light + 0.05) / (dark + 0.05);
    }

    // En iyi metin rengi (siyah veya beyaz) bir arka plan rengi için
    function bestTextColor(r, g, b) {
        const lum = luminance(r, g, b);
        return lum > 0.5 ? '#000000' : '#ffffff';
    }

    // Renk stringini (hex veya rgb) [r,g,b] dizisine çevir
    function parseColor(cssColor) {
        const m = String(cssColor).match(/^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/);
        if (m) return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
        const m2 = String(cssColor).match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/);
        if (m2) return [parseInt(m2[1]), parseInt(m2[2]), parseInt(m2[3])];
        return null;
    }

    // CSS hex string üretir
    function toHex(r, g, b) {
        return `#${((r < 16 ? '0' : '') + Math.round(r).toString(16))}${((g < 16 ? '0' : '') + Math.round(g).toString(16))}${((b < 16 ? '0' : '') + Math.round(b).toString(16))}`.toUpperCase();
    }

    // Bir resim URL'sinden piksel verisini çeker (CORS izin veren kaynaklar için)
    async function getImagePixels(img) {
        const canvas = document.createElement('canvas');
        canvas.width = SAMPLE_SIZE;
        canvas.height = SAMPLE_SIZE;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
        return ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data;
    }

    // Kapak URL'sinden tema paleti üretir: { bg, fg, accent, source: 'cover' | 'fallback' }
    async function extractThemeFromCover(coverUrl) {
        if (!coverUrl) return { source: 'fallback' };

        let img;
        try {
            img = await new Promise((resolve, reject) => {
                const i = new Image();
                i.crossOrigin = 'anonymous';
                i.onload = () => resolve(i);
                i.onerror = reject;
                i.src = coverUrl;
            });
        } catch (e) {
            return { source: 'fallback' };
        }

        let pixels;
        try {
            pixels = getImagePixels(img);
        } catch (e) {
            return { source: 'fallback' };
        }

        const clusters = quantize(pixels, 5, 8);
        if (clusters.length === 0) return { source: 'fallback' };

        // En büyük küme = ana arka plan rengi
        const bgCluster = clusters[0].color;
        const bg = toHex(bgCluster[0], bgCluster[1], bgCluster[2]);

        // İkinci büyük küme = akcent rengi (arkaplan'dan farklı olmalı)
        let accent = null;
        for (let i = 1; i < clusters.length; i++) {
            const c = clusters[i].color;
            const cLum = luminance(c[0], c[1], c[2]);
            const bgLum = luminance(bgCluster[0], bgCluster[1], bgCluster[2]);
            if (contrast(cLum, bgLum) > 1.5) {
                accent = toHex(c[0], c[1], c[2]);
                break;
            }
        }
        if (!accent) accent = toHex(21, 101, 192); // varsayılan mavi

        const fg = bestTextColor(bgCluster[0], bgCluster[1], bgCluster[2]);

        return { bg, fg, accent, source: 'cover' };
    }

    // Varsayılan tema (kullanıcı tercihi veya uygulama sabiti)
    function defaultTheme() {
        return { bg: '#ffffff', fg: '#000000', accent: '#1565c0', source: 'default' };
    }

    return {
        extractThemeFromCover,
        defaultTheme,
        luminance,
        contrast,
        bestTextColor,
        toHex,
        parseColor,
    };
});
