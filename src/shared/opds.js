// OPDS katalog desteği için saf mantık: küçük XML parser, Atom feed ayrıştırma,
// URL çözümleme, SSRF koruması (özel/ağ geçidi adresleri engellenir) ve
// kayıtlı katalog listesi yönetimi. DOM yok — Node'da da test edilebilir.
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const api = factory();
    if (node) module.exports = api;
    if (root) root.SharedOpds = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const MAX_CATALOGS = 50;
    const MAX_FEED_BYTES = 5 * 1024 * 1024;
    const MAX_BOOK_BYTES = 200 * 1024 * 1024;
    const ACQUISITION_RELS = ['http://opds-spec.org/acquisition', 'opds-spec.org/acquisition'];
    const BOOK_TYPES = ['application/epub+zip', 'application/pdf', 'application/x-epub+zip'];

    // ---------- varlık çözümleme ----------
    function decodeEntities(s) {
        return String(s).replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (m, ent) => {
            if (ent === 'amp') return '&';
            if (ent === 'lt') return '<';
            if (ent === 'gt') return '>';
            if (ent === 'quot') return '"';
            if (ent === 'apos') return "'";
            if (ent[0] === '#') {
                const hex = ent[1] === 'x' || ent[1] === 'X';
                const code = hex ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
                if (Number.isFinite(code)) {
                    try { return String.fromCodePoint(code); } catch (e) { return m; }
                }
            }
            return m;
        });
    }

    // ---------- küçük XML parser (well-formed Atom için yeterli) ----------
    // Dönüş: { tag, attrs, children: [...], text } veya null
    function parseXml(xmlText) {
        const src = String(xmlText || '');
        let i = 0;
        const len = src.length;
        function skipMisc() {
            for (;;) {
                while (i < len && /\s/.test(src[i])) i++;
                if (src.startsWith('<?', i)) { const end = src.indexOf('?>', i); i = end < 0 ? len : end + 2; continue; }
                if (src.startsWith('<!--', i)) { const end = src.indexOf('-->', i); i = end < 0 ? len : end + 3; continue; }
                if (/^<!DOCTYPE/i.test(src.slice(i, i + 9))) { const end = src.indexOf('>', i); i = end < 0 ? len : end + 1; continue; }
                break;
            }
        }
        function parseElement() {
            i++; // '<'
            let name = '';
            while (i < len && !/[\s/>]/.test(src[i])) name += src[i++];
            const attrs = {};
            for (;;) {
                while (i < len && /\s/.test(src[i])) i++;
                if (src[i] === '>' || src[i] === '/' || i >= len) break;
                let attr = '';
                while (i < len && !/[\s=/>]/.test(src[i])) attr += src[i++];
                while (i < len && /\s/.test(src[i])) i++;
                if (src[i] === '=') {
                    i++;
                    while (i < len && /\s/.test(src[i])) i++;
                    const q = src[i];
                    if (q === '"' || q === "'") {
                        i++;
                        const start = i;
                        while (i < len && src[i] !== q) i++;
                        attrs[attr] = decodeEntities(src.slice(start, i));
                        i++;
                    } else {
                        const start = i;
                        while (i < len && !/[\s/>]/.test(src[i])) i++;
                        attrs[attr] = decodeEntities(src.slice(start, i));
                    }
                } else if (attr) {
                    attrs[attr] = '';
                }
            }
            const el = { tag: name, attrs, children: [], text: '' };
            if (src[i] === '/') { i++; if (src[i] === '>') i++; return el; }
            i++; // '>'
            for (;;) {
                if (i >= len) break;
                if (src.startsWith('</', i)) {
                    const end = src.indexOf('>', i);
                    i = end < 0 ? len : end + 1;
                    break;
                }
                if (src.startsWith('<!--', i)) { const end = src.indexOf('-->', i); i = end < 0 ? len : end + 3; continue; }
                if (src.startsWith('<![CDATA[', i)) {
                    const end = src.indexOf(']]>', i);
                    el.text += end < 0 ? src.slice(i + 9) : src.slice(i + 9, end);
                    i = end < 0 ? len : end + 3;
                    continue;
                }
                if (src[i] === '<') { el.children.push(parseElement()); continue; }
                const start = i;
                while (i < len && src[i] !== '<') i++;
                el.text += decodeEntities(src.slice(start, i));
            }
            return el;
        }
        skipMisc();
        if (i >= len || src[i] !== '<') return null;
        return parseElement();
    }

    function localName(tag) {
        const t = String(tag || '');
        const idx = t.indexOf(':');
        return idx >= 0 ? t.slice(idx + 1) : t;
    }

    function children(el, tag) {
        if (!el || !el.children) return [];
        return el.children.filter(c => localName(c.tag) === tag);
    }

    function childText(el, tag) {
        const list = children(el, tag);
        if (!list.length) return '';
        return (list[0].text || '').trim();
    }

    // ---------- URL yardımcıları ----------
    function resolveUrl(base, href) {
        const h = String(href || '').trim();
        if (!h) return '';
        try {
            return new URL(h, base || undefined).href;
        } catch (e) {
            return h;
        }
    }

    // IPv4'ü noktalı ondalık forma çevirir (2130706433, 0x7f000001, 127.1 gibi yazımları da kapsar)
    function normalizeIPv4(host) {
        const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
        if (!/^[0-9a-fx.:]+$/.test(h)) return null;
        const parts = h.split('.');
        if (parts.length > 4 || parts.length === 0) return null;
        const nums = [];
        for (const p of parts) {
            if (!p) return null;
            let n;
            if (p.startsWith('0x')) n = parseInt(p.slice(2), 16);
            else if (/^0[0-7]+$/.test(p) && p.length > 1) n = parseInt(p, 8);
            else if (/^\d+$/.test(p)) n = parseInt(p, 10);
            else return null;
            if (!Number.isFinite(n) || n > 0xffffffff) return null;
            nums.push(n);
        }
        if (nums.length === 1) {
            // tek parça: tam 32-bit değer
            const v = nums[0] >>> 0;
            return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255].join('.');
        }
        // inet_aton tarzı: son parça kalan baytları doldurur
        const rest = nums.pop();
        const leading = nums; // k eleman
        const shift = 8 * (4 - leading.length);
        if (rest >= (1 << shift) || rest < 0) return null;
        let value = 0;
        for (const n of leading) {
            if (n > 255) return null;
            value = (value << 8) | n;
        }
        value = ((value << shift) | rest) >>> 0;
        return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255].join('.');
    }

    // SSRF koruması: özel/loopback/link-local/metadata adresleri engellenir
    function isBlockedHost(hostname) {
        const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
        if (!h) return true;
        if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true;
        if (h === '::1' || h === '::' || h === '0:0:0:0:0:0:0:1') return true;
        // IPv6 (yalnız ':' içerenler; 'fdroid.org' gibi alan adları etkilenmez):
        // fc00::/7 unique-local, fe80::/10 link-local, fec0::/10 site-local, ff00::/8 multicast
        if (h.includes(':') && /^(f[cd][0-9a-f]{2}|fe[89a-f][0-9a-f]|ff[0-9a-f]{2}):/.test(h)) return true;
        // IPv4-mapped IPv6: ::ffff:127.0.0.1 gibi adresler IPv4 kuralına sokulur
        const v4mapped = h.match(/^::ffff:([0-9a-fx.:]+)$/i);
        if (v4mapped) {
            const ip4 = normalizeIPv4(v4mapped[1]);
            if (ip4) return isBlockedHost(ip4);
            return true;
        }
        const ip = normalizeIPv4(h);
        if (ip) {
            const [a, b] = ip.split('.').map(Number);
            if (a === 0 || a === 10 || a === 127) return true;           // 0.x, 10.x, loopback
            if (a === 169 && b === 254) return true;                     // cloud metadata (169.254.169.254)
            if (a === 172 && b >= 16 && b <= 31) return true;             // 172.16-31.x
            if (a === 192 && b === 168) return true;                      // 192.168.x
            if (a === 100 && b >= 64 && b <= 127) return true;           // CGNAT
            if (a >= 224) return true;                                    // multicast/reserved/broadcast
            return false;
        }
        return false;
    }

    // Fetch edilecek URL'yi doğrular:yalnızca http/https + engellenmeyen host
    function validateFetchUrl(urlString) {
        let parsed;
        try {
            parsed = new URL(String(urlString || ''));
        } catch (e) {
            return { ok: false, error: 'Geçersiz URL' };
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return { ok: false, error: `Desteklenmeyen protokol: ${parsed.protocol}` };
        }
        if (parsed.username || parsed.password) {
            return { ok: false, error: 'URL kimlik bilgisi içeremez' };
        }
        if (isBlockedHost(parsed.hostname)) {
            return { ok: false, error: 'Yerel/ağ içi adreslere erişim engellendi' };
        }
        return { ok: true, url: parsed.href, hostname: parsed.hostname };
    }

    // ---------- Atom feed ayrıştırma ----------
    function linksOf(el, baseUrl) {
        return children(el, 'link').map(l => ({
            rel: String(l.attrs.rel || ''),
            href: resolveUrl(baseUrl, l.attrs.href),
            type: String(l.attrs.type || ''),
            length: String(l.attrs.length || ''),
            title: String(l.attrs.title || ''),
        })).filter(l => l.href);
    }

    // OPDS Atom feed → { title, subtitle, links, entries[] }
    function parseFeed(xmlText, baseUrl) {
        const root = parseXml(xmlText);
        if (!root || localName(root.tag) !== 'feed') {
            throw new Error('Atom feed değil (kök eleman <feed> olmalı)');
        }
        const entries = children(root, 'entry').map(e => ({
            id: childText(e, 'id'),
            title: childText(e, 'title') || '(Adsız)',
            summary: childText(e, 'summary') || childText(e, 'content'),
            authors: children(e, 'author').map(a => childText(a, 'name')).filter(Boolean),
            updated: childText(e, 'updated') || childText(e, 'published') || '',
            categories: children(e, 'category').map(c => c.attrs.term || c.attrs.label || '').filter(Boolean),
            links: linksOf(e, baseUrl),
        }));
        return {
            title: childText(root, 'title') || 'Katalog',
            subtitle: childText(root, 'subtitle'),
            updated: childText(root, 'updated'),
            links: linksOf(root, baseUrl),
            entries,
        };
    }

    function isAcquisitionLink(link) {
        const rel = String(link?.rel || '');
        if (ACQUISITION_RELS.some(r => rel === r || rel.includes(r))) return true;
        const type = String(link?.type || '').toLowerCase();
        return BOOK_TYPES.some(t => type === t || type.includes(t));
    }

    function isFeedLink(link) {
        const type = String(link?.type || '').toLowerCase();
        return type.includes('atom+xml');
    }

    // entry tipi: 'book' (indirme bağlantısı var) | 'feed' (alt katalog) | 'other'
    function entryKind(entry) {
        const links = entry?.links || [];
        if (links.some(isAcquisitionLink)) return 'book';
        if (links.some(isFeedLink)) return 'feed';
        return 'other';
    }

    function acquisitionLink(entry) {
        return (entry?.links || []).find(isAcquisitionLink) || null;
    }

    function feedLink(entry) {
        return (entry?.links || []).find(isFeedLink) || null;
    }

    // link'den dosya formatı tahmini: 'epub' | 'pdf' | null
    function formatFromLink(link) {
        const type = String(link?.type || '').toLowerCase();
        const href = String(link?.href || '').toLowerCase().split('?')[0];
        if (type.includes('epub') || href.endsWith('.epub')) return 'epub';
        if (type.includes('pdf') || href.endsWith('.pdf')) return 'pdf';
        return null;
    }

    function sanitizeDownloadName(name) {
        let n = String(name || '').split(/[/\\]/).pop() || '';
        n = n.replace(/[\x00-\x1f\x7f:*?"<>|]/g, '-').trim();
        n = n.replace(/^\.+/, '').slice(0, 160);
        return n;
    }

    // Content-Disposition'dan güvenli dosya adı çıkarır (RFC 5987 filename* öncelikli).
    function fileNameFromContentDisposition(header) {
        const raw = String(header || '');
        if (!raw) return '';
        const star = raw.match(/filename\*\s*=\s*([^;]+)/i);
        if (star) {
            let v = star[1].trim().replace(/^"(.*)"$/, '$1');
            const m = v.match(/^(?:[\w-]+)?''(.*)$/i); // charset''value
            if (m) { try { v = decodeURIComponent(m[1]); } catch { v = m[1]; } }
            else { try { v = decodeURIComponent(v); } catch {} }
            v = sanitizeDownloadName(v);
            if (v) return v;
        }
        const plain = raw.match(/filename\s*=\s*([^;]+)/i);
        if (plain) {
            let v = plain[1].trim().replace(/^"(.*)"$/, '$1');
            try { v = decodeURIComponent(v); } catch {}
            v = sanitizeDownloadName(v);
            if (v) return v;
        }
        return '';
    }

    function extFromContentType(contentType) {
        const ct = String(contentType || '').toLowerCase();
        if (ct.includes('pdf')) return 'pdf';
        if (ct.includes('epub')) return 'epub';
        return '';
    }

    // URL + (opsiyonel) üstbilgilerden güvenli dosya adı türetir.
    // contentDisposition varsa önceliklidir; uzantı yoksa contentType/format ile tamamlanır.
    function fileNameFromUrl(url, fallback = 'kitap', opts = {}) {
        const cd = opts?.contentDisposition || '';
        const ct = opts?.contentType || '';
        const forcedFormat = opts?.format || '';
        const fb = sanitizeDownloadName(fallback) || 'kitap';
        let name = fileNameFromContentDisposition(cd);
        if (!name) {
            try {
                const u = new URL(String(url || ''));
                name = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '');
            } catch (e) { name = ''; }
            name = sanitizeDownloadName(name);
        }
        if (!name) {
            const ext = forcedFormat || extFromContentType(ct) || '';
            return ext ? `${fb}.${ext}` : fb;
        }
        if (!/\.(epub|pdf)$/i.test(name)) {
            const ext = forcedFormat || extFromContentType(ct) || '';
            if (ext) {
                name = `${name.replace(/\.[^/.]+$/, '') || fb}.${ext}`;
            } else {
                // Eski uyum: tür ipucu yoksa fallback-name (uzantısız) döndür.
                return fb + '-' + name.replace(/\.[^.]*$/, '');
            }
        } else if (forcedFormat && !new RegExp(`\\.${forcedFormat}$`, 'i').test(name)) {
            // Bayt imzası / bilinen biçim uzantıyla çelişiyorsa uzantıyı düzelt.
            name = name.replace(/\.(epub|pdf)$/i, '') + '.' + forcedFormat;
        }
        return name;
    }

    // Entry için sıradaki eylem kararı (saf, davranış testi): 'browse' | 'download' | 'unsupported' | 'none'
    function nextAction(entry) {
        const kind = entryKind(entry);
        if (kind === 'feed') {
            const l = feedLink(entry);
            return l ? { action: 'browse', url: l.href, title: entry.title || '' } : { action: 'none' };
        }
        if (kind !== 'book') return { action: 'none' };
        const link = acquisitionLink(entry);
        if (!link) return { action: 'none' };
        let format = formatFromLink(link);
        if (!format) {
            const href = String(link.href || '').toLowerCase().split('?')[0];
            if (href.endsWith('.epub')) format = 'epub';
            else if (href.endsWith('.pdf')) format = 'pdf';
        }
        if (!format) return { action: 'unsupported', url: link.href };
        const fallback = String(entry.title || '').replace(/\s+/g, '-').slice(0, 40) || 'kitap';
        return { action: 'download', url: link.href, format, fileName: fileNameFromUrl(link.href, fallback, { format }) };
    }

    // ---------- kayıtlı katalog listesi ----------
    function sanitizeCatalog(entry) {
        if (!entry || typeof entry !== 'object') return null;
        const url = String(entry.url || '').trim();
        const v = validateFetchUrl(url);
        if (!v.ok) return null;
        // Kullanıcı adı saklanır; parola asla katalog kaydına girmez (oturum belleğinde kalır).
        const username = String(entry.username || '').replace(/[\s:\0-\x1f\x7f]/g, '').slice(0, 80);
        const catalog = { name: String(entry.name || '').trim().slice(0, 80) || v.hostname, url: v.url };
        if (username) catalog.username = username;
        return catalog;
    }

    function parseCatalogs(json) {
        let list;
        try { list = JSON.parse(String(json || '[]')); } catch (e) { return []; }
        if (!Array.isArray(list)) return [];
        const seen = new Set();
        const out = [];
        for (const item of list) {
            const c = sanitizeCatalog(item);
            if (!c || seen.has(c.url)) continue;
            seen.add(c.url);
            out.push(c);
            if (out.length >= MAX_CATALOGS) break;
        }
        return out;
    }

    function addCatalog(list, name, url, username) {
        const c = sanitizeCatalog({ name, url, username });
        if (!c) return { list, added: false, error: 'Geçersiz katalog URL\'si' };
        if (list.some(x => x.url === c.url)) return { list, added: false, error: 'Bu katalog zaten kayıtlı' };
        const next = [...list, c].slice(-MAX_CATALOGS);
        return { list: next, added: true, catalog: c };
    }

    function removeCatalog(list, url) {
        return (list || []).filter(c => c.url !== url);
    }

    return {
        MAX_CATALOGS, MAX_FEED_BYTES, MAX_BOOK_BYTES,
        decodeEntities, parseXml, localName, children, childText,
        resolveUrl, normalizeIPv4, isBlockedHost, validateFetchUrl,
        parseFeed, entryKind, acquisitionLink, feedLink, formatFromLink,
        fileNameFromUrl, fileNameFromContentDisposition, sanitizeDownloadName, nextAction,
        sanitizeCatalog, parseCatalogs, addCatalog, removeCatalog,
    };
});
