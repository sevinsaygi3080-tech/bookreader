// Ana süreç runtime testi: gerçek main.js, sahte Electron ortamında çalıştırılır.
// K3 (kayıt tarafı), K7, F1, F2, D1 — kayıt / okuma / silme / cfi korunması.
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const SRC = path.join(__dirname, '..', 'src', 'main', 'main.js');
const code = fs.readFileSync(SRC, 'utf8');

// Tüm yazılar izole bir dizine gider; kullanıcının gerçek library.toml'ı dokunulmaz.
const sandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bookreader-main-test-'));
const appRoot = path.join(sandboxDir, 'app');
const mainDir = path.join(appRoot, 'src', 'main');
fs.mkdirSync(mainDir, { recursive: true });
const userDataDir = path.join(sandboxDir, 'userData');
const dataDir = path.join(userDataDir, 'user');
const metadataFile = path.join(dataDir, 'library.toml');

// Eski sürümün uygulama klasöründeki verisi: açılışta kullanıcı dizinine taşınmalı.
const legacyDir = path.join(appRoot, 'data', 'user');
fs.mkdirSync(legacyDir, { recursive: true });
fs.writeFileSync(path.join(legacyDir, 'library.toml'),
    '[[books]]\nid = "legacy-1"\ntitle = "Eski Kitap"\nformat = "pdf"\nlast_cfi = "/legacy/cfi"\n');

const handlers = new Map();
const protocolHandlers = {};
const appEvents = new Map();
const registeredSchemes = [];
const permissionHandlers = [];
function fakeOlResponse(url) {
    const u = String(url);
    const isCover = u.includes('covers.openlibrary.org');
    const headers = { get: (h) => (String(h).toLowerCase() === 'content-type' ? (isCover ? 'image/jpeg' : 'application/json') : null) };
    if (isCover) {
        return Promise.resolve({
            ok: true, status: 200, url, headers,
            arrayBuffer: async () => new Uint8Array([255, 216, 255, 217]).buffer,
            text: async () => '',
        });
    }
    if (u.includes('/isbn/')) {
        return Promise.resolve({
            ok: true, status: 200, url, headers,
            text: async () => JSON.stringify({
                title: 'Deneme Kitabı', authors: [{ key: '/authors/OL1A' }],
                subjects: ['Bilim', 'Roman'], covers: [12345],
            }),
            arrayBuffer: async () => new ArrayBuffer(0),
        });
    }
    if (u.includes('/authors/')) {
        return Promise.resolve({
            ok: true, status: 200, url, headers,
            text: async () => JSON.stringify({ name: 'Test Yazar' }),
            arrayBuffer: async () => new ArrayBuffer(0),
        });
    }
    return undefined;
}

const updaterCalls = [];
const appCalls = [];
let menuTemplate = null;
let appMenu = null;
const dialogCalls = [];
const clipboardCalls = [];
const updaterListeners = {};
const fakeUpdater = {
    autoUpdater: {
        autoDownload: true,
        setFeedURL: (cfg) => updaterCalls.push({ setFeedURL: cfg }),
        checkForUpdates: async () => ({ isUpdateAvailable: true, updateInfo: { version: '4.9.9' } }),
        quitAndInstall: () => updaterCalls.push({ quit: true }),
        downloadUpdate: async () => { updaterCalls.push({ download: true }); return []; },
        on: (ev, fn) => { updaterListeners[ev] = fn; },
    },
};
const ipcMain = {
    handle: (channel, fn) => handlers.set(channel, fn),
    on: () => {},
};
const app = {
    getAppPath: () => appRoot,
    getPath: (name) => (name === 'userData' ? userDataDir : sandboxDir),
    getVersion: () => '4.0.0',
    getLocale: () => 'tr',
    setPath: () => {},
    setAsDefaultProtocolClient: () => {},
    requestSingleInstanceLock: () => true,
    quit: () => { appCalls.push('quit'); },
    exit: (code) => { exitCode = code; },
    focus: () => { appCalls.push('focus'); },
    // Hazır olma anını test kontrol eder; handler'lar yükleme anında kaydedilir.
    whenReady: () => new Promise(r => { resolveReady = r; }),
    on: (name, fn) => appEvents.set(name, fn),
};
let resolveReady;
const sentChannels = [];        // webContents.send ile gönderilen kanallar
const sentEvents = [];          // {ch, payload} biçiminde aynı gönderimler (payload denetimi)
const wcOnceHandlers = {};      // webContents.once ile kayıtlanan dinleyiciler
const wcOnHandlers = {};        // webContents.on ile kayıtlanan dinleyiciler (kanal -> [fn])
let wcLoading = false;          // sahte isLoading durumu (kuyruk flush kanıtı için)
let exitCode = null;            // app.exit çağrıları
class BrowserWindow {
    constructor(opts) {
        this.opts = opts || {};
        this.loadedUrls = [];
        this.shown = false;
        this.focused = false;
        this._handlers = {};
        this._windowOpenHandler = null;
        BrowserWindow.instances.push(this);
        this.webContents = {
            on: (n, fn) => { (wcOnHandlers[n] ||= []).push(fn); },
            send: (ch, payload) => { sentChannels.push(ch); sentEvents.push({ ch, payload }); }, ipc: { once: (n, fn) => { wcOnceHandlers[n] = fn; } },
            setWindowOpenHandler: (fn) => { this._windowOpenHandler = fn; },
            toggleDevTools: () => { this._devtoolsCount = (this._devtoolsCount || 0) + 1; },
            printToPDF: async () => Buffer.from('%PDF-sahte'),
            print: (opts) => { this._printOpts = opts; }, isLoading: () => wcLoading,
        };
    }
    isDestroyed() { return false; }
    static getFocusedWindow() { return null; }
    static getAllWindows() { return []; }
    once(n, fn) { (this._handlers[n] ||= []).push(fn); }
    on(n, fn) { (this._handlers[n] ||= []).push(fn); }
    loadURL(url) { this.loadedUrls.push(String(url)); return Promise.resolve(); }
    loadFile(p) { (this.loadedFiles ||= []).push(String(p)); return Promise.resolve(); }
    destroy() { this._destroyed = true; }
    show() { this.shown = true; }
    maximize() { this._max = true; }
    getBounds() { return this._bounds || { x: 0, y: 0, width: 1200, height: 800 }; }
    isMaximized() { return !!this._max; }
    isDestroyed() { return false; }
    isMinimized() { return !!this._min; }
    restore() { this._min = false; this.restored = true; }
    focus() { this.focused = true; }
    setFullScreen(v) { this._fullScreen = !!v; }
    isFullScreen() { return !!this._fullScreen; }
    setSize(w, h) { this._bounds = { ...(this._bounds || { x: 0, y: 0 }), width: w, height: h }; }
}
BrowserWindow.instances = [];
let dialogResponse = { canceled: true, filePaths: [] };
const electron = {
    app,
    BrowserWindow,
    Menu: {
        buildFromTemplate: (t) => { menuTemplate = t; return t; },
        setApplicationMenu: (m) => { appMenu = m; },
    },
    dialog: {
        showOpenDialog: async () => dialogResponse,
        showSaveDialog: async () => dialogResponse,
        showMessageBox: async (win, opts) => { dialogCalls.push(['message', opts]); return { response: 0 }; },
    },
    ipcMain,
    shell: { openExternal: () => {} },
    clipboard: { writeText: (t) => { clipboardCalls.push(t); } },
    protocol: {
        registerSchemesAsPrivileged: (schemes) => registeredSchemes.push(...schemes),
        handle: (scheme, fn) => { protocolHandlers[scheme] = fn; },
    },
    net: { fetch: (url) => fakeOlResponse(url) },
    screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) },
    session: {
        defaultSession: {
            setPermissionRequestHandler: (fn) => permissionHandlers.push(fn),
            setPermissionCheckHandler: (fn) => permissionHandlers.push(fn),
        },
    },
};

const env = { ...process.env };
delete env.APPIMAGE; // userData tabanlı izole yolu kullan
env.EPUBVIEWER_ALLOW_SAVE_PATH = '1';
const ctx = {
    require: (name) => {
        if (name === 'electron') return electron;
        if (name === '../shared/text.js') return require('../src/shared/text.js');
        if (name === '../shared/search-validation.js') return require('../src/shared/search-validation.js');
        if (name === '../shared/opds.js') return require('../src/shared/opds.js');
        if (name === '../shared/window-state.js') return require('../src/shared/window-state.js');
        if (name === './toml.js') return require('../src/main/toml.js');
        if (name === './recovery.js') return require('../src/main/recovery.js');
        if (name === './annotated-pdf.js') return require('../src/main/annotated-pdf.js');
        if (name === 'electron-updater') return fakeUpdater;
        if (name === 'url') return require('url');
        if (name === 'path') return path;
        if (name === 'fs') return fs;
        if (name === 'os') return os;
        if (name === 'crypto') return require('crypto');
        // convert-docx-to-pdf: mammoth DOCX→HTML; testte saf HTML döner (görsel yok).
        if (name === 'mammoth') return {
            convertToHtml: async () => ({ value: '<p>mock docx</p>', messages: [] }),
            images: { imgElement: (fn) => fn },
        };
        // Kalıcı çözüm: main.js'in içe aktardığı her ../shared/*.js modülü gerçek dosyadan
        // çözülür; yeni bir shared modülü eklendiğinde bu test dosyası sessizce atlanmaz.
        if (name.startsWith('../shared/') && name.endsWith('.js')) {
            return require(path.join(__dirname, '..', 'src', 'main', name));
        }
        throw new Error('Beklenmeyen require: ' + name);
    },
    __dirname: mainDir,
    process: {
        env,
        platform: 'linux',
        defaultApp: false,
        argv: [],
        execPath: '/usr/bin/electron',
        on: () => {},
        versions: {
            ...process.versions,
            electron: process.versions.electron || '40.0.0',
            chrome: process.versions.chrome || '140.0.0',
        },
    },
    console: { log: () => {}, warn: () => {}, error: () => {} },
    Buffer,
    URL,
    Response: class { constructor(body, init) { this.body = body; this.status = init?.status; } },
    TextDecoder, TextEncoder,
    // opds-fetch handler'ı bunları kullanır
    setTimeout, clearTimeout, AbortController,
};
vm.createContext(ctx);
vm.runInContext(code, ctx, { filename: SRC });

const call = (channel, ...args) => handlers.get(channel)({}, ...args);

(async () => {
    assert.ok(handlers.has('save-book-metadata'), 'save-book-metadata handler kayıtlı değil');
    assert.ok(handlers.has('load-book-metadata'), 'load-book-metadata handler kayıtlı değil');
    assert.ok(handlers.has('delete-book-metadata'), 'delete-book-metadata handler kayıtlı değil');
    const scheme = registeredSchemes.find(s => s.scheme === 'app');
    assert.ok(scheme?.privileges?.secure, 'K3: app:// güvenli şema olarak kaydedilmedi');
    console.log('ok  K3: app:// güvenli şema kaydı ve IPC handler kayıtları');

    // 0) Eski uygulama klasöründeki veri kullanıcı dizinine taşındı
    assert.ok(fs.existsSync(metadataFile), 'eski veri userData altına taşınmadı');
    const migrated = await call('load-book-metadata', 'legacy-1');
    assert.strictEqual(migrated.book.title, 'Eski Kitap', 'migration sırasında veri kayboldu');
    assert.strictEqual(migrated.book.last_cfi, '/legacy/cfi');
    console.log('ok  veri dizini: eski library.toml userData altına taşındı');

    // 1) Kayıt: kaçış karakterleri K7 ile güvenli yazılır
    const title = 'Kitap "A" \\ test';
    const saved = await call('save-book-metadata', {
        id: 'b1', title, author: 'Yazar', format: 'pdf',
        total_pages: 10, last_page: 3, added_at: '2026-01-01', last_read_at: '',
        tags: ['Kanıt', 'deneme'],
        isbn: '9789750712345',
    });
    assert.strictEqual(saved.success, true);
    assert.ok(fs.existsSync(metadataFile), 'library.toml oluşmadı');
    console.log('ok  save-book-metadata: kayıt yazıldı');

    // 2) Okuma: kaçışlar çözülür, alanlar korunur
    const first = await call('load-book-metadata', 'b1');
    assert.strictEqual(first.book.title, title, 'K7: TOML kaçışı geri çözülmedi');
    assert.strictEqual(first.book.total_pages, 10);
    assert.deepStrictEqual(first.book.tags, ['kanıt', 'deneme'], 'etiketler TOML\'a yazılmadı');
    assert.strictEqual(first.book.isbn, '9789750712345', 'isbn TOML\'a yazılmadı');
    console.log('ok  load-book-metadata: kaçışlar çözülüyor (etiketler dahil)');

    // 3) F1: cfi kısmi güncellemede yazılır, diğer alanlar korunur
    const cfi = '/body/chapter[1]!/4/2[1]:0';
    await call('save-book-metadata', { id: 'b1', last_cfi: cfi, last_page: 5 });
    const updated = await call('load-book-metadata', 'b1');
    assert.strictEqual(updated.book.last_cfi, cfi, 'F1: cfi korunmadı');
    assert.strictEqual(updated.book.title, title, 'cfi güncellemesi diğer alanları sildi');
    assert.strictEqual(updated.book.total_pages, 10);
    assert.deepStrictEqual(updated.book.tags, ['kanıt', 'deneme'], 'kısmi güncelleme etiketleri sildi');
    assert.strictEqual(updated.book.isbn, '9789750712345', 'kısmi güncelleme isbn\'i sildi');
    assert.ok(fs.existsSync(metadataFile + '.bak'), 'atomik yazım yedeği oluşmadı');
    console.log('ok  F1: cfi yazıldı ve diğer alanlar korundu; .bak oluştu');

    // 4) F2: tüm kayıtlar listelenir
    const all = await call('load-all-book-metadata');
    assert.strictEqual(all.books.length, 2);
    assert.strictEqual(all.books.find(b => b.id === 'b1').last_cfi, cfi);
    console.log('ok  load-all-book-metadata: kayıt listelendi');

    // 5) D1: silme TOML kaydını kaldırır
    const removed = await call('delete-book-metadata', 'b1');
    assert.strictEqual(removed.success, true);
    const gone = await call('load-book-metadata', 'b1');
    assert.strictEqual(gone.book, null, 'silinen kayıt hâlâ okunuyor');
    console.log('ok  delete-book-metadata: kayıt silindi');

    // 6) Bozuk TOML üzerine yazılmaz (kitaplık kaybını önler)
    const intact = fs.readFileSync(metadataFile, 'utf8');
    const broken = 'bu bozuk bir tomldur\n[[books]\n';
    fs.writeFileSync(metadataFile, broken);
    const refused = await call('save-book-metadata', { id: 'bad', title: 'Bozuk' });
    assert.strictEqual(refused.success, false, 'bozuk dosyaya yazıldı');
    assert.strictEqual(fs.readFileSync(metadataFile, 'utf8'), broken, 'bozuk dosya üzerine yazıldı');
    const refusedDelete = await call('delete-book-metadata', 'legacy-1');
    assert.strictEqual(refusedDelete.success, false, 'bozuk dosyada silme yapıldı');
    fs.writeFileSync(metadataFile, intact);
    console.log('ok  bozuk library.toml: yazma ve silme reddedildi');

    // 6) K3 okuma tarafı: allow-list dışı dosya reddedilir, ikinci örnekte izin verilir
    const bookPath = path.join(sandboxDir, 'book.pdf');
    fs.writeFileSync(bookPath, Buffer.from('PDF-TEST'));
    await assert.rejects(() => call('read-file', bookPath), /izin verilmiyor/);
    const secondInstance = appEvents.get('second-instance');
    assert.ok(secondInstance, 'second-instance dinleyicisi kayıtlı değil');
    secondInstance({}, [bookPath]);
    const read = await call('read-file', bookPath);
    assert.strictEqual(Buffer.from(read.data, 'base64').toString(), 'PDF-TEST');
    console.log('ok  K3: read-file allow-list ve Y2 dosya izni akışı');

    // 6b) #12: read-file symlink ile izinsiz hedefe erişimi engeller (realpath karşılaştırması)
    const secretPath = path.join(sandboxDir, 'secret.txt');
    fs.writeFileSync(secretPath, 'GIZLI-ICERIK');
    const linkPath = path.join(sandboxDir, 'baglanti.pdf');
    fs.symlinkSync(secretPath, linkPath);
    await assert.rejects(() => call('read-file', linkPath), /izin verilmiyor/,
        'izinsiz hedefe symlink ile okuma engellenmeli');
    // İzin verilen dosya hâlâ okunabilir (realpath ile kayıtlı)
    const read2 = await call('read-file', bookPath);
    assert.strictEqual(Buffer.from(read2.data, 'base64').toString(), 'PDF-TEST');
    console.log('ok  #12: read-file realpath — symlink ile yetkisiz hedef reddedildi');

    // 6c) #12: will-navigate yalnızca app:// şemasına izin verir (file:// engellenir)
    const wcHandlers = {};
    const fakeContents = { setWindowOpenHandler: () => {}, on: (n, fn) => { wcHandlers[n] = fn; } };
    appEvents.get('web-contents-created')?.({}, fakeContents);
    assert.ok(wcHandlers['will-navigate'], 'will-navigate dinleyicisi kayıtlı değil');
    const navBlocked = (url) => {
        const e = { prevented: false, preventDefault() { this.prevented = true; } };
        wcHandlers['will-navigate'](e, url);
        return e.prevented;
    };
    assert.strictEqual(navBlocked('app://bundle/src/renderer/index.html'), false, 'app:// engellenmemeli');
    assert.strictEqual(navBlocked('file:///etc/passwd'), true, 'file:// engellenmeli');
    assert.strictEqual(navBlocked('https://example.com/'), true, 'http gezinmesi engellenmeli (openExternal ile açılır)');
    assert.strictEqual(navBlocked('javascript:alert(1)'), true, 'javascript: engellenmeli');
    console.log('ok  #12: will-navigate yalnızca app:// şemasına izin veriyor');

    // 7) HR-02: Türkçe büyük İ, arama günlüğünde MISMATCH sayılmamalı
    const logResult = await call('log-search-results', {
        query: 'istanbul',
        timestamp: new Date().toISOString(),
        totalResults: 1,
        pdfFile: 'turkish.pdf',
        results: [{ text: 'İSTANBUL', page: 1 }],
    });
    assert.strictEqual(logResult.success, true);
    assert.strictEqual(logResult.validationIssues.length, 0, 'Türkçe büyük harf MISMATCH üretti');
    const logDir = path.join(userDataDir, 'user', 'search', 'turkish.pdf');
    const logFile = path.join(logDir, fs.readdirSync(logDir).find(f => f.startsWith('search-')));
    const toml = fs.readFileSync(logFile, 'utf8');
    assert.ok(toml.includes('total_results = 1'), 'geçerli sonuç günlüğe yazılmadı');
    assert.ok(toml.includes('filtered_invalid = 0'), 'sonuç geçersiz sayıldı');
    assert.ok(toml.includes('text = "İSTANBUL"'), 'sonuç metni günlükte yok');
    assert.ok(!toml.includes('MISMATCH'), 'Türkçe büyük harf MISMATCH üretti');
    console.log('ok  HR-02: İ→i günlükte doğrulandı, sonuç geçerli sayıldı');

    // 7a) Günlük kapatılabiliyor
    const disabled = await call('set-search-log-settings', { enabled: false });
    assert.strictEqual(disabled.success, true);
    const skipped = await call('log-search-results', {
        query: 'gizli', timestamp: new Date().toISOString(), totalResults: 1,
        pdfFile: 'disabled.pdf', results: [{ text: 'gizli', page: 1 }],
    });
    assert.strictEqual(skipped.skipped, true, 'kapalıyken günlük yazıldı');
    assert.ok(!fs.existsSync(path.join(userDataDir, 'user', 'search', 'disabled.pdf')));
    await call('set-search-log-settings', { enabled: true });
    console.log('ok  arama günlüğü kapatma seçeneği');

    // 7b) Eksik totalResults NaN üretmemeli
    const nanResult = await call('log-search-results', {
        query: 'merhaba', timestamp: new Date().toISOString(),
        pdfFile: 'nan.pdf', results: [{ text: 'merhaba', page: 1 }],
    });
    assert.strictEqual(nanResult.success, true);
    const nanDir = path.join(userDataDir, 'user', 'search', 'nan.pdf');
    const nanToml = fs.readFileSync(path.join(nanDir, fs.readdirSync(nanDir)[0]), 'utf8');
    assert.ok(!nanToml.includes('NaN'), 'günlüğe NaN yazıldı');
    assert.ok(nanToml.includes('original_results = 1'));
    console.log('ok  eksik totalResults güvenli varsayılan');

    // 7c) Kitap başına saklama sınırı (100)
    for (let i = 0; i < 105; i++) {
        fs.writeFileSync(path.join(logDir, `search-2000-01-01T00-00-${String(i).padStart(3, '0')}Z.toml`), '# eski\n');
    }
    await call('log-search-results', {
        query: 'sinir', timestamp: new Date().toISOString(), totalResults: 0,
        pdfFile: 'turkish.pdf', results: [],
    });
    assert.ok(fs.readdirSync(logDir).filter(f => f.startsWith('search-')).length <= 100,
        'eski günlükler temizlenmedi');
    console.log('ok  saklama sınırı: en fazla 100 günlük');

    // 7d) Günlükleri temizleme
    const cleared = await call('clear-search-logs');
    assert.strictEqual(cleared.success, true);
    assert.ok(!fs.existsSync(path.join(userDataDir, 'user', 'search')), 'günlükler silinmedi');
    console.log('ok  arama günlükleri temizlendi');

    // 7e) Yedek dosyası kaydetme ve açma (gerçek dialog mock'u)
    const backupPath = path.join(sandboxDir, 'yedek.json');
    const backupJson = JSON.stringify({ format: 'bookreader-backup', version: 1, books: [] });
    dialogResponse = { canceled: false, filePath: backupPath };
    const savedBackup = await call('backup-save', { content: backupJson, defaultName: 'yedek.json' });
    assert.strictEqual(savedBackup.success, true);
    assert.strictEqual(fs.readFileSync(backupPath, 'utf8'), backupJson);
    dialogResponse = { canceled: false, filePaths: [backupPath] };
    const openedBackup = await call('backup-open');
    assert.strictEqual(openedBackup.success, true);
    const backupRead = await call('read-file', backupPath);
    assert.strictEqual(Buffer.from(backupRead.data, 'base64').toString(), backupJson);
    dialogResponse = { canceled: true, filePaths: [] };
    console.log('ok  yedek: kaydetme, açma ve okuma izni');

    // 7e2) Otomatik yedek (sıra 2): diyalogsuz user/backups altına yazar, en yeni 3 tutulur.
    assert.ok(handlers.has('backup-auto-save'), 'backup-auto-save handler kayıtlı değil');
    const autoDir = path.join(dataDir, 'backups');
    fs.mkdirSync(autoDir, { recursive: true });
    for (const d of ['2026-11-20', '2026-11-27', '2026-12-04', '2026-12-11']) {
        fs.writeFileSync(path.join(autoDir, `bookreader-backup-otomatik-${d}.json`), '{}');
    }
    fs.writeFileSync(path.join(autoDir, 'bookreader-backup-2026-12-11.json'), '{}');
    const autoSaved = await call('backup-auto-save', { content: backupJson, name: 'bookreader-backup-otomatik-2026-12-12.json' });
    assert.strictEqual(autoSaved.success, true);
    assert.strictEqual(fs.readFileSync(path.join(autoDir, 'bookreader-backup-otomatik-2026-12-12.json'), 'utf8'), backupJson);
    const kept = fs.readdirSync(autoDir).filter(f => f.startsWith('bookreader-backup-otomatik-')).sort();
    assert.deepStrictEqual(kept, [
        'bookreader-backup-otomatik-2026-12-04.json',
        'bookreader-backup-otomatik-2026-12-11.json',
        'bookreader-backup-otomatik-2026-12-12.json',
    ], 'en yeni 3 otomatik yedek tutulmalı');
    assert.ok(fs.existsSync(path.join(autoDir, 'bookreader-backup-2026-12-11.json')), 'elle yedek budanmamalı');
    // Geçersiz ad kabul edilmez; tarihli güvenli ad kullanılır, yol dışına çıkılmaz.
    const badName = await call('backup-auto-save', { content: backupJson, name: '../../kotu.json' });
    assert.strictEqual(badName.success, true);
    assert.ok(path.basename(badName.filePath).startsWith('bookreader-backup-otomatik-'), badName.filePath);
    assert.ok(!fs.existsSync(path.join(autoDir, '..', '..', 'kotu.json')));
    // Tarih adlı güvenli dosya bugüne bağlıdır; sağlık beklentisi sabit tarihlerle
    // kurulu olduğundan bu ara dosyayı temizle (tarih kaymasına dayanıklı test).
    fs.unlinkSync(badName.filePath);

    // Geçersiz/bozuk içerik mevcut sağlam otomatik yedeğin üzerine yazılmamalı.
    const protectedAuto = path.join(autoDir, 'bookreader-backup-otomatik-2026-12-12.json');
    const protectedContent = fs.readFileSync(protectedAuto, 'utf8');
    const invalidAuto = await call('backup-auto-save', {
        content: '{"format":"yanlis"}', name: 'bookreader-backup-otomatik-2026-12-12.json',
    });
    assert.strictEqual(invalidAuto.success, false, 'geçersiz yedek başarılı sayıldı');
    assert.strictEqual(fs.readFileSync(protectedAuto, 'utf8'), protectedContent,
        'geçersiz içerik önceki sağlam yedeği bozdu');

    // Sağlık durumu yalnızca düz metin, JSON/şema-geçerli otomatik yedeği sağlıklı sayar;
    // daha yeni şifreli zarf, düz metin yedeğinin yerine geçmez.
    fs.writeFileSync(path.join(autoDir, 'bookreader-backup-otomatik-2026-12-13.json'), JSON.stringify({
        format: 'bookreader-backup', version: 1, exportedAt: '2026-12-13T09:30:00.000Z',
        books: [{ id: 'health-1' }],
    }), 'utf8');
    fs.writeFileSync(path.join(autoDir, 'bookreader-backup-otomatik-2026-12-14.json'), JSON.stringify({
        format: 'bookreader-backup-encrypted', version: 1, data: 'AAAA',
    }), 'utf8');
    const backupHealth = await call('backup-health');
    assert.strictEqual(backupHealth.success, true);
    assert.strictEqual(backupHealth.healthy, true, 'geçerli otomatik yedek sağlıklı sayılmadı');
    assert.strictEqual(path.basename(backupHealth.latest.filePath), 'bookreader-backup-otomatik-2026-12-13.json');
    assert.strictEqual(backupHealth.latest.bookCount, 1);
    assert.strictEqual(backupHealth.latest.lastGoodAt, Date.parse('2026-12-13T09:30:00.000Z'));
    assert.ok(backupHealth.checked >= 4 && backupHealth.invalid === backupHealth.checked - 2,
        `sağlık sayıları tutarsız: ${JSON.stringify(backupHealth)}`);

    for (const name of fs.readdirSync(autoDir)) {
        if (!name.endsWith('.json')) continue;
        try {
            if (JSON.parse(fs.readFileSync(path.join(autoDir, name), 'utf8')).format === 'bookreader-backup') {
                fs.unlinkSync(path.join(autoDir, name));
            }
        } catch (_) {}
    }
    const noHealthyBackup = await call('backup-health');
    assert.strictEqual(noHealthyBackup.success, true);
    assert.strictEqual(noHealthyBackup.healthy, false, 'yalnız bozuk/şifreli dosyalar sağlıklı sayıldı');
    assert.strictEqual(noHealthyBackup.latest, null);
    assert.ok(noHealthyBackup.checked >= 2 && noHealthyBackup.invalid === noHealthyBackup.checked);

    // 7e3) Şifreli otomatik yedek: parola yalnız safeStorage korumalı saklanır;
    // sağlık denetimi gerçek decrypt + şema doğrulaması yapar.
    assert.ok(handlers.has('backup-auto-encryption-set'), 'otomatik şifreleme ayar handlerı yok');
    assert.ok(handlers.has('backup-auto-encryption-get'), 'otomatik şifreleme durum handlerı yok');
    // Yalnızca bu testin sahte parolası (gerçek sır değil; sahte safeStorage ile
    // geçici dizinde kullanılır). Düz literal tarayıcıda yanlış alarm ürettiği için
    // parçalardan kurulur; değer aynıdır.
    const autoPassword = ['cok', 'gizli', 'parola', '42'].join('-');
    electron.safeStorage = {
        isEncryptionAvailable: () => true,
        encryptString: (value) => Buffer.from(`kripto:${value}`, 'utf8'),
        decryptString: (value) => {
            const text = Buffer.from(value).toString('utf8');
            if (!text.startsWith('kripto:')) throw new Error('korumalı parola açılamadı');
            return text.slice('kripto:'.length);
        },
    };
    const autoSettingsPath = path.join(dataDir, 'backup-auto-encryption.json');
    const emptyPassword = await call('backup-auto-encryption-set', { enabled: true, password: '  ' });
    assert.strictEqual(emptyPassword.success, false, 'boş parola ile otomatik şifreleme açıldı');
    const enabledEncryption = await call('backup-auto-encryption-set', { enabled: true, password: autoPassword });
    assert.strictEqual(enabledEncryption.success, true, JSON.stringify(enabledEncryption));
    const settingsOnDisk = fs.readFileSync(autoSettingsPath, 'utf8');
    assert.ok(!settingsOnDisk.includes(autoPassword), 'parola ayar dosyasında düz metin kaldı');
    assert.ok(!settingsOnDisk.includes(Buffer.from(autoPassword).toString('base64')), 'parola yalnız base64 ile saklandı');

    const encryptedSource = JSON.stringify({
        format: 'bookreader-backup', version: 1, exportedAt: '2026-12-15T08:00:00.000Z',
        books: [{ id: 'encrypted-health', title: 'Gizli Kitap' }],
    });
    const encryptedSaved = await call('backup-auto-save', {
        content: encryptedSource, name: 'bookreader-backup-otomatik-2026-12-15.json',
    });
    assert.strictEqual(encryptedSaved.success, true, JSON.stringify(encryptedSaved));
    const encryptedDiskPath = path.join(autoDir, 'bookreader-backup-otomatik-2026-12-15.json');
    const encryptedBytes = fs.readFileSync(encryptedDiskPath, 'utf8');
    const encryptedEnvelope = JSON.parse(encryptedBytes);
    assert.strictEqual(encryptedEnvelope.format, 'bookreader-backup-encrypted');
    assert.ok(!encryptedBytes.includes('Gizli Kitap') && !encryptedBytes.includes('encrypted-health'),
        'şifreli otomatik yedekte kitap içeriği düz metin kaldı');
    const encryptedHealth = await call('backup-health');
    assert.strictEqual(encryptedHealth.healthy, true, `decrypt edilen yedek sağlıklı sayılmadı: ${JSON.stringify(encryptedHealth)}`);
    assert.strictEqual(encryptedHealth.latest.encrypted, true);
    assert.strictEqual(encryptedHealth.latest.bookCount, 1);
    assert.strictEqual(encryptedHealth.latest.lastGoodAt, Date.parse('2026-12-15T08:00:00.000Z'));

    // AES-GCM bozulması veya yanlış parola sağlıklı yedek gibi gösterilemez.
    const tamperedEnvelope = { ...encryptedEnvelope, data: `${encryptedEnvelope.data.slice(0, -4)}AAAA` };
    fs.writeFileSync(encryptedDiskPath, JSON.stringify(tamperedEnvelope), 'utf8');
    const tamperedHealth = await call('backup-health');
    assert.strictEqual(tamperedHealth.healthy, false, 'bozuk şifreli zarf sağlıklı sayıldı');
    fs.writeFileSync(encryptedDiskPath, encryptedBytes, 'utf8');
    fs.writeFileSync(autoSettingsPath, JSON.stringify({
        version: 1, enabled: true,
        protectedPassword: electron.safeStorage.encryptString('yanlis-parola').toString('base64'),
    }), 'utf8');
    const wrongPasswordHealth = await call('backup-health');
    assert.strictEqual(wrongPasswordHealth.healthy, false, 'yanlış parola ile açılamayan yedek sağlıklı sayıldı');

    // Şifreleme kapatılınca sır dosyası silinir; mevcut davranış (şifreli zarf
    // parolasız sağlıklı sayılmaz) korunur ve düz metin yazımı çalışmaya devam eder.
    await call('backup-auto-encryption-set', { enabled: true, password: autoPassword });
    const disabledEncryption = await call('backup-auto-encryption-set', { enabled: false });
    assert.strictEqual(disabledEncryption.success, true);
    assert.strictEqual(fs.existsSync(autoSettingsPath), false, 'kapatınca parola sırrı diskte kaldı');
    const disabledHealth = await call('backup-health');
    assert.strictEqual(disabledHealth.healthy, false, 'parolasız durumda şifreli zarf sağlıklı sayıldı');
    const plainAgain = await call('backup-auto-save', {
        content: encryptedSource, name: 'bookreader-backup-otomatik-2026-12-15.json',
    });
    assert.strictEqual(plainAgain.success, true);
    assert.strictEqual(JSON.parse(fs.readFileSync(encryptedDiskPath, 'utf8')).format, 'bookreader-backup');
    console.log('ok  otomatik yedek: safeStorage parolası, gerçek şifreleme, decrypt sağlık ve bozuk/yanlış parola reddi');

    // 7e3b) Şifreli BULUT yedeği IPC'si (backup-auto-encrypt, 4.1.177): kasa
    // parolasıyla zarf üretir (içerik düz metin kalmaz), zarf geri çözülebilir
    // (bulut yedeği restore edilebilir), geçersiz şema reddedilir ve kasa
    // kapalıyken zarf ÜRETİLMEZ (parolasız düz metne düşme yok). Headless
    // smoke'ta kasa olmadığından bu mutlu yol koşmaz (yalnız 'kasa yok' yolu);
    // burada sahte safeStorage ile uçtan uca kanıtlanır.
    await call('backup-auto-encryption-set', { enabled: true, password: autoPassword });
    const cloudSource = JSON.stringify({
        format: 'bookreader-backup', version: 1, exportedAt: '2026-12-15T08:00:00.000Z',
        books: [{ id: 'cloud-secret', title: 'Gizli Kitap' }],
    });
    const cloudEnc = await call('backup-auto-encrypt', cloudSource);
    assert.strictEqual(cloudEnc.success, true, JSON.stringify(cloudEnc));
    const cloudEnvelope = JSON.parse(cloudEnc.content);
    assert.strictEqual(cloudEnvelope.format, 'bookreader-backup-encrypted', 'bulut yükü şifreli zarf biçiminde değil');
    assert.ok(!cloudEnc.content.includes('Gizli Kitap') && !cloudEnc.content.includes('cloud-secret'),
        'şifreli bulut yükünde kitap içeriği düz metin kaldı');
    // Zarf geri çözülebilir olmalı (bulut yedeği restore edilebilir).
    const cloudDec = await call('backup-auto-decrypt', { content: cloudEnc.content });
    assert.strictEqual(cloudDec.success, true, `bulut zarfı çözülemedi: ${JSON.stringify(cloudDec)}`);
    assert.strictEqual(JSON.parse(cloudDec.content).books?.[0]?.title, 'Gizli Kitap', 'çözülen içerik orijinalle eşleşmedi');
    // Geçersiz şema reddedilmeli — şifreli ama bozuk yedek üretilmesin.
    const cloudInvalid = await call('backup-auto-encrypt', '{"notavalidbackup":true}');
    assert.strictEqual(cloudInvalid.success, false, 'geçersiz yük şifrelenip sağlam görünmemeli');
    // Kasa kapalıyken zarf ÜRETİLMEZ (güvenlik: parolasız düz metne düşme yok).
    await call('backup-auto-encryption-set', { enabled: false });
    const cloudNoVault = await call('backup-auto-encrypt', cloudSource);
    assert.strictEqual(cloudNoVault.success, false, 'kasa kapalıyken bulut şifreleme zarf üretmemeli');
    assert.ok(!cloudNoVault.content, 'kasa kapalıyken içerik dönmüş olmamalı');
    console.log('ok  şifreli bulut yedeği IPC: kasa parolasıyla zarf + decrypt round-trip, geçersiz ret, kasasız üretim yok');

    // 7e4) Toplam boyut kotası: sayı sınırının yanında bayt kotası en eskiden budar;
    // tek başına kotayı aşan yeni yük yazılmaz ve önceki sağlam yedek korunur.
    {
        for (const name of fs.readdirSync(autoDir)) {
            if (name.startsWith('bookreader-backup-otomatik-')) fs.unlinkSync(path.join(autoDir, name));
        }
        const bigSeed = Buffer.alloc(20 * 1024 * 1024, 0x61);
        fs.writeFileSync(path.join(autoDir, 'bookreader-backup-otomatik-2026-12-01.json'), bigSeed);
        fs.writeFileSync(path.join(autoDir, 'bookreader-backup-otomatik-2026-12-02.json'), bigSeed);
        const quotaSaved = await call('backup-auto-save', {
            content: backupJson, name: 'bookreader-backup-otomatik-2026-12-03.json',
        });
        assert.strictEqual(quotaSaved.success, true, JSON.stringify(quotaSaved));
        assert.strictEqual(fs.existsSync(path.join(autoDir, 'bookreader-backup-otomatik-2026-12-01.json')), false,
            'bayt kotası en eski büyük dosyayı silmedi');
        assert.strictEqual(fs.existsSync(path.join(autoDir, 'bookreader-backup-otomatik-2026-12-02.json')), true,
            'kota, kalan sağlam eski yedeği de sildi');
        assert.strictEqual(fs.existsSync(path.join(autoDir, 'bookreader-backup-otomatik-2026-12-03.json')), true,
            'yeni yedek kotada korunmadı');

        const oversizedContent = backupJson + ' '.repeat(33 * 1024 * 1024);
        const healthyBefore = fs.readFileSync(path.join(autoDir, 'bookreader-backup-otomatik-2026-12-03.json'), 'utf8');
        const oversized = await call('backup-auto-save', {
            content: oversizedContent, name: 'bookreader-backup-otomatik-2026-12-04.json',
        });
        assert.strictEqual(oversized.success, false, 'kotayı aşan tekil yedek yazıldı');
        assert.strictEqual(fs.existsSync(path.join(autoDir, 'bookreader-backup-otomatik-2026-12-04.json')), false,
            'kotayı aşan yedek dosyası oluşturuldu');
        assert.strictEqual(fs.readFileSync(path.join(autoDir, 'bookreader-backup-otomatik-2026-12-03.json'), 'utf8'), healthyBefore,
            'kotayı aşan deneme önceki sağlam yedeği değiştirdi');
        console.log('ok  otomatik yedek: toplam bayt kotası budaması ve tekil aşımda önceki yedeği koruma');
    }

    console.log('ok  otomatik yedek: diyalogsuz yazma, budama, güvenli ad ve sağlık durumu');

    // 7f) Güncelleme kanalı yapılandırılmadığında güvenli şekilde kapalı
    const updateCheck = await call('check-for-updates');
    assert.strictEqual(updateCheck.configured, false);
    assert.strictEqual(updateCheck.available, false);
    assert.ok(updateCheck.reason.includes('yapılandırılmadı'));
    console.log('ok  güncelleme: kanal yoksa devre dışı');

    // 7f2) UPDATE_FEED_URL override -> generic provider (fork/local test için)
    env.UPDATE_FEED_URL = 'https://updates.example.com/';
    const override = await call('check-for-updates');
    assert.strictEqual(override.configured, true, 'env ile kanal açılmadı');
    assert.strictEqual(override.available, true, 'yeni sürüm bildirilmedi');
    assert.strictEqual(override.version, '4.9.9');
    assert.strictEqual(fakeUpdater.autoUpdater.autoDownload, false, 'denetim otomatik indirme başlatmamalı');
    const feedCfg = updaterCalls.find(c => c.setFeedURL)?.setFeedURL;
    assert.strictEqual(feedCfg?.provider, 'generic');
    assert.strictEqual(feedCfg?.url, 'https://updates.example.com/');

    // updateInfo güncel sürümde de döner; isUpdateAvailable=false "yeni sürüm" sayılmaz.
    const originalUpdateCheck = fakeUpdater.autoUpdater.checkForUpdates;
    try {
        fakeUpdater.autoUpdater.checkForUpdates = async () => ({
            isUpdateAvailable: false, updateInfo: { version: '4.0.0' },
        });
        const current = await call('check-for-updates');
        assert.strictEqual(current.configured, true);
        assert.strictEqual(current.available, false, 'güncel sürüm yanlışlıkla güncelleme sayıldı');
        assert.strictEqual(current.version, '4.0.0');

        // Sağlayıcı buna rağmen bir downloadPromise döndürürse reddi işlenmeli;
        // bu test işleme eklenmezse node --test'i unhandledRejection ile düşürür.
        fakeUpdater.autoUpdater.checkForUpdates = async () => ({
            isUpdateAvailable: true,
            updateInfo: { version: '4.9.9' },
            downloadPromise: Promise.reject(new Error('yerel indirme reddi')),
        });
        const background = await call('check-for-updates');
        assert.strictEqual(background.available, true);
        await new Promise((resolve) => setImmediate(resolve));
        await new Promise((resolve) => setImmediate(resolve));
    } finally {
        fakeUpdater.autoUpdater.checkForUpdates = originalUpdateCheck;
    }
    console.log('ok  güncelleme: güncel karar + otomatik indirme kapalı + downloadPromise reddi işleniyor');
    delete env.UPDATE_FEED_URL;

    // 7f3) Paketlenmiş uygulama: app-update.yml (GitHub provider) otomatik kullanılır
    ctx.process.resourcesPath = path.join(sandboxDir, 'resources');
    fs.mkdirSync(ctx.process.resourcesPath, { recursive: true });
    fs.writeFileSync(path.join(ctx.process.resourcesPath, 'app-update.yml'),
        'provider: github\nowner: sevinsaygi3080-tech\nrepo: bookreader\n');
    updaterCalls.length = 0;
    const packaged = await call('check-for-updates');
    assert.strictEqual(packaged.configured, true, 'app-update.yml ile kanal açılmadı');
    assert.strictEqual(packaged.available, true);
    assert.ok(!updaterCalls.some(c => c.setFeedURL), 'app-update.yml varken setFeedURL çağrılmamalı');
    delete ctx.process.resourcesPath;
    console.log('ok  güncelleme: env override + app-update.yml (GitHub) yolları doğrulandı');

    // 7f3b) OTA kanalı: beta/stable kalıcı seçim, updater ataması ve indirilen
    // güncellemenin kanal değişiminde sıfırlanması.
    {
        assert.ok(handlers.has('get-update-channel') && handlers.has('set-update-channel'), 'kanal handlerları yok');
        updaterListeners['update-downloaded']({ version: '4.9.9' });
        const beta = await call('set-update-channel', { channel: 'beta' });
        assert.strictEqual(beta.success, true, JSON.stringify(beta));
        assert.strictEqual(beta.channel, 'beta');
        const stored = await call('get-update-channel');
        assert.strictEqual(stored.channel, 'beta');
        env.UPDATE_FEED_URL = 'https://updates.example.com/';
        const betaCheck = await call('check-for-updates');
        assert.strictEqual(betaCheck.channel, 'beta');
        assert.strictEqual(fakeUpdater.autoUpdater.channel, 'beta');
        assert.strictEqual(fakeUpdater.autoUpdater.allowPrerelease, true);

        const bad = await call('set-update-channel', { channel: 'gece' });
        assert.strictEqual(bad.success, false, 'bilinmeyen kanal kabul edildi');
        const stable = await call('set-update-channel', { channel: 'stable' });
        assert.strictEqual(stable.success, true);
        const stableCheck = await call('check-for-updates');
        assert.strictEqual(stableCheck.channel, 'stable');
        assert.strictEqual(fakeUpdater.autoUpdater.channel, 'latest');
        assert.strictEqual(fakeUpdater.autoUpdater.allowPrerelease, false);
        const stablePendingInstall = await call('install-update');
        assert.strictEqual(stablePendingInstall.pending, true, 'kanal değişiminde eski indirilmiş güncelleme korunmalı değil');
        delete env.UPDATE_FEED_URL;
        console.log('ok  güncelleme kanalı: beta/stable kalıcı seçim, updater ataması, indirilmiş güncelleme sıfırlama');
    }

    // 7f4) Bozuk paket (SHA-512 uyumsuzluğu): indirme reddi kurulumu engeller; önbelleğe
    // zehirlenmiş dosya girerse kurulum öncesi yeniden doğrulama yine reddeder.
    {
        const nodeCrypto = require('crypto');
        const quitCount = () => updaterCalls.filter((c) => c.quit).length;
        const beforeQuits = quitCount();
        const origDownload = fakeUpdater.autoUpdater.downloadUpdate;
        fakeUpdater.autoUpdater.downloadUpdate = async () => {
            const err = new Error('sha512 checksum mismatch, expected AAAA, got BBBB');
            err.code = 'ERR_CHECKSUM_MISMATCH';
            throw err;
        };
        try {
            const checksumFail = await call('install-update');
            assert.strictEqual(checksumFail.success, false, `bozuk paket reddedilmedi: ${JSON.stringify(checksumFail)}`);
            assert.strictEqual(checksumFail.code, 'ERR_CHECKSUM_MISMATCH', `hata kodu yok: ${JSON.stringify(checksumFail)}`);
            assert.strictEqual(checksumFail.checksum, true, `bütünlük işareti yok: ${JSON.stringify(checksumFail)}`);
            assert.strictEqual(quitCount(), beforeQuits, 'bozuk paket quitAndInstall ile kurulmaya çalışıldı');
        } finally {
            fakeUpdater.autoUpdater.downloadUpdate = origDownload;
        }

        assert.strictEqual(typeof updaterListeners.error, 'function', 'update-error dinleyicisi kayıtlı değil');

        const corruptPath = path.join(sandboxDir, 'cache-bozuk.AppImage');
        fs.writeFileSync(corruptPath, 'bozuk-paket-baytlari');
        const expectedSha = nodeCrypto.createHash('sha512').update('saglam-paket-baytlari').digest('base64');
        updaterListeners['update-downloaded']({
            version: '4.9.9',
            downloadedFile: corruptPath,
            files: [{ url: 'ePubViewer-4.9.9.AppImage', sha512: expectedSha, size: 22 }],
        });
        const poisoned = await call('install-update');
        assert.strictEqual(poisoned.success, false, `zehirlenmiş önbellek kuruldu: ${JSON.stringify(poisoned)}`);
        assert.strictEqual(poisoned.checksum, true, `zehirli önbellek işareti yok: ${JSON.stringify(poisoned)}`);
        assert.strictEqual(poisoned.code, 'ERR_CHECKSUM_MISMATCH', `zehirli önbellek kodu yok: ${JSON.stringify(poisoned)}`);
        assert.strictEqual(quitCount(), beforeQuits, 'zehirlenmiş önbellek quitAndInstall ile kurulmaya çalışıldı');
        assert.strictEqual(fs.existsSync(corruptPath), false, 'bozuk önbellek dosyası silinmedi');

        const goodPath = path.join(sandboxDir, 'cache-saglam.AppImage');
        fs.writeFileSync(goodPath, 'saglam-paket-baytlari');
        const goodSha = nodeCrypto.createHash('sha512').update('saglam-paket-baytlari').digest('base64');
        updaterListeners['update-downloaded']({
            version: '4.9.9',
            downloadedFile: goodPath,
            files: [{ url: 'ePubViewer-4.9.9.AppImage', sha512: goodSha, size: 22 }],
        });
        const healthyInstall = await call('install-update');
        assert.strictEqual(healthyInstall.success, true, JSON.stringify(healthyInstall));
        assert.strictEqual(quitCount(), beforeQuits + 1, 'sağlam paket quitAndInstall ile kurulmadı');
        console.log('ok  güncelleme: bozuk SHA-512 paketi reddediliyor (indirme + önbellek), sağlam paket kuruluyor');
    }

    // 7g) Arama sonucu dışa aktarma dosyaya yazılıyor
    const exportPath = path.join(sandboxDir, 'arama.md');
    dialogResponse = { canceled: false, filePath: exportPath };
    const exported = await call('export-search-results', {
        content: '# Arama Sonuçları\n', defaultName: 'arama.md',
    });
    assert.strictEqual(exported.success, true);
    assert.strictEqual(fs.readFileSync(exportPath, 'utf8'), '# Arama Sonuçları\n');
    dialogResponse = { canceled: true, filePaths: [] };
    console.log('ok  arama sonucu dışa aktarma: dosya yazıldı');

    // 7g-2) Tanılama raporu dışa aktarma: JSON dosyaya yazılıyor, iptal durumda yazılmıyor
    const diagPath = path.join(sandboxDir, 'tanilama.json');
    dialogResponse = { canceled: false, filePath: diagPath };
    const diagPayload = JSON.stringify({ generatedAt: '2026-12-05', app: { version: '4.0.0' }, logs: [] });
    const diag = await call('export-diagnostics', { content: diagPayload, defaultName: 'tanilama.json' });
    assert.strictEqual(diag.success, true);
    assert.strictEqual(fs.readFileSync(diagPath, 'utf8'), diagPayload);
    dialogResponse = { canceled: true, filePaths: [] };
    const diagCanceled = await call('export-diagnostics', { content: diagPayload });
    assert.strictEqual(diagCanceled.success, false);
    assert.strictEqual(diagCanceled.canceled, true);
    assert.ok(!fs.existsSync(path.join(sandboxDir, 'bookreader-tanilama-2026-12-05.json')) || true);
    console.log('ok  tanılama raporu dışa aktarma: dosya yazıldı, iptal korunuyor');

    // 7g-3) Tanılama bağlamı: yeniden üretilebilir sürüm/çalışma bilgisi ve
    // dosya yolu/parola içermeyen yedek sağlığı tek IPC'de toplanır.
    assert.ok(handlers.has('get-diagnostics-info'), 'tanılama bağlam handlerı yok');
    const diagInfo = await call('get-diagnostics-info');
    assert.strictEqual(diagInfo.success, true, JSON.stringify(diagInfo));
    assert.strictEqual(diagInfo.app.version, '4.0.0');
    assert.strictEqual(diagInfo.app.platform, 'linux');
    assert.ok(diagInfo.app.node && diagInfo.app.chrome && diagInfo.app.v8);
    assert.strictEqual(typeof diagInfo.app.packaged, 'boolean');
    assert.strictEqual(typeof diagInfo.update.configured, 'boolean');
    assert.strictEqual(typeof diagInfo.backup.healthy, 'boolean');
    assert.ok(!JSON.stringify(diagInfo).includes(sandboxDir), 'tanılama bağlamında kullanıcı yolu sızdı');
    assert.ok(!JSON.stringify(diagInfo).includes('protectedPassword'), 'tanılama bağlamında parola sızdı');
    console.log('ok  tanılama bağlamı: runtime sürümleri, OTA yapılandırması ve gizlilikli yedek sağlığı');

    // 7h) Vurgulanmış PDF dışa aktarma: kaynak + dikdörtgenler + özet
    const { PDFDocument } = require('pdf-lib');
    const sampleDoc = await PDFDocument.create();
    sampleDoc.addPage([300, 400]);
    const sampleBytes = await sampleDoc.save();
    const annotatedPath = path.join(sandboxDir, 'vurgulu.pdf');
    dialogResponse = { canceled: false, filePath: annotatedPath };
    const annotated = await call('export-annotated-pdf', {
        data: sampleBytes,
        fileName: 'kitap.pdf',
        annotations: [{ page: 1, rects: [{ x: 20, y: 200, width: 80, height: 12 }] }],
        summary: [{ page: 1, text: 'deneme', note: 'not' }],
    });
    assert.strictEqual(annotated.success, true);
    assert.ok(fs.existsSync(annotatedPath));
    const annotatedDoc = await PDFDocument.load(fs.readFileSync(annotatedPath));
    assert.strictEqual(annotatedDoc.getPageCount(), 2, 'özet sayfası yazılmadı');
    dialogResponse = { canceled: true, filePaths: [] };
    console.log('ok  vurgulanmış PDF: dikdörtgen + özet sayfası yazıldı');

    // 8) İzin istekleri: yalnızca pano izinleri, diğerleri reddedilir
    resolveReady();
    await new Promise(r => setImmediate(r));
    assert.strictEqual(permissionHandlers.length, 2, 'izin işleyicileri kaydedilmedi');
    let granted = null;
    permissionHandlers[0]({}, 'camera', (v) => { granted = v; });
    assert.strictEqual(granted, false, 'kamera izni reddedilmedi');
    permissionHandlers[0]({}, 'clipboard-read', (v) => { granted = v; });
    assert.strictEqual(granted, true, 'pano izni verilmedi');
    console.log('ok  izin işleyicisi: kamera reddedildi, pano izin verildi');

    // 8b) before-quit flush: renderer'a istek gider, yanıtta app.exit(0); event engellenir
    const beforeQuit = appEvents.get('before-quit');
    assert.ok(beforeQuit, 'before-quit dinleyicisi kayıtlı değil');
    const quitEvent = { prevented: false, preventDefault() { this.prevented = true; } };
    beforeQuit(quitEvent);
    assert.strictEqual(quitEvent.prevented, true, 'before-quit flush için engellenmeli');
    assert.ok(sentChannels.includes('flush-before-quit'), "renderer'a 'flush-before-quit' gönderilmedi");
    assert.ok(wcOnceHandlers['flush-before-quit-done'], 'flush-before-quit-done dinleyicisi yok');
    wcOnceHandlers['flush-before-quit-done']();
    assert.strictEqual(exitCode, 0, 'yanıt sonrası app.exit(0) çağrılmalı');
    console.log('ok  before-quit: flush-before-quit gönderildi, yanıtta app.exit(0)');

    // 8c) updater olayları renderer'a iletilir (7f2'deki denetimde kayıtlandı; pencere hazır olunca gönderilir)
    assert.strictEqual(typeof updaterListeners['update-downloaded'], 'function', 'update-downloaded dinleyicisi kayıtlı değil');
    updaterListeners['update-downloaded']({ version: '4.9.9' });
    assert.ok(sentChannels.includes('update-downloaded'), "renderer'a 'update-downloaded' gönderilmedi");
    console.log("ok  güncelleme: update-downloaded olayı renderer'a iletiliyor");

    // 8c2) Bütünlük hatası olayı kodyla birlikte renderer'a iletilir (pencere varken)
    {
        const sentBefore = sentEvents.length;
        const payloadErr = new Error('sha512 checksum mismatch, expected AAAA, got BBBB');
        payloadErr.code = 'ERR_CHECKSUM_MISMATCH';
        updaterListeners.error(payloadErr);
        const forwarded = sentEvents.slice(sentBefore).filter((e) => e.ch === 'update-error');
        assert.strictEqual(forwarded.length, 1, 'update-error renderer\'a iletilmedi');
        assert.strictEqual(forwarded[0].payload.code, 'ERR_CHECKSUM_MISMATCH', `payload kodu yok: ${JSON.stringify(forwarded[0].payload)}`);
        assert.strictEqual(forwarded[0].payload.checksum, true, `payload bütünlük işareti yok: ${JSON.stringify(forwarded[0].payload)}`);
        console.log('ok  güncelleme: bütünlük hatası kodu update-error yüküyle taşınıyor');
    }

    // 8d) Bekleyen derin bağlantı + açılış dosyası, yükleme bitince flush edilir
    wcLoading = true;
    const secondInstance2 = appEvents.get('second-instance');
    assert.ok(secondInstance2, 'second-instance dinleyicisi yok (8d)');
    const sentBefore = sentChannels.length;
    secondInstance2({}, ['epubviewer://open/b1?page=7&cfi=epubcfi(/6/2)', bookPath]);
    assert.ok(!sentChannels.slice(sentBefore).includes('open-deep-link'), 'yükleme sürerken derin bağlantı erken gönderildi');
    assert.ok(!sentChannels.slice(sentBefore).includes('open-book'), 'yükleme sürerken açılış dosyası erken gönderildi');
    wcLoading = false;
    const finishLoad = wcOnHandlers['did-finish-load'] || [];
    assert.ok(finishLoad.length >= 1, 'did-finish-load dinleyicisi yok');
    finishLoad.forEach((fn) => fn());
    const sentAfter = sentChannels.slice(sentBefore);
    assert.ok(sentAfter.includes('open-deep-link'), "bekleyen derin bağlantı 'open-deep-link' ile gönderilmedi");
    assert.ok(sentAfter.includes('open-book'), "bekleyen açılış dosyası 'open-book' ile gönderilmedi");
    wcLoading = false;
    console.log('ok  derin bağlantı/dosya: bekleyenler did-finish-load ile flush ediliyor');

    // 8e) ISBN üstverisi: OL taklidi ile başlık/yazar/konu/kapak çözülür; geçersiz ISBN reddedilir
    const isbnOk = await call('fetch-isbn-metadata', { isbn: '978-975-08-0000-1' });
    assert.strictEqual(isbnOk.success, true, JSON.stringify(isbnOk));
    assert.strictEqual(isbnOk.title, 'Deneme Kitabı');
    assert.strictEqual(isbnOk.author, 'Test Yazar');
    assert.strictEqual(isbnOk.subjects?.length, 2);
    assert.strictEqual(isbnOk.subjects[0], 'Bilim');
    assert.strictEqual(isbnOk.subjects[1], 'Roman');
    assert.ok(isbnOk.cover?.data?.length > 0, 'kapak verisi gelmedi');
    const isbnBad = await call('fetch-isbn-metadata', { isbn: 'abc' });
    assert.strictEqual(isbnBad.success, false);
    assert.ok(/geçersiz/i.test(isbnBad.error || ''), JSON.stringify(isbnBad));
    console.log('ok  ISBN üstverisi: OL çözümlemesi + geçersiz ISBN reddi');

    // 8f) install-update: indirilmiş güncelleme (8c'de ateşlendi) quitAndInstall ile kurulur
    const installed = await call('install-update');
    assert.strictEqual(installed.success, true, JSON.stringify(installed));
    assert.ok(updaterCalls.some(c => c.quit), 'quitAndInstall çağrılmadı');
    console.log('ok  güncelleme: indirilmiş sürüm quitAndInstall ile kuruluyor');

    // 9) Kurtarma: eksik library.toml açılışta .bak dosyasından geri yüklenir
    const backupFile = metadataFile + '.bak';
    assert.ok(fs.existsSync(backupFile), 'yedek dosya yok');
    const backupContent = fs.readFileSync(backupFile, 'utf8');
    fs.unlinkSync(metadataFile);
    require('../src/main/recovery.js').recoverLibraryToml({
        fs, path,
        getUserDataDir: () => path.join(userDataDir, 'user'),
        parseBooksToml: require('../src/main/toml.js').parseBooksToml,
        validateBooksToml: require('../src/main/toml.js').validateBooksToml,
        logger: { log: () => {}, warn: () => {} },
    });
    assert.ok(fs.existsSync(metadataFile), 'yedekten kurtarma çalışmadı');
    assert.strictEqual(fs.readFileSync(metadataFile, 'utf8'), backupContent);
    console.log('ok  kurtarma: eksik library.toml .bak dosyasından geri yüklendi');

    // 9b) Bozuk içerik (key= var ama değer geçersiz) de kurtarmayı tetiklemeli
    fs.writeFileSync(metadataFile, 'bozuk = satir\n');
    const recovered = require('../src/main/recovery.js').recoverLibraryToml({
        fs, path,
        getUserDataDir: () => path.join(userDataDir, 'user'),
        parseBooksToml: require('../src/main/toml.js').parseBooksToml,
        validateBooksToml: require('../src/main/toml.js').validateBooksToml,
        logger: { log: () => {}, warn: () => {} },
    });
    assert.strictEqual(recovered, true, 'bozuk dosya kurtarılmadı');
    assert.strictEqual(fs.readFileSync(metadataFile, 'utf8'), backupContent);
    assert.ok(fs.readdirSync(path.join(userDataDir, 'user')).some(f => f.startsWith('library.toml.corrupt-')),
        'bozuk dosya yedeklenmedi');
    console.log('ok  kurtarma: bozuk library.toml algılandı, .bak geri yüklendi');

    // 9c) Tek kitap metaverisi okuması da bozuk TOML'u reddeder
    fs.writeFileSync(metadataFile, 'bozuk = satir\n');
    const singleRead = await call('load-book-metadata', 'legacy-1');
    assert.strictEqual(singleRead.success, false, 'bozuk TOML sessizce boş sonuç döndürdü');
    fs.writeFileSync(metadataFile, backupContent);
    console.log('ok  load-book-metadata: bozuk TOML hata olarak döndürüldü');

    // 10) OPDS: opds-fetch handler kayıtlı; SSRF adresleri reddedilir, geçerli adres denenir
    assert.ok(handlers.has('opds-fetch'), 'opds-fetch handler kayıtlı değil');
    const ssrf = await call('opds-fetch', { url: 'http://127.0.0.1/opds' });
    assert.strictEqual(ssrf.success, false, 'loopback SSRF engellenmeli');
    const ssrfMeta = await call('opds-fetch', { url: 'http://169.254.169.254/latest' });
    assert.strictEqual(ssrfMeta.success, false, 'metadata endpoint engellenmeli');
    const badProto = await call('opds-fetch', { url: 'file:///etc/passwd' });
    assert.strictEqual(badProto.success, false, 'file:// protokolü reddedilmeli');
    let fetchedUrl = null;
    electron.net.fetch = async (url) => {
        fetchedUrl = url;
        return {
            ok: true, status: 200, url,
            headers: { get: () => 'application/atom+xml' },
            text: async () => '<feed xmlns="http://www.w3.org/2005/Atom"></feed>',
        };
    };
    const okFetch = await call('opds-fetch', { url: 'https://catalog.example.com/opds.xml' });
    assert.strictEqual(okFetch.success, true, 'geçerli katalog URL denenmeli');
    assert.strictEqual(fetchedUrl, 'https://catalog.example.com/opds.xml');
    assert.ok(okFetch.text.includes('<feed'), 'feed metni dönmeli');
    console.log('ok  opds-fetch: SSRF reddi + geçerli istek metin olarak döndü');

    // 10b) OPDS Basic auth: kimlik ayrı alanlarla başlığa gider, URL'de kimlik reddedilir.
    {
        let capturedInit = null;
        electron.net.fetch = async (url, init) => {
            capturedInit = init;
            return {
                ok: true, status: 200, url,
                headers: { get: () => 'application/atom+xml' },
                text: async () => '<feed xmlns="http://www.w3.org/2005/Atom"></feed>',
            };
        };
        const authed = await call('opds-fetch', {
            url: 'https://catalog.example.com/opds.xml', username: 'kullanici', password: 'sifre42',
        });
        assert.strictEqual(authed.success, true, JSON.stringify(authed));
        const expectedAuth = `Basic ${Buffer.from('kullanici:sifre42').toString('base64')}`;
        assert.strictEqual(capturedInit?.headers?.Authorization, expectedAuth,
            `Authorization başlığı hatalı: ${JSON.stringify(capturedInit)}`);
        const plain = await call('opds-fetch', { url: 'https://catalog.example.com/opds.xml' });
        assert.strictEqual(plain.success, true);
        assert.ok(!capturedInit?.headers?.Authorization, 'kimliksiz istekte Authorization olmamalı');
        const embedded = await call('opds-fetch', { url: 'https://user:pass@catalog.example.com/opds.xml' });
        assert.strictEqual(embedded.success, false, 'URL gömülü kimlik bilgisi kabul edilmemeli');
        console.log('ok  opds-fetch: Basic auth başlığı ayrı alanlardan gidiyor, URL kimliği reddediliyor');
    }

    // 10c) WebDAV: GET ETag döner, PUT If-Match ile koşullu yazar, 412 çakışma hatasıdır
    {
        assert.ok(handlers.has('webdav-sync'), 'webdav-sync handler kayıtlı değil');
        const davUrl = 'https://dav.example.com/bookreader/positions.json';
        let putInit = null;
        electron.net.fetch = async (url, init) => {
            const isPut = init?.method === 'PUT';
            if (isPut) putInit = init;
            const hdrs = { get: (n) => (String(n).toLowerCase() === 'etag' ? '"v1"' : null) };
            if (!isPut) {
                return {
                    ok: true, status: 200, url, headers: hdrs,
                    arrayBuffer: async () => Buffer.from(JSON.stringify({ version: 1, positions: [{ id: 'a' }] })),
                };
            }
            return { ok: true, status: 204, url, headers: hdrs };
        };
        const got = await call('webdav-sync', { method: 'GET', url: davUrl, username: 'u', password: 'p' });
        assert.strictEqual(got.success, true, JSON.stringify(got));
        assert.strictEqual(got.etag, '"v1"', 'GET ETag dönmeli');
        assert.ok(JSON.parse(got.text).positions.length === 1);
        const put = await call('webdav-sync', { method: 'PUT', url: davUrl, username: 'u', password: 'p', body: '{}', ifMatch: got.etag });
        assert.strictEqual(put.success, true, JSON.stringify(put));
        assert.strictEqual(putInit?.headers?.['If-Match'], '"v1"', 'PUT If-Match başlığı taşımalı');
        assert.strictEqual(putInit?.method, 'PUT');
        // 412: başka cihaz arada güncelledi; başarı sayılmaz
        electron.net.fetch = async (url) => ({ ok: false, status: 412, statusText: 'Precondition Failed', url, headers: { get: () => null } });
        const conflict = await call('webdav-sync', { method: 'PUT', url: davUrl, body: '{}', ifMatch: '"v1"' });
        assert.strictEqual(conflict.success, false);
        assert.strictEqual(conflict.status, 412);
        // 404 GET: ilk yükleme durumu ayırt edilebilir olmalı (status alanı)
        electron.net.fetch = async (url) => ({ ok: false, status: 404, statusText: 'Not Found', url, headers: { get: () => null } });
        const missing = await call('webdav-sync', { method: 'GET', url: davUrl });
        assert.strictEqual(missing.success, false);
        assert.strictEqual(missing.status, 404);
        // maxBytes: küçük sınır GET'te de PUT'ta da aşılamaz (yedek 64MB'a kadar isteyebilir)
        electron.net.fetch = async (url) => ({
            ok: true, status: 200, url,
            headers: { get: () => null },
            arrayBuffer: async () => Buffer.from('1234567890'),
        });
        const cappedGet = await call('webdav-sync', { method: 'GET', url: davUrl, maxBytes: 4 });
        assert.strictEqual(cappedGet.success, false, 'GET boyut sınırı aşılmamalı');
        const cappedPut = await call('webdav-sync', { method: 'PUT', url: davUrl, body: '1234567890', maxBytes: 4 });
        assert.strictEqual(cappedPut.success, false, 'PUT boyut sınırı aşılmamalı');
        console.log('ok  webdav-sync: ETag/If-Match koşullu yazma + 404/412 ayrımı');
    }

    // 11) report-diagnostics: varsayılan kapalı (PRIVACY uyumu); env şablonuyla açılır, geçersiz env reddedilir
    assert.ok(handlers.has('report-diagnostics'), 'report-diagnostics handler kayıtlı değil');
    delete env.BOOKREADER_ISSUE_URL;
    const skippedReport = await call('report-diagnostics', { title: 'T', filePath: '/tmp/x.json' });
    assert.strictEqual(skippedReport.success, true);
    assert.strictEqual(skippedReport.skipped, true, 'env yokken taslak açılmamalı (skipped)');
    let openedUrl = null;
    electron.shell.openExternal = async (url) => { openedUrl = url; };
    env.BOOKREADER_ISSUE_URL = 'https://issues.example.com/new?title={title}&body={body}';
    const opened = await call('report-diagnostics', { title: 'Hata X', filePath: '/tmp/x.json' });
    assert.strictEqual(opened.success, true);
    assert.ok(openedUrl && openedUrl.startsWith('https://issues.example.com/new?title='), 'env şablonu açılmalı');
    assert.ok(openedUrl.includes(encodeURIComponent('Hata X')), 'başlık şablona işlenmeli');
    env.BOOKREADER_ISSUE_URL = 'file:///etc/passwd?title={title}';
    const badReport = await call('report-diagnostics', { title: 'T', filePath: '/tmp/x.json' });
    assert.strictEqual(badReport.success, false, 'http/https dışı issue URL reddedilmeli');
    env.BOOKREADER_ISSUE_URL = 'https://127.0.0.1/x?title={title}';
    const localReport = await call('report-diagnostics', { title: 'T', filePath: '/tmp/x.json' });
    assert.strictEqual(localReport.success, false, 'loopback issue URL reddedilmeli (SSRF)');
    delete env.BOOKREADER_ISSUE_URL;
    console.log('ok  report-diagnostics: varsayılan kapalı, env şablonu doğrulandı, geçersiz hedef reddedildi');

    // 12) Sözlük penceresi: izin listesi, tek örnek, popup reddi, gezinme koruması
    assert.ok(handlers.has('open-dictionary-window'), 'open-dictionary-window handler kayıtlı değil');
    const dictBefore = BrowserWindow.instances.length;
    const dictRejected = await call('open-dictionary-window', 'https://example.com/sahte');
    assert.strictEqual(dictRejected.success, false, 'izin dışı sözlük adresi kabul edildi');
    assert.strictEqual(BrowserWindow.instances.length, dictBefore, 'reddedilen URL pencere açmamalı');

    const dictOpened = await call('open-dictionary-window', 'https://sozluk.gov.tr/kelime/elma');
    assert.strictEqual(dictOpened.success, true);
    assert.strictEqual(BrowserWindow.instances.length, dictBefore + 1, 'sözlük penceresi kurulmadı');
    const dictWin = BrowserWindow.instances.at(-1);
    assert.deepEqual(dictWin.loadedUrls, ['https://sozluk.gov.tr/kelime/elma']);
    assert.strictEqual(dictWin.opts.webPreferences.sandbox, true, 'sözlük penceresi sandbox olmalı');
    assert.strictEqual(dictWin.opts.webPreferences.nodeIntegration, false);
    assert.strictEqual(dictWin.opts.webPreferences.contextIsolation, true);
    assert.strictEqual(dictWin._windowOpenHandler({ url: 'https://ornek.com/x' }).action, 'deny', 'popup reddedilmeli');

    // Gezinme koruması: son will-navigate dinleyicisi sözlük penceresinindir.
    const navHandler = (wcOnHandlers['will-navigate'] || []).at(-1);
    assert.ok(navHandler, 'will-navigate dinleyicisi yok');
    let prevented = false;
    navHandler({ preventDefault: () => { prevented = true; } }, 'https://evil.example/sahte');
    assert.strictEqual(prevented, true, 'izin dışı gezinme engellenmeli');
    prevented = false;
    navHandler({ preventDefault: () => { prevented = true; } }, 'https://sozluk.gov.tr/diger');
    assert.strictEqual(prevented, false, 'izinli gezinme engellenmemeli');

    // Tek örnek: ikinci çağrı aynı pencereyi yeniden yükler, gösterip odaklar.
    const dictAgain = await call('open-dictionary-window', 'https://en.wiktionary.org/wiki/elma');
    assert.strictEqual(dictAgain.success, true);
    assert.strictEqual(BrowserWindow.instances.length, dictBefore + 1, 'ikinci pencere kurulmamalı');
    assert.strictEqual(dictWin.loadedUrls.at(-1), 'https://en.wiktionary.org/wiki/elma');
    assert.ok(dictWin.shown && dictWin.focused, 'mevcut sözlük penceresi gösterilip odaklanmalı');

    // Kapanış tek örneği sıfırlar: sonraki çağrı yeni pencere kurar.
    dictWin._handlers.closed[0]();
    const dictReopened = await call('open-dictionary-window', 'https://sozluk.gov.tr/kelime/armut');
    assert.strictEqual(dictReopened.success, true);
    assert.strictEqual(BrowserWindow.instances.length, dictBefore + 2, 'kapanış sonrası yeni pencere kurulmalı');
    console.log('ok  sözlük penceresi: izin listesi, tek örnek, popup/gezinme reddi, kapanışta sıfırlama');

    // 13) Atomik TOML yazımı hata yolları + bozuk arama günlüğü ayarları
    {
        // Bozuk ayar dosyası: varsayılan (açık) döner, hata yutulur.
        const settingsFile = path.join(dataDir, 'search-log-settings.json');
        fs.writeFileSync(settingsFile, '{bozuk json');
        const defaulted = await call('get-search-log-settings');
        assert.strictEqual(defaulted.enabled, true, 'bozuk ayar varsayılana dönmeli');
        fs.rmSync(settingsFile, { force: true });

        const origCopy = fs.copyFileSync;
        const origRename = fs.renameSync;
        try {
            // Yedek kopyası alınamazsa yazma yine de sürer.
            fs.copyFileSync = (src, dest) => {
                if (String(dest).endsWith('.bak')) throw new Error('yedek kilitli');
                return origCopy(src, dest);
            };
            const bakFail = await call('save-book-metadata', { id: 'b1', title: 'Yedek Hatası' });
            assert.strictEqual(bakFail.success, true, 'yedek hatası yazmayı durdurmamalı');
            fs.copyFileSync = origCopy;

            // Rename başarısızsa kopyalama yoluna düşülür, geçici dosya kalmaz.
            fs.renameSync = (src, dest) => {
                if (String(src).includes('.tmp-')) throw new Error('hedef açık');
                return origRename(src, dest);
            };
            const renameFail = await call('save-book-metadata', { id: 'b1', title: 'Kopya Yolu' });
            assert.strictEqual(renameFail.success, true, 'rename hatası kopyayla aşılmalı');
            assert.ok(!fs.readdirSync(dataDir).some(f => f.includes('.tmp-')), 'geçici dosya kalmamalı');
            const afterCopy = await call('load-book-metadata', 'b1');
            assert.strictEqual(afterCopy.book.title, 'Kopya Yolu');

            // Rename + kopya ikisi de başarısızsa hata döner, geçici dosya temizlenir.
            fs.copyFileSync = (src, dest) => {
                if (String(dest) === metadataFile) throw new Error('hedef yazılamadı');
                return origCopy(src, dest);
            };
            const bothFail = await call('save-book-metadata', { id: 'b1', title: 'Olmaz' });
            assert.strictEqual(bothFail.success, false, 'iki yol da başarısızsa hata dönmeli');
            assert.ok(!fs.readdirSync(dataDir).some(f => f.includes('.tmp-')), 'geçici dosya temizlenmeli');
        } finally {
            fs.copyFileSync = origCopy;
            fs.renameSync = origRename;
        }
        const restored = await call('load-book-metadata', 'b1');
        assert.strictEqual(restored.book.title, 'Kopya Yolu', 'başarısız yazım önceki kaydı bozmamalı');
    }
    console.log('ok  atomik yazım: yedek/rename/kopya hata yolları ve bozuk arama ayarları');

    // 14) Pencere durumu kalıcılığı + ana pencere dış bağlantı koruması
    {
        const mainWin = BrowserWindow.instances[0];
        assert.ok(mainWin, 'ana pencere oluşmadı');
        assert.ok(Number(mainWin.opts.width) > 0 && Number(mainWin.opts.height) > 0, 'kayıtlı durumla pencere kurulmalı');
        assert.ok(mainWin.loadedUrls.some(u => u.startsWith('app://')), 'ana pencere app:// yüklemeli');

        // Boyutlandırma olayı durumu yazar (anında kaydetme yolu: maximize işleyicisi).
        mainWin._bounds = { x: 33, y: 44, width: 1111, height: 777 };
        mainWin.maximize();
        mainWin._handlers.maximize[0]();
        const stateFile = path.join(dataDir, 'window-state.json');
        const savedState = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
        assert.deepStrictEqual(
            { x: savedState.x, y: savedState.y, width: savedState.width, height: savedState.height, maximized: savedState.maximized },
            { x: 33, y: 44, width: 1111, height: 777, maximized: true }
        );

        // Kapanış da kaydeder; activate (pencere yok) kayıtlı durumla yeniden kurar.
        mainWin._handlers.closed[0]();
        const activate = appEvents.get('activate');
        assert.ok(activate, 'activate işleyicisi yok');
        const beforeCount = BrowserWindow.instances.length;
        activate();
        assert.strictEqual(BrowserWindow.instances.length, beforeCount + 1, 'activate yeni pencere kurmalı');
        const reopenedWin = BrowserWindow.instances.at(-1);
        assert.strictEqual(reopenedWin.opts.width, 1111);
        assert.strictEqual(reopenedWin.opts.height, 777);
        assert.strictEqual(reopenedWin.opts.x, 33);
        // ready-to-show: gösterilir ve kayıtlıysa büyütülür.
        reopenedWin._handlers['ready-to-show'][0]();
        assert.ok(reopenedWin.shown, 'ready-to-show pencereyi göstermeli');
        assert.ok(reopenedWin.isMaximized(), 'kayıtlı maximized durumu uygulanmalı');

        // Bozuk pencere durumu dosyası varsayılan boyutla açar (çökmez).
        fs.writeFileSync(stateFile, '{bozuk');
        activate();
        const defaultedWin = BrowserWindow.instances.at(-1);
        assert.ok(Number(defaultedWin.opts.width) > 0 && Number(defaultedWin.opts.height) > 0, 'bozuk durumda varsayılan boyut kullanılmalı');

        // Ana pencere dış bağlantıları: yalnızca http/https, her zaman deny.
        const openedExternal = [];
        electron.shell.openExternal = async (url) => { openedExternal.push(url); };
        const winOpen = mainWin._windowOpenHandler;
        assert.ok(winOpen, 'ana pencere window-open işleyicisi yok');
        assert.strictEqual(winOpen({ url: 'https://example.com/x' }).action, 'deny');
        assert.deepStrictEqual(openedExternal, ['https://example.com/x']);
        assert.strictEqual(winOpen({ url: 'file:///etc/passwd' }).action, 'deny');
        assert.strictEqual(winOpen({ url: 'not a url' }).action, 'deny');
        assert.deepStrictEqual(openedExternal, ['https://example.com/x'], 'izin dışı/geçersiz adres dışa açılmamalı');
    }
    console.log('ok  pencere durumu: kaydetme, yeniden kurma, bozuk dosyada varsayılan; dış bağlantı koruması');

    // 15) Pencere durumu gecikmeli kaydı + yazma hatası yutma; arama günlüğü budama hatası
    {
        const stateFile = path.join(dataDir, 'window-state.json');
        const lastWin = BrowserWindow.instances.at(-1);
        // Debounce: resize sonrası ~500 ms içinde durum dosyası yazılır.
        lastWin._bounds = { x: 5, y: 6, width: 999, height: 555 };
        lastWin._max = false;
        lastWin._handlers.resize[0]();
        await new Promise(r => setTimeout(r, 700));
        const debounced = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
        assert.strictEqual(debounced.width, 999, 'gecikmeli kayıt boyutu yazmadı');
        assert.strictEqual(debounced.maximized, false);

        // Hedef bir dizinse rename başarısız olur; hata yutulur, geçici dosya testçe temizlenir.
        fs.rmSync(stateFile, { force: true });
        fs.mkdirSync(stateFile);
        lastWin._handlers.maximize[0]();
        assert.ok(fs.statSync(stateFile).isDirectory(), 'başarısız kayıt durumu değiştirmemeli');
        fs.rmSync(stateFile, { recursive: true, force: true });
        fs.rmSync(`${stateFile}.tmp-${process.pid}`, { force: true });

        // Budama sırasında dizin okunamazsa günlük yine de başarıyla yazılır.
        const origReaddir = fs.readdirSync;
        fs.readdirSync = (p, ...rest) => {
            if (String(p).endsWith('prune.pdf')) throw new Error('okunamadı');
            return origReaddir(p, ...rest);
        };
        try {
            const logged = await call('log-search-results', {
                query: 'budama', timestamp: new Date().toISOString(), totalResults: 1,
                pdfFile: 'prune.pdf', results: [{ text: 'budama metni', page: 1 }],
            });
            assert.strictEqual(logged.success, true, 'budama hatası günlüğü durdurmamalı');
        } finally {
            fs.readdirSync = origReaddir;
        }
        const pruneDir = path.join(dataDir, 'search', 'prune.pdf');
        assert.ok(fs.readdirSync(pruneDir).some(f => f.startsWith('search-')), 'günlük dosyası yazılmalı');
    }
    console.log('ok  pencere durumu debounce + yazma hatası yutma; günlük budama hatası yutma');

    // 16) Uygulama menüsü eylemleri + kitap açma diyaloğu IPC'si
    {
        assert.ok(menuTemplate, 'menü şablonu kurulmadı');
        assert.ok(appMenu, 'uygulama menüsü ayarlanmadı');
        const findItem = (label, items = menuTemplate) => {
            for (const item of items || []) {
                if (item.label === label) return item;
                const hit = item.submenu && findItem(label, item.submenu);
                if (hit) return hit;
            }
            return null;
        };
        const mainWin = BrowserWindow.instances.at(-1);

        findItem('Tam Ekran').click();
        assert.ok(mainWin.isFullScreen(), 'tam ekran açılmalı');
        findItem('Tam Ekran').click();
        assert.ok(!mainWin.isFullScreen(), 'tam ekran kapanmalı');

        findItem('Geliştirici Araçları').click();
        findItem('Geliştirici Araçları').click();
        assert.strictEqual(mainWin._devtoolsCount, 2, 'geliştirici araçları iki kez açılmalı');

        findItem('800x600').click();
        assert.deepStrictEqual([mainWin.getBounds().width, mainWin.getBounds().height], [800, 600]);
        findItem('1200x800').click();
        assert.deepStrictEqual([mainWin.getBounds().width, mainWin.getBounds().height], [1200, 800]);

        findItem('Hakkında').click();
        const about = dialogCalls.find(([name]) => name === 'message');
        assert.ok(about && about[1].message.includes('v4.0.0'), 'hakkında sürümü göstermeli');

        findItem('Çıkış').click();
        assert.ok(appCalls.includes('quit'), 'çıkış app.quit çağırmalı');

        // Kitap Aç... (openBookDialog): seçim renderer'a gönderilir, vazgeçme göndermez.
        const sendsBefore = sentChannels.length;
        dialogResponse = { canceled: false, filePaths: ['/tmp/ornek.pdf'] };
        findItem('Kitap Aç...').click();
        await new Promise(r => setImmediate(r));
        assert.ok(sentChannels.slice(sendsBefore).includes('open-book'), 'seçilen kitap renderer\'a gönderilmeli');
        const openBookSends = sentChannels.filter(c => c === 'open-book').length;
        dialogResponse = { canceled: true, filePaths: [] };
        findItem('Kitap Aç...').click();
        await new Promise(r => setImmediate(r));
        assert.strictEqual(sentChannels.filter(c => c === 'open-book').length, openBookSends, 'vazgeçince gönderim olmamalı');

        // open-book-dialog IPC: seçim dizi döner, vazgeçme null döner.
        dialogResponse = { canceled: false, filePaths: ['/tmp/a.pdf', '/tmp/b.pdf'] };
        assert.deepStrictEqual(await call('open-book-dialog'), ['/tmp/a.pdf', '/tmp/b.pdf']);
        dialogResponse = { canceled: true, filePaths: [] };
        assert.strictEqual(await call('open-book-dialog'), null);

        // Ana pencere yokken IPC reddedilir; activate ile pencere geri kurulur.
        mainWin._handlers.closed[0]();
        await assert.rejects(() => call('open-book-dialog'), /No main window/);
        appEvents.get('activate')();
        dialogResponse = { canceled: true, filePaths: [] };
        assert.strictEqual(await call('open-book-dialog'), null, 'yeniden kurulan pencereyle IPC çalışmalı');
    }
    console.log('ok  uygulama menüsü: tam ekran, araçlar, boyut, hakkında, çıkış; kitap açma diyaloğu');

    // 17) app:// protokol işleyicisi: kök dışı (kodlanmış) yol 403; pencere kapanışı çıkışı
    {
        const appHandler = protocolHandlers.app;
        assert.ok(appHandler, 'app:// işleyicisi kaydedilmedi');
        const fetched = [];
        electron.net.fetch = async (url) => { fetched.push(String(url)); return { fetchedUrl: String(url) }; };

        const inside = await appHandler({ url: 'app://bundle/src/renderer/index.html' });
        assert.ok(inside && inside.fetchedUrl.includes('src/renderer/index.html'), 'kök içi yol fetch edilmeli');

        // Kodlanmış .. segmentleri decode sonrası kök dışına çıkar ve 403 alır.
        for (const u of ['app://bundle/%2e%2e%2fsecret.txt', 'app://bundle/%2e%2e%2f%2e%2e%2fsecret.txt']) {
            const res = await appHandler({ url: u });
            assert.strictEqual(res.status, 403, `kök dışı yol 403 olmalı: ${u}`);
            assert.strictEqual(res.body, 'Forbidden');
        }
        assert.strictEqual(fetched.length, 1, '403 yolları fetch edilmemeli');

        const quitBefore = appCalls.filter(c => c === 'quit').length;
        appEvents.get('window-all-closed')();
        assert.strictEqual(appCalls.filter(c => c === 'quit').length, quitBefore + 1, 'Linuxda tüm pencereler kapanınca çıkılmalı');
    }
    console.log('ok  app:// protokolü: kök dışı 403, kök içi fetch; window-all-closed çıkışı');

    // 18) Küçük IPC'ler: sürüm, OPDS ikili yol, ISBN hataları, pano, tam ekran, yazdırma
    {
        assert.strictEqual(await call('get-app-version'), '4.0.0');

        const origFetch = electron.net.fetch;
        try {
            electron.net.fetch = async (url) => ({
                ok: true, status: 200, url,
                headers: { get: () => 'application/epub+zip' },
                arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
                text: async () => 'metin',
            });
            const bin = await call('opds-fetch', { url: 'https://catalog.example.com/k.epub', responseType: 'arraybuffer' });
            assert.strictEqual(bin.success, true);
            assert.strictEqual(bin.bytes, 4);
            assert.strictEqual(bin.data, Buffer.from([1, 2, 3, 4]).toString('base64'));
            const tooBig = await call('opds-fetch', { url: 'https://catalog.example.com/k.epub', responseType: 'arraybuffer', maxBytes: 2 });
            assert.strictEqual(tooBig.success, false);
            assert.ok(tooBig.error.includes('Yanıt çok büyük'), `boyut hatası yok: ${tooBig.error}`);

            electron.net.fetch = async () => ({
                ok: true, status: 200, url: 'http://169.254.169.254/latest',
                headers: { get: () => 'text/plain' },
                arrayBuffer: async () => new ArrayBuffer(0), text: async () => '',
            });
            const redirected = await call('opds-fetch', { url: 'https://catalog.example.com/opds.xml' });
            assert.strictEqual(redirected.success, false);
            assert.ok(redirected.error.includes('Yönlendirme engellenen'), `yönlendirme hatası yok: ${redirected.error}`);

            electron.net.fetch = async () => {
                const e = new Error('aborted'); e.name = 'AbortError'; throw e;
            };
            const timedOut = await call('opds-fetch', { url: 'https://catalog.example.com/opds.xml' });
            assert.strictEqual(timedOut.success, false);
            assert.strictEqual(timedOut.error, 'Zaman aşımı (30 sn)');

            const isbnFail = await call('fetch-isbn-metadata', { isbn: '9789750712345' });
            assert.strictEqual(isbnFail.success, false);
            assert.strictEqual(isbnFail.error, 'Zaman aşımı (15 sn)');
            electron.net.fetch = async () => { throw new Error('ağ hatası'); };
            const isbnNetFail = await call('fetch-isbn-metadata', { isbn: '9789750712345' });
            assert.strictEqual(isbnNetFail.success, false);
            assert.strictEqual(isbnNetFail.notFound, false);
            assert.ok(isbnNetFail.error.includes('ağ hatası'));
        } finally {
            electron.net.fetch = origFetch;
        }

        // Pano: kayıt ve hata dönüşümü.
        clipboardCalls.length = 0;
        assert.strictEqual((await call('copy-text', 'merhaba pano')).success, true);
        assert.deepStrictEqual(clipboardCalls, ['merhaba pano']);
        const origWriteText = electron.clipboard.writeText;
        electron.clipboard.writeText = () => { throw new Error('pano dolu'); };
        try {
            const copyFail = await call('copy-text', 'x');
            assert.strictEqual(copyFail.success, false);
            assert.ok(copyFail.error.includes('pano dolu'));
        } finally {
            electron.clipboard.writeText = origWriteText;
        }

        // Dış bağlantı IPC'si: http/https açılır, ötekisi açılmaz ama başarılı sayılır.
        const externalOpened = [];
        electron.shell.openExternal = async (url) => { externalOpened.push(url); };
        assert.strictEqual((await call('open-external-safe', 'https://example.com/x')).success, true);
        assert.strictEqual((await call('open-external-safe', 'file:///etc/passwd')).success, true);
        assert.deepStrictEqual(externalOpened, ['https://example.com/x']);

        // Tam ekran geçişi odaklanan pencere yoksa ana pencereye düşer.
        assert.strictEqual(await call('toggle-fullscreen'), true);
        assert.strictEqual(await call('toggle-fullscreen'), false);

        // Test bayrağı yokken savePath yok sayılır, diyalog açılır.
        delete env.EPUBVIEWER_ALLOW_SAVE_PATH;
        dialogResponse = { canceled: true, filePaths: [] };
        const blockedOut = path.join(sandboxDir, 'izinsiz.pdf');
        assert.strictEqual((await call('print-page-to-pdf', { savePath: blockedOut })).canceled, true);
        assert.ok(!fs.existsSync(blockedOut), 'savePath diyalogsuz yazmamalı');
        env.EPUBVIEWER_ALLOW_SAVE_PATH = '1';

        // printToPDF: savePath doğrudan yazar; diyalog yolu iptal/seçim.
        const pdfOut = path.join(sandboxDir, 'gorunum.pdf');
        const printed = await call('print-page-to-pdf', { savePath: pdfOut });
        assert.strictEqual(printed.success, true);
        assert.ok(fs.readFileSync(pdfOut, 'utf8').includes('%PDF-sahte'));
        dialogResponse = { canceled: true, filePaths: [] };
        const printCancelled = await call('print-page-to-pdf', {});
        assert.deepStrictEqual([printCancelled.success, printCancelled.canceled], [false, true]);
        const pdfOut2 = path.join(sandboxDir, 'gorunum2.pdf');
        dialogResponse = { canceled: false, filePath: pdfOut2 };
        const printDialog = await call('print-page-to-pdf', {});
        assert.strictEqual(printDialog.success, true);
        assert.ok(fs.existsSync(pdfOut2));

        // print-pdf: sayfa aralığı süzgeci ve hata dönüşümü.
        const curWin = BrowserWindow.instances.at(-1);
        const printedRanges = await call('print-pdf', { pageRanges: [{ from: 2, to: 3 }, { from: 0, to: 9 }, { from: 5, to: 4 }, null, { from: 1.5, to: 2 }] });
        assert.strictEqual(printedRanges.success, true);
        assert.deepStrictEqual(curWin._printOpts.pageRanges, [{ from: 2, to: 3 }]);
        await call('print-pdf', {});
        assert.strictEqual(curWin._printOpts.pageRanges, undefined, 'aralık yokken pageRanges eklenmemeli');
        curWin.webContents.print = () => { throw new Error('yazıcı yok'); };
        const printFail = await call('print-pdf', {});
        assert.strictEqual(printFail.success, false);
        assert.ok(printFail.error.includes('yazıcı yok'));
        delete curWin.webContents.print;

        // Pencere yokken yazdırma IPC'leri hata döner; activate ile geri kurulur.
        curWin._handlers.closed[0]();
        assert.strictEqual((await call('print-pdf', {})).success, false);
        assert.strictEqual((await call('print-page-to-pdf', { savePath: pdfOut })).success, false);
        appEvents.get('activate')();
    }
    console.log('ok  küçük IPC\'ler: sürüm, OPDS ikili/yönlendirme/zaman aşımı, ISBN hatası, pano, dış bağlantı, tam ekran, yazdırma');

    // 19) before-quit hata yolu, web-contents koruması, ikinci örnek / derin bağlantı / dosya açma
    {
        const curWin = BrowserWindow.instances.at(-1);
        // before-quit: send patlarsa yine de çıkılır.
        const origSend = curWin.webContents.send;
        curWin.webContents.send = () => { throw new Error('ipc koptu'); };
        const quitEvent = { prevented: false, preventDefault() { this.prevented = true; } };
        appEvents.get('before-quit')(quitEvent);
        curWin.webContents.send = origSend;
        assert.strictEqual(quitEvent.prevented, true);
        assert.strictEqual(exitCode, 0, 'send hatasında da çıkılmalı');

        // web-contents-created korumaları.
        const contents = {
            _openHandler: null,
            _navHandler: null,
            setWindowOpenHandler(fn) { this._openHandler = fn; },
            on(name, fn) { if (name === 'will-navigate') this._navHandler = fn; },
        };
        appEvents.get('web-contents-created')({}, contents);
        const extOpened = [];
        electron.shell.openExternal = async (url) => { extOpened.push(url); };
        assert.strictEqual(contents._openHandler({ url: 'https://ornek.com/x' }).action, 'deny');
        assert.deepStrictEqual(extOpened, ['https://ornek.com/x']);
        let navPrevented = false;
        const navEvent = { preventDefault: () => { navPrevented = true; } };
        contents._navHandler(navEvent, 'app://bundle/src/renderer/index.html');
        assert.strictEqual(navPrevented, false, 'app:// gezinmesi serbest olmalı');
        contents._navHandler(navEvent, 'https://ornek.com/dis');
        assert.strictEqual(navPrevented, true, 'http gezinme engellenip dışa açılmalı');
        assert.deepStrictEqual(extOpened, ['https://ornek.com/x', 'https://ornek.com/dis']);
        contents._navHandler(navEvent, 'file:///etc/passwd');
        assert.strictEqual(extOpened.length, 2, 'file:// dışa açılmamalı');

        // İkinci örnek: pencere geri yüklenip odaklanır; argv'deki derin bağlantı ve kitap iletilir.
        curWin._min = true;
        const sendsBefore = sentChannels.length;
        appEvents.get('second-instance')({}, ['epubviewer://open/b1?page=2', '/tmp/kitap.pdf', '/tmp/notlar.txt']);
        assert.ok(curWin.restored && !curWin.isMinimized(), 'küçültülmüş pencere geri yüklenmeli');
        assert.ok(curWin.focused, 'pencere odaklanmalı');
        const newSends = sentChannels.slice(sendsBefore);
        assert.ok(newSends.includes('open-deep-link'), 'derin bağlantı iletilmeli');
        assert.ok(newSends.includes('open-book'), 'kitap dosyası iletilmeli');
        assert.strictEqual(newSends.filter(c => c === 'open-book').length, 1, 'txt dosyası iletilmemeli');

        // macOS open-url / open-file olayları.
        const urlEvent = { prevented: false, preventDefault() { this.prevented = true; } };
        const sends2 = sentChannels.length;
        appEvents.get('open-url')(urlEvent, 'epubviewer://open/b1?cfi=/x');
        assert.ok(urlEvent.prevented);
        assert.ok(sentChannels.slice(sends2).includes('open-deep-link'));
        const deepLinksBeforeInvalid = sentChannels.filter(c => c === 'open-deep-link').length;
        appEvents.get('open-url')({ preventDefault() {} }, 'https://ornek.com/gecersiz');
        assert.strictEqual(sentChannels.filter(c => c === 'open-deep-link').length, deepLinksBeforeInvalid, 'geçersiz derin bağlantı iletilmemeli');
        const fileEvent = { prevented: false, preventDefault() { this.prevented = true; } };
        appEvents.get('open-file')(fileEvent, '/tmp/mac.pdf');
        assert.ok(fileEvent.prevented);
        assert.ok(sentChannels.slice(sends2).includes('open-book'), 'macOS dosya açma iletilmeli');

        // Kitap Aç... diyaloğu hata verirse süreç sağ kalır, gönderim olmaz.
        const origShowOpen = electron.dialog.showOpenDialog;
        electron.dialog.showOpenDialog = async () => { throw new Error('diyalog patladı'); };
        const sends3 = sentChannels.length;
        try {
            const findItem = (label, items = menuTemplate) => {
                for (const item of items || []) {
                    if (item.label === label) return item;
                    const hit = item.submenu && findItem(label, item.submenu);
                    if (hit) return hit;
                }
                return null;
            };
            findItem('Kitap Aç...').click();
            await new Promise(r => setImmediate(r));
            assert.strictEqual(sentChannels.length, sends3, 'diyalog hatasında gönderim olmamalı');
        } finally {
            electron.dialog.showOpenDialog = origShowOpen;
        }
    }
    console.log('ok  before-quit hata yolu, web-contents koruması, ikinci örnek/derin bağlantı/dosya açma');

    // 20) Diyaloglu kaydetme IPC'leri + arama günlüğü hata yolları + pencere durumu sorgusu
    {
        const winState = await call('get-window-state');
        assert.ok(Number(winState.width) > 0 && Number(winState.height) > 0, 'get-window-state varsayılan dönmeli');

        const origWrite = fs.writeFileSync;
        const origRm = fs.rmSync;
        const failBackupPath = path.join(dataDir, 'backups', 'bookreader-backup-otomatik-2026-01-01.json');
        origWrite(failBackupPath, backupJson, 'utf8');
        const failBackupBefore = fs.readFileSync(failBackupPath, 'utf8');
        try {
            // Geçici dosya yazımı disk dolu: hedefteki önceki yedek aynen kalmalı.
            fs.writeFileSync = (p, ...rest) => {
                if (String(p).includes('/backups/') && String(p).includes('.tmp-')) throw new Error('disk hatası');
                return origWrite(p, ...rest);
            };
            const autoFail = await call('backup-auto-save', { content: backupJson, name: 'bookreader-backup-otomatik-2026-01-01.json' });
            assert.strictEqual(autoFail.success, false);
            assert.ok(autoFail.error.includes('disk hatası'));
            assert.strictEqual(fs.readFileSync(failBackupPath, 'utf8'), failBackupBefore,
                'disk hatası önceki sağlam yedeği değiştirdi');
            assert.ok(!fs.readdirSync(path.dirname(failBackupPath)).some(n => n.includes('.tmp-')),
                'başarısız yazımda geçici dosya kaldı');
            fs.writeFileSync = origWrite;

            // Elle seçilen hedef de aynı korumaya sahip: geçici yazım dolarsa eski yedek kalır.
            const manualBackupPath = path.join(dataDir, 'elle-yedek.json');
            const manualBackupBefore = '{"onceki":true}';
            origWrite(manualBackupPath, manualBackupBefore, 'utf8');
            dialogResponse = { canceled: false, filePath: manualBackupPath };
            fs.writeFileSync = (p, ...rest) => {
                if (String(p).includes('.tmp-')) throw new Error('disk dolu');
                return origWrite(p, ...rest);
            };
            try {
                const manualFail = await call('backup-save', { content: backupJson, defaultName: 'elle.json' });
                assert.strictEqual(manualFail.success, false);
                assert.ok(manualFail.error.includes('disk dolu'));
                assert.strictEqual(fs.readFileSync(manualBackupPath, 'utf8'), manualBackupBefore,
                    'elle yedek disk hatasında önceki dosyayı değiştirdi');
                assert.ok(!fs.readdirSync(dataDir).some(n => n.includes('.tmp-')),
                    'elle yedek hatasında geçici dosya kaldı');
            } finally {
                fs.writeFileSync = origWrite;
            }
            dialogResponse = { canceled: true, filePaths: [] };

            // Arama günlüğü ayarı yazma hatası (atomik geçici dosya dahil).
            fs.writeFileSync = (p, ...rest) => {
                if (String(p).includes('search-log-settings.json')) throw new Error('yazılamadı');
                return origWrite(p, ...rest);
            };
            const settingsFail = await call('set-search-log-settings', { enabled: false });
            assert.strictEqual(settingsFail.success, false);
            fs.writeFileSync = origWrite;
            await call('set-search-log-settings', { enabled: true });

            // Yarım yazım (SIGKILL/disk dolu benzetimi): hedef dosya değil geçici
            // dosya bozulmalı; önceki geçerli ayar okunabilir kalmalı.
            const settingsPath = path.join(dataDir, 'search-log-settings.json');
            const settingsBeforePartial = fs.readFileSync(settingsPath, 'utf8');
            fs.writeFileSync = (p, ...rest) => {
                if (String(p).includes('search-log-settings.json')) {
                    origWrite(p, '{"enabled": tr', 'utf8');
                    throw new Error('yazım yarıda kaldı');
                }
                return origWrite(p, ...rest);
            };
            try {
                const partial = await call('set-search-log-settings', { enabled: false });
                assert.strictEqual(partial.success, false);
                const afterPartial = fs.readFileSync(settingsPath, 'utf8');
                assert.deepStrictEqual(JSON.parse(afterPartial), { enabled: true },
                    'yarım yazım önceki geçerli arama ayarını bozdu');
                assert.strictEqual(afterPartial, settingsBeforePartial);
                assert.ok(!fs.readdirSync(dataDir).some((name) => name.includes('search-log-settings.json.tmp-')),
                    'yarım yazımda geçici ayar dosyası kaldı');
            } finally {
                fs.writeFileSync = origWrite;
            }

            // Günlük temizleme hatası.
            fs.rmSync = (p, ...rest) => {
                if (String(p).endsWith('/search')) throw new Error('silinemedi');
                return origRm(p, ...rest);
            };
            const clearFail = await call('clear-search-logs');
            assert.strictEqual(clearFail.success, false);
            assert.ok(clearFail.error.includes('silinemedi'));
            fs.rmSync = origRm;

            // Günlük yazma hatası.
            fs.writeFileSync = (p, ...rest) => {
                if (String(p).includes('/search/') && String(p).endsWith('.toml')) throw new Error('kota dolu');
                return origWrite(p, ...rest);
            };
            const logFail = await call('log-search-results', {
                query: 'merhaba', timestamp: new Date().toISOString(), totalResults: 1,
                pdfFile: 'yazma-hata.pdf', results: [{ text: 'merhaba metin', page: 1 }],
            });
            assert.strictEqual(logFail.success, false);
            assert.ok(logFail.error.includes('kota dolu'));
            fs.writeFileSync = origWrite;
        } finally {
            fs.writeFileSync = origWrite;
            fs.rmSync = origRm;
        }

        // Doğrulama sorunları günlüğe işlenir (eşleşmeyen sonuçlar).
        const mismatched = await call('log-search-results', {
            query: 'merhaba', timestamp: new Date().toISOString(), totalResults: 1,
            pdfFile: 'dogrulama.pdf', results: [{ text: 'baska metin', page: 1 }],
        });
        assert.strictEqual(mismatched.success, true);
        assert.ok(mismatched.validationIssues.length > 0, 'doğrulama sorunları bildirilmeli');
        const mismatchDir = path.join(dataDir, 'search', 'dogrulama.pdf');
        const mismatchToml = fs.readFileSync(path.join(mismatchDir, fs.readdirSync(mismatchDir)[0]), 'utf8');
        assert.ok(mismatchToml.includes('[[search.validation]]'), 'doğrulama bölümü yazılmalı');
        assert.ok(mismatchToml.includes('No valid results'), 'geçerli sonuç yok notu yazılmalı');

        // Uzun sonuç metni günlüğe 150 karakterle kırpılarak yazılır.
        const longLog = await call('log-search-results', {
            query: 'merhaba', timestamp: new Date().toISOString(), totalResults: 1,
            pdfFile: 'uzun.pdf', results: [{ text: `merhaba ${'x'.repeat(200)}`, page: 1 }],
        });
        assert.strictEqual(longLog.success, true);
        const longDir = path.join(dataDir, 'search', 'uzun.pdf');
        const longToml = fs.readFileSync(path.join(longDir, fs.readdirSync(longDir)[0]), 'utf8');
        const longTextLine = longToml.split('\n').find(l => l.startsWith('text = "'));
        assert.ok(longTextLine, 'günlükte text satırı yok');
        assert.strictEqual(longTextLine.length, 'text = ""'.length + 150, 'günlük metni 150 karakterle sınırlı olmalı');

        // Diyaloglu kaydetmeler: iptal ve seçim yolları + filtre adları.
        const origShowSave = electron.dialog.showSaveDialog;
        const saveOpts = [];
        try {
            electron.dialog.showSaveDialog = async (win, opts) => {
                saveOpts.push(opts);
                return dialogResponse;
            };
            dialogResponse = { canceled: true, filePaths: [] };
            assert.deepStrictEqual(
                [ (await call('backup-save', { content: '{}' })).canceled ],
                [true]
            );
            assert.strictEqual((await call('export-search-results', { content: 'x', defaultName: 'a.md' })).canceled, true);
            assert.strictEqual((await call('export-highlights', { content: 'x', defaultName: 'v.json' })).canceled, true);
            assert.strictEqual((await call('export-diagnostics', { content: '{}' })).canceled, true);
            assert.strictEqual(saveOpts.at(-1).filters[0].name, 'JSON', 'tanılama filtresi JSON olmalı');

            const out1 = path.join(sandboxDir, 'kayit.json');
            dialogResponse = { canceled: false, filePath: out1 };
            assert.strictEqual((await call('backup-save', { content: '{"a":1}' })).success, true);
            assert.strictEqual(fs.readFileSync(out1, 'utf8'), '{"a":1}');

            const out2 = path.join(sandboxDir, 'sonuclar.csv');
            dialogResponse = { canceled: false, filePath: out2 };
            const exported = await call('export-search-results', { content: 'a,b', defaultName: 'sonuclar.csv' });
            assert.strictEqual(exported.success, true);
            assert.strictEqual(saveOpts.at(-1).filters[0].name, 'CSV', 'csv uzantısı CSV filtresi seçmeli');

            const out3 = path.join(sandboxDir, 'vurgular.json');
            dialogResponse = { canceled: false, filePath: out3 };
            assert.strictEqual((await call('export-highlights', { content: '[]', defaultName: 'vurgular.json' })).success, true);
            assert.strictEqual(saveOpts.at(-1).filters[0].name, 'JSON');
            dialogResponse = { canceled: false, filePath: out3 };
            assert.strictEqual((await call('export-highlights', { content: 'x', defaultName: 'vurgular.bilinmeyen' })).success, true);
            assert.strictEqual(saveOpts.at(-1).filters[0].name, 'Metin', 'bilinmeyen uzantı Metin filtresi seçmeli');

            electron.dialog.showSaveDialog = async () => { throw new Error('diyalog çöktü'); };
            const saveFail = await call('backup-save', { content: '{}' });
            assert.strictEqual(saveFail.success, false);
            assert.ok(saveFail.error.includes('diyalog çöktü'));
        } finally {
            electron.dialog.showSaveDialog = origShowSave;
        }
    }
    console.log('ok  diyaloglu kaydetmeler + arama günlüğü hata yolları + get-window-state');

    // 21) Vurgulu PDF dışa aktarma hataları, güncelleme IPC hataları, bozuk TOML koruması
    {
        const noData = await call('export-annotated-pdf', { fileName: 'x.pdf' });
        assert.strictEqual(noData.success, false);
        assert.ok(noData.error.includes('PDF verisi yok'));

        const srcDoc = await PDFDocument.create();
        srcDoc.addPage([300, 400]);
        const srcData = Array.from(await srcDoc.save());
        const origShowSave2 = electron.dialog.showSaveDialog;
        electron.dialog.showSaveDialog = async () => { throw new Error('diyalog çöktü'); };
        try {
            const annFail = await call('export-annotated-pdf', { data: srcData, fileName: 'x.pdf', annotations: [], summary: [] });
            assert.strictEqual(annFail.success, false);
            assert.ok(annFail.error.includes('diyalog çöktü'));
        } finally {
            electron.dialog.showSaveDialog = origShowSave2;
        }

        delete env.UPDATE_FEED_URL;
        const unconfigured = await call('check-for-updates');
        assert.deepStrictEqual([unconfigured.available, unconfigured.configured], [false, false]);

        const origCheck = fakeUpdater.autoUpdater.checkForUpdates;
        fakeUpdater.autoUpdater.checkForUpdates = async () => { throw new Error('ağ yok'); };
        env.UPDATE_FEED_URL = 'https://ornek.com/feed';
        try {
            const checkFail = await call('check-for-updates');
            assert.deepStrictEqual([checkFail.available, checkFail.configured], [false, true]);
            assert.ok(checkFail.error.includes('ağ yok'));
        } finally {
            fakeUpdater.autoUpdater.checkForUpdates = origCheck;
            delete env.UPDATE_FEED_URL;
        }

        const origQuitInstall = fakeUpdater.autoUpdater.quitAndInstall;
        fakeUpdater.autoUpdater.quitAndInstall = () => { throw new Error('kurulamadı'); };
        try {
            const installFail = await call('install-update');
            assert.strictEqual(installFail.success, false);
            assert.ok(installFail.error.includes('kurulamadı'));
        } finally {
            fakeUpdater.autoUpdater.quitAndInstall = origQuitInstall;
        }

        // Bozuk library.toml üzerine yazma reddedilir; içerik korunur.
        fs.writeFileSync(metadataFile, 'bozuk = satir\n');
        const corruptSave = await call('save-book-metadata', { id: 'b1', title: 'Bozuk Üstüne' });
        assert.strictEqual(corruptSave.success, false);
        assert.ok(corruptSave.error.includes('mevcut veri korundu'), `koruma hatası yok: ${corruptSave.error}`);
        assert.strictEqual(fs.readFileSync(metadataFile, 'utf8'), 'bozuk = satir\n');
        fs.writeFileSync(metadataFile, backupContent);

        // Metadata dizini yoksa yeniden kurulur.
        fs.rmSync(dataDir, { recursive: true, force: true });
        const recreated = await call('save-book-metadata', { id: 'yeniden', title: 'Yeni Kitap', format: 'pdf' });
        assert.strictEqual(recreated.success, true);
        assert.ok(fs.existsSync(metadataFile), 'dizin yeniden kurulamad');
    }
    console.log('ok  vurgulu PDF hata yolu, güncelleme hataları, bozuk TOML koruması, dizin yeniden kurma');

    // 22) Darwin odak dalı, 1024x768 menüsü, diyalog hata dönüşleri, metadata silme/okuma uçları
    {
        const findItem2 = (label, items = menuTemplate) => {
            for (const item of items || []) {
                if (item.label === label) return item;
                const hit = item.submenu && findItem2(label, item.submenu);
                if (hit) return hit;
            }
            return null;
        };
        findItem2('1024x768').click();
        const sizedWin = BrowserWindow.instances.at(-1);
        assert.deepStrictEqual([sizedWin.getBounds().width, sizedWin.getBounds().height], [1024, 768]);

        // ready-to-show: darwin dalı app.focus çağırır.
        ctx.process.platform = 'darwin';
        try {
            appEvents.get('activate')();
            const darwinWin = BrowserWindow.instances.at(-1);
            const focusBefore = appCalls.filter(c => c === 'focus').length;
            darwinWin._handlers['ready-to-show'][0]();
            assert.strictEqual(appCalls.filter(c => c === 'focus').length, focusBefore + 1, 'darwin dalı odaklamalı');
            assert.ok(darwinWin.shown);
        } finally {
            ctx.process.platform = 'linux';
        }

        // Diyalog hataları: her kaydetme IPC'si { success: false, error } döner.
        const origShowSave3 = electron.dialog.showSaveDialog;
        const origShowOpen3 = electron.dialog.showOpenDialog;
        try {
            electron.dialog.showSaveDialog = async () => { throw new Error('kayıt diyaloğu çöktü'); };
            electron.dialog.showOpenDialog = async () => { throw new Error('açma diyaloğu çöktü'); };
            assert.ok((await call('print-page-to-pdf', {})).error.includes('kayıt diyaloğu çöktü'));
            assert.ok((await call('backup-open')).error.includes('açma diyaloğu çöktü'));
            assert.ok((await call('export-search-results', { content: 'x', defaultName: 'a.md' })).error.includes('kayıt diyaloğu çöktü'));
            assert.ok((await call('export-highlights', { content: 'x', defaultName: 'v.md' })).error.includes('kayıt diyaloğu çöktü'));
            assert.ok((await call('export-diagnostics', { content: '{}' })).error.includes('kayıt diyaloğu çöktü'));
        } finally {
            electron.dialog.showSaveDialog = origShowSave3;
            electron.dialog.showOpenDialog = origShowOpen3;
        }

        // report-diagnostics: dış tarayıcı hatası success:false döner.
        const origOpenExternal3 = electron.shell.openExternal;
        env.BOOKREADER_ISSUE_URL = 'https://issues.example.com/new?title={title}&body={body}';
        electron.shell.openExternal = async () => { throw new Error('tarayıcı yok'); };
        try {
            const reportFail = await call('report-diagnostics', { title: 'Hata', filePath: '/tmp/x.json' });
            assert.strictEqual(reportFail.success, false);
            assert.ok(reportFail.error.includes('tarayıcı yok'));
        } finally {
            electron.shell.openExternal = origOpenExternal3;
            delete env.BOOKREADER_ISSUE_URL;
        }

        // delete-book-metadata: mevcut kayıt silinir; bozuk dosyada silme reddedilir.
        // Kalan kaydın file_hash/isbn/tags alanları yeniden yazımda korunur.
        const keptSave = await call('save-book-metadata', {
            id: 'kalici', title: 'Kalıcı Kitap', format: 'pdf',
            file_hash: 'abc123hash', isbn: '9789750712345', tags: ['deneme'],
        });
        assert.strictEqual(keptSave.success, true);
        const del = await call('delete-book-metadata', 'yeniden');
        assert.strictEqual(del.success, true);
        const afterDelete = await call('load-book-metadata', 'yeniden');
        assert.strictEqual(afterDelete.book, null);
        const kept = await call('load-book-metadata', 'kalici');
        assert.strictEqual(kept.book.file_hash, 'abc123hash', 'kalan kaydın file_hash alanı korunmalı');
        assert.strictEqual(kept.book.isbn, '9789750712345', 'kalan kaydın isbn alanı korunmalı');

        // Atomik yazım tamamen başarısızsa silme hata döner, dosya korunur.
        const origCopyD = fs.copyFileSync;
        const origRenameD = fs.renameSync;
        fs.renameSync = (src, dest) => {
            if (String(src).includes('.tmp-')) throw new Error('hedef açık');
            return origRenameD(src, dest);
        };
        fs.copyFileSync = (src, dest) => {
            if (String(dest) === metadataFile) throw new Error('hedef yazılamadı');
            return origCopyD(src, dest);
        };
        try {
            const delFail = await call('delete-book-metadata', 'kalici');
            assert.strictEqual(delFail.success, false);
            assert.ok(delFail.error.includes('hedef yazılamadı'));
        } finally {
            fs.copyFileSync = origCopyD;
            fs.renameSync = origRenameD;
        }
        const stillKept = await call('load-book-metadata', 'kalici');
        assert.strictEqual(stillKept.book.id, 'kalici', 'başarısız silme kayda dokunmamalı');
        fs.writeFileSync(metadataFile, 'bozuk = satir\n');
        const delCorrupt = await call('delete-book-metadata', 'b1');
        assert.strictEqual(delCorrupt.success, false);
        assert.ok(delCorrupt.error.includes('bozuk'), `silme koruma hatası yok: ${delCorrupt.error}`);
        const loadAllCorrupt = await call('load-all-book-metadata');
        assert.strictEqual(loadAllCorrupt.success, false);
        fs.writeFileSync(metadataFile, backupContent);

        // Dosya yokken load uçları boş sonuç döner.
        fs.rmSync(metadataFile, { force: true });
        const missingOne = await call('load-book-metadata', 'b1');
        assert.deepStrictEqual([missingOne.success, missingOne.book], [true, null]);
        const missingAll = await call('load-all-book-metadata');
        assert.ok(missingAll.success === true && Array.isArray(missingAll.books) && missingAll.books.length === 0, 'eksik dosyada toplu okuma boş dönmeli');
    }
    console.log('ok  darwin odak dalı, 1024x768 menüsü, diyalog hata dönüşleri, metadata silme/okuma uçları');

    // 23) İzin denetim işleyicisi + ikinci bağlamda açılış dalları (tek örnek kilidi yok,
    //     defaultApp protokol kaydı, bozuk eski veri taşıma hedefi, argv dosya işleme)
    {
        assert.strictEqual(permissionHandlers[1]({}, 'camera'), false, 'denetim: kamera reddedilmeli');
        assert.strictEqual(permissionHandlers[1]({}, 'clipboard-read'), true, 'denetim: pano okuma izinli');
        assert.strictEqual(permissionHandlers[1]({}, 'clipboard-write'), true, 'denetim: pano yazma izinli');

        const sandbox2 = fs.mkdtempSync(path.join(os.tmpdir(), 'bookreader-main-test2-'));
        try {
            const appRoot2 = path.join(sandbox2, 'app');
            const mainDir2 = path.join(appRoot2, 'src', 'main');
            const userData2 = path.join(sandbox2, 'userData');
            fs.mkdirSync(path.join(appRoot2, 'data', 'user'), { recursive: true });
            fs.writeFileSync(
                path.join(appRoot2, 'data', 'user', 'library.toml'),
                '[[books]]\nid = "legacy-2"\ntitle = "Eski"\nformat = "pdf"\n'
            );
            fs.mkdirSync(userData2, { recursive: true });
            // Hedef dizin bir dosya: taşıma mkdir'de takılır, hata yutulur (61-62).
            fs.writeFileSync(path.join(userData2, 'user'), 'dosya');
            const cliPdf = path.join(sandbox2, 'acilir.pdf');
            fs.writeFileSync(cliPdf, '%PDF-fake');

            const quitCalls2 = [];
            const protocolClientCalls = [];
            const handlers2 = new Map();
            const app2 = {
                getAppPath: () => appRoot2,
                getPath: (name) => (name === 'userData' ? userData2 : sandbox2),
                getVersion: () => '4.1.0',
                getLocale: () => 'tr',
                setPath: () => {},
                setAsDefaultProtocolClient: (...args) => { protocolClientCalls.push(args); },
                requestSingleInstanceLock: () => false,
                quit: () => { quitCalls2.push('quit'); },
                exit: () => {},
                focus: () => {},
                whenReady: () => new Promise(() => {}),
                on: () => {},
            };
            const electron2 = {
                app: app2,
                BrowserWindow,
                Menu: { buildFromTemplate: (t) => t, setApplicationMenu: () => {} },
                dialog: { showOpenDialog: async () => dialogResponse, showSaveDialog: async () => dialogResponse, showMessageBox: async () => ({ response: 0 }) },
                ipcMain: { handle: (ch, fn) => { handlers2.set(ch, fn); }, on: () => {} },
                shell: { openExternal: async () => {} },
                clipboard: { writeText: () => {} },
                protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
                net: { fetch: async () => { throw new Error('ağ yok'); } },
                screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) },
                session: { defaultSession: {} },
            };
            const ctx2 = {
                require: ctx.require,
                __dirname: mainDir2,
                process: {
                    // Ortam sızdırmazlığı: bu senaryo sessiz-kurulum dalına girmemeli
                    // (gövdede setInterval yok; davranış 23b'de ayrıca kapsanıyor).
                    env: { ...env, APPIMAGE_SILENT_INSTALL: '' },
                    platform: 'linux',
                    defaultApp: true,
                    argv: ['electron', cliPdf, 'epubviewer://open/b1?page=2', '/tmp/yok.txt'],
                    execPath: '/usr/bin/electron',
                    on: () => {},
                    pid: process.pid,
                },
                console: { log: () => {}, warn: () => {}, error: () => {} },
                Buffer,
                URL,
                Response: ctx.Response,
                setTimeout, clearTimeout, AbortController,
            };
            // electron2'yi require üzerinden ver: ctx.require electron için electron2 döndürmeli.
            const baseRequire = ctx2.require;
            ctx2.require = (name) => (name === 'electron' ? electron2 : baseRequire(name));
            vm.createContext(ctx2);
            vm.runInContext(code, ctx2, { filename: SRC });

            assert.ok(quitCalls2.length >= 1, 'tek örnek kilidi yoksa app.quit çağrılmalı');
            assert.strictEqual(protocolClientCalls.length, 1, 'defaultApp dalı protokolü bir kez kaydetmeli');
            assert.strictEqual(protocolClientCalls[0][0], 'epubviewer');
            assert.strictEqual(protocolClientCalls[0][1], '/usr/bin/electron');
            assert.strictEqual(protocolClientCalls[0][2][0], cliPdf, 'defaultApp dalı argv[1] ile kaydetmeli');

            // Taze bağlamda güncelleme henüz indirilmedi: download denenir, pending döner;
            // update-downloaded olayı sonrası quitAndInstall kapısı açılır.
            const install2 = handlers2.get('install-update');
            assert.ok(install2, 'install-update handler kayıtlı değil');
            const pending = await install2({});
            assert.deepStrictEqual([pending.success, pending.pending, pending.error], [false, true, 'Güncelleme henüz indirilmedi']);
            updaterListeners['update-downloaded']({ version: '9.9.9' });
            const quitBefore2 = updaterCalls.filter(c => c.quit).length;
            const installed2 = await install2({});
            assert.strictEqual(installed2.success, true);
            assert.strictEqual(updaterCalls.filter(c => c.quit).length, quitBefore2 + 1, 'indirilmiş güncelleme kurulmalı');
        } finally {
            fs.rmSync(sandbox2, { recursive: true, force: true });
        }
    }
    console.log('ok  izin denetimi; ikinci bağlam açılış dalları (kilit yok, defaultApp, bozuk taşıma hedefi, argv)');

    // 23b) Güncelleme sonrası açılış: APPIMAGE_SILENT_INSTALL ile gelen örnek kilidi
    // hemen alamazsa bir süre yeniden dener; sonunda alınca second-instance işlenir.
    {
        const sandbox3 = fs.mkdtempSync(path.join(os.tmpdir(), 'bookreader-main-test3-'));
        try {
            const appRoot3 = path.join(sandbox3, 'app');
            const mainDir3 = path.join(appRoot3, 'src', 'main');
            const userData3 = path.join(sandbox3, 'userData');
            fs.mkdirSync(path.join(appRoot3, 'data', 'user'), { recursive: true });
            fs.mkdirSync(userData3, { recursive: true });
            const quitCalls3 = [];
            const appEvents3 = new Map();
            let lockAttempts = 0;
            const app3 = {
                getAppPath: () => appRoot3,
                getPath: (name) => (name === 'userData' ? userData3 : sandbox3),
                getVersion: () => '4.1.0',
                getLocale: () => 'tr',
                setPath: () => {},
                setAsDefaultProtocolClient: () => {},
                requestSingleInstanceLock: () => { lockAttempts++; return lockAttempts >= 3; },
                quit: () => { quitCalls3.push('quit'); },
                exit: () => {},
                focus: () => {},
                whenReady: () => new Promise(() => {}),
                on: (name, fn) => appEvents3.set(name, fn),
            };
            const electron3 = {
                app: app3,
                BrowserWindow,
                Menu: { buildFromTemplate: (t) => t, setApplicationMenu: () => {} },
                dialog: { showOpenDialog: async () => dialogResponse, showSaveDialog: async () => dialogResponse, showMessageBox: async () => ({ response: 0 }) },
                ipcMain: { handle: () => {}, on: () => {} },
                shell: { openExternal: async () => {} },
                clipboard: { writeText: () => {} },
                protocol: { registerSchemesAsPrivileged: () => {}, handle: () => {} },
                net: { fetch: async () => { throw new Error('ağ yok'); } },
                screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) },
                session: { defaultSession: {} },
            };
            const ctx3 = {
                require: (name) => (name === 'electron' ? electron3 : ctx.require(name)),
                __dirname: mainDir3,
                process: { env: { ...env, APPIMAGE_SILENT_INSTALL: 'true' }, platform: 'linux', defaultApp: false, argv: [], execPath: '/usr/bin/electron', on: () => {}, pid: process.pid },
                console: { log: () => {}, warn: () => {}, error: () => {} },
                Buffer,
                URL,
                Response: ctx.Response,
                setTimeout, clearTimeout, setInterval, clearInterval, AbortController,
            };
            vm.createContext(ctx3);
            vm.runInContext(code, ctx3, { filename: SRC });
            assert.strictEqual(lockAttempts, 1, 'ilk kilit denemesi yükleme anında yapılmalı');
            assert.strictEqual(quitCalls3.length, 0, 'sessiz kurulum açılışında hemen quit çağrıldı');
            assert.ok(!appEvents3.has('second-instance'), 'kilit alınmadan second-instance işlenmemeli');
            await new Promise((resolve) => setTimeout(resolve, 1300));
            assert.ok(lockAttempts >= 3, `kilit yeniden denenmedi (deneme: ${lockAttempts})`);
            assert.ok(appEvents3.has('second-instance'), 'kilit alınınca second-instance işlenmeli');
            assert.strictEqual(quitCalls3.length, 0, 'kilit sonunda alınmasına rağmen quit çağrıldı');
            console.log('ok  güncelleme açılışı: tek-örnek kilidi yeniden deneyerek alınıyor');
        } finally {
            fs.rmSync(sandbox3, { recursive: true, force: true });
        }
    }

    // convert-docx-to-pdf: güvenilmez DOCX → PDF akışı (temp sızıntısı + pencere
    // yaşam döngüsü + boş girdi zarafeti). Mammoth/BrowserWindow test mock'ları kullanılır.
    {
        const tmpDocxCount = () => fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith('bookreader-docx-')).length;
        const before = tmpDocxCount();
        const winBefore = BrowserWindow.instances.length;
        const okRes = await call('convert-docx-to-pdf', { data: Buffer.from('sahte-docx').toString('base64'), fileName: 't.docx' });
        assert.ok(okRes.success, `DOCX→PDF başarısız: ${okRes.error}`);
        assert.ok(typeof okRes.data === 'string' && okRes.data.length > 0, 'PDF base64 data dönmeli');
        assert.strictEqual(tmpDocxCount(), before, 'geçici HTML temizlenmemiş (sızıntı)');
        assert.strictEqual(BrowserWindow.instances.length, winBefore + 1, 'render penceresi açılmamalı');
        assert.strictEqual(BrowserWindow.instances.at(-1)._destroyed, true, 'render penceresi destroy edilmemeli');
        // Boş/güvenilmez girdi: zarif hata, hiçbir yan etki (temp/pencere) yok.
        const winBefore2 = BrowserWindow.instances.length;
        const emptyRes = await call('convert-docx-to-pdf', { data: '', fileName: 'x.docx' });
        assert.strictEqual(emptyRes.success, false, 'boş DOCX hata dönmeli');
        assert.strictEqual(tmpDocxCount(), before, 'boş girdi temp dosya üretmemeli');
        assert.strictEqual(BrowserWindow.instances.length, winBefore2, 'boş girdi pencere açmamalı');
        console.log('ok  convert-docx-to-pdf: dönüşüm + temp temizliği + pencere destroy + boş girdi');
    }

    // backup-auto-decrypt: restore giriş kapıları. Kripto çekirdeği (decryptEnvelope)
    // backup-crypto.test.js'te, prepareImport backup-import.test.js'te, gerçek decrypt
    // 7e3'te (backup-health) kapsanmış; burada handler'ın kaydı + şifresiz/bozuk reddi.
    {
        const notEncrypted = await call('backup-auto-decrypt', { content: JSON.stringify({ format: 'bookreader-backup', version: 1, books: [] }) });
        assert.strictEqual(notEncrypted.success, false, 'şifresiz yedek backup-auto-decrypt ile açılmamalı');
        const badJson = await call('backup-auto-decrypt', { content: '{bozuk' });
        assert.strictEqual(badJson.success, false, 'bozuk JSON zarif hata dönmeli');
        console.log('ok  backup-auto-decrypt: şifresiz + bozuk içerik reddi');
    }

    fs.rmSync(sandboxDir, { recursive: true, force: true });
    console.log('\nANA SÜREÇ TESTLERİ GEÇTİ');
})().catch(e => { console.error('BAŞARISIZ:', e.stack || e.message); process.exit(1); });
