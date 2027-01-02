// Uygulama içi metin sorma penceresi. Electron window.prompt()'u desteklemez.
// askText(mesaj, başlangıç) -> girilen metin; iptal/Escape ise null.
//
// Eşzamanlı çağrılar (2027-01 düzeltmesi): eskiden 'if (open) return null'
// koruması VARDI — close olayı bir task olarak geciktiğinde (durum: task
// kuyruğu baskısı) ikinci çağrı pencere açmadan SESSİZCE null dönerdi;
// çağıran (ör. bulk-untag akışı) bunu "kullanıcı iptal etti" sanıp işlemi
// atlıyordu. Smoke kanıtı (2027-01-01 bulk-tag): ikinci pencere hiç açılmadı.
// Düzeltme: çağrılar kuyruğa alınır, pencereler sırayla açılır — iç zamanlama
// asla kullanıcı iptali olarak yüzeye çıkmaz. Gerçek iptal (Escape/İptal)
// hâlâ null döner.
//
// Kayıt disiplini ("Karar Alanının Dönüşümü" — mekanizma kayıttan belirlenir):
// yaşam döngüsü olayları diagAction ile kaydedilir (içerik DEĞİL, yalnız faz +
// returnValue türü — gizlilik). Bir dahaki flake'te zaman damgalı seri,
// mekanizmayı davranış varsayımıyla değil kayıtla belirler.
(function () {
    let open = false;
    const pending = []; // açık pencere bekleyen çağrılar (mesaj + initial + resolve)

    function diag(phase, extra) {
        try { window.diagAction?.('ask-text', { phase, ...extra }); } catch (_) { /* teşhis asla akışı bozmaz */ }
    }

    function askText(message, initial = '') {
        return new Promise((resolve) => {
            const call = { message, initial: String(initial ?? ''), resolve };
            if (open) {
                pending.push(call);
                diag('queued', { queueLength: pending.length });
                return;
            }
            launch(call);
        });
    }

    function launch(call) {
        open = true;
        const t = (key, fallback) => window.I18n?.t?.(key) || fallback;
        const dialog = document.createElement('dialog');
        dialog.className = 'ask-text';
        const form = document.createElement('form');
        form.method = 'dialog';
        const label = document.createElement('label');
        label.textContent = call.message;
        const input = document.createElement('input');
        input.type = 'text';
        input.value = call.initial;
        label.appendChild(input);
        const row = document.createElement('div');
        row.className = 'ask-text-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'ask-text-cancel';
        cancel.textContent = t('dialog.cancel', 'İptal');
        const ok = document.createElement('button');
        ok.type = 'submit';
        ok.value = 'ok';
        ok.className = 'ask-text-ok';
        ok.textContent = t('dialog.ok', 'Tamam');
        row.append(cancel, ok);
        form.append(label, row);
        dialog.appendChild(form);
        // Yazarken okuyucu kısayolları (ok tuşları, +/-, Ctrl+P) tetiklenmesin.
        dialog.addEventListener('keydown', (e) => e.stopPropagation());
        cancel.addEventListener('click', () => dialog.close(''));
        document.body.appendChild(dialog);
        dialog.addEventListener('close', () => {
            open = false;
            dialog.remove();
            const answered = dialog.returnValue === 'ok';
            // returnValue yalnız 'ok' ise değer; iptal/Escape → null (sözleşme).
            diag('closed', { answered, queueLength: pending.length });
            call.resolve(answered ? input.value : null);
            const next = pending.shift();
            if (next) launch(next); // zincir: sıradaki pencere sırayla açılır
        });
        dialog.showModal();
        input.select();
        diag('open', { queueLength: pending.length });
    }

    window.askText = askText;
})();