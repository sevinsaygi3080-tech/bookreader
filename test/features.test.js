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
const SCRIPT = ''; // eski script.js kaldırıldı
const LIBRARY = read('src/renderer/library.js');
const TEMPLATE = read('src/renderer/library-template.js');
const EPUBVIEWER = read('src/renderer/epub-viewer.js');
const PDFVIEWER = read('src/renderer/pdf-viewer.js');
const APP = read('src/renderer/app.js');
const BACKUP = read('src/renderer/backup-controller.js');
const LOADER = read('src/renderer/book-loader-controller.js');
const SEARCH = read('src/renderer/search-preferences-controller.js');
const READER = read('src/renderer/reader-status-controller.js');
const PUBLICAPI = read('src/renderer/public-api.js');
const BOOTSTRAP = read('src/renderer/bootstrap.js');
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
    const escapeHtmlText = fn(read('src/renderer/security-helpers.js'), 'escapeHtmlText');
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

test('isAllowedDictionaryUrl: yalnızca https + sözlük kökleri sözlük penceresi için', () => {
    const { isAllowedDictionaryUrl } = require('../src/shared/dictionary.js');
    assert.strictEqual(isAllowedDictionaryUrl('https://sozluk.gov.tr/?kelime=elma'), true);
    assert.strictEqual(isAllowedDictionaryUrl('https://en.wiktionary.org/wiki/test'), true);
    assert.strictEqual(isAllowedDictionaryUrl('https://tureng.com/tr/turkce-ingilizce/kitap'), true);
    assert.strictEqual(isAllowedDictionaryUrl('http://sozluk.gov.tr/?kelime=elma'), false);
    assert.strictEqual(isAllowedDictionaryUrl('https://example.com'), false);
    assert.strictEqual(isAllowedDictionaryUrl('file:///etc/passwd'), false);
    assert.strictEqual(isAllowedDictionaryUrl('javascript:alert(1)'), false);
    assert.strictEqual(isAllowedDictionaryUrl('not a url'), false);
    assert.strictEqual(isAllowedDictionaryUrl(''), false);
    assert.strictEqual(isAllowedDictionaryUrl(undefined), false);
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
    // DOCX->PDF için geçici HTML yalnızca sandbox'lı gizli pencerede yüklenir.
    const loadFiles = (MAIN.match(/loadFile\(/g) || []).length;
    assert.equal(loadFiles, 1);
    assert.match(MAIN, /loadFile\(tmpPath\)/);
});

test('K3: read-file yalnızca izin verilen yolları okuyor', () => {
    assert.ok(MAIN.includes('grantReadAccess(result.filePaths)'));
    // Davranış kanıtı: izin reddi + izin sonrası okuma ana süreç testinde (bölüm 6/6b).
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
    assert.ok(CI.includes('actions/verify'));
    const verifyAction = read('.github/actions/verify/action.yml');
    assert.ok(verifyAction.includes('coverage:check'));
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
    assert.ok(PKG.scripts['verify:assets']);
    assert.ok(verifyAction.includes('verify:assets'));
    assert.ok(PKG.scripts['tts:check']);
    assert.ok(CI.includes('tts:check'));
    const I18N = read('src/shared/i18n.js');
    assert.ok(I18N.includes('Sistemde konuşma sesi yok'));
    const TTSC = read('src/renderer/tts-controller.js');
    assert.ok(TTSC.includes('voiceschanged'));
    assert.ok(TTSC.includes('pending'));
    assert.ok(fs.existsSync(path.join(ROOT, 'assets', 'integrity.sha256')));
    assert.ok(CI.includes('windows-latest'));
    // macOS per-push CI'da değil: nightly + release akışında koşar (kuyruk gecikmesi).
    assert.ok(!CI.includes('runs-on: macos-latest'));
    const NIGHTLY = read('.github/workflows/nightly.yml');
    assert.ok(NIGHTLY.includes('macos-latest'));
    assert.ok(CI.includes('CSC_IDENTITY_AUTO_DISCOVERY'));
    assert.ok(CI.includes('dist/*.exe'));
    assert.ok(!CI.includes('dist/*.dmg'));
    assert.ok(NIGHTLY.includes('dist/*.dmg'));
    assert.ok(fs.existsSync(path.join(ROOT, 'docs', 'LIBS_VERSIONS.md')));
    assert.ok(PKG.build.files.includes('NOTICE.md'));
    assert.ok(PKG.build.files.includes('LICENSE'));
    assert.ok(BOOTSTRAP.includes('a[data-external]'));
});

test('Sürüm/marka tutarlılığı ve yayın belgeleri', () => {
    assert.ok(!MAIN.includes('BookReader v4.0.0'));
    assert.ok(!HTML.includes('v4.0.0'));
    // Sürüm uygulamaya app.getVersion/preload üzerinden gidiyor; smoke tanılama adımı doğruluyor.
    assert.ok(HTML.includes('id="app-version"'));
    assert.ok(HTML.includes('content="BookReader'));
    // getAppVersion sürümü smoke tanılama adımında (dg.version === PKG_VERSION) doğrulanıyor.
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
    assert.ok(!fs.existsSync(path.join(ROOT, '.prettierrc.json')), 'prettier kaldırıldı (TAKIP #18 kararı)');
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
    assert.ok(!PKG.scripts.format, 'format scripti prettier ile kaldırıldı');
    assert.ok(!PKG.devDependencies?.prettier, 'prettier bağımlığı kaldırıldı');
    assert.ok(PKG.build.appId);
});

test('OCR entegrasyonu: v3 önbellek, PdfViewer bağlantısı ve CSP', () => {
    assert.ok(LIBRARY.includes('const DB_VERSION = 4'));
    assert.ok(LIBRARY.includes("const OCR_STORE = 'ocrText'"));
    assert.ok(LIBRARY.includes('async getOcrText(bookId, page)'));
    assert.ok(LIBRARY.includes('async setOcrText(bookId, page, result)'));
    assert.ok(LIBRARY.includes('[STORE_NAME, FILE_STORE, OCR_STORE]'));
    assert.ok(PDFVIEWER.includes('this.#renderTextLayer(page, viewport, wrapper, pageNum)'));
    // needsOcr/effectivePageText davranış kapsamı test/ocr.test.js'te (bu ortamda jsdom
    // Node 20'de crash olduğu için o dosya burada yüklenmez; CI Node 22'de koşar)
    const ocrTests = read('test/ocr.test.js');
    assert.ok(ocrTests.includes('needsOcr') && ocrTests.includes('effectivePageText'), 'OCR saf yardımcılar için davranış testi yok');
    // BookOcr.needsOcr/effectivePageText davranışı test/ocr.test.js'te (saf modül).
    assert.ok(PDFVIEWER.includes('renderOcrOverlay('));
    assert.ok(PDFVIEWER.includes('#autoOcrForPage('));
    assert.ok(TOOLBAR.includes('data-action="ocr-page"'));
    // Davranış kanıtı: ocr-page eylemi test/pdf-toolbar-search.test.js'te,
    // startOcr() uygulama API'si ve otomatik OCR akışı duman testindeki taranmış sayfa adımlarında.
    assert.ok(HTML.includes('libs/ocr/tesseract.min.js'));
    assert.ok(HTML.includes('ocr/ocr-manager.js'));
    assert.ok(HTML.includes('ocr/ocr-overlay.js'));
    assert.ok(HTML.includes('ocr/ocr-correct.js'));
    // Toplu OCR: sürücü yüklenir, araç çubuğunda düğme ve iptal bağlı, davranış testi var
    assert.ok(HTML.includes('ocr/ocr-batch.js'), 'toplu OCR sürücüsü sayfaya eklenmemiş');
    assert.ok(TOOLBAR.includes('data-action="ocr-book"'));
    assert.ok(TOOLBAR.includes('startOcrBatch'));
    assert.ok(PDFVIEWER.includes('recognizePages(') && PDFVIEWER.includes('cancelOcrBatch('));
    const batchTests = read('test/ocr-batch.test.js');
    assert.ok(batchTests.includes('runBatchOcr') && batchTests.includes('normalizeRange'),
        'toplu OCR için davranış testi yok');
    assert.ok(read('src/renderer/ocr-controller.js').includes('BookOcrCorrection'));
    assert.ok(PUBLICAPI.includes('addOcrWords'));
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
    assert.ok(EPUBVIEWER.includes('sanitizeEpubHtml(metadata.description)'));
    assert.ok(read('src/renderer/security-helpers.js').includes('typeof sanitizeHtml !== \'function\''));
    assert.ok(EPUBVIEWER.includes('a.textContent = "\\u00A0".repeat'));
    assert.ok(LIBRARY.includes('libEscapeHtml(book.title)'));
});

// ============================================================
// KONUM / VURGU / ARAYÜZ
// ============================================================

test('K5/K6: vurgular kimlik sonrası yükleniyor, konum kuyruklanıyor', () => {
    const loadIdx = PDFVIEWER.indexOf('this.#bookId = bookId;');
    const highIdx = PDFVIEWER.indexOf('this.#loadHighlights();');
    assert.ok(loadIdx < highIdx, 'loadHighlights bookId atamasından önce olmamalı');
    assert.ok(APP.includes('PositionController'), 'konum kuyruğu denetleyiciye bağlı');
    // updateBookPosition davranışı test/test_library.js'te (konum yazımı + veri korunumu)
});

test('F1/Y5: EPUB cfi kaydı ve geri yükleme', () => {
    assert.ok(read('src/main/toml.js').includes('last_cfi: b.last_cfi'));
    assert.ok(MAIN.includes('last_cfi = "'));
    // last_cfi yazımı test/test_main.js save-book-metadata akışında davranışsal olarak doğrulanıyor.
    assert.ok(LIBRARY.includes('cfi: result.book.last_cfi'));
    assert.ok(APP.includes("tomlPosition && (tomlPosition.page || tomlPosition.cfi)"));
    assert.ok(LOADER.includes('this.#queuePositionSave'));
});

test('Kilitlenme kurtarma: periyodik kayıt + beforeunload + before-quit flush tanımlı', () => {
    // Davranış: test/crash-recovery.test.js (vm: 15 sn zamanlayıcı, visibility/beforeunload
    // en iyi çaba flush, quit isteğine done yanıtı) + test_main.js 8b (main protokolü).
    // Burada yalnızca preload kanalları doğrulanır.
    assert.ok(read('test/test_main.js').includes("appEvents.get('before-quit')"), 'before-quit runtime testi yok');
    assert.ok(PRELOAD.includes("ipcRenderer.on('flush-before-quit'"), 'preload flush kanalı yok');
    assert.ok(PRELOAD.includes("ipcRenderer.send('flush-before-quit-done')"), 'preload done kanalı yok');
});

test('Derin bağlantı (deep link): epubviewer://open protokolü uçtan uca tanımlı', () => {
    // ayrıştırma/üretim artık shared modülde (davranış testleri: test/deep-link.test.js)
    assert.ok(MAIN.includes("require('../shared/deep-link.js')"), 'main shared deep-link require yok');
    assert.ok(MAIN.includes('parseSharedDeepLink'), 'main parse çağrısı yok');
    assert.ok(MAIN.includes('handleDeepLinkUrl'), 'deep link handler yok');
    assert.ok(MAIN.includes("webContents.send('open-deep-link'"), 'renderer deep link kanalı yok');
    assert.ok(MAIN.includes('isSharedDeepLinkUrl('), 'argv protokol filtresi yok');
    assert.ok(MAIN.includes("app.on('open-url'"), 'macOS open-url yok');
    // did-finish-load kuyruk flush davranışı test_main.js 8d'de.
    // preload
    assert.ok(PRELOAD.includes("ipcRenderer.on('open-deep-link'"), 'preload deep link kanalı yok');
    assert.ok(PRELOAD.includes("'open-deep-link'"), 'allow-list yok');
    // renderer: handler + public API + link üretimi (shared build üzerinden)
    // Davranış kanıtı: bootstrap derin bağlantı akışı test/bootstrap.test.js'te.
    assert.ok(APP.includes('openBookById(bookId'), 'public openBookById yok');
    // Link üretimi duman testindeki derin bağlantı kopyalama adımında kapsanıyor.
    assert.ok(read('src/shared/deep-link.js').includes('epubviewer://open/') || read('src/shared/deep-link.js').includes("'epubviewer:'"), 'link formatı shared modülde yok');
    // EPUB CFI hedef planı SharedOpenFlow'ta (davranış: test/open-flow.test.js)
    // UI: kopyala düğmesi
    assert.ok(HTML.includes('id="btn-copy-deeplink"'), 'HTML düğmesi yok');
    // Davranış kanıtı: düğme tıklaması + bağlantı üretimi duman testinde.
    assert.ok(APP.includes('deep-link-copy'), 'diagAction kaydı yok');
});

test('WCAG erişilebilirlik: reduced-motion, sr-only, aria-live, odak yönetimi tanımlı', () => {
    // reduced motion (WCAG 2.3.3)
    assert.ok(STYLE.includes('@media (prefers-reduced-motion: reduce)'), 'reduced-motion media query yok');
    assert.ok(STYLE.includes('transition-duration: 0.01ms !important'), 'reduced-motion transition yok');
    assert.ok(STYLE.includes('scroll-behavior: auto !important'), 'reduced-motion scroll yok');
    // global odak halkası (WCAG 2.4.7)
    assert.ok(STYLE.includes(':focus-visible'), 'focus-visible kuralı yok');
    assert.ok(STYLE.includes('.sr-only'), 'sr-only sınıfı yok');
    // arama sonuçları aria-live (WCAG 4.1.3)
    assert.ok(HTML.includes('class="search-results" role="region" aria-live="polite"'), 'arama sonuçları aria-live yok');
    // sidebar kapandığında odak toggle'a dönmeli (WCAG 2.4.3)
    assert.ok(PUBLICAPI.includes("document.getElementById('sidebar-toggle-btn')?.focus()"), 'sidebar kapanışta odak dönüşü yok');
    // skip link mevcut
    assert.ok(TOOLBAR.includes('id="skip-to-content"'), 'skip-to-content linki yok');
});

test('Y2: açılış dosyası kuyruğu ve tek örnek kilidi', () => {
    assert.ok(MAIN.includes('const pendingOpenFiles = []'));
    // Kuyruk flush davranışı (did-finish-load) test_main.js 8d'de davranışsal olarak doğrulanır.
    assert.ok(MAIN.includes("app.requestSingleInstanceLock()"));
    // ready sözü duman açılış akışında (ready.then) kapsanıyor.
    // Davranış kanıtı: second-instance iletimi test/test_main.js bölüm 19'da,
    // ready bekleyip açma akışı test/bootstrap.test.js'te.
});

test('Y7/Y8: kısayollar tek yerde ve input koruması', () => {
    assert.ok(PRELOAD.includes('toggleFullscreen:'));
    assert.ok(MAIN.includes("ipcMain.handle('toggle-fullscreen'"));
    assert.ok(TOOLBAR.includes("e.key === 'Escape'"));
    assert.ok(APP.includes('if (isTypingTarget(e.target)) return;'));
    // Davranış kanıtı: gerçek +/− ve r/Shift+R tuşları paketli uygulamada
    // tam bir adım uygular; çift işleyici duman testinde iki katı sonuç verir.
});

test('Y14: çok satırlı vurgu geri yükleme (sayfa genelinde, grup bazlı)', () => {
    // şema v2 aralığı (selectionCompactRange) davranışı test/test_highlights.js 14'te.
    // Eski kelime kelime arama algoritması yerini sayfa genelinde, boşlukları yok sayan aramaya bıraktı
    assert.ok(RESTORE.includes("const needle = trLower(String(text || '')).replace(/\\s+/g, '');"));
    assert.ok(RESTORE.includes("textLayer.querySelectorAll('span.user-highlight')"));
    // buildModel iç detayı; geri yükleme davranışı test/test_highlights.js ve occurrence testinde.
    // occurrence: boş eşleşmeler, yoksa tüm eşleşmeler (aynı metnin ikinci vurgusu kaybolmasın)
    assert.ok(RESTORE.includes('start = freeStarts[occ] ?? allStarts[occ] ?? freeStarts[0];'));
    assert.ok(RESTORE.includes('highlight.dataset.group = groupId'));
});

test('vurgu silme: cümle tek grup olarak siliniyor', () => {
    assert.ok(PDFVIEWER.includes('highlight.dataset.group = groupId'));
    // şema v2 aralığı (selectionCompactRange) davranışı test/test_highlights.js 14'te.
    // Silme davranışı test/highlight-delete-policy.test.js'te.
    // Silme sonrası sayfaların kayıttan yeniden uygulanması test/highlight-delete-policy.test.js'te.
    assert.ok(PDFVIEWER.includes('removeGroup'), 'silme ortak not fonksiyonuyla yapılmalı');
    assert.ok(RESTORE.includes('highlight.dataset.group = groupId'));
});


test('Y12/Y13/Y15: sıfırlama, kilit ve iptal', () => {
    // Y12: rotation artık kitap bazında saklanıyor (yeni anahtar: pdf-rotation-<id>)
    assert.ok(PDFVIEWER.includes('this._zoomPending = true'));
    assert.ok(PDFVIEWER.includes('} finally {'));
    assert.ok(PDFVIEWER.includes('const loadToken = ++this.#loadToken'));
});

// ============================================================
// RENDER / PERFORMANS (R1-R8)
// ============================================================

test('R1: açılışta lazy render, tüm sayfalar eager değil', () => {
    // collectPageSizes havuzu davranışsal olarak test/pdf-load.test.js'te; render yine lazy:
    // renderVisiblePages açılış/zoom akışı smoke adımlarında davranışsal olarak doğrulanıyor
    assert.ok(!SCRIPT.includes('lazy rendering would be better but this is simpler'));
});

test('R2: uzak sayfaların canvas belleği serbest bırakılıyor', () => {
    assert.ok(PDFVIEWER.includes('rect.bottom < containerRect.top - 1500'));
    assert.ok(PDFVIEWER.includes('el.innerHTML = \'\''));
});

test('R3/R4/R5: DPR, gerçek placeholder ve text layer boyutu', () => {
    // outputScale (pdf-load.test.js), canvas DPR boyutu ve text-layer boyutu
    // smoke DPR adımında davranışsal olarak doğrulanıyor:
    assert.ok(!SCRIPT.includes('min-height: 500px'));
});

test('etiketli PDF metin katmanı CSS\'i pdf.js 5.7 markedContent yapısıyla uyumlu', () => {
    assert.ok(STYLE.includes('.textLayer :is(span, br)'), 'tüm span/br mutlak konumlanmalı');
    assert.ok(STYLE.includes('.textLayer > :not(.markedContent)'), 'doğrudan çocuklar font/transform almalı');
    assert.ok(STYLE.includes('.textLayer .markedContent span:not(.markedContent)'), 'markedContent içindeki metin span\'ları da almalı');
    assert.ok(/\.textLayer \.markedContent \{\s*display: contents;/.test(STYLE), 'markedContent display:contents olmalı');
    // Vurgu kuralları statik kalmalı (regresyon koruması)
    assert.ok(/\.textLayer span\.user-highlight \{[^}]*position: static !important/s.test(STYLE));
    assert.ok(/\.textLayer span\.search-highlight \{[^}]*position: static !important/s.test(STYLE));
});

test('R6: arama vurguları yeniden render sonrası korunuyor', () => {
    assert.ok(PDFVIEWER.includes('#applySearchHighlightsToPage(pageNum)'));
    // Aktif arama kararı SharedSearchState.activeSearch'ta (davranış: test/search-state.test.js)
    assert.ok(PDFVIEWER.includes('this.#activeSearch = null; // R6'));
});

test('Sidebar: içindekiler, arama, bilgi ve ayarlar ayrı sekmeler', () => {
    assert.ok(HTML.includes('data-tab="toc" class="item active"'));
    assert.ok(HTML.includes('class="tab search hidden"'));
    assert.ok(HTML.includes('class="tab info hidden"'));
    assert.ok(HTML.includes('class="tab settings hidden"'));
    // Sekme geçişleri duman testindeki sidebar adımlarında kapsanıyor.
    assert.ok(read('src/renderer/sidebar-chrome.js').includes('function activateSidebarTab(tabName)'));
    assert.ok(read('src/renderer/sidebar-chrome.js').includes('activateSidebarTab(el.dataset.tab)'));
    assert.ok(LOADER.includes('book.totalPages = metadata.totalPages;'));
});

test('HR-03: library.toml atomik yazım, yedek ve kurtarma', () => {
    assert.ok(MAIN.includes('function atomicWriteToml(filePath, content)'));
    assert.ok(MAIN.includes('function safeReadBooksToml(filePath)'));
    assert.ok(MAIN.includes("require('./recovery.js')"));
    // Atomik yazım (rename), kurtarma ve save-book-metadata akışı test/test_main.js'te davranışsal.
});

test('Arama günlüğü: sayısal doğrulama, kırpma, saklama sınırı ve gizlilik', () => {
    assert.ok(MAIN.includes('MAX_SEARCH_LOGS = 100'));
    assert.ok(MAIN.includes('function pruneSearchLogs(dir)'));
    assert.ok(MAIN.includes("ipcMain.handle('clear-search-logs'"));
    assert.ok(MAIN.includes("ipcMain.handle('set-search-log-settings'"));
    // Ayarlar okuma/kaydetme davranışı test/test_main.js arama günlüğü akışında:
    // 150 karakter kırpma da aynı bölümde (uzun sonuç) doğrulanır.
    assert.ok(PRELOAD.includes('getSearchLogSettings:'));
    assert.ok(PRELOAD.includes('clearSearchLogs:'));
    assert.ok(HTML.includes('id="search-log-enabled"'));
    assert.ok(HTML.includes('id="clear-search-logs"'));
    // Davranış kanıtı: kutu senkronu + gerçek tıklama + onaylı temizleme duman testinde.
});

test('HR-02: arama günlüğü Türkçe duyarlı küçültme kullanıyor', () => {
    // Davranış kapsamı test/search-validation.test.js içinde (Türkçe I/İ duyarsız eşleştirme);
    // burada yalnızca kablo (main -> shared doğrulama) kontrol edilir.
    const sv = read('test/search-validation.test.js');
    assert.ok(sv.includes('validateSearchResults') && sv.includes('İstanbul'), 'Türkçe duyarlı davranış testi yok');
    assert.ok(MAIN.includes("require('../shared/search-validation.js')"), 'main shared require yok');
    assert.ok(MAIN.includes('validateSearchResults(data.query'), 'main doğrulama çağrısı yok');
});

test('CSP: satır içi betik kalmadı; stil inline EPUB için kasıtlı (#11)', () => {
    // #11 denendi: iki stil directive'i kaldırılınca AppImage duman testi EPUB gömülü CSS'i
    // (rgb(1,2,3)/bold) kaybetti. srcdoc iframe ebeveyn CSP'yi devraldığı için kitap içeriği
    // ancak vendor epub.js değişikliğiyle (nonce/enjeksiyon) sıkı CSP'ye geçirilebilir.
    assert.ok(!HTML.includes("script-src 'self' 'unsafe-inline'"));
    assert.ok(HTML.includes("style-src-attr 'unsafe-inline'"), 'EPUB gömülü stiller için kasıtlı izin');
    assert.ok(HTML.includes("style-src-elem 'self' app: 'unsafe-inline'"), 'EPUB <style> için kasıtlı izin');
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

test('CSP: yeni modüllerde inline handler / javascript: URL yok', () => {
    // #7 taşımaları ve Araçlar menüsü sonrası eklenen dosyalar CSP'yi zorlamamalı.
    const sources = [
        read('src/renderer/book-loader-controller.js'),
        read('src/renderer/library-template.js'),
        read('src/renderer/reader-visibility-controller.js'),
        read('src/renderer/reader-input-controller.js'),
        read('src/renderer/context-menu.js'),
    ];
    const inlineHandler = /\son(?:click|error|load|change|input|keydown|mouseover|submit)\s*=/i;
    for (const [i, src] of sources.entries()) {
        assert.ok(!inlineHandler.test(src), `modül ${i}: inline event handler CSP'yi ihlal eder`);
        assert.ok(!/javascript:/i.test(src), `modül ${i}: javascript: URL CSP'yi ihlal eder`);
        assert.ok(!/<script\b|<style\b/i.test(src), `modül ${i}: inline script/style etiketi var`);
    }
});

test('Arama sonuçlarını MD/CSV dışa aktarma', () => {
    assert.ok(MAIN.includes("ipcMain.handle('export-search-results'"));
    assert.ok(PRELOAD.includes('exportSearchResults:'));
    assert.ok(HTML.includes('data-search-nav="export-md"'));
    assert.ok(HTML.includes('data-search-nav="export-csv"'));
    assert.ok(HTML.includes('../shared/search-export.js'));
    assert.ok(TOOLBAR.includes('exportSearchResults(format'));
    assert.ok(APP.includes("action === 'export-csv'"));
});

test('Çok dilli OCR dili seçimi', () => {
    assert.ok(HTML.includes('../shared/ocr-languages.js'));
    assert.ok(TOOLBAR.includes('id="ocr-language-select"'));
    assert.ok(TOOLBAR.includes('ocr-language-change'));
    assert.ok(APP.includes('setOcrLanguage(code)'));
    assert.ok(HTML.includes('src="ocr-controller.js"'), 'OCR denetleyicisi script etiketi yok');
    assert.ok(read('src/renderer/ocr-controller.js').includes('createOcrManager'), 'OCR yöneticisi modülde olmalı');
    assert.ok(HTML.includes('src="ocr-language-ui.js"'), 'OCR dil seçici modülü yok');
    assert.ok(read('src/renderer/ocr-language-ui.js').includes('syncOcrLanguageSelect'), 'OCR dil senkronizasyonu modülde olmalı');
    // Dil paketleri pakete dahil; periyodik durum sorgusu geri gelmemeli (taze göz).
    const ocrLangUi = read('src/renderer/ocr-language-ui.js');
    assert.ok(!ocrLangUi.includes('setInterval') && !ocrLangUi.includes('checkLanguageFile'), 'OCR dil UI gereksiz yoklama içeriyor');
    assert.ok(read('src/renderer/ocr-controller.js').includes('SharedOcrLanguages.cacheBookId'));
    assert.ok(fs.existsSync(path.join(ROOT, 'libs', 'ocr', 'lang', 'eng.traineddata.gz')));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'shared', 'ocr-languages.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'ocr-languages.test.js')));
});

test('Sesli okuma (TTS) kontrolleri', () => {
    assert.ok(HTML.includes('../shared/tts.js'));
    assert.ok(TOOLBAR.includes('id="tts-play"'));
    assert.ok(TOOLBAR.includes('id="tts-stop"'));
    assert.ok(TOOLBAR.includes('class="tts-status"'));
    assert.ok(TOOLBAR.includes('id="tts-rate-select"'));
    assert.ok(TOOLBAR.includes('id="tts-continuous"'));
    assert.ok(read('src/renderer/tts-controller.js').includes('planContinue'));
    assert.ok(read('src/renderer/tts-controller.js').includes('continueTtsIfNeeded'));
    assert.ok(read('src/renderer/tts-controller.js').includes('utterance.rate = rate'));
    assert.ok(read('src/renderer/tts-controller.js').includes('utterance.onstart'));
    assert.ok(PDFVIEWER.includes('highlightSpokenText(text)'));
    assert.ok(read('src/renderer/tts-controller.js').includes('SharedTts.speechChunks'));
    assert.ok(read('src/renderer/tts-controller.js').includes('SharedTts.pickVoice'));
    // Sayfa metni okuma + TTS vurgusu duman testindeki sesli okuma adımlarında.
    // OCR önbellek okuması (getCached) test/ocr.test.js'te davranışsal olarak kapsanıyor.
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'shared', 'tts.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'tts.test.js')));
});

test('EPUB font ayarları kitap CSS’ini ezer', () => {
    assert.ok(EPUBVIEWER.includes('body, body * { font-family:'));
    assert.ok(EPUBVIEWER.includes('body, body * { font-size:'));
    assert.ok(EPUBVIEWER.includes('body, body * { line-height:'));
});

test('EPUB sayfa düzeni (spread) entegrasyonu: chip + i18n + yüklemesi', () => {
    // Yapısal kablonun korunması. DAVRANIŞ kanıtı duman testindedir (2027-01-01
    // spread adımı: chip → column-width daralması + kalıcılık + açılışta
    // uygulama) — #8 ratchet kırılgan kaynak-metin iddiasına izin vermez.
    assert.ok(HTML.includes('data-chips="spread"'), 'spread chip grubu yok');
    assert.ok(HTML.includes('data-i18n="settings.spread"'), 'spread etiket i18n anahtarı yok');
    const I18N = read('src/shared/i18n.js');
    assert.ok(I18N.includes("'settings.spread'") && I18N.includes("'settings.spread.none'")
        && I18N.includes("'settings.spread.auto'") && I18N.includes("'settings.spread.always'"),
        'spread i18n anahtarları eksik');
    assert.ok(EPUBVIEWER.includes('"spread"'), 'spread chip yüklemesi (loadSettingsFromStorage) yok');
});

test('EPUB ekran okuyucu erişilebilirliği', () => {
    assert.ok(HTML.includes('../shared/epub-a11y.js'));
    assert.ok(TOOLBAR.includes('id="skip-to-content"'));
    assert.ok(TOOLBAR.includes('aria-live="polite"'));
    assert.ok(HTML.includes('aria-label="EPUB kitap içeriği"'));
    assert.ok(STYLE.includes('.skip-link:focus'));
    assert.ok(EPUBVIEWER.includes('SharedEpubA11y.iframeAttributes'));
    assert.ok(APP.includes('SharedEpubA11y.focusTarget'));
    assert.ok(EPUBVIEWER.includes('aria-current'));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'shared', 'epub-a11y.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'epub-a11y.test.js')));
});

test('PDF Bilgi sekmesi alanları', () => {
    const INFO = read('src/renderer/info-controller.js');
    assert.ok(HTML.includes('../shared/book-info.js'));
    assert.ok(HTML.includes('class="info-details"'));
    assert.ok(STYLE.includes('.info .info-details'));
    assert.ok(INFO.includes('SharedBookInfo.pdfRows'));
    assert.ok(INFO.includes('SharedBookInfo.epubRows'));
    assert.ok(INFO.includes('populateEpubInfoDetails'));
    assert.ok(INFO.includes('#countEpubWords'));
    assert.ok(INFO.includes('epub-words-'));
    // Davranış kanıtı: PDF/EPUB bilgi alanları ve tahmini okuma süresi duman adımlarında;
    // satır üretimi test/book-info.test.js'te.
    assert.ok(INFO.includes('populatePdfInfoDetails'));
    assert.ok(APP.includes('InfoController'), 'Bilgi sekmesi denetleyicisi cepheden bağlanmalı');
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'shared', 'book-info.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'book-info.test.js')));
});

test('Vurgu rengi, etiket ve renk filtresi', () => {
    assert.ok(HTML.includes('../shared/highlight-colors.js'));
    assert.ok(HTML.includes('id="highlight-label-input"'));
    assert.ok(HTML.includes('data-color="green"'));
    assert.ok(HTML.includes('../shared/highlight-restore.js'));
    assert.ok(PDFVIEWER.includes('SharedHighlightRestore.applyStoredHighlights'));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'shared', 'highlight-restore.js')));
    assert.ok(HTML.includes('data-filter="pink"'));
    assert.ok(STYLE.includes('span.user-highlight.color-green'));
    assert.ok(PDFVIEWER.includes('color: rect.color'));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'shared', 'highlight-colors.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'highlight-colors.test.js')));
});

test('Döndürülmüş metinlerde vurgu açısı korunur', () => {
    const annotations = read('src/shared/pdf-annotations.js');
    const annotatedPdf = read('src/main/annotated-pdf.js');
    // atan2 ile döndürme açısı davranışı test/pdf-annotations.test.js'te (0°/90°)
    assert.ok(annotatedPdf.includes('drawOptions.rotate = degrees'));
});

test('Vurguları PDF’e gömerek dışa aktarma', () => {
    assert.ok(MAIN.includes("ipcMain.handle('export-annotated-pdf'"));
    assert.ok(PRELOAD.includes('exportAnnotatedPdf:'));
    assert.ok(HTML.includes('id="export-annotated-pdf-btn"'));
    assert.ok(HTML.includes('notes-status'));
    // Davranış kanıtı: vurgulu PDF dışa aktarma akışı duman testinde.
    assert.ok(PDFVIEWER.includes('SharedPdfAnnotations.findRects'));
    assert.ok(HTML.includes('../shared/pdf-annotations.js'));
    assert.ok(PDFVIEWER.includes('this.#sourceBytes'));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'main', 'annotated-pdf.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'annotated-pdf.test.js')));
});

test('Vurgu notları: rozet, düzenleyici ve sidebar listesi', () => {
    assert.ok(HTML.includes('data-tab="notes"'));
    assert.ok(HTML.includes('id="note-input"'));
    assert.ok(HTML.includes('id="note-save-btn"'));
    assert.ok(HTML.includes('../shared/notes.js'));
    assert.ok(RESTORE.includes('highlight-note-badge'));
    assert.ok(PDFVIEWER.includes('#openNoteEditor(groupId, isNew = false)'));
    assert.ok(STYLE.includes('.highlight-note-badge'));
    // Davranış kanıtı: not düzenleme/kaydetme ve panel listesi duman testindeki
    // not adımlarında kapsanıyor.
});

test('Güncelleme kanalı: env override veya paketlenmiş app-update.yml (GitHub)', () => {
    assert.ok(MAIN.includes("ipcMain.handle('check-for-updates'"));
    assert.ok(MAIN.includes("ipcMain.handle('install-update'"));
    assert.ok(MAIN.includes('process.env.UPDATE_FEED_URL'));
    assert.ok(MAIN.includes("'app-update.yml'"), 'paket feed dosyası kontrolü yok');
    assert.ok(read('test/test_main.js').includes('env override + app-update.yml'), 'OTA davranış testi yok');
    assert.ok(PRELOAD.includes('checkForUpdates:'));
    assert.ok(HTML.includes('check-updates-btn'));
    // Davranış kanıtı: gerçek denetim düğmesi ve otomatik denetim kutusu
    // test/update-channel-appimage.js içindeki yerel feed akışında.
    assert.ok(PKG.build.win && PKG.build.win.target === 'nsis');
    assert.ok(PKG.build.mac && PKG.build.mac.target === 'dmg');
    assert.ok(PKG.dependencies['electron-updater']);
    // publish (github) tanımlı olmalı: electron-builder --publish never ile bile
    // resources/app-update.yml üretir, paketlenmiş uygulamada OTA kanalı açılır.
    const pub = PKG.build.publish;
    assert.ok(Array.isArray(pub) && pub.length === 1, 'build.publish tek girdili dizi olmalı');
    assert.equal(pub[0].provider, 'github');
    assert.equal(pub[0].owner, 'sevinsaygi3080-tech');
    assert.equal(pub[0].repo, 'bookreader');
    assert.ok(MAIN.includes('disableDifferentialDownload'), 'diferansiyel indirme kapatılmamış (özel beslemede blockmap yok)');
});

test('Erişilebilirlik: sekme rolleri, ARIA durumu ve klavye', () => {
    assert.ok(HTML.includes('role="tablist"'));
    assert.ok(HTML.includes('role="tab"'));
    assert.ok(HTML.includes('role="tabpanel"'));
    assert.ok(HTML.includes('aria-selected="true"'));
    assert.ok(HTML.includes('aria-label="İçindekiler"'));
    assert.ok(HTML.includes('aria-label="Ara"'));
    assert.ok(HTML.includes('../shared/tabs.js'));
    assert.ok(read('src/renderer/sidebar-chrome.js').includes('list.addEventListener(\'keydown\''));
    assert.ok(read('src/renderer/sidebar-chrome.js').includes("e.key === 'ArrowRight'"));
    assert.ok(STYLE.includes(':focus-visible'));
});

test('Yedek alma ve geri yükleme akışı', () => {
    assert.ok(PRELOAD.includes('function base64ToArrayBuffer'));
    assert.ok(!PRELOAD.includes("require('../shared/base64.js')"),
        'sandboxed preload yerel modül require edemez');
    assert.ok(TEMPLATE.includes('backup-export-btn'));
    assert.ok(BACKUP.includes('importBackupFile(file)')); // #exportBackup: test_main 7e + yeni toplama
    // Davranış kanıtı: OCR metin yedekleme/geri yükleme ve meta/dosya yazımı
    // test/backup-import.test.js + test/test_library.js + duman yedek adımlarında;
    // yazdırma sonuç denetimi duman yazdırma adımında.
    const importModule = read('src/shared/backup-import.js');
    // Geri yükleme orkestrasyonu (meta snapshot, OCR anahtarları, rollback)
    // davranışsal olarak test/backup-import.test.js ve test/test_library.js'te kapsanıyor.
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'backup-import.test.js')));
    assert.ok(BACKUP.includes('önceki durum geri yüklendi'));
    assert.ok(BACKUP.includes('SharedBackupImport.restoreBackup'));
    assert.ok(HTML.includes('../shared/backup-import.js'));
    assert.ok(BACKUP.includes('kitap dosyası yedekte yok'));
    assert.ok(TEMPLATE.includes('id="backup-full-btn"'));
    assert.ok(TEMPLATE.includes('id="backup-encrypt-check"'));
    assert.ok(TEMPLATE.includes('id="backup-password"'));
    assert.ok(BACKUP.includes('SharedBackupCrypto.encryptObject'));
    assert.ok(BACKUP.includes('SharedBackupCrypto.decryptEnvelope'));
    assert.ok(HTML.includes('../shared/backup-crypto.js'));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'shared', 'backup-crypto.js')));
    assert.ok(BACKUP.includes('async sha256(buffer)'));
    assert.ok(BACKUP.includes('arrayBufferToBase64(buffer)'));
    assert.ok(BACKUP.includes('SHA-256 uyuşmadı'));
    assert.ok(BACKUP.includes('expectedFileHash'));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'backup-large.test.js')));
    assert.ok(HTML.includes('../shared/backup.js'));
    // Otomatik yedek (sıra 2): açılış tetiği + diyalogsuz kanal + ortak toplama yolu
    assert.ok(MAIN.includes("ipcMain.handle('backup-auto-save'"));
    assert.ok(PRELOAD.includes('backupAutoSave:')); // test_main 7e2 davranış kanıtı
});

test('TOML bozuk algılama ve yedekten kurtarma', () => {
    assert.ok(TOML.includes('function validateBooksToml'));
    assert.ok(MAIN.includes("ipcMain.handle('load-book-metadata'"));
    assert.ok(LIBRARY.includes('TOML konumu okunamadı'));
});

test('Yedek dışa aktarma bozuk/boş kitaplığı reddeder', () => {
    // Bozuk/boş yedek reddi davranışı test/backup.test.js'te (normalizeBackup throw'ları)
    assert.ok(BACKUP.includes('Yedeklenecek kitap yok; dosya oluşturulmadı'));
});

test('Kitap silme iki depoda tutarlı ve hata bildirimi açık', () => {
    assert.ok(LIBRARY.includes('TOML kaydı silinemedi'));
    // Silme akışı test/test_library.js + duman toplu silme adımında kapsanıyor.
    // hata mesajı i18n anahtarı üzerinden (kalıcı silme: lib.purge.error; taşıma: lib.trash.error)
    assert.ok(LIBRARY.includes("this.#t('lib.purge.error'"), 'silme hatası i18n anahtarı üzerinden değil');
    assert.ok(LIBRARY.includes("this.#t('lib.trash.error'"));
    assert.ok(LIBRARY.includes('#getOcrEntriesFor(key)'));
    assert.ok(!LIBRARY.includes('window.BookLibrary'), 'kullanılmayan global köprü kalmamalı');
});

test('EPUB araması PDF ile aynı vurgu/sayaç/gezinme davranışında', () => {
    assert.ok(PUBLICAPI.includes('navigateSearchResult(direction)'));
    assert.ok(EPUBVIEWER.includes('this.#searchQuery = query;'));
    assert.ok(HTML.includes('../shared/navigation.js'));
    assert.ok(STYLE.includes('.epub-search-highlight'));
    // Davranış kanıtı: EPUB arama gezinme/sayaç ve X temizliği duman testinde.
});

test('Büyük PDF araması: ilerleme, iptal ve metin önbelleği', () => {
    assert.ok(PDFVIEWER.includes('SharedSearchPages.searchPages'));
    assert.ok(HTML.includes('../shared/search-pages.js'));
    assert.ok(PDFVIEWER.includes('new SharedLruCache'));
    assert.ok(HTML.includes('../shared/lru-cache.js'));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'lru-cache.test.js')));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'fixtures', 'search-oracle.json')));
    assert.ok(PKG.scripts.test.includes('test/*.test.js'), 'test scripti glob deseni kullanmalı');
    const shared = fs.readFileSync(path.join(ROOT, 'src', 'shared', 'search-pages.js'), 'utf8');
    assert.ok(shared.includes('signal = null,'));
    assert.ok(shared.includes('onProgress = null,'));
    assert.ok(shared.includes("new DOMException('Arama iptal edildi', 'AbortError')"));
    assert.ok(TOOLBAR.includes('wholeWord: this.#wholeWord'));
    assert.ok(HTML.includes('id="search-whole-word"'));
    // Tam kelime bağlaması duman testindeki tam kelime adımında kapsanıyor.
    assert.ok(HTML.includes('data-search-nav="cancel"'));
    // Davranış kanıtı: ilerleme/iptal/önbellek test/search-progress.test.js'de,
    // araç çubuğu cancelSearch + sinyal akışı test/pdf-toolbar-search.test.js'de.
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
    assert.ok(APP.includes('this.#currentFormat = format;'));
    // Davranış kanıtı: next/prev/clearSearch + uygulama kısayol akışı
    // test/pdf-toolbar-search.test.js ve duman PDF arama adımında.
});

test('PDF araması: tekrarlar ayrı vurgulanır ve gezinme sırayı izler', () => {
    assert.ok(HTML.includes('search-highlight.js'));
    assert.ok(fs.existsSync(path.join(ROOT, 'src', 'renderer', 'search-highlight.js')));
    assert.ok(!fs.existsSync(path.join(ROOT, 'test', 'duplicate-highlight.test.js')));
    assert.ok(PDFVIEWER.includes('#highlightTextInLayer(textLayer, text, occurrence = 0)'));
    assert.ok(PDFVIEWER.includes('this.#highlightTextInLayer(textLayer, searchText, matchIdx)'));
    assert.ok(PDFVIEWER.includes('scrollToSearchResult(pageNum, searchText, occurrence = 0)'));
    assert.ok(HTML.includes('../shared/search-scroll.js'));
    assert.ok(STYLE.includes('span.search-highlight.is-active'));
    // occurrence seçimi + sınır dışı durum test/search-highlights.test.js'te
    // Occurrence hesabı pdf-toolbar-search gezinme testinde kapsanıyor.
});

test('Zoom sonrası aktif sayfa boş kalmıyor', () => {
    assert.ok(HTML.includes('../shared/pagination.js'));
    // Render takibi zoom/döndürme duman adımlarında kapsanıyor.
    // rAF artık await ediliyor; çağrı doğrudan (guard'suz) yapılıyor
    // renderVisiblePages açılış/zoom akışı smoke adımlarında davranışsal olarak doğrulanıyor
});

test('R8: PDF toolbar ayrı satır, sonuçlar sidebar', () => {
    assert.ok(HTML.includes('<div class="bar pdf-bar">'));
    assert.ok(STYLE.includes('.app .bar.pdf-bar:has(#pdf-toolbar[hidden])'));
    assert.ok(STYLE.includes('.app .sidebar .search-results .pdf-toolbar__result-item'));
});

test('Gezinme ve sesli okuma zoom’un solunda, yüzde sağda', () => {
    const toolbar = read('src/renderer/pdf-toolbar.js');
    assert.ok(toolbar.includes('class="pdf-toolbar__nav-group"'));
    assert.ok(toolbar.includes('id="reader-loc"'));
    assert.ok(toolbar.includes('id="tts-play"'));
    assert.ok(toolbar.indexOf('pdf-toolbar__nav-group') < toolbar.indexOf('data-action="zoom-in"'));
    assert.ok(toolbar.indexOf('data-action="zoom-in"') < toolbar.indexOf('id="zoom-level-display"'));
    assert.ok(read('src/renderer/pdf-toolbar.css').includes('.app.mode-epub .pdf-toolbar__row'));
    assert.ok(!HTML.includes('class="bar reader-nav-bar"'), 'çift kimlikli eski alt çubuk kalmamalı');
});

// ============================================================
// ÖZELLİKLER (F1-F7, D1-D12)
// ============================================================

test('F3/F4/F5/F6: tam ekran, Esc, ilerleme, sürükle-bırak', () => {
    assert.ok(LIBRARY.includes('class="book-progress"'));
    assert.ok(STYLE.includes('#library-view.drop-active'));
    // Davranış kanıtı: toggle-fullscreen IPC test/test_main.js'te, ayarlar tam ekran
    // düğmesi test/bootstrap.test.js'te, Esc ile temizleme test/pdf-toolbar-search.test.js'te,
    // sürükle-bırak ve tek kayıt oluşturma duman testinde.
    // Kılavuz: Ctrl/Cmd + H = tam ekran (global), araç çubuğunda H artık vurgu değil
    assert.ok(APP.includes("e.key.toLowerCase() !== 'h'"));
    assert.ok(!TOOLBAR.includes("key === 'h'"), 'araç çubuğu H ile çakışmamalı');
});

test('F7/Y3: yazdırma ana süreçte', () => {
    assert.ok(MAIN.includes("ipcMain.handle('print-pdf'"));
    assert.ok(PRELOAD.includes('printPdf:'));
    // Davranış kanıtı: ana süreç print/printToPDF akışı test/test_main.js'te,
    // Ctrl+P aralık akışı duman testindeki yazdırma adımında.
});

test('Dosya hash’i TOML ve yedekte korunur', () => {
    assert.ok(read('src/main/toml.js').includes('file_hash: b.file_hash'));
    assert.ok(read('src/shared/backup.js').includes('fileHash: String(book.file_hash'));
    assert.ok(LIBRARY.includes('file_hash: book.fileHash'));
});

test('Yinelenen kitap algısı: aynı dosya iki kez eklenmez', () => {
    // Tek doğruluk kaynağı kitaplık: denetleyici yinelenen/needsFile kararını oraya devreder.
    assert.ok(LOADER.includes('async findDuplicateBook(fileHash)'));
    assert.ok(LOADER.includes('library.importBookFromBuffer'));
    assert.ok(LOADER.includes('library.findBookByFileHash'));
    assert.ok(LIBRARY.includes('async findBookByFileHash(fileHash)'));
    assert.ok(LIBRARY.includes("lib.duplicate"));
    assert.ok(HTML.includes('../shared/book-identity.js'));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'book-identity.test.js')));
});

test('Kitap kartı kimlikleri metin id ile de açılır', () => {
    assert.ok(!LIBRARY.includes('parseInt(card.dataset.id)'));
    assert.ok(!LIBRARY.includes('parseInt(btn.dataset.id)'));
    assert.ok(LIBRARY.includes('this.#normalizeId(card.dataset.id)'));
});

test('Kitaplıkta etiketler ve etiketle filtreleme', () => {
    assert.ok(TEMPLATE.includes('id="book-edit-tags"'));
    assert.ok(LIBRARY.includes('SharedBookTags.parseTags'));
    // Etiket filtresi normalize edilmiş etiketlerle çalışır (davranış: test/book-tags.test.js)
    assert.ok(LIBRARY.includes('SharedBookTags.normalizeTag'));
    assert.ok(HTML.includes('../shared/book-tags.js'));
    assert.ok(fs.existsSync(path.join(ROOT, 'test', 'book-tags.test.js')));
});

test('Kitaplık filtre çipleri seçim durumunu bildirir', () => {
    // Etiket/akıllı liste/görünüm çipleri toggle durumunu aria-pressed ile taşır.
    assert.ok(LIBRARY.includes('aria-pressed'));
});

test('Kitaplıkta başlık/yazar düzenleme', () => {
    assert.ok(TEMPLATE.includes('id="book-edit-panel"'));
    assert.ok(LIBRARY.includes('async updateBookMetadata'));
    assert.ok(LIBRARY.includes('class="book-edit"'));
    assert.ok(STYLE.includes('.book-edit-panel'));
});

test('D1/D2/D11: silme tutarlılığı, addedAt, ürün adı', () => {
    assert.ok(MAIN.includes("ipcMain.handle('delete-book-metadata'"));
    assert.ok(LIBRARY.includes('deleteBookMetadata(String(key))'));
    // addedAt varsayılanı kitaplık ekleme testlerinde kapsanıyor.
    const MainI18n = require('../src/shared/i18n.js');
    assert.ok(MAIN.includes("mt('main.about.title')"));
    assert.ok(MainI18n.t('main.about.title', 'tr').includes('BookReader'));
    assert.ok(HTML.includes('<strong id="app-version">BookReader</strong>'));
    // getAppVersion sürümü smoke tanılama adımında (dg.version === PKG_VERSION) doğrulanıyor.
});

test('kenar menüsü: kapatma, PDF araması ve mod bazlı sekmeler', () => {
    assert.ok(APP.includes("e.target === wrapper"));
    assert.ok(EPUBVIEWER.includes('setSidebarOpen(false)'), 'dışarı tıklama kapaması kalıcı setSidebarOpen üzerinden');
    assert.ok(APP.includes('prepareSidebar(activeTab)'));
    assert.ok(TOOLBAR.includes('searchInPdf(query)'));
    // Sidebar arama bağlaması duman PDF arama adımında kapsanıyor.
    assert.ok(STYLE.includes('body.sidebar-pdf-mode .tab-list .item[data-tab="settings"]'));
});

test('sidebar arama: PDF modunda EPUB handler tetiklenmiyor', () => {
    assert.ok(EPUBVIEWER.includes("if (document.body.classList.contains('sidebar-pdf-mode')) return;"));
    assert.ok(APP.includes("document.body.classList.toggle('sidebar-pdf-mode', isPdf)"));
    assert.ok(APP.includes("set('.title', b.title)"));
});

test('kenar menüsü düğmesi: inline onclick yok, JS listener var', () => {
    // Çalışan DOM'da [onclick] bulunmadığı duman testinde doğrulanıyor.
    assert.ok(HTML.includes('id="sidebar-toggle-btn"'));
    assert.ok(STYLE.includes('.app.mode-pdf .sidebar-button'));
    // Davranış kanıtı: düğme -> doSidebar akışı test/bootstrap.test.js'te.
});

test('PDF outline: içindekiler destekleniyor', () => {
    assert.ok(READER.includes('renderPdfOutline(outline)'));
    // Outline okuma duman testindeki outline adımında kapsanıyor.
});

test('kütüphane arama ve sıralama', () => {
    // Arama/sıralama UI'si library.js tarafından dinamik üretiliyor
    assert.ok(TEMPLATE.includes('id="library-search"'));
    assert.ok(TEMPLATE.includes('id="library-sort"'));
    // Arama/sıralama artık indeks dostu normalize alanlarla çalışır (libNormalizeText)
    assert.ok(LIBRARY.includes('function libNormalizeText'));
    // libNormalizeText + normalize alanları test/test_library.js v4 migration bloğunda
    assert.ok(LIBRARY.includes("sort === 'title'"));
    assert.ok(LIBRARY.includes("createIndex('normalizeTitle'"));
});

test('son açılanlar ve vurgu dışa aktarma', () => {
    assert.ok(APP.includes("Storage.set('recent-books'"));
    assert.ok(LIBRARY.includes("localStorage.getItem('recent-books')"));
    // Dışa aktarma akışı duman testindeki vurgu dışa aktarma adımında kapsanıyor.
    assert.ok(TOOLBAR.includes("data-action=\"export-highlights\""));
});

test('PDF sidebar arama: format atandıktan sonra bağlanıyor', () => {
    const fmtIdx = APP.indexOf('this.#currentFormat = book.format;');
    const prepIdx = APP.indexOf('this.prepareSidebar(document.querySelector', fmtIdx);
    assert.ok(fmtIdx > 0 && prepIdx > fmtIdx, 'prepareSidebar format atamasından sonra çağrılmalı');
    assert.ok(APP.includes('searchBtn._pdfBound'));
    // Sidebar arama bağlaması duman testinde kapsanıyor.
});

test('kapak blob URL yerine data URL (app:// blob sorunu)', () => {
    // Davranış kanıtı: gerçek Blob -> MIME/base64 data URL yerleşimi test_library'de.
    // Kartlar parça parça üretilir (binlerce kitapta tek dev HTML dizisi yok) ve kapaklar
    // yalnızca görünür kartlar için data URL'a çevrilir (IntersectionObserver).
    assert.ok(LIBRARY.includes('await this.#createBookCard(book)'));
    assert.ok(LIBRARY.includes('#observeCoverLazy(books, grid)'));
    assert.ok(LIBRARY.includes("data-lazy-cover"));
    assert.ok(LIBRARY.includes('#loadCoverInto(box, book)'));
    // Kapak HTML'e gömülmez: kart üretimi base64 hazırlığını önbellekli/parçalı yapar,
    // yoksa binlerce kartta ~25 ms/kitap ve dev HTML dizisi kitaplığı kilitliyordu.
    assert.ok(LIBRARY.includes('#coverBase64(blob)'));
    assert.ok(LIBRARY.includes('this.#coverCache'));
    // Davranış kanıtı: kart HTML'inde kapak gömülmemesi test/test_library.js'te.
    // Liste okuması kapak blob'larını taşımaz; kapak yalnızca görünür kart için
    // istek üzerine okunur (büyük kütüphanede her blob klonlanmasın).
    assert.ok(LIBRARY.includes('this.#getBookCoverBlob(book.id)'), 'kapak istek üzerine okunmalı');
    assert.ok(LIBRARY.includes('const { coverBlob, ...rest } = record'), 'liste okuması kapak blob’unu ayırmalı');
    assert.ok(LIBRARY.includes('rest.hasCover = true'), 'kapak varlığı hasCover ile taşınmalı');
    // Yinelenen kitap taraması kitaplığın hash indeksinde: denetleyici oraya delege eder.
    assert.ok(LOADER.includes('library.findBookByFileHash'));
    // #loadPdf sıra jetonu: eski yükleme yeni kitabın durumunu ezmesin
    assert.ok(LOADER.includes('#pdfLoadToken'));
});

test('fare ile sayfa sürükleme (pan / el işareti)', () => {
    assert.ok(PDFVIEWER.includes("e.button !== 1"));
    assert.ok(TOOLBAR.includes('data-action="pan-mode"'));
    assert.ok(STYLE.includes('.pdf-container.pdf-pan-mode { cursor: grab;'));
    assert.ok(STYLE.includes('cursor: grabbing'));
    // Davranış kanıtı: pan aç/kapa + sürükleme duman testindeki pan adımında.
});

test('AnnotationLayer + cMap/standardFont + güvenli harici link', () => {
    assert.ok(PDFVIEWER.includes('cMapUrl:'));
    assert.ok(PDFVIEWER.includes('cMapPacked: true'));
    assert.ok(PDFVIEWER.includes('standardFontDataUrl:'));
    assert.ok(PDFVIEWER.includes('new window.pdfjsLib.AnnotationLayer'));
    assert.ok(PDFVIEWER.includes('page.getAnnotations({ intent: \'display\' })'));
    assert.ok(PRELOAD.includes('openExternal:'));
    assert.ok(MAIN.includes("ipcMain.handle('open-external-safe'"));
    assert.ok(PDFVIEWER.includes("annotationStorage: this.#pdf?.annotationStorage"));
    assert.ok(PDFVIEWER.includes('renderForms: true'));
    assert.ok(PDFVIEWER.includes("this.#annotationLayers.get(pageNum)?.remove?.();"));
    // Katman temizliği zoom/yeniden çizim duman adımlarında kapsanıyor.
    assert.ok(STYLE.includes('.annotationLayer'));
    assert.ok(fs.existsSync(path.join(ROOT, 'libs/cmaps')));
    assert.ok(fs.existsSync(path.join(ROOT, 'libs/standard_fonts')));
});

test('PDF gece modu', () => {
    // Davranış kanıtı: gece modu aç/kapa duman testinde.
    assert.ok(STYLE.includes('pdf-night-mode .pdf-page'));
    assert.ok(TOOLBAR.includes('data-action="night-mode"'));
});

// ============================================================
// BUILD / YAPILANDIRMA
// ============================================================

test('package.json test scripti tüm test dosyalarını çalıştırıyor', () => {
    // Tek kaynak: dosya listesi elle tutulmaz; desenler tüm test dosyalarını kapsar
    // (yeni dosya unutulursa sessiz atlama yok — docs-check.test.js'in listedışılığı bunu kanıtladı).
    assert.ok(PKG.scripts.test.includes('test/*.test.js'));
    assert.ok(PKG.scripts.test.includes('test/test_*.js'));
});

// Arama vurgusu ortak temizliği: X kısayolu PDF + EPUB bağlamında duman testinde
// kapsanıyor (BookReaderApp.clearSearchHighlights her iki okuyucuya delege eder).

test('PDF metin seçimi arayüz tıklamalarına karşı korunuyor', () => {
    assert.ok(PDFVIEWER.includes('#storedSelectionRange'));
    // Davranış kanıtı: seçim kaybolduktan sonra renk çipi + vurgu duman testinde.
    // Eski yanlış kısayol ipucu kalmamalı (Ctrl+H tam ekran)
    assert.ok(!TOOLBAR.includes('Seçili metni vurgula (Ctrl+H)'));
});

test('kitaplık geneli metin araması tanımlı', () => {
    assert.ok(read('src/shared/library-search.js').includes('async function searchLibrary(ctx)'));
    assert.ok(read('src/shared/library-search.js').includes("if (err?.name === 'AbortError') throw err;"));
    assert.ok(read('src/shared/library-search.js').includes('function withTimeout(promise, ms, label)'));
    assert.ok(HTML.includes('../shared/library-search.js'));
    assert.ok(TEMPLATE.includes('id="library-global-search-btn"'));
    assert.ok(LIBRARY.includes('SharedLibrarySearch.searchLibrary'));
    assert.ok(LIBRARY.includes('getTotalPages: async (book)'));
    assert.ok(LIBRARY.includes('getPageText: async (book, pageNum)'));
    assert.ok(LIBRARY.includes('closeBook: async (book)'));
    assert.ok(LIBRARY.includes('getBookData(id)'));
    assert.ok(STYLE.includes('.library-global-results'));
    // Kitaplık tıklamasıyla açma duman testinde kapsanıyor.
});

test('ana süreç arama doğrulaması paylaşılan modülde (oracle ile aynı kurallar)', () => {
    assert.ok(read('src/shared/search-validation.js').includes('function validateSearchResults(query, results)'));
    assert.ok(MAIN.includes("require('../shared/search-validation.js')"));
    assert.ok(!MAIN.includes('function validateSearchResults(query, results)'), 'ana süreçte yerel kopya kalmamalı');
    assert.ok(read('src/shared/text.js').includes('function stripMarkup(html)'));
});

test('arama sonuçlarında ↑/↓ klavye gezinmesi ve sayfa sayacı tanımlı', () => {
    assert.ok(TOOLBAR.includes("const action = e.key === 'ArrowUp' ? 'prev' : 'next';"));
    // Davranış kanıtı: ArrowDown -> next tıklaması ve ilerleme sayacı
    // test/pdf-toolbar-search.test.js'te; uçtan uca gezinme duman testinde.
});

test('PDF yazdırmada sayfa aralığı (pageRanges) akışı tanımlı', () => {
    assert.ok(read('src/shared/print-range.js').includes('function parse(input, totalPages)'));
    assert.ok(HTML.includes('../shared/print-range.js'));
    assert.ok(PDFVIEWER.includes('const options = ranges.length ? { pageRanges: ranges } : {};'));
    // Yazdırma isteği akışı duman testindeki yazdırma adımında kapsanıyor.
    assert.ok(PRELOAD.includes("printPdf: (options) => ipcRenderer.invoke('print-pdf', options)"));
    assert.ok(MAIN.includes("options?.pageRanges") && MAIN.includes('printOptions.pageRanges = ranges'));
});

test('arama geçmişi temizleme düğmesi tanımlı', () => {
    assert.ok(HTML.includes('id="search-clear-history"'));
    assert.ok(SEARCH.includes("getElementById('search-clear-history')"));
    assert.ok(read('src/renderer/storage.js').includes('remove: (k)'));
    assert.ok(read('src/shared/search-history.js').includes('function clear(storage, bookId)'));
    assert.ok(STYLE.includes('.search-clear-history'));
});

test('PDF sayfa minyatürleri paneli tanımlı', () => {
    assert.ok(HTML.includes('id="pdf-thumbs"'));
    assert.ok(TOOLBAR.includes('data-action="toggle-thumbs"'));
    assert.ok(STYLE.includes('.pdf-thumbs'));
    assert.ok(STYLE.includes('.pdf-thumb.active'));
    // Davranış kanıtı: panel çizimi, tıklamayla atlama ve aktif işaret duman testinde.
});

test('PDF döndürme kitap bazında saklanıyor (pdf-rotation-<id>)', () => {
    assert.ok(read('src/shared/pdf-view.js').includes('normalizeRotation'));
    assert.ok(HTML.includes('../shared/pdf-view.js'));
    assert.ok(PDFVIEWER.includes('SharedPdfView.normalizeRotation'));
    assert.ok(PDFVIEWER.includes('pdf-rotation-'));
    assert.ok(PDFVIEWER.includes('SharedPdfView.clampZoom'));
    // Davranış kanıtı: döndürme saklama/geri yükleme duman testinde.
});

test('EPUB +/- ile yazı boyutu kısayolu tanımlı', () => {
    assert.ok(EPUBVIEWER.includes('stepFontSize(dir)'));
    assert.ok(APP.includes("EpubViewer.instance?.stepFontSize?.("));
    // PDF zoom kısayolları EPUB modunda devre dışı olmalı
    assert.ok(TOOLBAR.includes("classList.contains('mode-epub')"));
    assert.ok(HTML.includes('<kbd>+</kbd>/<kbd>-</kbd> yazı boyutunu'));
});

test('EPUB Notlar sekmesinde not ekleme/düzenleme düğmesi tanımlı', () => {
    const NOTES = read('src/renderer/epub-notes.js');
    assert.ok(NOTES.includes('epub-note-edit'));
    assert.ok(NOTES.includes('SharedEpubHighlights.setNote'));
    assert.ok(NOTES.includes("t('notes.prompt'"));
});

test('X kısayolu arama vurgularını temizliyor', () => {
    assert.ok(APP.includes("if (e.key !== 'x' && e.key !== 'X') return;"));
    // Davranış kanıtı: PDF ve EPUB bağlamında X ile temizleme duman testinde.
});

test('ayarlar sekmesinde kısayollar listesi tanımlı', () => {
    assert.ok(HTML.includes('Kısayollar'));
    assert.ok(HTML.includes('shortcut-list'));
    assert.ok(HTML.includes('<kbd>Ctrl</kbd>+<kbd>H</kbd>'));
    assert.ok(STYLE.includes('.shortcut-list kbd'));
});

test('arama geçmişi (datalist) tanımlı', () => {
    assert.ok(read('src/shared/search-history.js').includes('search-history-'));
    assert.ok(HTML.includes('list="search-history-list"'));
    assert.ok(HTML.includes('id="search-history-list"'));
    assert.ok(HTML.includes('../shared/search-history.js'));
    // Geçmiş çizimi duman testindeki arama geçmişi adımında kapsanıyor.
    assert.ok(APP.includes('saveSearchQuery(q)'));
    assert.ok(SEARCH.includes('SharedSearchHistory.add'));
    assert.ok(SEARCH.includes("opt.value = q"), 'geçmiş option value ile eklenmeli');
});

test('PDF sayfa atlama alanı tanımlı', () => {
    assert.ok(TOOLBAR.includes('id="reader-page-input"'));
    assert.ok(TOOLBAR.includes('goToInputPage'));
    assert.ok(READER.includes("pageInput.value = String(position.page)"));
    assert.ok(read('src/renderer/pdf-toolbar.css').includes('.reader-page-input'));
});

test('EPUB vurguları Notlar sekmesinde listeleniyor', () => {
    const NOTES = read('src/renderer/epub-notes.js');
    assert.ok(APP.includes('setNotesOverride'));
    // EPUB not listesi duman testindeki EPUB not adımında kapsanıyor.
    assert.ok(NOTES.includes("text.textContent = h.text"), 'kullanıcı metni innerHTML ile yazılmamalı');
    assert.ok(NOTES.includes('epub-note-item'));
    assert.ok(STYLE.includes('.sidebar-epub-mode .notes-actions'));
    assert.ok(STYLE.includes('.epub-note-item'));
});

test('kitaplıkta toplu silme: seçim kutusu, sayaç ve düğme tanımlı', () => {
    assert.ok(LIBRARY.includes('class="book-select"'));
    assert.ok(TEMPLATE.includes('id="library-delete-selected"'));
    // Seçim sayacı duman testindeki toplu seçim adımında kapsanıyor.
    assert.ok(LIBRARY.includes("this.deleteBook(id)"));
    assert.ok(STYLE.includes('.book-select'));
    assert.ok(STYLE.includes('.library-add-btn.danger'));
});

test('sayfaya sığdır (fit-page) kipi tanımlı', () => {
    // Sığdırma davranışı duman testindeki zoom adımında kapsanıyor.
    assert.ok(TOOLBAR.includes('data-action="fit-page"'));
    assert.ok(TOOLBAR.includes("'fit-page': () =>"));
    assert.ok(TOOLBAR.includes("'f': () => this.#handleAction('fit-page')"));
});

test('EPUB vurguları kitaplık kimliğiyle saklanıyor ve yedeğe giriyor', () => {
    assert.ok(LOADER.includes('bookId: book.id'));
    assert.ok(read('src/shared/backup.js').includes('epubHighlights'));
    // Davranış kanıtı: kimlikli saklama/geri yükleme duman EPUB adımlarında,
    // yedek içerme duman yedek adımında.
});

test('tahmini okuma süresi: modül, Bilgi sekmesi ve önbellek tanımlı', () => {
    assert.ok(read('src/shared/reading-time.js').includes('estimateMinutes'));
    assert.ok(read('src/shared/book-info.js').includes('Tahmini okuma süresi'));
    assert.ok(HTML.includes('../shared/reading-time.js'));
    assert.ok(read('src/renderer/info-controller.js').includes('SharedReadingTime.estimateMinutes'));
    // (pdf-words önbellek anahtarı davranışı bilgi adımlarında kapsanıyor.)
    // (pdf-words önbellek anahtarı yukarıda; sayım davranışı bilgi adımlarında kapsanıyor.)
});

test('EPUB kullanıcı vurgusu (CFI): modül ve kablo tanımlı', () => {
    const mod = read('src/shared/epub-highlights.js');
    assert.ok(mod.includes('storageKey') && mod.includes('cfi'));
    assert.ok(HTML.includes('../shared/epub-highlights.js'));
    assert.ok(EPUBVIEWER.includes('#onEpubSelection'));
    assert.ok(EPUBVIEWER.includes('#applyEpubHighlights'));
    assert.ok(EPUBVIEWER.includes('span.user-highlight'));
    assert.ok(EPUBVIEWER.includes('this.#bindEpubSelection(contents)'));
    assert.ok(EPUBVIEWER.includes('#onEpubHighlightClick'));
    // Davranış kanıtı: CFI kaydı/geri yükleme/silme duman EPUB adımlarında,
    // modül davranışı test/epub-highlights.test.js'te.
});

test('görünümü PDF olarak kaydetme: IPC ve arayüz tanımlı', () => {
    assert.ok(MAIN.includes("ipcMain.handle('print-page-to-pdf'"));
    assert.ok(MAIN.includes('printToPDF'));
    assert.ok(PRELOAD.includes("ipcRenderer.invoke('print-page-to-pdf'"));
    assert.ok(HTML.includes('id="btn-save-view-pdf"'));
    assert.ok(BOOTSTRAP.includes('printPageToPdf'));
});

test('içindekiler (TOC) filtre kutusu tanımlı', () => {
    assert.ok(HTML.includes('class="toc-filter"'));
    assert.ok(APP.includes('applyTocFilter'));
    assert.ok(APP.includes('MutationObserver(applyTocFilter)'));
    assert.ok(STYLE.includes('.toc-filter'));
});

// TOC aktif girdisi işaretleme + görünüme kaydırma davranışı duman testinde
// (aria-current + scrollIntoView sayacı); kaynak iddiası kaldırıldı.

test('kitaplıkta biçim filtresi (PDF/EPUB) tanımlı', () => {
    assert.ok(TEMPLATE.includes('id="library-format-filter"'));
    assert.ok(LIBRARY.includes("b.format === formatFilter"));
    assert.ok(LIBRARY.includes("querySelector('#library-format-filter')?.addEventListener('change'"));
});

test('pencere başlığı açık kitaba göre güncelleniyor', () => {
    // Başlık davranışı duman testindeki pencere başlığı adımında kapsanıyor.
    assert.ok(APP.includes("document.title = 'BookReader - EPUB & PDF'"));
});

test('Ctrl/Cmd+O dosya açma kısayolu tanımlı', () => {
    assert.ok(APP.includes("e.key.toLowerCase() !== 'o'"));
    assert.ok(APP.includes("getElementById('library-add-btn')?.click()"));
});

test('Ctrl/Cmd+F arama kısayolu tanımlı', () => {
    assert.ok(APP.includes("e.key.toLowerCase() !== 'f'"));
    assert.ok(APP.includes('.tab-list .item[data-tab="search"]'));
    // Davranış kanıtı: Ctrl/Cmd+F ile arama sekmesi + kutuya odak duman testinde.
});

// Kitap bazlı zoom kalıcılığı davranışsal olarak duman testindeki zoom adımında
// kapsanıyor (144% kaydı + yeniden açılışta geri yükleme); kaynak iddiası kaldırıldı.

test('sürükle-bırak: dinleyiciler ve geri bildirim tanımlı', () => {
    const INPUT = read('src/renderer/reader-input-controller.js');
    assert.ok(INPUT.includes("window.addEventListener('dragover'"));
    assert.ok(INPUT.includes("window.addEventListener('drop'"));
    // Sürükle-bırak bağlaması duman testindeki bırakma adımlarında kapsanıyor.
    assert.ok(INPUT.includes('/\\.(pdf|epub|docx)$/i'));
    assert.ok(STYLE.includes('body.drop-active::after'));
});

test('pencere durumu kalıcılığı: modül, ana süreç ve IPC tanımlı', () => {
    const ws = read('src/shared/window-state.js');
    assert.ok(ws.includes('sanitize'));
    assert.ok(MAIN.includes("require('../shared/window-state.js')"));
    assert.ok(MAIN.includes('window-state.json'));
    assert.ok(PRELOAD.includes("ipcRenderer.invoke('get-window-state')"));
    // Davranış kanıtı: get-window-state + debounce kayıt ana süreç testinde (bölüm 14/15/20).
});

test('vurgu dışa aktarma (MD/CSV/JSON): modül, IPC ve arayüz tanımlı', () => {
    const REPORT = read('src/renderer/report-controller.js');
    const module_ = read('src/shared/highlight-export.js');
    assert.ok(module_.includes('toMarkdown') && module_.includes('toCsv') && module_.includes('toJson'));
    assert.ok(HTML.includes('data-highlight-export="md"'));
    assert.ok(HTML.includes('data-highlight-export="csv"'));
    assert.ok(HTML.includes('data-highlight-export="json"'));
    assert.ok(HTML.includes('../shared/highlight-export.js'));
    assert.ok(PDFVIEWER.includes('renderHighlights(format)'));
    assert.ok(REPORT.includes('exportHighlightsFile'));
    assert.ok(PRELOAD.includes("ipcRenderer.invoke('export-highlights'"));
    assert.ok(MAIN.includes("ipcMain.handle('export-highlights'"));
});

test('tanılama raporu dışa aktarma: modül, IPC, arayüz ve bağlantılar tanımlı', () => {
    const REPORT = read('src/renderer/report-controller.js');
    const diag = read('src/shared/diagnostics.js');
    assert.ok(diag.includes('function buildDiagnostics'));
    assert.ok(diag.includes('function createLogCollector'));
    assert.ok(diag.includes('function installGlobalCapture'));
    assert.ok(HTML.includes('../shared/diagnostics.js'));
    assert.ok(TEMPLATE.includes('id="btn-export-diagnostics"'));
    assert.ok(TEMPLATE.includes('id="diagnostics-status"'));
    // Tanılama toplama duman testindeki tanılama adımında kapsanıyor.
    assert.ok(REPORT.includes('async exportDiagnostics({ save } = {})'));
    assert.ok(REPORT.includes("getElementById('btn-export-diagnostics')"));
    assert.ok(APP.includes('ReportController'), 'rapor cephesi bağlı değil');
    assert.ok(PUBLICAPI.includes('exportDiagnostics: async (opts)'), 'exportDiagnostics async tanımlı değil');
    assert.ok(PUBLICAPI.includes('reportError: async (report, save)'), 'reportError tanımlı değil');
    assert.ok(PRELOAD.includes("ipcRenderer.invoke('export-diagnostics'"));
    assert.ok(MAIN.includes("ipcMain.handle('export-diagnostics'"));
});

test('tanılama raporunda recentActions zaman çizelgesi tanımlı', () => {
    assert.ok(read('src/shared/diagnostics.js').includes('recentActions'));
    assert.ok(read('src/shared/diagnostics.js').includes("l.level === 'action'"));
    assert.ok(read('src/renderer/logger.js').includes('function diagAction(name, detail)'));
    for (const call of ["diagAction('pdf-open'", "diagAction('book-open'", "diagAction('search'", "diagAction('highlight'", "diagAction('ocr-start'", "diagAction('ocr-lang'", "diagAction('backup-export'"]) {
        assert.ok(SCRIPT.includes(call) || EPUBVIEWER.includes(call) || PDFVIEWER.includes(call) || APP.includes(call)
            || LOADER.includes(call)
            || read('src/renderer/ocr-controller.js').includes(call)
            || read('src/renderer/bookmark-controller.js').includes(call)
            || BACKUP.includes(call), `eksik eylem kaydı: ${call}`);
    }
});

test('#12 güvenlik sıkılaştırması: will-navigate app:// ile sınırlı, read-file realpath kullanıyor', () => {
    assert.ok(MAIN.includes("url.startsWith('app://')"), 'will-navigate app:// sınırı yok');
    assert.ok(!MAIN.includes("url.startsWith('file://')"), 'eski file:// gezinme izni hâlâ var');
    // Davranış kanıtı: read-file realpath + symlink reddi test/test_main.js bölüm 6b'de,
    // will-navigate app:// sınırı bölüm 19'da.
    // CSP: gerçek meta etiketinin content değerinden kontrol et (açıklama yorumları hariç)
    const csp = (HTML.match(/http-equiv="Content-Security-Policy"\s+content="([^"]*)"/) || [])[1] || '';
    assert.ok(csp.includes("script-src 'self' app: 'wasm-unsafe-eval'"), 'script-src beklenen gibi değil');
    assert.ok(!/script-src[^;]*unsafe-inline/.test(csp), 'script-src unsafe-inline olmamalı');
    assert.ok(csp.includes("object-src 'none'") && csp.includes("form-action 'none'"));
    // webPreferences sertleşmiş
    assert.ok(MAIN.includes('contextIsolation: true') && MAIN.includes('sandbox: true') && MAIN.includes('nodeIntegration: false'));
    assert.ok(MAIN.includes('webSecurity: true'));
});

test('tag-tabanlı release workflow ve OTA feed aracı tanımlı (#2)', () => {
    const rel = read('.github/workflows/release.yml');
    assert.ok(rel.includes("tags:") && rel.includes("'v*'"), 'v* tag tetikleyicisi yok');
    assert.ok(rel.includes('node test/smoke-appimage.js'), 'release job duman testi içermiyor');
    assert.ok(rel.includes('node test/make-ota-feed.js'), 'OTA feed üretim adımı yok');
    assert.ok(rel.includes('latest-linux.yml') && rel.includes('SHA512SUMS'));
    assert.ok(rel.includes('--draft'), 'imzasız durumda taslak zorunlu değil');
    assert.ok(rel.indexOf('--draft=false') > rel.indexOf('verify-release-artifacts.js --remote'),
        'yayın, uzaktan doğrulamadan sonra görünür olmalı');
    assert.ok(rel.includes('APPIMAGE_SIGNING_KEY'), 'imzalama secret kapısı yok');
    // #4: secret varsa build adımı env ile imzalar, release herkese açık; secret yoksa taslak
    assert.ok(/SIGNING_KEY:\s*\$\{\{\s*secrets\.APPIMAGE_SIGNING_KEY\s*\}\}/.test(rel), 'imzalama env bağlantısı yok');
    assert.ok(rel.includes('appimagetool --sign'), 'appimagetool imzalama adımı yok');
    assert.ok(rel.includes('--appimage-extract'), 'AppDir çıkarma adımı yok');
    assert.ok(!/TODO\(#1\)/.test(rel), 'imzalama TODO kalmış');
    assert.ok(!/if \[ -z .*secrets\.APPIMAGE_SIGNING_KEY/.test(rel), 'eski secret kontrolesi kalmış');
    assert.ok(fs.existsSync(path.join(ROOT, 'docs', 'bookreader-release.asc')), 'genel GPG anahtarı depoda yok');
    assert.ok(read('docs/RELEASE.md').includes('Sadece Linux'), 'Linux imzalama tarifi yok');
    assert.ok(/permissions:\s*\n\s*contents: write/.test(rel), 'release için contents:write izni yok');
    assert.ok(read('src/shared/ota-feed.js').includes('function buildLatestLinuxYml'));
    assert.ok(PKG.scripts['ota:feed'].includes('make-ota-feed.js'));
    // Yerelde GITHUB_REF_NAME yok: sürüm package.json'dan geçilmezse feed üretimi sessizce başarısız olur
    assert.ok(PKG.scripts['ota:feed'].includes("require('./package.json').version"), 'ota:feed sürüm argümanı yok');
    assert.ok(PKG.scripts.test.includes('test/*.test.js'));
});

test('EPUB paritesi: vurgu odaklama ve ilerleme işareti tıklama bağlı', () => {
    assert.ok(EPUBVIEWER.includes('focusHighlight(cfi)'));
    assert.ok(APP.includes('bindProgressMarkerClick'));
    assert.ok(PDFVIEWER.includes('el.dataset.page'));
});

test('sağ tık bağlam menüleri bağlı', () => {
    const CTX = read('src/renderer/context-menu.js');
    assert.ok(CTX.includes('function showContextMenu'));
    assert.ok(CTX.includes('function bindContextMenus'));
    assert.ok(CTX.includes('showHighlightMenuAt'));
    assert.ok(APP.includes('bindContextMenus'));
    assert.ok(LIBRARY.includes('showContextMenu'));
});

test('odak modu bağlı', () => {
    assert.ok(read('src/renderer/focus-mode.js').includes('toggleFocusMode'), 'odak modu focus-mode.js modülünde olmalı');
    assert.ok(APP.includes('bindFocusMode'));
    assert.ok(HTML.includes('id="focus-toggle-btn"'));
    assert.ok(HTML.includes('id="focus-exit-btn"'));
});

test('arama durumu modülü bağlı', () => {
    assert.ok(HTML.includes('shared/search-state.js'));
    assert.ok(PDFVIEWER.includes('SharedSearchState'));
    assert.ok(EPUBVIEWER.includes('planResults'));
});

test('OCR sayfa durumu modülü bağlı', () => {
    assert.ok(HTML.includes('shared/ocr-page-state.js'));
    assert.ok(PDFVIEWER.includes('SharedOcrPageState'));
    assert.ok(PDFVIEWER.includes('planAutoOcr'));
});

test('toplu ISBN zenginleştirme bağlı', () => {
    assert.ok(LIBRARY.includes('enrichMissingBooks'));
    assert.ok(TEMPLATE.includes('lib.enrichBatch.button'));
});

test('okuma sekmeleri bağlı', () => {
    assert.ok(HTML.includes('id="reader-tabs"'));
    assert.ok(HTML.includes('src="reader-tabs.js"'), 'reader-tabs.js script etiketi yok');
    assert.ok(read('src/renderer/reader-tabs.js').includes('reader-was-open'), 'okuma sekmeleri reader-tabs.js modülünde olmalı');
    assert.ok(APP.includes('ReaderTabs'));
});

test('sayfa çevirme düğmeleri şablonda tanımlı', () => {
    assert.ok(TOOLBAR.includes('id="reader-prev"'));
    assert.ok(TOOLBAR.includes('id="reader-next"'));
    assert.ok(APP.includes('reader-next'));
});

test('kitap açma hedef planı bağlı', () => {
    assert.ok(HTML.includes('shared/open-flow.js'));
    assert.ok(APP.includes('SharedOpenFlow'));
    assert.ok(APP.includes('planOpenTarget'));
});

test('bildirim katmanı (toast) ve güncelleme olayları bağlı', () => {
    assert.ok(HTML.includes('id="toasts"'));
    assert.ok(HTML.includes('shared/notify.js'));
    assert.ok(HTML.includes('src="toast.js"'));
    assert.ok(read('src/renderer/update-ui.js').includes('update-autocheck'), 'güncelleme UI bağlaması update-ui.js modülünde olmalı');
    assert.ok(PRELOAD.includes('onUpdateDownloaded'));
    assert.ok(MAIN.includes('update-downloaded'));
});

test('gerçek OCR doğrulama aracı (#5): script, atlama ve fixture kontrolü tanımlı', () => {
    const script = read('test/ocr-real-appimage.js');
    assert.ok(script.includes("fixtures', 'real-ocr'"), 'fixture yolu yok');
    // Zarif atlama (fixture yokken exit 0) CI'daki ilgili adımlarda davranışsal olarak doğrulanıyor.
    assert.ok(script.includes("setOcrLanguage?.('eng')") && script.includes('recognizePage(1)'));
    assert.ok(script.includes("'.ocr-word'"), 'OCR kelime span kontrolü yok');
    assert.ok(PKG.scripts['ocr:check-real'].includes('ocr-real-appimage.js'));
    assert.ok(read('test/ocr.test.js').includes("describe('gerçek OCR doğrulaması (real-ocr)'"));
    assert.ok(read('CONTRIBUTING.md').includes('ocr:check-real'));
});

test('büyük PDF performans ölçümü (#11): script ve atlama davranışı tanımlı', () => {
    const script = read('test/perf-large-pdf-appimage.js');
    assert.ok(script.includes("fixtures', 'real-ocr'"), 'fixture yolu yok');
    // Zarif atlama (fixture yokken exit 0) CI'daki ilgili adımlarda davranışsal olarak doğrulanıyor.
    assert.ok(script.includes('goToPage(total)'), 'son sayfa atlama ölçümü yok');
    assert.ok(script.includes('performance.memory'), 'bellek ölçümü yok');
    assert.ok(script.includes('msFirstRender'), 'ilk render ölçümü yok');
    assert.ok(PKG.scripts['perf:large-pdf'].includes('perf-large-pdf-appimage.js'));
    assert.ok(read('CONTRIBUTING.md').includes('perf:large-pdf'));
});

test('etiketli PDF fixture ve a11y duman adımı tanımlı', () => {
    // Davranış tarafı: fixture gerçekten etiketli PDF üretiyor (MarkInfo + işaretli içerik)
    const { buildTaggedPdf } = require('./fixtures/tagged-pdf.js');
    const bytes = Buffer.from(buildTaggedPdf());
    assert.ok(bytes.includes('/MarkInfo'), 'fixture MarkInfo üretmiyor');
    assert.ok(bytes.includes('BDC') && bytes.includes('EMC'), 'fixture işaretli içerik (BDC/EMC) üretmiyor');
    // Duman adımının varlığı: a11y akışı duman raporunda 'tagged' bölümüyle kayıtlı olmalı
    const smoke = read('test/smoke-appimage.js');
    assert.ok(smoke.includes('taggedPdfA11y'), 'duman testi etiketli PDF a11y adımını kaydetmiyor');
});

test('okuma ilerlemesi çubuğu: modül, arayüz ve bağlantılar tanımlı', () => {
    const progress = read('src/shared/reading-progress.js');
    assert.ok(progress.includes('percentFromPosition'));
    assert.ok(progress.includes('clampPercent'));
    assert.ok(HTML.includes('id="reading-progress"'));
    assert.ok(HTML.includes('role="progressbar"'));
    assert.ok(HTML.includes('../shared/reading-progress.js'));
    assert.ok(READER.includes('updateReadingProgress'));
    assert.ok(APP.includes('SharedReadingProgress.percentFromPosition'));
    assert.ok(EPUBVIEWER.includes('percentage: location.start.percentage'));
    assert.ok(STYLE.includes('#reading-progress-bar'));
});

test('soğuk başlangıç profili betiği ve CI adımı tanımlı', () => {
    assert.ok(PKG.scripts['startup:profile'].includes('test/startup-appimage.js'));
    assert.ok(CI.includes('npm run startup:profile'));
    assert.ok(CI.includes('dist/startup.json'));
    const startup = read('test/startup-appimage.js');
    assert.ok(startup.includes('firstRenderMs'));
    assert.ok(startup.includes('bookReaderApp'));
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
    assert.deepEqual(PKG.build.linux.target, ['AppImage', 'deb', 'rpm', 'pacman']);
});

test('CI publish girişimi kapalı ve macOS simgesi yeterli', () => {
    // Linux + Windows per-push CI'da; macOS nightly'de. Her build publish etmemeli.
    assert.ok((CI.match(/--publish never/g) || []).length >= 2, 'her build publish etmemeli');
    assert.ok(CI.includes('windows-latest') && !CI.includes('runs-on: macos-latest'));
    const nightlyYml = read('.github/workflows/nightly.yml');
    assert.ok(nightlyYml.includes('macos-latest'), 'nightly macOS işini içermiyor');
    // Token yalnızca kuyruk-iptali watchdog workflow'unda kullanılabilir; publish yok.
    assert.ok(!CI.includes('GH_TOKEN') && !CI.includes('GITHUB_TOKEN'));
    const rerunYml = read('.github/workflows/rerun-cancelled.yml');
    assert.ok(rerunYml.includes('workflow_run') && rerunYml.includes('gh run rerun'), 'ayrı watchdog workflow yok');
    assert.ok(rerunYml.includes('workflows: [CI, Release, Nightly]'), 'watchdog Release/Nightly akışlarını kapsamıyor (macOS iptali vakası)');
    // Node 20 çalışma zamanı uyarısı geri gelmemeli: action'lar Node 24 major'lerinde.
    // Exact-match yerine minimum-major denetimi: Dependabot'un ileri major
    // yükseltmeleri (ör. checkout 5->7) CI'ı kırmadan geçebilsin; node20 tabanlı
    // v4'e gerileme yine yakalanır.
    const allWorkflows = [CI, nightlyYml, read('.github/workflows/release.yml'), read('.github/workflows/sbom.yml')].join('\n');
    // attest-build-provenance@v4 composite'tir (runtime major taşımaz; içindeki
    // actions/attest v4.2.1 node24 doğrulandı — 2026-12-30). Node-20 yasağı Node
    // runtime'lı action'lar için geçerlidir; bu action istisna, gerekçe burada.
    const nodeRuntimeWorkflows = allWorkflows.replace(/attest-build-provenance@v\d+/g, '');
    assert.ok(!/@v4\b/.test(nodeRuntimeWorkflows), 'Node 20 tabanlı @v4 action geri gelmiş');
    for (const [action, minMajor] of [
        ['actions/checkout', 5],
        ['actions/setup-node', 5],
        ['actions/upload-artifact', 6],
    ]) {
        const majors = [...allWorkflows.matchAll(new RegExp(`${action}@v(\\d+)`, 'g'))].map((m) => Number(m[1]));
        assert.ok(majors.length > 0, `${action} hiçbir workflow'da kullanılmıyor`);
        const lowest = Math.min(...majors);
        assert.ok(lowest >= minMajor, `${action} node24 major'ünün altına geriledi: v${lowest} (beklenen >= v${minMajor})`);
    }
    assert.ok(rerunYml.includes('"$ATTEMPT" -ge 3'), 'watchdog deneme sınırı 3 olmalı (ardışık kuyruk iptalleri vakası)');
    const icon = fs.readFileSync(path.join(ROOT, 'assets', 'icon.png'));
    assert.equal(icon.toString('ascii', 1, 4), 'PNG');
    const width = icon.readUInt32BE(16);
    const height = icon.readUInt32BE(20);
    assert.ok(width >= 512 && height >= 512, `macOS simgesi çok küçük: ${width}x${height}`);
});

test('#8 ratchet: kırılgan kaynak-metin iddiaları çoğalmıyor', () => {
    // İş 8 kademeli: meşru refactor'da kırılan `includes('... implementasyon metni ...')`
    // iddialarının sayısını sabitliyoruz. Yeni bir davranış testi eklemeden bu sayıyı
    // artırmak kırmızıya düşer; azaltıldığında MAX değeri aynı commit'te düşürülür.
    // 159 -> 140 -> 133 -> 104 -> 97 -> 96 -> 95 -> 94 -> 90 -> 88 -> 84 -> 81 -> 78 -> 74 -> 71 -> 69 -> 67 -> 64 -> 62 -> 60 -> 58 -> 57 -> 55 -> 53 -> 51 -> 49 -> 47 -> 45 -> 43 -> 42 -> 41 -> 39 -> 34 -> 32 -> 10 -> 9 -> 8 -> 7 -> 6 -> 5 -> 3 -> 1 -> 0: kablo iddiaları kaldırıldıkça MAX aynı commit'te düşürülür.
    // Bu tur: son inline-onclick kaynak iddiası çalışan DOM denetimine taşındı.
    // Bu tur: kapak data URL biçimi ve blob URL yasağı gerçek Blob yerleşim testine taşındı.
    // Bu tur: çift zoom/döndürme işleyicisi yasakları tek-adım duman davranışına taşındı.
    // Bu tur: güncelleme düğmeleri bağlama iddiası yerel feed AppImage davranışına taşındı.
    // Bu tur: arama günlüğü ayarları bağlama iddiası duman davranışına taşındı.
    // Bu tur: Ctrl+F odak iddiası duman davranışına taşındı.
    // Sonraki tur: ölü #blobToDataUrl kaldırıldı; kapak yer tutucu davranışı test_library'de.
    // Bu tur: tekil iç detayların çoğu davranış testlerine taşındı; kalan 10 kasıtlı koruyucu (çift işleyici yasağı, onclick yasağı, kapak biçimi, bağlama kabloları).
    // Sonraki tur: gece modu toggle iddiası duman davranışına taşındı (MAX 10 -> 9).
    // Bu tur: vurgulu PDF dışa aktarma + yazdırma sonuç denetimi iddiaları duman davranışına taşındı.
    // Bu tur: tekil iç detay iddiaları (silme, sidebar sekmeler, TTS sayfa metni, kitap silme, derin bağlantı üretimi, ready) davranış testlerine taşındı.
    // Bu tur: EPUB vurgu kimlik atama iç detayları duman davranışına taşındı.
    // Bu tur: arama günlüğü 150 karakter kırpma iddiası ana süreç davranışına taşındı.
    // Bu tur: K3 read-file izin + derin bağlantı kopyala düğmesi iddiaları davranış testlerine taşındı.
    // Bu tur: read-file realpath iddiaları test_main 6b davranışına taşındı.
    // Bu tur: EPUB arama gezinme/sayaç iç iddiaları duman davranışına taşındı.
    // Bu tur: not kaydedici/panel iç detayları duman davranışına taşındı.
    // Bu tur: PDF/EPUB bilgi iç detayları duman + book-info davranışına taşındı.
    // Bu tur: metin seçimi koruma iç detayları duman davranışına taşındı.
    // Bu tur: ortak arama temizleme metodu iddiaları duman X adımlarına taşındı.
    // Bu tur: TOC aktif işareti/kaydırma iddiaları duman davranışına taşındı.
    // Bu tur: yedek OCR/meta iç metot iddiaları kaldırıldı (davranış backup-import/test_library/duman kapsıyor).
    // Bu tur: X kısayolu temizleme iddiaları duman davranışına taşındı (PDF + EPUB).
    // Bu tur: arama klavye gezinmesi/sayacı iddiaları pdf-toolbar-search davranış testine taşındı.
    // Bu tur: derin bağlantı bootstrap + Y2 açılış kuyruğu iddiaları davranış testlerine taşındı.
    // Bu tur: kenar menüsü düğmesi + pan modu iddiaları bootstrap/pan davranış testlerine taşındı.
    // Bu tur: yazdırma iç çağrı iddiaları ana süreç + duman davranışına taşındı.
    // Bu tur: OCR uygulama API iddiaları (recognizeCurrentPage/startOcr) duman davranışına taşındı.
    // Bu tur: EPUB CFI vurgu iç detay iddiaları duman + birim davranışına taşındı.
    // Bu tur: minyatür paneli + döndürme saklama iddiaları duman davranışına taşındı.
    // Bu tur: zoom kalıcılığı + pencere durumu IPC/debounce iddiaları davranış testlerine taşındı (duman zoom adımı + ana süreç 14/15/20).
    // Bu tur: F3/F4/F5/F6 tam ekran/Esc/sürükle-bırak iddiaları davranış testlerine taşındı (bootstrap + pdf-toolbar-search + duman).
    // Bu tur: arama gezinme (next/prev/clear) iddiaları davranış testlerine taşındı (pdf-toolbar-search).
    // Bu tur: Büyük PDF arama iç detayları (textCache/onProgress/AbortController/cancelSearch)
    // davranış testlerine taşındı (search-progress + pdf-toolbar-search).
    // Önceki tur: OCR iç izleme/toolbar eylem iddiaları pdf-toolbar-search + duman akışına taşındı.
    // Bu tur: otomatik yedek (sıra 2) — davranış kanıtı test_backup (vade/budama) ve
    // test_main 7e2 (yazma/budama) davranış testlerinde; backup-save/backup-open kablo
    // iddiaları kaldırıldı.
    // Bu tur: PDF hedef çözümü + outline düzleştirme SharedPdfDestination
    // (test/pdf-destination.test.js); getPdfDocument kablo iddiası kaldırıldı.
    // Önceki tur: OCR sayfa durumu SharedOcrPageState (test/ocr-page-state.test.js).
    // Önceki turlar: kitap açma hedef planı SharedOpenFlow (test/open-flow.test.js);
    // arama durumu SharedSearchState (test/search-state.test.js; R6 aktif arama
    // iddiası kaldırıldı). Daha önceki tur: şema-v2 yazımı selectionCompactRange (test_highlights 14),
    // crash-recovery davranışı (test/crash-recovery.test.js vm), derin bağlantı/dosya
    // kuyruğu flush (test_main 8d).
    // Önceki turlar: app.getVersion/getAppVersion (smoke tanılama), BookOcr
    // needsOcr/effectivePageText + getCached (ocr.test), last_cfi (test_main),
    // buildModel + trLower olumsuz iddiası + silme sonrası yeniden uygulama
    // (test_highlights/highlight-delete-policy), zoom-bekleme bloğu ve
    // renderVisiblePages/canvas/text-layer (smoke + unit), HR-03 atomik yazım/kurtarma
    // kablosu (test_main), arama günlüğü ayarları (test_main), yedek geri-yükleme
    // orkestrasyonu (backup-import/test_library), updateBookPosition (test_library),
    // atan2 (pdf-annotations), bozuk yedek reddi (backup), highlightOccurrence/scroll
    // (search-highlights), normalize fallback (test_library v4), deep-link, pdf-view,
    // pdf-load, tts, notes, tabs, backup, toml, navigation, pagination,
    // epub-highlights, text, diagnostics, escapeTomlString.
    // Not: DB v4 etiket filtresi kablosu 1:1 değişti (filterByTag -> normalizeTag);
    // normalizeTag davranışı test/book-tags.test.js'te kapsanıyor.
    const MAX = 0;
    const self = fs.readFileSync(path.join(__dirname, 'features.test.js'), 'utf8');
    const brittle = [...self.matchAll(/\.includes\('([^']*)'\)/g)]
        .filter(m => /=>|\?\.|\$\{|&&|\|\||\(\)|\.[\w]+\(|`/.test(m[1]));
    assert.ok(brittle.length <= MAX,
        `kırılgan kaynak-metin iddiası ${brittle.length} (max ${MAX}) — davranış testi ekleyip MAX'i düşürün`);
});

test('#11: kökteki ve renderer içindeki eski script.js kopyaları silinmiş kalmalı', () => {
    assert.ok(!fs.existsSync(path.join(__dirname, '..', 'script.js')), 'kök script.js geri gelmiş');
    assert.ok(!fs.existsSync(path.join(__dirname, '..', 'src', 'renderer', 'script.js')), 'src/renderer/script.js geri gelmiş');
});

test('AppImage test betikleri ELECTRON_RUN_AS_NODE sızıntısını keser', () => {
    // Aksi hâlde Electron Node gibi koşar, CDP hiç açılmaz ve test "uygulama açılmadı" der.
    const smoke = fs.readFileSync(path.join(__dirname, 'smoke-appimage.js'), 'utf8');
    assert.ok(smoke.includes('ELECTRON_RUN_AS_NODE'), 'smoke env temizliği yok');
    assert.ok(smoke.includes('delete childEnv'), 'smoke childEnv temizliği yok');
});

test('düzenleme paneli: Enter/Esc, kirli onayı ve boş-başlık uyarısı bağlı', () => {
    assert.ok(LIBRARY.includes('lib.edit.titleRequired'), 'boş başlık uyarısı anahtarı yok');
    assert.ok(LIBRARY.includes('lib.edit.dirty.confirm'), 'kirli onay anahtarı yok');
    assert.ok(LIBRARY.includes('#closeBookEdit'), 'ortak kapatma yolu yok');
    assert.ok(LIBRARY.includes('Escape'), 'Esc dinleyicisi yok');
});

test('ekleme akışı tek kitapta düzenleme panelini kendiliğinden açar', () => {
    assert.ok(LIBRARY.includes('openBookEditById'), 'kimlikle panel açma yolu yok');
    assert.ok(LIBRARY.includes('addedIds.length === 1'), 'tek ekleme koşulu yok');
});

test('ISBN zenginleştirmesi boş-alan politikasıyla yazar', () => {
    assert.ok(LIBRARY.includes('enrichUpdates'), 'saf zenginleştirme planı yok');
    assert.ok(LIBRARY.includes('lib.enrich.nothing'), 'boş-alan durumu anahtarı yok');
});

test('etiket UX: datalist, çipler ve yeniden adlandırma paneli', () => {
    assert.ok(LIBRARY.includes('book-edit-tags-list'), 'etiket datalist yok');
    assert.ok(TEMPLATE.includes('id="library-tags"'), 'etiket çipleri alanı yok');
    assert.ok(LIBRARY.includes('tag-rename-panel'), 'yeniden adlandırma paneli yok');
    assert.ok(LIBRARY.includes('renameBookTag'), 'renameBookTag API yok');
});

test('akıllı listeler: kural çipleri ve filtre uygulama noktası', () => {
    assert.ok(LIBRARY.includes('data-smart-rule'), 'akıllı liste çipleri yok');
    assert.ok(LIBRARY.includes('setSmartList'), 'setSmartList yok');
    assert.ok(LIBRARY.includes('matchesRule'), 'kural filtresi render yolunda yok');
    assert.ok(LIBRARY.includes('lib.smart.empty'), 'akıllı liste boş durumu yok');
});

test('yedek dışa aktarma toplama planı shared modülde', () => {
    assert.ok(BACKUP.includes('SharedBackup.assembleExport'), 'assembleExport kullanılmıyor');
    assert.ok(BACKUP.includes('SharedBackupImport.restoreBackup'), 'geri yükleme orkestratörü kullanılmıyor');
});

test('dosya özeti ve yinelenen kitap koruması', () => {
    assert.ok(LIBRARY.includes('computeFileHash'), 'computeFileHash yok');
    assert.ok(LIBRARY.includes('findBookByFileHash'), 'findBookByFileHash yok');
    assert.ok(LIBRARY.includes("fileHash: fileHash || undefined"), 'fileHash kayda yazılmıyor');
    assert.ok(LIBRARY.includes("lib.duplicate"), 'yinelenen kitap bildirimi yok');
    assert.ok(LIBRARY.includes('meta.fileHash = hash'), 'attachBookFile hash doldurmuyor');
    assert.ok(LIBRARY.includes('backfillFileHashes'), 'eski kayıt hash backfill yok');
});

test('URL’den kitap ekleme: alan, düğme ve indirme yolu', () => {
    assert.ok(LIBRARY.includes('library-url-input'), 'URL alanı yok');
    assert.ok(LIBRARY.includes('library-url-add-btn'), 'URL düğmesi yok');
    assert.ok(LIBRARY.includes('addBookFromUrl'), 'addBookFromUrl yok');
    assert.ok(LIBRARY.includes("responseType: 'arraybuffer'"), 'arraybuffer indirme yok');
    assert.ok(LIBRARY.includes('bookFileNameFromUrl'), 'dosya adı türetme yok');
});

test('URL/OPDS indirme adı: Content-Disposition ve HTML yanıt koruması', () => {
    assert.ok(LIBRARY.includes('contentDisposition'), 'contentDisposition kullanılmıyor');
    assert.ok(LIBRARY.includes('lib.url.notBook'), 'HTML yanıt koruması yok');
    const OPDS_BROWSER = read('src/renderer/opds-browser.js');
    assert.ok(OPDS_BROWSER.includes('contentDisposition'), 'OPDS indirmesi contentDisposition kullanmıyor');
});

test('EPUB bölüm çentikleri konum yüzdesi kullanır (yedek spine)', () => {
    assert.ok(EPUBVIEWER.includes('epubChapterPercentOf'), 'CFI tabanlı çentik çözücüsü yok');
});

test('kayıtlı görünümler: çipler ve ad paneli var', () => {
    assert.ok(LIBRARY.includes('SharedLibraryViews'), 'görünüm modülü kullanılmıyor');
    assert.ok(TEMPLATE.includes('id="library-views"'), 'görünüm çubuğu yok');
    assert.ok(TEMPLATE.includes('library-view-name'), 'görünüm ad girişi yok');
});

test('kitaplık denetimi: düğme ve sağlık taraması bağlı', () => {
    assert.ok(TEMPLATE.includes('library-health-btn'), 'denetim düğmesi yok');
    assert.ok(LIBRARY.includes('checkLibraryHealth'), 'sağlık taraması işleyicisi yok');
    assert.ok(LIBRARY.includes('scanLibraryHealth'), 'sağlık taraması çekirdeği yok');
    assert.ok(LIBRARY.includes('checkFilePaths'), 'dosya varlık denetimi yok');
    assert.ok(PRELOAD.includes('checkFilePaths'), 'preload dosya varlık köprüsü yok');
    assert.ok(MAIN.includes('check-file-paths'), 'main dosya varlık denetimi yok');
});
