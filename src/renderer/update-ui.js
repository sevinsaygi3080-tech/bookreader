// Güncelleme UI bağlaması: durum metni, kanal seçimi, denetim/kurulum akışı.
// app.js'teki BookReaderApp.#bindUpdateButtons buraya taşındı (davranış aynı).
(function () {
    window.bindUpdateButtons = function () {
        const status = document.getElementById('update-status');
        const isChecksumFailure = (info) => !!info?.checksum || info?.code === 'ERR_CHECKSUM_MISMATCH'
            || /checksum mismatch/i.test(String(info?.error || ''));
        // IPC dönüşü ile 'error' olayı aynı hatayı iki kez bildirebilir; tek kart göster.
        let lastUpdateErrorKey = '';
        let lastUpdateErrorAt = 0;
        const showUpdateError = (info, { toast = true } = {}) => {
            const checksum = isChecksumFailure(info);
            if (status) {
                status.textContent = checksum
                    ? toastText('settings.updateStatus.checksumFailed')
                    : toastText('notify.update.failed');
            }
            // Ham hata (başlıklar, yollar) kullanıcıya değil günlüğe.
            if (!checksum) console.warn('[Update]', info?.error || '');
            if (checksum) {
                const installBtn = document.getElementById('install-update-btn');
                if (installBtn) installBtn.hidden = true;
            }
            if (!toast) return;
            const key = checksum ? 'ERR_CHECKSUM_MISMATCH' : String(info?.error || '');
            const now = Date.now();
            if (key === lastUpdateErrorKey && now - lastUpdateErrorAt < 5000) return;
            lastUpdateErrorKey = key;
            lastUpdateErrorAt = now;
            const message = checksum
                ? toastText('notify.update.checksumFailed')
                : toastText('notify.update.failed');
            window.showToast?.('error', message, checksum ? { ttlMs: 0 } : undefined);
        };
        // Kurulum: indirilmediyse main indirir (pending); indirilmişse quitAndInstall.
        const doInstall = async () => {
            const r = await window.electronAPI?.installUpdate?.().catch(() => null);
            if (r?.pending) {
                window.showToast?.('info', toastText('notify.update.downloading'));
            } else if (r && !r.success) {
                showUpdateError(r);
            }
        };
        const install = document.getElementById('install-update-btn');
        const autoBox = document.getElementById('update-autocheck');
        if (autoBox) {
            autoBox.checked = Storage.get('updateAutoCheck', '1') !== '0';
            autoBox.addEventListener('change', () => {
                Storage.set('updateAutoCheck', autoBox.checked ? '1' : '0');
            });
        }
        const channelSelect = document.getElementById('update-channel');
        (async () => {
            try {
                const current = await window.electronAPI?.getUpdateChannel?.();
                if (channelSelect && current?.success) channelSelect.value = current.channel;
            } catch (_) {}
        })();
        channelSelect?.addEventListener('change', async () => {
            const wanted = channelSelect.value === 'beta' ? 'beta' : 'stable';
            try {
                const result = await window.electronAPI?.setUpdateChannel?.(wanted);
                if (!result?.success) throw new Error(result?.error || window.I18n?.t?.('settings.updateStatus.default'));
                if (channelSelect) channelSelect.value = result.channel;
                await runCheck();
            } catch (err) {
                const current = await window.electronAPI?.getUpdateChannel?.().catch(() => null);
                if (channelSelect && current?.success) channelSelect.value = current.channel;
                window.showToast?.('error', toastText('notify.error', { error: err?.message || String(err) }));
            }
        });
        // Denetim yarışı: yalnızca en güncel denetimin sonucu uygulanır. Açılıştaki
        // sessiz denetim, elle denetimden sonra çözülürse bayat durumu geri yazamaz.
        let updateCheckSeq = 0;
        let silentCheck = false; // sessiz denetimde updater 'error' olayı da bildirim göstermez
        const runCheck = async ({ silent = false } = {}) => {
            if (!window.electronAPI?.checkForUpdates) return;
            const seq = ++updateCheckSeq;
            silentCheck = silent;
            try {
                const result = await window.electronAPI.checkForUpdates();
                if (seq !== updateCheckSeq) return;
                if (!result.configured) {
                    if (status) status.textContent = result.reason || toastText('settings.updateStatus.default');
                    if (install) install.hidden = true;
                } else if (result.error) {
                    if (install) install.hidden = true; // önceki sonuçtan kalan Yükle eylemi bayat olabilir
                    showUpdateError(result, { toast: !silent });
                } else if (result.available) {
                    const channelSuffix = result.channel === 'beta'
                        ? toastText('settings.updateChannel.betaSuffix')
                        : '';
                    if (status) status.textContent = toastText('settings.updateStatus.available', { version: result.version, suffix: channelSuffix });
                    if (install) install.hidden = false;
                    window.showToast?.('info', toastText('notify.update.available', { version: result.version }), {
                        action: { label: toastText('notify.update.install'), fn: () => doInstall() },
                        ttlMs: 0,
                    });
                } else {
                    if (status) status.textContent = toastText('notify.update.upToDate');
                    if (install) install.hidden = true; // önceki kullanılabilir sonuçtan kalan eylemi temizle
                    if (!silent) window.showToast?.('success', toastText('notify.update.upToDate'));
                }
            } catch (err) {
                if (seq !== updateCheckSeq) return;
                if (status) status.textContent = `Kontrol başarısız: ${err?.message || err}`;
                if (!silent) window.showToast?.('error', toastText('notify.error', { error: err?.message || err }));
            } finally {
                if (seq === updateCheckSeq) silentCheck = false;
            }
        };
        document.getElementById('check-updates-btn')?.addEventListener('click', () => runCheck());
        install?.addEventListener('click', () => { doInstall(); });
        window.electronAPI?.onUpdateAvailable?.((info) => {
            if (install) install.hidden = false;
            window.showToast?.('info', toastText('notify.update.available', { version: info?.version || '' }), {
                action: { label: toastText('notify.update.install'), fn: () => doInstall() },
                ttlMs: 0,
            });
        });
        window.electronAPI?.onUpdateDownloaded?.((info) => {
            if (install) install.hidden = false;
            window.showToast?.('success', toastText('notify.update.downloaded', { version: info?.version || '' }), {
                action: { label: toastText('notify.update.restart'), fn: () => doInstall() },
                ttlMs: 0,
            });
        });
        window.electronAPI?.onUpdateError?.((info) => {
            showUpdateError(info || {}, { toast: !silentCheck });
        });
        // Açılışta sessiz denetim (kullanıcı kapatmadıysa): yalnızca sonuç varsa bildirir.
        // Kullanıcı 3 sn içinde elle denetim yaptıysa sessiz denetim atlanır; bayat
        // sonuç, elle denetimin/kurulum hatasının gösterdiği durumu ezemez.
        if (autoBox?.checked) {
            const seqAtSchedule = updateCheckSeq;
            setTimeout(() => {
                if (updateCheckSeq !== seqAtSchedule) return;
                runCheck({ silent: true }).catch(() => {});
            }, 3000);
        }
    };
})();
