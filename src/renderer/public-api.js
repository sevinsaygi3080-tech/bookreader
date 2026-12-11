// Genel API cephesi: EpubViewer/PdfViewer/BookReaderApp köprüleri + tanılama dışa aktarımı.
// script.js'ten ayrıldı (#7 ayrıştırma); window.ePubViewer ve window.debugEPUB.
// Global API
window.ePubViewer = {
    doOpenBook: () => EpubViewer.instance?.doOpenBook(),
    doSidebar: () => {
        // EPUB ve PDF için ortak sidebar aç/kapat
        const wrapper = document.querySelector('.sidebar-wrapper');
        if (!wrapper) return;
        const wasOpen = !wrapper.classList.contains('out');
        wrapper.classList.toggle('out');
        SharedSidebarState.writeOpen(localStorage, !wrapper.classList.contains('out')); // #8
        // Açılışta moda göre içeriği hazırla
        if (!wasOpen) {
            const activeTab = document.querySelector('.tab-list .item.active')?.dataset.tab;
            if (window.bookReaderApp) window.bookReaderApp.prepareSidebar?.(activeTab);
        } else {
            // WCAG 2.4.3: sidebar kapandığında odağı toggle düğmesine geri ver
            document.getElementById('sidebar-toggle-btn')?.focus();
        }
    },
    doFullscreen: () => EpubViewer.instance?.doFullscreen(),
    addOcrWords: (words) => window.bookReaderApp?.addOcrWords(words),
    doSearchNav: (direction) => EpubViewer.instance?.navigateSearchResult(direction),
    clearSearchHighlights: () => EpubViewer.instance?.clearSearchHighlights(),
    collectDiagnostics: () => window.bookReaderApp?.collectDiagnostics?.(),
    exportDiagnostics: async (opts) => {
        // Rapor üretimi BookReaderApp.collectDiagnostics içinde (SharedDiagnostics.buildDiagnostics
        // kullanılır); SharedDiagnostics.collectDiagnostics diye bir API yok — duman testi yakaladı.
        const report = await window.bookReaderApp?.collectDiagnostics?.();
        if (!report) return JSON.stringify({ error: 'rapor üretilemedi' });

        // Tanılama raporu için kullanıcı eylemlerini log halkasına yazar (raporun recentActions bölümü).
        // Burası sadece logları doldurur; raporu kaydetme/dışa aktarma işi save callback'te yapılır.

        // Hata raporu: yapılandırılmış issue hedefi varsa taslak, yoksa panoya kopya (PRIVACY.md).
        const saver = opts?.save || ((content, name) => window.electronAPI?.exportDiagnostics?.(content, name));
        const saved = await window.ePubViewer.reportError(report, saver);
        const status = document.getElementById('diagnostics-status');
        if (status) {
            status.textContent = saved?.canceled ? 'İptal edildi'
                : saved?.success ? `Kaydedildi: ${saved.filePath || 'bookreader-diagnostics.json'}`
                : `Hata: ${saved?.error || 'bilinmiyor'}`;
        }
        return JSON.stringify({
            name: report.name,
            generatedAt: report.generatedAt || '',
            version: report.app?.version || '',
            pdfjs: report.libs?.pdfjs || '',
            total: report.library?.total ?? -1,
            logs: Array.isArray(report.logs) ? report.logs.length : -1,
            actions: Array.isArray(report.recentActions) ? report.recentActions.length : -1,
            actionSample: (report.recentActions || []).slice(-3).map(a => a.text).join(' | '),
        });
    },

    // Hata raporu oluşturur; yapılandırılmış bir issue hedefi varsa (BOOKREADER_ISSUE_URL)
    // tarayıcıda taslak açılır, aksi halde rapor panoya kopyalanır (PRIVACY.md uyumlu varsayılan).
    reportError: async (report, save) => {
        const name = `BookReader - Hata Bildirimi: ${report.name}`;
        const payload = JSON.stringify(report, null, 2);
        // Kaydedilen .json dosyası geçerli JSON olmalı (duman testi alanları doğrular);
        // markdown yalnızca panoya/issue gövdesi içindir.
        const content = `**KitapReader Hata Raporu**\n\n\`\`\`json\n${payload}\n\`\`\`\n\nLütfen bu hatayı yeniden üretmek için adımları belirtin. Bu rapor, uygulamanın durumu, loglar ve son 20 kullanıcı eylemini içerir.`;
        const result = await save(payload, 'bookreader-diagnostics.json');

        if (result?.success) {
            const reportResult = await window.electronAPI?.reportDiagnostics?.(name, result.filePath);
            if (reportResult?.skipped) {
                // Hedef yapılandırılmamış: raporu panoya kopyala, hiçbir dış adres açılmaz.
                if (window.electronAPI?.copyText) window.electronAPI.copyText(content);
                else if (navigator.clipboard?.writeText) navigator.clipboard.writeText(content).catch(() => {});
                return { ...result, skipped: true, copiedToClipboard: true };
            }
            return { ...result, report: reportResult };
        }
        return result;
    },
};
window.debugEPUB = () => {
    console.log('=== Debug ===');
    console.log('EpubViewer Instance:', !!EpubViewer.instance);
    console.log('BookReader App:', !!window.bookReaderApp);
    console.log('PDF Viewer:', !!(window.bookReaderApp && window.bookReaderApp.getPdfViewer));
    console.log('Library:', !!(window.bookReaderApp && window.bookReaderApp.getLibrary));
    console.log('=============');
};
