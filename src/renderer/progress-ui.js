// Okuma ilerlemesi çubuğu işaretleri: vurgu rozetleri + bölüm çentikleri.
// script.js'ten ayrıldı (#7 ayrıştırma); window.updateProgressMarkers ve
// window.updateChapterTicks olarak dışa açılır.
(function () {
    // Okuma ilerlemesi çubuğuna vurgu işaretleri basar (marks: [{ percent, color }]).
    function updateProgressMarkers(marks) {
        const wrap = document.getElementById('reading-progress');
        if (!wrap) return;
        wrap.querySelectorAll('.progress-marker').forEach(el => el.remove());
        for (const m of Array.isArray(marks) ? marks : []) {
            const p = Number(m?.percent);
            if (!Number.isFinite(p)) continue;
            const el = document.createElement('span');
            el.className = 'progress-marker';
            el.style.left = `${Math.max(0, Math.min(100, p))}%`;
            if (m.color) el.style.setProperty('--pm', String(m.color));
            if (Number.isInteger(m.page) && m.page > 0) el.dataset.page = String(m.page);
            if (typeof m.cfi === 'string' && m.cfi) el.dataset.cfi = m.cfi;
            el.title = `%${window.SharedReadingProgress?.clampPercent?.(p) ?? Math.round(p)}`;
            wrap.appendChild(el);
        }
    }

    // Bölüm çentikleri: ilerleme çubuğuna içindekiler adımları basar (ticks: [{ percent, label, href?/page?/cfi? }]).
    function updateChapterTicks(ticks) {
        const wrap = document.getElementById('reading-progress');
        if (!wrap) return;
        wrap.querySelectorAll('.progress-chapter').forEach(el => el.remove());
        for (const t of Array.isArray(ticks) ? ticks : []) {
            const p = Number(t?.percent);
            if (!Number.isFinite(p)) continue;
            const el = document.createElement('span');
            el.className = 'progress-chapter';
            el.style.left = `${Math.max(0, Math.min(100, p))}%`;
            if (typeof t.href === 'string' && t.href) el.dataset.href = t.href;
            if (Number.isInteger(t.page) && t.page > 0) el.dataset.page = String(t.page);
            if (typeof t.cfi === 'string' && t.cfi) el.dataset.cfi = t.cfi;
            const pct = window.SharedReadingProgress?.clampPercent?.(p) ?? Math.round(p);
            el.title = t.label ? `${t.label} — %${pct}` : `%${pct}`;
            wrap.appendChild(el);
        }
    }

    window.updateProgressMarkers = updateProgressMarkers;
    window.updateChapterTicks = updateChapterTicks;
})();
