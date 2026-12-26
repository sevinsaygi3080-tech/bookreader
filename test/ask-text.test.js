const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'ask-text.js'), 'utf8');

function env() {
    const { window } = new JSDOM('<body></body>', { runScripts: 'outside-only' });
    const proto = window.HTMLDialogElement.prototype; // jsdom modal API sunmaz
    proto.showModal = function () { this.open = true; };
    proto.close = function (v) { this.returnValue = v; this.dispatchEvent(new window.Event('close')); };
    window.eval(SCRIPT);
    return window;
}

test('askText: Tamam metni döndürür ve pencereyi kaldırır', async () => {
    const w = env();
    const p = w.askText('Soru', 5);
    const dialog = w.document.querySelector('dialog');
    assert.equal(dialog.querySelector('input').value, '5');
    dialog.querySelector('input').value = '2-3';
    dialog.close('ok');
    assert.equal(await p, '2-3');
    assert.equal(w.document.querySelector('dialog'), null);
});

test('askText: İptal null döndürür; açıkken ikinci pencere açılmaz', async () => {
    const w = env();
    const p = w.askText('Soru');
    assert.equal(await w.askText('İkinci'), null);
    w.document.querySelector('.ask-text-cancel').click();
    assert.equal(await p, null);
});
