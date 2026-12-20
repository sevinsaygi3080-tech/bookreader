// i18n modülü: sözlük, dil seçimi, DOM çevirisi (jsdom gerektirmez — sahte global ile)
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const I18N_SRC = fs.readFileSync(path.join(ROOT, 'src/shared/i18n.js'), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'src/renderer/index.html'), 'utf8');
const SCRIPT = fs.readFileSync(path.join(ROOT, 'src/renderer/script.js'), 'utf8');
const BOOTSTRAP = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/bootstrap.js'), 'utf8');
const LIB = fs.readFileSync(path.join(ROOT, 'src/renderer/library.js'), 'utf8');
const TEMPLATE = fs.readFileSync(path.join(ROOT, 'src/renderer/library-template.js'), 'utf8');

// i18n.js'yi izole bir bağlamda yükle; localStorage ve window taklidi sağlar.
function loadI18n(storageData = {}) {
    const store = { ...storageData };
    const sandbox = {
        localStorage: {
            getItem: (k) => (k in store ? store[k] : null),
            setItem: (k, v) => { store[k] = String(v); },
            removeItem: (k) => { delete store[k]; },
        },
        console,
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(I18N_SRC, sandbox);
    return { I18n: sandbox.I18n, store };
}

test('i18n: tr ve en sözlükleri dolu ve anahtar uyumlu', () => {
    const { I18n } = loadI18n();
    assert.ok(I18n.DICTS.tr, 'tr sözlüğü yok');
    assert.ok(I18n.DICTS.en, 'en sözlüğü yok');
    const trKeys = Object.keys(I18n.DICTS.tr);
    const enKeys = Object.keys(I18n.DICTS.en);
    assert.deepStrictEqual(enKeys.sort(), trKeys.sort(), 'tr/en anahtar kümeleri eşleşmeli');
    assert.ok(trKeys.length >= 40, 'yeterli anahtar yok');
});

test('i18n: t() çevirisi ve normalize/düşme davranışı', () => {
    const { I18n } = loadI18n();
    assert.strictEqual(I18n.normalize('EN'), 'en');
    assert.strictEqual(I18n.normalize('xx'), 'tr');
    assert.strictEqual(I18n.normalize(''), 'tr');
    assert.strictEqual(I18n.t('tab.search', 'tr'), 'Arama');
    assert.strictEqual(I18n.t('tab.search', 'en'), 'Search');
    assert.strictEqual(I18n.t('search.noResults', 'tr'), 'Sonuç bulunamadı');
    assert.strictEqual(I18n.t('search.noResults', 'en'), 'No results found');
    assert.strictEqual(I18n.t('olmayan.anahtar', 'en'), 'olmayan.anahtar');
});

test('i18n: set/current localStorage üzerinden kalıcı', () => {
    const { I18n, store } = loadI18n();
    assert.strictEqual(I18n.current(), 'tr', 'varsayılan tr olmalı');
    I18n.set('en');
    assert.strictEqual(I18n.current(), 'en');
    assert.strictEqual(store['app-language'], 'en');
});

test('i18n: applyDom data-i18n özniteliklerini çevirir', () => {
    const { I18n } = loadI18n();
    // Sahte eleman: tek bir öznitelik seti + textContent
    const makeEl = (attrs, text) => ({
        attrs: { ...attrs }, _text: text,
        getAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n) ? this.attrs[n] : null; },
        setAttribute(n, v) { this.attrs[n] = v; },
        get textContent() { return this._text; },
        set textContent(v) { this._text = v; },
    });
    const btn = makeEl({ 'data-i18n': 'tab.search' }, 'Arama');
    const input = makeEl({ 'data-i18n-placeholder': 'search.placeholder', placeholder: 'Kitapta ara...' }, '');
    const spanAria = makeEl({ 'data-i18n-aria': 'tab.info', 'aria-label': 'Bilgi' }, '');
    const spanTitle = makeEl({ 'data-i18n-title': 'search.next.title', title: 'Sonraki sonuç' }, '');
    const all = [btn, input, spanAria, spanTitle];
    const docEl = makeEl({ lang: 'tr' }, '');
    const doc = {
        documentElement: docEl,
        querySelectorAll: (sel) => {
            const m = sel.match(/^\[(data-i18n(?:-[\w]+)?)\]$/);
            if (!m) return [];
            return all.filter((el) => Object.prototype.hasOwnProperty.call(el.attrs, m[1]));
        },
        querySelector: (sel) => (sel === 'title' ? { textContent: 'BookReader - EPUB & PDF' } : null),
    };
    I18n.applyDom(doc, 'en');
    assert.strictEqual(btn.textContent, 'Search');
    assert.strictEqual(input.getAttribute('placeholder'), 'Search book...');
    assert.strictEqual(spanAria.getAttribute('aria-label'), 'Info');
    assert.strictEqual(spanTitle.getAttribute('title'), 'Next result');
    assert.strictEqual(docEl.getAttribute('lang'), 'en');
    // geri tr
    I18n.applyDom(doc, 'tr');
    assert.strictEqual(btn.textContent, 'Arama');
    assert.strictEqual(docEl.getAttribute('lang'), 'tr');
});

test('i18n: RTL dilleri yön ve İngilizce fallback ile çalışır', () => {
    const { I18n } = loadI18n();
    assert.strictEqual(I18n.normalize('ar'), 'ar');
    assert.strictEqual(I18n.normalize('he'), 'he');
    assert.strictEqual(I18n.isRtl('ar'), true);
    assert.strictEqual(I18n.isRtl('he'), true);
    assert.strictEqual(I18n.isRtl('tr'), false);
    assert.strictEqual(I18n.isRtl('en'), false);
    assert.strictEqual(I18n.t('tab.search', 'ar'), 'بحث');
    assert.strictEqual(I18n.t('tab.search', 'he'), 'חיפוש');
    // Kısmi sözlükte olmayan anahtarlar Türkçe yerine İngilizceye düşmeli.
    assert.strictEqual(I18n.t('lib.add.error', 'ar'), I18n.DICTS.en['lib.add.error']);
    assert.strictEqual(I18n.t('lib.add.error', 'he'), I18n.DICTS.en['lib.add.error']);
    const makeEl = (attrs, text) => ({
        attrs: { ...attrs }, _text: text,
        getAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n) ? this.attrs[n] : null; },
        setAttribute(n, v) { this.attrs[n] = v; },
        get textContent() { return this._text; },
        set textContent(v) { this._text = v; },
    });
    const btn = makeEl({ 'data-i18n': 'tab.search' }, 'Arama');
    const html = makeEl({ lang: 'tr', dir: 'ltr' }, '');
    const doc = {
        documentElement: html,
        querySelectorAll: (sel) => (sel === '[data-i18n]' ? [btn] : []),
        querySelector: () => null,
    };
    I18n.applyDom(doc, 'ar');
    assert.strictEqual(html.getAttribute('dir'), 'rtl');
    assert.strictEqual(html.getAttribute('lang'), 'ar');
    assert.strictEqual(btn.textContent, 'بحث');
    I18n.applyDom(doc, 'tr');
    assert.strictEqual(html.getAttribute('dir'), 'ltr');
});

test("i18n: index.html data-i18n öznitelikleri ve script etiketi tanımlı", () => {
    assert.ok(HTML.includes('../shared/i18n.js'), 'i18n script etiketi yok');
    assert.ok(HTML.includes('data-i18n-aria="tab.search"'), 'sekme çevirisi yok');
    assert.ok(HTML.includes('data-i18n-placeholder="search.placeholder"'), 'arama placeholder yok');
    assert.ok(HTML.includes('data-i18n="notes.save"'), 'not kaydet yok');
    assert.ok(HTML.includes('data-chips="language"'), 'dil seçici yok');
    assert.ok(HTML.includes('data-value="tr"'), 'tr seçeneği yok');
    assert.ok(HTML.includes('data-value="en"'), 'en seçeneği yok');
    assert.ok(HTML.includes('data-value="ar"'), 'Arapça seçeneği yok');
    assert.ok(HTML.includes('data-value="he"'), 'İbranice seçeneği yok');
    assert.ok(HTML.includes('data-i18n="reader.empty.message"'), 'boş ekran mesajı yok');
});

test('i18n: script.js dil uygulama ve seçici bağlama tanımlı', () => {
    assert.ok(BOOTSTRAP.includes('window.I18n.applyDom(document)'), 'başlangıç applyDom yok');
    assert.ok(BOOTSTRAP.includes('.lang-chip'), 'dil çipi yok');
    assert.ok(BOOTSTRAP.includes('window.I18n.set(chip.dataset.value)'), 'dil kaydı yok');
    assert.ok(BOOTSTRAP.includes("diagAction('language-change'"), 'dil log kaydı yok');
});

test('i18n: kitaplık ekranı (library.js) sözlüğe bağlı — statik şablon + dinamik metinler', () => {
    // statik şablon data-i18n öznitelikleri
    for (const attr of [
        'data-i18n="lib.title"', 'data-i18n-placeholder="lib.search.placeholder"',
        'data-i18n="lib.sort.added"', 'data-i18n="lib.sort.recent"', 'data-i18n="lib.sort.titleOption"',
        'data-i18n="lib.filter.all"', 'data-i18n="lib.add"', 'data-i18n="lib.backup.export"',
        'data-i18n="lib.backup.full"', 'data-i18n="lib.backup.import"', 'data-i18n="lib.backup.encrypt"',
        'data-i18n="lib.deleteSelected"', 'data-i18n="lib.diagnostics"', 'data-i18n="lib.empty"',
        'data-i18n="lib.globalSearch.btn"', 'data-i18n="lib.globalSearch.cancel"',
        'data-i18n="lib.edit.save"', 'data-i18n="lib.edit.cancel"',
        'data-i18n-placeholder="lib.edit.title.placeholder"', 'data-i18n-placeholder="lib.globalSearch.placeholder"',
    ]) {
        assert.ok(TEMPLATE.includes(attr), `kitaplık şablonunda yok: ${attr}`);
    }
    // şablon kurulduktan sonra çeviri uygulanır
    assert.ok(LIB.includes('window.I18n?.applyDom(this.#containerEl)'), 'kitaplık applyDom çağrısı yok');
    // #t yardımcısı tanımlı ve kullanılıyor
    assert.ok(LIB.includes('#t(key, vars)'), '#t yardımcısı yok');
    // tüm dinamik kullanıcıya açık metinler sözlük anahtarı üzerinden
    for (const key of [
        'lib.trash.confirm', 'lib.add.error', 'lib.unsupportedFormat',
        'lib.search.noBooks', 'lib.search.searching', 'lib.search.done', 'lib.search.cancelled',
        'lib.search.error', 'lib.search.noResults', 'lib.recent', 'lib.emptySearch', 'lib.empty',
        'lib.trash.one.confirm', 'lib.neverRead', 'lib.progress.title',
        'lib.card.select.title', 'lib.card.select.aria', 'lib.card.edit.title', 'lib.card.delete.title',
        'lib.card.restore.title', 'lib.card.purge.title',
        'lib.card.needsFile', 'lib.card.needsFile.title', 'lib.needsFile.confirm', 'lib.attach.error',
        'lib.edit.save.error', 'lib.purge.confirm', 'lib.purge.all.confirm', 'lib.purge.error',
        'lib.trash.error', 'lib.trash.restoreError', 'lib.trash.empty',
        'lib.globalSearch.exported', 'lib.globalSearch.exportError',
        'ctx.open', 'ctx.edit', 'ctx.copyLink', 'ctx.trash', 'ctx.restore', 'ctx.purge',
        'ctx.linkCopied', 'ctx.linkFailed',
        'lib.enrich.noIsbn', 'lib.enrich.working', 'lib.enrich.done', 'lib.enrich.noResult', 'lib.enrich.error',
        'lib.enrichBatch.confirm', 'lib.enrichBatch.none', 'lib.enrichBatch.working', 'lib.enrichBatch.done',
    ]) {
        assert.ok(LIB.includes(`'${key}'`), `dinamik anahtar kullanılmıyor: ${key}`);
    }
    // dil değişince kitaplık yeniden çiziliyor (dinamik metinler güncellenir)
    assert.ok(BOOTSTRAP.includes('getLibrary?.()?.renderLibrary?.()'), 'dil değişiminde kitaplık yenileme yok');
    // tüm lib.* anahtarları iki dilde de var ve gerçekten çevrilmiş
    const { I18n } = loadI18n();
    const libKeys = Object.keys(I18n.DICTS.tr).filter(k => k.startsWith('lib.'));
    assert.ok(libKeys.length >= 50, `yeterli lib.* anahtarı yok: ${libKeys.length}`);
    for (const k of libKeys) {
        assert.ok(I18n.DICTS.en[k] !== undefined, `en karşılığı yok: ${k}`);
        assert.notStrictEqual(I18n.DICTS.tr[k], I18n.DICTS.en[k], `tr/en aynı: ${k}`);
    }
});
