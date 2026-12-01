// Kapsamlı özellik ve regresyon testleri.
// Saf fonksiyonlar izole VM bağlamında GERÇEKTEN çalıştırılır;
// geri kalanı kaynak yapısı doğrulamasıdır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const MAIN = read('src/main/main.js');
const SCRIPT = read('src/renderer/script.js');
const LIBRARY = read('src/renderer/library.js');
const TOOLBAR = read('src/renderer/pdf-toolbar.js');
const STYLE = read('src/renderer/style.css');
const RESTORE = read('src/shared/highlight-restore.js');
const RECOVERY = read('src/main/recovery.js');
const TOML = read('src/main/toml.js');
const HTML = read('src/renderer/index.html');
const FONTS = read('src/renderer/fonts.css');
const CI = read('.github/workflows/ci.yml');
const PRELOAD = read('src/preload/preload.js');
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

function extractFunction(src, name) {
    const re = new RegExp(`function\\s+${name}\\s*\\([^)]*\\)\\s*\\{`);
    const m = re.exec(src);
    if (!m) throw new Error(`Function ${name} not found`);
    let i = m.index + m[0].length - 1, depth = 0;
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) { i++; break; } }
    }
    return src.slice(m.index, i);
}
function fn(src, name, ctx = {}) {
    const c = vm.createContext({ console, URL, ...ctx });
    return vm.runInContext(extractFunction(src, name) + `\n${name};`, c);
}

// ============================================================
// GERÇEK FONKSİYON TESTLERİ
// ============================================================

test('trLower: Türkçe I/İ dönüşümü ve uzunluk koruma', () => {
    const trLower = require('../src/shared/text.js').trLower;
    assert.equal(trLower('İSTANBUL'), 'istanbul');
    assert.equal(trLower('IRMAK'), 'ırmak');
    assert.equal(trLower('ışık'), 'ışık');
    assert.equal(trLower('Çiçek'), 'çiçek');
    // Kritik: toLowerCase İ'yi 2 kod birimine çıkarır, trLower tek tutar
    assert.equal(trLower('İ').length, 1);
    assert.equal('İ'.toLowerCase().length, 2);
});

test('escapeHtmlText / libEscapeHtml: XSS kaçışı', () => {
    const escapeHtmlText = fn(SCRIPT, 'escapeHtmlText');
    const libEscapeHtml = fn(LIBRARY, 'libEscapeHtml');
    const payload = '<img src=x onerror="alert(1)">';
    for (const esc of [escapeHtmlText, libEscapeHtml]) {
        const out = esc(payload);
        assert.ok(!out.includes('<img'));
        assert.ok(out.includes('&lt;img'));
        assert.ok(out.includes('&quot;'));
    }
    assert.equal(escapeHtmlText(null), '');
    assert.equal(libEscapeHtml(undefined), '');
});

test('openExternalSafe: yalnızca http/https şemaları', () => {
    const opened = [];
    const parse = (u) => new URL(u);
    const ctx = { shell: { openExternal: (u) => opened.push(u) }, console: { warn: () => {} } };
    const openExternalSafe = fn(MAIN, 'openExternalSafe', ctx);
    openExternalSafe('https://example.com/path');
    openExternalSafe('http://example.com');
    openExternalSafe('file:///etc/passwd');
    openExternalSafe('javascript:alert(1)');
    openExternalSafe('not a url');
    assert.equal(opened.length, 2);
    assert.ok(opened[0].startsWith('https://'));
    assert.ok(opened[1].startsWith('http://'));
});

test('unescapeTomlString: tüm kaçışlar doğru çözülüyor', () => {
    const { unescapeTomlString } = require('../src/main/toml.js');
    assert.equal(unescapeTomlString('a\\nb'), 'a\nb');
    assert.equal(unescapeTomlString('a\\tb'), 'a\tb');
    assert.equal(unescapeTomlString('a\\rb'), 'a\rb');
    assert.equal(unescapeTomlString('a\\"b'), 'a"b');
    assert.equal(unescapeTomlString('a\\\\b'), 'a\\b');
    assert.equal(unescapeTomlString('a\\qb'), 'aqb');
});

test('parseBooksToml: kaçışlı başlık ve eksik alanlar', () => {
    const { parseBooksToml } = require('../src/main/toml.js');
    const content = [
        '# yorum',
        '[[books]]',
        'id = "1"',
        'title = "Kûfe \\"Tezi\\" \\\\ C:\\\\dir"',
        'author = "Yazar"',
        'format = "pdf"',
        'total_pages = 300',
        'last_page = 10',
        'last_cfi = "epubcfi(/6/14)"',
        'added_at = "2026-01-01"',
        'last_read_at = ""',
        '',
        '[[books]]',
        'id = "2"',
        'title = "İkinci"',
        'total_pages = 0',
    ].join('\n');
    const books = parseBooksToml(content);
    assert.equal(books.length, 2);
    assert.equal(books[0].title, 'Kûfe "Tezi" \\ C:\\dir');
    assert.equal(books[0].total_pages, 300);
    assert.equal(books[0].last_page, 10);
    assert.equal(books[0].last_cfi, 'epubcfi(/6/14)');
    assert.equal(books[1].title, 'İkinci');
    assert.equal(books[1].author, 'Bilinmeyen'); // varsayılan
    assert.equal(books[1].last_page, 1);         // varsayılan
});

test('Y10: cümle sınırı regex\'i n harfini değil gerçek satır sonunu kullanıyor', () => {
    // Kaynakta tek ters eğik çizgi olmalı: /[.!?。।\n]/ (JSON'da \\n görünür)
    assert.ok(TOOLBAR.includes('/[.!?。।\\n]/'), 'regex ters eğik çizgi + n içermeli');
    assert.ok(!TOOLBAR.includes('/[.!?。।\\\\n]/'), 'çift ters eğik çizgi olmamalı');

    // Davranışı doğrudan aynı regex ile test et: 'n' eşleşmemeli, newline eşleşmeli
    const delimiters = /[.!?。।\n]/;
    assert.equal(delimiters.test('n'), false, 'n harfi cümle sonu olmamalı');
    assert.equal(delimiters.test('\n'), true, 'satır sonu cümle sonu olmalı');
    assert.equal(delimiters.test('.'), true);
});

// ============================================================
// GÜVENLİK (K1-K4)
// ============================================================

test('K3: webSecurity açık, sandbox açık, app:// şeması', () => {
    assert.ok(MAIN.includes('webSecurity: true'));
    assert.ok(MAIN.includes('sandbox: true'));
    assert.ok(!MAIN.includes('nodeIntegrationInWorker'));
    assert.ok(MAIN.includes("protocol.registerSchemesAsPrivileged"));
    assert.ok(MAIN.includes("protocol.handle('app'"));
    assert.ok(MAIN.includes('loadURL(RENDERER_URL)'));
    assert.ok(!MAIN.includes('loadFile('));
});

test('K3: read-file yalnızca izin verilen yolları okuyor', () => {
    assert.ok(MAIN.includes('allowedReadPaths.has(resolvedPath)'));
    assert.ok(MAIN.includes('throw new Error(\'Bu dosyanın okunmasına izin verilmiyor\')'));
    assert.ok(MAIN.includes('grantReadAccess(result.filePaths)'));
});

test('Yayın güvenliği: CSP, izin işleyicisi ve kullanıcı veri dizini', () => {
    assert.ok(HTML.includes('http-equiv="Content-Security-Policy"'));
    assert.ok(HTML.includes("default-src 'self' app:"));
    assert.ok(HTML.includes("object-src 'none'"));
    assert.ok(MAIN.includes('setPermissionRequestHandler'));
    assert.ok(MAIN.includes('setPermissionCheckHandler'));
    assert.ok(MAIN.includes("app.getPath('userData')"));
    assert.ok(!MAIN.includes("path.join(baseDir, 'data', 'user', 'library.toml')"));
});

test('Yerel fontlar, lisans bildirimleri ve CSP ağ kısıtı', () => {
    assert.ok(!HTML.includes('fonts.googleapis.com'));
    assert.ok(!HTML.includes('fonts.gstatic.com'));
    assert.ok(HTML.includes('href="fonts.css"'));
    assert.ok(!HTML.includes('https://fonts.googleapis.com'));
    assert.ok(FONTS.includes("font-family: 'Material Icons Outlined'"));
    const fontFiles = [
        'lato-400-latin.woff2', 'lato-400-latin-ext.woff2',
        'lato-700-latin.woff2', 'lato-700-latin-ext.woff2',
        'lato-italic-400-latin.woff2', 'lato-italic-400-latin-ext.woff2',
        'arbutus-slab-400-latin.woff2', 'arbutus-slab-400-latin-ext.woff2',
        'material-icons-outlined.woff2',
    ];
    fontFiles.forEach(f => assert.ok(fs.existsSync(path.join(ROOT, 'assets', 'fonts', f)), f + ' eksik'));
    assert.ok(fs.existsSync(path.join(ROOT, 'NOTICE.md')));
    assert.ok(fs.existsSync(path.join(ROOT, 'LICENSE')));
    assert.ok(PKG.build.files.includes('assets/**/*'));
    assert.ok(PKG.scripts['build:assets']);
    assert.ok(PKG.scripts['coverage:check']);
    assert.ok(PKG.scripts['coverage:check'].includes('--check-coverage'));
    assert.ok(CI.includes('coverage:check'));
    assert.ok(PKG.scripts.benchmark);
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'benchmark-appimage.js')));
    assert.ok(CI.includes('benchmark'));
    assert.ok(PKG.scripts['memory:profile']);
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'memory-profile-appimage.js')));
    assert.ok(CI.includes('memory:profile'));
    assert.ok(PKG.scripts['update:check']);
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'update-channel-appimage.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'docs', 'RELEASE.md')));
    assert.ok(CI.includes('update:check'));
    assert.ok(CI.includes('windows-latest'));
    assert.ok(CI.includes('macos-latest'));
    assert.ok(CI.includes('CSC_IDENTITY_AUTO_DISCOVERY'));
    assert.ok(CI.includes('dist/*.exe'));
    assert.ok(CI.includes('dist/*.dmg'));
    assert.ok(fs.existsSync(path.join(ROOT, 'docs', 'LIBS_VERSIONS.md')));
    assert.ok(PKG.build.files.includes('NOTICE.md'));
    assert.ok(PKG.build.files.includes('LICENSE'));
    assert.ok(SCRIPT.includes('a[data-external]'));
});

test('Sürüm/marka tutarlılığı ve yayın belgeleri', () => {
    assert.ok(!MAIN.includes('BookReader v4.0.0'));
    assert.ok(MAIN.includes('app.getVersion()'));
    assert.ok(!HTML.includes('v4.0.0'));
    assert.ok(HTML.includes('id="app-version"'));
    assert.ok(HTML.includes('content="BookReader'));
    assert.ok(SCRIPT.includes('getAppVersion?.()'));
    for (const f of [
        'README.md', 'CHANGELOG.md', 'NOTICE.md', 'LICENSE', 'PRIVACY.md',
        'CONTRIBUTING.md', 'docs/ARCHITECTURE.md', 'docs/USER_GUIDE.md',
    ]) {
        assert.ok(fs.existsSync(path.join(ROOT, f)), f + ' eksik');
    }
    for (const f of ['docs/**/*', 'CHANGELOG.md', 'PRIVACY.md', 'CONTRIBUTING.md']) {
        assert.ok(PKG.build.files.includes(f), f + ' build.files içinde yok');
    }
});

test('Yayın hijyeni: editör/lint/CI yapılandırması', () => {
    assert.ok(fs.existsSync(path.join(ROOT, '.editorconfig')));
    assert.ok(fs.existsSync(path.join(ROOT, 'eslint.config.mjs')));
    assert.ok(fs.existsSync(path.join(ROOT, '.prettierrc.json')));
    assert.ok(fs.existsSync(path.join(ROOT, '.github', 'workflows', 'ci.yml')));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'smoke-appimage.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'main', 'toml.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'shared', 'text.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'shared', 'tabs.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'shared', 'pagination.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'shared', 'base64.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'main', 'recovery.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'shared', 'search-matches.js')));
    assert.ok(PRELOAD.includes('function base64ToArrayBuffer'));
    assert.ok(CI.includes('smoke-appimage.js'));
    assert.ok(CI.indexOf('npm run dist') < CI.indexOf('smoke-appimage.js'));
    assert.ok(PKG.scripts.lint);
    assert.ok(PKG.scripts.format);
    assert.ok(PKG.build.appId);
});

test('OCR entegrasyonu: v3 önbellek, PdfViewer bağlantısı ve CSP', () => {
    assert.ok(LIBRARY.includes('const DB_VERSION = 3'));
    assert.ok(LIBRARY.includes("const OCR_STORE = 'ocrText'"));
    assert.ok(LIBRARY.includes('async getOcrText(bookId, page)'));
    assert.ok(LIBRARY.includes('async setOcrText(bookId, page, result)'));
    assert.ok(LIBRARY.includes('[STORE_NAME, FILE_STORE, OCR_STORE]'));
    assert.ok(SCRIPT.includes('this.#renderTextLayer(page, viewport, wrapper, pageNum)'));
    assert.ok(SCRIPT.includes('window.BookOcr?.needsOcr(textContent.items)'));
    assert.ok(SCRIPT.includes('window.BookOcr?.effectivePageText'));
    assert.ok(SCRIPT.includes('renderOcrOverlay('));
    assert.ok(SCRIPT.includes('recognizeCurrentPage()'));
    assert.ok(SCRIPT.includes('#autoOcrForPage('));
    assert.ok(SCRIPT.includes('this.#ocrScannedPages.add(pageNum)'));
    assert.ok(SCRIPT.includes('startOcr()'));
    assert.ok(TOOLBAR.includes('data-action="ocr-page"'));
    assert.ok(TOOLBAR.includes('recognizeCurrentPage?.()'));
    assert.ok(HTML.includes('libs/ocr/tesseract.min.js'));
    assert.ok(HTML.includes('ocr/ocr-manager.js'));
    assert.ok(HTML.includes('ocr/ocr-overlay.js'));
    assert.ok(HTML.includes('ocr/ocr-correct.js'));
    assert.ok(SCRIPT.includes('BookOcrCorrection'));
    assert.ok(SCRIPT.includes('addOcrWords'));
    assert.ok(HTML.includes("'wasm-unsafe-eval'"));
    for (const f of [
        'libs/ocr/tesseract.min.js', 'libs/ocr/worker.min.js',
        'libs/ocr/tesseract-core-lstm.wasm.js', 'libs/ocr/tesseract-core-lstm.wasm',
        'libs/ocr/lang/tur.traineddata.gz', 'docs/OCR_DESIGN.md',
        'src/renderer/ocr/ocr-correct.js',
    ]) {
        assert.ok(fs.existsSync(path.join(ROOT, f)), f + ' eksik');
    }
    assert.ok(read('NOTICE.md').includes('Tesseract.js'));
});

test('K4: will-navigate ve güvenli harici açma', () => {
    assert.ok(MAIN.includes("contents.on('will-navigate'"));
    assert.ok(MAIN.includes('openExternalSafe(url)'));
});

test('K1: arama paneli DOM API ile kuruluyor (innerHTML yok)', () => {
    assert.ok(TOOLBAR.includes('#makeTextSpan'));
    assert.ok(TOOLBAR.includes('textContent = text'));
    const panelBlock = TOOLBAR.slice(TOOLBAR.indexOf('#populateResultsPanel'), TOOLBAR.indexOf('#makeTextSpan'));
    assert.ok(!panelBlock.includes('item.innerHTML'));
    assert.ok(!panelBlock.includes('list.innerHTML'));
});

test('K2: EPUB açıklaması sanitize ediliyor, TOC kaçışlanıyor', () => {
    assert.ok(SCRIPT.includes('sanitizeEpubHtml(metadata.description)'));
    assert.ok(SCRIPT.includes('typeof sanitizeHtml !== \'function\''));
    assert.ok(SCRIPT.includes('a.textContent = "\\u00A0".repeat'));
    assert.ok(LIBRARY.includes('libEscapeHtml(book.title)'));
});

// ============================================================
// KONUM / VURGU / ARAYÜZ
// ============================================================

test('K5/K6: vurgular kimlik sonrası yükleniyor, konum kuyruklanıyor', () => {
    const loadIdx = SCRIPT.indexOf('this.#bookId = bookId;');
    const highIdx = SCRIPT.indexOf('this.#loadHighlights();');
    assert.ok(loadIdx < highIdx, 'loadHighlights bookId atamasından önce olmamalı');
    assert.ok(SCRIPT.includes('#queuePositionSave(this.#currentBook.id'));
    assert.ok(SCRIPT.includes('this.#library.updateBookPosition(pending.bookId, pending.position)'));
});

test('F1/Y5: EPUB cfi kaydı ve geri yükleme', () => {
    assert.ok(read('src/main/toml.js').includes('last_cfi: b.last_cfi'));
    assert.ok(MAIN.includes('last_cfi = "'));
    assert.ok(LIBRARY.includes('last_cfi: book.lastPosition?.cfi'));
    assert.ok(LIBRARY.includes('cfi: result.book.last_cfi'));
    assert.ok(SCRIPT.includes("tomlPosition && (tomlPosition.page || tomlPosition.cfi)"));
    assert.ok(SCRIPT.includes('#queuePositionSave(activeBook.id, { cfi: pos.cfi })'));
});

test('Y2: açılış dosyası kuyruğu ve tek örnek kilidi', () => {
    assert.ok(MAIN.includes('const pendingOpenFiles = []'));
    assert.ok(MAIN.includes('function flushPendingOpenFiles()'));
    assert.ok(MAIN.includes("app.requestSingleInstanceLock()"));
    assert.ok(MAIN.includes("app.on('second-instance'"));
    assert.ok(MAIN.includes("on('did-finish-load', () => flushPendingOpenFiles())"));
    assert.ok(SCRIPT.includes('this.ready = this.#init()'));
    assert.ok(SCRIPT.includes('await window.bookReaderApp?.ready;'));
});

test('Y7/Y8: kısayollar tek yerde ve input koruması', () => {
    assert.ok(PRELOAD.includes('toggleFullscreen:'));
    assert.ok(MAIN.includes("ipcMain.handle('toggle-fullscreen'"));
    assert.ok(TOOLBAR.includes("e.key === 'Escape'"));
    assert.ok(SCRIPT.includes('if (isTypingTarget(e.target)) return;'));
    // BookReaderApp artık zoom/döndürme kısayollarını dinlemiyor
    const listener = SCRIPT.slice(SCRIPT.indexOf("document.body.addEventListener('keydown'"));
    const block = listener.slice(0, listener.indexOf('// Initialize PDF viewer'));
    assert.ok(!block.includes('zoomIn()'));
    assert.ok(!block.includes('rotateRight()'));
});

test('Y14: çok satırlı vurgu geri yükleme (sayfa genelinde, grup bazlı)', () => {
    assert.ok(SCRIPT.includes('this.#highlights.push({ page: pageNum, text: wrappedText, groupId, color, label })'));
    // Eski kelime kelime arama algoritması yerini sayfa genelinde, boşlukları yok sayan aramaya bıraktı
    assert.ok(RESTORE.includes("const needle = trLower(String(text || '')).replace(/\\s+/g, '');"));
    assert.ok(RESTORE.includes("textLayer.querySelectorAll('span.user-highlight')"));
    assert.ok(RESTORE.includes('const { pos, lower } = buildModel();'));
    assert.ok(RESTORE.includes('highlight.dataset.group = gid'));
    assert.ok(!SCRIPT.includes('trLower(text).split(/\\s+/)'));
});

test('vurgu silme: cümle tek grup olarak siliniyor', () => {
    assert.ok(SCRIPT.includes('const groupId = `h-${Date.now()}'));
    assert.ok(SCRIPT.includes('highlight.dataset.group = groupId'));
    assert.ok(SCRIPT.includes('this.#highlights.push({ page: pageNum, text: wrappedText, groupId, color, label })'));
    assert.ok(SCRIPT.includes('#deleteHighlightGroup(groupId, pageNum)'));
    assert.ok(SCRIPT.includes('querySelectorAll(`.user-highlight[data-group="${groupId}"]`)'));
    assert.ok(SCRIPT.includes('h.groupId !== groupId'));
    assert.ok(RESTORE.includes('highlight.dataset.group = gid'));
});

test('Y12/Y13/Y15: sıfırlama, kilit ve iptal', () => {
    assert.ok(SCRIPT.includes('this.#rotation = 0; // Y12'));
    assert.ok(SCRIPT.includes('this._zoomPending = true'));
    assert.ok(SCRIPT.includes('} finally {'));
    assert.ok(SCRIPT.includes('const loadToken = ++this.#loadToken'));
});

// ============================================================
// RENDER / PERFORMANS (R1-R8)
// ============================================================

test('R1: açılışta lazy render, tüm sayfalar eager değil', () => {
    assert.ok(SCRIPT.includes('this.#pageSizes = []'));
    assert.ok(SCRIPT.includes('await this.#renderVisiblePages();'));
    assert.ok(!SCRIPT.includes('lazy rendering would be better but this is simpler'));
});

test('R2: uzak sayfaların canvas belleği serbest bırakılıyor', () => {
    assert.ok(SCRIPT.includes('rect.bottom < containerRect.top - 1500'));
    assert.ok(SCRIPT.includes('el.innerHTML = \'\''));
});

test('R3/R4/R5: DPR, gerçek placeholder ve text layer boyutu', () => {
    assert.ok(SCRIPT.includes('Math.min(window.devicePixelRatio || 1, 2)'));
    assert.ok(SCRIPT.includes('canvas.width = Math.floor(viewport.width * outputScale)'));
    assert.ok(!SCRIPT.includes('min-height: 500px'));
    assert.ok(SCRIPT.includes('textLayerDiv.style.width = `${viewport.width}px`'));
    assert.ok(SCRIPT.includes('textLayerDiv.style.height = `${viewport.height}px`'));
});

test('R6: arama vurguları yeniden render sonrası korunuyor', () => {
    assert.ok(SCRIPT.includes('#applySearchHighlightsToPage(pageNum)'));
    assert.ok(SCRIPT.includes('this.#activeSearch = results && results.length'));
    assert.ok(SCRIPT.includes('this.#activeSearch = null; // R6'));
});

test('Sidebar: içindekiler, arama, bilgi ve ayarlar ayrı sekmeler', () => {
    assert.ok(HTML.includes('data-tab="toc" class="item active"'));
    assert.ok(HTML.includes('class="tab search hidden"'));
    assert.ok(HTML.includes('class="tab info hidden"'));
    assert.ok(HTML.includes('class="tab settings hidden"'));
    assert.ok(SCRIPT.includes('function bindSidebarTabs()'));
    assert.ok(SCRIPT.includes('function activateSidebarTab(tabName)'));
    assert.ok(SCRIPT.includes('activateSidebarTab(el.dataset.tab)'));
    assert.ok(SCRIPT.includes('book.totalPages = metadata.totalPages;'));
});

test('HR-03: library.toml atomik yazım, yedek ve kurtarma', () => {
    assert.ok(MAIN.includes('function atomicWriteToml(filePath, content)'));
    assert.ok(MAIN.includes('fs.renameSync(tmp, filePath)'));
    assert.ok(MAIN.includes('function safeReadBooksToml(filePath)'));
    assert.ok(MAIN.includes("require('./recovery.js')"));
    assert.ok(MAIN.includes('recoverLibraryToml({ fs, path, getUserDataDir, validateBooksToml })'));
    assert.ok(MAIN.includes('atomicWriteToml(metadataFile, tomlContent)'));
    assert.ok(MAIN.includes('atomicWriteToml(metadataFile, out)'));
    assert.ok(!MAIN.includes('fs.writeFileSync(metadataFile, tomlContent'));
});

test('Arama günlüğü: sayısal doğrulama, kırpma, saklama sınırı ve gizlilik', () => {
    assert.ok(MAIN.includes('MAX_SEARCH_LOGS = 100'));
    assert.ok(MAIN.includes('function pruneSearchLogs(dir)'));
    assert.ok(MAIN.includes('function readSearchLogSettings()'));
    assert.ok(MAIN.includes("ipcMain.handle('clear-search-logs'"));
    assert.ok(MAIN.includes("ipcMain.handle('set-search-log-settings'"));
    assert.ok(MAIN.includes('escapeTomlString(String(result.text).substring(0, 150))'));
    assert.ok(!MAIN.includes('escapeTomlString(result.text).substring(0, 150)'));
    assert.ok(PRELOAD.includes('getSearchLogSettings:'));
    assert.ok(PRELOAD.includes('clearSearchLogs:'));
    assert.ok(HTML.includes('id="search-log-enabled"'));
    assert.ok(HTML.includes('id="clear-search-logs"'));
    assert.ok(SCRIPT.includes('#bindSearchLogSettings()'));
});

test('HR-02: arama günlüğü Türkçe duyarlı küçültme kullanıyor', () => {
    assert.ok(MAIN.includes("require('../shared/text.js')"));
    assert.ok(MAIN.includes('const queryLower = trLower(query)'));
    assert.ok(MAIN.includes('trLower(result.text).includes(queryLower)'));
    assert.ok(MAIN.includes('trLower(data.query)'));
    assert.ok(!MAIN.includes('result.text.toLowerCase().includes(data.query.toLowerCase())'));
});

test('CSP: satır içi betik/stil kalmadı', () => {
    assert.ok(!HTML.includes("script-src 'self' 'unsafe-inline'"));
    assert.ok(HTML.includes("style-src-attr 'unsafe-inline'"));
    assert.ok(HTML.includes("style-src-elem 'self' app:"));
    assert.ok(HTML.includes("base-uri 'self' app: blob:"));
    assert.ok(!HTML.includes('<script>'));
    assert.ok(!HTML.includes('<script type="module">'));
    assert.ok(!HTML.includes('style="'));
    assert.ok(HTML.includes('src="service-worker.js"'));
    assert.ok(HTML.includes('src="stream-polyfill.js"'));
    assert.ok(HTML.includes('src="pdfjs-init.js"'));
    assert.ok(STYLE.includes('font-size.chip[data-value="8pt"]'));
    assert.ok(STYLE.includes('#pdf-container { overflow-y: auto; }'));
});

test('Arama sonuçlarını MD/CSV dışa aktarma', () => {
    assert.ok(MAIN.includes("ipcMain.handle('export-search-results'"));
    assert.ok(PRELOAD.includes('exportSearchResults:'));
    assert.ok(HTML.includes('data-search-nav="export-md"'));
    assert.ok(HTML.includes('data-search-nav="export-csv"'));
    assert.ok(HTML.includes('../shared/search-export.js'));
    assert.ok(TOOLBAR.includes('exportSearchResults(format'));
    assert.ok(SCRIPT.includes("action === 'export-csv'"));
});

test('Çok dilli OCR dili seçimi', () => {
    assert.ok(HTML.includes('../shared/ocr-languages.js'));
    assert.ok(TOOLBAR.includes('id="ocr-language-select"'));
    assert.ok(TOOLBAR.includes('ocr-language-change'));
    assert.ok(SCRIPT.includes('setOcrLanguage(code)'));
    assert.ok(SCRIPT.includes('SharedOcrLanguages.cacheBookId'));
    assert.ok(fs.existsSync(path.join(ROOT, 'libs', 'ocr', 'lang', 'eng.traineddata.gz')));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'shared', 'ocr-languages.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'ocr-languages.test.js')));
});

test('Sesli okuma (TTS) kontrolleri', () => {
    assert.ok(HTML.includes('../shared/tts.js'));
    assert.ok(HTML.includes('id="tts-play"'));
    assert.ok(HTML.includes('id="tts-stop"'));
    assert.ok(HTML.includes('class="tts-status"'));
    assert.ok(SCRIPT.includes('SharedTts.speechChunks'));
    assert.ok(SCRIPT.includes('SharedTts.pickVoice'));
    assert.ok(SCRIPT.includes('getCurrentPageText()'));
    assert.ok(SCRIPT.includes('const ocr = await this.#ocr.getCached(this.#ocrBookId(), this.#currentPage)'));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'shared', 'tts.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'tts.test.js')));
});

test('EPUB font ayarları kitap CSS’ini ezer', () => {
    assert.ok(SCRIPT.includes('body, body * { font-family:'));
    assert.ok(SCRIPT.includes('body, body * { font-size:'));
    assert.ok(SCRIPT.includes('body, body * { line-height:'));
});

test('EPUB ekran okuyucu erişilebilirliği', () => {
    assert.ok(HTML.includes('../shared/epub-a11y.js'));
    assert.ok(HTML.includes('id="skip-to-content"'));
    assert.ok(HTML.includes('aria-live="polite"'));
    assert.ok(HTML.includes('aria-label="EPUB kitap içeriği"'));
    assert.ok(STYLE.includes('.skip-link:focus'));
    assert.ok(SCRIPT.includes('SharedEpubA11y.iframeAttributes'));
    assert.ok(SCRIPT.includes('SharedEpubA11y.focusTarget'));
    assert.ok(SCRIPT.includes('aria-current'));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'shared', 'epub-a11y.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'epub-a11y.test.js')));
});

test('PDF Bilgi sekmesi alanları', () => {
    assert.ok(HTML.includes('../shared/book-info.js'));
    assert.ok(HTML.includes('class="info-details"'));
    assert.ok(STYLE.includes('.info .info-details'));
    assert.ok(SCRIPT.includes('SharedBookInfo.pdfRows'));
    assert.ok(SCRIPT.includes('#populatePdfInfoDetails'));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'shared', 'book-info.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'book-info.test.js')));
});

test('Vurgu rengi, etiket ve renk filtresi', () => {
    assert.ok(HTML.includes('../shared/highlight-colors.js'));
    assert.ok(HTML.includes('id="highlight-label-input"'));
    assert.ok(HTML.includes('data-color="green"'));
    assert.ok(HTML.includes('../shared/highlight-restore.js'));
    assert.ok(SCRIPT.includes('SharedHighlightRestore.applyStoredHighlights'));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'shared', 'highlight-restore.js')));
    assert.ok(HTML.includes('data-filter="pink"'));
    assert.ok(STYLE.includes('span.user-highlight.color-green'));
    assert.ok(SCRIPT.includes('SharedHighlightColors.normalize(this.#activeColor)'));
    assert.ok(SCRIPT.includes('SharedHighlightColors.filter(this.#highlights'));
    assert.ok(SCRIPT.includes('color: rect.color'));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'shared', 'highlight-colors.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'highlight-colors.test.js')));
});

test('Vurguları PDF’e gömerek dışa aktarma', () => {
    assert.ok(MAIN.includes("ipcMain.handle('export-annotated-pdf'"));
    assert.ok(PRELOAD.includes('exportAnnotatedPdf:'));
    assert.ok(HTML.includes('id="export-annotated-pdf-btn"'));
    assert.ok(HTML.includes('notes-status'));
    assert.ok(SCRIPT.includes('exportAnnotatedPdf()'));
    assert.ok(SCRIPT.includes('SharedPdfAnnotations.findRects'));
    assert.ok(HTML.includes('../shared/pdf-annotations.js'));
    assert.ok(SCRIPT.includes('this.#sourceBytes'));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'main', 'annotated-pdf.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'annotated-pdf.test.js')));
});

test('Vurgu notları: rozet, düzenleyici ve sidebar listesi', () => {
    assert.ok(HTML.includes('data-tab="notes"'));
    assert.ok(HTML.includes('id="note-input"'));
    assert.ok(HTML.includes('id="note-save-btn"'));
    assert.ok(HTML.includes('../shared/notes.js'));
    assert.ok(RESTORE.includes('highlight-note-badge'));
    assert.ok(SCRIPT.includes('#openNoteEditor(groupId, isNew = false)'));
    assert.ok(SCRIPT.includes('#saveNoteFromInput()'));
    assert.ok(SCRIPT.includes('#renderNotesPanel()'));
    assert.ok(SCRIPT.includes('SharedNotes.setNote(this.#highlights, groupId, input.value)'));
    assert.ok(STYLE.includes('.highlight-note-badge'));
});

test('Güncelleme iskeleti: kapalı varsayılan, platform hedefleri', () => {
    assert.ok(MAIN.includes("ipcMain.handle('check-for-updates'"));
    assert.ok(MAIN.includes("ipcMain.handle('install-update'"));
    assert.ok(MAIN.includes('process.env.UPDATE_FEED_URL'));
    assert.ok(PRELOAD.includes('checkForUpdates:'));
    assert.ok(HTML.includes('check-updates-btn'));
    assert.ok(SCRIPT.includes('#bindUpdateButtons()'));
    assert.ok(PKG.build.win && PKG.build.win.target === 'nsis');
    assert.ok(PKG.build.mac && PKG.build.mac.target === 'dmg');
    assert.ok(PKG.dependencies['electron-updater']);
});

test('Erişilebilirlik: sekme rolleri, ARIA durumu ve klavye', () => {
    assert.ok(HTML.includes('role="tablist"'));
    assert.ok(HTML.includes('role="tab"'));
    assert.ok(HTML.includes('role="tabpanel"'));
    assert.ok(HTML.includes('aria-selected="true"'));
    assert.ok(HTML.includes('aria-label="İçindekiler"'));
    assert.ok(HTML.includes('aria-label="Ara"'));
    assert.ok(HTML.includes('../shared/tabs.js'));
    assert.ok(SCRIPT.includes('list.addEventListener(\'keydown\''));
    assert.ok(SCRIPT.includes("e.key === 'ArrowRight'"));
    assert.ok(SCRIPT.includes('SharedTabs.activateTab(document, tabName)'));
    assert.ok(STYLE.includes(':focus-visible'));
});

test('Yedek alma ve geri yükleme akışı', () => {
    assert.ok(MAIN.includes("ipcMain.handle('backup-save'"));
    assert.ok(MAIN.includes("ipcMain.handle('backup-open'"));
    assert.ok(PRELOAD.includes('backupSave:'));
    assert.ok(PRELOAD.includes('function base64ToArrayBuffer'));
    assert.ok(!PRELOAD.includes("require('../shared/base64.js')"),
        'sandboxed preload yerel modül require edemez');
    assert.ok(LIBRARY.includes('backup-export-btn'));
    assert.ok(LIBRARY.includes('getAllOcrText()'));
    assert.ok(LIBRARY.includes('restoreOcrText(entries)'));
    assert.ok(SCRIPT.includes('#exportBackup()'));
    assert.ok(SCRIPT.includes('#importBackupFile(file)'));
    assert.ok(SCRIPT.includes('SharedBackup.prepareImport('));
    assert.ok(SCRIPT.includes('if (!result?.success)'));
    assert.ok(SCRIPT.includes('const rollback = async () =>'));
    assert.ok(SCRIPT.includes('lib.getBookMetaSnapshot(plan.ids)'));
    assert.ok(SCRIPT.includes('lib.restoreBookMetaSnapshot(metaSnapshot, plan.ids)'));
    assert.ok(SCRIPT.includes('lib.getOcrTextEntries(ocrKeys)'));
    assert.ok(SCRIPT.includes('lib.deleteOcrKeys(ocrKeys)'));
    assert.ok(SCRIPT.includes('önceki durum geri yüklendi'));
    assert.ok(SCRIPT.includes('lib.restoreBookMeta(meta)'));
    assert.ok(SCRIPT.includes('kitap dosyası yedekte yok'));
    assert.ok(LIBRARY.includes('async restoreBookMeta(meta)'));
    assert.ok(LIBRARY.includes('async attachBookFile(id, data)'));
    assert.ok(LIBRARY.includes('id="backup-full-btn"'));
    assert.ok(LIBRARY.includes('id="backup-encrypt-check"'));
    assert.ok(LIBRARY.includes('id="backup-password"'));
    assert.ok(SCRIPT.includes('SharedBackupCrypto.encryptObject'));
    assert.ok(SCRIPT.includes('SharedBackupCrypto.decryptEnvelope'));
    assert.ok(HTML.includes('../shared/backup-crypto.js'));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'shared', 'backup-crypto.js')));
    assert.ok(SCRIPT.includes('async #sha256(buffer)'));
    assert.ok(SCRIPT.includes('arrayBufferToBase64(buffer)'));
    assert.ok(SCRIPT.includes('SHA-256 uyuşmadı'));
    assert.ok(SCRIPT.includes('SharedBackup.validateBackupSize(totalBytes)'));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'backup-large.test.js')));
    assert.ok(SCRIPT.includes('await lib.attachBookFile(id, buffer)'));
    assert.ok(HTML.includes('../shared/backup.js'));
});

test('TOML bozuk algılama ve yedekten kurtarma', () => {
    assert.ok(TOML.includes('function validateBooksToml'));
    assert.ok(MAIN.includes('validateBooksToml(content)'));
    assert.ok(RECOVERY.includes('validateBooksToml(fs.readFileSync(file'));
    assert.ok(RECOVERY.includes('validateBooksToml(fs.readFileSync(bak'));
    assert.ok(MAIN.includes("ipcMain.handle('load-book-metadata'"));
    assert.ok(LIBRARY.includes('TOML konumu okunamadı'));
});

test('Yedek dışa aktarma bozuk/boş kitaplığı reddeder', () => {
    assert.ok(SCRIPT.includes('if (!meta?.success)'));
    assert.ok(SCRIPT.includes('meta.books.some(book => !book?.id)'));
    assert.ok(SCRIPT.includes('Yedeklenecek kitap yok; dosya oluşturulmadı'));
});

test('Kitap silme iki depoda tutarlı ve hata bildirimi açık', () => {
    assert.ok(LIBRARY.includes('TOML kaydı silinemedi'));
    assert.ok(LIBRARY.includes('await this.deleteBook(id)'));
    assert.ok(LIBRARY.includes('Kitap silinemedi:'));
    assert.ok(LIBRARY.includes('#getOcrEntriesFor(key)'));
    assert.ok(!LIBRARY.includes('window.BookLibrary'), 'kullanılmayan global köprü kalmamalı');
});

test('EPUB araması PDF ile aynı vurgu/sayaç/gezinme davranışında', () => {
    assert.ok(SCRIPT.includes('navigateSearchResult(direction)'));
    assert.ok(SCRIPT.includes('clearSearchHighlights()'));
    assert.ok(SCRIPT.includes('SearchHighlight.highlightOccurrence(doc.body'));
    assert.ok(SCRIPT.includes('this.#searchQuery = query;'));
    assert.ok(SCRIPT.includes('SharedNavigation.nextIndex(this.#searchIndex'));
    assert.ok(SCRIPT.includes('window.ePubViewer?.doSearchNav?.(-1)'));
    assert.ok(HTML.includes('../shared/navigation.js'));
    assert.ok(STYLE.includes('.epub-search-highlight'));
});

test('Büyük PDF araması: ilerleme, iptal ve metin önbelleği', () => {
    assert.ok(SCRIPT.includes('SharedSearchPages.searchPages'));
    assert.ok(HTML.includes('../shared/search-pages.js'));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'fixtures', 'search-oracle.json')));
    assert.ok(PKG.scripts.test.includes('test/search-oracle.test.js'));
    const shared = fs.readFileSync(path.join(ROOT, 'src', 'shared', 'search-pages.js'), 'utf8');
    assert.ok(shared.includes('signal = null,'));
    assert.ok(shared.includes('onProgress = null,'));
    assert.ok(shared.includes('textCache.get(pageNum)'));
    assert.ok(shared.includes('onProgress?.({ done: pageNum'));
    assert.ok(shared.includes("new DOMException('Arama iptal edildi', 'AbortError')"));
    assert.ok(TOOLBAR.includes('new AbortController()'));
    assert.ok(TOOLBAR.includes('cancelSearch()'));
    assert.ok(HTML.includes('data-search-nav="cancel"'));
});

test('Arama yalnızca sağ kenar menüsünde', () => {
    assert.ok(!TOOLBAR.includes('toolbar-search-input'));
    assert.ok(!TOOLBAR.includes('search-results-panel'));
    assert.ok(!TOOLBAR.includes('data-action="perform-search"'));
    assert.ok(HTML.includes('data-search-nav="prev"'));
    assert.ok(HTML.includes('data-search-nav="next"'));
    assert.ok(HTML.includes('data-search-nav="clear"'));
    assert.ok(HTML.includes('class="search-results"'));
    assert.ok(TOOLBAR.includes("document.querySelector('.sidebar .search-results')"));
    assert.ok(TOOLBAR.includes('nextResult()'));
    assert.ok(TOOLBAR.includes('prevResult()'));
    assert.ok(TOOLBAR.includes('clearSearch()'));
    assert.ok(SCRIPT.includes('this.#pdfToolbar?.prevResult?.()'));
    assert.ok(SCRIPT.includes('this.#currentFormat = format;'));
});

test('PDF araması: tekrarlar ayrı vurgulanır ve gezinme sırayı izler', () => {
    assert.ok(SCRIPT.includes('window.SearchHighlight?.highlightOccurrence'));
    assert.ok(HTML.includes('search-highlight.js'));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'renderer', 'search-highlight.js')));
    assert.ok(!fs.existsSync(path.join(ROOT, 'test', 'duplicate-highlight.test.js')));
    assert.ok(SCRIPT.includes('#highlightTextInLayer(textLayer, text, occurrence = 0)'));
    assert.ok(SCRIPT.includes('this.#highlightTextInLayer(textLayer, searchText, matchIdx)'));
    assert.ok(SCRIPT.includes('scrollToSearchResult(pageNum, searchText, occurrence = 0)'));
    assert.ok(SCRIPT.includes('SharedSearchScroll.scrollToSearchResult'));
    assert.ok(HTML.includes('../shared/search-scroll.js'));
    assert.ok(STYLE.includes('span.search-highlight.is-active'));
    assert.ok(fs.readFileSync(path.join(ROOT, 'src', 'shared', 'search-scroll.js'), 'utf8')
        .includes('matches[Math.min(occurrence, matches.length - 1)]'));
    assert.ok(TOOLBAR.includes('.filter(r => r.page === result.page && r.text === result.text).length'));
});

test('Zoom sonrası aktif sayfa boş kalmıyor', () => {
    assert.ok(SCRIPT.includes('SharedPagination.shouldRenderPage(isVisible, pageNum, activePage)'));
    assert.ok(HTML.includes('../shared/pagination.js'));
    assert.ok(SCRIPT.includes('this.#pagesRendered.add(pageNum);'));
    assert.ok(SCRIPT.includes('if (!this._rerendering) this.#renderVisiblePages();'));
});

test('R8: PDF toolbar ayrı satır, sonuçlar sidebar', () => {
    assert.ok(HTML.includes('<div class="bar pdf-bar">'));
    assert.ok(STYLE.includes('.app .bar.pdf-bar:has(#pdf-toolbar[hidden])'));
    assert.ok(STYLE.includes('.app .sidebar .search-results .pdf-toolbar__result-item'));
});

// ============================================================
// ÖZELLİKLER (F1-F7, D1-D12)
// ============================================================

test('F3/F4/F5/F6: tam ekran, Esc, ilerleme, sürükle-bırak', () => {
    assert.ok(MAIN.includes("ipcMain.handle('toggle-fullscreen'"));
    assert.ok(SCRIPT.includes('window.electronAPI?.toggleFullscreen'));
    assert.ok(TOOLBAR.includes("e.key === 'Escape'"));
    assert.ok(LIBRARY.includes('class="book-progress"'));
    assert.ok(LIBRARY.includes('e.dataTransfer?.files'));
    assert.ok(STYLE.includes('#library-view.drop-active'));
});

test('F7/Y3: yazdırma ana süreçte', () => {
    assert.ok(MAIN.includes("ipcMain.handle('print-pdf'"));
    assert.ok(MAIN.includes('mainWindow.webContents.print('));
    assert.ok(PRELOAD.includes('printPdf:'));
    assert.ok(SCRIPT.includes('window.electronAPI?.printPdf'));
});

test('D1/D2/D11: silme tutarlılığı, addedAt, ürün adı', () => {
    assert.ok(MAIN.includes("ipcMain.handle('delete-book-metadata'"));
    assert.ok(LIBRARY.includes('deleteBookMetadata(String(key))'));
    assert.ok(SCRIPT.includes('addedAt: Date.now()'));
    assert.ok(MAIN.includes('BookReader Hakkında'));
    assert.ok(HTML.includes('<strong id="app-version">BookReader</strong>'));
    assert.ok(SCRIPT.includes('getAppVersion?.()'));
});

test('kenar menüsü: kapatma, PDF araması ve mod bazlı sekmeler', () => {
    assert.ok(SCRIPT.includes("e.target === wrapper"));
    assert.ok(SCRIPT.includes('classList.add(\'out\')'));
    assert.ok(SCRIPT.includes('prepareSidebar(activeTab)'));
    assert.ok(SCRIPT.includes('this.#pdfToolbar?.searchInPdf?.(q)'));
    assert.ok(TOOLBAR.includes('searchInPdf(query)'));
    assert.ok(STYLE.includes('body.sidebar-pdf-mode .tab-list .item[data-tab="settings"]'));
});

test('sidebar arama: PDF modunda EPUB handler tetiklenmiyor', () => {
    assert.ok(SCRIPT.includes("if (document.body.classList.contains('sidebar-pdf-mode')) return;"));
    assert.ok(SCRIPT.includes("document.body.classList.toggle('sidebar-pdf-mode', isPdf)"));
    assert.ok(SCRIPT.includes("set('.title', b.title)"));
});

test('kenar menüsü düğmesi: inline onclick yok, JS listener var', () => {
    assert.ok(!HTML.includes('onclick="ePubViewer.doSidebar()"'));
    assert.ok(HTML.includes('id="sidebar-toggle-btn"'));
    assert.ok(SCRIPT.includes("getElementById('sidebar-toggle-btn')?.addEventListener('click'"));
    assert.ok(SCRIPT.includes('window.ePubViewer.doSidebar();'));
    assert.ok(STYLE.includes('.app.mode-pdf .sidebar-button'));
});

test('PDF outline: içindekiler destekleniyor', () => {
    assert.ok(SCRIPT.includes('this.#pdf.getOutline()'));
    assert.ok(SCRIPT.includes('#renderPdfOutline(outline)'));
    assert.ok(SCRIPT.includes('getPdfDocument()'));
});

test('kütüphane arama ve sıralama', () => {
    // Arama/sıralama UI'si library.js tarafından dinamik üretiliyor
    assert.ok(LIBRARY.includes('id="library-search"'));
    assert.ok(LIBRARY.includes('id="library-sort"'));
    assert.ok(LIBRARY.includes("toLocaleLowerCase('tr-TR')"));
    assert.ok(LIBRARY.includes("sort === 'title'"));
});

test('son açılanlar ve vurgu dışa aktarma', () => {
    assert.ok(SCRIPT.includes("Storage.set('recent-books'"));
    assert.ok(LIBRARY.includes("localStorage.getItem('recent-books')"));
    assert.ok(SCRIPT.includes('exportHighlights()'));
    assert.ok(TOOLBAR.includes("data-action=\"export-highlights\""));
});

test('PDF sidebar arama: format atandıktan sonra bağlanıyor', () => {
    const fmtIdx = SCRIPT.indexOf('this.#currentFormat = book.format;');
    const prepIdx = SCRIPT.indexOf('this.prepareSidebar(document.querySelector', fmtIdx);
    assert.ok(fmtIdx > 0 && prepIdx > fmtIdx, 'prepareSidebar format atamasından sonra çağrılmalı');
    assert.ok(SCRIPT.includes('searchBtn._pdfBound'));
    assert.ok(SCRIPT.includes('this.#pdfToolbar?.searchInPdf?.(q)'));
});

test('kapak blob URL yerine data URL (app:// blob sorunu)', () => {
    assert.ok(LIBRARY.includes('#blobToDataUrl(blob)'));
    assert.ok(LIBRARY.includes('data:${blob.type'));
    assert.ok(!LIBRARY.includes('URL.createObjectURL(book.coverBlob)'));
    assert.ok(LIBRARY.includes('Promise.all(books.map(book => this.#createBookCard(book)))'));
});

test('fare ile sayfa sürükleme (pan / el işareti)', () => {
    assert.ok(SCRIPT.includes('#setupPan()'));
    assert.ok(SCRIPT.includes("e.button !== 1"));
    assert.ok(SCRIPT.includes("this.#panMode || onEmpty"));
    assert.ok(SCRIPT.includes('togglePanMode()'));
    assert.ok(TOOLBAR.includes('data-action="pan-mode"'));
    assert.ok(STYLE.includes('.pdf-container.pdf-pan-mode { cursor: grab;'));
    assert.ok(STYLE.includes('cursor: grabbing'));
});

test('AnnotationLayer + cMap/standardFont + güvenli harici link', () => {
    assert.ok(SCRIPT.includes('cMapUrl:'));
    assert.ok(SCRIPT.includes('cMapPacked: true'));
    assert.ok(SCRIPT.includes('standardFontDataUrl:'));
    assert.ok(SCRIPT.includes('new window.pdfjsLib.AnnotationLayer'));
    assert.ok(SCRIPT.includes('page.getAnnotations({ intent: \'display\' })'));
    assert.ok(PRELOAD.includes('openExternal:'));
    assert.ok(MAIN.includes("ipcMain.handle('open-external-safe'"));
    assert.ok(SCRIPT.includes("annotationStorage: this.#pdf?.annotationStorage"));
    assert.ok(SCRIPT.includes('renderForms: true'));
    assert.ok(SCRIPT.includes("this.#annotationLayers.get(pageNum)?.remove?.();"));
    assert.ok(SCRIPT.includes('this.#annotationLayers.delete(pageNum);'));
    assert.ok(STYLE.includes('.annotationLayer'));
    assert.ok(fs.existsSync(path.join(ROOT, 'libs/cmaps')));
    assert.ok(fs.existsSync(path.join(ROOT, 'libs/standard_fonts')));
});

test('PDF gece modu', () => {
    assert.ok(SCRIPT.includes('toggleNightMode()'));
    assert.ok(STYLE.includes('pdf-night-mode .pdf-page'));
    assert.ok(TOOLBAR.includes('data-action="night-mode"'));
});

// ============================================================
// BUILD / YAPILANDIRMA
// ============================================================

test('package.json test scripti tüm test dosyalarını çalıştırıyor', () => {
    assert.ok(PKG.scripts.test.includes('unit.test.js'));
    assert.ok(PKG.scripts.test.includes('toml.test.js'));
    assert.ok(PKG.scripts.test.includes('features.test.js'));
    assert.ok(PKG.scripts.test.includes('test_library.js'));
    assert.ok(PKG.scripts.test.includes('test_highlights.js'));
    assert.ok(PKG.scripts.test.includes('test_main.js'));
});

test('index.html eksik polyfill referansı içermiyor', () => {
    assert.ok(!HTML.includes('polyfills/'));
});

test('GitHub bağlantıları kaldırıldı', () => {
    assert.ok(!MAIN.includes('github.com'));
    assert.ok(!HTML.includes('github.com'));
});

test('appimage build yapılandırması geçerli', () => {
    assert.ok(PKG.build.appId);
    assert.equal(PKG.build.productName, 'ePubViewer');
    assert.deepEqual(PKG.build.linux.target, ['AppImage']);
});

test('CI publish girişimi kapalı ve macOS simgesi yeterli', () => {
    // Linux tek komut, Windows/macOS matrix tek komut (iki platform).
    assert.ok((CI.match(/--publish never/g) || []).length >= 2, 'her build publish etmemeli');
    assert.ok(CI.includes('windows-latest') && CI.includes('macos-latest'));
    assert.ok(!CI.includes('GH_TOKEN') && !CI.includes('GITHUB_TOKEN'));
    const icon = fs.readFileSync(path.join(ROOT, 'assets', 'icon.png'));
    assert.equal(icon.toString('ascii', 1, 4), 'PNG');
    const width = icon.readUInt32BE(16);
    const height = icon.readUInt32BE(20);
    assert.ok(width >= 512 && height >= 512, `macOS simgesi çok küçük: ${width}x${height}`);
});
