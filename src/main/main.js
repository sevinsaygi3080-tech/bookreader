const { app, BrowserWindow, Menu, dialog, ipcMain, shell, clipboard, protocol, net, session, screen: electronScreen } = require('electron');
const { pathToFileURL } = require('url');
const { trLower } = require('../shared/text.js');
const { validateSearchResults } = require('../shared/search-validation.js');
const SharedOpds = require('../shared/opds.js');
const SharedPathSafety = require('../shared/path-safety.js');
const SharedDictionary = require('../shared/dictionary.js');

// Derin bağlantı yardımcıları (global adla çakışmaması için destructure)
const { parse: parseSharedDeepLink, isDeepLinkUrl: isSharedDeepLinkUrl } = require('../shared/deep-link.js');
const WindowState = require('../shared/window-state.js');
const SharedBackupAuto = require('../shared/backup.js');
const SharedMainErrors = require('../shared/main-error-log.js');
const BackupCrypto = require('../shared/backup-crypto.js');
const { escapeTomlString, unescapeTomlString, parseBooksToml, validateBooksToml, tagsToString } = require('./toml.js');
const { recoverLibraryToml } = require('./recovery.js');
const path = require('path');
const fs = require('fs');
const os = require('os');
const nodeCrypto = require('crypto');

// D6: geçersiz/etkisiz dil ayarları kaldırıldı; Electron yerel locale'i kullanır
// Ana süreç metinleri: IPC yerine app.getLocale() ile paylaşımlı sözlükten seçilir.
const SharedI18n = require('../shared/i18n.js');
const mt = (key, vars) => {
    let text = SharedI18n.t(key, SharedI18n.normalize(String(app.getLocale() || '').split('-')[0]));
    if (vars) for (const [k, v] of Object.entries(vars)) text = text.replace(`{${k}}`, String(v));
    return text;
};

// K3: uygulama dosyaları file:// yerine app:// şemasıyla yüklenir
const APP_ROOT = app.getAppPath();
const RENDERER_URL = 'app://bundle/src/renderer/index.html';
protocol.registerSchemesAsPrivileged([
    { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
]);

// Keep a global reference of the window object
let mainWindow;

// K3: yalnızca kullanıcının seçtiği/açılış argümanı olan dosyalar okunabilir
const allowedReadPaths = new Set();
function grantReadAccess(paths) {
    // #12: realpath ile sakla — symlink üzerinden farklı hedefe erişim kapansın.
    (paths || []).forEach(p => {
        try { allowedReadPaths.add(fs.realpathSync(String(p))); } catch { /* yok say */ }
    });
}

// Kullanıcı verisi uygulama klasörüne değil, işletim sisteminin kullanıcı dizinine yazılır.
// Böylece AppImage / Program Files gibi salt okunur kurulumlarda da kayıt çalışır.
const LEGACY_DATA_DIR = path.join(__dirname, '..', '..', 'data', 'user');
function getUserDataDir() {
    return path.join(app.getPath('userData'), 'user');
}

// --- Main süreç çökme günlüğü (yerel, gönderimsiz; PRIVACY.md uyumlu) ---
// SharedDiagnostics halkası yalnızca renderer'ı kapsar (console.error + window
// error/unhandledrejection). Main süreç çökmeleri (uncaughtException /
// unhandledRejection) SharedMainErrors ile yerel dosyaya yazılır ve "Tanılama
// Raporu"na get-diagnostics-info üzerinden akar.
function readMainErrors() {
    return SharedMainErrors.readErrors(getUserDataDir());
}
process.on('uncaughtException', (err) => {
    SharedMainErrors.recordError(getUserDataDir(), 'uncaughtException', err);
    // Node varsayılanı çökmektir; loglandıktan sonra aynı sonu koru.
    process.exit(1);
});
process.on('unhandledRejection', (reason) => {
    SharedMainErrors.recordError(getUserDataDir(), 'unhandledRejection', reason);
    // Yakalanmamış ret uygulamayı düşürmesin; log tanılama için yeter.
});

function migrateLegacyUserData() {
    try {
        if (!fs.existsSync(LEGACY_DATA_DIR)) return;
        const target = getUserDataDir();
        fs.mkdirSync(target, { recursive: true });
        const copy = (src, dst) => {
            if (!fs.existsSync(src)) return;
            if (fs.statSync(src).isDirectory()) {
                fs.mkdirSync(dst, { recursive: true });
                for (const name of fs.readdirSync(src)) copy(SharedPathSafety.joinWithinBase(src, name), SharedPathSafety.joinWithinBase(dst, name));
            } else if (!fs.existsSync(dst)) {
                fs.copyFileSync(src, dst);
            }
        };
        copy(LEGACY_DATA_DIR, target);
    } catch (e) {
        console.warn('[Main] Eski veri taşınamadı:', e.message);
    }
}
migrateLegacyUserData();

// library.toml için atomik yazım: geçici dosyaya yaz, yedek al, sonra rename.
// Böylece yazma sırasında çökme kitaplığı yarım bırakmaz.
function atomicWriteToml(filePath, content) {
    const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, content, 'utf8');
    try {
        if (fs.existsSync(filePath)) fs.copyFileSync(filePath, `${filePath}.bak`);
    } catch (e) {
        console.warn('[Main] library.toml yedeği alınamadı:', e.message);
    }
    try {
        fs.renameSync(tmp, filePath);
    } catch (e) {
        // Hedef açıksa (Windows) rename başarısız olabilir; kopyalama yedeği
        try {
            fs.copyFileSync(tmp, filePath);
            fs.unlinkSync(tmp);
        } catch (e2) {
            try { fs.unlinkSync(tmp); } catch (_) {}
            throw e2;
        }
    }
}

function safeReadBooksToml(filePath) {
    if (!fs.existsSync(filePath)) return { books: [], content: '' };
    const content = fs.readFileSync(filePath, 'utf8');
    // parseBooksToml bozuk satırları atlar; üstüne yazmadan önce sıkı doğrula
    // (yarım/korrupt dosya tüm kitaplığı sessizce silmesin).
    validateBooksToml(content);
    const books = parseBooksToml(content);
    if (!Array.isArray(books)) throw new Error(mt('main.error.unexpectedToml'));
    return { books, content };
}

recoverLibraryToml({ fs, path, getUserDataDir, validateBooksToml });

// Arama günlükleri: kullanıcı kapabilir, temizleyebilir; kitap başına en fazla
// MAX_SEARCH_LOGS dosyası tutulur (gizlilik + disk büyümesi).
const MAX_SEARCH_LOGS = 100;
const SEARCH_LOG_SETTINGS = path.join(getUserDataDir(), 'search-log-settings.json');

function readSearchLogSettings() {
    try {
        if (fs.existsSync(SEARCH_LOG_SETTINGS)) {
            const parsed = JSON.parse(fs.readFileSync(SEARCH_LOG_SETTINGS, 'utf8'));
            return { enabled: parsed.enabled !== false };
        }
    } catch (e) {
        console.warn('[Main] Arama günlüğü ayarları okunamadı:', e.message);
    }
    return { enabled: true };
}

function writeSearchLogSettings(settings) {
    fs.mkdirSync(path.dirname(SEARCH_LOG_SETTINGS), { recursive: true });
    // Ayar da yedek gibi atomik yazılır: yarım yazımda önceki geçerli JSON korunur.
    writeBackupAtomic(SEARCH_LOG_SETTINGS, JSON.stringify({ enabled: settings.enabled !== false }));
}

function pruneSearchLogs(dir) {
    try {
        const files = fs.readdirSync(dir)
            .filter(f => f.startsWith('search-') && f.endsWith('.toml'))
            .sort();
        for (const old of files.slice(0, Math.max(0, files.length - MAX_SEARCH_LOGS))) {
            fs.unlinkSync(SharedPathSafety.joinWithinBase(dir, old));
        }
    } catch (e) {
        console.warn('[Main] Eski arama günlükleri temizlenemedi:', e.message);
    }
}

// Sözlük penceresi için izinli URL: yalnızca sözlük kökleri ve https
// (bkz. src/shared/dictionary.js — tek kaynak, birim testli).

// Sözlük penceresi: harici tarayıcı yerine uygulama içinde tek örnekli ayrı pencere.
// Sözlük sitesi sayfada kalır; yeni aramalarda aynı pencere yeniden yüklenir.
let dictionaryWindow = null;
function openDictionaryWindowSafe(url) {
    if (!SharedDictionary.isAllowedDictionaryUrl(url)) {
        console.warn('[Main] Sözlük penceresi reddedildi:', String(url).slice(0, 80));
        return { success: false };
    }
    const target = new URL(url).toString();
    console.log('[Main] dictionary-window:', target);
    if (dictionaryWindow && !dictionaryWindow.isDestroyed()) {
        dictionaryWindow.loadURL(target).catch(() => {});
        dictionaryWindow.show();
        dictionaryWindow.focus();
        return { success: true };
    }
    dictionaryWindow = new BrowserWindow({
        width: 520,
        height: 680,
        parent: mainWindow || undefined,
        title: mt('main.dict.title'),
        autoHideMenuBar: true,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
        },
    });
    dictionaryWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    dictionaryWindow.webContents.on('will-navigate', (event, targetUrl) => {
        if (!SharedDictionary.isAllowedDictionaryUrl(targetUrl)) event.preventDefault();
    });
    dictionaryWindow.on('closed', () => { dictionaryWindow = null; });
    dictionaryWindow.loadURL(target).catch(() => {});
    return { success: true };
}

// K4: yalnızca http/https bağlantılarını sistemde aç
function openExternalSafe(url) {
    try {
        const parsed = new URL(url);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            shell.openExternal(parsed.toString());
        } else {
            console.warn('[Main] Harici açma reddedildi:', parsed.protocol);
        }
    } catch (e) {
        console.warn('[Main] Geçersiz URL reddedildi');
    }
}

// Pencere boyutu/konumu kalıcılığı: user/user dizininde window-state.json olarak saklanır.
function windowStateFile() {
    return path.join(getUserDataDir(), 'window-state.json');
}

function readWindowState() {
    try {
        const raw = JSON.parse(fs.readFileSync(windowStateFile(), 'utf8'));
        return WindowState.sanitize(raw, electronScreen.getPrimaryDisplay().workArea);
    } catch (e) {
        return WindowState.sanitize(null, electronScreen.getPrimaryDisplay().workArea);
    }
}

function saveWindowState() {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
        fs.mkdirSync(getUserDataDir(), { recursive: true });
        const state = { ...mainWindow.getBounds(), maximized: mainWindow.isMaximized() };
        const tmp = `${windowStateFile()}.tmp-${process.pid}`;
        fs.writeFileSync(tmp, JSON.stringify(state), 'utf8');
        fs.renameSync(tmp, windowStateFile());
    } catch (e) {
        console.warn('[Main] Pencere durumu kaydedilemedi:', e.message);
    }
}

let windowStateSaveTimer = null;
function scheduleWindowStateSave() {
    clearTimeout(windowStateSaveTimer);
    windowStateSaveTimer = setTimeout(saveWindowState, 500);
}

function createWindow() {
    // Kayıtlı pencere durumunu ekrana göre doğrula ve uygula
    const savedState = readWindowState();
    // Create the browser window
    mainWindow = new BrowserWindow({
        width: savedState.width,
        height: savedState.height,
        x: savedState.x ?? undefined,
        y: savedState.y ?? undefined,
        minWidth: WindowState.MIN.width,
        minHeight: WindowState.MIN.height,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            enableRemoteModule: false,
            preload: path.join(__dirname, '../preload/preload.js'),
            defaultEncoding: 'UTF-8',
            spellcheck: false,
            offscreen: false,
            webSecurity: true, // app:// şeması workforce yükler, güvenlik açık kalabilir
            sandbox: true
        },
        icon: path.join(__dirname, '../../assets/icon.png'),
        show: false, // Don't show until ready-to-show
        titleBarStyle: 'default'
    });

    // Load the index.html (app:// şemasıyla)
    mainWindow.loadURL(RENDERER_URL);

    // Y2: pencere yüklenince bekleyen açılış dosyalarını gönder
    mainWindow.webContents.on('did-finish-load', () => { flushPendingOpenFiles(); flushPendingDeepLinks(); });

    // Show window when ready to prevent visual flash
    mainWindow.once('ready-to-show', () => {
        mainWindow.show();
        if (savedState.maximized) mainWindow.maximize();

        // Focus window on show
        if (process.platform === 'darwin') {
            app.focus();
        }
    });

    // Pencere durumu: taşıma/boyutlandırma bitince ve kapanırken kaydet
    mainWindow.on('resize', scheduleWindowStateSave);
    mainWindow.on('move', scheduleWindowStateSave);
    mainWindow.on('maximize', saveWindowState);
    mainWindow.on('unmaximize', saveWindowState);

    // Handle window closed
    mainWindow.on('closed', () => {
        saveWindowState();
        mainWindow = null;
    });

    // K4: dış bağlantılar yalnızca http/https ile açılır
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        openExternalSafe(url);
        return { action: 'deny' };
    });

    // Create menu
    createMenu();
}

function createMenu() {
    const template = [
        {
            label: 'Dosya',
            submenu: [
                {
                    label: mt('main.menu.open'),
                    accelerator: 'CmdOrCtrl+O',
                    click: () => {
                        openBookDialog();
                    }
                },
                { type: 'separator' },
                {
                    label: mt('main.menu.quit'),
                    accelerator: process.platform === 'darwin' ? 'Cmd+Q' : 'Ctrl+Q',
                    click: () => {
                        app.quit();
                    }
                }
            ]
        },
        {
            label: mt('main.menu.edit'),
            submenu: [
                {
                    label: 'Kes',
                    role: 'cut',
                    accelerator: 'CmdOrCtrl+X'
                },
                {
                    label: 'Kopyala',
                    role: 'copy',
                    accelerator: 'CmdOrCtrl+C'
                },
                {
                    label: mt('main.menu.paste'),
                    role: 'paste',
                    accelerator: 'CmdOrCtrl+V'
                },
                {
                    label: mt('main.menu.selectAll'),
                    role: 'selectAll',
                    accelerator: 'CmdOrCtrl+A'
                }
            ]
        },
        {
            label: mt('main.menu.view'),
            submenu: [
                {
                    label: 'Tam Ekran',
                    accelerator: 'F11',
                    click: () => {
                        if (mainWindow) {
                            mainWindow.setFullScreen(!mainWindow.isFullScreen());
                        }
                    }
                },
                {
                    label: mt('main.menu.devTools'),
                    accelerator: 'F12',
                    click: () => {
                        if (mainWindow) {
                            mainWindow.webContents.toggleDevTools();
                        }
                    }
                },
                { type: 'separator' },
                {
                    label: mt('main.menu.resize'),
                    submenu: [
                        {
                            label: '800x600',
                            click: () => {
                                if (mainWindow) {
                                    mainWindow.setSize(800, 600);
                                }
                            }
                        },
                        {
                            label: '1024x768',
                            click: () => {
                                if (mainWindow) {
                                    mainWindow.setSize(1024, 768);
                                }
                            }
                        },
                        {
                            label: '1200x800',
                            click: () => {
                                if (mainWindow) {
                                    mainWindow.setSize(1200, 800);
                                }
                            }
                        }
                    ]
                }
            ]
        },
        {
            label: mt('main.menu.help'),
            submenu: [
                {
                    label: mt('main.menu.about'),
                    click: () => {
                        dialog.showMessageBox(mainWindow, {
                            type: 'info',
                            title: mt('main.about.title'),
                            message: `BookReader v${app.getVersion()}`,
                            detail: 'Modern EPUB & PDF Okuyucu\n\nDesteklenen formatlar:\n• EPUB 2.0, 3.0, 3.3\n• PDF',
                            buttons: ['Tamam']
                        });
                    }
                }
            ]
        }
    ];

    const menu = Menu.buildFromTemplate(template);
    Menu.setApplicationMenu(menu);
}

function openBookDialog() {
    if (!mainWindow) return;

    dialog.showOpenDialog(mainWindow, {
        title: mt('main.dialog.bookSelect'),
        defaultPath: app.getPath('documents'),
        filters: [
            { name: mt('main.filter.books'), extensions: ['epub', 'pdf'] },
            { name: mt('main.filter.epub'), extensions: ['epub'] },
            { name: mt('main.filter.pdf'), extensions: ['pdf'] },
            { name: mt('main.filter.all'), extensions: ['*'] }
        ],
        properties: ['openFile', 'multiSelections']
    }).then(result => {
        if (!result.canceled && result.filePaths.length > 0) {
            grantReadAccess(result.filePaths);
            const filePath = result.filePaths[0];
            
            // Send file path to renderer process
            mainWindow.webContents.send('open-book', filePath);
        }
    }).catch(err => {
        console.error('File dialog error:', err);
    });
}

// IPC handlers
ipcMain.handle('open-book-dialog', async () => {
    return new Promise((resolve, reject) => {
        if (!mainWindow) {
            reject(new Error('No main window'));
            return;
        }

        dialog.showOpenDialog(mainWindow, {
            title: mt('main.dialog.bookSelect'),
            defaultPath: app.getPath('documents'),
            filters: [
                { name: mt('main.filter.books'), extensions: ['epub', 'pdf', 'docx'] },
                { name: mt('main.filter.epub'), extensions: ['epub'] },
                { name: mt('main.filter.pdf'), extensions: ['pdf'] },
                { name: 'Word Belgeleri (DOCX)', extensions: ['docx'] },
                { name: mt('main.filter.all'), extensions: ['*'] }
            ],
            properties: ['openFile', 'multiSelections']
        }).then(result => {
            if (!result.canceled && result.filePaths.length > 0) {
                grantReadAccess(result.filePaths);
                resolve(result.filePaths);
            } else {
                resolve(null);
            }
        }).catch(reject);
    });
});

ipcMain.handle('read-file', async (event, filePath) => {
    try {
        // #12: realpath karşılaştırması — symlink ile izinli kaynağın dışına çıkılamaz.
        // Ek olarak çözümlenen yol, verilmiş dosyalardan birinin dizini içinde olmalı.
        const resolvedPath = fs.realpathSync(path.resolve(String(filePath)));
        const grantedDirs = [...allowedReadPaths].map((p) => path.dirname(p));
        if (!allowedReadPaths.has(resolvedPath)
            || !grantedDirs.some((d) => SharedPathSafety.isWithinBase(d, resolvedPath))) {
            throw new Error(mt('main.error.denied'));
        }
        const buffer = fs.readFileSync(resolvedPath);
        // Convert to Base64 for safe IPC transfer
        // This avoids "detached ArrayBuffer" issues with Electron's structured clone
        return {
            data: buffer.toString('base64'),
            size: buffer.length
        };
    } catch (error) {
        throw new Error(mt('main.error.readFailed', { error: error.message }));
    }
});

// Kitaplık denetimi: yalnızca varlık kontrolü (içerik okunmaz, izinli yol şartı aranmaz).
ipcMain.handle('check-file-paths', async (_event, paths) => {
    const list = Array.isArray(paths) ? paths.slice(0, 5000) : [];
    const existing = {};
    for (const p of list) {
        if (typeof p !== 'string' || !p || !path.isAbsolute(p)) continue;
        try {
            // Tasarımla mutlak yol: kütüphane kitapları diskin her yerinde olabilir.
            // Yalnızca varlık bilgisi döner; içerik okunmaz, yol türetilmez.
            const resolved = path.resolve(p);
            existing[p] = fs.existsSync(resolved);
        } catch {
            existing[p] = false;
        }
    }
    return { success: true, existing };
});

// DOCX -> PDF: içerik mammoth ile HTML'e çevrilir, gizli pencerede PDF'e basılır (yerel, çevrimdışı).
ipcMain.handle('convert-docx-to-pdf', async (_event, { data, fileName } = {}) => {
    let tmpPath = '';
    try {
        const buf = Buffer.from(String(data || ''), 'base64');
        if (!buf.length) return { success: false, error: mt('main.error.emptyDocx') };
        const mammoth = require('mammoth');
        const converted = await mammoth.convertToHtml(
            { buffer: buf },
            {
                convertImage: mammoth.images.imgElement((image) =>
                    image.read('base64').then((imageBuffer) => ({
                        src: `data:${image.contentType};base64,${imageBuffer}`,
                    }))),
            },
        );
        const title = String(fileName || 'Belge').replace(/[<>&"]/g, '');
        const html = `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<style>
  @page { size: A4; margin: 20mm 16mm; }
  body { font-family: "DejaVu Sans", "Noto Sans", Arial, sans-serif; font-size: 11pt; line-height: 1.55; color: #111; margin: 0; }
  img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; width: 100%; margin: 0.6em 0; }
  td, th { border: 1px solid #999; padding: 4px 6px; vertical-align: top; }
  h1,h2,h3,h4 { line-height: 1.25; margin: 0.9em 0 0.4em; }
  p { margin: 0 0 0.7em; }
  pre { white-space: pre-wrap; word-break: break-word; }
</style></head><body>${converted.value || ''}</body></html>`;
        tmpPath = path.join(os.tmpdir(), `bookreader-docx-${nodeCrypto.randomUUID()}.html`);
        fs.writeFileSync(tmpPath, html, 'utf8');
        const win = new BrowserWindow({
            show: false,
            webPreferences: {
                sandbox: true,
                contextIsolation: true,
                nodeIntegration: false,
                javascript: false,
            },
        });
        try {
            await win.loadFile(tmpPath);
            const pdf = await win.webContents.printToPDF({
                printBackground: true,
                preferCSSPageSize: false,
                pageSize: 'A4',
            });
            return {
                success: true,
                data: Buffer.from(pdf).toString('base64'),
                size: pdf.length,
                warnings: (converted.messages || []).map((m) => String(m?.message || m)).slice(0, 20),
            };
        } finally {
            if (!win.isDestroyed()) win.destroy();
        }
    } catch (err) {
        return { success: false, error: err?.message || String(err) };
    } finally {
        try { if (tmpPath && fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
    }
});

ipcMain.handle('get-app-version', () => {
    return app.getVersion();
});

// Yanıtı parça parça okur; sınır aşılınca indirmeyi keser (buf: null).
async function readCapped(res, cap) {
    const reader = res.body?.getReader?.();
    if (!reader) {
        const buf = Buffer.from(await res.arrayBuffer());
        return { buf: buf.length > cap ? null : buf, size: buf.length };
    }
    const chunks = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > cap) {
            await reader.cancel().catch(() => {});
            return { buf: null, size };
        }
        chunks.push(Buffer.from(value));
    }
    return { buf: Buffer.concat(chunks), size };
}

// OPDS katalog indirme: renderer CSP'sini gevşetmeden main süreçte ağ erişimi.
// SSRF koruması: yalnızca http/https + özel/ağ içi hostlar engelli (SharedOpds.validateFetchUrl).
// responseType: 'text' (feed XML, max MAX_FEED_BYTES) | 'arraybuffer' (kitap, base64 döner, max MAX_BOOK_BYTES).
ipcMain.handle('opds-fetch', async (event, { url, responseType = 'text', maxBytes, username, password } = {}) => {
    const validation = SharedOpds.validateFetchUrl(url);
    if (!validation.ok) return { success: false, error: validation.error };
    // Basic auth yalnızca ayrı alanlardan başlığa gider; URL'de kimlik bilgisi validation ile reddedilir.
    const cleanUser = typeof username === 'string' ? username.replace(/[\0-\x1f\x7f]/g, '').slice(0, 256) : '';
    const cleanPass = typeof password === 'string' ? password.replace(/[\0-\x1f\x7f]/g, '').slice(0, 256) : '';
    const authHeaders = cleanUser && cleanPass
        ? { Authorization: `Basic ${Buffer.from(`${cleanUser}:${cleanPass}`).toString('base64')}` }
        : undefined;
    const binary = responseType === 'arraybuffer';
    const limit = binary ? SharedOpds.MAX_BOOK_BYTES : SharedOpds.MAX_FEED_BYTES;
    // Renderer sınırı yalnızca küçültebilir.
    const cap = Number(maxBytes) > 0 ? Math.min(Number(maxBytes), limit) : limit;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
        const res = await net.fetch(validation.url, { signal: controller.signal, redirect: 'follow', headers: authHeaders });
        // Yönlendirme sonrası son URL de engelli adrese gidiyor mu kontrolü (redirect atlatması)
        const finalCheck = SharedOpds.validateFetchUrl(res.url || validation.url);
        if (!finalCheck.ok) return { success: false, error: mt('main.error.badRedirect', { error: finalCheck.error }) };
        if (!res.ok) return { success: false, error: `HTTP ${res.status} ${res.statusText || ''}`.trim() };
        const contentType = res.headers.get('content-type') || '';
        const contentDisposition = res.headers.get('content-disposition') || '';
        if (binary) {
            const { buf, size } = await readCapped(res, cap);
            if (!buf) return { success: false, error: mt('main.error.tooLargeBytes', { size, cap }) };
            return { success: true, status: res.status, finalUrl: res.url || validation.url, contentType, contentDisposition, bytes: buf.length, data: buf.toString('base64') };
        }
        // Metin sınırı karakter cinsinden; akışta UTF-8 üst sınırı (4 bayt/karakter) uygulanır.
        let text;
        if (res.body?.getReader) {
            const read = await readCapped(res, cap * 4);
            if (!read.buf) return { success: false, error: mt('main.error.tooLargeBytes', { size: read.size, cap: cap * 4 }) };
            text = new TextDecoder().decode(read.buf);
        } else {
            text = await res.text();
        }
        if (text.length > cap) return { success: false, error: mt('main.error.tooLargeChars', { size: text.length, cap }) };
        return { success: true, status: res.status, finalUrl: res.url || validation.url, contentType, contentDisposition, text };
    } catch (error) {
        const msg = error?.name === 'AbortError' ? mt('main.error.timeout30') : String(error?.message || error);
        return { success: false, error: msg };
    } finally {
        clearTimeout(timer);
    }
});

// WebDAV bulut senkronu: konum JSON'ını kullanıcının kendi sunucusuna PUT/GET.
// Ağ erişimi main süreçte (renderer CSP'si korunur); SSRF koruması opds-fetch ile aynı
// validateFetchUrl'den gelir (özel/ağ içi adres engelli). Basic kimlik ayrı alanlardan.
ipcMain.handle('webdav-sync', async (event, { method, url, username, password, body, ifMatch, maxBytes } = {}) => {
    const validation = SharedOpds.validateFetchUrl(url);
    if (!validation.ok) return { success: false, error: validation.error };
    const verb = String(method || '').toUpperCase();
    if (verb !== 'PUT' && verb !== 'GET') return { success: false, error: mt('main.error.webdavMethod') };
    // Varsayılan 5 MB (konumlar); yedek gibi büyük yüklerde renderer üst sınıra
    // kadar (64 MB) isteyebilir, main süreç yine de kendi sınırını uygular.
    const requestedBytes = Number(maxBytes);
    const MAX_BYTES = Number.isFinite(requestedBytes) && requestedBytes > 0
        ? Math.min(requestedBytes, 64 * 1024 * 1024)
        : 5 * 1024 * 1024;
    const cleanUser = typeof username === 'string' ? username.replace(/[\0-\x1f\x7f]/g, '').slice(0, 256) : '';
    const cleanPass = typeof password === 'string' ? password.replace(/[\0-\x1f\x7f]/g, '').slice(0, 256) : '';
    const headers = {};
    if (cleanUser || cleanPass) {
        headers.Authorization = `Basic ${Buffer.from(`${cleanUser}:${cleanPass}`).toString('base64')}`;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
        if (verb === 'PUT') {
            const payload = typeof body === 'string' ? body : '';
            if (Buffer.byteLength(payload, 'utf8') > MAX_BYTES) {
                return { success: false, error: mt('main.error.tooLargeBytes', { size: Buffer.byteLength(payload, 'utf8'), cap: MAX_BYTES }) };
            }
            headers['Content-Type'] = 'application/json; charset=utf-8';
            // Koşullu yazma: GET'te alınan ETag ile If-Match; sunucu desteklemezse
            // başlık yok sayılır (en iyi çaba), desteklerse 412 ile yarış kapanır.
            const cleanMatch = typeof ifMatch === 'string' ? ifMatch.replace(/[\0-\x1f\x7f]/g, '').slice(0, 256) : '';
            if (cleanMatch) headers['If-Match'] = cleanMatch;
            const res = await net.fetch(validation.url, { signal: controller.signal, method: 'PUT', headers, body: payload });
            const finalCheck = SharedOpds.validateFetchUrl(res.url || validation.url);
            if (!finalCheck.ok) return { success: false, error: mt('main.error.badRedirect', { error: finalCheck.error }) };
            // WebDAV PUT kabul kodları: 200, 201, 204
            if (![200, 201, 204].includes(res.status)) {
                return {
                    success: false,
                    status: res.status,
                    error: res.status === 412
                        ? mt('main.error.webdavConflict')
                        : `HTTP ${res.status} ${res.statusText || ''}`.trim(),
                };
            }
            return { success: true, status: res.status };
        }
        const res = await net.fetch(validation.url, { signal: controller.signal, method: 'GET', headers });
        const finalCheck = SharedOpds.validateFetchUrl(res.url || validation.url);
        if (!finalCheck.ok) return { success: false, error: mt('main.error.badRedirect', { error: finalCheck.error }) };
        if (!res.ok) return { success: false, status: res.status, error: `HTTP ${res.status} ${res.statusText || ''}`.trim() };
        const read = await readCapped(res, MAX_BYTES);
        if (!read.buf) return { success: false, error: mt('main.error.tooLargeBytes', { size: read.size, cap: MAX_BYTES }) };
        return { success: true, status: res.status, etag: res.headers.get('etag') || null, text: new TextDecoder().decode(read.buf) };
    } catch (error) {
        const msg = error?.name === 'AbortError' ? mt('main.error.timeout30') : String(error?.message || error);
        return { success: false, error: msg };
    } finally {
        clearTimeout(timer);
    }
});

// Üstveri zenginleştirme (opt-in): ISBN için Open Library, DOI için DataCite/Crossref.
// Ağ yalnızca kullanıcı düğmesine basınca çalışır; istekler opds-fetch ile aynı
// doğrulama/boyut/zaman aşımı desenini izler (SSRF koruması SharedOpds üzerinden).
const fetchMetadataLimited = async (url, { binary = false, cap, timeoutMs = 15000 } = {}) => {
    const validation = SharedOpds.validateFetchUrl(url);
    if (!validation.ok) throw new Error(validation.error);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await net.fetch(validation.url, { signal: controller.signal, redirect: 'follow' });
        const finalCheck = SharedOpds.validateFetchUrl(res.url || validation.url);
        if (!finalCheck.ok) throw new Error(mt('main.error.badRedirect', { error: finalCheck.error }));
        if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText || ''}`.trim());
        const contentType = res.headers.get('content-type') || '';
        if (binary) {
            const buf = Buffer.from(await res.arrayBuffer());
            if (buf.length > cap) throw new Error(mt('main.error.tooLargeBytes', { size: buf.length, cap }));
            return { contentType, buf };
        }
        const text = await res.text();
        if (text.length > cap) throw new Error(mt('main.error.tooLargeChars', { size: text.length, cap }));
        return { contentType, text };
    } finally {
        clearTimeout(timer);
    }
};

// DOI üstverisi: DataCite (Zenodo dahil), bulunamazsa Crossref yedeği.
async function fetchDoiMetadata(doi) {
    const SharedBookDoi = require('../shared/book-doi.js');
    const encoded = encodeURIComponent(doi);
    let lastError = null;
    for (const [url, provider] of [
        [`https://api.datacite.org/dois/${encoded}`, 'datacite'],
        [`https://api.crossref.org/works/${encoded}`, 'crossref'],
    ]) {
        try {
            const res = await fetchMetadataLimited(url, { cap: 512 * 1024 });
            const info = SharedBookDoi.parseDoiResponse(JSON.parse(res.text), provider);
            if (info && (info.title || info.author || info.subjects.length)) return { success: true, ...info, cover: null };
        } catch (error) {
            lastError = error;
            if (!/HTTP 404/.test(String(error?.message || error))) throw error;
        }
    }
    return lastError && /HTTP 404/.test(String(lastError.message || lastError))
        ? { success: false, notFound: true, error: lastError.message }
        : { success: false, error: String(lastError?.message || lastError || mt('main.error.doiNotFound')) };
}

ipcMain.handle('fetch-isbn-metadata', async (event, { isbn, doi } = {}) => {
    const SharedBookIsbn = require('../shared/book-isbn.js');
    const SharedBookDoi = require('../shared/book-doi.js');
    const normalizedDoi = SharedBookDoi.normalizeDoi(doi || (typeof isbn === 'string' ? isbn : null));
    if (normalizedDoi) {
        try { return await fetchDoiMetadata(normalizedDoi); }
        catch (error) {
            const msg = error?.name === 'AbortError' ? mt('main.error.timeout15') : String(error?.message || error);
            return { success: false, notFound: /HTTP 404/.test(msg), error: msg };
        }
    }
    const normalized = SharedBookIsbn.normalizeIsbn(isbn);
    if (!normalized) return { success: false, error: mt('main.error.invalidIdentifier') };

    const fetchLimited = fetchMetadataLimited;

    try {
        const bookRes = await fetchLimited(`https://openlibrary.org/isbn/${normalized}.json`, { cap: 256 * 1024 });
        let book;
        try { book = JSON.parse(bookRes.text); } catch (e) { return { success: false, error: mt('main.error.openLibraryParse') }; }
        const authorNames = [];
        for (const a of (Array.isArray(book.authors) ? book.authors.slice(0, 3) : [])) {
            const key = String(a?.key || '');
            if (!/^\/authors\/OL\d+A$/.test(key)) continue;
            try {
                const authorRes = await fetchLimited(`https://openlibrary.org${key}.json`, { cap: 64 * 1024 });
                const authorJson = JSON.parse(authorRes.text);
                if (authorJson?.name) authorNames.push(String(authorJson.name));
            } catch (e) { /* yazar atlandı */ }
        }
        let cover = null;
        const coverId = Array.isArray(book.covers) ? book.covers[0] : null;
        if (Number.isInteger(coverId) && coverId > 0) {
            try {
                const coverRes = await fetchLimited(`https://covers.openlibrary.org/b/id/${coverId}-L.jpg`, { binary: true, cap: 2 * 1024 * 1024 });
                if (coverRes.contentType.startsWith('image/')) {
                    cover = { contentType: coverRes.contentType, data: coverRes.buf.toString('base64') };
                }
            } catch (e) { /* kapak atlandı */ }
        }
        return {
            success: true,
            title: String(book.title || ''),
            author: authorNames.join(', '),
            subjects: (Array.isArray(book.subjects) ? book.subjects : []).slice(0, 8).map(String),
            cover,
        };
    } catch (error) {
        const msg = error?.name === 'AbortError' ? mt('main.error.timeout15') : String(error?.message || error);
        return { success: false, notFound: /HTTP 404/.test(msg), error: msg };
    }
});

ipcMain.handle('copy-text', async (event, text) => {
    try {
        clipboard.writeText(text);
        return { success: true };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// PDF içi harici linkler için güvenli açma
ipcMain.handle('open-external-safe', (event, url) => {
    openExternalSafe(url);
    return { success: true };
});

// Sözlük araması: harici tarayıcı yerine uygulama içi sözlük penceresi
ipcMain.handle('open-dictionary-window', (event, url) => openDictionaryWindowSafe(url));

// F3: tam ekran geçişi
ipcMain.handle('toggle-fullscreen', () => {
    const win = BrowserWindow.getFocusedWindow() || mainWindow;
    if (!win) return false;
    win.setFullScreen(!win.isFullScreen());
    return win.isFullScreen();
});

// Y3: PDF yazdırmayı ana süreçte yap (renderer'da window.open engelleniyor)
// Görünümü PDF olarak kaydet (printToPDF). savePath verilirse doğrudan yazar (test),
// verilmezse kullanıcıya kaydetme diyaloğu açar.
ipcMain.handle('print-page-to-pdf', async (event, { savePath, defaultName } = {}) => {
    try {
        if (!mainWindow || mainWindow.isDestroyed()) {
            return { success: false, error: mt('main.error.noWindow') };
        }
        const data = await mainWindow.webContents.printToPDF({ printBackground: true, pageSize: 'A4' });
        // savePath diyaloğu atlar; yalnızca duman/birim testlerinde açıktır.
        if (savePath && process.env.EPUBVIEWER_ALLOW_SAVE_PATH === '1') {
            fs.writeFileSync(String(savePath), data);
            return { success: true, bytes: data.length, filePath: savePath };
        }
        const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
            title: mt('main.dialog.savePrint'),
            defaultPath: defaultName || 'gorunum.pdf',
            filters: [{ name: 'PDF', extensions: ['pdf'] }],
        });
        if (canceled || !filePath) return { success: false, canceled: true };
        fs.writeFileSync(filePath, data);
        return { success: true, bytes: data.length, filePath };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

ipcMain.handle('print-pdf', async (_event, options) => {
    try {
        if (!mainWindow || mainWindow.isDestroyed()) {
            return { success: false, error: mt('main.error.noWindow') };
        }
        // Sayfa aralığı (1 tabanlı, inclusive): [{ from: 1, to: 3 }, ...]
        const printOptions = { printBackground: true };
        const ranges = Array.isArray(options?.pageRanges)
            ? options.pageRanges.filter(r => r && Number.isInteger(r.from) && Number.isInteger(r.to) && r.from >= 1 && r.to >= r.from)
            : [];
        if (ranges.length) printOptions.pageRanges = ranges;
        mainWindow.webContents.print(printOptions);
        return { success: true };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// App event handlers
app.whenReady().then(async () => {
    if (!(await singleInstanceLockReady)) return;
    // İzin istekleri varsayılan davranışa bırakılmaz; yalnızca pano izinleri kullanılır.
    const defaultSession = session.defaultSession;
    if (defaultSession?.setPermissionRequestHandler) {
        defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
            callback(permission === 'clipboard-read' || permission === 'clipboard-write');
        });
    }
    if (defaultSession?.setPermissionCheckHandler) {
        defaultSession.setPermissionCheckHandler((webContents, permission) => {
            return permission === 'clipboard-read' || permission === 'clipboard-write';
        });
    }

    // SSRF: yönlendirme hedefi de istek GÖNDERİLMEDEN denetlenir (her atlamada çalışır).
    defaultSession?.webRequest?.onBeforeRequest?.({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
        callback({ cancel: !SharedOpds.validateFetchUrl(details.url).ok });
    });

    // K3: app:// şeması - yalnızca uygulama dizini sunulur
    protocol.handle('app', (request) => {
        const { pathname } = new URL(request.url);
        const relPath = decodeURIComponent(pathname).replace(/^\/+/, '');
        const absPath = path.resolve(APP_ROOT, relPath);
        if (absPath !== APP_ROOT && !absPath.startsWith(APP_ROOT + path.sep)) {
            return new Response('Forbidden', { status: 403 });
        }
        return net.fetch(pathToFileURL(absPath).toString());
    });

    // Set system locale for proper character handling
    app.setPath('userData', app.getPath('userData'));
    
    console.log('App locale:', app.getLocale());
    console.log('System locale:', os.locale ? os.locale() : 'N/A');
    console.log('Environment LANG:', process.env.LANG);
    
    createWindow();

    app.on('activate', () => {
        // On macOS it's common to re-create a window in the app when the
        // dock icon is clicked and there are no other windows open.
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

app.on('window-all-closed', () => {
    // On macOS it's common for applications and their menu bar
    // to stay active until the user quits explicitly with Cmd + Q
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

// Kilitlenme kurtarma: kapanışta renderer'daki bekleyen konum kaydını flush et.
// Renderer yanıt verirse veya 1.5 sn içinde yanıt vermezse yine de çıkılır.
app.on('before-quit', (event) => {
    const win = mainWindow;
    if (!win || win.isDestroyed()) return;
    event.preventDefault();
    let responded = false;
    const finish = () => {
        if (responded) return;
        responded = true;
        // localStorage (notlar/vurgular) diske gecikmeli yazılır; çıkmadan önce zorla.
        try { session.defaultSession?.flushStorageData?.(); } catch (_) {}
        app.exit(0);
    };
    try {
        // ipcRenderer.send, webContents olayı değil IPC mesajıdır: webContents.ipc ile dinlenir.
        win.webContents.ipc.once('flush-before-quit-done', finish);
        win.webContents.send('flush-before-quit');
    } catch (e) {
        finish();
    }
    setTimeout(finish, 3000);
});

// K4: yeni pencere ve gezinme denetimi
app.on('web-contents-created', (event, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
        openExternalSafe(url);
        return { action: 'deny' };
    });
    contents.on('will-navigate', (navEvent, url) => {
        // #12: yalnızca uygulama şemasına (app://) izin ver; file:// dahil geri kalanı
        // engelle, yalnızca http/https'i dış tarayıcıda aç.
        if (!url.startsWith('app://')) {
            navEvent.preventDefault();
            openExternalSafe(url);
        }
    });
});

// Handle protocol for opening book files directly
if (process.defaultApp) {
    if (process.argv.length >= 2) {
        app.setAsDefaultProtocolClient('epubviewer', process.execPath, [process.argv[1]]);
    }
} else {
    app.setAsDefaultProtocolClient('epubviewer');
}

// Y2: pencere hazır değilse açılış dosyaları kuyrukta bekler
const pendingOpenFiles = [];
const isBookPath = (p) => ['.epub', '.pdf', '.docx'].includes(path.extname(String(p)).toLowerCase());

function flushPendingOpenFiles() {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    while (pendingOpenFiles.length > 0) {
        mainWindow.webContents.send('open-book', pendingOpenFiles.shift());
    }
}

// Handle book file when app is launched with file argument
const handleOpenFile = (filePath) => {
    if (!isBookPath(filePath)) return;
    grantReadAccess([filePath]);
    pendingOpenFiles.push(filePath);
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
        flushPendingOpenFiles();
    }
};

// Derin bağlantı: epubviewer://open/<bookId>?page=<n> veya ?cfi=<cfi>
// Ayrıştırma kuralları src/shared/deep-link.js içinde (renderer ile aynı).
const pendingDeepLinks = [];
const parseDeepLink = (url) => parseSharedDeepLink(url);

function handleDeepLinkUrl(url) {
    const parsed = parseDeepLink(url);
    if (!parsed) return;
    pendingDeepLinks.push(parsed);
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
        flushPendingDeepLinks();
    }
}

function flushPendingDeepLinks() {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    while (pendingDeepLinks.length > 0) {
        mainWindow.webContents.send('open-deep-link', pendingDeepLinks.shift());
    }
}

// Y2: tek örnek; ikinci açılışta dosya mevcut pencerede açılır.
// Güncelleme kurulumunda electron-updater yeni süreci eski örnek kapanmadan
// önce açar (APPIMAGE_SILENT_INSTALL). Kilit o an alınamazsa yeni sürüm
// sessizce kapanmasın diye kilit bir süre yeniden denenir; pencere ancak
// kilit alındıktan sonra açılır.
let singleInstanceLockHeld = false;
let resolveSingleInstanceLock;
const singleInstanceLockReady = new Promise((resolve) => { resolveSingleInstanceLock = resolve; });
function acquireSingleInstanceLock() {
    if (singleInstanceLockHeld) return true;
    if (!app.requestSingleInstanceLock()) return false;
    singleInstanceLockHeld = true;
    app.on('second-instance', (event, argv) => {
        if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.focus();
        }
        argv.forEach(arg => {
            if (isSharedDeepLinkUrl(arg)) handleDeepLinkUrl(arg);
            else handleOpenFile(arg);
        });
    });
    resolveSingleInstanceLock(true);
    return true;
}
if (!acquireSingleInstanceLock()) {
    if (process.env.APPIMAGE_SILENT_INSTALL === 'true') {
        const lockDeadline = Date.now() + 20000;
        const lockRetryTimer = setInterval(() => {
            if (acquireSingleInstanceLock()) {
                clearInterval(lockRetryTimer);
            } else if (Date.now() >= lockDeadline) {
                clearInterval(lockRetryTimer);
                resolveSingleInstanceLock(false);
                app.quit();
            }
        }, 400);
    } else {
        resolveSingleInstanceLock(false);
        app.quit();
    }
}

// macOS: protokol URL'si open-url olayında gelir
app.on('open-url', (event, url) => {
    event.preventDefault();
    if (isSharedDeepLinkUrl(url)) handleDeepLinkUrl(url);
});

// Handle file open on macOS
app.on('open-file', (event, filePath) => {
    event.preventDefault();
    grantReadAccess([filePath]);
    handleOpenFile(filePath);
});

// Handle command line arguments
process.argv.forEach((arg) => {
    if (isSharedDeepLinkUrl(arg)) {
        handleDeepLinkUrl(arg);
        return;
    }
    const ext = path.extname(arg).toLowerCase();
    if ((ext === '.epub' || ext === '.pdf' || ext === '.docx') && fs.existsSync(arg)) {
        grantReadAccess([arg]);
        handleOpenFile(arg);
    }
});

// Arama sonucu doğrulaması artık SharedSearchValidation'da (oracle ile aynı kurallar).

// Handle search results logging to TOML
ipcMain.handle('log-search-results', async (event, data) => {
    try {
        if (!readSearchLogSettings().enabled) {
            return { success: true, skipped: true };
        }
        // Arama günlükleri kullanıcı dizininde tutulur
        const logBaseDir = path.join(getUserDataDir(), 'search');
        if (!fs.existsSync(logBaseDir)) {
            fs.mkdirSync(logBaseDir, { recursive: true });
            console.log(`[Main] Created directory: ${logBaseDir}`);
        }
        
        // Create PDF-specific folder (sanitize filename for safe folder name)
        const pdfName = data.pdfFile || 'unknown';
        const safePdfName = pdfName.replace(/[^a-zA-Z0-9\u00C0-\u017F\-_.]/g, '_').substring(0, 50);
        const pdfLogDir = path.join(logBaseDir, safePdfName);
        if (!fs.existsSync(pdfLogDir)) {
            fs.mkdirSync(pdfLogDir, { recursive: true });
            console.log(`[Main] Created PDF search directory: ${pdfLogDir}`);
        }
        
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const logFile = path.join(pdfLogDir, `search-${timestamp}.toml`);
        
        // Validate search results
        const validationIssues = validateSearchResults(data.query, data.results || []);
        
        // Build TOML content
        let tomlContent = `# BookReader Search Results Log\n`;
        tomlContent += `# Generated: ${new Date().toISOString()}\n\n`;
        
        // Filter valid results first to get accurate count
        const validResults = (data.results || []).filter(result => 
            result.text && trLower(result.text).includes(trLower(data.query))
        );
        // Eksik/geçersiz totalResults NaN yazmasın
        const totalResults = Number.isFinite(Number(data.totalResults))
            ? Math.max(0, Math.trunc(Number(data.totalResults)))
            : validResults.length;
        
        tomlContent += `[search]\n`;
        tomlContent += `query = "${escapeTomlString(data.query)}"\n`;
        tomlContent += `timestamp = "${escapeTomlString(data.timestamp)}"\n`;
        tomlContent += `total_results = ${validResults.length}\n`;
        tomlContent += `pdf_file = "${escapeTomlString(data.pdfFile || 'unknown')}"\n`;
        tomlContent += `original_results = ${totalResults}\n`;
        tomlContent += `filtered_invalid = ${Math.max(0, totalResults - validResults.length)}\n\n`;
        
        // Add validation issues if any
        if (validationIssues.length > 0) {
            tomlContent += `[[search.validation]]\n`;
            validationIssues.forEach(issue => {
                tomlContent += `[[search.validation.issues]]\n`;
                tomlContent += `index = ${issue.index}\n`;
                tomlContent += `type = "${issue.type}"\n`;
                tomlContent += `message = "${escapeTomlString(issue.message)}"\n\n`;
            });
        }
        
        // Add valid results only
        if (validResults.length > 0) {
            validResults.forEach((result, index) => {
                tomlContent += `[[search.results]]\n`;
                tomlContent += `index = ${index + 1}\n`;
                tomlContent += `page = ${result.page}\n`;
                // Kırpmayı kaçıştan ÖNCE yap: kaçış dizisinin ortası kesilmesin
                const safeText = escapeTomlString(String(result.text).substring(0, 150));
                tomlContent += `text = "${safeText}"\n\n`;
            });
        } else {
            tomlContent += `# No valid results found\n`;
            tomlContent += `# Original total_results was ${totalResults} but all were invalid\n\n`;
        }
        
        fs.writeFileSync(logFile, tomlContent, 'utf8');
        pruneSearchLogs(pdfLogDir);
        console.log(`[Main] Search results logged to: ${logFile}`);
        if (validationIssues.length > 0) {
            console.warn(`[Main] Validation issues found: ${validationIssues.length}`);
        }
        return { success: true, filePath: logFile, validationIssues };
    } catch (error) {
        console.error('[Main] Failed to log search results:', error);
        return { success: false, error: error.message };
    }
});

ipcMain.handle('get-search-log-settings', async () => readSearchLogSettings());

ipcMain.handle('set-search-log-settings', async (event, settings) => {
    try {
        writeSearchLogSettings({ enabled: settings?.enabled !== false });
        return { success: true, enabled: settings?.enabled !== false };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

ipcMain.handle('clear-search-logs', async () => {
    try {
        const dir = path.join(getUserDataDir(), 'search');
        if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
        return { success: true };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// Elle seçilen yedek de hedefi doğrudan ezmez: aynı dizindeki geçici dosya doğrulanır,
// ancak o zaman rename ile taşınır. Disk dolarsa önceki dosya aynen kalır.
function writeBackupAtomic(filePath, content) {
    const text = String(content || '');
    const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    try {
        fs.writeFileSync(tmp, text, 'utf8');
        if (fs.readFileSync(tmp, 'utf8') !== text) throw new Error('Backup write verification failed');
        fs.renameSync(tmp, filePath);
    } catch (error) {
        try { fs.unlinkSync(tmp); } catch (_) {}
        throw error;
    }
}

// Otomatik şifreleme parolası yalnız işletim sisteminin korumalı deposunda tutulur.
// Ayar dosyasında safeStorage çıktısı (base64) bulunur; düz parola asla yazılmaz.
const AUTO_BACKUP_ENCRYPTION_FILE = 'backup-auto-encryption.json';
function autoBackupEncryptionPath() {
    return path.join(getUserDataDir(), AUTO_BACKUP_ENCRYPTION_FILE);
}

async function safeEncryptString(value) {
    const safeStorage = require('electron').safeStorage;
    if (typeof safeStorage?.encryptStringAsync === 'function') return safeStorage.encryptStringAsync(value);
    return safeStorage.encryptString(value);
}

async function safeDecryptString(buffer) {
    const safeStorage = require('electron').safeStorage;
    if (typeof safeStorage?.decryptStringAsync === 'function') return safeStorage.decryptStringAsync(buffer);
    return safeStorage.decryptString(buffer);
}

function autoBackupEncryptionAvailable() {
    try {
        const safeStorage = require('electron').safeStorage;
        if (typeof safeStorage?.isAsyncEncryptionAvailable === 'function') {
            return safeStorage.isAsyncEncryptionAvailable() === true;
        }
        return safeStorage?.isEncryptionAvailable?.() === true;
    } catch (_) { return false; }
}

function readAutoBackupEncryptionSettings() {
    try {
        const parsed = JSON.parse(fs.readFileSync(autoBackupEncryptionPath(), 'utf8'));
        if (parsed?.version === 1 && parsed.enabled === true && typeof parsed.protectedPassword === 'string') {
            return { enabled: true, protectedPassword: parsed.protectedPassword };
        }
    } catch (_) {}
    return { enabled: false, protectedPassword: null };
}

async function readAutoBackupPassword(settings = readAutoBackupEncryptionSettings()) {
    if (!settings.enabled) return null;
    if (!autoBackupEncryptionAvailable()) throw new Error('OS-protected backup password storage is unavailable');
    const password = await safeDecryptString(Buffer.from(settings.protectedPassword, 'base64'));
    if (!String(password || '').trim()) throw new Error('Protected auto-backup password is empty');
    return String(password);
}

async function parseAutoBackupContent(content, password) {
    const parsed = JSON.parse(String(content || ''));
    if (parsed?.format === BackupCrypto.ENCRYPTED_FORMAT) {
        const plain = await BackupCrypto.decryptEnvelope(parsed, password, nodeCrypto.webcrypto?.subtle);
        const prepared = SharedBackupAuto.prepareImport(plain);
        return { prepared, encrypted: true, exportedAt: plain.exportedAt || parsed.exportedAt || '' };
    }
    const prepared = SharedBackupAuto.prepareImport(parsed);
    return { prepared, encrypted: false, exportedAt: parsed.exportedAt || '' };
}

// Otomatik yedek: içeriği (şifreliyse gerçek decrypt ile) ve diske yazılan baytları
// doğrula, yalnızca sağlam geçici dosyayı hedefe taşı. Hata önceki yedeği korur.
async function writeAutoBackupAtomic(filePath, content, password = null) {
    await parseAutoBackupContent(content, password);
    const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    try {
        fs.writeFileSync(tmp, String(content || ''), 'utf8');
        await parseAutoBackupContent(fs.readFileSync(tmp, 'utf8'), password);
        fs.renameSync(tmp, filePath);
    } catch (error) {
        try { fs.unlinkSync(tmp); } catch (_) {}
        throw error;
    }
}

async function inspectAutoBackupFile(dir, fileName, password = null) {
    const filePath = SharedPathSafety.joinWithinBase(dir, fileName);
    try {
        const stat = fs.statSync(filePath);
        if (!stat.isFile()) throw new Error('Auto-backup entry is not a file');
        const inspected = await parseAutoBackupContent(fs.readFileSync(filePath, 'utf8'), password);
        const exportedMs = Date.parse(inspected.exportedAt || '');
        const nameDateMs = Date.parse((fileName.match(/(\d{4}-\d{2}-\d{2})\.json$/) || [])[1] || '');
        const lastGoodAt = Number.isFinite(exportedMs)
            ? exportedMs
            : (Number.isFinite(nameDateMs) ? nameDateMs : Math.trunc(stat.mtimeMs));
        return {
            valid: true,
            filePath,
            fileName,
            lastGoodAt,
            exportedAt: Number.isFinite(exportedMs) ? new Date(exportedMs).toISOString() : null,
            bookCount: inspected.prepared.books.length,
            size: stat.size,
            encrypted: inspected.encrypted,
        };
    } catch (error) {
        return { valid: false, filePath, fileName, error: error.message };
    }
}

ipcMain.handle('backup-auto-encryption-get', async () => {
    const settings = readAutoBackupEncryptionSettings();
    return {
        success: true,
        enabled: settings.enabled,
        encryptionAvailable: autoBackupEncryptionAvailable(),
    };
});

ipcMain.handle('backup-auto-encryption-set', async (event, { enabled, password } = {}) => {
    try {
        const filePath = autoBackupEncryptionPath();
        if (!enabled) {
            try { fs.unlinkSync(filePath); } catch (_) {}
            return { success: true, enabled: false, encryptionAvailable: autoBackupEncryptionAvailable() };
        }
        if (!String(password || '').trim()) throw new Error('Auto-backup password is required');
        if (!autoBackupEncryptionAvailable()) throw new Error('OS-protected backup password storage is unavailable');
        const protectedPassword = (await safeEncryptString(String(password))).toString('base64');
        writeBackupAtomic(filePath, JSON.stringify({ version: 1, enabled: true, protectedPassword }, null, 2));
        fs.chmodSync(filePath, 0o600);
        await readAutoBackupPassword(); // yazılan sır gerçekten geri açılabilmeli
        return { success: true, enabled: true, encryptionAvailable: true };
    } catch (error) {
        return { success: false, enabled: readAutoBackupEncryptionSettings().enabled, error: error.message };
    }
});

// Yedek dosyası seçimi (elle): yazma ana süreçte, okuma allow-list üzerinden renderer'da
// Otomatik yedek (backup-auto-save): diyalog yok; user/backups altına tarihlidir,
// en yeni SharedBackupAuto.AUTO_BACKUP_KEEP dosya tutulur. Yazma main'de kalır (CSP).
const handleBackupHealth = async () => {
    try {
        const dir = path.join(getUserDataDir(), 'backups');
        const settings = readAutoBackupEncryptionSettings();
        let password = null;
        let encryptionError = null;
        if (settings.enabled) {
            try { password = await readAutoBackupPassword(settings); } catch (error) { encryptionError = error.message; }
        }
        if (!fs.existsSync(dir)) {
            return {
                success: true, healthy: false, checked: 0, invalid: 0, latest: null,
                encryptionEnabled: settings.enabled, encryptionAvailable: autoBackupEncryptionAvailable(), encryptionError,
            };
        }
        const names = fs.readdirSync(dir)
            .filter((name) => typeof name === 'string'
                && name.startsWith(SharedBackupAuto.AUTO_BACKUP_PREFIX)
                && name.endsWith('.json'))
            .sort()
            .reverse();
        const inspected = await Promise.all(names.map((name) => inspectAutoBackupFile(dir, name, password)));
        const valid = inspected
            .filter((entry) => entry.valid)
            .sort((a, b) => (b.lastGoodAt - a.lastGoodAt) || b.fileName.localeCompare(a.fileName));
        return {
            success: true,
            healthy: valid.length > 0,
            checked: names.length,
            invalid: names.length - valid.length,
            latest: valid[0] || null,
            encryptionEnabled: settings.enabled,
            encryptionAvailable: autoBackupEncryptionAvailable(),
            encryptionError,
        };
    } catch (error) {
        return { success: false, healthy: false, checked: 0, invalid: 0, latest: null, error: error.message };
    }
};
ipcMain.handle('backup-health', handleBackupHealth);

// Tanılama bağlamı: sürümler + OTA yapılandırması + yedek sağlığı özeti.
// Hiçbir dosya yolu veya parola döndürülmez (latest yalnızca özet alan içerir).
ipcMain.handle('get-diagnostics-info', async () => {
    try {
        const health = await handleBackupHealth();
        const updateConfigured = !!process.env.UPDATE_FEED_URL
            || fs.existsSync(path.join(process.resourcesPath || '', 'app-update.yml'));
        return {
            success: true,
            app: {
                version: app.getVersion(),
                electron: process.versions?.electron || null,
                node: process.versions?.node || null,
                chrome: process.versions?.chrome || null,
                v8: process.versions?.v8 || null,
                packaged: app.isPackaged === true,
                platform: process.platform,
                arch: process.arch,
            },
            update: { configured: updateConfigured, channel: readUpdateChannel() },
            backup: {
                healthy: health?.healthy === true,
                checked: health?.checked ?? 0,
                invalid: health?.invalid ?? 0,
                latest: health?.latest ? {
                    bookCount: health.latest.bookCount ?? 0,
                    encrypted: health.latest.encrypted === true,
                    exportedAt: health.latest.exportedAt || null,
                } : null,
            },
            mainErrors: readMainErrors(),
        };
    } catch (error) {
        return { success: false, app: {}, update: { configured: false }, backup: { healthy: false, checked: 0, invalid: 0, latest: null }, mainErrors: readMainErrors(), error: error.message };
    }
});

ipcMain.handle('backup-auto-save', async (event, { content, name } = {}) => {
    try {
        const dir = path.join(getUserDataDir(), 'backups');
        fs.mkdirSync(dir, { recursive: true });
        const padded = new Date().toISOString().slice(0, 10);
        const safeName = typeof name === 'string' && /^bookreader-backup-otomatik-\d{4}-\d{2}-\d{2}\.json$/.test(name)
            ? name
            : `bookreader-backup-otomatik-${padded}.json`;
        const filePath = SharedPathSafety.joinWithinBase(dir, safeName);
        const settings = readAutoBackupEncryptionSettings();
        const password = await readAutoBackupPassword(settings);
        let payload = String(content || '');
        if (settings.enabled) {
            const plain = JSON.parse(payload);
            SharedBackupAuto.prepareImport(plain); // geçersiz içerik şifrelenip sağlam görünmesin
            const envelope = await BackupCrypto.encryptObject(plain, password, nodeCrypto.webcrypto?.subtle);
            payload = JSON.stringify(envelope, null, 2);
        }
        // Toplam boyut kotası: tek başına kotayı aşan yeni yedek yazılmaz; önceki sağlam korunur.
        if (Buffer.byteLength(payload, 'utf8') > SharedBackupAuto.AUTO_BACKUP_MAX_TOTAL_BYTES) {
            throw new Error('Auto-backup payload exceeds the total quota');
        }
        await writeAutoBackupAtomic(filePath, payload, password);
        const sizedEntries = fs.readdirSync(dir).map((name) => {
            try { return { name, size: fs.statSync(SharedPathSafety.joinWithinBase(dir, name)).size }; }
            catch (_) { return { name, size: 0 }; }
        });
        const pruned = SharedBackupAuto.planAutoBackupPrune(sizedEntries, {
            keep: SharedBackupAuto.AUTO_BACKUP_KEEP,
            maxTotalBytes: SharedBackupAuto.AUTO_BACKUP_MAX_TOTAL_BYTES,
            protectName: safeName,
        });
        for (const old of pruned) {
            fs.unlinkSync(SharedPathSafety.joinWithinBase(dir, old));
        }
        return { success: true, filePath, encrypted: settings.enabled, pruned: pruned.length };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// Saklı otomatik parola ile şifreli zarfı açar (yalnız otomatik yedekten geri yüklemede yedek yol).
// Şifreli bulut otomatik yedeği (2027-01 #6 follow-up): renderer düz yükü
// gönderir; main kasa parolasıyla şifreleyip zarfı döndürür — parola main'den
// çıkmaz (backup-auto-save ile aynı ilke). Geçersiz içerik şifrelenmeden önce
// doğrulanır (şifreli ama bozuk yedek üretilmesin).
ipcMain.handle('backup-auto-encrypt', async (event, content) => {
    try {
        const password = await readAutoBackupPassword();
        if (!password) throw new Error('Auto-backup password is not available');
        const plain = JSON.parse(String(content || ''));
        SharedBackupAuto.prepareImport(plain);
        const envelope = await BackupCrypto.encryptObject(plain, password, nodeCrypto.webcrypto?.subtle);
        return { success: true, content: JSON.stringify(envelope, null, 2) };
    } catch (error) {
        return { success: false, error: error?.message || String(error) };
    }
});

ipcMain.handle('backup-auto-decrypt', async (event, { content } = {}) => {
    try {
        const parsed = JSON.parse(String(content || ''));
        if (parsed?.format !== BackupCrypto.ENCRYPTED_FORMAT) {
            return { success: false, error: 'Not an encrypted backup' };
        }
        const password = await readAutoBackupPassword();
        const plain = await BackupCrypto.decryptEnvelope(parsed, password, nodeCrypto.webcrypto?.subtle);
        SharedBackupAuto.prepareImport(plain);
        return { success: true, content: JSON.stringify(plain) };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

ipcMain.handle('backup-save', async (event, { content, defaultName } = {}) => {
    try {
        const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
            title: mt('main.dialog.saveBackup'),
            defaultPath: defaultName || 'bookreader-backup.json',
            filters: [{ name: 'JSON', extensions: ['json'] }],
        });
        if (canceled || !filePath) return { success: false, canceled: true };
        writeBackupAtomic(filePath, content);
        return { success: true, filePath };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

ipcMain.handle('backup-open', async () => {
    try {
        const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
            title: mt('main.dialog.openBackup'),
            properties: ['openFile'],
            filters: [{ name: 'JSON', extensions: ['json'] }],
        });
        if (canceled || !filePaths || filePaths.length === 0) return { success: false, canceled: true };
        grantReadAccess(filePaths);
        return { success: true, filePath: filePaths[0] };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// Arama sonuçlarını kullanıcı seçtiği yere yazar (MD/CSV)
ipcMain.handle('export-search-results', async (event, { content, defaultName } = {}) => {
    try {
        const isCsv = String(defaultName || '').toLowerCase().endsWith('.csv');
        const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
            title: mt('main.dialog.saveSearch'),
            defaultPath: defaultName || 'arama-sonuclari.md',
            filters: [{ name: isCsv ? 'CSV' : 'Markdown', extensions: [isCsv ? 'csv' : 'md'] }],
        });
        if (canceled || !filePath) return { success: false, canceled: true };
        fs.writeFileSync(filePath, String(content || ''), 'utf8');
        return { success: true, filePath };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// Duman testi için: kaydedilmiş pencere durumunu döndürür.
ipcMain.handle('get-window-state', () => readWindowState());

// Vurguları metin dosyası (md/csv/json) olarak kaydet; uzantı varsayılan addan sezilir.
ipcMain.handle('export-highlights', async (event, { content, defaultName } = {}) => {
    try {
        const ext = String(defaultName || '').toLowerCase().split('.').pop() || 'md';
        const names = { md: 'Markdown', csv: 'CSV', json: 'JSON' };
        const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
            title: mt('main.dialog.saveHighlights'),
            defaultPath: defaultName || 'vurgular.md',
            filters: [{ name: names[ext] || 'Metin', extensions: [ext] }],
        });
        if (canceled || !filePath) return { success: false, canceled: true };
        fs.writeFileSync(filePath, String(content || ''), 'utf8');
        return { success: true, filePath };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// Tanılama raporunu (JSON) kullanıcı seçtiği yere yazar; hata bildirimine eklenir.
ipcMain.handle('export-diagnostics', async (event, { content, defaultName } = {}) => {
    try {
        const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
            title: mt('main.dialog.saveReport'),
            defaultPath: defaultName || `bookreader-tanilama-${new Date().toISOString().slice(0, 10)}.json`,
            filters: [{ name: 'JSON', extensions: ['json'] }],
        });
        if (canceled || !filePath) return { success: false, canceled: true };
        fs.writeFileSync(filePath, String(content || ''), 'utf8');
        return { success: true, filePath };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// Hata raporu: yalnızca BOOKREADER_ISSUE_URL ortam değişkeni ayarlıysa tarayıcıda taslak açar.
// Varsayılan kapalıdır (PRIVACY.md ile uyumlu: uygulama hiçbir yere veri göndermez).
// Şablon {title} ve {body} yer tutucuları içerir; yalnızca http/https + engellenmeyen host kabul edilir.
ipcMain.handle('report-diagnostics', async (event, { title, filePath } = {}) => {
    try {
        const template = String(process.env.BOOKREADER_ISSUE_URL || '').trim();
        if (!template) {
            // Yapılandırılmamış: hiçbir dış adres açılmaz; renderer panoya kopyalar.
            return { success: true, skipped: true, reason: 'BOOKREADER_ISSUE_URL ayarlı değil' };
        }
        const body = mt('main.report.header', { filePath: filePath || '' });
        const candidate = template
            .replaceAll('{title}', encodeURIComponent(String(title || 'BookReader Hata Bildirimi')))
            .replaceAll('{body}', encodeURIComponent(body));
        const check = SharedOpds.validateFetchUrl(candidate);
        if (!check.ok) return { success: false, error: `Issue URL reddedildi: ${check.error}` };
        await shell.openExternal(check.url);
        return { success: true, url: check.url };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// Vurguları PDF'e göm: kaynak PDF + sayfa koordinatları renderer'dan gelir,
// çizim ve kaydetme ana süreçte yapılır (pdf-lib yalnızca burada yüklenir).
ipcMain.handle('export-annotated-pdf', async (event, { data, fileName, annotations, summary } = {}) => {
    try {
        if (!data) return { success: false, error: 'PDF verisi yok' };
        const { createAnnotatedPdf } = require('./annotated-pdf.js');
        const bytes = await createAnnotatedPdf(Buffer.from(data), {
            title: fileName,
            annotations,
            summary,
        });
        const base = String(fileName || 'belge')
            .replace(/\.[^/.]+$/, '')
            .replace(/[\\/:*?"<>|]/g, '-')
            .trim()
            .slice(0, 80) || 'belge';
        const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
            title: mt('main.dialog.saveAnnotatedPdf'),
            defaultPath: `${base} - vurgulu.pdf`,
            filters: [{ name: 'PDF', extensions: ['pdf'] }],
        });
        if (canceled || !filePath) return { success: false, canceled: true };
        fs.writeFileSync(filePath, bytes);
        return { success: true, filePath };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// Otomatik güncelleme: env UPDATE_FEED_URL varsa o adres (fork/test için), yoksa
// electron-builder'ın pakete koyduğu app-update.yml (GitHub Releases) kullanılır.
// Geliştirme ortamında app-update.yml yoksa kanal kapalıdır (güvenli varsayılan).
let updaterListenersBound = false;
let downloadedUpdateInfo = null; // indirilen güncellemenin bilgisi (kurulabilirlik kapısı)

// Bütünlük hatası ham teknik metin olarak kalmaz: kod + işaret taşınır, renderer yerelleştirir.
function updateErrorInfo(error) {
    const message = error?.message || String(error || '');
    const code = error?.code || null;
    const checksum = code === 'ERR_CHECKSUM_MISMATCH'
        || /ERR_CHECKSUM_MISMATCH|sha512 checksum mismatch|checksum mismatch/i.test(message);
    return { error: message, code, checksum };
}

// Kurulum öncesi savunma: indirilen dosya, feed'de ilan edilen sha512 ile yeniden eşleşmeli.
// quitAndInstall AppImage'da eski dosyayı sildiği için bozuk paket asla bu kapıdan geçmemeli.
async function verifyDownloadedUpdateFile(updateInfo) {
    const filePath = updateInfo?.downloadedFile;
    if (!filePath || !fs.existsSync(filePath)) return { checked: false };
    const files = Array.isArray(updateInfo.files) ? updateInfo.files : [];
    const baseName = path.basename(filePath);
    const entry = files.find((f) => f?.sha512 && path.basename(String(f.url || '')) === baseName)
        || files.find((f) => f?.sha512);
    if (!entry?.sha512) return { checked: false };
    const expectedText = String(entry.sha512).trim();
    const actual = await new Promise((resolve, reject) => {
        const hash = nodeCrypto.createHash('sha512');
        const stream = fs.createReadStream(filePath);
        stream.on('data', (chunk) => hash.update(chunk));
        stream.on('error', reject);
        stream.on('end', () => resolve(hash.digest()));
    });
    let expected;
    try {
        expected = /^[0-9a-fA-F]{128}$/.test(expectedText)
            ? Buffer.from(expectedText, 'hex')
            : Buffer.from(expectedText, 'base64');
    } catch (_) {
        return { checked: true, ok: false, filePath };
    }
    const ok = expected.length === 64 && nodeCrypto.timingSafeEqual(actual, expected);
    return { checked: true, ok, filePath };
}

function updateChannelFile() {
    return path.join(getUserDataDir(), 'update-channel.json');
}

function readUpdateChannel() {
    try {
        const parsed = JSON.parse(fs.readFileSync(updateChannelFile(), 'utf8'));
        return parsed?.channel === 'beta' ? 'beta' : 'stable';
    } catch (_) { return 'stable'; }
}

function applyUpdateChannel(autoUpdater) {
    const channel = readUpdateChannel();
    if (channel === 'beta') {
        autoUpdater.channel = 'beta';
        autoUpdater.allowPrerelease = true;
    } else {
        // electron-updater kanal bir kez ayarlanınca null kabul etmez; stable açıkça 'latest' seçilir.
        autoUpdater.channel = 'latest';
        autoUpdater.allowPrerelease = false;
    }
    // Beta'dan stable'a dönüşte güvenli geri dönüşe izin ver.
    autoUpdater.allowDowngrade = true;
    return channel;
}

ipcMain.handle('get-update-channel', async () => ({ success: true, channel: readUpdateChannel() }));

ipcMain.handle('set-update-channel', async (event, { channel } = {}) => {
    if (channel !== 'stable' && channel !== 'beta') {
        return { success: false, channel: readUpdateChannel(), error: 'Invalid update channel' };
    }
    try {
        writeBackupAtomic(updateChannelFile(), JSON.stringify({ version: 1, channel }));
        // Diğer kanaldan indirilen paket yeni kanalla kurulamaz.
        downloadedUpdateInfo = null;
        const { autoUpdater } = require('electron-updater');
        applyUpdateChannel(autoUpdater);
        return { success: true, channel };
    } catch (error) {
        return { success: false, channel: readUpdateChannel(), error: error.message };
    }
});

function ensureUpdaterListeners(autoUpdater) {
    // Özel beslememizde blockmap yok; diferansiyel indirme yolu NaN boyutla
    // düşüp tam indirmeye yedekleniyor (canlıda doğrulandı). Gereksiz yolu kapat.
    if (autoUpdater) autoUpdater.disableDifferentialDownload = true;
    if (updaterListenersBound || typeof autoUpdater?.on !== 'function') return;
    updaterListenersBound = true;
    const notifyRenderer = (channel, payload) => {
        try { mainWindow?.webContents?.send(channel, payload); } catch (_) {}
    };
    autoUpdater.on('update-available', (info) => notifyRenderer('update-available', { version: info?.version || null }));
    autoUpdater.on('update-downloaded', (info) => {
        downloadedUpdateInfo = info || {};
        notifyRenderer('update-downloaded', { version: info?.version || null });
    });
    autoUpdater.on('error', (err) => notifyRenderer('update-error', updateErrorInfo(err)));
}

ipcMain.handle('check-for-updates', async () => {
    const url = process.env.UPDATE_FEED_URL;
    const updateFile = path.join(process.resourcesPath || '', 'app-update.yml');
    const configured = !!url || fs.existsSync(updateFile);
    if (!configured) return { available: false, configured: false, reason: mt('main.error.updateNotConfigured') };
    try {
        const { autoUpdater } = require('electron-updater');
        // Denetim bilgi toplar; paket yalnızca kullanıcı Yükle dediğinde indirilir.
        autoUpdater.autoDownload = false;
        const channel = applyUpdateChannel(autoUpdater);
        if (url) autoUpdater.setFeedURL({ provider: 'generic', url });
        ensureUpdaterListeners(autoUpdater);
        const result = await autoUpdater.checkForUpdates();
        // Bir sağlayıcı/gelecekteki politika yine de indirme başlatırsa reddi sahipsiz bırakma.
        result?.downloadPromise?.catch((error) => {
            console.warn('[Main] Background update download failed:', error?.message || error);
        });
        return {
            // updateInfo güncel sürümde de doludur; yalnızca updater'ın kararı güvenilirdir.
            available: result?.isUpdateAvailable === true,
            configured: true,
            channel,
            version: result?.updateInfo?.version || null,
        };
    } catch (error) {
        return { available: false, configured: true, ...updateErrorInfo(error) };
    }
});

ipcMain.handle('install-update', async () => {
    try {
        const { autoUpdater } = require('electron-updater');
        ensureUpdaterListeners(autoUpdater);
        // İndirilmediyse önce indir (quitAndInstall, dosya yolu yokken hata fırlatır).
        if (!downloadedUpdateInfo) {
            await autoUpdater.downloadUpdate();
        }
        if (!downloadedUpdateInfo) {
            return { success: false, pending: true, error: mt('main.error.updatePending') };
        }
        const verification = await verifyDownloadedUpdateFile(downloadedUpdateInfo);
        if (verification.checked && !verification.ok) {
            const badFile = downloadedUpdateInfo.downloadedFile;
            downloadedUpdateInfo = null;
            try { fs.unlinkSync(badFile); } catch (_) {}
            const mismatch = new Error('sha512 checksum mismatch for downloaded update');
            mismatch.code = 'ERR_CHECKSUM_MISMATCH';
            return { success: false, ...updateErrorInfo(mismatch) };
        }
        autoUpdater.quitAndInstall();
        return { success: true };
    } catch (error) {
        downloadedUpdateInfo = null;
        return { success: false, ...updateErrorInfo(error) };
    }
});

// Handle book metadata saving to TOML
ipcMain.handle('save-book-metadata', async (event, bookData) => {
    try {
        // Kullanıcı metaverisi kullanıcı dizininde tutulur
        const metadataDir = getUserDataDir();
        if (!fs.existsSync(metadataDir)) {
            fs.mkdirSync(metadataDir, { recursive: true });
        }
        
        const metadataFile = path.join(metadataDir, 'library.toml');
        
        // Bozuk dosya varsa üzerine yazmayı reddet: tüm kitaplık kaybını önle
        let existingData;
        try {
            existingData = safeReadBooksToml(metadataFile);
        } catch (e) {
            console.error('[Main] library.toml okunamadı, üzerine yazılmıyor:', e.message);
            return { success: false, error: `library.toml bozuk, mevcut veri korundu: ${e.message}` };
        }
        
        // Update or add book entry
        const existingIndex = existingData.books.findIndex(b => b.id === bookData.id);
        if (existingIndex >= 0) {
            existingData.books[existingIndex] = { ...existingData.books[existingIndex], ...bookData };
        } else {
            existingData.books.push(bookData);
        }
        
        // Build TOML content
        let tomlContent = `# BookReader Library Metadata\n`;
        tomlContent += `# Generated: ${new Date().toISOString()}\n`;
        tomlContent += `# Total books: ${existingData.books.length}\n\n`;
        
        existingData.books.forEach(book => {
            tomlContent += `[[books]]\n`;
            tomlContent += `id = "${escapeTomlString(book.id)}"\n`;
            tomlContent += `title = "${escapeTomlString(book.title)}"\n`;
            tomlContent += `author = "${escapeTomlString(book.author || 'Bilinmeyen')}"\n`;
            tomlContent += `format = "${escapeTomlString(book.format || 'unknown')}"\n`;
            tomlContent += `total_pages = ${book.total_pages || 0}\n`;
            tomlContent += `last_page = ${book.last_page || 1}\n`;
            tomlContent += `last_cfi = "${escapeTomlString(book.last_cfi || '')}"\n`;
            tomlContent += `added_at = "${book.added_at || new Date().toISOString()}"\n`;
            tomlContent += `last_read_at = "${book.last_read_at || ''}"\n`;
            if (book.file_hash) tomlContent += `file_hash = "${escapeTomlString(book.file_hash)}"\n`;
            if (book.isbn) tomlContent += `isbn = "${escapeTomlString(book.isbn)}"\n`;
            if (book.doi) tomlContent += `doi = "${escapeTomlString(book.doi)}"\n`;
            const tagLine = tagsToString(book.tags);
            if (tagLine) tomlContent += `tags = "${escapeTomlString(tagLine)}"\n`;
            tomlContent += '\n';
        });
        
        atomicWriteToml(metadataFile, tomlContent);
        console.log(`[Main] Book metadata saved to: ${metadataFile}`);
        return { success: true, filePath: metadataFile };
    } catch (error) {
        console.error('[Main] Failed to save book metadata:', error);
        return { success: false, error: error.message };
    }
});

// Handle loading book metadata from TOML
ipcMain.handle('load-book-metadata', async (event, bookId) => {
    try {
        const metadataFile = path.join(getUserDataDir(), 'library.toml');
        
        if (!fs.existsSync(metadataFile)) {
            return { success: true, book: null, message: 'No metadata file found' };
        }
        
        const content = fs.readFileSync(metadataFile, 'utf8');
        validateBooksToml(content);

        const found = parseBooksToml(content).find(b => b.id === String(bookId));
        if (found) {
            return { success: true, book: found };
        }

        return { success: true, book: null, message: 'Book not found in metadata' };
    } catch (error) {
        console.error('[Main] Failed to load book metadata:', error);
        return { success: false, error: error.message };
    }
});

// D1: silinen kitabı TOML'dan da kaldır
ipcMain.handle('delete-book-metadata', async (event, bookId) => {
    try {
        const metadataFile = path.join(getUserDataDir(), 'library.toml');
        if (!fs.existsSync(metadataFile)) return { success: true };
        let books;
        try {
            books = safeReadBooksToml(metadataFile).books;
        } catch (e) {
            console.error('[Main] library.toml okunamadı, silme iptal edildi:', e.message);
            return { success: false, error: `library.toml bozuk: ${e.message}` };
        }
        const remaining = books.filter(b => String(b.id) !== String(bookId));
        let out = '# BookReader Library Metadata\n';
        remaining.forEach(book => {
            out += '[[books]]\n';
            out += `id = "${escapeTomlString(book.id)}"\n`;
            out += `title = "${escapeTomlString(book.title)}"\n`;
            out += `author = "${escapeTomlString(book.author || 'Bilinmeyen')}"\n`;
            out += `format = "${escapeTomlString(book.format || 'unknown')}"\n`;
            out += `total_pages = ${book.total_pages || 0}\n`;
            out += `last_page = ${book.last_page || 1}\n`;
            out += `last_cfi = "${escapeTomlString(book.last_cfi || '')}"\n`;
            out += `added_at = "${book.added_at || new Date().toISOString()}"\n`;
            out += `last_read_at = "${book.last_read_at || ''}"\n`;
            if (book.file_hash) out += `file_hash = "${escapeTomlString(book.file_hash)}"\n`;
            if (book.isbn) out += `isbn = "${escapeTomlString(book.isbn)}"\n`;
            if (book.doi) out += `doi = "${escapeTomlString(book.doi)}"\n`;
            const tagLine = tagsToString(book.tags);
            if (tagLine) out += `tags = "${escapeTomlString(tagLine)}"\n`;
            out += '\n';
        });
        atomicWriteToml(metadataFile, out);
        return { success: true };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

// Handle loading all book metadata from TOML
ipcMain.handle('load-all-book-metadata', async () => {
    try {
        const metadataFile = path.join(getUserDataDir(), 'library.toml');
        
        if (!fs.existsSync(metadataFile)) {
            return { success: true, books: [] };
        }
        
        const content = fs.readFileSync(metadataFile, 'utf8');
        validateBooksToml(content);
        const books = parseBooksToml(content);

        return { success: true, books };
    } catch (error) {
        console.error('[Main] Failed to load all book metadata:', error);
        return { success: false, error: error.message };
    }
});
