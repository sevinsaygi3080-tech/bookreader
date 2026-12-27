const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'update-ui.js'), 'utf8');

async function run({ silent }) {
    const { window } = new JSDOM('<span id="update-status"></span><button id="check-updates-btn"></button><input type="checkbox" id="update-autocheck">', { runScripts: 'outside-only' });
    const toasts = [];
    let onError;
    let scheduled;
    window.toastText = (key) => key;
    window.showToast = (level, message) => toasts.push(message);
    window.Storage = undefined;
    window.eval(`var Storage = { get: () => '${silent ? '1' : '0'}', set() {} };`);
    window.setTimeout = (fn) => { scheduled = fn; };
    window.console.warn = () => {};
    window.electronAPI = {
        onUpdateError: (fn) => { onError = fn; },
        // electron-updater hem 'error' olayı yayar hem hata döndürür
        checkForUpdates: async () => { onError({ error: 'HttpError: 404 /tmp/x' }); return { configured: true, error: 'HttpError: 404 /tmp/x' }; },
    };
    window.eval(SCRIPT);
    window.bindUpdateButtons();
    if (silent) scheduled(); else window.document.getElementById('check-updates-btn').click();
    await new Promise((r) => setImmediate(r));
    return { toasts, status: window.document.getElementById('update-status').textContent };
}

test('sessiz denetim hatası bildirim göstermez, durum metni ham hata içermez', async () => {
    const { toasts, status } = await run({ silent: true });
    assert.deepEqual(toasts, []);
    assert.equal(status, 'notify.update.failed');
});

test('elle denetim hatası tek ve kısa bildirim gösterir', async () => {
    const { toasts } = await run({ silent: false });
    assert.deepEqual(toasts, ['notify.update.failed']);
});
