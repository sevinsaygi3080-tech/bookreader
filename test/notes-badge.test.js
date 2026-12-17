// Notlar sekmesi vurgu sayısı rozeti: updateNotesTabBadge davranış + kablo (jsdom gerektirmez).
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const SCRIPT = fs.readFileSync(path.join(ROOT, 'src/renderer/script.js'), 'utf8');
const HELPERS = fs.readFileSync(path.join(ROOT, 'src/renderer/notes-helpers.js'), 'utf8');
const PDFVIEWER = fs.readFileSync(path.join(ROOT, 'src/renderer/pdf-viewer.js'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'src/renderer/app.js'), 'utf8');
const NOTES = fs.readFileSync(path.join(ROOT, 'src/renderer/epub-notes.js'), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'src/renderer/index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'src/renderer/style.css'), 'utf8');

function makeBadge() {
    return { textContent: '', hidden: true };
}

function run(count) {
    const badge = makeBadge();
    const ctx = {
        document: { getElementById: (id) => (id === 'notes-tab-badge' ? badge : null) },
        window: {},
    };
    vm.runInNewContext(HELPERS, ctx);
    assert.strictEqual(typeof ctx.window.updateNotesTabBadge, 'function', 'window.updateNotesTabBadge dışa açılmalı');
    ctx.window.updateNotesTabBadge(count);
    return badge;
}

test('updateNotesTabBadge: pozitif sayı rozeti gösterir, 0 ve geçersiz gizler', () => {
    let b = run(5);
    assert.equal(b.textContent, '5');
    assert.equal(b.hidden, false);
    b = run(1);
    assert.equal(b.textContent, '1');
    assert.equal(b.hidden, false);
    b = run(0);
    assert.equal(b.textContent, '');
    assert.equal(b.hidden, true);
    b = run(-3);
    assert.equal(b.hidden, true, 'negatif gizli');
    b = run(NaN);
    assert.equal(b.hidden, true, 'NaN gizli');
    b = run('7');
    assert.equal(b.textContent, '7', 'numeric string kabul edilir');
    b = run(2.9);
    assert.equal(b.textContent, '2', 'ondalıklı aşağı yuvarlanır');
});

test('updateNotesTabBadge: rozet yoksa hata fırlatmaz', () => {
    const ctx = { document: { getElementById: () => null }, window: {} };
    vm.runInNewContext(HELPERS, ctx);
    ctx.window.updateNotesTabBadge(3);
});

test('kablo: rozet HTML/CSS/çağrı noktalarında bağlı', () => {
    assert.ok(HTML.includes('id="notes-tab-badge"'), 'HTML rozet span yok');
    assert.ok(HTML.includes('class="tab-badge"'), 'HTML rozet sınıfı yok');
    assert.ok(CSS.includes('.tab-list .item .tab-badge'), 'CSS rozet stili yok');
    // Çağrı noktaları: PDF save/load, EPUB render, EPUB apply/silme, kitap açılışı
    assert.ok(PDFVIEWER.includes('updateNotesTabBadge(this.#highlights.length)'), 'PDF save/load çağrısı yok');
    assert.ok(NOTES.includes('updateNotesTabBadge(res.list.length)'), 'EPUB render çağrısı yok');
    assert.ok(NOTES.includes('this.#renderEpubNotes();\n        EpubViewer.instance?.refreshHighlights?.();'), 'EPUB silme sonrası rozet yenilemesi yok');
    assert.ok(APP.includes("updateNotesTabBadge(SharedEpubHighlights.load(Storage, book.id).list.length)"), 'kitap açılışı EPUB çağrısı yok');
    assert.ok(APP.includes('updateNotesTabBadge(this.#pdfViewer?.getHighlights?.()?.length || 0)'), 'kitap açılışı PDF çağrısı yok');
});
