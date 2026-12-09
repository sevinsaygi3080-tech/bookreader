// PDF metin öğelerinden vurgu dikdörtgenleri üretir (saf, doğrudan test edilir).
(function (root, factory) {
    const text = typeof module !== 'undefined' && module.exports ? require('./text.js') : root && root.SharedText;
    const api = factory(text ? text.trLower : (value) => String(value || '').toLowerCase());
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedPdfAnnotations = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function (trLower) {
    // PDF.js textContent öğelerinden boşlukları atlayan karakter modeli.
    function buildTextModel(items) {
        const chars = [];
        let compact = '';
        for (const item of items || []) {
            const str = typeof item?.str === 'string' ? item.str : '';
            for (let off = 0; off < str.length; off++) {
                if (/\s/.test(str[off])) continue;
                chars.push({ item, off });
                compact += str[off];
            }
        }
        return { chars, lower: trLower(compact) };
    }

    // Aynı satırdaki parçaları tek dikdörtgende birleştirir.
    function mergeRects(rects) {
        const merged = [];
        for (const rect of rects) {
            const gap = Math.max(2, rect.height * 0.5);
            const hit = merged.find(
                (m) => m.rotate === rect.rotate && Math.abs(m.y - rect.y) < 2 &&
                    rect.x <= m.x + m.width + gap && rect.x + rect.width >= m.x - gap
            );
            if (hit) {
                const right = Math.max(hit.x + hit.width, rect.x + rect.width);
                const left = Math.min(hit.x, rect.x);
                hit.x = left;
                hit.width = right - left;
                hit.y = Math.min(hit.y, rect.y);
                hit.height = Math.max(hit.height, rect.height);
            } else {
                merged.push({ ...rect });
            }
        }
        return merged;
    }

    // Metnin kullanılmamış ilk eşleşmesini PDF koordinatlarında dikdörtgenlere çevirir.
    // `used`, aynı sayfadaki tekrarların doğru sırayla eşleşmesi için paylaşılır.
    function findRects(text, model, used) {
        const needle = trLower(String(text || '')).replace(/\s+/g, '');
        if (!needle || !model?.lower) return null;
        const taken = used instanceof Set ? used : new Set();
        let from = 0;
        while (from <= model.lower.length - needle.length) {
            const index = model.lower.indexOf(needle, from);
            if (index === -1) return null;
            let free = true;
            for (let k = index; k < index + needle.length; k++) {
                if (taken.has(k)) {
                    free = false;
                    break;
                }
            }
            if (!free) {
                from = index + 1;
                continue;
            }
            for (let k = index; k < index + needle.length; k++) taken.add(k);

            const segments = [];
            for (let k = index; k < index + needle.length; k++) {
                const { item, off } = model.chars[k];
                const last = segments[segments.length - 1];
                if (last && last.item === item && last.end === off) {
                    last.end = off + 1;
                } else {
                    segments.push({ item, start: off, end: off + 1 });
                }
            }

            const rects = segments.map(({ item, start, end }) => {
                const transform = item.transform || [1, 0, 0, 1, 0, 0];
                const fontHeight = Math.hypot(transform[2], transform[3]) || item.height || 10;
                const length = (item.str || '').length || 1;
                const x = transform[4] + (start / length) * (item.width || 0);
                const width = ((end - start) / length) * (item.width || 0);
                const angle = Math.round(Math.atan2(transform[1], transform[0]) * 180 / Math.PI);
                return {
                    x,
                    y: transform[5] - fontHeight * 0.22,
                    width,
                    height: fontHeight,
                    rotate: ((angle % 360) + 360) % 360,
                };
            });
            return mergeRects(rects);
        }
        return null;
    }

    // OCR kelimelerinden (bbox'li) karakter modeli: her karakter, ait olduğu kelimenin
    // bbox kesriyle konumlanır. Dışa aktarmada taranmış sayfa vurgularını çizmek için.
    function buildOcrModel(words) {
        const chars = [];
        let compact = '';
        (words || []).forEach((word, wordIndex) => {
            const str = typeof word?.text === 'string' ? word.text : '';
            for (let off = 0; off < str.length; off++) {
                if (/\s/.test(str[off])) continue;
                chars.push({ wordIndex, off, str });
                compact += str[off];
            }
        });
        return { chars, lower: trLower(compact), words: Array.isArray(words) ? words : [] };
    }

    // OCR modelinde metnin kullanılmamış ilk eşleşmesini görüntü pikseli dikdörtgenlerine çevirir.
    function findOcrRects(text, model, used) {
        const needle = trLower(String(text || '')).replace(/\s+/g, '');
        if (!needle || !model?.lower) return null;
        const taken = used instanceof Set ? used : new Set();
        let from = 0;
        while (from <= model.lower.length - needle.length) {
            const index = model.lower.indexOf(needle, from);
            if (index === -1) return null;
            let free = true;
            for (let k = index; k < index + needle.length; k++) {
                if (taken.has(k)) { free = false; break; }
            }
            if (!free) { from = index + 1; continue; }
            for (let k = index; k < index + needle.length; k++) taken.add(k);

            const segments = [];
            for (let k = index; k < index + needle.length; k++) {
                const { wordIndex, off, str } = model.chars[k];
                const last = segments[segments.length - 1];
                if (last && last.wordIndex === wordIndex && last.end === off) {
                    last.end = off + 1;
                } else {
                    segments.push({ wordIndex, start: off, end: off + 1, str });
                }
            }

            const rects = segments.map(({ wordIndex, start, end, str }) => {
                const bbox = model.words[wordIndex]?.bbox || {};
                const x0 = Number(bbox.x0) || 0;
                const x1 = Number(bbox.x1) || x0;
                const y0 = Number(bbox.y0) || 0;
                const y1 = Number(bbox.y1) || y0;
                const len = str.length || 1;
                return {
                    x: x0 + (start / len) * (x1 - x0),
                    y: y0,
                    width: ((end - start) / len) * (x1 - x0),
                    height: y1 - y0,
                    rotate: 0,
                };
            });
            return mergeRects(rects);
        }
        return null;
    }

    // Görüntü pikseli dikdörtgenini PDF nokta koordinatına çevirir (sol alt köşe origin).
    function imageRectToPdf(rect, imageWidth, imageHeight, pageWidth, pageHeight) {
        const imgW = Number(imageWidth);
        const imgH = Number(imageHeight);
        const pageW = Number(pageWidth);
        const pageH = Number(pageHeight);
        if (!(imgW > 0 && imgH > 0 && pageW > 0 && pageH > 0)) return null;
        const sx = pageW / imgW;
        const sy = pageH / imgH;
        return {
            x: Number(rect?.x) * sx,
            y: pageH - (Number(rect?.y) + Number(rect?.height)) * sy,
            width: Number(rect?.width) * sx,
            height: Number(rect?.height) * sy,
            rotate: 0,
        };
    }

    return { buildTextModel, findRects, mergeRects, buildOcrModel, findOcrRects, imageRectToPdf };
});
