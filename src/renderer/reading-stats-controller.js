// Okuma istatistikleri: görünür durumda süre biriktirme, hedef bildirimleri
// ve sekmeyi çizme. app.js'teki BookReaderApp istatistik grubu buraya taşındı
// (davranış aynı); uygulama facade ile kitap/kitaplık yollarını sağlar.
(function () {
    let statsBookId = null;
    let statsAccum = 0;
    let statsLastTick = 0;
    let statsTimer = null;
    let statsFlushBound = null;
    let statsRenderToken = 0;
    let facade = null;

    function startReadingStats(bookId) {
        stopReadingStats();
        if (!bookId || !window.SharedReadingStats) return;
        statsBookId = bookId;
        statsAccum = 0;
        statsLastTick = Date.now();
        if (SharedReadingStats.beginSession) SharedReadingStats.beginSession(Storage, bookId);
        statsTimer = setInterval(() => { tickReadingStats(); }, 10000);
        statsFlushBound = () => stopReadingStats();
        window.addEventListener('beforeunload', statsFlushBound);
        diagAction('stats-session-start', { bookId });
    }

    async function tickReadingStats() {
        const now = Date.now();
        const delta = Math.round((now - (statsLastTick || now)) / 1000);
        statsLastTick = now;
        if (delta <= 0) return;
        // Sekme arka plandayken süre duraklatılır (yalnızca görünürken say)
        if (document.visibilityState !== 'visible') return;
        statsAccum = (statsAccum || 0) + delta;
        if (statsAccum >= 10 && statsBookId && window.SharedReadingStats) {
            SharedReadingStats.addTime(Storage, statsBookId, statsAccum);
            statsAccum = 0;
            // Günlük hedef ilk kez aşılırsa bildir (günde bir kez)
            const goalMin = Number(Storage.get('reading-goal', '0')) || 0;
            if (goalMin > 0 && window.SharedReadingStats?.goalProgress && window.SharedReadingStats?.dayKey) {
                const todayK = SharedReadingStats.dayKey();
                const flagKey = `goal-toast-${todayK}`;
                if (!Storage.get(flagKey, '')) {
                    const st = SharedReadingStats.load(Storage, statsBookId);
                    const gp = SharedReadingStats.goalProgress(st?.days?.[todayK] || 0, goalMin);
                    if (gp.met) {
                        Storage.set(flagKey, '1');
                        window.showToast?.('success', toastText('notify.goalMet', { minutes: goalMin }));
                    }
                }
                // Haftalık hedef + seri kilometre taşları (aynı özet üzerinden; bayraklar bağımsız)
                const weekFlagKey = `goal-week-toast-${SharedReadingStats.weekKey ? SharedReadingStats.weekKey() : todayK}`;
                if (window.SharedReadingStats?.summarize && window.SharedReadingStats?.loadAll) {
                    try {
                        const books = await facade?.getLibrary?.()?.getAllBooks?.().catch(() => []) || [];
                        const ids = (books || []).map(b => b.id).filter(Boolean);
                        const sum = SharedReadingStats.summarize(SharedReadingStats.loadAll(Storage, ids));
                        if (!Storage.get(weekFlagKey, '')) {
                            const gpWeek = SharedReadingStats.goalProgress(sum.weekSeconds || 0, goalMin * 7);
                            if (gpWeek.met) {
                                Storage.set(weekFlagKey, '1');
                                window.showToast?.('success', toastText('notify.goalWeekMet', { minutes: goalMin * 7 }));
                            }
                        }
                        // Aylık hedef ilk kez aşılırsa bildir (ayda bir kez)
                        const monthFlagKey = `goal-month-toast-${todayK.slice(0, 7)}`;
                        if (!Storage.get(monthFlagKey, '')) {
                            const gpMonth = SharedReadingStats.goalProgress(sum.monthSeconds || 0, goalMin * 30);
                            if (gpMonth.met) {
                                Storage.set(monthFlagKey, '1');
                                window.showToast?.('success', toastText('notify.goalMonthMet', { minutes: goalMin * 30 }));
                            }
                        }
                        // Okuma serisi kilometre taşları (7/30 gün): aynı seride bir kez bildirilir
                        const streak = sum.currentStreakDays || 0;
                        for (const ms of [7, 30]) {
                            if (streak < ms) continue;
                            const startDate = new Date();
                            startDate.setDate(startDate.getDate() - (streak - 1));
                            const sFlag = `streak-toast-${ms}-${SharedReadingStats.dayKey(startDate)}`;
                            if (!Storage.get(sFlag, '')) {
                                Storage.set(sFlag, '1');
                                window.showToast?.('success', toastText('notify.streakMet', { days: ms }));
                            }
                        }
                    } catch { /* yoksay */ }
                }
            }
        }
    }

    function stopReadingStats() {
        if (statsTimer) { clearInterval(statsTimer); statsTimer = null; }
        if (statsFlushBound) {
            window.removeEventListener('beforeunload', statsFlushBound);
            statsFlushBound = null;
        }
        if (statsAccum > 0 && statsBookId && window.SharedReadingStats) {
            SharedReadingStats.addTime(Storage, statsBookId, statsAccum);
        }
        statsAccum = 0;
        statsBookId = null;
    }

    // İstatistikler sekmesini çizer: açık kitap + genel özet
    async function renderStats() {
        const container = document.querySelector('.sidebar .stats-list');
        if (!container) return;
        const token = (statsRenderToken = (statsRenderToken || 0) + 1);
        const t = (k, vars) => {
            let s = window.I18n?.t?.(k) || k;
            if (vars) for (const [key, val] of Object.entries(vars)) s = s.replace(`{${key}}`, String(val));
            return s;
        };
        const lang = window.I18n?.current?.() || 'tr';
        const fmtDur = (sec) => window.SharedReadingStats?.formatDuration(sec, lang) || '—';
        const goalMin = Number(Storage.get('reading-goal', '0')) || 0;

        const row = (label, value) => {
            const r = document.createElement('div');
            r.className = 'stat-row';
            const l = document.createElement('span');
            l.className = 'stat-label';
            l.textContent = label;
            const v = document.createElement('span');
            v.className = 'stat-value';
            v.textContent = value;
            r.appendChild(l);
            r.appendChild(v);
            return r;
        };
        const section = (label) => {
            const h = document.createElement('div');
            h.className = 'stat-section';
            h.textContent = label;
            return h;
        };

        const frag = document.createDocumentFragment();

        // Açık kitap bölümü
        frag.appendChild(section(t('stats.currentBook')));
        const book = facade?.getCurrentBook?.() || null;
        if (book?.id && window.SharedReadingStats) {
            const st = SharedReadingStats.load(Storage, book.id);
            const pct = SharedReadingProgress.percentFromPosition(book.lastPosition, book.totalPages);
            frag.appendChild(row(`${book.title || book.id} — ${t('stats.progress')}`, `%${pct}`));
            frag.appendChild(row(t('stats.timeSpent'), fmtDur(st?.totalSeconds || 0)));
            frag.appendChild(row(t('stats.sessions'), String(st?.sessions || 0)));
            frag.appendChild(row(t('stats.lastRead'), st?.lastReadAt ? new Date(st.lastReadAt).toLocaleString() : t('stats.lastReadNever')));
            let hl = 0;
            try { hl += JSON.parse(Storage.get(`pdf-highlights-${book.id}`, '[]')).length; } catch (e) {}
            try { hl += JSON.parse(Storage.get(`epub-highlights-${book.id}`, '[]')).length; } catch (e) {}
            frag.appendChild(row(t('stats.highlights'), String(hl)));
            frag.appendChild(row(t('stats.bookmarks'), String(window.SharedBookmarks?.load(Storage, book.id)?.length || 0)));

            // --- Gelişmiş analitik (açık kitap) ---
            const totalWords = book.wordCount || Math.round((book.totalPages || 0) * 280); // ~280 kelime/sayfa varsayımı
            const speed = SharedReadingStats.computeReadingSpeed(st, pct, totalWords, book.totalPages || 0);
            if (speed.wpm > 0 || speed.pagesPerHour > 0) {
                frag.appendChild(section(t('stats.analytics')));
                frag.appendChild(row(t('stats.readingSpeed'), fmtDur(0))); // spacer kaldırılacak, sadece başlık
                frag.appendChild(row(t('stats.wordsPerMinute'), speed.wpm > 0 ? String(speed.wpm) : '—'));
                frag.appendChild(row(t('stats.pagesPerHour'), speed.pagesPerHour > 0 ? String(speed.pagesPerHour) : '—'));
                frag.appendChild(row(t('stats.secondsPerPage'), speed.secondsPerPage > 0 ? String(speed.secondsPerPage) : '—'));
            }
            const completion = SharedReadingStats.estimateCompletion(st, pct, book.totalPages || 0, goalMin);
            if (completion) {
                frag.appendChild(row(t('stats.pagesLeft'), String(completion.pagesLeft)));
                frag.appendChild(row(t('stats.estimatedHours'), String(completion.estimatedHours)));
                frag.appendChild(row(t('stats.estimatedDays'), String(completion.estimatedDays || '—')));
                if (completion.estimatedDate) frag.appendChild(row(t('stats.estimatedDate'), completion.estimatedDate));
            }
        } else {
            const empty = document.createElement('div');
            empty.className = 'stat-empty';
            empty.textContent = t('stats.noBook');
            frag.appendChild(empty);
        }

        // Genel özet bölümü
        frag.appendChild(section(t('stats.overall')));
        try {
            const meta = await window.electronAPI?.loadAllBookMetadata?.();
            if (token !== statsRenderToken) return; // bayat render iptal
            const books = Array.isArray(meta?.books) ? meta.books : [];
            const ids = books.map(b => b.id).filter(Boolean);
            const allStats = window.SharedReadingStats ? SharedReadingStats.loadAll(Storage, ids) : {};
            const sum = window.SharedReadingStats ? SharedReadingStats.summarize(allStats) : null;
            let finished = 0;
            let totalHl = 0;
            let totalBm = 0;
            for (const b of books) {
                const p = SharedReadingProgress.percentFromPosition(b.lastPosition, b.totalPages);
                if (p >= 100) finished++;
                try { totalHl += JSON.parse(Storage.get(`pdf-highlights-${b.id}`, '[]')).length; } catch (e) {}
                try { totalHl += JSON.parse(Storage.get(`epub-highlights-${b.id}`, '[]')).length; } catch (e) {}
                totalBm += window.SharedBookmarks?.load(Storage, b.id)?.length || 0;
            }
            frag.appendChild(row(t('stats.totalBooks'), String(books.length)));
            frag.appendChild(row(t('stats.finished'), String(finished)));
            frag.appendChild(row(t('stats.totalTime'), fmtDur(sum?.totalSeconds || 0)));
            frag.appendChild(row(t('stats.sessions'), String(sum?.totalSessions || 0)));
            frag.appendChild(row(t('stats.today'), fmtDur(sum?.todaySeconds || 0)));
            // Günlük hedef satırı (hedef kapalıysa gösterilmez)
            if (goalMin > 0 && window.SharedReadingStats?.goalProgress) {
                const gp = SharedReadingStats.goalProgress(sum?.todaySeconds || 0, goalMin);
                frag.appendChild(row(t('stats.goal'), `${fmtDur(gp.todaySeconds)} / ${fmtDur(gp.goalSeconds)} (%${gp.percent})`));
                const gpWeek = SharedReadingStats.goalProgress(sum?.weekSeconds || 0, goalMin * 7);
                frag.appendChild(row(t('stats.goalWeek'), `${fmtDur(gpWeek.todaySeconds)} / ${fmtDur(gpWeek.goalSeconds)} (%${gpWeek.percent})`));
                const gpMonth = SharedReadingStats.goalProgress(sum?.monthSeconds || 0, goalMin * 30);
                frag.appendChild(row(t('stats.goalMonth'), `${fmtDur(gpMonth.todaySeconds)} / ${fmtDur(gpMonth.goalSeconds)} (%${gpMonth.percent})`));
            }
            frag.appendChild(row(t('stats.streak'), `${sum?.currentStreakDays || 0}`));
            frag.appendChild(row(t('stats.activeDays'), String(sum?.activeDays || 0)));
            frag.appendChild(row(t('stats.highlights'), String(totalHl)));
            frag.appendChild(row(t('stats.bookmarks'), String(totalBm)));

            // --- Gelişmiş analitik (genel) ---
            if (sum && window.SharedReadingStats) {
                const allBooks = books;
                const booksById = {};
                for (const b of allBooks) booksById[b.id] = b;

                // Günlük süre verilerini birleştir
                const mergedDays = {};
                for (const [id, s] of Object.entries(sum)) {
                    // sum is already merged from summarize, but we need per-book days for heat map
                }
                // Tüm kitaplardan günlük verileri topla
                const ids = allBooks.map(b => b.id).filter(Boolean);
                const allStatMap = window.SharedReadingStats.loadAll(Storage, ids);
                const mergedDaysAll = {};
                for (const [id, s] of Object.entries(allStatMap)) {
                    if (!s) continue;
                    for (const [k, v] of Object.entries(s.days || {})) {
                        mergedDaysAll[k] = (mergedDaysAll[k] || 0) + Number(v) || 0;
                    }
                }

                frag.appendChild(section(t('stats.analytics')));

                // Haftalık dağılım
                const weekly = window.SharedReadingStats.weeklyDistribution(mergedDaysAll);
                const dowNames = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
                const dowNamesEn = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
                const peakDow = weekly.indexOf(Math.max(...weekly));
                const dowLabel = lang === 'en' ? dowNamesEn[peakDow] : dowNames[peakDow];
                frag.appendChild(row(t('stats.weeklyDistribution'), peakDow >= 0 ? dowLabel : '—'));

                // Okuma geçmişi ısı haritası (GÖRSEL grid — son 13 hafta).
                // Veri: mergedDaysAll (tüm kitapların gün→saniye haritası).
                // Saf ızgara + kademeler: SharedReadingStats.heatmapGrid/heatLevel
                // (birim testli). Accent tabanlı CSS tema/night-mode ile uyumlu.
                const HEATMAP_WEEKS = 13;
                const heatGrid = window.SharedReadingStats?.heatmapGrid
                    ? SharedReadingStats.heatmapGrid(mergedDaysAll, HEATMAP_WEEKS) : null;
                if (heatGrid) {
                    frag.appendChild(section(t('stats.heatmapTitle')));
                    const heatSummary = document.createElement('div');
                    heatSummary.className = 'stat-heatmap-summary';
                    heatSummary.textContent = t('stats.heatmapSummary',
                        { weeks: HEATMAP_WEEKS, active: heatGrid.activeDays, total: fmtDur(heatGrid.totalSeconds) });
                    frag.appendChild(heatSummary);
                    const gridEl = document.createElement('div');
                    gridEl.className = 'stat-heatmap';
                    gridEl.setAttribute('role', 'img');
                    gridEl.setAttribute('aria-label', t('stats.heatmapAria',
                        { active: heatGrid.activeDays, total: fmtDur(heatGrid.totalSeconds) }));
                    for (const week of heatGrid.weeks) {
                        const col = document.createElement('div');
                        col.className = 'stat-heatmap-col';
                        for (const cell of week) {
                            const c = document.createElement('div');
                            c.className = 'stat-heatmap-cell' + (cell.future ? ' future' : ' l' + cell.level);
                            if (!cell.future) {
                                const dt = new Date(cell.dayKey + 'T00:00:00');
                                c.title = `${dt.toLocaleDateString(lang === 'en' ? 'en-GB' : 'tr-TR')} — ${fmtDur(cell.seconds)}`;
                            }
                            col.appendChild(c);
                        }
                        gridEl.appendChild(col);
                    }
                    frag.appendChild(gridEl);
                    // Lejant: Az [0-4 kademeler] Çok
                    const legend = document.createElement('div');
                    legend.className = 'stat-heatmap-legend';
                    legend.appendChild(document.createTextNode(t('stats.heatmapLess')));
                    for (let lv = 0; lv <= 4; lv++) {
                        const lc = document.createElement('span');
                        lc.className = 'stat-heatmap-cell l' + lv + ' legend';
                        legend.appendChild(lc);
                    }
                    legend.appendChild(document.createTextNode(t('stats.heatmapMore')));
                    frag.appendChild(legend);
                }

                // CSV dışa aktar
                const csvBtn = document.createElement('button');
                csvBtn.type = 'button';
                csvBtn.className = 'link-button';
                csvBtn.textContent = t('stats.exportCSV');
                csvBtn.addEventListener('click', () => {
                    const csv = window.SharedReadingStats.exportCSV(allStatMap, booksById);
                    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `bookreader-stats-${new Date().toISOString().slice(0, 10)}.csv`;
                    a.click();
                    URL.revokeObjectURL(url);
                });
                const btnRow = document.createElement('div');
                btnRow.className = 'stat-row';
                btnRow.appendChild(csvBtn);
                frag.appendChild(btnRow);
            }
        } catch (e) {
            console.warn('[App] Stats failed to load:', e);
        }

        // Depolama bölümü (meta kayıtlarındaki fileSize üzerinden)
        if (window.SharedStorageStats && token === statsRenderToken) {
            try {
                const entries = await facade?.getLibrary?.()?.getAllBooks?.().catch(() => null);
                if (token !== statsRenderToken) return;
                if (Array.isArray(entries)) {
                    const st = SharedStorageStats.summarize(entries);
                    frag.appendChild(section(t('stats.storage')));
                    frag.appendChild(row(t('stats.storageTotal'), SharedStorageStats.formatBytes(st.totalBytes, lang)));
                    frag.appendChild(row(t('stats.storageSized'), `${st.sizedCount}/${st.bookCount}`));
                    for (const fmt of ['pdf', 'epub']) {
                        const f = st.byFormat[fmt];
                        if (f) frag.appendChild(row(fmt.toUpperCase(), `${f.count} · ${SharedStorageStats.formatBytes(f.bytes, lang)}`));
                    }
                    for (const b of st.largest.slice(0, 3)) {
                        const label = b.title.length > 26 ? b.title.slice(0, 25) + '…' : b.title;
                        frag.appendChild(row(label, SharedStorageStats.formatBytes(b.bytes, lang)));
                    }
                }
            } catch (e) { console.warn('[App] stats storage failed:', e); }
        }

        if (token !== statsRenderToken) return;
        container.replaceChildren(frag);
    }

    window.ReadingStatsController = {
        init(nextFacade) { facade = nextFacade || null; },
        start: startReadingStats,
        stop: stopReadingStats,
        render: renderStats,
    };
})();
