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

        /**
         * ctx: { container, highlights, document, NodeFilter, confirm, onDelete(gid, page), onOpen(gid), onMenu(gid, page, event) }
         */
        function applyStoredHighlights(ctx, pageNum) {
            const {
                container = null,
                highlights = [],
                document: doc = globalThis.document,
                NodeFilter: nodeFilter = globalThis.NodeFilter,
                confirm: ask = globalThis.confirm,
                onDelete = null,
                onOpen = null,
                onMenu = null,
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
                let compact = '';
                const walker = doc.createTreeWalker(textLayer, nodeFilter.SHOW_TEXT);
                let node;
                while ((node = walker.nextNode())) {
                    if (node.parentElement?.tagName !== 'SPAN') continue;
                    const txt = node.textContent || '';
                    for (let k = 0; k < txt.length; k++) {
                        if (/\s/.test(txt[k])) continue;
                        pos.push({ node, off: k });
                        compact += txt[k];
                    }
                }
                return { pos, lower: trLower(compact) };
            };

            const stored = highlights.filter((h) => h.page === pageNum);
            const numbered = SharedNotes.withNumbers(highlights);
            stored.forEach(({ text, groupId, note, color, occurrence }) => {
                const needle = trLower(String(text || '')).replace(/\s+/g, '');
                if (!needle) return;
                const gid = groupId || `legacy-${pageNum}-${Math.random().toString(36).slice(2, 7)}`;

                // Daha önce vurgulanmamış eşleşmeler (tekrarlayan kelimeler doğru yere gider).
                // occurrence varsa o sıradaki eşleşme hedeflenir; yoksa (eski kayıt) ilk boş eşleşme.
                const { pos, lower } = buildModel();
                const freeStarts = [];
                for (let from = 0; ;) {
                    const idx = lower.indexOf(needle, from);
                    if (idx === -1) break;
                    const free = pos
                        .slice(idx, idx + needle.length)
                        .every((p) => !p.node.parentElement?.closest('.user-highlight'));
                    if (free) freeStarts.push(idx);
                    from = idx + 1;
                }
                if (!freeStarts.length) return;
                const occ = Number.isInteger(occurrence) && occurrence > 0 ? occurrence : 0;
                const start = freeStarts[occ] ?? freeStarts[0];

                // Eşleşen karakterleri düğüm bazlı aralıklara böl
                const runs = [];
                for (let k = start; k < start + needle.length; k++) {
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
                    const mid = startOff > 0 ? n.splitText(startOff) : n;
                    if (endOff - startOff < mid.length) mid.splitText(endOff - startOff);

                    const highlightColor = SharedHighlightColors.normalize(color);
                    const highlight = doc.createElement('span');
                    highlight.className = `user-highlight ${SharedHighlightColors.className(highlightColor)}`;
                    highlight.dataset.group = gid;
                    highlight.dataset.color = highlightColor;
                    highlight.dataset.text = mid.textContent;
                    mid.parentNode.insertBefore(highlight, mid);
                    highlight.appendChild(mid);
                    if (r === 0) firstHighlight = highlight;

                    highlight.addEventListener('click', (e) => {
                        e.stopPropagation();
                        if (note) {
                            // Aç/sil seçimi: menü varsa onu kullan, yoksa doğrudan düzenleyiciyi aç.
                            if (typeof onMenu === 'function') onMenu(gid, pageNum, e);
                            else onOpen?.(gid);
                        } else if (typeof ask === 'function' && ask('Bu vurguyu silmek istiyor musunuz?')) {
                            onDelete?.(gid, pageNum);
                        }
                    });
                }

                const number = numbered.find((h) => h.groupId === gid)?.number || 0;
                if (number && firstHighlight) {
                    const badge = doc.createElement('sup');
                    badge.className = 'highlight-note-badge';
                    badge.textContent = String(number);
                    firstHighlight.appendChild(badge);
                }
            });
        }

        return { highlightTextContent, applyStoredHighlights };
    }
);
