// Kapak tabanlı tema denetleyici.
// Kitap kapak resiminden arka plan, metin ve akcent renklerini çıkarır
// ve EPUB/PDF okuyucu arayüzüne uygular. Kullanıcı tercihiyle açılıp kapanabilir.
(function () {
    let enabled = true;
    let facade = null; // { getCurrentBook, getCurrentFormat, getEpubViewer, getPdfViewer }
    let currentBookId = null;
    let currentTheme = null; // { bg, fg, accent, source }

    // localStorage anahtarı: kitap başına tema tercihi
    function storageKey(bookId) {
        return `cover-theme-${String(bookId || '')}`;
    }

    // Varsayılan tema (kullanıcı tercihi yoksa veya kapak çıkarılamazsa)
    function defaultTheme() {
        return window.SharedCoverColors?.defaultTheme?.() || { bg: '#fff', fg: '#000', accent: '#1565c0' };
    }

    // Tema depolanır ve uygulanır
    function applyTheme(theme) {
        if (!theme) return;
        currentTheme = theme;
        // Genel CSS değişkenleri (EPUB, PDF ve tüm sayfa için)
        document.documentElement.style.setProperty('--cover-bg', theme.bg);
        document.documentElement.style.setProperty('--cover-fg', theme.fg);
        document.documentElement.style.setProperty('--cover-accent', theme.accent);
    }

    // Kitap açıldığında kapaktan tema çıkar ve uygula
    async function onBookOpened(book) {
        if (!enabled || !book) return;
        currentBookId = book.id || null;

        // Kullanıcı daha önce bu kitap için tema seçmişse onu kullan
        const saved = Storage.get(storageKey(currentBookId));
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                if (parsed.bg && parsed.fg) {
                    applyTheme(parsed);
                    return;
                }
            } catch (e) { /* yoksay */ }
        }

        // Kapak URL'sini bul
        const coverUrl = book.cover || book.coverUrl || null;
        if (!coverUrl) {
            applyTheme({ ...defaultTheme(), source: 'default' });
            return;
        }

        // Kapaktan tema çıkar
        const theme = await window.SharedCoverColors?.extractThemeFromCover?.(coverUrl) || { source: 'fallback' };
        if (theme.source === 'fallback') {
            applyTheme({ ...defaultTheme(), source: 'default' });
        } else {
            applyTheme(theme);
            // Kaydet
            try { Storage.set(storageKey(currentBookId), JSON.stringify(theme)); } catch (e) {}
        }
    }

    // Kullanıcı el ile tema değiştirdiğinde (chip üzerinden) kapak temasını devre dışı bırak
    function onUserThemeChanged() {
        if (currentBookId) {
            try { Storage.remove(storageKey(currentBookId)); } catch (e) {}
        }
    }

    function toggle() {
        enabled = !enabled;
        if (!enabled) {
            // Varsayılan temaya dön
            applyTheme({ ...defaultTheme(), source: 'default' });
        } else if (currentBookId) {
            // Tekrar kapak temasını dene
            const book = facade?.getCurrentBook?.();
            if (book) onBookOpened(book);
        }
        return enabled;
    }

    function isEnabled() {
        return enabled;
    }

    window.CoverThemeController = {
        init(nextFacade) {
            facade = nextFacade || null;
            enabled = Storage.get('cover-theme-enabled', '1') !== '0';
        },
        onBookOpened,
        onUserThemeChanged,
        toggle,
        isEnabled,
    };
})();
