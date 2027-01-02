// SharedReadingStats: süre biriktirme, oturum, gün serisi, özet, süre formatı, yedek
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const S = require('../src/shared/reading-stats.js');
const Backup = require('../src/shared/backup.js');

function memStorage() {
    const m = new Map();
    return {
        get: (k) => (m.has(k) ? m.get(k) : null),
        set: (k, v) => m.set(k, String(v)),
        remove: (k) => m.delete(k),
        _map: m,
    };
}

const HTML = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/index.html'), 'utf8');
const SCRIPT = ''; // eski script.js kaldırıldı; kaynak diğer dosyalarda
const APP = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/app.js'), 'utf8');
const STYLE = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/style.css'), 'utf8');
const I18N = fs.readFileSync(path.join(__dirname, '..', 'src/shared/i18n.js'), 'utf8');
const BACKUP = fs.readFileSync(path.join(__dirname, '..', 'src/shared/backup.js'), 'utf8');
const STATSC = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'reading-stats-controller.js'), 'utf8');

test('stats: dayKey yerel YYYY-MM-DD üretir', () => {
    assert.match(S.dayKey(new Date(2026, 0, 5)), /^2026-01-05$/);
    assert.match(S.dayKey(new Date(2026, 11, 31)), /^2026-12-31$/);
});

test('stats: addTime süre ve gün biriktirir, lastReadAt günceller', () => {
    const s = memStorage();
    const at = new Date(2026, 5, 10, 12, 0, 0);
    S.addTime(s, 'b', 65, at);
    S.addTime(s, 'b', 60, new Date(2026, 5, 10, 13, 0, 0));
    const st = S.load(s, 'b');
    assert.strictEqual(st.totalSeconds, 125);
    assert.strictEqual(st.days['2026-06-10'], 125);
    assert.ok(st.lastReadAt);
    // Negatif/sıfır süre eklemez
    S.addTime(s, 'b', -5, at);
    S.addTime(s, 'b', 0, at);
    assert.strictEqual(S.load(s, 'b').totalSeconds, 125);
});

test('stats: beginSession oturum sayısını artırır', () => {
    const s = memStorage();
    S.beginSession(s, 'b');
    S.beginSession(s, 'b');
    const st = S.load(s, 'b');
    assert.strictEqual(st.sessions, 2);
    assert.strictEqual(st.totalSeconds, 0);
});

test('stats: record sessionStart ile ikisini birden yapar', () => {
    const s = memStorage();
    S.record(s, 'b', 30, new Date(), { sessionStart: true });
    const st = S.load(s, 'b');
    assert.strictEqual(st.sessions, 1);
    assert.strictEqual(st.totalSeconds, 30);
});

test('stats: bozuk JSON karşısında null döner (güvenli)', () => {
    const s = memStorage();
    s.set(S.storageKey('b'), '{bozuk');
    assert.strictEqual(S.load(s, 'b'), null);
    // geçersiz gün anahtarları temizlenir
    s.set(S.storageKey('b'), JSON.stringify({ totalSeconds: 10, sessions: 1, days: { 'bad-key': 5, '2026-01-01': 10, '2026-13-99': 3 } }));
    const st = S.load(s, 'b');
    assert.deepStrictEqual(Object.keys(st.days), ['2026-01-01']);
});

test('stats: gün haritası MAX_DAYS ile bounded (en eski kırpılır)', () => {
    const s = memStorage();
    const st0 = S.empty();
    for (let i = 0; i < S.MAX_DAYS + 50; i++) {
        const d = new Date(2025, 0, 1 + i);
        st0.days[S.dayKey(d)] = 10;
    }
    st0.days = S.pruneDays(st0.days);
    assert.strictEqual(Object.keys(st0.days).length, S.MAX_DAYS);
    // en yenisi (en son gün) korunur
    const last = S.dayKey(new Date(2025, 0, 1 + S.MAX_DAYS + 49));
    assert.ok(st0.days[last]);
});

test('stats: streakDays ardışık günleri sayar (bugün yoksa dün başlar)', () => {
    const today = new Date(2026, 5, 15); // 2026-06-15
    const days = {};
    const d = (offset) => { const x = new Date(today); x.setDate(x.getDate() - offset); return S.dayKey(x); };
    days[d(0)] = 10; days[d(1)] = 20; days[d(2)] = 30; // 3 ardışık gün
    assert.strictEqual(S.streakDays(days, today), 3);
    // Bugün yoksa ama dün varsa seri dünle başlar
    const days2 = { [d(1)]: 20, [d(2)]: 30 };
    assert.strictEqual(S.streakDays(days2, today), 2);
    // Boşluk varsa seri kırılır
    const days3 = { [d(0)]: 10, [d(3)]: 30 };
    assert.strictEqual(S.streakDays(days3, today), 1);
    assert.strictEqual(S.streakDays({}, today), 0);
});

test('stats: summarize tüm kitapları toplar', () => {
    const s = memStorage();
    const today = new Date();
    const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
    // Ay sınırı gerçekliği: ayın 1'inde "dün" farklı aydadır. monthSeconds
    // takvim ayı (YYYY-MM prefix) toplar → dün aynı ayda değilse sayılmaz.
    // weekSeconds kayan 7 gün olduğundan dünü HER ZAMAN kapsar (koşulsuz).
    // (2027-01-01'de bu koşulsuz iddia testi kırmızıya düşürdü — tarih sınırı
    // test hatası; implementasyon doğruyu yapmıştı.)
    const sameMonth = yesterday.getFullYear() === today.getFullYear()
        && yesterday.getMonth() === today.getMonth();
    S.addTime(s, 'a', 600, yesterday);
    S.beginSession(s, 'a', yesterday);
    S.addTime(s, 'b', 1200, today);
    S.beginSession(s, 'b', today);
    S.beginSession(s, 'b', today);
    const all = S.loadAll(s, ['a', 'b', 'yok']);
    const sum = S.summarize(all);
    assert.strictEqual(sum.bookCount, 2);
    assert.strictEqual(sum.totalSeconds, 1800);
    assert.strictEqual(sum.totalSessions, 3);
    assert.strictEqual(sum.activeDays, 2);
    assert.strictEqual(sum.todaySeconds, 1200);
    assert.strictEqual(sum.weekSeconds, 1800, 'hafta bugünü ve dünü kapsar');
    assert.strictEqual(sum.monthSeconds, sameMonth ? 1800 : 1200,
        sameMonth ? 'ay bugünü ve dünü kapsar (aynı ay)' : 'ay sınıri: dün farklı ayda, sayılmaz');
    // 7 günden eski kayıt haftaya girmez
    const s2 = memStorage();
    const oldDay = new Date(); oldDay.setDate(oldDay.getDate() - 8);
    S.addTime(s2, 'a', 9999, oldDay);
    S.addTime(s2, 'a', 300, today);
    assert.strictEqual(S.summarize(S.loadAll(s2, ['a'])).weekSeconds, 300, 'eski kayıt hafta dışında');
    // Geçen aydan kayıt aya girmez
    const s3 = memStorage();
    const lastMonth = new Date(); lastMonth.setDate(1); lastMonth.setDate(lastMonth.getDate() - 1);
    S.addTime(s3, 'a', 7777, lastMonth);
    S.addTime(s3, 'a', 300, today);
    assert.strictEqual(S.summarize(S.loadAll(s3, ['a'])).monthSeconds, 300, 'geçen ay kayıt ay dışında');
    assert.strictEqual(sum.longestDaySeconds, 1200);
    assert.ok(sum.currentStreakDays >= 1, 'seri en az 1 olmalı');
    assert.ok(sum.lastReadAt);
    // Boş özet
    const empty = S.summarize({});
    assert.strictEqual(empty.bookCount, 0);
    assert.strictEqual(empty.totalSeconds, 0);
});

test('stats: goalProgress hedef ilerlemesi', () => {
    assert.deepStrictEqual(S.goalProgress(0, 0), { percent: 0, met: false, goalSeconds: 0, todaySeconds: 0 }, 'hedef kapalı');
    assert.deepStrictEqual(S.goalProgress(600, 20), { percent: 50, met: false, goalSeconds: 1200, todaySeconds: 600 }, 'yarım hedef');
    assert.deepStrictEqual(S.goalProgress(1200, 20), { percent: 100, met: true, goalSeconds: 1200, todaySeconds: 1200 }, 'hedefe ulaşıldı');
    assert.strictEqual(S.goalProgress(99999, 20).percent, 100, 'yüzde 100de kırpılır');
    assert.strictEqual(S.goalProgress(-5, 20).todaySeconds, 0, 'negatif bugün 0 sayılır');
    assert.strictEqual(S.goalProgress(600, 'x').goalSeconds, 0, 'geçersiz hedef kapalı sayılır');
    assert.strictEqual(S.goalProgress(600, 20.9).goalSeconds, 1200, 'ondalıklı hedef dakikaya yuvarlanır');
});

test('stats: weekKey haftanın pazartesini verir', () => {
    // 2026-12-11 Cuma -> 2026-12-07 Pazartesi
    assert.strictEqual(S.weekKey(new Date(2026, 11, 11)), '2026-12-07');
    assert.strictEqual(S.weekKey(new Date(2026, 11, 7)), '2026-12-07', 'pazartesinin kendisi');
    assert.strictEqual(S.weekKey(new Date(2026, 11, 13)), '2026-12-07', 'pazar onceki pazartesiye');
    assert.strictEqual(S.weekKey(new Date(2026, 11, 14)), '2026-12-14', 'sonraki pazartesi');
    assert.strictEqual(S.weekKey(new Date(2027, 0, 1)), '2026-12-28', 'yil sinirinda geri sarar');
});

test('stats: formatDuration tr/en formatlar', () => {
    assert.strictEqual(S.formatDuration(0, 'tr'), '—');
    assert.strictEqual(S.formatDuration(45, 'tr'), '45 sn');
    assert.strictEqual(S.formatDuration(45, 'en'), '45 sec');
    assert.strictEqual(S.formatDuration(300, 'tr'), '5 dk');
    assert.strictEqual(S.formatDuration(300, 'en'), '5 min');
    assert.strictEqual(S.formatDuration(3600, 'tr'), '1 sa');
    assert.strictEqual(S.formatDuration(3600, 'en'), '1 h');
    assert.strictEqual(S.formatDuration(5400, 'tr'), '1 sa 30 dk');
    assert.strictEqual(S.formatDuration(5400, 'en'), '1 h 30 min');
});

test('stats: exportAll/importAll yedek aktarımı (toplama ile merge)', () => {
    const s1 = memStorage();
    S.addTime(s1, 'a', 100, new Date(2026, 5, 10));
    S.beginSession(s1, 'a');
    const data = S.exportAll(s1, ['a', 'yok']);
    assert.ok(data.a);

    const s2 = memStorage();
    S.addTime(s2, 'a', 50, new Date(2026, 5, 10));
    const count = S.importAll(s2, data);
    assert.strictEqual(count, 1);
    const st = S.load(s2, 'a');
    assert.strictEqual(st.totalSeconds, 150, 'süreler toplanır');
    assert.strictEqual(st.sessions, 1);
    assert.strictEqual(st.days['2026-06-10'], 150);
    // Tekrar import: süreler ikiye katlanır (toplama merge) — kabul edilen davranış
    S.importAll(s2, data);
    assert.strictEqual(S.load(s2, 'a').totalSeconds, 250);
});

test("stats: kablo — script etiketi, sekme, panel, takip ve yedek bağlamaları tanımlı", () => {
    assert.ok(HTML.includes('../shared/reading-stats.js'), 'index.html script etiketi yok');
    assert.ok(HTML.includes('data-tab="stats"'), 'istatistik sekmesi yok');
    assert.ok(HTML.includes('id="panel-stats"'), 'istatistik paneli yok');
    assert.ok(HTML.includes('stats-list'), 'istatistik listesi yok');
    const STATSC = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'reading-stats-controller.js'), 'utf8');
    assert.ok(APP.includes('ReadingStatsController?.start(book.id)'), 'oturum başlatma yok');
    assert.ok(APP.includes('ReadingStatsController?.stop()'), 'oturum durdurma yok');
    assert.ok(STATSC.includes('tickReadingStats'), 'süre tick yok');
    assert.ok(STATSC.includes("document.visibilityState !== 'visible'"), 'görünürlük kontrolü yok');
    assert.ok(STATSC.includes('SharedReadingStats.beginSession(Storage, bookId)'), 'oturum kaydı yok');
    assert.ok(STATSC.includes('SharedReadingStats.addTime(Storage, statsBookId'), 'süre kaydı yok');
    assert.ok(APP.includes("activeTab === 'stats') window.ReadingStatsController?.render()"), 'sekme render hook yok');
    assert.ok(STATSC.includes('SharedReadingStats.summarize'), 'özet çağrısı yok');
    const BACKUPC = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'backup-controller.js'), 'utf8');
    assert.ok(BACKUPC.includes('SharedReadingStats.importAll(Storage, backupData.readingStats)'), 'içe aktarma yok');
    assert.ok(BACKUPC.includes('SharedReadingStats.load(Storage, book.id)'), 'dışa aktarma yok');
    assert.ok(STYLE.includes('.stat-row'), 'istatistik CSS yok');
    // i18n anahtarları iki ana dilde (ar/he kısmi sözlükler de içerebilir)
    for (const key of ['tab.stats', 'stats.overall', 'stats.totalTime', 'stats.streak', 'stats.timeSpent', 'stats.noBook']) {
        const n = I18N.split(`'${key}'`).length - 1;
        assert.ok(n >= 2, `i18n anahtarı her iki dilde olmalı: ${key}`);
    }
    // yedek alanı
    assert.ok(BACKUP.includes('readingStats'), 'backup.js readingStats alanı yok');
    const backup = Backup.createBackup({ books: [{ id: 'x' }], readingStats: { x: S.empty() } });
    assert.ok(backup.readingStats.x);
    const norm = Backup.normalizeBackup({ format: Backup.FORMAT, version: Backup.VERSION, books: [] });
    assert.deepStrictEqual(norm.readingStats, {}, 'eski yedek geriye dönük uyumlu');
});

test('stats: computeReadingSpeed wpm/sayfa-saat hesaplar', () => {
    const st = { totalSeconds: 3600, sessions: 2 }; // 1 saat okuma
    // 1000 kelime, %50 ilerleme = 500 kelime okundu, 1 saatte -> 500 WPM? Hayır: 1 saatte 500 kelime = 500/60 ≈ 8 WPM (düşük ama test için)
    const sp = S.computeReadingSpeed(st, 50, 1000, 200);
    assert.strictEqual(sp.wpm, 8, '500 kelime / 60 dk ≈ 8 WPM');
    assert.strictEqual(sp.pagesPerHour, 100, '100 sayfa / 1 saat');
    assert.strictEqual(sp.secondsPerPage, 36, '3600 sn / 100 sayfa');

    // Sıfır süre -> sıfır hız
    const empty = S.computeReadingSpeed({ totalSeconds: 0 }, 0, 0, 0);
    assert.deepStrictEqual(empty, { wpm: 0, pagesPerHour: 0, secondsPerPage: 0 });
});

test('stats: estimateCompletion tahmini bitiş', () => {
    const st = { totalSeconds: 3600 }; // 1 saat, 100 sayfa okundu (%50)
    const comp = S.estimateCompletion(st, 50, 200, 30); // günde 30 dk hedef
    assert.strictEqual(comp.pagesLeft, 100);
    assert.ok(comp.estimatedHours > 0);
    assert.ok(comp.estimatedDays > 0);
    assert.ok(comp.estimatedDate, 'tahmini tarih dönmeli');

    // Zaten bitmiş kitap
    const done = S.estimateCompletion(st, 100, 200, 30);
    assert.deepStrictEqual(done, { pagesLeft: 0, estimatedDays: 0, estimatedHours: 0, date: null });

    // Veri yoksa null
    assert.strictEqual(S.estimateCompletion(null, 0, 0, 0), null);
});

test('stats: weeklyDistribution', () => {
    const days = { '2026-06-10': 7200, '2026-06-11': 3600 }; // 2 saat, 1 saat
    const weekly = S.weeklyDistribution(days);
    assert.strictEqual(weekly.length, 7);
    assert.strictEqual(weekly.reduce((a, b) => a + b, 0), 10800);

    // Boş
    assert.deepStrictEqual(S.weeklyDistribution({}), new Array(7).fill(0));
});

test('stats: heatMapData son N gün', () => {
    const today = new Date();
    const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
    const days = {};
    days[S.dayKey(today)] = 600;
    days[S.dayKey(yesterday)] = 300;
    const hm = S.heatMapData(days, 5);
    assert.ok(Object.keys(hm).length <= 5);
    assert.strictEqual(hm[S.dayKey(today)], 600);
    assert.strictEqual(hm[S.dayKey(yesterday)], 300);
    // Tarih dışındaki günler 0 olmalı
    const d3 = new Date(today); d3.setDate(d3.getDate() - 3);
    assert.strictEqual(hm[S.dayKey(d3)], 0);
});

test('stats: exportCSV CSV biçiminde döner', () => {
    const allStats = {
        'b1': { totalSeconds: 3600, sessions: 2, lastReadAt: '2026-06-10T10:00:00Z', days: { '2026-06-10': 3600 } },
    };
    const booksById = { b1: { title: 'Test Kitap', author: 'Yazar', format: 'epub' } };
    const csv = S.exportCSV(allStats, booksById);
    assert.ok(csv.startsWith('bookId,title,author,format,'));
    assert.ok(csv.includes('b1'));
    assert.ok(csv.includes('Test Kitap'));
    assert.ok(csv.includes('Yazar'));
    assert.ok(csv.includes('epub'));
    assert.ok(csv.includes('3600'));
    assert.ok(csv.includes('60')); // 3600/60 = 60 dakika
    assert.ok(csv.includes('2')); // sessions
    // CSV yoksa boş başlık
    const emptyCsv = S.exportCSV({}, {});
    assert.ok(emptyCsv.startsWith('bookId,title,'));
});

test("stats: kablo — yeni analitik i18n anahtarları iki dilde", () => {
    for (const key of ['stats.analytics', 'stats.readingSpeed', 'stats.wordsPerMinute',
        'stats.pagesPerHour', 'stats.estimatedCompletion', 'stats.exportCSV',
        'stats.heatmapTitle', 'stats.heatmapSummary', 'stats.heatmapAria',
        'stats.heatmapLess', 'stats.heatmapMore']) {
        const n = I18N.split(`'${key}'`).length - 1;
        assert.ok(n >= 2, `i18n anahtarı her iki dilde olmalı: ${key}`);
    }
    assert.ok(STATSC.includes('computeReadingSpeed'), 'okuma hızı çağrısı yok');
    assert.ok(STATSC.includes('estimateCompletion'), 'tahmini bitiş çağrısı yok');
    assert.ok(STATSC.includes('weeklyDistribution'), 'haftalık dağılım çağrısı yok');
    // Isı haritası artık GÖRSEL grid: heatmapGrid (heatMapData veri katmanı
    // public API olarak kaldı; controller görsel ızgarayı heatmapGrid kurar).
    assert.ok(STATSC.includes('heatmapGrid'), 'ısı haritası çağrısı yok');
    assert.ok(STATSC.includes('exportCSV'), 'CSV dışa aktarma yok');
});

test('stats: heatLevel sabit kovalar (0-4)', () => {
    assert.strictEqual(S.heatLevel(0), 0);
    assert.strictEqual(S.heatLevel(-5), 0, 'negatif → boş');
    assert.strictEqual(S.heatLevel(null), 0, 'null → boş');
    assert.strictEqual(S.heatLevel(899), 1, '<15 dk');
    assert.strictEqual(S.heatLevel(900), 2, '15-30 dk');
    assert.strictEqual(S.heatLevel(1799), 2);
    assert.strictEqual(S.heatLevel(1800), 3, '30-60 dk');
    assert.strictEqual(S.heatLevel(3599), 3);
    assert.strictEqual(S.heatLevel(3600), 4, '60+ dk');
});

test('stats: heatmapGrid — Pazartesi-başlangıçlı grid, future + özet', () => {
    const today = new Date(2027, 0, 13); // Çarşamba
    const y = new Date(today); y.setDate(today.getDate() - 1);
    const days = {};
    days[S.dayKey(today)] = 1200;
    days[S.dayKey(y)] = 600;
    const g = S.heatmapGrid(days, 13, today);
    assert.strictEqual(g.weeks.length, 13);
    assert.strictEqual(g.weeks[0].length, 7);
    assert.strictEqual(g.activeDays, 2);
    assert.strictEqual(g.totalSeconds, 1800);
    assert.strictEqual(g.maxSeconds, 1200);
    // Son sütun bugünüşhaftayı içerir: bugün future DEĞİL, yarın future.
    const lastCol = g.weeks[12];
    const todayCell = lastCol.find((c) => c.dayKey === S.dayKey(today));
    assert.ok(todayCell && !todayCell.future, 'bugün future olamaz');
    assert.strictEqual(todayCell.level, 2, '1200s = 20 dk → kademe 2');
    const tomorrow = new Date(2027, 0, 14);
    const futureCell = lastCol.find((c) => c.dayKey === S.dayKey(tomorrow));
    assert.ok(futureCell && futureCell.future, 'bugünden sonrası future');
    // Pazartesi-başlangıç: ilk hücre Pazartesi (getDay()===1).
    const startDow = new Date(g.weeks[0][0].dayKey + 'T00:00:00').getDay();
    assert.strictEqual(startDow, 1, 'grid Pazartesi başlar');
    // Boş gün: level 0, seconds 0.
    const emptyCell = g.weeks[0][3]; // Perşembe (12 hafta önce) — verisiz
    assert.strictEqual(emptyCell.level, 0);
    assert.strictEqual(emptyCell.seconds, 0);
    assert.strictEqual(emptyCell.future, false);
});
