// Windows/macOS/Linux paketinde gerçek kullanıcı davranışı dumanı.
// İlk açılış: PDF/EPUB render + arama + PDF vurgusu + gerçek yedek.
// İkinci açılış: aynı kullanıcı dizininde kitap/vurgu/ayar kalıcılığı.
// Kullanım: node test/smoke-desktop.js [yürütülebilir paket yolu]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const JSZip = require('../libs/jszip.min.js');

const PKG_VERSION = require('../package.json').version;
const PLATFORM = process.platform;
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), `bookreader-desktop-${PLATFORM}-`));
const OUTPUT = path.resolve(`dist/desktop-smoke-${PLATFORM}.json`);
const PDF_TITLE = 'desktop-smoke';
const EPUB_TITLE = 'desktop-smoke-epub';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function executablePath() {
  if (process.argv[2]) return path.resolve(process.argv[2]);
  const dist = path.resolve('dist');
  if (PLATFORM === 'win32') {
    for (const name of fs.readdirSync(dist)) {
      if (!name.startsWith('win') || !name.endsWith('unpacked')) continue;
      const candidate = path.join(dist, name, 'ePubViewer.exe');
      if (fs.existsSync(candidate)) return candidate;
    }
    throw new Error('win-*-unpacked/ePubViewer.exe bulunamadı');
  }
  if (PLATFORM === 'darwin') {
    for (const name of fs.readdirSync(dist)) {
      if (!name.startsWith('mac')) continue;
      const candidate = path.join(dist, name, 'ePubViewer.app', 'Contents', 'MacOS', 'ePubViewer');
      if (fs.existsSync(candidate)) return candidate;
    }
    throw new Error('mac*/ePubViewer.app/Contents/MacOS/ePubViewer bulunamadı');
  }
  return path.join(dist, `ePubViewer-${PKG_VERSION}.AppImage`);
}

function userDataDir() {
  // --user-data-dir üç platformda da gerçek app.getPath('userData') kökünü değiştirir.
  return path.join(HOME, 'profile', 'user');
}

async function makePdf() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('cross platform test search highlight', { x: 40, y: 750, size: 16, font });
  return Buffer.from(await doc.save()).toString('base64');
}

async function makeEpub() {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
    + '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>'
    + '</rootfiles></container>');
  zip.file('OEBPS/content.opf',
    '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">'
    + '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
    + '<dc:identifier id="bookid">urn:uuid:desktop-smoke</dc:identifier>'
    + `<dc:title>${EPUB_TITLE}</dc:title><dc:language>tr-TR</dc:language>`
    + '</metadata><manifest><item id="c1" href="chapter.xhtml" media-type="application/xhtml+xml"/></manifest>'
    + '<spine><itemref idref="c1"/></spine></package>');
  zip.file('OEBPS/chapter.xhtml',
    '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="tr">'
    + '<head><title>Desktop</title></head><body><h1>Platform testi</h1>'
    + '<p>EPUB platform arama ve goruntuleme testi.</p></body></html>');
  return zip.generateAsync({ type: 'base64', compression: 'STORE' });
}

(async () => {
  const APP = executablePath();
  assert(fs.existsSync(APP), `Paket yürütücüsü bulunamadı: ${APP}`);
  const [pdfBase64, epubBase64] = await Promise.all([makePdf(), makeEpub()]);
  let child = null;
  let exited = false;
  let ws = null;
  let logs = '';
  const steps = [];

  async function forceStop() {
    if (!child || exited) { child = null; return; }
    const current = child;
    if (PLATFORM === 'win32') {
      await new Promise((resolve) => {
        const killer = spawn('taskkill', ['/pid', String(current.pid), '/T', '/F'], { stdio: 'ignore' });
        killer.on('exit', resolve);
        killer.on('error', resolve);
      });
    } else {
      try { process.kill(-current.pid, 'SIGKILL'); } catch (e) {
        try { current.kill('SIGKILL'); } catch (_) {}
      }
    }
    for (let i = 0; i < 100 && !exited; i++) await sleep(100);
    child = null;
  }

  async function launch() {
    const port = 9400 + Math.floor(Math.random() * 400);
    const childEnv = {
      ...process.env,
      HOME,
      XDG_CONFIG_HOME: path.join(HOME, '.config'),
      APPDATA: path.join(HOME, 'AppData', 'Roaming'),
      LOCALAPPDATA: path.join(HOME, 'AppData', 'Local'),
      UPDATE_FEED_URL: 'http://127.0.0.1:1',
    };
    delete childEnv.ELECTRON_RUN_AS_NODE;
    const command = PLATFORM === 'linux' ? 'xvfb-run' : APP;
    const userDataArg = `--user-data-dir=${path.join(HOME, 'profile')}`;
    const args = PLATFORM === 'linux'
      ? ['-a', APP, `--remote-debugging-port=${port}`, userDataArg]
      : [`--remote-debugging-port=${port}`, userDataArg];
    child = spawn(command, args, {
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: PLATFORM !== 'win32',
    });
    exited = false;
    child.once('exit', () => { exited = true; });
    child.stdout.on('data', (d) => { logs += d.toString(); });
    child.stderr.on('data', (d) => { logs += d.toString(); });

    let target = null;
    for (let i = 0; i < 120; i++) {
      try {
        const list = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json());
        target = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
        if (target) break;
      } catch (e) {}
      await sleep(500);
    }
    assert(target, `${PLATFORM}: CDP hedefi bulunamadı`);
    const WS = typeof WebSocket !== 'undefined' ? WebSocket : require('ws');
    ws = new WS(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let id = 0;
    const pending = new Map();
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (!message.id || !pending.has(message.id)) return;
      const entry = pending.get(message.id);
      pending.delete(message.id);
      clearTimeout(entry.timer);
      entry.resolve(message);
    };
    ws.onclose = () => {
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(`${PLATFORM}: CDP bağlantısı kapandı`));
      }
      pending.clear();
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const callId = ++id;
      const timer = setTimeout(() => {
        pending.delete(callId);
        reject(new Error(`${PLATFORM}: CDP zaman aşımı: ${method}`));
      }, 30000);
      pending.set(callId, { resolve, reject, timer });
      try {
        ws.send(JSON.stringify({ id: callId, method, params }));
      } catch (error) {
        clearTimeout(timer);
        pending.delete(callId);
        reject(error);
      }
    });
    const evaluate = async (expression, awaitPromise = false) => {
      const response = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
      if (response.result?.exceptionDetails) {
        throw new Error(response.result.exceptionDetails.exception?.description || response.result.exceptionDetails.text);
      }
      return response.result?.result?.value;
    };
    await send('Runtime.enable');
    for (let i = 0; i < 120; i++) {
      if (await evaluate('!!window.bookReaderApp', false)) break;
      await sleep(500);
    }
    const ready = await evaluate(
      "window.bookReaderApp ? window.bookReaderApp.ready.then(() => 'ok').catch(e => 'hata: ' + e.message) : 'yok'", true);
    assert(ready === 'ok', `${PLATFORM}: uygulama başlatılamadı: ${ready}`);
    assert(await evaluate('typeof window.electronAPI', false) === 'object', `${PLATFORM}: preload API yok`);
    return { send, evaluate };
  }

  async function closeGracefully(session) {
    const current = child;
    if (current) {
      try { await session.send('Browser.close'); } catch (e) {}
      for (let i = 0; i < 200 && !exited; i++) await sleep(100);
    }
    if (!exited) await forceStop();
    child = null;
  }

  let backupPath = null;
  try {
    const first = await launch();
    steps.push(`${PLATFORM}: app:// ve preload hazır`);
    console.log(`ok  ${PLATFORM}: paket açıldı, app:// ve preload hazır`);

    const pdfStateRaw = await first.evaluate(`(async () => {
      const bytes = Uint8Array.from(atob(${JSON.stringify(pdfBase64)}), c => c.charCodeAt(0));
      await window.bookReaderApp.loadBookFromBuffer(bytes.buffer, '${PDF_TITLE}.pdf', 'pdf');
      const viewer = window.bookReaderApp.getPdfViewer();
      const started = Date.now();
      while (Date.now() - started < 60000) {
        const canvas = document.querySelector('#pdf-container .pdf-page-container canvas');
        const span = [...document.querySelectorAll('.pdf-page-container[data-page="1"] .textLayer span')]
          .find(s => (s.textContent || '').trim().length > 3);
        if (canvas && span) {
          const results = await viewer.searchText('platform');
          const range = document.createRange();
          range.selectNodeContents(span);
          const selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
          viewer.highlightSelection();
          return JSON.stringify({
            readerVisible: !document.getElementById('reader-view')?.classList.contains('hidden'),
            resultCount: results.reduce((n, r) => n + (r.matches?.length || 0), 0),
            highlightCount: viewer.getHighlights().length,
          });
        }
        await new Promise(r => setTimeout(r, 250));
      }
      return JSON.stringify({ error: 'PDF canvas/textLayer zaman aşımı' });
    })()`, true);
    const pdfState = JSON.parse(pdfStateRaw);
    assert(pdfState.readerVisible && pdfState.resultCount >= 1 && pdfState.highlightCount >= 1,
      `${PLATFORM}: PDF render/arama/vurgu hatası: ${pdfStateRaw}`);
    steps.push('PDF canvas + metin arama + vurgu');
    console.log(`ok  ${PLATFORM}: PDF render, ${pdfState.resultCount} arama sonucu ve ${pdfState.highlightCount} vurgu`);

    const epubStateRaw = await first.evaluate(`(async () => {
      const bytes = Uint8Array.from(atob(${JSON.stringify(epubBase64)}), c => c.charCodeAt(0));
      await window.bookReaderApp.loadBookFromBuffer(bytes.buffer, '${EPUB_TITLE}.epub', 'epub');
      const started = Date.now();
      while (Date.now() - started < 60000) {
        const frames = [...document.querySelectorAll('#epub-container iframe')];
        const text = frames.map(f => { try { return f.contentDocument?.body?.textContent || ''; } catch { return ''; } }).join(' ');
        if (text.includes('EPUB platform')) {
          const results = await EpubViewer.instance.doSearch('platform');
          return JSON.stringify({ readerVisible: !document.getElementById('reader-view')?.classList.contains('hidden'),
            resultCount: results.length });
        }
        await new Promise(r => setTimeout(r, 250));
      }
      return JSON.stringify({ error: 'EPUB iframe zaman aşımı' });
    })()`, true);
    const epubState = JSON.parse(epubStateRaw);
    assert(epubState.readerVisible && epubState.resultCount >= 1,
      `${PLATFORM}: EPUB render/arama hatası: ${epubStateRaw}`);
    steps.push('EPUB iframe + metin arama');
    console.log(`ok  ${PLATFORM}: EPUB iframe render ve ${epubState.resultCount} arama sonucu`);

    const backupRaw = await first.evaluate(`(async () => {
      Storage.set('reading-goal', '20');
      const library = window.bookReaderApp.getLibrary();
      const meta = await window.electronAPI.loadAllBookMetadata();
      const rawHighlights = {};
      for (const book of meta.books || []) rawHighlights[book.id] = Storage.get('pdf-highlights-' + book.id, '[]');
      const backup = SharedBackup.assembleExport({ books: meta.books, rawHighlights });
      const result = await window.electronAPI.backupAutoSave(JSON.stringify(backup), SharedBackup.autoBackupName());
      const pdfBook = (meta.books || []).find(b => b.title === '${PDF_TITLE}');
      return JSON.stringify({ result, pdfId: pdfBook?.id || '', goal: Storage.get('reading-goal', '') });
    })()`, true);
    const backupState = JSON.parse(backupRaw);
    assert(backupState.result?.success && backupState.result.filePath && backupState.pdfId && backupState.goal === '20',
      `${PLATFORM}: yedek yazılamadı: ${backupRaw}`);
    backupPath = backupState.result.filePath;
    // macOS /var -> /private/var sembolik bağlantısı metinsel karşılaştırmayı bozar.
    const realBackup = fs.realpathSync(backupPath);
    const realBackupDir = fs.realpathSync(path.join(userDataDir(), 'backups')) + path.sep;
    assert(realBackup.startsWith(realBackupDir),
      `${PLATFORM}: yedek izole kullanıcı dizinine yazılmadı: ${backupPath}`);
    assert(fs.existsSync(backupPath), `${PLATFORM}: yedek dosyası diskte yok: ${backupPath}`);
    const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    assert(backup.books?.length === 2 && backup.highlights?.[backupState.pdfId]?.length >= 1,
      `${PLATFORM}: yedek içeriği eksik (kitap/vurgu)`);
    steps.push('Gerçek yedek dosyası + iki kitap + PDF vurgusu');
    console.log(`ok  ${PLATFORM}: gerçek yedek yazıldı (2 kitap, PDF vurgusu dahil)`);

    await closeGracefully(first);
    const second = await launch();
    const persistedRaw = await second.evaluate(`(async () => {
      const library = window.bookReaderApp.getLibrary();
      const books = await library.getAllBooks({ includeTrashed: true });
      const pdf = books.find(b => b.title === '${PDF_TITLE}');
      const epub = books.find(b => b.title === '${EPUB_TITLE}');
      const full = pdf ? await library.getBook(pdf.id) : null;
      const highlights = pdf ? JSON.parse(Storage.get('pdf-highlights-' + pdf.id, '[]')) : [];
      return JSON.stringify({
        pdfCount: books.filter(b => b.title === '${PDF_TITLE}').length,
        epubCount: books.filter(b => b.title === '${EPUB_TITLE}').length,
        dataBytes: full?.data?.byteLength || 0,
        highlightCount: highlights.length,
        goal: Storage.get('reading-goal', ''),
      });
    })()`, true);
    const persisted = JSON.parse(persistedRaw);
    assert(persisted.pdfCount === 1 && persisted.epubCount === 1 && persisted.dataBytes > 0
      && persisted.highlightCount >= 1 && persisted.goal === '20',
    `${PLATFORM}: yeniden açılış kalıcılığı hatası: ${persistedRaw}`);
    steps.push('İkinci açılış: kitap/PDF verisi/vurgu/ayar kalıcı');
    console.log(`ok  ${PLATFORM}: ikinci açılışta kitap, PDF verisi, vurgu ve ayar kalıcı`);

    // Sağlık kurtarma: yalnızca yakın Storage zamanı bırakılıp sağlam dosyalar silinirse
    // açılış sahte zamanı kabul etmemeli; yeni doğrulanmış yedek üretip zamanı güncellemeli.
    const recentSentinel = Number(await second.evaluate(`(() => {
      const value = String(Date.now());
      Storage.set('backup-auto-last', value);
      return value;
    })()`, false));
    // Otomatik şifrelemeyi aç: parola yalnız korumalı saklanmalı, kurtarma açılışında
    // üretilecek yedek şifreli zarf olmalı.
    const encRaw = await second.evaluate(`(async () => {
      const get0 = await window.electronAPI.backupAutoEncryptionGet();
      if (!get0?.encryptionAvailable) return JSON.stringify({ res: { success: false }, get: get0 });
      const res = await window.electronAPI.backupAutoEncryptionSet(true, 'platform-parola-42');
      const get = await window.electronAPI.backupAutoEncryptionGet();
      return JSON.stringify({ res, get });
    })()`, true);
    const encState = JSON.parse(encRaw);
    // Keyring yoksa (örn. CI) şifreleme dürüstçe reddedilir; düz metne düşülmez.
    const encAvailable = encState.get?.encryptionAvailable === true;
    if (encAvailable) {
      assert(encState.res?.success && encState.get?.enabled === true,
        `${PLATFORM}: otomatik şifreleme açılamadı: ${encRaw}`);
      const encSettingsPath = path.join(userDataDir(), 'backup-auto-encryption.json');
      assert(fs.existsSync(encSettingsPath)
        && !fs.readFileSync(encSettingsPath, 'utf8').includes('platform-parola-42'),
      `${PLATFORM}: otomatik parola düz metin saklandı`);
    } else {
      assert(encState.res?.success === false,
        `${PLATFORM}: koruma yokken şifreleme açılmış sayıldı: ${encRaw}`);
      console.log(`ok  ${PLATFORM}: koruma deposu yok, otomatik şifreleme dürüstçe reddedildi`);
    }
    await closeGracefully(second);
    const backupsDir = path.join(userDataDir(), 'backups');
    for (const name of fs.readdirSync(backupsDir)) {
      if (name.endsWith('.json')) fs.unlinkSync(path.join(backupsDir, name));
    }
    const recovery = await launch();
    const recoveryRaw = await recovery.evaluate(`(async () => {
      const started = Date.now();
      let health = null;
      let last = 0;
      while (Date.now() - started < 30000) {
        health = await window.electronAPI.backupHealth();
        last = Number(Storage.get('backup-auto-last', '')) || 0;
        if (health?.healthy && last > ${recentSentinel}) break;
        await new Promise(r => setTimeout(r, 250));
      }
      return JSON.stringify({ health, last,
        status: document.getElementById('backup-status')?.textContent || '',
        toast: document.getElementById('toasts')?.textContent || '' });
    })()`, true);
    const backupRecovery = JSON.parse(recoveryRaw);
    assert(backupRecovery.health?.healthy && backupRecovery.last > recentSentinel
      && backupRecovery.health.latest?.bookCount >= 2,
    `${PLATFORM}: sağlık kurtarma yeni sağlam yedek üretmedi: ${recoveryRaw}`);
    if (encAvailable) {
      assert(backupRecovery.health.latest?.encrypted === true,
        `${PLATFORM}: kurtarma yedeği şifreli sayılmadı: ${recoveryRaw}`);
      const recoveryBytes = fs.readFileSync(backupRecovery.health.latest.filePath, 'utf8');
      const recoveryEnvelope = JSON.parse(recoveryBytes);
      assert(recoveryEnvelope.format === 'bookreader-backup-encrypted'
        && !recoveryBytes.includes(PDF_TITLE),
      `${PLATFORM}: kurtarma yedeği düz metin içerik barındırıyor`);
      steps.push('Şifreli otomatik yedek: decrypt doğrulamalı sağlık kaydı');
      console.log(`ok  ${PLATFORM}: şifreli otomatik yedek decrypt ile doğrulandı (kitap başlıkları diskte yok)`);
      await recovery.evaluate(`(async () => {
        const off = await window.electronAPI.backupAutoEncryptionSet(false);
        return JSON.stringify({ off });
      })()`, true);
    }
    steps.push('Sağlık kurtarma: yakın sahte zaman dosyasızken yeni sağlam yedek');
    console.log(`ok  ${PLATFORM}: dosyasız yakın zaman bastırılmadı, yeni sağlam otomatik yedek doğrulandı`);
    await recovery.evaluate("Storage.set('backup-auto-last', '123456'); 'ok'", false);
    await closeGracefully(recovery);

    // Gerçek yazma hatası: backups dizinini dosyayla değiştir. Otomatik yedek başarısız
    // olmalı; son başarılı zaman korunmalı ve kullanıcı açık hata görmeli.
    fs.rmSync(backupsDir, { recursive: true, force: true });
    fs.writeFileSync(backupsDir, 'yedek dizini yerine bilinçli dosya', 'utf8');
    const third = await launch();
    const backupErrorRaw = await third.evaluate(`(async () => {
      const started = Date.now();
      let status = '';
      let toast = '';
      while (Date.now() - started < 15000) {
        status = document.getElementById('backup-status')?.textContent || '';
        toast = document.getElementById('toasts')?.textContent || '';
        if (/Otomatik yedek alınamadı|Automatic backup failed/.test(status + toast)) break;
        await new Promise(r => setTimeout(r, 250));
      }
      return JSON.stringify({ status, toast, last: Storage.get('backup-auto-last', '') });
    })()`, true);
    const backupError = JSON.parse(backupErrorRaw);
    assert(backupError.last === '123456', `${PLATFORM}: başarısız yedek zamanı değiştirdi: ${backupErrorRaw}`);
    assert(/Otomatik yedek alınamadı|Automatic backup failed/.test(backupError.status + backupError.toast),
      `${PLATFORM}: otomatik yedek hatası kullanıcıya gösterilmedi: ${backupErrorRaw}`);
    assert(!/Otomatik yedek alındı|Automatic backup saved/.test(backupError.toast),
      `${PLATFORM}: başarısız yedek başarılı gibi bildirildi: ${backupErrorRaw}`);
    steps.push('Gerçek yedek yazma hatası: açık uyarı + son başarılı zaman korunur');
    console.log(`ok  ${PLATFORM}: yedek yazma hatasında açık uyarı, son başarılı zaman korunuyor`);

    fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
    fs.writeFileSync(OUTPUT, JSON.stringify({ version: PKG_VERSION, platform: PLATFORM,
      executable: path.basename(APP), steps, backupCreated: true, persistence: persisted,
      backupRecovery, backupError }, null, 2) + '\n');
    console.log(`rapor: ${OUTPUT}`);
    await closeGracefully(third);
  } catch (error) {
    console.error(`${PLATFORM.toUpperCase()} PAKET DUMANI BAŞARISIZ:`, error.message);
    console.error(logs.slice(-8000));
    process.exitCode = 1;
  } finally {
    try { ws?.close(); } catch (e) {}
    await forceStop();
    fs.rmSync(HOME, { recursive: true, force: true });
    process.exit(process.exitCode || 0);
  }
})().catch((error) => { console.error(error); process.exit(1); });
