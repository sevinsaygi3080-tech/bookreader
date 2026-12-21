// Paketlenmiş AppImage'da 200+ sayfalık PDF arama süresini ölçer.
// Kullanım: node test/benchmark-appimage.js [AppImage yolu] [çıktı JSON]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { PDFDocument, StandardFonts } = require('pdf-lib');

const APP = path.resolve(process.argv[2] || `dist/ePubViewer-${require('../package.json').version}.AppImage`);
const OUTPUT = path.resolve(process.argv[3] || 'dist/benchmark.json');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'bookreader-bench-'));
const PAGES = 220;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function makePdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= PAGES; i++) {
    const page = doc.addPage([600, 800]);
    page.drawText(`benchmark test page ${i}`, { x: 40, y: 750, size: 16, font });
  }
  const bytes = await doc.save();
  return Buffer.from(bytes).toString('base64');
}

(async () => {
  if (!fs.existsSync(APP)) throw new Error(`AppImage bulunamadı: ${APP}`);
  const pdfBase64 = await makePdf();
  // ELECTRON_RUN_AS_NODE miras alınırsa Electron, Node gibi koşar ve CDP hiç açılmaz.
  const childEnv = { ...process.env, HOME, XDG_CONFIG_HOME: path.join(HOME, '.config') };
  delete childEnv.ELECTRON_RUN_AS_NODE;
  let child = null;
  let output = '';
  async function launchOnce(port) {
    const c = spawn('xvfb-run', ['-a', APP, `--remote-debugging-port=${port}`], {
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    let out = '';
    const onData = (d) => { out += d.toString(); };
    c.stdout.on('data', onData);
    c.stderr.on('data', onData);
    for (let i = 0; i < 120; i++) {
      try {
        const list = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json());
        const target = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
        if (target) { child = c; output = out; return target; }
      } catch (e) {}
      await sleep(500);
    }
    try { process.kill(-c.pid, 'SIGKILL'); } catch (e) {}
    throw new Error(`CDP hedefi bulunamadı (port ${port})`);
  }

  try {
    let target;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        target = await launchOnce(9500 + Math.floor(Math.random() * 300));
        break;
      } catch (e) {
        if (attempt === 1) throw e;
        console.log('başlatma denemesi başarısız, yeniden deneniyor:', e.message);
        await sleep(1000);
      }
    }

    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let id = 0;
    const pending = new Map();
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    const send = (method, params = {}) => new Promise((resolve) => {
      const i = ++id; pending.set(i, resolve);
      ws.send(JSON.stringify({ id: i, method, params }));
    });
    const evaluate = async (expression, awaitPromise = false) => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
      if (r.result?.exceptionDetails) {
        throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
      }
      return r.result?.result?.value;
    };

    let ready = '';
    for (let i = 0; i < 80; i++) {
      ready = await evaluate(
        "window.bookReaderApp ? window.bookReaderApp.ready.then(()=>'ok').catch(()=>'hata') : 'yok'", true);
      if (ready === 'ok') break;
      await sleep(250);
    }
    if (ready !== 'ok') throw new Error(`Başlatma başarısız: ${ready}`);

    const loaded = await evaluate(`(async () => {
      try {
        const bin = atob('${pdfBase64}');
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        await window.bookReaderApp.loadBookFromBuffer(arr.buffer, 'benchmark.pdf', 'pdf');
        return 'ok';
      } catch (e) { return 'hata: ' + (e && (e.stack || e.message)); }
    })()`, true);
    if (loaded !== 'ok') throw new Error(`PDF yüklenemedi: ${loaded}`);

    for (let i = 0; i < 80; i++) {
      if (await evaluate("!!document.querySelector('#pdf-container .pdf-page-container canvas')", false)) break;
      await sleep(250);
    }

    const raw = await evaluate(`(async () => {
      const box = document.querySelector('.sidebar .search-box');
      document.querySelector('.tab-list .item[data-tab="search"]')?.click();
      const started = performance.now();
      box.value = 'test';
      box.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true}));
      for (let i = 0; i < 600; i++) {
        if (document.querySelectorAll('.sidebar .search-results .pdf-toolbar__result-item').length > 0) break;
        await new Promise(r => setTimeout(r, 50));
      }
      const count = document.querySelectorAll('.sidebar .search-results .pdf-toolbar__result-item').length;
      return JSON.stringify({
        pages: window.bookReaderApp.getPdfViewer().getTotalPages(),
        results: count,
        elapsedMs: Math.round(performance.now() - started),
      });
    })()`, true);
    const data = JSON.parse(raw);
    if (data.results < PAGES) throw new Error(`Eksik sonuç: ${data.results}/${PAGES}`);
    const report = { ...data, date: new Date().toISOString(), app: path.basename(APP) };
    fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
    fs.writeFileSync(OUTPUT, JSON.stringify(report, null, 2));
    console.log(`benchmark: ${report.pages} sayfa, ${report.results} sonuç, ${report.elapsedMs} ms`);
    console.log(`rapor: ${OUTPUT}`);
    if (report.elapsedMs > 30000) console.warn('UYARI: arama 30 saniyeyi aştı');
    // Performans bütçesi kapısı (CI): env ile verilirse aşım çıkış kodunu kırmızı yapar.
    const benchmarkBudgetMs = Number(process.env.BENCHMARK_BUDGET_MS || 0);
    if (benchmarkBudgetMs > 0 && report.elapsedMs > benchmarkBudgetMs) {
      console.error(`BENCHMARK BÜTÇESİ AŞILDI: ${report.elapsedMs} ms > ${benchmarkBudgetMs} ms`);
      process.exitCode = 1;
    }
    ws.close();
  } catch (err) {
    console.error('BENCHMARK BAŞARISIZ:', err.message);
    console.error(output.slice(-2000));
    process.exitCode = 1;
  } finally {
    try { process.kill(-child.pid, 'SIGKILL'); } catch (e) { try { child.kill('SIGKILL'); } catch (_) {} }
    fs.rmSync(HOME, { recursive: true, force: true });
    process.exit(process.exitCode || 0);
  }
})().catch((err) => { console.error(err); process.exit(1); });
