// AISummaryController testleri: panel aç/kapa, otomatik özet, soru-cevap ve
// içerik yok senaryosu. Modül vm içinde koşturulur; DOM yüzeyi el yapımı stub'dır.
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'ai-summary-controller.js'), 'utf8');

function makeEnv({ pageText = 'örnek sayfa metni', summaries } = {}) {
    const byId = new Map();
    const calls = { setSidebarOpen: [], summarize: [], answerQuestion: [] };

    function makeEl(tag = 'div') {
        const handlers = {};
        const el = {
            tagName: String(tag).toUpperCase(),
            children: [],
            style: {},
            value: '',
            textContent: '',
            innerHTML: '',
            classList: {
                _set: new Set(['hidden']),
                add(c) { this._set.add(c); },
                remove(c) { this._set.delete(c); },
                contains(c) { return this._set.has(c); },
                toggle(c, force) { force ? this._set.add(c) : this._set.delete(c); },
            },
            addEventListener(name, fn) { handlers[name] = fn; },
            fire(name, e) { return handlers[name]?.(e || {}); },
            click() { return handlers.click?.({}); },
            appendChild(child) { el.children.push(child); if (child.id) byId.set(child.id, child); },
            replaceChildren(...nodes) { el.children = [...nodes]; el.innerHTML = ''; },
            querySelector(sel) {
                const m = sel.match(/^#(.+)$/);
                if (!m) return null;
                return byId.get(m[1]) || el.children.find(c => c.id === m[1]) || null;
            },
        };
        // innerHTML atanınca id="..." geçen her düğüm için stub üret (kayda al)
        let lastHtml = '';
        Object.defineProperty(el, 'innerHTML', {
            get: () => lastHtml,
            set(html) {
                lastHtml = String(html);
                const re = /id="([^"]+)"/g;
                let m;
                while ((m = re.exec(lastHtml)) !== null) {
                    if (!byId.has(m[1])) byId.set(m[1], makeEl('div'));
                }
            },
            configurable: true,
        });
        return el;
    }

    const body = makeEl('body');
    const document = {
        body,
        createElement: (tag) => makeEl(tag),
        createTextNode: (text) => ({ textContent: String(text), nodeType: 3 }),
        getElementById: (id) => byId.get(id) || null,
        querySelector: () => null, // iframe/textLayer seçicileri: içerik yok yolu için
    };

    const window = {
        SharedTextSummary: {
            summarize(text, n) { calls.summarize.push([text, n]); return summaries?.summarize || { summary: 'kısa özet', keywords: ['anahtar', 'kelime'] }; },
            answerQuestion(text, q, n) { calls.answerQuestion.push([text, q, n]); return summaries?.answer || { answer: 'verilen cevap', score: 1 }; },
            compressionRatio(s, t) { return 42; },
        },
        I18n: { current: () => 'tr', t: (k) => k },
    };
    if (pageText !== null) {
        window.PdfViewer = { instance: { getCurrentPageText: () => pageText } };
    } else {
        window.PdfViewer = { instance: { getCurrentPage: () => 1 } }; // metin çıkmaz: boş sayfa
    }

    vm.runInNewContext(SCRIPT, { window, document, setTimeout: (fn) => fn(), console });

    const facade = {
        getCurrentFormat: () => 'pdf',
        setSidebarOpen: (open, fromPanel) => calls.setSidebarOpen.push([open, fromPanel]),
    };
    window.AISummaryController.init(facade);
    return { ctrl: window.AISummaryController, calls, document };
}

// async işleyiciler mikro göreve ertelenir; testler bunu bekler
const flush = () => new Promise((r) => setImmediate(r));

test('toggle: panel açılır, kenar menüsü açılır ve özet otomatik çalışır', async () => {
    const { ctrl, calls, document } = makeEnv();
    assert.equal(ctrl.isOpen(), false);
    ctrl.toggle();
    assert.equal(ctrl.isOpen(), true);
    await flush();
    assert.deepEqual(calls.setSidebarOpen, [[true, true]]);
    const result = document.getElementById('ai-summary-result');
    assert.equal(result.textContent, 'kısa özet');
    assert.deepEqual(calls.summarize[0], ['örnek sayfa metni', 3]);
    const meta = document.getElementById('ai-meta');
    assert.ok(meta.children.some((c) => String(c.textContent || '').includes('anahtar, kelime')), 'anahtar sözcükler metin düğümünde olmalı');
    // sıkıştırma oranı satırı eklenir
    const ratio = meta.children.find(c => c.className === 'ai-compression');
    assert.ok(ratio && ratio.textContent.includes('%42'));
});

test('ask: soru boşsa işlem yapmaz, doluysa cevap yazar', async () => {
    const { ctrl, calls, document } = makeEnv();
    ctrl.open();
    await flush();
    calls.answerQuestion.length = 0;
    const input = document.getElementById('ai-question-input');
    const answer = document.getElementById('ai-answer-result');
    document.getElementById('ai-ask-btn').click(); // boş soru: no-op
    await flush();
    assert.equal(calls.answerQuestion.length, 0);
    input.value = '  kahraman kim?  ';
    document.getElementById('ai-ask-btn').click();
    await flush();
    assert.deepEqual(calls.answerQuestion[0], ['örnek sayfa metni', 'kahraman kim?', 3]);
    assert.equal(answer.textContent, 'verilen cevap');
});

test('ask: Enter tuşu soruyu gönderir', async () => {
    const { ctrl, calls, document } = makeEnv();
    ctrl.open();
    await flush();
    calls.answerQuestion.length = 0;
    const input = document.getElementById('ai-question-input');
    input.value = 'konu nedir?';
    input.fire('keypress', { key: 'Enter' });
    await flush();
    assert.equal(calls.answerQuestion.length, 1);
    input.fire('keypress', { key: 'a' }); // başka tuş: göndermez
    await flush();
    assert.equal(calls.answerQuestion.length, 1);
});

test('içerik yoksa özet ve cevap yerine uyarı yazar', async () => {
    const { ctrl, document } = makeEnv({ pageText: null });
    ctrl.open(); // otomatik özet boş metinle çalışır
    await flush();
    const result = document.getElementById('ai-summary-result');
    assert.equal(result.textContent, 'ai.noContent');
});

test('close ve toggle döngüsü: panel kapanır, kenar menüsü kapatılır', () => {
    const { ctrl, calls } = makeEnv();
    ctrl.open();
    ctrl.close();
    assert.equal(ctrl.isOpen(), false);
    assert.deepEqual(calls.setSidebarOpen, [[true, true], [false, true]]);
    ctrl.toggle(); // yeniden açar
    assert.equal(ctrl.isOpen(), true);
    ctrl.toggle(); // yeniden kapatır
    assert.equal(ctrl.isOpen(), false);
});
