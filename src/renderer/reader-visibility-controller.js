// Okuyucu görünürlüğü: kitaplık/oku sayfası arasında görünürlük geçişi.
// bookreader-reader-visibility-controller module.
class ReaderVisibilityController {
    #getSidebarOpen = null;
    #setSidebarOpen = null;
    #SharedSidebarState = null;

    init({ getSidebarOpen, setSidebarOpen, SharedSidebarState } = {}) {
        this.#getSidebarOpen = getSidebarOpen || null;
        this.#setSidebarOpen = setSidebarOpen || null;
        this.#SharedSidebarState = SharedSidebarState || null;
    }

    // Kitaplık görünümününü gizle, okuma görünümününü göster
    showReader() {
        const libraryView = document.getElementById('library-view');
        const readerView = document.getElementById('reader-view');

        libraryView?.classList.add('hidden');
        readerView?.classList.remove('hidden');
        // Yeni okuma oturumu kullanıcının kayıtlı tercihine göre başlar (#8).
        // Sayfa tıklaması zaten menüyü kapatıyor; tercih kapalıysa varsayılan kapalı.
        const isOpen = this.#SharedSidebarState?.read?.(localStorage) ?? false;
        this.#setSidebarOpen?.(isOpen, false);
    }

    // Okuma görünümünü gizle, kitaplık görünümünü göster
    hideReader() {
        const libraryView = document.getElementById('library-view');
        const readerView = document.getElementById('reader-view');

        libraryView?.classList.remove('hidden');
        readerView?.classList.add('hidden');
        // Kitaplık görünümünde yeni kitaplar listelense de, okuma oturumu
        // güncel oturum bazlı tercihleri kullanır.
        this.#setSidebarOpen?.(false, false);
    }

    // Sidebar tercihini seslendir (açık/kapalı, kilitli)
    setSidebarOpen(open, animate = true) {
        this.#setSidebarOpen?.(open, animate);
    }
}

window.ReaderVisibilityController = new ReaderVisibilityController();