// #5 Gerçek taranmış PDF ile OCR doğrulaması (AppImage + Tesseract eng).
// Fixture: test/fixtures/real-ocr/taranmıs-ingilizce.pdf (çok büyük; repo'da tutulmaz).
// Dosya yoksa zarifçe atlanır (exit 0) — bkz. CONTRIBUTING.md "Gerçek OCR doğrulaması".
// Kullanım: node test/ocr-real-appimage.js [AppImage yolu] [PDF yolu]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const APP = path.resolve(process.argv[2] || process.env.APPIMAGE || `dist/ePubViewer-${require('../package.json').version}.AppImage`);
const PDF = path.resolve(process.argv[3] || path.join(__dirname, 'fixtures', 'real-ocr', 'taranmıs-ingilizce.pdf'));
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'bookreader-ocr-real-'));
const PORT = 9600 + Math.floor(Math.random() * 300);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  if (!fs.existsSync(PDF)) {
    console.log(`atlandı: gerçek taranmış PDF fixture yok: ${PDF}`);
    console.log('(fixture ~146 MB olduğu için repoya konmaz; kopyalayınca bu test çalışır — bkz. CONTRIBUTING.md)');
    process.exit(0);
  }
  if (!fs.existsSync(APP)) throw new Error(`AppImage bulunamadı: ${APP}`);

  // ELECTRON_RUN_AS_NODE miras alınırsa Electron, Node gibi koşar ve CDP hiç açılmaz.
  const childEnv = { ...process.env, HOME, XDG_CONFIG_HOME: path.join(HOME, '.config') };
  delete childEnv.ELECTRON_RUN_AS_NODE;
  const child = spawn('xvfb-run', ['-a', APP, `--remote-debugging-port=${PORT}`, PDF], {
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  let output = '';
  child.stdout.on('data', (d) => { output += d.toString(); });
  child.stderr.on('data', (d) => { output += d.toString(); });
  const kill = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch (e) { try { child.kill('SIGKILL'); } catch (_) {} } };
  try {
    let target = null;
    for (let i = 0; i < 120; i++) {
      try {
        const list = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json());
        target = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
        if (target) break;
      } catch (e) {}
      await sleep(500);
    }
    if (!target) throw new Error('hedef sayfa bulunamadı');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    const send = (method, params) => new Promise((res) => {
      const i = ++id; pending.set(i, res);
      ws.send(JSON.stringify({ id: i, method, params }));
    });
    const evaluate = async (expression, awaitPromise = false) => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
      return r.result?.result?.value;
    };
    const wf = (fnStr, timeoutMs) => evaluate(`(async () => {
      const start = Date.now();
      while (Date.now() - start < ${timeoutMs}) {
        const v = (${fnStr})();
        if (v) return v;
        await new Promise(r => setTimeout(r, 250));
      }
      return false;
    })()`, true);

    // Uygulama hazır olana ve CLI ile açılan PDF yüklenene kadar bekle
    for (let i = 0; i < 120; i++) {
      if (await evaluate('!!(window.bookReaderApp && window.bookReaderApp.ready)', false)) break;
      await sleep(500);
    }
    await evaluate('window.bookReaderApp.ready', true);
    const opened = await wf(`() => !!document.querySelector('#pdf-container .pdf-page-container canvas')`, 60000);
    if (!opened) throw new Error('CLI ile PDF açılmadı (canvas yok)');

    const state = await evaluate(`(async () => {
      window.bookReaderApp.setOcrLanguage?.('eng');
      const viewer = window.bookReaderApp.getPdfViewer();
      await viewer.recognizePage(1);
      for (let i = 0; i < 480; i++) {
        if (document.querySelectorAll('.ocr-word').length > 0) break;
        await new Promise(r => setTimeout(r, 250));
      }
      const words = [...document.querySelectorAll('.ocr-word')].map(el => (el.textContent || '').trim()).filter(Boolean);
      const text = words.join(' ');
      return JSON.stringify({
        wordCount: words.length,
        sample: text.slice(0, 200),
        pages: viewer.getTotalPages?.(),
      });
    })()`, true);
    const ocr = JSON.parse(state);
    if (!ocr.wordCount || ocr.wordCount < 20) {
      throw new Error(`OCR çok az kelime çıkardı (${ocr.wordCount}): ${state}`);
    }
    console.log(`ok  gerçek taranmış PDF OCR: ${ocr.wordCount} kelime, ${ocr.pages} sayfa`);
    console.log(`   örnek metin: "${ocr.sample}…"`);
    ws.close();
    kill();
    fs.rmSync(HOME, { recursive: true, force: true });
    process.exit(0);
  } catch (err) {
    console.error('GERÇEK OCR DOĞRULAMASI BAŞARISIZ:', err.message);
    console.error(output.slice(-2000));
    kill();
    fs.rmSync(HOME, { recursive: true, force: true });
    process.exit(1);
  }
})().catch((err) => { console.error(err); process.exit(1); });
