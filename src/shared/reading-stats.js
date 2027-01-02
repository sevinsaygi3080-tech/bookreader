// Okuma istatistikleri: kitap başına harcanan süre, oturum sayısı, gün bazlıaktivite.
// localStorage'da 'reading-stats-<bookId>' altında JSON olarak saklanır:
//   { totalSeconds, sessions, lastReadAt, days: { 'YYYY-MM-DD': seconds } }
// Yedek dışa/içe aktarımına dahil edilir (backup.js 'readingStats' alanı).
// Saf mantık: storage enjekte edilir (testlerde sahte, uygulamada localStorage).
(function (root, factory) {
    const node = typeof module !== 'undefined' && module.exports;
    const api = factory();
    if (node) module.exports = api;
    if (root) root.SharedReadingStats = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const MAX_DAYS = 366; // gün haritası bounded: en eski günler kırpılır

    function storageKey(bookId) {
        return `reading-stats-${String(bookId)}`;
    }

    // Yerel tarihten 'YYYY-MM-DD' anahtarı üretir (UTC değil, yerel gün sınırı)
    function dayKey(date) {
        const d = date instanceof Date ? date : new Date();
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    }

    function empty() {
        return { totalSeconds: 0, sessions: 0, lastReadAt: null, days: {} };
    }

    // Haftanın başlangıç günü (Pazartesi) anahtarı — haftalık hedef bayrağı için
    function weekKey(date) {
        const d = date instanceof Date ? new Date(date) : new Date();
        const shift = (d.getDay() + 6) % 7; // Pazartesi = 0
        d.setDate(d.getDate() - shift);
        return dayKey(d);
    }

    function normalize(raw) {
        if (!raw || typeof raw !== 'object') return null;
        const days = (raw.days && typeof raw.days === 'object') ? raw.days : {};
        const cleanDays = {};
        for (const [k, v] of Object.entries(days)) {
            const sec = Number(v);
            if (/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(k) && Number.isFinite(sec) && sec > 0) cleanDays[k] = sec;
        }
        return {
            totalSeconds: Math.max(0, Number(raw.totalSeconds) || 0),
            sessions: Math.max(0, Math.round(Number(raw.sessions) || 0)),
            lastReadAt: raw.lastReadAt ? String(raw.lastReadAt) : null,
            days: cleanDays,
        };
    }

    function load(storage, bookId) {
        try {
            const raw = storage.get(storageKey(bookId));
            if (!raw) return null;
            return normalize(JSON.parse(raw));
        } catch (e) {
            return null;
        }
    }

    function save(storage, bookId, stats) {
        try {
            storage.set(storageKey(bookId), JSON.stringify(stats));
        } catch (e) { /* yoksay */ }
    }

    // Gün haritasını bounded tut: MAX_DAYS'tan fazlaysa en eskiyi kırp
    function pruneDays(days) {
        const keys = Object.keys(days).sort();
        if (keys.length <= MAX_DAYS) return days;
        const keep = new Set(keys.slice(keys.length - MAX_DAYS));
        const out = {};
        for (const k of keys) if (keep.has(k)) out[k] = days[k];
        return out;
    }

    // Süre ekle (saniye). at yoksa şimdi.
    function addTime(storage, bookId, seconds, at) {
        const s = Math.floor(Number(seconds));
        if (!Number.isFinite(s) || s <= 0) return load(storage, bookId);
        const stats = load(storage, bookId) || empty();
        const when = at instanceof Date ? at : new Date();
        stats.totalSeconds += s;
        const k = dayKey(when);
        stats.days[k] = (stats.days[k] || 0) + s;
        stats.days = pruneDays(stats.days);
        stats.lastReadAt = when.toISOString();
        save(storage, bookId, stats);
        return stats;
    }

    // Yeni okuma oturumu: sessions + 1
    function beginSession(storage, bookId, at) {
        const stats = load(storage, bookId) || empty();
        const when = at instanceof Date ? at : new Date();
        stats.sessions += 1;
        stats.lastReadAt = when.toISOString();
        save(storage, bookId, stats);
        return stats;
    }

    // Kolaylık: süre + isteğe bağlı oturum başlangıcı tek çağrıda
    function record(storage, bookId, seconds, at, opts) {
        const sessionStart = !!(opts && opts.sessionStart);
        let stats = null;
        if (sessionStart) stats = beginSession(storage, bookId, at);
        if (Number(seconds) > 0) stats = addTime(storage, bookId, seconds, at);
        return stats || load(storage, bookId);
    }

    function loadAll(storage, bookIds) {
        const out = {};
        for (const id of bookIds || []) {
            const s = load(storage, id);
            if (s && (s.totalSeconds > 0 || s.sessions > 0)) out[String(id)] = s;
        }
        return out;
    }

    // Günlük seri: bugünden (veya dün) geriye ardışık aktif gün sayısı
    function streakDays(days, today) {
        if (!days || typeof days !== 'object') return 0;
        const t = today instanceof Date ? new Date(today.getFullYear(), today.getMonth(), today.getDate()) : new Date();
        // Seri bugünden (veya dün) geriye sayar: bugün henüz okunmadıysa dün devam eder
        let cursor = new Date(t);
        if (!days[dayKey(cursor)]) cursor.setDate(cursor.getDate() - 1);
        let streak = 0;
        while (days[dayKey(cursor)]) {
            streak++;
            cursor.setDate(cursor.getDate() - 1);
        }
        return streak;
    }

    // Tüm kitapların istatistiklerinden özet üretir
    function summarize(all) {
        const stats = all && typeof all === 'object' ? all : {};
        const ids = Object.keys(stats);
        let totalSeconds = 0;
        let totalSessions = 0;
        let lastReadAt = null;
        let todaySeconds;
        let longestDay = 0;
        const mergedDays = {};
        const todayK = dayKey(new Date());
        for (const id of ids) {
            const s = stats[id];
            if (!s) continue;
            totalSeconds += Number(s.totalSeconds) || 0;
            totalSessions += Number(s.sessions) || 0;
            if (s.lastReadAt && (!lastReadAt || s.lastReadAt > lastReadAt)) lastReadAt = s.lastReadAt;
            for (const [k, v] of Object.entries(s.days || {})) {
                mergedDays[k] = (mergedDays[k] || 0) + (Number(v) || 0);
            }
        }
        const activeDays = Object.keys(mergedDays).length;
        todaySeconds = mergedDays[todayK] || 0;
        for (const v of Object.values(mergedDays)) longestDay = Math.max(longestDay, Number(v) || 0);
        // Son 7 günün (bugün dahil) toplamı — haftalık hedef ilerlemesi için
        let weekSeconds = 0;
        for (let i = 0; i < 7; i++) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            weekSeconds += Number(mergedDays[dayKey(d)] || 0);
        }
        // Bu ayın toplamı — aylık hedef ilerlemesi için
        const ymPrefix = todayK.slice(0, 7);
        let monthSeconds = 0;
        for (const [k, v] of Object.entries(mergedDays)) {
            if (k.startsWith(ymPrefix)) monthSeconds += Number(v) || 0;
        }
        return {
            bookCount: ids.length,
            totalSeconds,
            totalSessions,
            activeDays,
            todaySeconds,
            weekSeconds,
            monthSeconds,
            longestDaySeconds: longestDay,
            currentStreakDays: streakDays(mergedDays, new Date()),
            lastReadAt,
        };
    }

    // Günlük hedef ilerlemesi: hedef dakika cinsinden; 0 = kapalı.
    function goalProgress(todaySeconds, goalMinutes) {
        const goalSeconds = Math.floor(Number(goalMinutes) || 0) * 60;
        const today = Math.max(0, Math.floor(Number(todaySeconds) || 0));
        if (goalSeconds <= 0) return { percent: 0, met: false, goalSeconds: 0, todaySeconds: today };
        return {
            percent: Math.min(100, Math.round((today / goalSeconds) * 100)),
            met: today >= goalSeconds,
            goalSeconds,
            todaySeconds: today,
        };
    }

    // Süreyi okunabilir metne çevirir. lang 'tr' -> "3 sa 25 dk", 'en' -> "3 h 25 min"
    function formatDuration(seconds, lang) {
        const s = Math.floor(Number(seconds));
        const en = String(lang).toLowerCase() === 'en';
        if (!Number.isFinite(s) || s <= 0) return '—';
        if (s < 60) return en ? `${s} sec` : `${s} sn`;
        const totalMin = Math.floor(s / 60);
        if (totalMin < 60) return en ? `${totalMin} min` : `${totalMin} dk`;
        const h = Math.floor(totalMin / 60);
        const m = totalMin % 60;
        if (en) return m ? `${h} h ${m} min` : `${h} h`;
        return m ? `${h} sa ${m} dk` : `${h} sa`;
    }

    // Yedek için tüm istatistikleri topla: { bookId: stats }
    function exportAll(storage, bookIds) {
        const out = {};
        for (const id of bookIds || []) {
            const s = load(storage, id);
            if (s) out[String(id)] = s;
        }
        return out;
    }

    // Yedekten içe aktar: süreler ve günler toplanır, oturumlar toplanır, en geç lastReadAt alınır
    function importAll(storage, data) {
        if (!data || typeof data !== 'object') return 0;
        let count = 0;
        for (const [bookId, incoming] of Object.entries(data)) {
            const inc = normalize(incoming);
            if (!inc) continue;
            const cur = load(storage, bookId) || empty();
            cur.totalSeconds += inc.totalSeconds;
            cur.sessions += inc.sessions;
            for (const [k, v] of Object.entries(inc.days)) {
                cur.days[k] = (cur.days[k] || 0) + v;
            }
            cur.days = pruneDays(cur.days);
            if (inc.lastReadAt && (!cur.lastReadAt || inc.lastReadAt > cur.lastReadAt)) cur.lastReadAt = inc.lastReadAt;
            save(storage, bookId, cur);
            count++;
        }
        return count;
    }

    // --- Gelişmiş analitik ---

    // Okuma hızı: saniye cinsinden toplam süreye göre kelime/dakika ve sayfa/saat.
    // totalWords: kitabın yaklaşık kelime sayısı (varsa), totalPages: toplam sayfa.
    // progress: 0-100 arası ilerleme yüzdesi.
    function computeReadingSpeed(stats, progress, totalWords, totalPages) {
        const totalSeconds = Math.max(0, Number(stats?.totalSeconds) || 0);
        if (totalSeconds <= 0) return { wpm: 0, pagesPerHour: 0, secondsPerPage: 0 };

        const totalMin = totalSeconds / 60;
        // Kelime/dakika: toplam kelime / toplam dakika (sadece ilerleme yüzdesiyle ölçeklenmiş)
        const wordsRead = totalWords ? Math.round((progress || 0) / 100 * totalWords) : 0;
        const wpm = wordsRead > 0 ? Math.round(wordsRead / totalMin) : 0;

        // Sayfa/saat: okunan sayfa sayısı / saat
        const pagesRead = totalPages ? Math.round((progress || 0) / 100 * totalPages) : 0;
        const pagesPerHour = pagesRead > 0 ? Math.round(pagesRead / (totalSeconds / 3600)) : 0;
        const secondsPerPage = pagesRead > 0 ? Math.round(totalSeconds / pagesRead) : 0;

        return { wpm, pagesPerHour, secondsPerPage };
    }

    // Tahmini bitiş tarihi: mevcut hızla kalan kısmı bitirmek için gereken gün/saat.
    function estimateCompletion(stats, progress, totalPages, goalMinutesPerDay) {
        const totalSeconds = Math.max(0, Number(stats?.totalSeconds) || 0);
        if (totalSeconds <= 0 || !totalPages || !(progress > 0)) return null;

        const pagesRead = Math.round((progress / 100) * totalPages);
        const pagesLeft = totalPages - pagesRead;
        if (pagesLeft <= 0) return { pagesLeft: 0, estimatedDays: 0, estimatedHours: 0, date: null };

        const secondsPerPage = totalSeconds / pagesRead;
        const secondsLeft = pagesLeft * secondsPerPage;
        const hoursLeft = secondsLeft / 3600;

        let estimatedDays = null;
        let estimatedDate = null;
        if (goalMinutesPerDay && goalMinutesPerDay > 0) {
            const goalSecondsPerDay = goalMinutesPerDay * 60;
            const pagesPerDay = goalSecondsPerDay / secondsPerPage;
            if (pagesPerDay > 0) {
                estimatedDays = Math.ceil(pagesLeft / pagesPerDay);
                const d = new Date();
                d.setDate(d.getDate() + estimatedDays);
                estimatedDate = d.toISOString().slice(0, 10);
            }
        }

        return {
            pagesLeft,
            estimatedDays,
            estimatedHours: Math.round(hoursLeft * 10) / 10,
            estimatedDate,
        };
    }

    // Haftalık dağılım: Pazartesi=0 ... Pazar=6.
    function weeklyDistribution(days) {
        const out = new Array(7).fill(0);
        if (!days || typeof days !== 'object') return out;
        for (const [dateKey, seconds] of Object.entries(days)) {
            const sec = Number(seconds) || 0;
            const d = new Date(dateKey + 'T00:00:00');
            const dow = (d.getDay() + 6) % 7; // Pazartesi=0
            out[dow] += sec;
        }
        return out.map(v => Math.round(v));
    }

    // Isı haritası verisi: son N gün için { date: seconds }.
    function heatMapData(days, daysBack = 365) {
        if (!days || typeof days !== 'object') return {};
        const today = new Date();
        const out = {};
        for (let i = 0; i < daysBack; i++) {
            const d = new Date(today);
            d.setDate(today.getDate() - i);
            const k = dayKey(d);
            out[k] = Number(days[k]) || 0;
        }
        return out;
    }

    // Isı haritası yoğunluk kademesi (SAF): saniye → 0-4. Sabit kovalar
    // (öngörülebilir + test edilebilir; bağıl ölçek sürpriz üretir):
    // 0 = boş, 1 = <15 dk, 2 = 15-30 dk, 3 = 30-60 dk, 4 = 60+ dk.
    function heatLevel(seconds) {
        const s = Number(seconds) || 0;
        if (s <= 0) return 0;
        if (s < 900) return 1;
        if (s < 1800) return 2;
        if (s < 3600) return 3;
        return 4;
    }

    // Isı haritası ızgarası (SAF): gün→saniye haritasından Pazartesi-başlangıçlı
    // hafta×gün grid'i kurar. Son sütun bugünüşhaftayı içerir (bugünden sonrası
    // future işaretli — render soluk gösterir). ISO gün anahtarları sözlük
    // sırasında karşılaştırılabilir (future = k > todayKey).
    // Dönüş: { weeks: [[{dayKey, seconds, level, future}×7]×N], activeDays,
    // totalSeconds, maxSeconds }.
    function heatmapGrid(days, weeks = 13, today = new Date()) {
        const dowMon = (today.getDay() + 6) % 7; // Pazartesi=0, Pazar=6
        const mondayThis = new Date(today); mondayThis.setDate(today.getDate() - dowMon);
        const start = new Date(mondayThis); start.setDate(mondayThis.getDate() - (weeks - 1) * 7);
        const todayKey = dayKey(today);
        const grid = [];
        let activeDays = 0;
        let totalSeconds = 0;
        let maxSeconds = 0;
        for (let w = 0; w < weeks; w++) {
            const week = [];
            for (let r = 0; r < 7; r++) {
                const d = new Date(start); d.setDate(start.getDate() + w * 7 + r);
                const k = dayKey(d);
                const seconds = Number(days?.[k]) || 0;
                const future = k > todayKey;
                const level = heatLevel(seconds);
                week.push({ dayKey: k, seconds, level, future });
                if (!future && seconds > 0) {
                    activeDays++;
                    totalSeconds += seconds;
                    if (seconds > maxSeconds) maxSeconds = seconds;
                }
            }
            grid.push(week);
        }
        return { weeks: grid, activeDays, totalSeconds, maxSeconds };
    }

    // CSV dışa aktarma: tüm kitap istatistikleri.
    function exportCSV(allStats, booksById) {
        const lines = [
            'bookId,title,author,format,totalSeconds,totalMinutes,sessions,lastReadAt,activeDays,avgSecondsPerDay',
        ];
        for (const [id, s] of Object.entries(allStats || {})) {
            if (!s) continue;
            const b = booksById?.[id] || {};
            const days = Object.keys(s.days || {}).length;
            const avg = days > 0 ? Math.round(s.totalSeconds / days) : 0;
            const title = String(b.title || '').replace(/"/g, '""');
            const author = String(b.author || '').replace(/"/g, '""');
            const fmt = String(b.format || '').replace(/"/g, '""');
            lines.push(`${id},"${title}","${author}","${fmt}",${s.totalSeconds},${Math.round(s.totalSeconds / 60)},${s.sessions},${s.lastReadAt || ''},${days},${avg}`);
        }
        return lines.join('\n');
    }

    return {
        MAX_DAYS,
        storageKey, dayKey, weekKey, empty, normalize, load, save, pruneDays,
        addTime, beginSession, record, loadAll,
        streakDays, summarize, formatDuration, goalProgress,
        exportAll, importAll,
        computeReadingSpeed, estimateCompletion,
        weeklyDistribution, heatMapData, heatLevel, heatmapGrid, exportCSV,
    };
});
