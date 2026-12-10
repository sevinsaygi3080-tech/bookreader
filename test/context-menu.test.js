// showContextMenu davranışı: gerçek fonksiyon gövdesi vm sandbox'ında sahte DOM ile
// (öğe/separator çizimi, tıklama, Esc ile odak geri kazanımı, ↑/↓ gezinme, dış tıklama).
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'script.js'), 'utf8');

function extractMenuCode() {
    const start = SCRIPT.indexOf('let activeContextMenu');
    const end = SCRIPT.indexOf('// Okuma ilerlemesi çubuğuna vurgu işaretleri basar');
    assert.ok(start >= 0 && end > start, 'bağlam menüsü kodu bulunamadı');
    return SCRIPT.slice(start, end);
}

function makeEl(tag) {
    const el = {
        tagName: String(tag).toUpperCase(),
        className: '',
        textContent: '',
        dataset: {},
        style: {},
        children: [],
        listeners: {},
        parentNode: null,
        isConnected: true,
        _focused: false,
        setAttribute(name, value) { this['attr:' + name] = value; },
        appendChild(child) { this.children.push(child); child.parentNode = this; return child; },
        remove() {
            if (this.parentNode) {
                const i = this.parentNode.children.indexOf(this);
                if (i >= 0) this.parentNode.children.splice(i, 1);
                this.parentNode = null;
            }
            this.isConnected = false;
        },
        contains(other) {
            let n = other;
            while (n) { if (n === this) return true; n = n.parentNode; }
            return false;
        },
        addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); },
        focus() { this._focused = true; doc.activeElement = this; },
        click() { (this.listeners.click || []).forEach(fn => fn({ stopPropagation() {}, target: this })); },
        getBoundingClientRect() { return { width: 160, height: 90 }; },
    };
    return el;
}

const doc = {
    activeElement: null,
    body: null,
    documentElement: { clientWidth: 1000, clientHeight: 800 },
    _listeners: {},
    createElement: (tag) => makeEl(tag),
    addEventListener(name, fn) { (this._listeners[name] ||= []).push(fn); },
    removeEventListener(name, fn) {
        const l = this._listeners[name] || [];
        const i = l.indexOf(fn);
        if (i >= 0) l.splice(i, 1);
    },
    dispatch(name, event) { (this._listeners[name] || []).slice().forEach(fn => fn(event)); },
};
doc.body = makeEl('body');

function loadMenu() {
    const ctx = { document: doc, window: { innerWidth: 1000, innerHeight: 800 }, console };
    vm.runInNewContext(extractMenuCode(), ctx);
    return vm.runInNewContext('({ showContextMenu, closeContextMenu })', ctx);
}

test('context-menu: öğeler + separator çizilir, tıklama eylemi çağırıp kapatır', () => {
    doc.body.children.length = 0;
    doc._listeners = {};
    const { showContextMenu } = loadMenu();
    let clicked = '';
    const menu = showContextMenu(10, 20, [
        { label: 'Bir', action: () => { clicked = 'bir'; } },
        'separator',
        { label: 'İki', danger: true, action: () => { clicked = 'iki'; } },
    ]);
    assert.ok(menu, 'menü dönmeli');
    assert.strictEqual(menu.className, 'context-menu');
    assert.strictEqual(menu['attr:role'], 'menu');
    const buttons = menu.children.filter(c => c.tagName === 'BUTTON');
    assert.strictEqual(buttons.length, 2);
    assert.strictEqual(menu.children[1].className, 'context-menu-separator');
    assert.ok(buttons[1].className.includes('danger'));
    assert.strictEqual(doc.activeElement, buttons[0], 'ilk öğe odaklanmalı');
    buttons[1].click();
    assert.strictEqual(clicked, 'iki');
    assert.strictEqual(doc.body.children.includes(menu), false, 'tıklama sonrası menü kapanmalı');
});

test('context-menu: Esc kapatır ve odağı tetikleyene geri verir; ok tuşları gezinir', () => {
    doc.body.children.length = 0;
    doc._listeners = {};
    const { showContextMenu } = loadMenu();
    const trigger = makeEl('button');
    doc.body.appendChild(trigger);
    const menu = showContextMenu(10, 20, [
        { label: 'Bir', action: () => {} },
        { label: 'İki', action: () => {} },
        { label: 'Üç', action: () => {} },
    ], { trigger });
    const buttons = menu.children.filter(c => c.tagName === 'BUTTON');
    doc.dispatch('keydown', { key: 'ArrowDown', preventDefault() {} });
    assert.strictEqual(doc.activeElement, buttons[1], 'ArrowDown ikinci öğeye gitmeli');
    doc.dispatch('keydown', { key: 'ArrowUp', preventDefault() {} });
    assert.strictEqual(doc.activeElement, buttons[0]);
    doc.dispatch('keydown', { key: 'Escape', preventDefault() {} });
    assert.strictEqual(doc.body.children.includes(menu), false, 'Escape kapatmalı');
    assert.strictEqual(trigger._focused, true, 'odak tetikleyene dönmeli');
});

test('context-menu: dış tıklama kapatır, konum pencereye kırpılır', () => {
    doc.body.children.length = 0;
    doc._listeners = {};
    const { showContextMenu } = loadMenu();
    const menu = showContextMenu(99999, 99999, [{ label: 'Bir', action: () => {} }]);
    // rect 160x90, pencere 1000x800 -> sol: 1000-160-8=832, üst: 800-90-8=702
    assert.strictEqual(menu.style.left, '832px');
    assert.strictEqual(menu.style.top, '702px');
    const outside = makeEl('div');
    doc.dispatch('pointerdown', { target: outside });
    assert.strictEqual(doc.body.children.includes(menu), false, 'dış tıklama kapatmalı');
});
