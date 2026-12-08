// Kaydedilmiş vurguları sayfa metin katmanına geri uygular (tek kaynak, doğrudan test edilir).
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const text = node ? require('./text.js') : root && root.SharedText;
    const notes = node ? require('./notes.js') : root && root.SharedNotes;
    const colors = node ? require('./highlight-colors.js') : root && root.SharedHighlightColors;
    const api = factory(
        text ? text.trLower : (value) => String(value ?? '').toLowerCase(),
        notes || { withNumbers: (items) => items || [] },
        colors || { normalize: () => 'yellow', className: () => 'color-yellow' }
    );
    if (node) module.exports = api;
    if (root) root.SharedHighlightRestore = api;
})(
    typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this,
    function (trLower, SharedNotes, SharedHighlightColors) {
        // Not rozetini vurgu metnine karıştırmadan okur.
        function highlightTextContent(el) {
            const clone = el.cloneNode(true);
            clone.querySelectorAll('.highlight-note-badge').forEach((badge) => badge.remove());
            return clone.textContent || '';
        }

        // (node, offset) sınırını kompakt modeldeki karakter indeksine çevirir.
        function boundaryCompactIndex(textLayer, node, offset, doc, nodeFilter) {
            let n = node;
            let off = offset;
            while (n && n.nodeType !== 3) {
                const children = n.childNodes || [];
                if (!children.length) return -1;
                if (off < children.length) { n = children[off]; off = 0; }
                else {
                    n = children[children.length - 1];
                    off = n.nodeType === 3 ? n.length : n.childNodes.length;
                }
            }
            if (!n) return -1;
            let compact = 0;
            const walker = doc.createTreeWalker(textLayer, nodeFilter.SHOW_TEXT);
            let cur;
            while ((cur = walker.nextNode())) {
                if (cur.parentElement?.tagName !== 'SPAN') continue;
                const txt = cur.textContent || '';
                if (cur === n) {
                    for (let k = 0; k < Math.min(off, txt.length); k++) {
                        if (!/\s/.test(txt[k])) compact++;
                    }
                    return compact;
                }
                for (let k = 0; k < txt.length; k++) {
                    if (!/\s/.test(txt[k])) compact++;
                }
            }
            return -1;
        }

        // Seçim aralığını sayfa kompakt modelindeki [start, end) olarak döndürür (şema v2).
        // Kayıtta bu aralık tutulunca geri yükleme metin eşleşmesine bağımlı kalmaz.
        function selectionCompactRange(textLayer, range, doc, nodeFilter) {
            if (!textLayer || !range || !doc) return null;
            const start = boundaryCompactIndex(textLayer, range.startContainer, range.startOffset, doc, nodeFilter);
            const end = boundaryCompactIndex(textLayer, range.endContainer, range.endOffset, doc, nodeFilter);
            if (start < 0 || end <= start) return null;
            return { start, end };
        }

        // splitText sonrası modeldeki (node, off) konumlarını tazeler.
        // nodeRanges: her metin düğümünün pos içindeki bitişik [start, end) aralığı.
        // Böylece her bölme tüm pos'u taramak yerine yalnızca ilgili düğümün kısa
        // aralığını günceller (büyük sayfada 200 vurgu: ~400 ms -> ~onlarca ms).
        function splitAndFix(pos, nodeRanges, n, off) {
            const m = n.splitText(off);
            const range = nodeRanges.get(n);
            if (!range) {
                // Güvenlik ağı: haritada olmayan düğümde eski davranış (olmamalı).
                for (const p of pos) {
                    if (p.node === n && p.off >= off) { p.node = m; p.off -= off; }
                }
                return m;
            }
            const [start, end] = range;
            // Düğümün pos kayıtları artan off sırasındadır: off >= off olanlar kuyruktur.
            let cut = end;
            for (let i = start; i < end; i++) {
                const p = pos[i];
                if (p.off >= off) {
                    p.node = m;
                    p.off -= off;
                    if (cut === end) cut = i;
                }
            }
            nodeRanges.set(n, [start, cut]);
            if (cut < end) nodeRanges.set(m, [cut, end]);
            return m;
        }

        // Klavye ve ekran okuyucu erişimi (#7): vurgu spanı odaklanabilir düğme gibi davranır;
        // Enter/Space tıklama ile aynı eylemi tetikler.
        function makeAccessibleHighlight(el, label, onActivate) {
            el.tabIndex = 0;
            el.setAttribute('role', 'button');
            el.setAttribute('aria-label', label);
            el.addEventListener('click', (e) => {
                e.stopPropagation();
                onActivate(e);
            });
            el.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    onActivate(e);
                }
            });
        }

        /**
         * ctx: { container, highlights, document, NodeFilter, onClick(groupId, page, event) }
         */
        function applyStoredHighlights(ctx, pageNum) {
            const {
                container = null,
                highlights = [],
                document: doc = globalThis.document,
                NodeFilter: nodeFilter = globalThis.NodeFilter,
                onClick = null,
            } = ctx || {};
            const pageContainer = container?.querySelector(`.pdf-page-container[data-page="${pageNum}"]`);
            const textLayer = pageContainer?.querySelector('.textLayer');
            if (!textLayer || !doc) return;

            // 1) Önceki vurguları kaldır; metin düğümleri yerinde kalır (vurgular üst üste binmez)
            textLayer.querySelectorAll('span.user-highlight').forEach((hl) => {
                hl.replaceWith(doc.createTextNode(highlightTextContent(hl)));
            });
            textLayer.normalize();

            // Sayfadaki metni (boşluklar yok sayılarak) her karakterin düğüm konumuyla birlikte çıkarır
            const buildModel = () => {
                const pos = [];
                const nodeRanges = new Map(); // metin düğümü -> pos içindeki [start, end) aralığı
                let compact = '';
                const walker = doc.createTreeWalker(textLayer, nodeFilter.SHOW_TEXT);
                let node;
                while ((node = walker.nextNode())) {
                    if (node.parentElement?.tagName !== 'SPAN') continue;
                    const txt = node.textContent || '';
                    const startIdx = pos.length;
                    for (let k = 0; k < txt.length; k++) {
                        if (/\s/.test(txt[k])) continue;
                        pos.push({ node, off: k });
                        compact += txt[k];
                    }
                    nodeRanges.set(node, [startIdx, pos.length]);
                }
                return { pos, lower: trLower(compact), nodeRanges };
            };

            const stored = highlights.filter((h) => h.page === pageNum);
            const numbered = SharedNotes.withNumbers(highlights);
            // Sayfa modeli tek kez kurulur; tüm vurgular aynı model üzerinde konumlanır (#16).
            const { pos, lower, nodeRanges } = buildModel();

            // Vurgulanmış metin düğümleri: boşluk kontrolü her karakterde closest()
            // çağırmak yerine O(1) küme sorgusu (legacy yolda saniyeler -> ms).
            const occupied = new Set();
            const isFree = (from, length) => {
                for (let k = from; k < from + length; k++) {
                    if (occupied.has(pos[k].node)) return false;
                }
                return true;
            };
            stored.forEach((h) => {
                const { text, groupId, color, occurrence, note } = h;
                if (!groupId) return;

                let start = -1;
                let length = 0;
                const occ = Number.isInteger(occurrence) && occurrence > 0 ? occurrence : 0;
                const needle = trLower(String(text || '')).replace(/\s+/g, '');
                // occurrence > 0: kayıt çakışma yüzünden başka bir eşleşmeye taşınmış demektir.
                // Silme/geri-al sonrası yeniden uygulamada konum kaymasın diye önce
                // occurrence'lı metin eşleşmesi denenir; bulunamazsa şema v2 aralığına düşer.
                if (occ > 0 && needle) {
                    const freeStarts = [];
                    for (let from = 0; ;) {
                        const idx = lower.indexOf(needle, from);
                        if (idx === -1) break;
                        if (isFree(idx, needle.length)) freeStarts.push(idx);
                        from = idx + 1;
                    }
                    const pick = freeStarts[occ] ?? freeStarts[0];
                    if (pick !== undefined) {
                        start = pick;
                        length = needle.length;
                    }
                }
                // Şema v2: kayıtta kompakt karakter aralığı [start, end) varsa ve boşsa
                // doğrudan onu kullan (metin eşleşmesi tire/ligatür/zayıf metin
                // katmanında sessizce başarısız olabiliyor).
                if (start === -1 && Number.isInteger(h.start) && Number.isInteger(h.end) &&
                    h.end > h.start && h.end <= pos.length) {
                    const free = isFree(h.start, h.end - h.start);
                    if (free) {
                        start = h.start;
                        length = h.end - h.start;
                    }
                }
                if (start === -1) {
                    // Eski şema: metin eşleşmesi. occurrence varsa o sıradaki boş eşleşme,
                    // yoksa ilk boş eşleşme (tekrarlayan kelimeler doğru yere gider).
                    if (!needle) return;
                    const freeStarts = [];
                    for (let from = 0; ;) {
                        const idx = lower.indexOf(needle, from);
                        if (idx === -1) break;
                        if (isFree(idx, needle.length)) freeStarts.push(idx);
                        from = idx + 1;
                    }
                    if (!freeStarts.length) return;
                    start = freeStarts[occ] ?? freeStarts[0];
                    length = needle.length;
                }

                // Eşleşen karakterleri düğüm bazlı aralıklara böl
                const runs = [];
                for (let k = start; k < start + length; k++) {
                    const { node: n, off } = pos[k];
                    const last = runs[runs.length - 1];
                    if (last && last.node === n && last.endOff === off) {
                        last.endOff = off + 1;
                    } else {
                        runs.push({ node: n, startOff: off, endOff: off + 1 });
                    }
                }

                // Sondan başa işle: bölme önceki aralıkların offsetlerini bozmasın
                let firstHighlight = null;
                for (let r = runs.length - 1; r >= 0; r--) {
                    const { node: n, startOff, endOff } = runs[r];
                    const mid = startOff > 0 ? splitAndFix(pos, nodeRanges, n, startOff) : n;
                    if (endOff - startOff < mid.length) splitAndFix(pos, nodeRanges, mid, endOff - startOff);

                    const highlightColor = SharedHighlightColors.normalize(color);
                    const highlight = doc.createElement('span');
                    highlight.className = `user-highlight ${SharedHighlightColors.className(highlightColor)}`;
                    highlight.dataset.group = groupId;
                    highlight.dataset.color = highlightColor;
                    highlight.dataset.text = mid.textContent;
                    mid.parentNode.insertBefore(highlight, mid);
                    highlight.appendChild(mid);
                    occupied.add(mid); // sonraki vurgular bu düğümü boş saymasın
                    if (r === 0) firstHighlight = highlight;

                    const shortText = String(text || mid.textContent || '').slice(0, 80);
                    makeAccessibleHighlight(
                        highlight,
                        note ? `Notlu vurgu: ${shortText}` : `Vurgu: ${shortText}`,
                        (e) => onClick?.(groupId, pageNum, e)
                    );
                }

                const number = numbered.find((h) => h.groupId === groupId)?.number || 0;
                if (number && firstHighlight) {
                    const badge = doc.createElement('sup');
                    badge.className = 'highlight-note-badge';
                    badge.textContent = String(number);
                    firstHighlight.appendChild(badge);
                }
            });
        }

        return { highlightTextContent, applyStoredHighlights, selectionCompactRange, boundaryCompactIndex, makeAccessibleHighlight };
    }
);
