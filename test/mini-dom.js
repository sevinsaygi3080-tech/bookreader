// script.js'in vurgu/not akışında kullandığı DOM yüzeyini taklit eden minimal DOM (jsdom
// gerektirmez; her Node sürümünde çalışır). Kullananlar: highlight-flow, highlight-menu,
// highlight-quarantine-recovery, epub-highlight-delete-policy, highlight-restore-occurrence.
class TextNode {
    constructor(text) {
        this.nodeType = 3;
        this.textContent = String(text);
        this.parentNode = null;
    }
    get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
    get length() { return this.textContent.length; }
    splitText(off) {
        const rest = this.textContent.slice(off);
        this.textContent = this.textContent.slice(0, off);
        const node = new TextNode(rest);
        const p = this.parentNode;
        if (p) {
            const i = p.childNodes.indexOf(this);
            p.childNodes.splice(i + 1, 0, node);
            node.parentNode = p;
        }
        return node;
    }
}

class Element {
    constructor(tag) {
        this.nodeType = 1;
        this.tagName = String(tag).toUpperCase();
        this.childNodes = [];
        this.parentNode = null;
        this.className = '';
        this.dataset = {};
        this.listeners = {};
        this.style = {};
        this.attributes = {};
    }
    get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
    get textContent() {
        return this.childNodes.map((c) => c.textContent).join('');
    }
    set textContent(v) {
        this.childNodes = [];
        const t = new TextNode(v);
        t.parentNode = this;
        this.childNodes.push(t);
    }
    get classList() {
        const self = this;
        return {
            contains: (c) => self.className.split(/\s+/).includes(c),
            toggle: (c, force) => {
                const set = new Set(self.className.split(/\s+/).filter(Boolean));
                if (force === undefined ? !set.has(c) : force) set.add(c); else set.delete(c);
                self.className = [...set].join(' ');
            },
        };
    }
    appendChild(node) {
        if (node.parentNode) node.parentNode.removeChild(node);
        node.parentNode = this;
        this.childNodes.push(node);
        return node;
    }
    append(...nodes) {
        for (const node of nodes) this.appendChild(node);
    }
    replaceChildren(...nodes) {
        for (const c of this.childNodes) c.parentNode = null;
        this.childNodes = [];
        this.append(...nodes);
    }
    contains(node) {
        let el = node;
        while (el) {
            if (el === this) return true;
            el = el.parentNode;
        }
        return false;
    }
    focus() { this.focused = true; }
    insertBefore(node, ref) {
        if (node.parentNode) node.parentNode.removeChild(node);
        node.parentNode = this;
        const i = ref ? this.childNodes.indexOf(ref) : -1;
        if (i === -1) this.childNodes.push(node);
        else this.childNodes.splice(i, 0, node);
        return node;
    }
    removeChild(node) {
        const i = this.childNodes.indexOf(node);
        if (i !== -1) this.childNodes.splice(i, 1);
        node.parentNode = null;
    }
    replaceWith(node) {
        const p = this.parentNode;
        if (!p) return;
        const i = p.childNodes.indexOf(this);
        p.childNodes.splice(i, 1, node);
        node.parentNode = p;
        this.parentNode = null;
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    setAttribute(k, v) { this.attributes[k] = String(v); }
    getAttribute(k) { return this.attributes[k] === undefined ? null : this.attributes[k]; }
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
    matchesClass(cls) { return this.className.split(/\s+/).includes(cls); }
    matches(sel) {
        // 'tag', '.class', 'tag.class' desteklenir (yerel doğrulama için yeterli)
        const m = /^([a-zA-Z]*)(\.[a-zA-Z-]+)?$/.exec(sel);
        if (!m) return false;
        if (m[1] && this.tagName !== m[1].toUpperCase()) return false;
        if (m[2] && !this.matchesClass(m[2].slice(1))) return false;
        return true;
    }
    closest(sel) {
        let el = this;
        while (el && el.nodeType === 1) {
            if (el.matches(sel)) return el;
            el = el.parentElement;
        }
        return null;
    }
    *descendants() {
        for (const c of this.childNodes) {
            if (c.nodeType === 1) {
                yield c;
                yield* c.descendants();
            }
        }
    }
    querySelectorAll(sel) {
        return [...this.descendants()].filter((el) => el.matches(sel));
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    normalize() {
        for (const c of this.childNodes) if (c.nodeType === 1) c.normalize();
        const merged = [];
        for (const c of this.childNodes) {
            const last = merged[merged.length - 1];
            if (c.nodeType === 3 && last && last.nodeType === 3) {
                last.textContent += c.textContent;
                c.parentNode = null;
            } else {
                merged.push(c);
            }
        }
        this.childNodes = merged;
    }
    cloneNode(deep) {
        const el = new Element(this.tagName);
        el.className = this.className;
        el.dataset = { ...this.dataset };
        el.attributes = { ...this.attributes };
        if (deep) {
            for (const c of this.childNodes) {
                const copy = c.nodeType === 3 ? new TextNode(c.textContent) : c.cloneNode(true);
                copy.parentNode = el;
                el.childNodes.push(copy);
            }
        }
        return el;
    }
}

function makeDocument() {
    const listeners = {};
    return {
        body: new Element('body'),
        querySelector: () => null,
        addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
        removeEventListener(type, fn) {
            listeners[type] = (listeners[type] || []).filter((f) => f !== fn);
        },
        createElement: (tag) => new Element(tag),
        createTextNode: (text) => new TextNode(text),
        createTreeWalker(root, whatToShow) {
            const texts = [];
            const walk = (node) => {
                for (const c of node.childNodes) {
                    if (c.nodeType === 3) texts.push(c);
                    else if (c.nodeType === 1) walk(c);
                }
            };
            walk(root);
            let i = -1;
            return { nextNode: () => (++i < texts.length ? texts[i] : null) };
        },
    };
}

const NodeFilter = { SHOW_TEXT: 4 };

// Kurulum: <div class="pdf-page-container" data-page="1"><div class="textLayer">...spanlar...</div></div>
function setup(...spanTexts) {
    const doc = makeDocument();
    const container = new Element('div');
    container.className = 'pdf-container';
    const page = new Element('div');
    page.className = 'pdf-page-container';
    page.dataset.page = '1';
    const layer = new Element('div');
    layer.className = 'textLayer';
    for (const t of spanTexts) {
        const span = new Element('span');
        span.textContent = t;
        layer.appendChild(span);
    }
    page.appendChild(layer);
    container.appendChild(page);
    container.querySelector = (sel) => {
        if (sel.startsWith('.pdf-page-container')) return page;
        return Element.prototype.querySelector.call(container, sel);
    };
    return { doc, container, page, layer, NodeFilter };
}

module.exports = { setup, NodeFilter, makeDocument, Element, TextNode };
