const { contextBridge, ipcRenderer } = require('electron');
const { base64ToArrayBuffer } = require('../shared/base64.js');

// Expose secure APIs to renderer process
contextBridge.exposeInMainWorld('electronAPI', {
    // File operations
    openBookDialog: () => ipcRenderer.invoke('open-book-dialog'),
    readFile: (filePath) => ipcRenderer.invoke('read-file', filePath).then(result => base64ToArrayBuffer(result.data)),
    
    // App info
    getAppVersion: () => ipcRenderer.invoke('get-app-version'),

    // Clipboard
    copyText: (text) => ipcRenderer.invoke('copy-text', text),

    // Printing (Y3)
    printPdf: () => ipcRenderer.invoke('print-pdf'),

    // D1: kitap silme
    deleteBookMetadata: (bookId) => ipcRenderer.invoke('delete-book-metadata', bookId),

    // F3: tam ekran
    toggleFullscreen: () => ipcRenderer.invoke('toggle-fullscreen'),

    // PDF içi harici linkler için güvenli açma
    openExternal: (url) => ipcRenderer.invoke('open-external-safe', url),
    
    // Event listeners
    onOpenBook: (callback) => ipcRenderer.on('open-book', (event, filePath) => callback(filePath)),
    
    // Remove listeners - yalnızca allow-list'teki kanallar (D5)
    removeAllListeners: (channel) => {
        const ALLOWED = ['open-book'];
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
    installUpdate: () => ipcRenderer.invoke('install-update'),

    // Yedek alma / geri yükleme
    backupSave: (content, defaultName) => ipcRenderer.invoke('backup-save', { content, defaultName }),
    backupOpen: () => ipcRenderer.invoke('backup-open'),
    exportSearchResults: (content, defaultName) => ipcRenderer.invoke('export-search-results', { content, defaultName }),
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
