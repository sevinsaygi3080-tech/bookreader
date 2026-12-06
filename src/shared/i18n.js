// i18n: arayüz dili sözlüğü (Türkçe varsayılan, İngilizce destekli).
// Kullanım: window.I18n.t('key') veya DOM: data-i18n="key" özniteliği ile.
// Dil seçimi localStorage 'app-language' altında saklanır.
(function (global) {
    'use strict';

    const DICTS = {
        tr: {
            'app.title': 'BookReader - EPUB & PDF',
            'app.description': 'BookReader, çevrimdışı çalışan modern bir EPUB ve PDF okuyucusudur.',
            'tab.toc': 'İçindekiler',
            'tab.search': 'Arama',
            'tab.notes': 'Notlar',
            'tab.info': 'Bilgi',
            'tab.stats': 'İstatistikler',
            'tab.settings': 'Ayarlar',
            'toc.filter.placeholder': 'İçindekilerde ara...',
            'toc.filter.aria': 'İçindekilerde ara',
            'search.placeholder': 'Kitapta ara...',
            'search.button.aria': 'Ara',
            'search.clearHistory.title': 'Bu kitabın arama geçmişini temizle',
            'search.clearHistory.aria': 'Arama geçmişini temizle',
            'search.wholeWord': 'Tam kelime',
            'search.wholeWord.title': 'Yalnızca tam kelime eşleşmeleri',
            'search.prev.title': 'Önceki sonuç',
            'search.cancel.title': 'Aramayı iptal et',
            'search.next.title': 'Sonraki sonuç',
            'search.exportMd.title': 'Sonuçları Markdown olarak dışa aktar',
            'search.exportCsv.title': 'Sonuçları CSV olarak dışa aktar',
            'search.clear.title': 'Aramayı temizle',
            'notes.placeholder': 'Seçili vurguya not yaz...',
            'notes.save': 'Kaydet',
            'notes.colorLabel': 'Vurgu rengi',
            'notes.color.aria': 'Vurgu rengi',
            'notes.yellow': 'Sarı',
            'notes.green': 'Yeşil',
            'notes.blue': 'Mavi',
            'notes.pink': 'Pembe',
            'notes.label.placeholder': 'Etiket (ör. kanıt)',
            'notes.label.aria': 'Vurgu etiketi',
            'notes.filter.aria': 'Vurguları renge göre filtrele',
            'notes.filter.all': 'Tümü',
            'notes.exportPdf': "Vurguları PDF'e göm",
            'notes.exportMd.title': 'Vurguları Markdown dosyası olarak kaydet',
            'notes.exportCsv.title': 'Vurguları CSV dosyası olarak kaydet',
            'notes.exportJson.title': 'Vurguları JSON dosyası olarak kaydet',
            'info.details.aria': 'Kitap bilgileri',
            'info.share': 'Konum bağlantısını kopyala',
            'info.share.hint': 'epubviewer:// bağlantısı panoya kopyalanır; bu konumu başka cihazda açabilirsiniz.',
            'info.shortcuts': 'Kısayollar',
            'settings.themes': 'Temalar',
            'settings.font': 'Yazı tipi',
            'settings.fontSize': 'Yazı boyutu',
            'settings.lineSpacing': 'Satır aralığı',
            'settings.margin': 'Kenar boşluğu',
            'settings.progress': 'İlerleme gösterimi',
            'settings.progress.location': 'Konum',
            'settings.progress.percentage': 'Yüzde',
            'settings.progress.chapter': 'Bölüm',
            'settings.progress.bar': 'Çubuk',
            'settings.progress.none': 'Yok',
            'settings.fullscreen': 'Tam ekran',
            'settings.fullscreen.btn': 'Tam Ekran',
            'settings.saveViewPdf': 'Görünümü PDF olarak kaydet',
            'settings.searchLog': 'Arama günlüğü',
            'settings.searchLog.label': 'Aramaları yerel dosyaya kaydet',
            'settings.searchLog.clear': 'Günlükleri temizle',
            'settings.searchLog.hint': 'Yalnızca bu cihazda saklanır; kitap başına son 100 arama tutulur.',
            'settings.updates': 'Güncellemeler',
            'settings.checkUpdates': 'Güncellemeyi kontrol et',
            'settings.installUpdate': 'Güncellemeyi yükle',
            'settings.updateStatus.default': 'Güncelleme kanalı yapılandırılmadı.',
            'settings.reset': 'Sıfırla',
            'settings.reset.btn': 'Tüm ayarları sıfırla',
            'settings.about': 'Hakkında',
            'settings.about.desc': 'Modern EPUB & PDF okuyucu',
            'settings.language': 'Dil (Language)',
            'settings.language.tr': 'Türkçe',
            'settings.language.en': 'English',
            'reader.back.title': 'Kitaplığa dön',
            'reader.sidebar.title': 'Menü',
            'reader.progress.aria': 'Okuma ilerlemesi',
            'reader.epub.aria': 'EPUB kitap içeriği',
            'reader.thumbs.aria': 'Sayfa minyatürleri',
            'reader.pdf.aria': 'PDF sayfaları',
            'reader.empty.message': 'Kitaplıktan bir kitap seçin veya yeni kitap ekleyin.',
            'sidebar.tabs.aria': 'Kenar menüsü sekmeleri',
            'error.title': 'Hata oluştu',
            'bookmark.toggle.title': 'Yer imi ekle/sil',
            'bookmark.toggle.aria': 'Yer imi ekle veya sil',
            'bookmark.toggle.on': 'Yer imi eklendi',
            'bookmark.toggle.off': 'Yer imi silindi',
            'bookmarks.header': 'Yer imleri',
            'bookmarks.aria': 'Yer imleri listesi',
            'bookmarks.empty': 'Henüz yer imi yok. Üstteki ★ düğmesiyle ekleyin.',
            'bookmarks.delete': 'Yer imini sil',
            'bookmarks.page': 'Sayfa {page}',
            'bookmarks.chapter': 'Bölüm',
            'stats.currentBook': 'Açık kitap',
            'stats.noBook': 'Henüz kitap açık değil',
            'stats.progress': 'İlerleme',
            'stats.timeSpent': 'Harcanan süre',
            'stats.sessions': 'Okuma oturumu',
            'stats.lastRead': 'Son okuma',
            'stats.highlights': 'Vurgular',
            'stats.bookmarks': 'Yer imleri',
            'stats.overall': 'Genel özet',
            'stats.totalBooks': 'Kitap sayısı',
            'stats.finished': 'Tamamlanan kitap',
            'stats.totalTime': 'Toplam okuma süresi',
            'stats.streak': 'Günlük seri',
            'stats.activeDays': 'Aktif gün sayısı',
            'stats.today': 'Bugün okunan',
            'stats.lastReadNever': 'Henüz okunmadı',
            'opds.button': 'OPDS Katalogları',
            'opds.title': 'OPDS Katalogları',
            'opds.close': 'Kapat',
            'opds.addPlaceholder': 'Katalog URL\'si (https://...)',
            'opds.add': 'Ekle',
            'opds.catalogs': 'Kayıtlı kataloglar',
            'opds.empty': 'Kayıtlı katalog yok. Yukarıya bir OPDS URL\'si yazıp ekleyin.',
            'opds.remove': 'Kataloğu kaldır',
            'opds.loading': 'Yükleniyor...',
            'opds.error': 'Hata',
            'opds.back': 'Geri',
            'opds.download': 'İndir',
            'opds.downloading': 'İndiriliyor...',
            'opds.added': 'Kitap kitaplığa eklendi',
            'opds.noEntries': 'Bu katalogda girdi yok',
            'opds.invalidUrl': 'Geçersiz katalog URL\'si (yalnızca http/https, yerel adresler engelli)',
            'opds.alreadyAdded': 'Bu katalog zaten kayıtlı',
            'opds.unsupportedFormat': 'Desteklenmeyen kitap biçimi (yalnızca EPUB/PDF)',
        },
        en: {
            'app.title': 'BookReader - EPUB & PDF',
            'app.description': 'BookReader is a modern, offline EPUB and PDF reader.',
            'tab.toc': 'Contents',
            'tab.search': 'Search',
            'tab.notes': 'Notes',
            'tab.info': 'Info',
            'tab.stats': 'Stats',
            'tab.settings': 'Settings',
            'toc.filter.placeholder': 'Filter contents...',
            'toc.filter.aria': 'Filter contents',
            'search.placeholder': 'Search book...',
            'search.button.aria': 'Search',
            'search.clearHistory.title': 'Clear this book\'s search history',
            'search.clearHistory.aria': 'Clear search history',
            'search.wholeWord': 'Whole word',
            'search.wholeWord.title': 'Match whole words only',
            'search.prev.title': 'Previous result',
            'search.cancel.title': 'Cancel search',
            'search.next.title': 'Next result',
            'search.exportMd.title': 'Export results as Markdown',
            'search.exportCsv.title': 'Export results as CSV',
            'search.clear.title': 'Clear search',
            'notes.placeholder': 'Write a note for the selected highlight...',
            'notes.save': 'Save',
            'notes.colorLabel': 'Highlight color',
            'notes.color.aria': 'Highlight color',
            'notes.yellow': 'Yellow',
            'notes.green': 'Green',
            'notes.blue': 'Blue',
            'notes.pink': 'Pink',
            'notes.label.placeholder': 'Label (e.g. evidence)',
            'notes.label.aria': 'Highlight label',
            'notes.filter.aria': 'Filter highlights by color',
            'notes.filter.all': 'All',
            'notes.exportPdf': 'Embed highlights into PDF',
            'notes.exportMd.title': 'Save highlights as Markdown file',
            'notes.exportCsv.title': 'Save highlights as CSV file',
            'notes.exportJson.title': 'Save highlights as JSON file',
            'info.details.aria': 'Book info',
            'info.share': 'Copy location link',
            'info.share.hint': 'The epubviewer:// link is copied to the clipboard; you can open this location on another device.',
            'info.shortcuts': 'Shortcuts',
            'settings.themes': 'Themes',
            'settings.font': 'Font',
            'settings.fontSize': 'Font size',
            'settings.lineSpacing': 'Line spacing',
            'settings.margin': 'Margin',
            'settings.progress': 'Progress display',
            'settings.progress.location': 'Location',
            'settings.progress.percentage': 'Percent',
            'settings.progress.chapter': 'Chapter',
            'settings.progress.bar': 'Bar',
            'settings.progress.none': 'None',
            'settings.fullscreen': 'Fullscreen',
            'settings.fullscreen.btn': 'Fullscreen',
            'settings.saveViewPdf': 'Save view as PDF',
            'settings.searchLog': 'Search log',
            'settings.searchLog.label': 'Save searches to local file',
            'settings.searchLog.clear': 'Clear logs',
            'settings.searchLog.hint': 'Stored only on this device; last 100 searches per book are kept.',
            'settings.updates': 'Updates',
            'settings.checkUpdates': 'Check for updates',
            'settings.installUpdate': 'Install update',
            'settings.updateStatus.default': 'Update channel is not configured.',
            'settings.reset': 'Reset',
            'settings.reset.btn': 'Reset all settings',
            'settings.about': 'About',
            'settings.about.desc': 'Modern EPUB & PDF reader',
            'settings.language': 'Language (Dil)',
            'settings.language.tr': 'Türkçe',
            'settings.language.en': 'English',
            'reader.back.title': 'Back to library',
            'reader.sidebar.title': 'Menu',
            'reader.progress.aria': 'Reading progress',
            'reader.epub.aria': 'EPUB book content',
            'reader.thumbs.aria': 'Page thumbnails',
            'reader.pdf.aria': 'PDF pages',
            'reader.empty.message': 'Choose a book from the library or add a new one.',
            'sidebar.tabs.aria': 'Sidebar tabs',
            'error.title': 'An error occurred',
            'bookmark.toggle.title': 'Add/remove bookmark',
            'bookmark.toggle.aria': 'Add or remove bookmark',
            'bookmark.toggle.on': 'Bookmark added',
            'bookmark.toggle.off': 'Bookmark removed',
            'bookmarks.header': 'Bookmarks',
            'bookmarks.aria': 'Bookmarks list',
            'bookmarks.empty': 'No bookmarks yet. Use the ★ button above to add one.',
            'bookmarks.delete': 'Delete bookmark',
            'bookmarks.page': 'Page {page}',
            'bookmarks.chapter': 'Chapter',
            'stats.currentBook': 'Current book',
            'stats.noBook': 'No book open yet',
            'stats.progress': 'Progress',
            'stats.timeSpent': 'Time spent',
            'stats.sessions': 'Reading sessions',
            'stats.lastRead': 'Last read',
            'stats.highlights': 'Highlights',
            'stats.bookmarks': 'Bookmarks',
            'stats.overall': 'Overall summary',
            'stats.totalBooks': 'Total books',
            'stats.finished': 'Books finished',
            'stats.totalTime': 'Total reading time',
            'stats.streak': 'Day streak',
            'stats.activeDays': 'Active days',
            'stats.today': 'Read today',
            'stats.lastReadNever': 'Not read yet',
            'opds.button': 'OPDS Catalogs',
            'opds.title': 'OPDS Catalogs',
            'opds.close': 'Close',
            'opds.addPlaceholder': 'Catalog URL (https://...)',
            'opds.add': 'Add',
            'opds.catalogs': 'Saved catalogs',
            'opds.empty': 'No saved catalogs. Enter an OPDS URL above to add one.',
            'opds.remove': 'Remove catalog',
            'opds.loading': 'Loading...',
            'opds.error': 'Error',
            'opds.back': 'Back',
            'opds.download': 'Download',
            'opds.downloading': 'Downloading...',
            'opds.added': 'Book added to library',
            'opds.noEntries': 'No entries in this catalog',
            'opds.invalidUrl': 'Invalid catalog URL (http/https only, local addresses blocked)',
            'opds.alreadyAdded': 'This catalog is already saved',
            'opds.unsupportedFormat': 'Unsupported book format (EPUB/PDF only)',
        },
    };

    const DEFAULT_LANG = 'tr';
    const STORAGE_KEY = 'app-language';

    function normalize(lang) {
        const l = String(lang || '').toLowerCase();
        return DICTS[l] ? l : DEFAULT_LANG;
    }

    function current() {
        try { return normalize(global.localStorage?.getItem(STORAGE_KEY)); } catch (e) { return DEFAULT_LANG; }
    }

    function set(lang) {
        const l = normalize(lang);
        try { global.localStorage?.setItem(STORAGE_KEY, l); } catch (e) {}
        return l;
    }

    function t(key, lang) {
        const l = normalize(lang || current());
        return (DICTS[l] && DICTS[l][key]) ?? DICTS[DEFAULT_LANG][key] ?? key;
    }

    // DOM'a çeviriyi uygula: data-i18n (textContent), data-i18n-aria, data-i18n-placeholder, data-i18n-title
    function applyDom(doc, lang) {
        const l = normalize(lang || current());
        const dict = DICTS[l] || DICTS[DEFAULT_LANG];
        doc.querySelectorAll('[data-i18n]').forEach((el) => {
            const v = dict[el.getAttribute('data-i18n')];
            if (v != null) el.textContent = v;
        });
        doc.querySelectorAll('[data-i18n-aria]').forEach((el) => {
            const v = dict[el.getAttribute('data-i18n-aria')];
            if (v != null) el.setAttribute('aria-label', v);
        });
        doc.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
            const v = dict[el.getAttribute('data-i18n-placeholder')];
            if (v != null) el.setAttribute('placeholder', v);
        });
        doc.querySelectorAll('[data-i18n-title]').forEach((el) => {
            const v = dict[el.getAttribute('data-i18n-title')];
            if (v != null) el.setAttribute('title', v);
        });
        const html = doc.documentElement;
        if (html) html.setAttribute('lang', l);
        const titleEl = doc.querySelector('title');
        if (titleEl) titleEl.textContent = dict['app.title'] || titleEl.textContent;
        const metaDesc = doc.querySelector('meta[name="description"]');
        if (metaDesc && dict['app.description']) metaDesc.setAttribute('content', dict['app.description']);
        return l;
    }

    global.I18n = {
        DICTS,
        DEFAULT_LANG,
        STORAGE_KEY,
        normalize,
        current,
        set,
        t,
        applyDom,
    };
})(typeof window !== 'undefined' ? window : globalThis);
