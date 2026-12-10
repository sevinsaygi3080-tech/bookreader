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

// Kitaplık ölçek ölçümü: N kitap meta kaydı + kapak verisi tohumlar.
// Kapak bilinçli olarak ~40 KB'lik sahte bir görüntü: "tüm kapaklar açılışta data URL'a
// çevriliyor" regresyonu ölçümde kendini gösterir.
const LIBRARY_SIZE = Number(process.env.LIBRARY_SIZE || 0);
// Tohumlama DB sürümü library.js'teki DB_VERSION'dan türetilir (sabit sayı sürüklenmesin).
const LIBRARY_DB_VERSION = (() => {
  try {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'library.js'), 'utf8');
    const m = src.match(/const DB_VERSION = (\d+)/);
    return m ? Number(m[1]) : 4;
  } catch (e) { return 4; }
})();

function fakeCoverBase64(bytes = 40000) {
  const buf = Buffer.alloc(bytes);
  for (let i = 0; i < bytes; i++) buf[i] = (i * 37) & 0xff;
  return buf.toString('base64');
}

async function seedLibrary(n, coverBase64, dbVersion) {
  const db = await new Promise((resolve, reject) => {
    const r = indexedDB.open('BookLibrary', dbVersion || 4);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  const bin = atob(coverBase64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const cover = new Blob([bytes], { type: 'image/jpeg' });
  await new Promise((resolve, reject) => {
    const tx = db.transaction(['books'], 'readwrite');
    const store = tx.objectStore('books');
    for (let i = 0; i < n; i++) {
      store.add({
        title: `Kitap ${String(i + 1).padStart(4, '0')}`,
        author: `Yazar ${(i % 97) + 1}`,
        format: i % 3 === 0 ? 'epub' : 'pdf',
        totalPages: 100 + (i % 400),
        addedAt: Date.now() - i * 1000,
        lastReadAt: i % 4 === 0 ? Date.now() - i * 5000 : null,
        lastPosition: i % 4 === 0 ? { page: 1 + (i % 50) } : null,
        coverBlob: cover,
        needsFile: false,
        tags: [],
        // fileHash: gerçek kitaplıkta her kayıt hash taşır; yoksa açılışta yinelenen
        // tarama tüm veriyi okur (ölçüm kitaplığın değil taramanın süresini ölçerdi).
        fileHash: 'seed-' + i,
      });
    }
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

(async () => {
  if (!fs.existsSync(APP)) throw new Error(`AppImage bulunamadı: ${APP}`);
  const pdfBase64 = await makePdf();
  const startedAt = Date.now();
  // ELECTRON_RUN_AS_NODE miras alınırsa Electron, Node gibi koşar ve CDP hiç açılmaz.
  const childEnv = { ...process.env, HOME, XDG_CONFIG_HOME: path.join(HOME, '.config') };
  delete childEnv.ELECTRON_RUN_AS_NODE;
  const child = spawn('xvfb-run', ['-a', APP, `--remote-debugging-port=${PORT}`], {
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
        const list = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json());
        target = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
        if (target) break;
      } catch (e) {}
      await sleep(500);
    }
    if (!target) throw new Error('CDP hedefi bulunamadı');
    // WebSocket: Node 22+ global olarak sunar; Node 20'de 'ws' paketine düşülür.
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

    for (let i = 0; i < 80; i++) {
      if (await evaluate('!!window.bookReaderApp', false)) break;
      await sleep(250);
    }
    // Kitaplık tohumlaması app hazır olmadan YAPILMALI: init sırasında kitaplık listesi
    // bir kez çizilir; sonradan tohumlamak her render'da yeni kitapların eklenmesine yol açar.
    let seedDone = false;
    if (LIBRARY_SIZE > 0) {
      for (let i = 0; i < 40; i++) {
        seedDone = await evaluate(`(async () => {
          const seed = ${seedLibrary.toString()};
          try { await seed(${LIBRARY_SIZE}, ${JSON.stringify(fakeCoverBase64())}, ${LIBRARY_DB_VERSION}); return true; }
          catch (e) { return 'hata: ' + (e?.message || e); }
        })()`, true);
        if (seedDone === true) break;
        await sleep(250);
      }
      if (seedDone !== true) throw new Error('Kitaplık tohumlanamadı: ' + seedDone);
    }

    const readyAt = await evaluate(
      "window.bookReaderApp ? window.bookReaderApp.ready.then(()=>Date.now()).catch(()=>-1) : -1", true);
    if (readyAt < 0) throw new Error('Uygulama başlatılamadı');
    // Kitaplık ölçümü: kitaplık ekranını çiz ve süreyi ölç. Bu adım ölçümün başında
    // yapılır çünkü kitaplık görünümüne dönmek açık kitabı kapatır; ardından kitap
    // yeniden açılır ve PDF render ölçümü bundan sonra yapılır.
    let libraryMs = null;
    let libraryCards = 0;
    let coverLazy = null;
    if (LIBRARY_SIZE > 0) {
      // Hazırlık (ölçüm dışı): kitaplık ekranına dön. App init sırasında listeyi zaten
      // bir kez çizdiği için ikinci çizim yeni kayıtları EKLEYEBİLİR; ölçüm öncesi
      // ızgara boşaltılıp tek bir renderLibrary ile başlanır.
      await evaluate(`(async () => {
        // Tohumlama lib dışı doğrudan IDB yazımıydı; metaveri önbelleğini geçersizle.
        window.bookReaderApp.getLibrary().invalidateMetaCache?.();
        await window.bookReaderApp.showLibrary();
        return true;
      })()`, true);
      const t0 = Date.now();
      await evaluate(`(async () => {
        const grid = document.querySelector('#library-grid');
        if (grid) grid.innerHTML = '';
        await window.bookReaderApp.library.renderLibrary();
        return true;
      })()`, true);
      // Sanallaştırılmış ızgarada DOM'da yalnızca görünen kartlar bulunur; tamamlanma
      // ölçütü "ilk pencere çizildi" (boşluk div'i + en az bir kart).
      for (let i = 0; i < 200; i++) {
        const n = await evaluate("document.querySelectorAll('#library-grid .book-card').length", false);
        if (n > 0) break;
        await sleep(100);
      }
      // Ölçüm, bekleyen DOM işleri bitene kadar bekler: kart sayısı hedefe ulaşınca
      // araya birkaç animasyon karesi konur (ölçülen süre "kitaplık kullanılabilir" anıdır).
      await evaluate(`(async () => {
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
        return true;
      })()`, true);
      libraryMs = Date.now() - t0;
      const stats = await evaluate(`JSON.stringify({
        cards: document.querySelectorAll('#library-grid .book-card').length,
        rows: document.querySelectorAll('#library-grid .library-grid-row').length,
        spacerTop: document.querySelector('#library-grid .library-grid-spacer-top')?.style?.height || null,
        spacerBottom: document.querySelector('#library-grid .library-grid-spacer-bottom')?.style?.height || null,
        lazy: document.querySelectorAll('#library-grid .book-cover[data-lazy-cover="1"]').length,
        loaded: document.querySelectorAll('#library-grid .book-cover[data-cover-loaded="1"]').length,
        imgs: document.querySelectorAll('#library-grid .book-cover img').length,
      })`, false);
      const parsed = typeof stats === 'string' ? JSON.parse(stats) : stats;
      libraryCards = parsed.cards;
      coverLazy = {
        lazy: parsed.lazy, loaded: parsed.loaded, imgs: parsed.imgs,
        rows: parsed.rows, spacerTop: parsed.spacerTop, spacerBottom: parsed.spacerBottom,
        covers: parsed.imgs,
      };
      // Kitaplık ölçümü yeni bir kitap AÇMAZ: görünümü değiştirmek kitabı boşaltır
      // (#showLibrary mevcut kitabı kapatır). Bu yüzden görünüme dokunulmaz.
    }

    // Yükleme tamamlanmasa da (kitaplık ölçümünde yinelenen tarama uzun sürebilir) ölçüm
    // render'ı bekler; burada zaman aşımıyla devam edilir ve durum rapora yazılır.
    const loadResult = await evaluate(`(async () => {
      const bin = atob('${pdfBase64}');
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const t0 = performance.now();
      const task = window.bookReaderApp.loadBookFromBuffer(arr.buffer, 'startup.pdf', 'pdf')
        .then(() => 'bitti').catch(e => 'hata: ' + (e?.message || e));
      const timeout = new Promise(r => setTimeout(() => r('zaman aşımı'), 20000));
      const res = await Promise.race([task, timeout]);
      return res + ' ' + Math.round(performance.now() - t0) + 'ms';
    })()`, true);
    let firstRenderAt = 0;
    for (let i = 0; i < 80; i++) {
      if (await evaluate("!!document.querySelector('#pdf-container .pdf-page-container canvas')", false)) {
        firstRenderAt = Date.now();
        break;
      }
      await sleep(250);
    }
    if (!firstRenderAt) {
      // Basit tanılama: kitaplık ölçümünde render başarısızsa durum dökümü yeterli.
      const step = 'tanılama: yok';
      const diag = await evaluate(`JSON.stringify({
        view: document.querySelector('.reader-view')?.className,
        hidden: document.getElementById('reader-view')?.className,
        pdfPages: document.querySelectorAll('.pdf-page-container').length,
        canvases: document.querySelectorAll('#pdf-container canvas').length,
        libraryCards: document.querySelectorAll('#library-grid .book-card').length,
        book: window.bookReaderApp?.getCurrentBookId?.() ?? null,
        body: document.body.className,
        readerClass: document.getElementById('reader-view')?.getAttribute('class'),
        pdfContainer: !!document.getElementById('pdf-container'),
        pdfContainerClass: document.getElementById('pdf-container')?.className ?? null,
        pdfContainerChildren: document.getElementById('pdf-container')?.children?.length ?? -1,
        visiblePanes: [...document.querySelectorAll('.reader-view, #pdf-container')].map(el => el.id + ':' + el.offsetParent?.tagName),
      })`, false);
      const late = await evaluate(`JSON.stringify({
        kids: document.getElementById('pdf-container')?.children?.length,
        canv: document.querySelectorAll('#pdf-container canvas').length,
        book: window.bookReaderApp?.getCurrentBookId?.() ?? null,
        title: document.title,
      })`, false);
      throw new Error('İlk sayfa render edilmedi; yükleme: ' + loadResult +
        '; geç durum: ' + late + '; durum: ' + diag + ' | ' + step);
    }

    const report = {
      readyMs: readyAt - startedAt,
      firstRenderMs: firstRenderAt - startedAt,
      totalMs: firstRenderAt - startedAt,
      load: loadResult,
      library: LIBRARY_SIZE > 0
        ? { size: LIBRARY_SIZE, cards: libraryCards, renderMs: libraryMs, covers: coverLazy }
        : null,
      app: path.basename(APP),
      loadavg: os.loadavg(),
      date: new Date().toISOString(),
    };
    fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
    fs.writeFileSync(OUTPUT, JSON.stringify(report, null, 2));
    console.log(`başlangıç: hazır ${report.readyMs} ms, ilk render ${report.firstRenderMs} ms ` +
      `(sistem yükü ${report.loadavg.map((n) => n.toFixed(1)).join('/')})`);
    if (report.library) {
      console.log(`kitaplık: ${report.library.cards}/${report.library.size} kart, ` +
        `çizim ${report.library.renderMs} ms` +
        (report.library.covers ? `, kapak: ${report.library.covers.loaded}/${report.library.covers.lazy} yüklü` : ''));
    }
    console.log(`rapor: ${OUTPUT}`);
    // Paylaşılan makinede yük yüksek olabileceğinden eşik 30 sn; yük rapora yazılır.
    if (report.firstRenderMs > 30000) console.warn('UYARI: soğuk başlangıç 30 saniyeyi aştı');
    // Performans bütçesi kapısı (CI): env ile verilirse aşım çıkış kodunu kırmızı yapar.
    // Sanallaştırma yapısal denetimi zamandan bağımsızdır (DOM'daki kart sayısı sınırlı olmalı).
    const violations = [];
    const startupBudget = Number(process.env.STARTUP_BUDGET_MS || 0);
    if (startupBudget > 0 && report.firstRenderMs > startupBudget) {
      violations.push(`soğuk başlangıç bütçesi aşıldı: ${report.firstRenderMs} ms > ${startupBudget} ms`);
    }
    const libraryBudget = Number(process.env.LIBRARY_BUDGET_MS || 0);
    if (report.library) {
      if (libraryBudget > 0 && report.library.renderMs > libraryBudget) {
        violations.push(`kitaplık çizim bütçesi aşıldı: ${report.library.renderMs} ms > ${libraryBudget} ms`);
      }
      if (report.library.size >= 1000 && report.library.cards > 200) {
        violations.push(`sanallaştırma şüphesi: DOM'da ${report.library.cards} kart (sınır 200, kitaplık ${report.library.size})`);
      }
    }
    if (violations.length) {
      console.error('PERFORMANS BÜTÇESİ AŞILDI:\n - ' + violations.join('\n - '));
      process.exitCode = 1;
    }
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
