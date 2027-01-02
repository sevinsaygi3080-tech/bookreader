const { contextBridge, ipcRenderer } = require('electron');

// sandbox:true altında preload yalnızca Electron modüllerini require edebilir;
// yerel dosya require edilirse preload yüklenmez ve electronAPI hiç oluşmaz.
// Bu yüzden base64 dönüşümü burada tutulur (src/shared/base64.js ile aynı mantık).
function base64ToArrayBuffer(base64) {
    const binary = atob(String(base64 || ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
}

// Expose secure APIs to renderer process
contextBridge.exposeInMainWorld('electronAPI', {
    // File operations
    openBookDialog: () => ipcRenderer.invoke('open-book-dialog'),
    readFile: (filePath) => ipcRenderer.invoke('read-file', filePath).then(result => base64ToArrayBuffer(result.data)),
    checkFilePaths: (paths) => ipcRenderer.invoke('check-file-paths', paths),
    // DOCX -> PDF (yerel dönüşüm; ana süreçte yapılır)
    convertDocxToPdf: (payload) => ipcRenderer.invoke('convert-docx-to-pdf', payload).then(result => {
        if (result && result.success && result.data) {
            return { ...result, buffer: base64ToArrayBuffer(result.data) };
        }
        return result;
    }),
    
    // App info
    getAppVersion: () => ipcRenderer.invoke('get-app-version'),

    // OPDS katalog indirme: ağ erişimi main süreçte yapılır (renderer CSP'si korunur).
    // responseType 'arraybuffer' ise result.buffer (ArrayBuffer) da döner.
    opdsFetch: (payload) => ipcRenderer.invoke('opds-fetch', payload).then(result => {
        if (result && result.success && result.data) {
            return { ...result, buffer: base64ToArrayBuffer(result.data) };
        }
        return result;
    }),

    // WebDAV bulut senkronu: ağ erişimi main süreçte yapılır (renderer CSP'si korunur).
    webdavSync: (payload) => ipcRenderer.invoke('webdav-sync', payload),

    // Clipboard
    copyText: (text) => ipcRenderer.invoke('copy-text', text),

    // Printing (Y3)
    printPdf: (options) => ipcRenderer.invoke('print-pdf', options),

    // D1: kitap silme
    deleteBookMetadata: (bookId) => ipcRenderer.invoke('delete-book-metadata', bookId),

    // F3: tam ekran
    toggleFullscreen: () => ipcRenderer.invoke('toggle-fullscreen'),

    // PDF içi harici linkler için güvenli açma
    openExternal: (url) => ipcRenderer.invoke('open-external-safe', url),
    openDictionaryWindow: (url) => ipcRenderer.invoke('open-dictionary-window', url),
    
    // Event listeners
    onOpenBook: (callback) => ipcRenderer.on('open-book', (event, filePath) => callback(filePath)),

    // Derin bağlantı: epubviewer://open/<bookId>?page=<n>|cfi=<cfi>
    onOpenDeepLink: (callback) => ipcRenderer.on('open-deep-link', (event, link) => callback(link)),

    // Kilitlenme kurtarma: kapanışta ana süreç flush ister, renderer yanıt verir
    onFlushBeforeQuit: (callback) => ipcRenderer.on('flush-before-quit', () => callback()),
    flushBeforeQuitDone: () => ipcRenderer.send('flush-before-quit-done'),
    
    // Remove listeners - yalnızca allow-list'teki kanallar (D5)
    removeAllListeners: (channel) => {
        const ALLOWED = ['open-book', 'open-deep-link', 'flush-before-quit'];
        if (ALLOWED.includes(channel)) ipcRenderer.removeAllListeners(channel);
    },
    
    // Platform detection
    platform: process.platform,
    
    // Check if running in Electron
    isElectron: true,
    
    // Search results logging
    logSearchResults: (data) => ipcRenderer.invoke('log-search-results', data),
    getSearchLogSettings: () => ipcRenderer.invoke('get-search-log-settings'),
    setSearchLogSettings: (enabled) => ipcRenderer.invoke('set-search-log-settings', { enabled }),
    clearSearchLogs: () => ipcRenderer.invoke('clear-search-logs'),

    // Güncellemeler (UPDATE_FEED_URL tanımlıysa etkin)
    checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
    getUpdateChannel: () => ipcRenderer.invoke('get-update-channel'),
    setUpdateChannel: (channel) => ipcRenderer.invoke('set-update-channel', { channel }),
    installUpdate: () => ipcRenderer.invoke('install-update'),
    onUpdateAvailable: (callback) => ipcRenderer.on('update-available', (event, info) => callback(info)),
    onUpdateDownloaded: (callback) => ipcRenderer.on('update-downloaded', (event, info) => callback(info)),
    onUpdateError: (callback) => ipcRenderer.on('update-error', (event, info) => callback(info)),
    fetchIsbnMetadata: (isbn, doi) => ipcRenderer.invoke('fetch-isbn-metadata', { isbn, doi }),

    // Yedek alma / geri yükleme
    backupSave: (content, defaultName) => ipcRenderer.invoke('backup-save', { content, defaultName }),
    backupAutoSave: (content, name) => ipcRenderer.invoke('backup-auto-save', { content, name }),
    backupHealth: () => ipcRenderer.invoke('backup-health'),
    backupAutoEncryptionGet: () => ipcRenderer.invoke('backup-auto-encryption-get'),
    backupAutoEncryptionSet: (enabled, password) => ipcRenderer.invoke('backup-auto-encryption-set', { enabled, password }),
    backupAutoDecrypt: (content) => ipcRenderer.invoke('backup-auto-decrypt', { content }),
    backupAutoEncrypt: (content) => ipcRenderer.invoke('backup-auto-encrypt', content),
    backupOpen: () => ipcRenderer.invoke('backup-open'),
    exportSearchResults: (content, defaultName) => ipcRenderer.invoke('export-search-results', { content, defaultName }),
    exportHighlightsFile: (content, defaultName) => ipcRenderer.invoke('export-highlights', { content, defaultName }),
    exportDiagnostics: (content, defaultName) => ipcRenderer.invoke('export-diagnostics', { content, defaultName }),
    getDiagnosticsInfo: () => ipcRenderer.invoke('get-diagnostics-info'),
    reportDiagnostics: (title, filePath) => ipcRenderer.invoke('report-diagnostics', { title, filePath }),
    getWindowState: () => ipcRenderer.invoke('get-window-state'),
    printPageToPdf: (opts = {}) => ipcRenderer.invoke('print-page-to-pdf', opts),
    exportAnnotatedPdf: (data, options = {}) => ipcRenderer.invoke('export-annotated-pdf', {
        data,
        fileName: options.fileName,
        annotations: options.annotations,
        summary: options.summary,
    }),
    
    // Book metadata operations
    saveBookMetadata: (bookData) => ipcRenderer.invoke('save-book-metadata', bookData),
    loadBookMetadata: (bookId) => ipcRenderer.invoke('load-book-metadata', bookId),
    loadAllBookMetadata: () => ipcRenderer.invoke('load-all-book-metadata')
});

// Log that preload script is loaded
console.log('[Electron] Preload script loaded successfully');
