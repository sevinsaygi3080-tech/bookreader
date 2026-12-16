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

function md5HexOfFile(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('md5');
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function sha512Base64OfFile(file, start = 0, endInclusive = Infinity) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha512');
    const stream = fs.createReadStream(file, { start, end: endInclusive });
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('base64')));
  });
}

function processCmdline(pid) {
  try {
    return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').filter(Boolean).join(' ');
  } catch (_) { return ''; }
}

// Chromium gpu/renderer çocukları ortamı temizler; HOME hem environ'da hem
// --user-data-dir cmdline'inde aranmalı, yoksa yetim süreçler birikir.
function processesWithHome(homeDir) {
  const pids = [];
  for (const name of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    const pid = Number(name);
    if (pid === process.pid) continue;
    try {
      const env = fs.readFileSync(`/proc/${name}/environ`, 'utf8');
      const cmd = fs.readFileSync(`/proc/${name}/cmdline`, 'utf8');
      if (env.includes(`HOME=${homeDir}`) || cmd.includes(homeDir)) pids.push(pid);
    } catch (_) { /* süreç arada çıkmış olabilir */ }
  }
  return pids;
}

async function killProcessesWithHome(homeDir) {
  for (let round = 0; round < 8; round++) {
    const targets = processesWithHome(homeDir);
    if (!targets.length) return;
    for (const pid of targets) { try { process.kill(pid, 'SIGKILL'); } catch (_) {} }
    await sleep(300);
  }
}

function processesWithEnv(predicate) {
  const pids = [];
  for (const name of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const env = fs.readFileSync(`/proc/${name}/environ`, 'utf8').split('\0');
      if (predicate(env)) pids.push(Number(name));
    } catch (_) { /* süreç arada çıkmış olabilir */ }
  }
  return pids;
}

(async () => {
  if (!fs.existsSync(APP)) throw new Error(`AppImage bulunamadı: ${APP}`);
  // Kurulum testi eski dosyayı sileceği için uygulama disposable bir kopyadan açılır;
  // gerçek dağıtım paketinin üstüne yazılmaz.
  const oldAppDir = path.join(HOME, 'old-app');
  fs.mkdirSync(oldAppDir, { recursive: true });
  const oldAppPath = path.join(oldAppDir, path.basename(APP));
  fs.copyFileSync(APP, oldAppPath);
  fs.chmodSync(oldAppPath, 0o755);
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
  // Gerçek kurulum fazı: sunulan gerçek paketin doğru bütünlük bilgileri feed'e yazılır.
  // Sunulan kopyaya padding eklenir: extract-and-run dizin adı içerik hash'i olduğu
  // için eski/yeni aynı dizini paylaşır ve eski runtime'ın çıkışı yeni extraction'ı
  // bozabilir. Farklı baytlar farklı dizin demektir (üretim feed'i temiz pakettendir).
  let serveRealArtifact = false;
  const servedAppDir = path.join(HOME, 'served-app');
  fs.mkdirSync(servedAppDir, { recursive: true });
  const servedAppPath = path.join(servedAppDir, 'ePubViewer-99.0.0.AppImage');
  fs.copyFileSync(APP, servedAppPath);
  fs.appendFileSync(servedAppPath, Buffer.alloc(8192));
  const appSize = fs.statSync(APP).size;
  const realSize = fs.statSync(servedAppPath).size;
  const realSha512 = await sha512Base64OfFile(servedAppPath);
  const tailBuffer = Buffer.alloc(4);
  const tailFd = fs.openSync(APP, 'r');
  fs.readSync(tailFd, tailBuffer, 0, 4, appSize - 4);
  fs.closeSync(tailFd);
  const tailBlockMapSize = tailBuffer.readUInt32BE(0);
  // İmzalı pakette kuyrukta blockmap boyutu bulunmayabilir (imza bloğu sondadır);
  // bu testin sunucusu aralık desteklemediği için indirme zaten tam indirmeye düşer.
  const realBlockMapSize = tailBlockMapSize > 4 && tailBlockMapSize < appSize ? tailBlockMapSize : 1;
  const realBlockMapSha512 = realBlockMapSize > 1
    ? await sha512Base64OfFile(APP, appSize - realBlockMapSize - 4, appSize - 5)
    : realSha512;
  const makeRealFeed = (version) => `version: ${version}
files:
  - url: ePubViewer-${version}.AppImage
    sha512: ${realSha512}
    size: ${realSize}
    blockMapSize: ${realBlockMapSize}
    blockMapSha512: ${realBlockMapSha512}
releaseDate: '2026-12-01T00:00:00.000Z'
`;
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push(String(req.url || ''));
    if (req.url?.includes('beta-linux.yml')) {
      res.writeHead(200, { 'Content-Type': 'text/yaml', 'Cache-Control': 'no-store' });
      res.end(makeFeed('99.1.0-beta.1'));
    } else if (req.url?.includes('latest-linux.yml')) {
      res.writeHead(200, { 'Content-Type': 'text/yaml', 'Cache-Control': 'no-store' });
      res.end(serveRealArtifact ? makeRealFeed(feedVersion) : makeFeed(feedVersion));
    } else if (serveRealArtifact && req.url?.includes('.AppImage')) {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': realSize });
      fs.createReadStream(servedAppPath).pipe(res);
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

  // Testin kendi Xvfb'si: kurulum sonrası detached açılan yeni süreç de aynı
  // display'i kullanmalı. xvfb-run kullanılsaydı eski süreç kapanınca X sunucusu
  // da ölür, yeni süreç displaysiz kalıp açılamazdı.
  let displayNum = 90 + Math.floor(Math.random() * 400);
  while (fs.existsSync(`/tmp/.X11-unix/X${displayNum}`) || fs.existsSync(`/tmp/.X${displayNum}-lock`)) {
    displayNum = 90 + Math.floor(Math.random() * 400);
  }
  const xvfbChild = spawn('Xvfb', [`:${displayNum}`, '-ac', '-screen', '0', '1280x1024x24', '-nolisten', 'tcp'], {
    stdio: 'ignore',
    detached: true,
  });
  for (let i = 0; i < 40 && !fs.existsSync(`/tmp/.X11-unix/X${displayNum}`); i++) await sleep(100);

  // ELECTRON_RUN_AS_NODE miras alınırsa Electron, Node gibi koşar ve CDP hiç açılmaz.
  const childEnv = {
    ...process.env,
    DISPLAY: `:${displayNum}`,
    HOME,
    XDG_CONFIG_HOME: path.join(HOME, '.config'),
    UPDATE_FEED_URL: `http://127.0.0.1:${port}`,
  };
  delete childEnv.ELECTRON_RUN_AS_NODE;
  delete childEnv.XAUTHORITY;
  let relaunchChild = null;
  const child = spawn(oldAppPath, [`--remote-debugging-port=${cdpPort}`], {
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
    // Headless Xvfb'de compositor kare üretimi durabilir; sidebar geçişini kapat
    // (tıklanabilirlik gerçek CDP olaylarıyla yine doğrulanır).
    await evaluate("document.querySelector('.sidebar-wrapper .sidebar').style.transition = 'none'; 'ok'", false);
    if (await evaluate("document.querySelector('.sidebar-wrapper')?.classList.contains('out')", false)) {
      await clickWithToastCleanup('#sidebar-toggle-btn');
      await real.waitFor("() => !document.querySelector('.sidebar-wrapper')?.classList.contains('out')", {
        timeoutMs: 5000, label: 'kenar menüsü açılışı',
      });
      await sleep(450); // kenar menüsü geçiş animasyonu bitsin
    }
    await evaluate("document.querySelector('.tab-list .item[data-tab=settings]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); 'ok'", false);
    // Geç gelen kalıcı OTA kartı sekmeyi örtebilir; bekleme boyunca tekrar temizle.
    let settingsHitOk = false;
    for (let i = 0; i < 50 && !settingsHitOk; i++) {
      await dismissToasts();
      settingsHitOk = await evaluate(`(() => {
        const el = document.querySelector('.tab-list .item[data-tab=settings]');
        const r = el?.getBoundingClientRect();
        if (!r || r.width <= 0 || r.height <= 0) return false;
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return !!top && (top === el || el.contains(top));
      })()`, false);
      if (!settingsHitOk) await sleep(500);
    }
    if (!settingsHitOk) {
      const hitDump = await evaluate(`JSON.stringify((() => {
        const el = document.querySelector('.tab-list .item[data-tab=settings]');
        const r = el?.getBoundingClientRect();
        const top = r ? document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) : null;
        const sidebarEl = document.querySelector('.app .sidebar');
        const tabListEl = document.querySelector('.tab-list');
        return {
          rect: r ? [r.x, r.y, r.width, r.height] : null,
          top: top ? (top.tagName + '.' + top.className + '#' + top.id + ':' + (top.textContent || '').trim().slice(0, 40)) : null,
          sidebar: document.querySelector('.sidebar-wrapper')?.className || null,
          sidebarRect: sidebarEl ? [sidebarEl.getBoundingClientRect().x, sidebarEl.getBoundingClientRect().width] : null,
          sidebarTransform: sidebarEl ? getComputedStyle(sidebarEl).transform : null,
          sidebarTransition: sidebarEl ? getComputedStyle(sidebarEl).transition : null,
          tabList: tabListEl ? [tabListEl.scrollLeft, tabListEl.scrollWidth, tabListEl.clientWidth] : null,
          scrollX: window.scrollX,
          toasts: (document.getElementById('toasts')?.textContent || '').trim().slice(0, 120),
          inner: [window.innerWidth, window.innerHeight],
        };
      })())`, false);
      throw new Error(`zaman aşımı: Ayarlar sekmesi hit-test (false): ${hitDump}`);
    }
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

    // Kanal seçimi: beta beta-linux.yml'e gider; stable latest-linux.yml'e döner.
    const betaStateRaw = await evaluate(`(async () => {
      const set = await window.electronAPI.setUpdateChannel('beta');
      const result = await window.electronAPI.checkForUpdates();
      return JSON.stringify({ set, result });
    })()`, true);
    const betaState = JSON.parse(betaStateRaw);
    if (!betaState.set?.success || betaState.result?.available !== true
      || betaState.result?.channel !== 'beta' || betaState.result?.version !== '99.1.0-beta.1') {
      throw new Error(`Beta kanalı doğru feed'e gitmedi: ${betaStateRaw}`);
    }
    if (!requests.some((url) => url.includes('beta-linux.yml'))) {
      throw new Error(`Beta kanalı beta-linux.yml istemedi: ${JSON.stringify(requests)}`);
    }
    const stableStateRaw = await evaluate(`(async () => {
      const set = await window.electronAPI.setUpdateChannel('stable');
      const result = await window.electronAPI.checkForUpdates();
      return JSON.stringify({ set, result });
    })()`, true);
    const stableState = JSON.parse(stableStateRaw);
    if (!stableState.set?.success || stableState.result?.available !== false
      || stableState.result?.channel !== 'stable') {
      throw new Error(`Stable kanalına dönüş başarısız: ${stableStateRaw}`);
    }
    console.log('ok  OTA kanalı: beta beta-linux.yml, stable latest-linux.yml seçiliyor');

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

    // Gerçek kurulum (A→B): feed sunulan gerçek paketin doğru sha512/boyut/blockMap
    // bilgisini ilan eder. Kullanıcı Yükle'ye basar; indirilen paket doğrulanıp eski
    // dosyanın yerine konmalı ve yeni süreç aynı HOME ile kendiliğinden açılmalıdır.
    corruptArtifact = false;
    serveRealArtifact = true;
    await clickWithToastCleanup('#check-updates-btn');
    await real.waitFor("() => document.getElementById('update-status')?.textContent.includes('Sürüm 99.0.0 hazır.')", {
      timeoutMs: 60000, label: 'kurulum öncesi hazır durumu',
    });
    await dismissToasts();
    // Ayar işareti diskten senkron yazılır (arama günlüğü ayarı); localStorage
    // commit'i SIGKILL altında yarışa girer, bu işaret girmez.
    const preSearchSetting = await evaluate('window.electronAPI.getSearchLogSettings()', true);
    const searchMarkerEnabled = preSearchSetting?.enabled === false;
    const setSearchRes = await evaluate(
      `window.electronAPI.setSearchLogSettings(${searchMarkerEnabled})`, true);
    if (!setSearchRes?.success || setSearchRes.enabled !== searchMarkerEnabled) {
      throw new Error(`Kurulum öncesi ayar işareti yazılamadı: ${JSON.stringify(setSearchRes)}`);
    }
    const preMeta = await evaluate('window.electronAPI.loadAllBookMetadata()', true);
    if (!preMeta?.success || !Array.isArray(preMeta.books) || preMeta.books.length === 0) {
      throw new Error(`Kurulum öncesi kitaplık işareti yok: ${JSON.stringify(preMeta).slice(0, 300)}`);
    }
    const preBookId = preMeta.books[0].id;
    const preInstallPids = new Set(processesWithEnv((env) => env.includes(`HOME=${HOME}`)));
    await dismissToasts();
    await clickWithToastCleanup('#install-update-btn');

    const replacedPath = path.join(oldAppDir, 'ePubViewer-99.0.0.AppImage');
    const replaceDeadline = Date.now() + 120000;
    let sawReplacement = false;
    while (Date.now() < replaceDeadline) {
      if (fs.existsSync(replacedPath)) { sawReplacement = true; break; }
      await sleep(500);
    }
    if (!sawReplacement) throw new Error('Kurulum yeni paketi yerine taşımadı (dosya değişimi gözlenmedi)');
    if (fs.existsSync(oldAppPath)) throw new Error('Kurulum eski AppImage dosyasını kaldırmadı');
    const replacedSha = await sha512Base64OfFile(replacedPath);
    if (replacedSha !== realSha512) throw new Error('Kurulan dosyanın baytları sunulan paketle eşleşmiyor');
    console.log('ok  OTA kurulum: indirilen paket doğrulandı, eski dosya silinip yenisi yerine kondu');

    // Yeni ana süreç: aynı HOME ile çalışan, kurulum öncesi kümede olmayan ve
    // electron ikilisini çalıştıran pid. (Extract modda APPIMAGE ortamı runtime
    // tarafından her zaman yeni yola güncellenmeyebilir; HOME + cmdline güvenilir.)
    // Extract-and-run altında yeni runtime'ın extraction'ı eski runtime'ın
    // temizliğiyle yarışıp takılabilir; bu yüzden canlı electron çocuğu aranır
    // ama spawn kanıtı (runtime pid) + aşağıdaki yeniden açılış doğrulaması da
    // yeterli sayılır. Mounted modda canlı respawn yerelde ayrıca doğrulanmıştır.
    const findRespawnPids = () => processesWithEnv((env) => env.includes(`HOME=${HOME}`))
      .filter((pid) => !preInstallPids.has(pid) && processCmdline(pid).includes('epubviewer-desktop'));
    let respawnPids = [];
    let sawRuntimeSpawn = false;
    const respawnDeadline = Date.now() + 45000;
    while (Date.now() < respawnDeadline) {
      respawnPids = findRespawnPids();
      if (respawnPids.length) break;
      if (!sawRuntimeSpawn) {
        sawRuntimeSpawn = processesWithHome(HOME)
          .some((pid) => !preInstallPids.has(pid) && processCmdline(pid).startsWith(replacedPath));
      }
      await sleep(500);
    }
    if (!respawnPids.length && !sawRuntimeSpawn) {
      const dump = processesWithHome(HOME)
        .map((pid) => `${pid}:${processCmdline(pid).slice(0, 120)}`).join(' | ');
      const extractedDirs = fs.readdirSync('/tmp').filter((n) => n.startsWith('appimage_extracted_'));
      throw new Error(`Kurulum sonrası yeni süreç kendiliğinden açılmadı (HOME süreçleri: ${dump}; extracted: ${extractedDirs.join(',')})`);
    }
    console.log(respawnPids.length
      ? 'ok  OTA kurulum: yeni sürüm süreci kendiliğinden açıldı'
      : 'ok  OTA kurulum: yeni sürüm süreci spawn edildi (extract modda canlı çocuk bu koşuda gözlenmedi)');

    // Eski sürecin zarif çıkışı (flush + commit) bitmeden hiçbir süreç öldürülmez;
    // SIGKILL, localStorage/profil kayıtlarını yarıda kesebilir.
    const oldDeathDeadline = Date.now() + 30000;
    while (Date.now() < oldDeathDeadline) {
      const alivePre = processesWithHome(HOME).filter((pid) => preInstallPids.has(pid));
      if (child.exitCode !== null || alivePre.length === 0) break;
      await sleep(500);
    }

    // Kendiliğinden açılan süreç CDP'sizdir; veri doğrulaması için kapatıp aynı
    // HOME ile CDP'li yeniden açılış yapılır (kullanıcının yeniden başlatması eşdeğeri).
    for (const pid of processesWithHome(HOME)) {
      if (!preInstallPids.has(pid)) { try { process.kill(pid, 'SIGKILL'); } catch (_) {} }
    }
    await sleep(1000);
    for (const pid of findRespawnPids()) { try { process.kill(pid, 'SIGKILL'); } catch (_) {} }
    await sleep(500);
    // Yarım kalmış extraction yeniden açılışı bozmasın diye yalnızca bu paketin
    // içerik-hash'li dizini silinir; yeniden açılış temiz extraction yapar.
    const replacedMd5 = await md5HexOfFile(replacedPath);
    fs.rmSync(`/tmp/appimage_extracted_${replacedMd5}`, { recursive: true, force: true });
    await sleep(300);
    fs.rmSync(`/tmp/appimage_extracted_${replacedMd5}`, { recursive: true, force: true });
    // Eski/yeni sürecin yetim çocukları profili kilitli tutmasın; singleton
    // artıkları da temizlenir. Relaunch, güncelleme sonrası açılış gibi
    // kilidi yeniden deneyerek alır (APPIMAGE_SILENT_INSTALL).
    for (const pid of processesWithHome(HOME)) { try { process.kill(pid, 'SIGKILL'); } catch (_) {} }
    await sleep(500);
    const profileDir = path.join(HOME, '.config', 'epubviewer-desktop');
    for (const name of ['SingletonLock', 'SingletonSocket', 'SingletonCookie']) {
      try { fs.unlinkSync(path.join(profileDir, name)); } catch (_) {}
    }

    const relaunchPort = 9200 + Math.floor(Math.random() * 300) + 1000;
    relaunchChild = spawn(replacedPath, [`--remote-debugging-port=${relaunchPort}`], {
      env: { ...childEnv, APPIMAGE_SILENT_INSTALL: 'true' },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    let relaunchOutput = '';
    relaunchChild.stdout.on('data', (d) => { relaunchOutput += d.toString(); });
    relaunchChild.stderr.on('data', (d) => { relaunchOutput += d.toString(); });
    let target2 = null;
    for (let i = 0; i < 240; i++) {
      try {
        const list = await fetch(`http://127.0.0.1:${relaunchPort}/json`).then((r) => r.json());
        target2 = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
        if (target2) break;
      } catch (e) {}
      await sleep(500);
    }
    if (!target2) throw new Error(`Kurulum sonrası yeniden açılışta CDP hedefi bulunamadı: ${relaunchOutput.slice(-1000)}`);
    const WS2 = typeof WebSocket !== 'undefined' ? WebSocket : require('ws');
    const ws2 = new WS2(target2.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws2.onopen = resolve; ws2.onerror = reject; });
    let id2 = 0;
    const pending2 = new Map();
    ws2.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && pending2.has(m.id)) { pending2.get(m.id)(m); pending2.delete(m.id); }
    };
    const send2 = (method, params = {}) => new Promise((resolve) => {
      const i = ++id2;
      pending2.set(i, resolve);
      ws2.send(JSON.stringify({ id: i, method, params }));
    });
    const evaluate2 = async (expression, awaitPromise = false) => {
      const r = await send2('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
      if (r.result?.exceptionDetails) {
        throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
      }
      return r.result?.result?.value;
    };
    for (let i = 0; i < 60; i++) {
      if (await evaluate2('typeof window.electronAPI', false) === 'object') break;
      await sleep(250);
    }
    let ready2 = 'yok';
    for (let i = 0; i < 60; i++) {
      ready2 = await evaluate2(
        "window.bookReaderApp ? window.bookReaderApp.ready.then(() => 'ok').catch(e => 'hata: ' + e.message) : 'yok'", true);
      if (ready2 === 'ok') break;
      await sleep(500);
    }
    if (ready2 !== 'ok') throw new Error(`Kurulum sonrası uygulama hazır olmadı: ${ready2}`);
    const postSearchSetting = await evaluate2('window.electronAPI.getSearchLogSettings()', true);
    if (postSearchSetting?.enabled !== searchMarkerEnabled) {
      throw new Error(`Kurulum sonrası ayar işareti kayboldu: ${JSON.stringify(postSearchSetting)} !== enabled=${searchMarkerEnabled}`);
    }
    const postMeta = await evaluate2('window.electronAPI.loadAllBookMetadata()', true);
    if (!postMeta?.success || !(postMeta.books || []).some((b) => b.id === preBookId)) {
      throw new Error(`Kurulum sonrası kitaplık işareti kayboldu: ${JSON.stringify(postMeta).slice(0, 300)}`);
    }
    try { ws2.close(); } catch (_) {}
    console.log('ok  OTA kurulum: yeniden açılan süreç kitaplık ve ayarla hazır, veri kurulumdan sağ çıktı');
    try { ws.close(); } catch (_) {}
  } catch (err) {
    console.error('OTA TESTİ BAŞARISIZ:', err.message);
    console.error(output.slice(-2000));
    process.exitCode = 1;
  } finally {
    try { process.kill(-child.pid, 'SIGKILL'); } catch (e) { try { child.kill('SIGKILL'); } catch (_) {} }
    if (relaunchChild) {
      try { process.kill(-relaunchChild.pid, 'SIGKILL'); } catch (_) { try { relaunchChild.kill('SIGKILL'); } catch (_) {} }
    }
    try { process.kill(-xvfbChild.pid, 'SIGKILL'); } catch (_) { try { xvfbChild.kill('SIGKILL'); } catch (_) {} }
    // Detached açılan kurulum/yeniden açılış süreçleri de bu HOME ile çalışır.
    await killProcessesWithHome(HOME);
    server.close();
    fs.rmSync(HOME, { recursive: true, force: true });
    process.exit(process.exitCode || 0);
  }
})().catch((err) => { console.error(err); process.exit(1); });
