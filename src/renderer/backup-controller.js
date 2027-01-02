// Yedekleme: elle/otomatik yedek ve geri yükleme akışı.
// bookreader-backup-controller module.
class BackupController {
    #getLibrary = null;

    init({ getLibrary } = {}) {
        this.#getLibrary = getLibrary || null;
    }

    bindButtons() {
        document.getElementById('backup-export-btn')?.addEventListener('click', () => this.exportBackup());
        document.getElementById('backup-full-btn')?.addEventListener('click', () => this.exportBackup(true));
        const syncPasswordVisibility = () => {
            const input = document.getElementById('backup-password');
            if (!input) return;
            input.hidden = !(document.getElementById('backup-encrypt-check')?.checked
                || document.getElementById('backup-auto-encrypt-check')?.checked);
        };
        document.getElementById('backup-encrypt-check')?.addEventListener('change', syncPasswordVisibility);
        const autoBox = document.getElementById('backup-auto-encrypt-check');
        (async () => {
            try {
                const settings = await window.electronAPI?.backupAutoEncryptionGet?.();
                if (!autoBox || !settings) return;
                autoBox.checked = !!settings.enabled;
                autoBox.disabled = settings.encryptionAvailable === false;
                if (settings.enabled) syncPasswordVisibility();
            } catch (_) {}
        })();
        autoBox?.addEventListener('change', async (e) => {
            const status = document.getElementById('backup-status');
            const failWith = (msg) => {
                e.target.checked = !e.target.checked;
                if (status) status.textContent = msg;
                window.showToast?.('error', msg);
                syncPasswordVisibility();
            };
            try {
                if (!e.target.checked) {
                    const off = await window.electronAPI?.backupAutoEncryptionSet?.(false);
                    if (!off?.success) throw new Error(off?.error || 'bilinmeyen hata');
                    const msg = toastText('lib.backup.autoEncryptOff', null, 'Otomatik yedek parolasız kaydedilecek');
                    if (status) status.textContent = msg;
                    window.showToast?.('success', msg);
                } else {
                    const password = document.getElementById('backup-password')?.value || '';
                    if (!password.trim()) {
                        failWith(toastText('lib.backup.autoPasswordEmpty', null, 'Otomatik şifreleme için parola girin'));
                        return;
                    }
                    const on = await window.electronAPI?.backupAutoEncryptionSet?.(true, password);
                    if (!on?.success) throw new Error(on?.error || 'bilinmeyen hata');
                    const msg = toastText('lib.backup.autoEncryptOn', null, 'Otomatik yedek parolayla korunacak');
                    if (status) status.textContent = msg;
                    window.showToast?.('success', msg);
                }
            } catch (err) {
                failWith(toastText('lib.backup.autoFailed', { error: err?.message || String(err) }));
            }
            syncPasswordVisibility();
        });
        document.getElementById('backup-import-btn')?.addEventListener('click', () => {
            document.getElementById('backup-file-input')?.click();
        });
        document.getElementById('backup-file-input')?.addEventListener('change', (e) => {
            this.importBackupFile(e.target.files?.[0]);
        });
    }

    async sha256(buffer) {
        if (!globalThis.crypto?.subtle) throw new Error('SHA-256 desteklenmiyor');
        const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
        return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    }

    // Elle ve otomatik yedek aynı toplama yolu: renderer ham okur, kurallar SharedBackup'ta.
    async #collectBackupData(books) {
        const rawHighlights = {};
        const rawEpubHighlights = {};
        const bookmarks = {};
        const readingStats = {};
        books.forEach(book => {
            rawHighlights[book.id] = Storage.get(`pdf-highlights-${book.id}`, '[]');
            rawEpubHighlights[book.id] = Storage.get(`epub-highlights-${book.id}`, '[]');
            if (window.SharedBookmarks) {
                const bm = SharedBookmarks.load(Storage, book.id);
                if (bm.length) bookmarks[book.id] = bm;
            }
            if (window.SharedReadingStats) {
                const st = SharedReadingStats.load(Storage, book.id);
                if (st) readingStats[book.id] = st;
            }
        });
        // Çizimler sayfa başına ayrı anahtarda: drawing-<kitap>-p<sayfa>
        const drawings = {};
        for (let i = 0; i < Storage.length; i++) {
            const key = Storage.key(i);
            if (books.some((book) => key.startsWith(`drawing-${book.id}-p`))) drawings[key] = Storage.get(key);
        }
        const ocrTexts = await this.#getLibrary?.()?.getAllOcrText?.() || {};
        return { rawHighlights, rawEpubHighlights, bookmarks, readingStats, ocrTexts, drawings };
    }

    // Açılış otomatik yedeği (sıra 2): karar, yalnızca Storage zamanına değil doğrulanmış
    // otomatik yedek dosyasına dayanır. Sağlıklı yedek yok/eskiyse yedek main'de
    // user/backups altına yazılır (otomatik şifreleme açıksa main parola kasasıyla
    // şifreler); hata açılışı bozmaz.
    async maybeAutoBackup() {
        if (!window.electronAPI?.backupAutoSave || !SharedBackup) return false;
        const fail = (reason) => {
            const error = String(reason || 'bilinmeyen hata');
            diagAction('backup-auto-error', { error });
            const msg = toastText('lib.backup.autoFailed', { error });
            const status = document.getElementById('backup-status');
            if (status) status.textContent = msg;
            window.showToast?.('error', msg);
            return false;
        };
        const storedLast = Number(Storage.get('backup-auto-last', '')) || 0;
        let last = storedLast;
        let health;
        try {
            health = await window.electronAPI.backupHealth?.();
        } catch (err) {
            health = { success: false, healthy: false, latest: null, error: String(err?.message || err) };
        }
        if (health) {
            const goodAt = Number(health.latest?.lastGoodAt) || 0;
            last = goodAt > 0 ? goodAt : 0;
            if (goodAt > storedLast) Storage.set('backup-auto-last', String(goodAt));
        }
        if (!SharedBackup.isAutoBackupDue(last)) {
            if (health?.healthy && health.latest) {
                const whenMs = Date.parse(health.latest.exportedAt || '');
                const when = Number.isFinite(whenMs)
                    ? new Date(whenMs).toLocaleString()
                    : String(health.latest.exportedAt || '');
                const status = document.getElementById('backup-status');
                if (status) {
                    status.textContent = toastText('lib.backup.healthy', {
                        date: when,
                        count: health.latest.bookCount ?? 0,
                    }) + (health.latest.encrypted
                        ? toastText('lib.backup.healthyEncrypted', null, ' (parolayla korumalı)')
                        : '');
                }
            }
            return false;
        }
        try {
            const meta = await window.electronAPI.loadAllBookMetadata();
            if (!meta?.success || !Array.isArray(meta.books) || !meta.books.length) return false;
            if (meta.books.some((book) => !book?.id)) return false;
            const { rawHighlights, rawEpubHighlights, bookmarks, readingStats, ocrTexts, drawings } = await this.#collectBackupData(meta.books);
            const backup = SharedBackup.assembleExport({ books: meta.books, rawHighlights, rawEpubHighlights, bookmarks, stats: readingStats, ocrTexts, drawings });
            const result = await window.electronAPI.backupAutoSave(
                JSON.stringify(backup, null, 2),
                SharedBackup.autoBackupName());
            if (!result?.success) return fail(result?.error);
            Storage.set('backup-auto-last', String(Date.now()));
            diagAction('backup-auto', { count: meta.books.length });
            window.showToast?.('success', window.I18n?.t?.('lib.backup.autoDone') || 'Otomatik yedek alındı');
            return true;
        } catch (err) {
            return fail(err?.message || err);
        }
    }

    // Açılışta otomatik WebDAV yedeği (2027-01 #6 + şifreli bulut follow-up):
    // yerel otomatik yedekle aynı haftalık ritim (SharedBackup.isAutoBackupDue),
    // KENDİ son-iyi damgasıyla (webdav-auto-backup-last — paylaşılan damga bu
    // akışı atlar, bağımsız ritim). Sessiz arka plan görevi: toast YOK; durum
    // satırı (#sync-status) + diagAction (çevrimdışı öncelikli uygulamada bulut
    // hatası normaldir; okuma akışını böler). Gizlilik ilkesi: otomatik-şifre
    // AÇIKKEN düz metin yüklenmez — kasa kullanılabilirse yük main kasasında
    // şifrelenir (backup-auto-encrypt IPC; parola renderer'a geçmez), kasa
    // kullanılamıyorsa akış atlanır (SharedWebdavSync.autoBackupPlan).
    // Kapsam: metadata yedeği (kitap dosyaları yok — yerel otomatik yedekle aynı;
    // kurtarma = yedek içe aktar + dosyaları yeniden ekle, needsFile onarımı;
    // şifreli zarf mevcut restore akışında parola istemiyle açılır).
    async maybeAutoWebdavBackup() {
        try {
            const Sync = window.SharedWebdavSync;
            if (!Sync?.autoBackupPlan || !window.electronAPI?.webdavSync) return false;
            const enabled = Storage.get('webdavAutoBackup', '') === '1';
            const url = (Storage.get('webdavUrl', '') || '').trim();
            const backupUrl = Sync.backupUrlFor(url);
            let autoEncOn = false;
            let encAvailable = false;
            try {
                const enc = await window.electronAPI.backupAutoEncryptionGet?.();
                autoEncOn = !!enc?.enabled;
                encAvailable = !!enc?.encryptionAvailable;
            } catch (_) { autoEncOn = false; }
            const storedLast = Number(Storage.get('webdav-auto-backup-last', '')) || 0;
            const due = typeof SharedBackup?.isAutoBackupDue === 'function'
                ? SharedBackup.isAutoBackupDue(storedLast) : false;
            const plan = Sync.autoBackupPlan({
                enabled, hasUrl: !!backupUrl,
                autoEncryptionOn: autoEncOn, encryptionAvailable: encAvailable, due,
            });
            if (!plan.upload) {
                if (plan.reason === 'auto-encryption-unavailable') {
                    const status = document.getElementById('sync-status');
                    if (status) status.textContent = toastText('settings.sync.webdav.autoSkippedVaultUnavailable', null,
                        'Otomatik şifreleme kasası kullanılamıyor; bulut otomatik yedeği atlandı (düz metin yüklenmez).');
                    diagAction('webdav-auto-backup-skipped', { reason: plan.reason });
                }
                return false;
            }
            let payload = await this.buildBackupPayload({ encrypt: false });
            if (typeof payload !== 'string' || !payload) return false;
            // Şifreli mod: düz yük main'e gider, kasa parolasıyla şifrelenip
            // zarf döner — düz metin cihazdan çıkmaz, parola renderer'a geçmez.
            if (plan.encrypted) {
                const enc = await window.electronAPI.backupAutoEncrypt?.(payload);
                if (!enc?.success || typeof enc.content !== 'string' || !enc.content) {
                    this.#webdavAutoFail(enc?.error || 'encryption failed');
                    return false;
                }
                payload = enc.content;
            }
            const cfg = {
                url: backupUrl,
                username: Storage.get('webdavUser', '') || '',
                password: Storage.get('webdavPass', '') || '',
                // Manuel akışla aynı tavan (SharedBackup WEBDAV_BACKUP_MAX_BYTES):
                // main varsayılanı 5 MB — şifreli zarfın base64 fazlalığı büyük
                // metadata yedeklerini sessizce reddedebilir.
                maxBytes: SharedBackup?.WEBDAV_BACKUP_MAX_BYTES,
            };
            // Yazma yarışı koruması: manuel akışla aynı desen — önce GET (etag),
            // sonra koşullu PUT. 404 ilk yükleme; başka hata = sessiz başarısızlık.
            const existing = await window.electronAPI.webdavSync({ method: 'GET', ...cfg });
            let etag = null;
            if (existing?.success) {
                etag = existing.etag || null;
            } else if (existing?.status !== 404) {
                this.#webdavAutoFail(existing?.error);
                return false;
            }
            const res = await window.electronAPI.webdavSync({ method: 'PUT', ...cfg, body: payload, ifMatch: etag });
            if (!res?.success) { this.#webdavAutoFail(res?.error); return false; }
            Storage.set('webdav-auto-backup-last', String(Date.now()));
            diagAction('webdav-auto-backup', { bytes: payload.length, encrypted: !!plan.encrypted });
            const status = document.getElementById('sync-status');
            const when = { date: new Date().toLocaleString() };
            if (status) status.textContent = plan.encrypted
                ? toastText('settings.sync.webdav.autoUploadedEncrypted', when, 'Bulut otomatik yedeği alındı (parolayla şifreli)')
                : toastText('settings.sync.webdav.autoUploaded', when, 'Bulut otomatik yedeği alındı');
            return true;
        } catch (err) {
            this.#webdavAutoFail(err?.message || err);
            return false;
        }
    }

    // Sessiz başarısızlık: durum satırı + diag (toast YOK — arka plan görevi).
    #webdavAutoFail(error) {
        const msg = String(error || 'bilinmeyen hata');
        diagAction('webdav-auto-backup-error', { error: msg });
        const status = document.getElementById('sync-status');
        if (status) status.textContent = toastText('settings.sync.webdav.autoFailed', { error: msg },
            'Bulut otomatik yedeği alınamadı');
    }

    // Yedek kaynağı: TOML metaverisi + ham toplama (dosya/ WebDAV aynı yolu kullanır)
    async #loadBackupSource() {
        const meta = await window.electronAPI?.loadAllBookMetadata?.();
        if (!meta?.success) {
            throw new Error(`Kitaplık verisi okunamadı: ${meta?.error || 'bilinmeyen hata'}`);
        }
        if (!Array.isArray(meta.books)) throw new Error('Kitaplık verisi geçersiz');
        if (meta.books.some(book => !book?.id)) throw new Error('Kitaplıkta kimliği olmayan kayıt var');
        // Toplama kuralları shared/backup assembleExport'ta; burada yalnızca ham okuma yapılır.
        const collected = await this.#collectBackupData(meta.books);
        return { books: meta.books, ...collected };
    }

    // Metadata yedeği JSON metni üretir (WebDAV yüklemesi; parola verilirse şifreli zarf)
    async buildBackupPayload({ encrypt = false, password = '' } = {}) {
        if (!SharedBackup) throw new Error('Backup module unavailable');
        const { books, rawHighlights, rawEpubHighlights, bookmarks, readingStats, ocrTexts, drawings } = await this.#loadBackupSource();
        const backup = SharedBackup.assembleExport({ books, rawHighlights, rawEpubHighlights, bookmarks, stats: readingStats, ocrTexts, drawings });
        if (encrypt && !password.trim()) throw new Error('Backup password required');
        return encrypt
            ? JSON.stringify(await SharedBackupCrypto.encryptObject(backup, password), null, 2)
            : JSON.stringify(backup, null, 2);
    }

    async exportBackup(full = false) {
        const status = document.getElementById('backup-status');
        if (!window.electronAPI?.backupSave || !SharedBackup) return;
        try {
            const { books, rawHighlights, rawEpubHighlights, bookmarks, readingStats, ocrTexts, drawings } = await this.#loadBackupSource();
            diagAction('backup-export', { full });
            if (books.length === 0) {
                if (status) status.textContent = 'Yedeklenecek kitap yok; dosya oluşturulmadı';
                return;
            }
            const files = {};
            const fileHashes = {};
            let missingFiles = 0;
            if (full) {
                // Tek geçiş: ham tamponu yalnızca o kitap için tut (aynı anda tüm kitaplar + base64 yok).
                let totalBytes = 0;
                for (const book of books) {
                    const stored = await this.#getLibrary?.()?.getBook?.(book.id);
                    if (!stored?.data) {
                        missingFiles += 1;
                        continue;
                    }
                    const buffer = stored.data instanceof ArrayBuffer
                        ? stored.data
                        : new Uint8Array(stored.data).slice().buffer;
                    totalBytes += buffer.byteLength;
                    SharedBackup.validateBackupSize(totalBytes);
                    files[book.id] = SharedBase64.arrayBufferToBase64(buffer);
                    fileHashes[book.id] = await this.sha256(buffer);
                }
            }
            const backup = SharedBackup.assembleExport({ books, rawHighlights, rawEpubHighlights, bookmarks, stats: readingStats, ocrTexts, files, fileHashes, drawings });
            const encrypt = !!document.getElementById('backup-encrypt-check')?.checked;
            const password = encrypt ? (document.getElementById('backup-password')?.value || '') : '';
            if (encrypt && !password.trim()) {
                if (status) status.textContent = 'Şifreleme için parola gerekli';
                return;
            }
            const payload = encrypt
                ? JSON.stringify(await SharedBackupCrypto.encryptObject(backup, password), null, 2)
                : JSON.stringify(backup, null, 2);
            const suffix = full ? '-tam' : '';
            const result = await window.electronAPI.backupSave(
                payload,
                `bookreader${encrypt ? '-sifreli' : ''}-backup${suffix}-${new Date().toISOString().slice(0, 10)}.json`);
            const msg = result.canceled ? 'İptal edildi' :
                (result.success
                    ? `${books.length} kitap yedeklendi` + (encrypt ? ' (parola ile şifreli)' : '') +
                      (full
                          ? ` (${Object.keys(files).length} dosya dahil` +
                            (missingFiles ? `, ${missingFiles} dosya eksik` : '') + ')'
                          : ' (kitap dosyaları dahil değil)')
                    : `Hata: ${result.error || 'bilinmiyor'}`);
            if (status) status.textContent = msg;
            if (result?.success) window.showToast?.('success', msg);
            else if (!result?.canceled) window.showToast?.('error', msg);
        } catch (err) {
            const msg = `Yedek alınamadı: ${err?.message || err}`;
            if (status) status.textContent = msg;
            window.showToast?.('error', msg);
        }
    }

    async importBackupFile(file) {
        if (!file || !SharedBackup) return;
        const status = document.getElementById('backup-status');
        try {
            // Yazmaya başlamadan önce tüm yedeği doğrula: kısmi geri yükleme olmasın.
            const rawText = await file.text();
            const raw = JSON.parse(rawText);
            let backupData = raw;
            if (raw?.format === SharedBackupCrypto.ENCRYPTED_FORMAT) {
                const typedPassword = document.getElementById('backup-password')?.value || '';
                if (typedPassword.trim()) {
                    backupData = await SharedBackupCrypto.decryptEnvelope(raw, typedPassword);
                } else {
                    // Parola girilmediyse saklı otomatik yedek parolasıyla açmayı dene.
                    const auto = await window.electronAPI?.backupAutoDecrypt?.(rawText);
                    if (!auto?.success) {
                        throw new Error(toastText('lib.backup.autoPasswordEmpty', null, 'Otomatik şifreleme için parola girin'));
                    }
                    backupData = JSON.parse(auto.content);
                }
            }
            const plan = SharedBackup.prepareImport(backupData);
            const hasFiles = Object.keys(plan.files).length > 0;
            // Dosyaları yazmaya başlamadan çöz ve doğrula; bozuk/eksik dosya içe aktarmayı durdurur.
            const fileBuffers = {};
            let totalBytes = 0;
            for (const [id, encoded] of Object.entries(plan.files)) {
                if (!plan.ids.includes(String(id))) throw new Error(`Yedekteki dosya kimliği geçersiz: ${id}`);
                const buffer = SharedBase64.base64ToArrayBuffer(encoded);
                totalBytes += buffer.byteLength;
                const expected = SharedBackup.expectedFileHash(plan, id);
                if (expected && await this.sha256(buffer) !== expected) {
                    throw new Error(`Kitap dosyası bozuk (${id}): SHA-256 uyuşmadı`);
                }
                fileBuffers[id] = buffer;
            }
            SharedBackup.validateBackupSize(totalBytes);
            if (!confirm(`${plan.books.length} kitap geri yüklenecek. Mevcut kayıtlar güncellenecek. ` +
                (hasFiles
                    ? `${Object.keys(fileBuffers).length} kitap dosyası da geri yüklenecek.`
                    : 'Kitap dosyaları yedeğe dahil değildir; dosyaları yeniden seçmeniz gerekebilir.')
                + ' Devam edilsin mi?')) return;
            const api = window.electronAPI || {};
            if (!api.saveBookMetadata || !api.loadAllBookMetadata || !api.deleteBookMetadata) {
                throw new Error('Yedek için gerekli IPC API kullanılamıyor');
            }
            const lib = this.#getLibrary?.();
            if (!lib?.restoreBookMeta) throw new Error('Kitaplık kayıtları yazılamıyor');

            const result = await SharedBackupImport.restoreBackup({
                plan,
                api,
                lib,
                fileBuffers,
                storage: {
                    get: (key, fallback) => Storage.get(key, fallback),
                    set: (key, value) => Storage.set(key, value),
                    remove: (key) => { try { localStorage.removeItem(key); } catch (err) {} },
                },
            });

            // Yer imlerini yedekten geri yükle
            if (result.success && window.SharedBookmarks && backupData.bookmarks) {
                const imported = SharedBookmarks.importAll(Storage, backupData.bookmarks);
                diagAction('bookmarks-import', { count: imported });
            }
            // Okuma istatistiklerini yedekten geri yükle (süreler toplanır)
            if (result.success && window.SharedReadingStats && backupData.readingStats) {
                const importedStats = SharedReadingStats.importAll(Storage, backupData.readingStats);
                diagAction('reading-stats-import', { count: importedStats });
            }
            window.BookmarkController?.refreshBookmarksUI();

            const msg = result.success
                ? `${result.restored} kitap geri yüklendi` +
                  (result.filesRestored ? ` (${result.filesRestored} dosya dahil)` : '') +
                  (result.missingFiles ? ` — ${result.missingFiles} kitap dosyası yedekte yok; açmak için dosyayı yeniden ekleyin` : '')
                : `Geri yükleme başarısız: ${result.error}` +
                  (result.rollbackErrors?.length
                      ? ` (önceki durum kısmen geri alındı: ${result.rollbackErrors.join(', ')})`
                      : ' — önceki durum geri yüklendi');
            if (status) status.textContent = msg;
            window.showToast?.(result.success ? 'success' : 'error', msg);
        } catch (err) {
            const msg = `Yedek okunamadı: ${err?.message || err}`;
            if (status) status.textContent = msg;
            window.showToast?.('error', msg);
        }
    }

}

window.BackupController = new BackupController();
