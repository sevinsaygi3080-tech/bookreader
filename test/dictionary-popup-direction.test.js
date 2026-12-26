// Çeviri düğmesinin etiketi ile açtığı adresin yönü tutarlı olmalı.
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SharedDictionary = require('../src/shared/dictionary.js');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'dictionary-popup.js'), 'utf8');

function lookup(uiLang, docLang) {
    const el = () => {
        const handlers = {};
        return {
            textContent: '', style: {},
            classList: { add: () => {}, remove: () => {}, contains: () => true },
            addEventListener: (name, fn) => { handlers[name] = fn; },
            fire: (name, event) => handlers[name](event || {}),
        };
    };
    const [wrapper, word, lookupBtn, translateBtn, closeBtn] = [el(), el(), el(), el(), el()];
    const parts = {
        '.dictionary-word': word, '.dictionary-lookup-btn': lookupBtn,
        '.dictionary-translate-btn': translateBtn, '.dictionary-close-btn': closeBtn,
    };
    const dictionary = { querySelector: (s) => parts[s] };
    const doc = Object.assign(el(), { getSelection: () => ({ toString: () => 'test' }) });
    let opened = null;
    const window = {
        SharedDictionary,
        I18n: { current: () => uiLang, t: (key) => key },
        electronAPI: { openDictionaryWindow: (url) => { opened = url; } },
    };
    vm.runInNewContext(SCRIPT, {
        window, setTimeout: () => 1, diagAction: () => {},
        document: { querySelector: (s) => (s === '.dictionary' ? dictionary : wrapper), addEventListener: () => {} },
    });
    window.setupDictionaryPopup(doc, docLang);
    doc.fire('dblclick', {});
    const label = translateBtn.textContent;
    translateBtn.fire('click');
    return { label, url: opened };
}

for (const [ui, docLang, key, part] of [
    ['tr', null, 'trEn', 'turkce-ingilizce'],
    ['en', null, 'enTr', 'turkish-english'],
    ['tr', 'en-US', 'enTr', 'turkish-english'],
    ['en', 'tr', 'trEn', 'turkce-ingilizce'],
]) {
    test(`çeviri yönü: arayüz=${ui}, belge=${docLang}`, () => {
        const out = lookup(ui, docLang);
        assert.ok(out.label.endsWith(key), out.label);
        assert.ok(out.url.includes(part), out.url);
    });
}

test('detectLanguage: İngilizce ve Türkçe metni ayırır, belirsizde null', () => {
    const D = require('../src/shared/dictionary.js');
    assert.equal(D.detectLanguage('The cat is on the roof and that is fine'), 'en');
    assert.equal(D.detectLanguage('Bu kitap bir örnek ve çok güzel'), 'tr');
    assert.equal(D.detectLanguage('12345'), null);
});
