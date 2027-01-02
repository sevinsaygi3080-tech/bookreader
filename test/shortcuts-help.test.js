// Kısayol yardım paneli (F1): diyalog açılışı/kapanışı, USER_GUIDE içeriğini
// yansıtan grup+satır yapısı, i18n uygulama ve çakışma guard'ları.
// jsdom modal API'si yok — ask-text.test.js ile aynı polyfill deseni.
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'shortcuts-help-controller.js'), 'utf8');

function env(i18n) {
    const { window } = new JSDOM('<body></body>', { runScripts: 'outside-only' });
    const proto = window.HTMLDialogElement.prototype;
    proto.showModal = function () { this.open = true; };
    proto.close = function () { this.open = false; this.dispatchEvent(new window.Event('close')); };
    if (i18n) window.I18n = i18n;
    window.eval(SCRIPT);
    return window;
}

function pressF1(window, opts = {}) {
    window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'F1', bubbles: true, ...opts }));
}

test('F1 paneli açar: iki grup başlığı + 21 satır (4 kitaplık + 17 okuyucu)', () => {
    const w = env();
    assert.equal(w.document.querySelector('.shortcuts-help'), null, 'başlangıçta diyalog yok');
    pressF1(w);
    const dialog = w.document.querySelector('.shortcuts-help');
    assert.ok(dialog, 'F1 diyalog açmalı');
    assert.equal(dialog.querySelectorAll('h3').length, 2, 'iki grup başlığı (Kitaplık + PDF okuyucu)');
    assert.equal(dialog.querySelectorAll('.shortcuts-row').length, 21, '21 kısayol satırı');
    // Her satırda tuş + açıklama var.
    const first = dialog.querySelector('.shortcuts-row');
    assert.ok(first.querySelector('.shortcuts-keys').textContent.length > 0, 'tuş sütanı dolu');
    assert.ok(first.querySelector('.shortcuts-desc').textContent.length > 0, 'açıklama sütanı dolu');
});

test('açıklamalar i18n üzerinden gelir; çevrilmeyen anahtar kendi adı görünür (fallback)', () => {
    const w = env({ t: (k) => (k === 'shortcuts.title' ? 'Kısayollar' : k) });
    pressF1(w);
    const dialog = w.document.querySelector('.shortcuts-help');
    assert.equal(dialog.querySelector('h2').textContent, 'Kısayollar', 'başlık i18n ile');
    // Mock yalnız title'ı çeviriyor → açıklamalar anahtar adı olarak görünür (fallback kanıtı).
    const descs = [...dialog.querySelectorAll('.shortcuts-desc')].map((d) => d.textContent);
    assert.ok(descs.every((t) => t.startsWith('shortcuts.')), 'çevrilmeyen açıklamalar anahtar fallback');
});

test('Kapat düğmesi diyalogu kaldırır; F1 yeniden açar (isOpen sıfırlanır)', () => {
    const w = env();
    pressF1(w);
    assert.ok(w.document.querySelector('.shortcuts-help'));
    w.document.querySelector('.shortcuts-close').click();
    assert.equal(w.document.querySelector('.shortcuts-help'), null, 'kapat sonrası diyalog DOM\'dan kalkmalı');
    pressF1(w);
    assert.ok(w.document.querySelector('.shortcuts-help'), 'kapat sonrası F1 yeniden açmalı');
});

test('guard\'lar: Ctrl/Alt/Meta+F1 açmaz; çift show() tek diyalog tutar', () => {
    const w = env();
    pressF1(w, { ctrlKey: true });
    assert.equal(w.document.querySelector('.shortcuts-help'), null, 'Ctrl+F1 açmamalı');
    pressF1(w, { altKey: true });
    assert.equal(w.document.querySelector('.shortcuts-help'), null, 'Alt+F1 açmamalı');
    pressF1(w, { metaKey: true });
    assert.equal(w.document.querySelector('.shortcuts-help'), null, 'Meta+F1 açmamalı');
    w.ShortcutsHelp.show();
    w.ShortcutsHelp.show();
    assert.equal(w.document.querySelectorAll('.shortcuts-help').length, 1, 'çift show() tek diyalog');
});

test('kablo: index.html controller\'ı yüklüyor', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
    assert.ok(html.includes('shortcuts-help-controller.js'), 'index.html controller\'ı yüklemiyor');
});