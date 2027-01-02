// WebDAV bulut senkronu: URL doğrulama + metin tabanlı konum aktarımı (saf mantık).
const assert = require('assert');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const Dav = require('../src/shared/webdav-sync.js');
const Sync = require('../src/renderer/sync-controller.js');

test('webdav: geçerli https/http adresleri kabul edilir', () => {
    const ok1 = Dav.validateWebdavUrl('https://dav.example.com/bookreader/positions.json');
    assert.equal(ok1.ok, true);
    assert.equal(ok1.hostname, 'dav.example.com');
    const ok2 = Dav.validateWebdavUrl('  http://dav.example.com:8080/f.json  ');
    assert.equal(ok2.ok, true);
    assert.equal(ok2.hostname, 'dav.example.com');
});

test('webdav: geçersiz adresler reddedilir', () => {
    assert.equal(Dav.validateWebdavUrl('').ok, false);
    assert.equal(Dav.validateWebdavUrl(null).ok, false);
    assert.equal(Dav.validateWebdavUrl('ftp://dav.example.com/f.json').ok, false);
    assert.equal(Dav.validateWebdavUrl('file:///tmp/f.json').ok, false);
    assert.equal(Dav.validateWebdavUrl('https://user:pass@dav.example.com/f.json').ok, false);
    assert.equal(Dav.validateWebdavUrl('/yerel/yol.json').ok, false);
});

test('webdav backupUrlFor: konum dosyasının yanındaki yedek adresini türetir', () => {
    assert.strictEqual(
        Dav.backupUrlFor('https://dav.example.com/bookreader/positions.json'),
        'https://dav.example.com/bookreader/bookreader-backup.json'
    );
    assert.strictEqual(
        Dav.backupUrlFor('https://dav.example.com/bookreader/'),
        'https://dav.example.com/bookreader/bookreader-backup.json'
    );
    assert.strictEqual(
        Dav.backupUrlFor('https://dav.example.com/positions.json?token=1#x'),
        'https://dav.example.com/bookreader-backup.json'
    );
    assert.strictEqual(Dav.backupUrlFor('ftp://dav.example.com/x.json'), null);
    assert.strictEqual(Dav.backupUrlFor('bozuk'), null);
    assert.strictEqual(Dav.backupUrlFor(null), null);
});

test('webdav üzerinden metin aktarımı: dışa aktarılan metin geri içeri alınır (gidiş-dönüş)', async () => {
    const sourceBooks = [
        { id: 'a', title: 'A', lastPosition: { page: 3 }, lastReadAt: 10 },
        { id: 'b', title: 'B' },
    ];
    const text = await Sync.exportPositionsText(async () => sourceBooks);
    const parsed = JSON.parse(text);
    assert.equal(parsed.version, 1);
    assert.equal(parsed.count, 1);

    const applied = [];
    const res = await Sync.importPositionsFromText(
        text,
        async () => [{ id: 'a' }, { id: 'b' }],
        async (id, pos) => { applied.push([id, pos]); }
    );
    assert.deepEqual(applied, [['a', { page: 3 }]]);
    assert.equal(res.imported, 1);
});

test('importPositionsFromText: bozuk metin hata döndürür, yazma yapmaz', async () => {
    let wrote = 0;
    const res = await Sync.importPositionsFromText('{bozuk', async () => [{ id: 'a' }], async () => { wrote++; });
    assert.equal(res.imported, 0);
    assert.match(res.errors[0], /JSON çözümlenemedi/);
    assert.equal(wrote, 0);
});

test('webdav: main süreç IPC ve preload köprüsü bağlı, renderer CSP gevşetilmedi', () => {
    const main = fs.readFileSync(path.join(ROOT, 'src/main/main.js'), 'utf8');
    assert.ok(main.includes("ipcMain.handle('webdav-sync'"), 'webdav-sync IPC yok');
    assert.ok(main.includes('validateFetchUrl'), 'webdav-sync SSRF doğrulamasını kullanmıyor');
    const preload = fs.readFileSync(path.join(ROOT, 'src/preload/preload.js'), 'utf8');
    assert.ok(preload.includes('webdavSync:'), 'preload webdavSync köprüsü yok');
    const html = fs.readFileSync(path.join(ROOT, 'src/renderer/index.html'), 'utf8');
    assert.ok(!html.includes("connect-src 'self' app: data: blob: http"), 'CSP gevşetilmiş');
    assert.ok(html.includes('src="../shared/webdav-sync.js"'), 'webdav-sync.js yüklenmiyor');
    assert.ok(html.includes('id="webdav-upload"') && html.includes('id="webdav-download"'), 'WebDAV düğmeleri yok');
    assert.ok(html.includes('id="webdav-backup-upload"') && html.includes('id="webdav-backup-download"'), 'WebDAV yedek düğmeleri yok');
    const appJs = fs.readFileSync(path.join(ROOT, 'src/renderer/app.js'), 'utf8');
    assert.ok(appJs.includes('buildBackupPayload'), 'app.js yedek yüklemede buildBackupPayload kullanmıyor');
    assert.ok(appJs.includes('importBackupFile'), 'app.js yedek indirmede importBackupFile kullanmıyor');
});

test('autoBackupPlan: kapı kararları (saf) — anahtar → URL → şifre modu → cadence', () => {
    // Sıra önemlidir: kullanıcı anahtarı kapısı en önce (feature off = sessiz).
    assert.deepStrictEqual(
        Dav.autoBackupPlan({ enabled: false, hasUrl: true, autoEncryptionOn: false, due: true }),
        { upload: false, reason: 'disabled' });
    assert.deepStrictEqual(
        Dav.autoBackupPlan({ enabled: true, hasUrl: false, autoEncryptionOn: false, due: true }),
        { upload: false, reason: 'no-url' });
    // Gizlilik ilkesi: otomatik-şifre AÇIKKEN düz metin ASLA yüklenmez —
    // kasa kullanılamıyorsa akış tamamen atlanır (düz metne düşürme yok).
    assert.deepStrictEqual(
        Dav.autoBackupPlan({ enabled: true, hasUrl: true, autoEncryptionOn: true, encryptionAvailable: false, due: true }),
        { upload: false, reason: 'auto-encryption-unavailable' });
    // Kasa unavailable kapısı cadence'ten önce raporlanır (eski sıra korunur).
    assert.deepStrictEqual(
        Dav.autoBackupPlan({ enabled: true, hasUrl: true, autoEncryptionOn: true, encryptionAvailable: false, due: false }),
        { upload: false, reason: 'auto-encryption-unavailable' });
    // Cadence her yükleme modunu yönetir (şifreli mod da atlanmaz/sıçramaz).
    assert.deepStrictEqual(
        Dav.autoBackupPlan({ enabled: true, hasUrl: true, autoEncryptionOn: false, due: false }),
        { upload: false, reason: 'not-due' });
    assert.deepStrictEqual(
        Dav.autoBackupPlan({ enabled: true, hasUrl: true, autoEncryptionOn: true, due: false }),
        { upload: false, reason: 'not-due' }, 'cadence şifreli modu da yönetmeli');
    // Otomatik-şifre AÇIK + kasa kullanılabilir → ŞİFRELİ yükleme
    // (main kasası şifreler; parola renderer'a geçmez). Yükleme kararı
    // davranış bayrağı taşır (encrypted); reason yalnız atlamalarda doludur.
    assert.deepStrictEqual(
        Dav.autoBackupPlan({ enabled: true, hasUrl: true, autoEncryptionOn: true, due: true }),
        { upload: true, encrypted: true });
    assert.deepStrictEqual(
        Dav.autoBackupPlan({ enabled: true, hasUrl: true, autoEncryptionOn: false, due: true }),
        { upload: true, encrypted: false });
});

test('otomatik WebDAV yedeği kablolaması: checkbox + açılış çağrısı + metod', () => {
    const html = fs.readFileSync(path.join(ROOT, 'src/renderer/index.html'), 'utf8');
    assert.ok(html.includes('id="webdav-auto-backup"'), 'otomatik yedek checkbox yok');
    const appJs = fs.readFileSync(path.join(ROOT, 'src/renderer/app.js'), 'utf8');
    assert.ok(appJs.includes('maybeAutoWebdavBackup'), 'app.js açılışta otomatik WebDAV çağrısını yapmıyor');
    assert.ok(appJs.includes('webdavAutoBackup'), 'app.js anahtarı Storage bağlamıyor');
    const controller = fs.readFileSync(path.join(ROOT, 'src/renderer/backup-controller.js'), 'utf8');
    assert.ok(controller.includes('maybeAutoWebdavBackup'), 'BackupController metodu yok');
    assert.ok(controller.includes('webdav-auto-backup-last'), 'bağımsız cadence damgası yok');
    // Şifreli bulut yedeği kablolaması: controller main IPC'sini çağırır,
    // main handler'ı kasadan şifreler, preload köprüsü exposed.
    assert.ok(controller.includes('backupAutoEncrypt'), 'controller şifreleme IPC çağrısı yapmıyor');
    assert.ok(controller.includes('autoUploadedEncrypted'), 'şifreli yükleme durum metni yok');
    // Aktarım tavanyası tek kaynak: manuel + otomatik akış aynı SharedBackup
    // sabitini kullanır (main varsayılanı 5 MB — zarf fazlalığıyla yetmez).
    assert.ok(controller.includes('WEBDAV_BACKUP_MAX_BYTES'), 'otomatik akış maxBytes taşımıyor');
    const appJsSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/app.js'), 'utf8');
    assert.ok(appJsSrc.includes('WEBDAV_BACKUP_MAX_BYTES'), 'manuel akış maxBytes kaynağını kullanmıyor');
    assert.strictEqual(require('../src/shared/backup.js').WEBDAV_BACKUP_MAX_BYTES, 64 * 1024 * 1024,
        'SharedBackup WEBDAV_BACKUP_MAX_BYTES sabiti eksik/yanlış');
    const mainJs = fs.readFileSync(path.join(ROOT, 'src/main/main.js'), 'utf8');
    assert.ok(mainJs.includes("'backup-auto-encrypt'"), 'main backup-auto-encrypt handler yok');
    const preload = fs.readFileSync(path.join(ROOT, 'src/preload/preload.js'), 'utf8');
    assert.ok(preload.includes('backupAutoEncrypt'), 'preload backupAutoEncrypt köprüsü yok');
});
