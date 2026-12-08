// Soğuk başlangıç: app hazır olma ve ilk PDF render süresini ölçer.
// Kullanım: node test/startup-appimage.js [AppImage yolu] [çıktı JSON]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { PDFDocument, StandardFonts } = require('pdf-lib');

const APP = path.resolve(process.argv[2] || `dist/ePubViewer-${require('../package.json').version}.AppImage`);
const OUTPUT = path.resolve(process.argv[3] || 'dist/startup.json');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'bookreader-startup-'));
const PORT = 9500 + Math.floor(Math.random() * 300);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function makePdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([600, 800]);
  page.drawText('startup test page', { x: 40, y: 750, size: 16, font });
  return Buffer.from(await doc.save()).toString('base64');
}

(async () => {
  if (!fs.existsSync(APP)) throw new Error(`AppImage bulunamadı: ${APP}`);
  const pdfBase64 = await makePdf();
  const startedAt = Date.now();
  const child = spawn('xvfb-run', ['-a', APP, `--remote-debugging-port=${PORT}`], {
    env: { ...process.env, HOME, XDG_CONFIG_HOME: path.join(HOME, '.config') },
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
    const readyAt = await evaluate(
      "window.bookReaderApp ? window.bookReaderApp.ready.then(()=>Date.now()).catch(()=>-1) : -1", true);
    if (readyAt < 0) throw new Error('Uygulama başlatılamadı');
    await evaluate(`(async () => {
      const bin = atob('${pdfBase64}');
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      await window.bookReaderApp.loadBookFromBuffer(arr.buffer, 'startup.pdf', 'pdf');
    })()`, true);
    let firstRenderAt = 0;
    for (let i = 0; i < 80; i++) {
      if (await evaluate("!!document.querySelector('#pdf-container .pdf-page-container canvas')", false)) {
        firstRenderAt = Date.now();
        break;
      }
      await sleep(250);
    }
    if (!firstRenderAt) throw new Error('İlk sayfa render edilmedi');

    const report = {
      readyMs: readyAt - startedAt,
      firstRenderMs: firstRenderAt - startedAt,
      totalMs: firstRenderAt - startedAt,
      app: path.basename(APP),
      loadavg: os.loadavg(),
      date: new Date().toISOString(),
    };
    fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
    fs.writeFileSync(OUTPUT, JSON.stringify(report, null, 2));
    console.log(`başlangıç: hazır ${report.readyMs} ms, ilk render ${report.firstRenderMs} ms ` +
      `(sistem yükü ${report.loadavg.map((n) => n.toFixed(1)).join('/')})`);
    console.log(`rapor: ${OUTPUT}`);
    // Paylaşılan makinede yük yüksek olabileceğinden eşik 30 sn; yük rapora yazılır.
    if (report.firstRenderMs > 30000) console.warn('UYARI: soğuk başlangıç 30 saniyeyi aştı');
    ws.close();
  } catch (err) {
    console.error('BAŞLANGIÇ ÖLÇÜMÜ BAŞARISIZ:', err.message);
    console.error(output.slice(-2000));
    process.exitCode = 1;
  } finally {
    try { process.kill(-child.pid, 'SIGKILL'); } catch (e) { try { child.kill('SIGKILL'); } catch (_) {} }
    fs.rmSync(HOME, { recursive: true, force: true });
    process.exit(process.exitCode || 0);
  }
})().catch((err) => { console.error(err); process.exit(1); });
