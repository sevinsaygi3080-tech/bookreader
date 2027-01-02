// Hızlı kitap geçişi paleti (Ctrl/Cmd+K): açılış, alt-dize filtresi, ok tuşlarıyla
// gezinme + Enter ile açma (openBookById), kapatma, guard'lar. jsdom modal API'si
// yok — ask-text/shortcuts-help ile aynı polyfill deseni. Kitaplar async yüklenir
// (getAllBooks Promise) → her açılış sonrası bir flush.
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'book-switcher-controller.js'), 'utf8');

function env(books, i18n) {
    const { window } = new JSDOM('<body></body>', { runScripts: 'outside-only' });
    const proto = window.HTMLDialogElement.prototype;
    proto.showModal = function () { this.open = true; };
    proto.close = function () { this.open = false; this.dispatchEvent(new window.Event('close')); };
    if (i18n) window.I18n = i18n;
    window.__opened = [];
    window.bookReaderApp = {
        getLibrary: () => ({ getAllBooks: async () => books }),
        openBookById: (id) => { window.__opened.push(id); },
    };
    window.eval(SCRIPT);
    return window;
}

function pressCtrlK(window, opts = {}) {
    window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, ...opts }));
}

// Async kitap yüklemesini (microtask + async getAllBooks) boşalt.
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function type(window, value) {
    const input = window.document.querySelector('.book-switcher-input');
    input.value = value;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

test('Ctrl+K paleti açar; kitaplar render edilir (silinmişler hariç)', async () => {
    const w = env([
        { id: 1, title: 'Moby Dick', author: 'Melville' },
        { id: 2, title: 'Sherlock Holmes', author: 'Doyle' },
        { id: 3, title: 'Silindi', author: '', deleted: true },
    ]);
    assert.equal(w.document.querySelector('.book-switcher'), null, 'başlangıçta palet yok');
    pressCtrlK(w);
    await flush();
    const dialog = w.document.querySelector('.book-switcher');
    assert.ok(dialog, 'Ctrl+K paleti açmalı');
    assert.equal(dialog.querySelectorAll('.book-switcher-item').length, 2, 'silinmiş hariç iki kitap');
});

test('girdi filtresi listeyi daraltır (başlık + yazar, case-insensitive)', async () => {
    const w = env([
        { id: 1, title: 'Moby Dick', author: 'Melville' },
        { id: 2, title: 'Sherlock Holmes', author: 'Doyle' },
    ]);
    pressCtrlK(w);
    await flush();
    type(w, 'moby');
    let items = w.document.querySelectorAll('.book-switcher-item');
    assert.equal(items.length, 1, 'başlık eşleşmesi');
    assert.ok(items[0].textContent.includes('Moby Dick'));
    type(w, 'DOYLE');
    items = w.document.querySelectorAll('.book-switcher-item');
    assert.equal(items.length, 1, 'yazar eşleşmesi (case-insensitive)');
    assert.ok(items[0].textContent.includes('Sherlock'));
});

test('subsequence eşleşmesi: parçalı sorgu da bulur (md → Moby Dick)', async () => {
    const w = env([
        { id: 1, title: 'Moby Dick', author: 'Melville' },
        { id: 2, title: 'Anna Karenina', author: 'Tolstoy' },
    ]);
    pressCtrlK(w);
    await flush();
    type(w, 'md'); // "moby dick": m…d subsequence (alt-dize değil)
    const items = w.document.querySelectorAll('.book-switcher-item');
    assert.equal(items.length, 1, 'yalnız Moby Dick eşleşmeli');
    assert.ok(items[0].textContent.includes('Moby Dick'));
});

test('sıralama: prefix/alt-dize eşleşmesi subsequence\'in üstünde', async () => {
    const w = env([
        { id: 1, title: 'X Mob Y', author: '' }, // "moby" yalnız subsequence
        { id: 2, title: 'Moby', author: '' },      // "moby" prefix (1000)
    ]);
    pressCtrlK(w);
    await flush();
    type(w, 'moby');
    const items = w.document.querySelectorAll('.book-switcher-item');
    assert.equal(items.length, 2, 'iki eşleşme');
    assert.ok(items[0].textContent.includes('Moby'), 'prefix (Moby) üstte');
    assert.ok(items[1].textContent.includes('X Mob Y'), 'subsequence (X Mob Y) altta');
});

test('ok tuşlarıyla gezinme + Enter seçileni açar (openBookById) + paleti kapatır', async () => {
    const w = env([
        { id: 1, title: 'A', author: '' },
        { id: 2, title: 'B', author: '' },
        { id: 3, title: 'C', author: '' },
    ]);
    pressCtrlK(w);
    await flush();
    const dialog = w.document.querySelector('.book-switcher');
    dialog.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    dialog.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.deepEqual(w.__opened, [2], 'Enter seçilen (ikinci) kitabı açmalı');
    assert.equal(w.document.querySelector('.book-switcher'), null, 'açınca palet kapanmalı');
});

test('boş sonuç: "bulunamadı" durumu görünür', async () => {
    const w = env([{ id: 1, title: 'Moby Dick', author: '' }]);
    pressCtrlK(w);
    await flush();
    type(w, 'zzzz yok');
    assert.ok(w.document.querySelector('.book-switcher-empty'), 'boş durumu görünmeli');
    assert.equal(w.document.querySelectorAll('.book-switcher-item').length, 0);
});

test('kapatma diyaloğu kaldırır; Ctrl+K yeniden açar (isOpen sıfırlanır)', async () => {
    const w = env([{ id: 1, title: 'A', author: '' }]);
    pressCtrlK(w);
    await flush();
    assert.ok(w.document.querySelector('.book-switcher'));
    w.document.querySelector('.book-switcher').close();
    assert.equal(w.document.querySelector('.book-switcher'), null, 'kapatınca DOM\'dan kalkmalı');
    pressCtrlK(w);
    await flush();
    assert.ok(w.document.querySelector('.book-switcher'), 'kapat sonrası yeniden açılmalı');
});

test('guard\'lar: Ctrl+Shift+K ve Ctrl+Alt+K açmaz; düz "k" açmaz', () => {
    const w = env([]);
    w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'k', ctrlKey: true, shiftKey: true, bubbles: true }));
    assert.equal(w.document.querySelector('.book-switcher'), null, 'Ctrl+Shift+K açmamalı');
    w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'k', ctrlKey: true, altKey: true, bubbles: true }));
    assert.equal(w.document.querySelector('.book-switcher'), null, 'Ctrl+Alt+K açmamalı');
    w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'k', bubbles: true }));
    assert.equal(w.document.querySelector('.book-switcher'), null, 'düz k açmamalı');
});

test('kablo: index.html controller\'ı yüklüyor', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
    assert.ok(html.includes('book-switcher-controller.js'), 'index.html controller\'ı yüklemiyor');
});