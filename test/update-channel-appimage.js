// OTA iskeletini yerel bir feed ile doğrular: check-for-updates yeni sürümü bildiriyor mu?
// Kullanım: node test/update-channel-appimage.js [AppImage yolu]
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');

const APP = path.resolve(process.argv[2] || `dist/ePubViewer-${require('../package.json').version}.AppImage`);
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'bookreader-update-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  if (!fs.existsSync(APP)) throw new Error(`AppImage bulunamadı: ${APP}`);
  const dummy = Buffer.from('test');
  const sha512 = crypto.createHash('sha512').update(dummy).digest('base64');
  const feed = `version: 99.0.0
files:
  - url: ePubViewer-99.0.0.AppImage
    sha512: ${sha512}
    size: ${dummy.length}
    blockMapSize: 1
    blockMapSha512: ${sha512}
releaseDate: '2026-12-01T00:00:00.000Z'
`;
  const server = http.createServer((req, res) => {
    if (req.url?.includes('latest-linux.yml')) {
      res.writeHead(200, { 'Content-Type': 'text/yaml' });
      res.end(feed);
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
    const ws = new WebSocket(target.webSocketDebuggerUrl);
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
