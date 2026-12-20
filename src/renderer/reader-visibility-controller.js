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

    // Okuma görünümünü gizle, kitaplık görünümünü göster. Kenar menüsü tercihine
    // dokunmaz (kitaplığa dönüş oturum bazlı tercihleri korumalı).
    showLibrary() {
        document.getElementById('library-view')?.classList.remove('hidden');
        document.getElementById('reader-view')?.classList.add('hidden');
    }
}

window.ReaderVisibilityController = new ReaderVisibilityController();