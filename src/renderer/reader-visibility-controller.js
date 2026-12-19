// Okuyucu görünürlüğü: kitaplık/okuma görünümü geçişi.
// bookreader-reader-visibility-controller module.
class ReaderVisibilityController {
    #getSidebarOpen = null;
    #setSidebarOpen = null;

    init({ getSidebarOpen, setSidebarOpen } = {}) {
        this.#getSidebarOpen = getSidebarOpen || null;
        this.#setSidebarOpen = setSidebarOpen || null;
    }

    // Kitaplığı gizle, okuma görünümünü göster. Yeni oturum kayıtlı
    // kenar menüsü tercihiyle başlar (#8); tercih kalıcı yazılmaz (persist=false).
    showReader() {
        document.getElementById('library-view')?.classList.add('hidden');
        document.getElementById('reader-view')?.classList.remove('hidden');
        this.#setSidebarOpen?.(this.#getSidebarOpen?.() ?? false, false);
    }
}

window.ReaderVisibilityController = new ReaderVisibilityController();