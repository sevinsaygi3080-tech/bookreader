// EPUB Viewer loglayıcısı + tanılama toplama halkası. script.js'ten ayrıldı
// (#7 ayrıştırma); window.Logger ve window.diagAction olarak dışa açılır.
(function () {
    const Logger = {
        enabled: true,
        epubEnabled: false, // Set to true to enable EPUB logs
        log: function (...a) {
            if (!this.enabled || !this.epubEnabled) return;
            console.log("[ePub]", ...a);
        },
        warn: (...a) => console.warn("[ePub]", ...a),
        error: (...a) => console.error("[ePub]", ...a)
    };
    window.Logger = Logger;

    // Tanılama log toplayıcısı: konsol hataları + yakalanamayan olaylar halka arabelleğe akar
    // (rapor boyutu sınırlıdır; bkz. SharedDiagnostics). Tanılama raporu dışa aktarımında kullanılır.
    const diagCollector = (typeof SharedDiagnostics !== 'undefined' && SharedDiagnostics)
        ? SharedDiagnostics.createLogCollector() : null;
    if (diagCollector && typeof SharedDiagnostics.installGlobalCapture === 'function') {
        SharedDiagnostics.installGlobalCapture(window, diagCollector);
    }
    window.diagCollector = diagCollector;

    // Tanılama raporu için kullanıcı eylemlerini log halkasına yazar (raporun recentActions bölümü).
    function diagAction(name, detail) {
        try {
            const d = detail == null ? '' : (typeof detail === 'string' ? detail : JSON.stringify(detail));
            diagCollector?.add('action', [`${name}${d ? ' ' + d : ''}`]);
        } catch { /* yoksay */ }
    }
    window.diagAction = diagAction;
})();
