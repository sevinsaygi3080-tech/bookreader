// Gerçek SIGKILL: kitap IndexedDB'ye yazıldıktan sonra, TOML IPC'sinden önce süreci öldürür.
// Aynı HOME ile yeniden açılışta kitap verisi ve TOML uzlaştırması doğrulanır.
// Kullanım: node test/crash-kill-appimage.js [AppImage yolu] [çıktı JSON]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { PDFDocument, StandardFonts } = require('pdf-lib');

const PKG_VERSION = require('../package.json').version;
const APP = path.resolve(process.argv[2] || `dist/ePubViewer-${PKG_VERSION}.AppImage`);
const OUTPUT = path.resolve(process.argv[3] || 'dist/crash-recovery.json');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'bookreader-kill-'));
const TITLE = `SIGKILL Kitap ${PKG_VERSION}`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function makePdf() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('crash recovery test page', { x: 40, y: 750, size: 16, font });
  return Buffer.from(await doc.save());
}

(async () => {
  assert(fs.existsSync(APP), `AppImage bulunamadı: ${APP}`);
  const pdf = await makePdf();
  const pdfBase64 = pdf.toString('base64');
  const sourceLines = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'library.js'), 'utf8').split('\n');
  const addBookLine = sourceLines.findIndex((line) => line.includes('async addBook(book) {'));
  const saveBookLine = sourceLines.findIndex((line, index) => index > addBookLine
    && line.includes('const bookId = await this.#saveBook(book);'));
  assert(addBookLine >= 0 && saveBookLine >= 0, 'addBook içindeki IndexedDB await satırı bulunamadı');
  const breakpointLine = saveBookLine + 1; // CDP 0-tabanlı: book.id = bookId satırı.


  let child = null;
  let output = '';
  let ws = null;
  const outputs = [];

  async function stopProcessGroup() {
    if (!child) return;
    const current = child;
    const exited = new Promise((resolve) => current.once('exit', resolve));
    try { process.kill(-current.pid, 'SIGKILL'); } catch (e) {
      try { current.kill('SIGKILL'); } catch (_) {}
    }
    await Promise.race([exited, sleep(15000)]);
    child = null;
  }

  async function launchAndConnect() {
    const port = 9700 + Math.floor(Math.random() * 200);
    const childEnv = {
      ...process.env,
      HOME,
      XDG_CONFIG_HOME: path.join(HOME, '.config'),
      // Bu test ağ değil, yerel dayanıklılık sınar; açılış OTA denetimini uzakta bırakma.
      UPDATE_FEED_URL: 'http://127.0.0.1:1',
    };
    delete childEnv.ELECTRON_RUN_AS_NODE;
    child = spawn('xvfb-run', ['-a', APP, `--remote-debugging-port=${port}`], {
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    output = '';
    const onData = (d) => { output += d.toString(); };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    outputs.push(() => output);

    let target = null;
    for (let i = 0; i < 120; i++) {
      try {
        const list = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json());
        target = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
        if (target) break;
      } catch (e) {}
      await sleep(500);
    }
    assert(target, 'CDP hedefi bulunamadı');
    const WS = typeof WebSocket !== 'undefined' ? WebSocket : require('ws');
    ws = new WS(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

    let id = 0;
    const pending = new Map();
    const scripts = new Map();
    let pausedResolve = null;
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.method === 'Debugger.scriptParsed' && message.params?.url) {
        scripts.set(message.params.url, message.params);
      }
      if (message.method === 'Debugger.paused' && pausedResolve) {
        const resolve = pausedResolve;
        pausedResolve = null;
        resolve(message.params);
      }
      if (message.id && pending.has(message.id)) {
        const entry = pending.get(message.id);
        pending.delete(message.id);
        clearTimeout(entry.timer);
        entry.resolve(message);
      }
    };
    ws.onclose = () => {
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error('CDP bağlantısı kapandı'));
      }
      pending.clear();
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const callId = ++id;
      const timer = setTimeout(() => {
        pending.delete(callId);
        reject(new Error(`CDP zaman aşımı: ${method}`));
      }, 30000);
      pending.set(callId, { resolve, reject, timer });
      try {
        ws.send(JSON.stringify({ id: callId, method, params }));
      } catch (error) {
        clearTimeout(timer);
        pending.delete(callId);
        reject(error);
      }
    });
    const evaluate = async (expression, awaitPromise = false) => {
      const response = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
      if (response.result?.exceptionDetails) {
        throw new Error(response.result.exceptionDetails.exception?.description || response.result.exceptionDetails.text);
      }
      return response.result?.result?.value;
    };
    await send('Runtime.enable');
    for (let i = 0; i < 120; i++) {
      if (await evaluate('!!window.bookReaderApp', false)) break;
      await sleep(500);
    }
    const ready = await evaluate(
      "window.bookReaderApp ? window.bookReaderApp.ready.then(() => 'ok').catch(e => 'hata: ' + e.message) : 'yok'", true);
    assert(ready === 'ok', `Uygulama başlatılamadı: ${ready}`);
    return { send, evaluate, scripts, targetId: target.id,
      setPausedResolver: (resolve) => { pausedResolve = resolve; } };
  }

  let healedBookId = null;
  try {
    // 1) IDB commit sonrası, TOML IPC öncesi breakpoint.
    const first = await launchAndConnect();
    await first.send('Debugger.enable');
    let libraryScriptUrl = null;
    for (let i = 0; i < 40 && !libraryScriptUrl; i++) {
      libraryScriptUrl = [...first.scripts.keys()].find((url) => url.includes('/src/renderer/library.js'));
      if (!libraryScriptUrl) await sleep(100);
    }
    assert(libraryScriptUrl, 'library.js CDP scriptParsed listesinde yok');
    const breakpoint = await first.send('Debugger.setBreakpointByUrl', {
      url: libraryScriptUrl,
      lineNumber: breakpointLine,
      columnNumber: 0,
    });
    assert(breakpoint.result?.locations?.length, 'Breakpoint çözümlenemedi');

    const paused = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Kitap ekleme breakpoint’i yakalanamadı')), 30000);
      first.setPausedResolver((params) => { clearTimeout(timer); resolve(params); });
    });
    await first.evaluate(`(() => {
      const bin = atob(${JSON.stringify(pdfBase64)});
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      window.__crashAddPromise = window.bookReaderApp.getLibrary().addBook({
        title: ${JSON.stringify(TITLE)},
        author: 'Dayanıklılık Testi',
        format: 'pdf',
        totalPages: 1,
        data: bytes.buffer,
        fileSize: bytes.byteLength,
        fileHash: 'sigkill-test-${PKG_VERSION}',
        addedAt: Date.now(),
        lastReadAt: null,
        lastPosition: { page: 1 },
        tags: [],
      });
      return true;
    })()`, false);
    const pause = await paused;
    const frame = pause.callFrames?.[0];
    assert(frame, 'Duraklatılmış çağrı çerçevesi yok');
    const idResult = await first.send('Debugger.evaluateOnCallFrame', {
      callFrameId: frame.callFrameId,
      expression: 'String(bookId)',
      returnByValue: true,
    });
    healedBookId = idResult.result?.result?.value;
    assert(healedBookId && healedBookId !== 'undefined', `IDB kitap kimliği okunamadı: ${JSON.stringify(idResult)}`);

    // 2) Gerçek SIGKILL. Renderer duraklatıldığı için TOML IPC'si henüz başlayamaz.
    await stopProcessGroup();
    const tomlPath = path.join(HOME, '.config', 'epubviewer-desktop', 'user', 'library.toml');
    const tomlAtCrash = fs.existsSync(tomlPath) ? fs.readFileSync(tomlPath, 'utf8') : '';
    assert(!tomlAtCrash.includes(TITLE), 'Kitap çökmeden önce beklenmedik şekilde TOML’ye yazılmış');
    console.log(`ok  SIGKILL: IDB commit sonrası duraklatıldı (kitap ${healedBookId}), TOML’de kayıt yok`);

    // 3) Aynı HOME ile yeniden açılış: IDB verisi + TOML uzlaştırması.
    const second = await launchAndConnect();
    const recoveredRaw = await second.evaluate(`(async () => {
      const library = window.bookReaderApp.getLibrary();
      const books = await library.getAllBooks({ includeTrashed: true });
      const matches = books.filter(b => b.title === ${JSON.stringify(TITLE)});
      const full = matches.length === 1 ? await library.getBook(matches[0].id) : null;
      const toml = await window.electronAPI.loadAllBookMetadata();
      return JSON.stringify({
        count: matches.length,
        id: matches[0]?.id == null ? null : String(matches[0].id),
        dataBytes: full?.data?.byteLength || 0,
        needsFile: !!full?.needsFile,
        tomlSuccess: !!toml?.success,
        tomlCount: (toml?.books || []).filter(b => b.title === ${JSON.stringify(TITLE)}).length,
        tomlIds: (toml?.books || []).filter(b => b.title === ${JSON.stringify(TITLE)}).map(b => String(b.id)),
      });
    })()`, true);
    const recovered = JSON.parse(recoveredRaw);
    assert(recovered.count === 1, `Yeniden açılışta kitap tekil değil: ${recoveredRaw}`);
    assert(recovered.id === healedBookId, `Kitap kimliği değişti: ${recoveredRaw}`);
    assert(recovered.dataBytes === pdf.length && !recovered.needsFile,
      `Kitap dosyası eksik/bozuk: ${recoveredRaw} (beklenen ${pdf.length})`);
    assert(recovered.tomlSuccess && recovered.tomlCount === 1 && recovered.tomlIds[0] === healedBookId,
      `TOML açılışta tekil olarak iyileşmedi: ${recoveredRaw}`);
    console.log('ok  Yeniden açılış: kitap meta verisi ve PDF baytları IndexedDB’de tekil ve sağlam');
    console.log('ok  TOML uzlaştırması: aynı kimlikle tek kayıt iyileşti, çift kayıt yok');

    // 4) Ayar/pencere/okuma hedefi: tamamlanmış disk yazımları gerçek SIGKILL
    // sonrası geçerli kalmalı; yarım yazım koruması birim testinde ayrıca kanıtlı.
    const settingsRaw = await second.evaluate(`(async () => {
      Storage.set('reading-goal', '37');
      const search = await window.electronAPI.setSearchLogSettings(false);
      return JSON.stringify({ search, goal: Storage.get('reading-goal', '') });
    })()`, true);
    const settingsState = JSON.parse(settingsRaw);
    assert(settingsState.search?.success && settingsState.goal === '37',
      `Çökme öncesi ayarlar yazılamadı: ${settingsRaw}`);
    // Browser CDP alanı renderer oturumunda yok; renderer resizeTo ana sürecin
    // resize olayını tetikler ve debounce sonrası window-state.json yazılır.
    await second.evaluate("window.resizeTo(1001, 733); true", false);
    let windowBeforeKill = null;
    for (let i = 0; i < 40; i++) {
      windowBeforeKill = await second.evaluate('window.electronAPI.getWindowState()', true);
      if (windowBeforeKill?.width === 1001 && windowBeforeKill?.height === 733) break;
      await sleep(250);
    }
    assert(windowBeforeKill?.width === 1001 && windowBeforeKill?.height === 733,
      `Pencere durumu diske yazılmadı: ${JSON.stringify(windowBeforeKill)}`);
    await sleep(1200); // localStorage commit'i için kısa süre
    await stopProcessGroup();
    const settingsPath = path.join(HOME, '.config', 'epubviewer-desktop', 'user', 'search-log-settings.json');
    const windowStatePath = path.join(HOME, '.config', 'epubviewer-desktop', 'user', 'window-state.json');
    const settingsAtKill = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    const windowAtKill = JSON.parse(fs.readFileSync(windowStatePath, 'utf8'));
    assert(settingsAtKill.enabled === false && windowAtKill.width === 1001 && windowAtKill.height === 733,
      'SIGKILL anında ayar/pencere JSON dosyaları geçersiz');
    console.log('ok  SIGKILL: arama ayarı ve pencere durumu diskte geçerli JSON olarak kaldı');

    const third = await launchAndConnect();
    const settingsRecoveredRaw = await third.evaluate(`(async () => {
      const search = await window.electronAPI.getSearchLogSettings();
      const windowState = await window.electronAPI.getWindowState();
      return JSON.stringify({ search, windowState, goal: Storage.get('reading-goal', '') });
    })()`, true);
    const settingsRecovered = JSON.parse(settingsRecoveredRaw);
    assert(settingsRecovered.search?.enabled === false,
      `SIGKILL sonrası arama ayarı kayboldu: ${settingsRecoveredRaw}`);
    assert(settingsRecovered.windowState?.width === 1001 && settingsRecovered.windowState?.height === 733,
      `SIGKILL sonrası pencere durumu kayboldu: ${settingsRecoveredRaw}`);
    // reading-goal yalnızca localStorage'da tutulur; SIGKILL için disk garantisi yok.
    // Test bunu kayıt altına alır ama yanlışlıkla "kalıcı" iddia etmez.
    console.log(`not  SIGKILL sonrası okuma hedefi localStorage'a bağlı: ${JSON.stringify(settingsRecovered.goal)}`);
    console.log('ok  SIGKILL sonrası ayarlar: arama tercihi ve pencere boyutu kalıcı');

    fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
    fs.writeFileSync(OUTPUT, JSON.stringify({
      version: PKG_VERSION,
      breakpointLine: breakpointLine + 1,
      bookId: healedBookId,
      tomlAtCrash: false,
      recoveredCount: recovered.count,
      recoveredDataBytes: recovered.dataBytes,
      healedTomlCount: recovered.tomlCount,
      settingsRecovered,
    }, null, 2) + '\n');
    console.log(`rapor: ${OUTPUT}`);
    await stopProcessGroup();
  } catch (error) {
    console.error('SIGKILL DAYANIKLILIK TESTİ BAŞARISIZ:', error.message);
    console.error(outputs.map((read) => read()).join('\n').slice(-6000));
    process.exitCode = 1;
  } finally {
    try { ws?.close(); } catch (e) {}
    await stopProcessGroup();
    fs.rmSync(HOME, { recursive: true, force: true });
    process.exit(process.exitCode || 0);
  }
})().catch((error) => { console.error(error); process.exit(1); });
