// #11 Büyük PDF performans ölçümü: gerçek taranmış PDF (770 sayfa) ile açılış,
// ilk render, uzak sayfa render ve bellek ölçümü. Fixture yoksa zarifçe atlanır.
// Kullanım: node test/perf-large-pdf-appimage.js [AppImage] [PDF] [çıktı JSON] [baseline JSON]
//
// Regresyon eşikleri (ms / MB). Yerel temel ölçümler:
//   app hazır 15.8 s, ilk render 24.8 s, son sayfa atlama 8.3 s, heap ~425 MB.
// Eşikler temelden %50–100 üstünde tutulmuş: gerçek cihaz varyasyonunu kabullenir,
// ama grosso regresyonu yakalar.
const THRESHOLDS = {
    msAppReady: 30000,      // uygulama hazır olma (ms)
    msFirstRender: 45000,   // ilk sayfa canvas render (ms)
    msJumpToLastPage: 25000,// son sayfaya atlama (ms)
    msJumpToMiddlePage: 25000, // orta sayfaya atlama (ms)
    heapMBAfterOpen: 700,   // açılış sonrası JS heap (MB)
    heapMBEnd: 700,         // ölçüm sonu JS heap (MB)
};

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const APP = path.resolve(process.argv[2] || process.env.APPIMAGE || `dist/ePubViewer-${require('../package.json').version}.AppImage`);
const PDF = path.resolve(process.argv[3] || path.join(__dirname, 'fixtures', 'real-ocr', 'taranmıs-ingilizce.pdf'));
const OUTPUT = path.resolve(process.argv[4] || 'dist/perf-large-pdf.json');
const BASELINE = path.resolve(process.argv[5] || '');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'bookreader-perf-'));
const PORT = 9700 + Math.floor(Math.random() * 200);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  if (!fs.existsSync(PDF)) {
    console.log(`atlandı: gerçek büyük PDF fixture yok: ${PDF}`);
    console.log('(fixture repo\'da tutulmaz; kopyalayınca bu ölçüm çalışır — bkz. CONTRIBUTING.md)');
    process.exit(0);
  }
  if (!fs.existsSync(APP)) throw new Error(`AppImage bulunamadı: ${APP}`);

  const t0 = Date.now();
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
    for (let i = 0; i < 160; i++) {
      try {
        const list = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json());
        target = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
        if (target) break;
      } catch (e) {}
      await sleep(500);
    }
    if (!target) throw new Error('CDP hedefi bulunamadı');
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

    // app ready
    for (let i = 0; i < 160; i++) {
      if (await evaluate('!!(window.bookReaderApp && window.bookReaderApp.ready)', false)) break;
      await sleep(500);
    }
    await evaluate('window.bookReaderApp.ready', true);
    const tReady = Date.now() - t0;

    // ilk canvas render (CLI ile açılan PDF)
    const firstCanvas = await wf(`() => !!document.querySelector('#pdf-container .pdf-page-container canvas')`, 120000);
    if (!firstCanvas) throw new Error('ilk sayfa render edilmedi');
    const tFirstRender = Date.now() - t0;

    const mem = () => evaluate('performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null', false);
    const memAfterOpen = await mem();

    // uzak sayfaya atla (son sayfa) ve render süresini ölç
    const perf = await evaluate(`(async () => {
      const viewer = window.bookReaderApp.getPdfViewer();
      const total = viewer.getTotalPages();
      const before = document.querySelectorAll('#pdf-container .pdf-page-container canvas').length;
      const t = Date.now();
      viewer.goToPage(total);
      for (let i = 0; i < 240; i++) {
        const now = document.querySelectorAll('#pdf-container .pdf-page-container canvas').length;
        const lastRendered = [...document.querySelectorAll('#pdf-container .pdf-page-container')].some(el => Number(el.dataset.page) === total && el.querySelector('canvas'));
        if (lastRendered) break;
        await new Promise(r => setTimeout(r, 250));
      }
      const dt = Date.now() - t;
      const after = document.querySelectorAll('#pdf-container .pdf-page-container canvas').length;
      const mem = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
      return JSON.stringify({ total, before, after, jumpMs: dt, memAfterJump: mem });
    })()`, true);
    const jump = JSON.parse(perf);

    // ortaya atla (orta sayfa)
    const mid = await evaluate(`(async () => {
      const viewer = window.bookReaderApp.getPdfViewer();
      const total = viewer.getTotalPages();
      const t = Date.now();
      viewer.goToPage(Math.floor(total / 2));
      for (let i = 0; i < 240; i++) {
        const ok = [...document.querySelectorAll('#pdf-container .pdf-page-container')].some(el => Number(el.dataset.page) === Math.floor(total / 2) && el.querySelector('canvas'));
        if (ok) break;
        await new Promise(r => setTimeout(r, 250));
      }
      return JSON.stringify({ jumpMs: Date.now() - t, mem: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null });
    })()`, true);
    const midJump = JSON.parse(mid);
    const memEnd = await mem();

    const result = {
        pdf: path.basename(PDF),
        pdfBytes: fs.statSync(PDF).size,
        pages: jump.total,
        msAppReady: tReady,
        msFirstRender: tFirstRender,
        canvasesAfterOpen: jump.before,
        canvasesAfterLastPage: jump.after,
        msJumpToLastPage: jump.jumpMs,
        msJumpToMiddlePage: midJump.jumpMs,
        heapMB: { afterOpen: memAfterOpen, afterLastPage: jump.memAfterJump, afterMidPage: midJump.mem, end: memEnd },
        measuredAt: new Date().toISOString(),
    };
    fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
    fs.writeFileSync(OUTPUT, JSON.stringify(result, null, 2), 'utf8');

    // Regresyon eşik denetimi
    const failures = [];
    const check = (label, value, threshold, unit = 'ms') => {
        if (value == null) return; // eksik veri, uyarma
        const over = value > threshold;
        const status = over ? 'FAIL' : 'ok';
        console.log(`   ${status.padEnd(5)} ${label}: ${value}${unit} (eşik ${threshold}${unit})`);
        if (over) failures.push(`${label}: ${value}${unit} > ${threshold}${unit}`);
    };
    console.log('\n=== Performans regresyon eşik denetimi ===');
    check('msAppReady', result.msAppReady, THRESHOLDS.msAppReady);
    check('msFirstRender', result.msFirstRender, THRESHOLDS.msFirstRender);
    check('msJumpToLastPage', result.msJumpToLastPage, THRESHOLDS.msJumpToLastPage);
    check('msJumpToMiddlePage', result.msJumpToMiddlePage, THRESHOLDS.msJumpToMiddlePage);
    check('heapMB afterOpen', result.heapMB.afterOpen, THRESHOLDS.heapMBAfterOpen, ' MB');
    check('heapMB end', result.heapMB.end, THRESHOLDS.heapMBEnd, ' MB');

    // Baseline karşılaştırması (isteğe bağlı, önceki çalışmanın JSON'ı)
    if (BASELINE && fs.existsSync(BASELINE)) {
        const base = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
        console.log('\n=== Baseline karşılaştırması ===');
        const compare = (label, cur, prev, unit = 'ms', pctWarn = 25) => {
            if (cur == null || prev == null || prev === 0) return;
            const pct = ((cur - prev) / prev) * 100;
            const flag = pct > pctWarn ? ' ⚠️  regresyon riski' : '';
            console.log(`   ${label}: ${prev}${unit} → ${cur}${unit} (%${pct.toFixed(1)})${flag}`);
            if (pct > pctWarn) failures.push(`${label}: %${pct.toFixed(1)} artış (baseline ${prev}${unit})`);
        };
        compare('msAppReady', result.msAppReady, base.msAppReady);
        compare('msFirstRender', result.msFirstRender, base.msFirstRender);
        compare('msJumpToLastPage', result.msJumpToLastPage, base.msJumpToLastPage);
        compare('msJumpToMiddlePage', result.msJumpToMiddlePage, base.msJumpToMiddlePage);
        compare('heapMB end', result.heapMB.end, base.heapMB?.end, ' MB');
    }

    if (failures.length > 0) {
        console.error(`\nBÜYÜK PDF PERFORMANS ESİĞİ AŞILDI (${failures.length}):`);
        failures.forEach((f) => console.error(`   - ${f}`));
        ws.close();
        kill();
        fs.rmSync(HOME, { recursive: true, force: true });
        process.exit(1);
    }

    console.log(`\nok  büyük PDF performans: ${result.pages} sayfa, app hazır ${tReady} ms, ilk render ${tFirstRender} ms, son sayfa atlama ${jump.jumpMs} ms, heap ${memEnd} MB`);
    console.log(`   çıktı: ${OUTPUT}`);
    ws.close();
    kill();
    fs.rmSync(HOME, { recursive: true, force: true });
    process.exit(0);
  } catch (err) {
    console.error('BÜYÜK PDF PERFORMANS ÖLÇÜMÜ BAŞARISIZ:', err.message);
    console.error(output.slice(-2000));
    kill();
    fs.rmSync(HOME, { recursive: true, force: true });
    process.exit(1);
  }
})().catch((err) => { console.error(err); process.exit(1); });
