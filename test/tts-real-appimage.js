// Gerçek speechSynthesis ile TTS doğrulaması: ses varsa okur, yoksa açık mesaj gösterir.
// Kullanım: node test/tts-real-appimage.js [AppImage yolu]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { PDFDocument, StandardFonts } = require('pdf-lib');

const APP = path.resolve(process.argv[2] || `dist/ePubViewer-${require('../package.json').version}.AppImage`);
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'bookreader-tts-real-'));
const PORT = 9500 + Math.floor(Math.random() * 300);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function makePdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([600, 800]);
  page.drawText('test first test second test third', { x: 40, y: 750, size: 16, font });
  return Buffer.from(await doc.save()).toString('base64');
}

(async () => {
  if (!fs.existsSync(APP)) throw new Error(`AppImage bulunamadı: ${APP}`);
  const pdfBase64 = await makePdf();
  // ELECTRON_RUN_AS_NODE miras alınırsa Electron, Node gibi koşar ve CDP hiç açılmaz.
  const childEnv = { ...process.env, HOME, XDG_CONFIG_HOME: path.join(HOME, '.config') };
  delete childEnv.ELECTRON_RUN_AS_NODE;
  const child = spawn('xvfb-run', ['-a', APP, `--remote-debugging-port=${PORT}`], {
    env: childEnv,
    detached: true,
  });
  let output = '';
  child.stdout.on('data', (d) => { output += d.toString(); });
  child.stderr.on('data', (d) => { output += d.toString(); });
  try {
    let target;
    for (let i = 0; i < 120; i++) {
      try {
        const list = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json());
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

    for (let i = 0; i < 80; i++) {
      if (await evaluate('!!window.bookReaderApp', false)) break;
      await sleep(250);
    }
    const ready = await evaluate("window.bookReaderApp.ready.then(() => 'ok').catch(() => 'hata')", true);
    if (ready !== 'ok') throw new Error(`Başlatma başarısız: ${ready}`);
    await evaluate(`(async () => {
      const bin = atob('${pdfBase64}');
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      await window.bookReaderApp.loadBookFromBuffer(arr.buffer, 'tts.pdf', 'pdf');
    })()`, true);
    await sleep(1200);

    const before = await evaluate('speechSynthesis.getVoices().length', false);
    await evaluate("document.getElementById('tts-play')?.click()", false);
    await sleep(1500);
    const state = await evaluate(`JSON.stringify({
      voices: speechSynthesis.getVoices().length,
      status: document.querySelector('.tts-status')?.textContent || '',
      speaking: speechSynthesis.speaking,
      pressed: document.getElementById('tts-play')?.getAttribute('aria-pressed'),
    })`);
    const result = JSON.parse(state);
    if (result.voices === 0) {
      if (result.status !== 'Sistemde konuşma sesi yok') {
        throw new Error(`Ses yokken açık mesaj gösterilmedi: ${state}`);
      }
      console.log('ok  gerçek TTS: sistemde ses yok, kullanıcıya açık mesaj gösterildi');
    } else {
      if (!result.speaking) throw new Error(`Ses varken konuşma başlamadı: ${state}`);
      console.log(`ok  gerçek TTS: ${result.voices} sesle konuşma başladı (${result.status})`);
    }
    ws.close();
  } catch (err) {
    console.error('GERÇEK TTS TESTİ BAŞARISIZ:', err.message);
    console.error(output.slice(-2000));
    process.exitCode = 1;
  } finally {
    try { process.kill(-child.pid, 'SIGKILL'); } catch (e) { try { child.kill('SIGKILL'); } catch (_) {} }
    fs.rmSync(HOME, { recursive: true, force: true });
    process.exit(process.exitCode || 0);
  }
})().catch((err) => { console.error(err); process.exit(1); });
