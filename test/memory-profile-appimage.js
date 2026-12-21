// Paketlenmiş AppImage'da uzun oturum bellek profili çıkarır.
// Kullanım: node test/memory-profile-appimage.js [AppImage yolu] [çıktı JSON]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { PDFDocument, StandardFonts } = require('pdf-lib');

const APP = path.resolve(process.argv[2] || `dist/ePubViewer-${require('../package.json').version}.AppImage`);
const OUTPUT = path.resolve(process.argv[3] || 'dist/memory.json');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'bookreader-memory-'));
const PAGES = 80;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function makePdf(tag = 'ilk') {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= PAGES; i++) {
    const page = doc.addPage([600, 800]);
    // Her açılış için farklı baytlar: aynı dosya yeniden açılırsa uygulama
    // "yinelenen kitap" alert() gösterir ve headless CDP çağrısı sonsuza kadar bekler.
    page.drawText(`bellek profili ${tag} sayfa ${i} - ornek metin`, { x: 40, y: 750, size: 14, font });
  }
  return Buffer.from(await doc.save()).toString('base64');
}

(async () => {
  if (!fs.existsSync(APP)) throw new Error(`AppImage bulunamadı: ${APP}`);
  const pdfBase64 = await makePdf('ilk');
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
        target = await launchOnce(9800 + Math.floor(Math.random() * 300));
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
    const failPending = (reason) => {
      for (const p of pending.values()) { clearTimeout(p.timer); p.reject(new Error(reason)); }
      pending.clear();
    };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id);
        clearTimeout(p.timer);
        pending.delete(m.id);
        p.resolve(m);
      }
    };
    // CDP yanıtı gelmezse veya bağlantı kapanırsa askıda promise kalmasın (#CI hang).
    ws.onclose = () => failPending('CDP bağlantısı kapandı');
    ws.onerror = (e) => failPending('CDP hatası: ' + (e?.message || 'bilinmiyor'));
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const i = ++id;
      const timer = setTimeout(() => {
        pending.delete(i);
        const hint = method === 'Runtime.evaluate'
          ? ` [${String(params.expression || '').slice(0, 90).replace(/\s+/g, ' ')}]` : '';
        reject(new Error(`CDP zaman aşımı: ${method}${hint} (120 sn)`));
      }, 120000); // 80 sayfalık PDF render'ı yavaş CI'da 30 sn'yi aşabiliyor
      pending.set(i, { resolve, reject, timer });
      try {
        ws.send(JSON.stringify({ id: i, method, params }));
      } catch (e) {
        clearTimeout(timer);
        pending.delete(i);
        reject(e);
      }
    });
    const evaluate = async (expression, awaitPromise = false) => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
      if (r.result?.exceptionDetails) {
        throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
      }
      return r.result?.result?.value;
    };
    await send('Performance.enable');
    await send('HeapProfiler.enable');
    const metrics = async () => {
      await send('HeapProfiler.collectGarbage');
      const r = await send('Performance.getMetrics');
      const values = Object.fromEntries((r.result?.metrics || []).map(m => [m.name, m.value]));
      return {
        heapMB: Math.round((values.JSHeapUsedSize || 0) / 1048576 * 10) / 10,
        totalMB: Math.round((values.JSHeapTotalSize || 0) / 1048576 * 10) / 10,
        nodes: Math.round(values.Nodes || 0),
        listeners: Math.round(values.JSEventListeners || 0),
      };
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
        await window.bookReaderApp.loadBookFromBuffer(arr.buffer, 'memory.pdf', 'pdf');
        return 'ok';
      } catch (e) { return 'hata: ' + (e && (e.stack || e.message)); }
    })()`, true);
    if (loaded !== 'ok') throw new Error(`PDF yüklenemedi: ${loaded}`);

    for (let i = 0; i < 80; i++) {
      if (await evaluate("!!document.querySelector('#pdf-container .pdf-page-container canvas')", false)) break;
      await sleep(250);
    }

    const baseline = await metrics();

    // Uzun oturum simülasyonu: tüm sayfaları gez, tekrar arama yap, kitabı yeniden aç.
    await evaluate(`(async () => {
      const viewer = window.bookReaderApp.getPdfViewer();
      for (let page = 1; page <= ${PAGES}; page++) {
        viewer.goToPage(page);
        await new Promise(r => setTimeout(r, 25));
      }
      const box = document.querySelector('.sidebar .search-box');
      document.querySelector('.tab-list .item[data-tab="search"]')?.click();
      for (let i = 0; i < 5; i++) {
        box.value = 'bellek';
        box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await new Promise(r => setTimeout(r, 200));
        document.querySelector('[data-search-nav="clear"]')?.click();
      }
      return 'ok';
    })()`, true);

    for (let round = 0; round < 3; round++) {
      const roundBase64 = await makePdf('yeniden-' + round);
      const reopened = await evaluate(`(async () => {
        try {
          const bin = atob('${roundBase64}');
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          await window.bookReaderApp.loadBookFromBuffer(arr.buffer, 'memory-${round}.pdf', 'pdf');
          return 'ok';
        } catch (e) { return 'hata: ' + (e && e.message); }
      })()`, true);
      if (reopened !== 'ok') throw new Error(`Kitap yeniden açılamadı: ${reopened}`);
      await sleep(400);
    }

    const final = await metrics();
    const growthMB = Math.round((final.heapMB - baseline.heapMB) * 10) / 10;
    const growthRatio = baseline.heapMB > 0 ? Math.round(final.heapMB / baseline.heapMB * 100) / 100 : 0;
    const report = {
      ...final,
      baseline,
      growthMB,
      growthRatio,
      pages: PAGES,
      date: new Date().toISOString(),
      app: path.basename(APP),
    };
    fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
    fs.writeFileSync(OUTPUT, JSON.stringify(report, null, 2));
    console.log(`bellek profili: ${baseline.heapMB} MB -> ${final.heapMB} MB ` +
      `(+${growthMB} MB, ${growthRatio}x), ${final.nodes} düğüm, ${final.listeners} dinleyici`);
    console.log(`rapor: ${OUTPUT}`);
    if (growthMB > 50 && growthRatio > 2) {
      console.warn('UYARI: uzun oturumda belirgin bellek büyümesi var');
    }
    // Performans bütçesi kapısı (CI): env ile verilirse aşım çıkış kodunu kırmızı yapar.
    const memoryBudgetMB = Number(process.env.MEMORY_GROWTH_BUDGET_MB || 0);
    if (memoryBudgetMB > 0 && growthMB > memoryBudgetMB) {
      console.error(`BELLEK BÜTÇESİ AŞILDI: +${growthMB} MB > ${memoryBudgetMB} MB`);
      process.exitCode = 1;
    }
    ws.close();
  } catch (err) {
    console.error('BELLEK PROFİLİ BAŞARISIZ:', err.message);
    console.error(output.slice(-2000));
    process.exitCode = 1;
  } finally {
    try { process.kill(-child.pid, 'SIGKILL'); } catch (e) { try { child.kill('SIGKILL'); } catch (_) {} }
    fs.rmSync(HOME, { recursive: true, force: true });
    process.exit(process.exitCode || 0);
  }
})().catch((err) => { console.error(err); process.exit(1); });
