// OTA iskeletini yerel bir feed ile doğrular: check-for-updates yeni sürümü bildiriyor mu?
// Kullanım: node test/update-channel-appimage.js [AppImage yolu]
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const { createRealInput } = require('./real-input.js');

const PKG_VERSION = require('../package.json').version;
const APP = path.resolve(process.argv[2] || `dist/ePubViewer-${PKG_VERSION}.AppImage`);
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'bookreader-update-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeEpubBase64() {
  const dir = path.join(HOME, 'epub-src');
  fs.mkdirSync(path.join(dir, 'META-INF'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'OEBPS'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'mimetype'), 'application/epub+zip');
  fs.writeFileSync(path.join(dir, 'META-INF/container.xml'),
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
    + '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>'
    + '</rootfiles></container>');
  fs.writeFileSync(path.join(dir, 'OEBPS/content.opf'),
    '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">'
    + '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
    + '<dc:identifier id="bookid">urn:uuid:ota-ui-test</dc:identifier>'
    + '<dc:title>OTA Ayar Testi</dc:title><dc:language>tr-TR</dc:language>'
    + '</metadata><manifest><item id="c1" href="chapter.xhtml" media-type="application/xhtml+xml"/></manifest>'
    + '<spine><itemref idref="c1"/></spine></package>');
  fs.writeFileSync(path.join(dir, 'OEBPS/chapter.xhtml'),
    '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="tr">'
    + '<head><title>OTA</title></head><body><p>Guncelleme ayarlari testi.</p></body></html>');
  const out = path.join(HOME, 'ota-ui.epub');
  execFileSync('zip', ['-q', '-X', '-0', out, 'mimetype'], { cwd: dir });
  execFileSync('zip', ['-q', '-X', '-r', out, 'META-INF', 'OEBPS'], { cwd: dir });
  return fs.readFileSync(out).toString('base64');
}

(async () => {
  if (!fs.existsSync(APP)) throw new Error(`AppImage bulunamadı: ${APP}`);
  const dummy = Buffer.from('test');
  const sha512 = crypto.createHash('sha512').update(dummy).digest('base64');
  const makeFeed = (version) => `version: ${version}
files:
  - url: ePubViewer-${version}.AppImage
    sha512: ${sha512}
    size: ${dummy.length}
    blockMapSize: 1
    blockMapSha512: ${sha512}
releaseDate: '2026-12-01T00:00:00.000Z'
`;
  // Önce paketle aynı sürüm: isUpdateAvailable=false olmalı. Sonra yeni sürüme geçilir.
  let feedVersion = PKG_VERSION;
  // Bozuk paket fazı: feed 'test' baytlarının sha512'sini ilan eder ama sunucu
  // farklı baytlar döner; bütünlük denetimi kurulumu reddetmelidir.
  let corruptArtifact = false;
  const corruptBytes = Buffer.from('bozuk-paket-icerigi-baytlari');
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push(String(req.url || ''));
    if (req.url?.includes('latest-linux.yml')) {
      res.writeHead(200, { 'Content-Type': 'text/yaml', 'Cache-Control': 'no-store' });
      res.end(makeFeed(feedVersion));
    } else if (corruptArtifact && req.url?.includes('.AppImage')) {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': corruptBytes.length });
      res.end(corruptBytes);
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const cdpPort = 9200 + Math.floor(Math.random() * 300);

  // ELECTRON_RUN_AS_NODE miras alınırsa Electron, Node gibi koşar ve CDP hiç açılmaz.
  const childEnv = {
    ...process.env,
    HOME,
    XDG_CONFIG_HOME: path.join(HOME, '.config'),
    UPDATE_FEED_URL: `http://127.0.0.1:${port}`,
  };
  delete childEnv.ELECTRON_RUN_AS_NODE;
  const child = spawn('xvfb-run', ['-a', APP, `--remote-debugging-port=${cdpPort}`], {
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  let output = '';
  child.stdout.on('data', (d) => { output += d.toString(); });
  child.stderr.on('data', (d) => { output += d.toString(); });

  try {
    let target;
    for (let i = 0; i < 120; i++) {
      try {
        const list = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json());
        target = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
        if (target) break;
      } catch (e) {}
      await sleep(500);
    }
    if (!target) throw new Error('CDP hedefi bulunamadı');
    const WS = typeof WebSocket !== 'undefined' ? WebSocket : require('ws');
    const ws = new WS(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let id = 0;
    const pending = new Map();
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    const send = (method, params = {}) => new Promise((resolve) => {
      const i = ++id;
      pending.set(i, resolve);
      ws.send(JSON.stringify({ id: i, method, params }));
    });
    const evaluate = async (expression, awaitPromise = false) => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
      if (r.result?.exceptionDetails) {
        throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
      }
      return r.result?.result?.value;
    };

    for (let i = 0; i < 60; i++) {
      const api = await evaluate("typeof window.electronAPI", false);
      if (api === 'object') break;
      await sleep(250);
    }

    let currentResult = null;
    for (let i = 0; i < 60; i++) {
      currentResult = await evaluate('window.electronAPI.checkForUpdates()', true);
      if (currentResult?.configured && !currentResult.error) break;
      await sleep(500);
    }
    if (!currentResult?.configured || currentResult.available !== false) {
      throw new Error(`Güncel sürüm yanlışlıkla güncelleme sayıldı: ${JSON.stringify(currentResult)}`);
    }
    console.log(`ok  OTA kanalı: paketle aynı sürüm (${PKG_VERSION}) güncelleme sayılmıyor`);
    feedVersion = '99.0.0';

    let result = null;
    for (let i = 0; i < 60; i++) {
      result = await evaluate('window.electronAPI.checkForUpdates()', true);
      if (result?.available) break;
      await sleep(500);
    }
    if (!result?.available || result.version !== '99.0.0') {
      throw new Error(`Güncelleme kanalı beklenen sürümü döndürmedi: ${JSON.stringify(result)}`);
    }
    console.log(`ok  OTA kanalı: ${result.version} sürümü feed'den doğrulandı`);

    // Ayarlar bağlantısı: gerçek fare olayıyla denetim düğmesi ana süreç sonucunu
    // durum metnine ve Yükle eylemine bağlar; otomatik denetim kutusu kalıcıdır.
    const real = createRealInput({ send, evaluate, sleep });
    async function dismissToasts() {
      // Yeni OTA olayları arka arkaya kart üretebilir; sonsuz "sıfır kart" beklemek yarıştır.
      // Yalnız test hazırlığı DOM ile temizlenir; asıl kontroller gerçek CDP ile sınanır.
      for (let i = 0; i < 2; i++) {
        await evaluate("document.querySelectorAll('.toast-close').forEach(b => b.click()); 'ok'", false);
        await sleep(60);
      }
    }
    async function clickWithToastCleanup(selector) {
      let lastError = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        await dismissToasts();
        try {
          return await real.click(selector);
        } catch (error) {
          lastError = error;
        }
      }
      throw lastError || new Error(`öğe tıklanamadı: ${selector}`);
    }
    for (let i = 0; i < 60; i++) {
      if (await evaluate('!!window.bookReaderApp', false)) break;
      await sleep(250);
    }
    const ready = await evaluate(
      "window.bookReaderApp ? window.bookReaderApp.ready.then(() => 'ok').catch(e => 'hata: ' + e.message) : 'yok'", true);
    if (ready !== 'ok') throw new Error(`Uygulama başlatılamadı: ${ready}`);
    await evaluate(`window.__wf = async (check, timeout = 30000, interval = 250) => {
      const started = Date.now();
      let last = null;
      while (Date.now() - started < timeout) {
        try { last = await check(); } catch (e) { last = null; }
        if (last) return last;
        await new Promise(r => setTimeout(r, interval));
      }
      return last;
    }; 'ok'`, false);
    // Ayarlar EPUB okuyucu kenar menüsünde: gerçek bir EPUB açıp okuyucu kromunu kur.
    const epubBase64 = makeEpubBase64();
    await evaluate(`(async () => {
      const bytes = Uint8Array.from(atob(${JSON.stringify(epubBase64)}), c => c.charCodeAt(0));
      await window.bookReaderApp.loadBookFromBuffer(bytes.buffer, 'ota-ui.epub', 'epub');
      return true;
    })()`, true);
    await real.waitFor("() => !document.getElementById('sidebar-toggle-btn')?.classList.contains('hidden')", {
      timeoutMs: 30000, label: 'EPUB okuyucu düğmeleri',
    });
    if (await evaluate("document.querySelector('.sidebar-wrapper')?.classList.contains('out')", false)) {
      await clickWithToastCleanup('#sidebar-toggle-btn');
      await real.waitFor("() => !document.querySelector('.sidebar-wrapper')?.classList.contains('out')", {
        timeoutMs: 5000, label: 'kenar menüsü açılışı',
      });
      await sleep(450); // kenar menüsü geçiş animasyonu bitsin
    }
    await evaluate("document.querySelector('.tab-list .item[data-tab=settings]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); 'ok'", false);
    await dismissToasts();
    await real.waitFor(`() => {
      const el = document.querySelector('.tab-list .item[data-tab=settings]');
      const r = el?.getBoundingClientRect();
      if (!r || r.width <= 0 || r.height <= 0) return false;
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !!top && (top === el || el.contains(top));
    }`, { timeoutMs: 5000, label: 'Ayarlar sekmesi hit-test' });
    await clickWithToastCleanup('.tab-list .item[data-tab="settings"]');
    await real.waitFor("() => document.querySelector('.tab-list .item[data-tab=settings]')?.classList.contains('active')", {
      timeoutMs: 5000, label: 'Ayarlar sekmesi',
    });

    const autoBefore = await evaluate(`JSON.stringify({
      checked: !!document.getElementById('update-autocheck')?.checked,
      stored: localStorage.getItem('updateAutoCheck'),
    })`);
    const autoInitial = JSON.parse(autoBefore);
    const expectedStored = autoInitial.checked ? '0' : '1';
    await evaluate("document.getElementById('update-autocheck')?.scrollIntoView({ block: 'center' }); 'ok'", false);
    await clickWithToastCleanup('#update-autocheck');
    await real.waitFor(`() => localStorage.getItem('updateAutoCheck') === ${JSON.stringify(expectedStored)}`, {
      timeoutMs: 5000, label: 'otomatik güncelleme ayarı',
    });
    await clickWithToastCleanup('#update-autocheck');
    const restoredStored = autoInitial.stored === null ? '1' : autoInitial.stored;
    await real.waitFor(`() => localStorage.getItem('updateAutoCheck') === ${JSON.stringify(restoredStored)}`, {
      timeoutMs: 5000, label: 'otomatik güncelleme ayarı geri alma',
    });
    console.log('ok  OTA ayarları: otomatik denetim kutusu gerçek tıklamayla kalıcı olarak değişiyor');

    await evaluate("document.getElementById('check-updates-btn')?.scrollIntoView({ block: 'center' }); 'ok'", false);
    await clickWithToastCleanup('#check-updates-btn');
    await real.waitFor("() => document.getElementById('update-status')?.textContent.includes('Sürüm 99.0.0 hazır.')", {
      timeoutMs: 60000, label: 'güncelleme denetim durumu',
    });
    const uiState = await evaluate(`JSON.stringify({
      installVisible: !document.getElementById('install-update-btn')?.hidden,
      toast: document.getElementById('toasts')?.textContent || '',
    })`);
    const updateUi = JSON.parse(uiState);
    if (!updateUi.installVisible || !updateUi.toast.includes('Yeni sürüm hazır')) {
      throw new Error(`Güncelleme arayüzü sonucu bağlanmadı: ${uiState}`);
    }
    console.log('ok  OTA arayüzü: gerçek denetim düğmesi sürüm durumunu ve Yükle eylemini gösteriyor');

    // Feed yeniden paket sürümüne dönerse eski Yükle eylemi ekranda kalmamalı.
    feedVersion = PKG_VERSION;
    await clickWithToastCleanup('#check-updates-btn');
    await real.waitFor("() => document.getElementById('update-status')?.textContent.includes('Güncel sürümdesiniz.')", {
      timeoutMs: 60000, label: 'güncel sürüm durumu',
    });
    const currentUi = await evaluate(`JSON.stringify({
      installHidden: !!document.getElementById('install-update-btn')?.hidden,
      toast: document.getElementById('toasts')?.textContent || '',
    })`);
    const currentUiState = JSON.parse(currentUi);
    if (!currentUiState.installHidden || !currentUiState.toast.includes('Güncel sürümdesiniz')) {
      throw new Error(`Güncel sürümde eski Yükle eylemi kaldırılmadı: ${currentUi}`);
    }
    console.log('ok  OTA arayüzü: güncel sürümde önceki Yükle eylemi gizleniyor');

    // Denetim yalnızca bilgi getirir; kullanıcı Yükle demeden paket inmemeli ve
    // arka plan indirmesinin reddi ana süreçte işlenmemiş kalmamalı.
    const artifactRequests = requests.filter((url) => url.includes('.AppImage'));
    if (artifactRequests.length || output.includes('UnhandledPromiseRejection')) {
      throw new Error(`Denetim beklenmedik indirme/reddetme üretti: ${JSON.stringify({ artifactRequests,
        unhandled: output.includes('UnhandledPromiseRejection') })}`);
    }
    console.log('ok  OTA indirme politikası: denetim paket indirmiyor, işlenmemiş ret yok');

    // Bozuk paket: kullanıcı Yükle'ye basar; SHA-512 uyumsuzluğu kurulumu
    // reddetmeli, yerelleştirilmiş açık hata görünmeli, uygulama ayakta kalmalı.
    feedVersion = '99.0.0';
    corruptArtifact = true;
    await clickWithToastCleanup('#check-updates-btn');
    await real.waitFor("() => document.getElementById('update-status')?.textContent.includes('Sürüm 99.0.0 hazır.')", {
      timeoutMs: 60000, label: 'bozuk paket öncesi hazır durumu',
    });
    await dismissToasts();
    await clickWithToastCleanup('#install-update-btn');
    await real.waitFor("() => document.getElementById('update-status')?.textContent.includes('bütünlük')", {
      timeoutMs: 60000, label: 'bütünlük hata durumu',
    });
    const corruptUi = await evaluate(`JSON.stringify({
      installHidden: !!document.getElementById('install-update-btn')?.hidden,
      toast: document.getElementById('toasts')?.textContent || '',
      status: document.getElementById('update-status')?.textContent || '',
    })`);
    const corruptState = JSON.parse(corruptUi);
    if (!corruptState.installHidden || !corruptState.toast.includes('bozuk')
      || !corruptState.toast.includes('bütünlük')) {
      throw new Error(`Bozuk paket hatası arayüzde açık gösterilmedi: ${corruptUi}`);
    }
    if (child.exitCode !== null) throw new Error('Bozuk paket sonrası uygulama süreçten çıktı');
    const second = await evaluate('window.electronAPI.installUpdate()', true);
    if (!second || second.success !== false || second.checksum !== true
      || second.code !== 'ERR_CHECKSUM_MISMATCH') {
      throw new Error(`İkinci kurulum denemesi bozuk paketi yine reddetmedi: ${JSON.stringify(second)}`);
    }
    if (child.exitCode !== null) throw new Error('İkinci bozuk deneme sonrası uygulama süreçten çıktı');
    if (output.includes('UnhandledPromiseRejection')) {
      throw new Error('Bozuk paket akışında işlenmemiş ret oluştu');
    }
    console.log('ok  OTA bozuk paket: SHA-512 uyumsuzluğunda kurulum reddediliyor, açık hata veriliyor, uygulama ayakta');
    ws.close();
  } catch (err) {
    console.error('OTA TESTİ BAŞARISIZ:', err.message);
    console.error(output.slice(-2000));
    process.exitCode = 1;
  } finally {
    try { process.kill(-child.pid, 'SIGKILL'); } catch (e) { try { child.kill('SIGKILL'); } catch (_) {} }
    server.close();
    fs.rmSync(HOME, { recursive: true, force: true });
    process.exit(process.exitCode || 0);
  }
})().catch((err) => { console.error(err); process.exit(1); });
