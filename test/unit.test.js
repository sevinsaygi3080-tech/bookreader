// Unit tests for pure logic extracted from the application source.
// Uses Node's built-in test runner: node --test test/unit.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const MAIN = fs.readFileSync(path.join(ROOT, 'src/main/main.js'), 'utf8');
const SCRIPT = fs.readFileSync(path.join(ROOT, 'src/renderer/script.js'), 'utf8');
const PDFVIEWER = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/pdf-viewer.js'), 'utf8');
const STYLE = fs.readFileSync(path.join(ROOT, 'src/renderer/style.css'), 'utf8');
const RESTORE = fs.readFileSync(path.join(ROOT, 'src/shared/highlight-restore.js'), 'utf8');
const PRELOAD = fs.readFileSync(path.join(ROOT, 'src/preload/preload.js'), 'utf8');
const PDFTOOLBAR = fs.readFileSync(path.join(ROOT, 'src/renderer/pdf-toolbar.js'), 'utf8');
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

// Extract a top-level function source by name from a file text.
function extractFunction(src, name) {
    const re = new RegExp(`function\\s+${name}\\s*\\([^)]*\\)\\s*\\{`);
    const m = re.exec(src);
    if (!m) throw new Error(`Function ${name} not found`);
    let i = m.index + m[0].length - 1;
    let depth = 0;
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') {
            depth--;
            if (depth === 0) { i++; break; }
        }
    }
    return src.slice(m.index, i);
}

// Evaluate a function in an isolated context and return it.
function loadFunction(src, name) {
    const code = extractFunction(src, name) + `\n${name};`;
    const ctx = vm.createContext({ console });
    return vm.runInContext(code, ctx);
}

// ---------- Syntax checks ----------
test('all JS source files have valid syntax', () => {
    const { execFileSync } = require('node:child_process');
    const files = [
        'src/main/main.js',
        'src/renderer/script.js',
        'src/renderer/library.js',
        'src/renderer/pdf-toolbar.js',
        'src/preload/preload.js'
    ];
    for (const f of files) {
        execFileSync(process.execPath, ['--check', path.join(ROOT, f)], { stdio: 'pipe' });
    }
});

// ---------- escapeTomlString ----------
const { escapeTomlString } = require('../src/main/toml.js');

test('escapeTomlString returns empty string for falsy input', () => {
    assert.equal(escapeTomlString(''), '');
    assert.equal(escapeTomlString(null), '');
    assert.equal(escapeTomlString(undefined), '');
});

test('escapeTomlString escapes backslashes, quotes and control chars', () => {
    assert.equal(escapeTomlString('a\\b'), 'a\\\\b');
    assert.equal(escapeTomlString('a"b'), 'a\\"b');
    assert.equal(escapeTomlString('a\nb'), 'a\\nb');
    assert.equal(escapeTomlString('a\rb'), 'a\\rb');
    assert.equal(escapeTomlString('a\tb'), 'a\\tb');
});

test('escapeTomlString strips other control characters', () => {
    assert.equal(escapeTomlString('a\x00b'), 'ab');
    assert.equal(escapeTomlString('a\x07b'), 'ab');
});

// ---------- validateSearchResults ----------
const { trLower } = require('../src/shared/text.js');
const VALIDATION = read('src/shared/search-validation.js');
const validateCtx = vm.createContext({ console, trLower });
const validateSearchResults = vm.runInContext(
    extractFunction(VALIDATION, 'validateSearchResults') + '\nvalidateSearchResults;', validateCtx);

test('validateSearchResults accepts valid results', () => {
    const issues = validateSearchResults('merhaba', [
        { text: 'Merhaba dünya', page: 3 }
    ]);
    assert.equal(issues.length, 0);
});

test('validateSearchResults Türkçe büyük İ ile eşleşir (HR-02)', () => {
    const issues = validateSearchResults('istanbul', [{ text: 'İSTANBUL', page: 1 }]);
    assert.equal(issues.length, 0);
});

test('validateSearchResults detects mismatching text', () => {
    const issues = validateSearchResults('xyz', [{ text: 'abc', page: 1 }]);
    assert.equal(issues.length, 1);
    assert.equal(issues[0].type, 'MISMATCH');
});

test('validateSearchResults detects invalid page numbers', () => {
    const issues = validateSearchResults('a', [{ text: 'a', page: 0 }]);
    assert.ok(issues.some(i => i.type === 'INVALID_PAGE'));
});

test('validateSearchResults detects empty text', () => {
    const issues = validateSearchResults('a', [{ text: '', page: 1 }]);
    assert.ok(issues.some(i => i.type === 'EMPTY_TEXT'));
});

// ---------- base64ToArrayBuffer ----------
const { base64ToArrayBuffer: b64Fn, arrayBufferToBase64 } = require('../src/shared/base64.js');

test('base64ToArrayBuffer decodes correctly', () => {
    const buf = b64Fn(Buffer.from('hello').toString('base64'));
    assert.equal(Buffer.from(buf).toString(), 'hello');
});

test('base64ToArrayBuffer handles empty string', () => {
    const buf = b64Fn('');
    assert.equal(buf.byteLength, 0);
});

test('arrayBufferToBase64 btoa yokken Buffer yedeğini kullanır', () => {
    const prevDesc = Object.getOwnPropertyDescriptor(globalThis, 'btoa');
    Object.defineProperty(globalThis, 'btoa', { value: undefined, configurable: true, writable: true });
    try {
        const bytes = new Uint8Array([104, 105, 33]);
        assert.equal(arrayBufferToBase64(bytes.buffer), Buffer.from(bytes).toString('base64'));
    } finally {
        if (prevDesc) Object.defineProperty(globalThis, 'btoa', prevDesc);
        else delete globalThis.btoa;
    }
});

test('arrayBufferToBase64 round-trips large buffers', () => {
    const bytes = new Uint8Array(70000).map((_, i) => i % 251);
    const encoded = arrayBufferToBase64(bytes.buffer);
    assert.deepEqual(new Uint8Array(b64Fn(encoded)), bytes);
});

// ---------- source structure ----------
test('package.json has required scripts and build config', () => {
    assert.equal(PKG.scripts.start, 'electron .');
    assert.equal(PKG.scripts.dist, 'electron-builder');
    assert.ok(PKG.build);
    assert.equal(PKG.build.appId, 'com.epubviewer.desktop');
    assert.deepEqual(PKG.build.linux.target, ['AppImage', 'deb', 'rpm', 'pacman']);
});

test('index.html does not reference missing polyfill files', () => {
    const html = fs.readFileSync(path.join(ROOT, 'src/renderer/index.html'), 'utf8');
    assert.ok(!html.includes('polyfills/babel-polyfill'));
    assert.ok(!html.includes('polyfills/fetch.js'));
    assert.ok(!html.includes('polyfills/pep.min.js'));
});

test('main.js exposes copy-text IPC handler', () => {
    assert.ok(MAIN.includes("ipcMain.handle('copy-text'"));
    assert.ok(MAIN.includes('clipboard.writeText'));
});

test('preload.js exposes copyText to renderer', () => {
    assert.ok(PRELOAD.includes('copyText:'));
});

test('preload.js exposes reportDiagnostics to renderer', () => {
    assert.ok(PRELOAD.includes('reportDiagnostics:'));
    assert.ok(PRELOAD.includes("ipcRenderer.invoke('report-diagnostics'"));
});

test('main.js exposes report-diagnostics IPC handler', () => {
    assert.ok(MAIN.includes("ipcMain.handle('report-diagnostics'"));
    assert.ok(MAIN.includes('shell.openExternal'));
});

test('script.js uses PDF.js TextLayer class, not manual scaleX positioning', () => {
    assert.ok(PDFVIEWER.includes('new window.pdfjsLib.TextLayer'));
});

test('script.js has no surroundContents (broken for multi-line)', () => {
    assert.ok(!PDFVIEWER.includes('surroundContents'));
});

test('script.js uses extractContents for highlighting', () => {
    assert.ok(PDFVIEWER.includes('extractContents'));
});

test('script.js has no stuck "Yükleniyor..." indicator on zero pages', () => {
    assert.ok(!SCRIPT.includes("locEl.textContent = 'Yükleniyor...'"));
});

test('script.js zoom uses debounced render', () => {
    assert.ok(PDFVIEWER.includes('#requestZoomRender'));
    assert.ok(PDFVIEWER.includes('setTimeout(() => {'));
    assert.ok(PDFVIEWER.includes('#rerenderAllPages()'));
    assert.ok(!PDFVIEWER.includes('#applyZoom'));
    assert.ok(!PDFVIEWER.includes('#renderedScale'));
});

test('script.js zoom only re-renders visible pages (fast for 190+ pages)', () => {
    assert.ok(PDFVIEWER.includes('const isVisible = rect.top < containerRect.bottom + 600'));
    assert.ok(PDFVIEWER.includes('this.#pagesRendered.delete(pageNum)'));
});

test('script.js renders pages at true zoom scale', () => {
    assert.ok(PDFVIEWER.includes('page.getViewport({ scale: this.#zoom, rotation: this.#rotation })'));
});

test('script.js restores active page after zoom re-render', () => {
    assert.ok(PDFVIEWER.includes('const activePage = this.#currentPage'));
    assert.ok(PDFVIEWER.includes('this.#scrollToPage(activePage, \'instant\')'));
});

test('script.js suppresses scroll events during re-render (no double render)', () => {
    assert.ok(PDFVIEWER.includes('_suppressScroll'));
    assert.ok(PDFVIEWER.includes('#handleScroll'));
});

test('style.css text layer covers markedContent-wrapped spans (tagged PDFs)', () => {
    // pdf.js 5.7 etiketli PDF'lerde metni .markedContent içine sarar; seçiciler tüm span'ları kapsamalı.
    assert.ok(STYLE.includes('.textLayer :is(span, br)'));
    assert.ok(STYLE.includes('.textLayer .markedContent span:not(.markedContent)'));
    assert.ok(/\.textLayer \.markedContent \{\s*display: contents;/.test(STYLE));
});

test('style.css user highlight stays inline (no line wrap)', () => {
    assert.ok(STYLE.includes('span.user-highlight'));
    assert.ok(STYLE.includes('white-space: pre !important'));
});

test('style.css PDF canvas is not capped by max-width', () => {
    const m = /\.pdf-page\s*\{([^}]*)\}/.exec(STYLE);
    assert.ok(m);
    assert.ok(m[1].includes('max-width: none'));
});

test('GitHub links removed from About sections', () => {
    assert.ok(!MAIN.includes('github.com/pgaskin'));
    const html = fs.readFileSync(path.join(ROOT, 'src/renderer/index.html'), 'utf8');
    assert.ok(!html.includes('github.com/pgaskin'));
});

test('Düzen menu with copy role exists', () => {
    const I18n = require('../src/shared/i18n.js');
    assert.ok(MAIN.includes("mt('main.menu.edit')"));
    assert.equal(I18n.t('main.menu.edit', 'tr'), 'Düzen');
    assert.ok(MAIN.includes("role: 'copy'"));
});

test('search validate is disabled by default for speed', () => {
    assert.ok(read('src/shared/search-pages.js').includes('validate = false'));
});

test('Y9: Turkish-aware lowercase helper is used in search', () => {
    assert.ok(PDFVIEWER.includes('SharedText.trLower(matchedText)'));
    assert.ok(read('src/shared/text.js').includes("replace(/İ/g, 'i').replace(/I/g, 'ı')"));
    assert.ok(read('src/shared/search-pages.js').includes('findMatches = defaultFindMatches'));
});

test('Y11: real match index is preserved for result context', () => {
    assert.ok(PDFTOOLBAR.includes('index: match.index'));
    assert.ok(PDFTOOLBAR.includes("typeof result.index === 'number'"));
});

test('Y14: multi-line highlight restored word-by-word as one group', () => {
    assert.ok(PDFVIEWER.includes('...(compactRange || {})'), 'şema v2: start/end kaydedilmeli');
    assert.ok(RESTORE.includes('highlight.dataset.group = groupId'));
});

test('Y13: render flag uses try/finally and pending re-render', () => {
    assert.ok(PDFVIEWER.includes('this._zoomPending = true'));
    assert.ok(PDFVIEWER.includes('this._rerendering = false; // Y13'));
});
