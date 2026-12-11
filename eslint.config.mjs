import js from '@eslint/js';
import globals from 'globals';

const browserGlobals = {
    ...globals.browser,
    BookOcr: 'readonly',
    BookOcrOverlay: 'readonly',
    BookOcrCorrection: 'readonly',
    SharedText: 'readonly',
    SharedNavigation: 'readonly',
    SharedBackup: 'readonly',
    SharedTabs: 'readonly',
    SharedSidebarState: 'readonly',
    SharedHighlightMap: 'readonly',
    SharedBookIsbn: 'readonly',
    SharedPagination: 'readonly',
    SharedPdfView: 'readonly',
    SharedPrintRange: 'readonly',
    SharedSearchMatches: 'readonly',
    SharedNotes: 'readonly',
    SharedSearchExport: 'readonly',
    SharedSearchHistory: 'readonly',
    SharedHighlightExport: 'readonly',
    SharedPdfAnnotations: 'readonly',
    SharedHighlightColors: 'readonly',
    SharedHighlightRestore: 'readonly',
    SharedHighlightStore: 'readonly',
    SharedBookInfo: 'readonly',
    SharedEpubA11y: 'readonly',
    SharedEpubHighlights: 'readonly',
    SharedTts: 'readonly',
    SharedOcrLanguages: 'readonly',
    SharedReadingProgress: 'readonly',
    SharedReadingTime: 'readonly',
    SharedSearchPages: 'readonly',
    SharedLibrarySearch: 'readonly',
    SharedSearchScroll: 'readonly',
    SharedBase64: 'readonly',
    SharedBackupCrypto: 'readonly',
    SharedBackupImport: 'readonly',
    SharedLruCache: 'readonly',
    SharedBookIdentity: 'readonly',
    SharedBookTags: 'readonly',
    SharedDiagnostics: 'readonly',
    SharedBookmarks: 'readonly',
    SharedReadingStats: 'readonly',
    SharedStorageStats: 'readonly',
    SharedTtsSync: 'readonly',
    SharedPdfLoad: 'readonly',
    SharedPdfDestination: 'readonly',
    SharedLibraryViews: 'readonly',
    SharedDeepLink: 'readonly',
    SearchHighlight: 'readonly',
    Tesseract: 'readonly',
    ePub: 'readonly',
    pdfjsLib: 'readonly',
    sanitizeHtml: 'readonly',
    JSZip: 'readonly',
    IDBKeyRange: 'readonly',
};

export default [
    {
        ignores: ['dist/**', 'dist-v4/**', 'node_modules/**', 'libs/**', 'assets/**', 'test/**', 'docs/**'],
    },
    js.configs.recommended,
    {
        files: ['src/**/*.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: { ...browserGlobals, ...globals.node },
        },
        rules: {
            // Mevcut kod tabanında kullanılmayan yardımcılar/parametreler korunuyor
            'no-unused-vars': 'off',
            'no-empty': 'off',
            'no-useless-escape': 'off',
            'no-control-regex': 'off',
            'no-prototype-builtins': 'off',
            'no-unused-private-class-members': 'off',
            'preserve-caught-error': 'off',
        },
    },
    {
        files: ['src/renderer/pdfjs-init.js'],
        languageOptions: { sourceType: 'module' },
    },
    {
        // script.js, ayrı dosyalarda tanımlanan sınıfları global olarak kullanır
        files: ['src/renderer/script.js'],
        languageOptions: {
            globals: { BookLibrary: 'readonly', PDFToolbar: 'readonly' },
        },
        rules: {
            'no-redeclare': 'off', // Storage yerel yardımcısı tarayıcı globaliyle aynı adı taşıyor
        },
    },
];
