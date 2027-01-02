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

// Sözleşme değişimi (2027-01): eskiden eşzamanlı ikinci çağrı ANINDA null
// dönerdi (sessiz iptal — bulk-tag flake kanıtı: iç zamanlama kullanıcı
// iptali olarak yüzeye çıkıyordu). Artık kuyruğa alınır, birinci kapanınca
// sırayla açılır ve GERÇEK yanıtı alır.
test('askText: İptal null döndürür; eşzamanlı çağrı kuyruğa alınır (sessiz iptal yok)', async () => {
    const w = env();
    const p1 = w.askText('Soru');
    const p2 = w.askText('İkinci');
    let settled = false;
    p2.then(() => { settled = true; });
    await Promise.resolve(); // mikrotask turu: p2 kuyruktayken çözülmamalı
    assert.equal(settled, false, 'eşzamanlı çağrı anında çözülmameli (kuyrukta olmalı)');
    w.document.querySelector('.ask-text-cancel').click();
    assert.equal(await p1, null, 'iptal null döndürür');
    // Zincir: ikinci pencere açılır ve kendi yanıtını alır.
    const dialog2 = w.document.querySelector('dialog');
    assert.ok(dialog2, 'kuyruktaki çağrı için pencere açılmalı');
    assert.equal(dialog2.querySelector('label')?.textContent, 'İkinci');
    dialog2.querySelector('input').value = 'cevap2';
    dialog2.close('ok');
    assert.equal(await p2, 'cevap2', 'ikinci çağrı gerçek yanıtını almalı (null değil)');
    assert.equal(w.document.querySelector('dialog'), null);
});

test('askText: üç eşzamanlı çağrı sırayla açılır, yanıt sırası korunur', async () => {
    const w = env();
    const p1 = w.askText('Bir');
    const p2 = w.askText('Iki');
    const p3 = w.askText('Uc');
    const answers = [];
    for (let i = 0; i < 3; i++) {
        const dialog = w.document.querySelector('dialog');
        assert.ok(dialog, `${i + 1}. pencere açılmalı`);
        dialog.querySelector('input').value = 'd' + (i + 1);
        dialog.close('ok');
        answers.push(await Promise.race([
            i === 0 ? p1 : i === 1 ? p2 : p3,
            new Promise((r) => setTimeout(() => r('TIMEOUT'), 1000)),
        ]));
        // Zincir: bir sonraki pencere close handler'ında senkron açılır.
    }
    assert.deepStrictEqual(answers, ['d1', 'd2', 'd3'], 'yanıt sırası korunmalı');
    assert.equal(w.document.querySelector('dialog'), null, 'tüm pencereler kaldırılmış');
});