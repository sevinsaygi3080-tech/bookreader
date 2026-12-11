// Hata sınırı: yakalanan hataları tam ekran hata katmanına + Logger'a yazar
// ve yakalanamayan hataları (window.onerror) aynı yola bağlar.
// script.js'ten ayrıldı (#7 ayrıştırma); window.ErrorBoundary olarak dışa açılır.
(function () {
    class ErrorBoundary {
        static handle(context, error) {
            let safeError = error || new Error("Unknown");
            if (!safeError.message) safeError.message = String(error);
            Logger.error(context, safeError);
            const errorEl = document.querySelector(".app .error");
            if (errorEl) {
                errorEl.classList.remove("hidden");
                const titleEl = errorEl.querySelector(".error-title");
                const infoEl = errorEl.querySelector(".error-info");
                if (titleEl) titleEl.textContent = "Hata Olustu";
                if (infoEl) infoEl.textContent = `${context}: ${safeError.message}`;
            }
        }
    }
    window.ErrorBoundary = ErrorBoundary;

    window.onerror = (msg, url, line, col, err) => {
        ErrorBoundary.handle("Beklenmeyen hata", err || new Error(String(msg)));
        return true;
    };
})();
