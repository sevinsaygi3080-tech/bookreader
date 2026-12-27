// Kapaksız kitaplar için otomatik kapak üretimi (fallback).
// Başlık + yazar bilgisinden kararlı (deterministik) renk paleti seçer;
// canvas varsa görsel üretir, yoksa (Node/test) null döner. Saf mantık test edilebilir.
// Not: luminance formülü cover-colors.js ile aynıdır (WCAG); küçük tutmak için burada yinelenir.
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const api = factory();
    if (node) module.exports = api;
    if (root) root.SharedCoverGenerate = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const PALETTES = [
        { bg: '#1e3a5f', accent: '#4fc3f7' },
        { bg: '#4a1942', accent: '#f48fb1' },
        { bg: '#7f1d1d', accent: '#fca5a5' },
        { bg: '#14532d', accent: '#86efac' },
        { bg: '#3b2f2f', accent: '#fbbf24' },
        { bg: '#1f2937', accent: '#93c5fd' },
        { bg: '#581c87', accent: '#d8b4fe' },
        { bg: '#7c2d12', accent: '#fdba74' },
    ];

    // FNV-1a 32-bit: aynı kitap her zaman aynı rengi alır
    function hashString(str) {
        let h = 0x811c9dc5;
        const s = String(str == null ? '' : str);
        for (let i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 0x01000193);
        }
        return h >>> 0;
    }

    function luminance(hex) {
        const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
        if (!m) return 0;
        const n = parseInt(m[1], 16);
        const lin = (c) => {
            const v = c / 255;
            return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
    }

    // Arka plan açık/koyu ise okunabilir metin rengini seç
    function textColorFor(bg) {
        return luminance(bg) > 0.35 ? '#111827' : '#f9fafb';
    }

    // Başlığın ilk iki sözcüğünün baş harfleri (büyük harf)
    function initialsFor(title) {
        const words = String(title || '').trim().split(/\s+/).filter(Boolean);
        if (!words.length) return '?';
        return words.slice(0, 2).map((w) => w.charAt(0)).join('').toLocaleUpperCase('tr-TR');
    }

    // Canvas'a sığacak biçimde sözcük sözcük sar; en fazla maxLines satır, taşarsa "…"
    function wrapTitle(title, maxChars = 18, maxLines = 4) {
        const words = String(title || '').trim().split(/\s+/).filter(Boolean);
        if (!words.length) return [''];
        const lines = [];
        let line = '';
        for (const word of words) {
            if (lines.length >= maxLines) break;
            if ((line + ' ' + word).trim().length > maxChars && line) {
                lines.push(line);
                line = word;
            } else {
                line = (line + ' ' + word).trim();
            }
        }
        if (line && lines.length < maxLines) lines.push(line);
        const total = lines.join(' ');
        if (words.join(' ').length > total.length && lines.length) {
            lines[lines.length - 1] = lines[lines.length - 1].replace(/…?\s*$/, '') + '…';
        }
        return lines;
    }

    // Kitap için kararlı palet: { bg, accent, fg, initials }
    function paletteFor(book) {
        const seed = [book?.id, book?.title, book?.author].filter(Boolean).join('|') || 'book';
        const base = PALETTES[hashString(seed) % PALETTES.length];
        return { bg: base.bg, accent: base.accent, fg: textColorFor(base.bg), initials: initialsFor(book?.title) };
    }

    // Canvas ile kapak görseli üretir (data URL, JPEG). Ortam uygun değilse null.
    function generateCoverDataUrl(book, { width = 400, height = 600 } = {}) {
        if (typeof document === 'undefined' || !document.createElement) return null;
        try {
            const palette = paletteFor(book);
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (!ctx) return null;

            ctx.fillStyle = palette.bg;
            ctx.fillRect(0, 0, width, height);

            // Alt bant: vurgu renginde ince şerit + büyük baş harf süsü
            ctx.fillStyle = palette.accent;
            ctx.fillRect(0, height - 10, width, 10);
            ctx.globalAlpha = 0.16;
            ctx.beginPath();
            ctx.arc(width * 0.85, height * 0.16, width * 0.42, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(width * 0.08, height * 0.72, width * 0.3, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1;

            ctx.textAlign = 'center';
            ctx.fillStyle = palette.accent;
            ctx.font = `700 ${Math.round(width * 0.3)}px Georgia, 'Times New Roman', serif`;
            ctx.fillText(palette.initials, width / 2, height * 0.34);

            ctx.fillStyle = palette.fg;
            ctx.font = `600 ${Math.round(width * 0.075)}px Georgia, 'Times New Roman', serif`;
            const lines = wrapTitle(book?.title || '', 16, 4);
            lines.forEach((line, i) => {
                ctx.fillText(line, width / 2, height * 0.52 + i * width * 0.11);
            });

            const author = String(book?.author || '').trim();
            if (author) {
                ctx.fillStyle = palette.accent;
                ctx.font = `${Math.round(width * 0.05)}px Georgia, 'Times New Roman', serif`;
                ctx.fillText(author.slice(0, 42), width / 2, height * 0.92);
            }
            return canvas.toDataURL('image/jpeg', 0.85);
        } catch (e) {
            return null;
        }
    }

    return { PALETTES, hashString, luminance, textColorFor, initialsFor, wrapTitle, paletteFor, generateCoverDataUrl };
});
