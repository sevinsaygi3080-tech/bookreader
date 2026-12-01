// Paketlenmiş AppImage'ı xvfb + CDP ile açıp gerçekten çalıştığını doğrular.
// Kullanım: node test/smoke-appimage.js [AppImage yolu]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { PDFDocument, StandardFonts } = require('pdf-lib');

const APP = path.resolve(process.argv[2] || 'dist/ePubViewer-4.0.0.AppImage');
const PORT = 9300 + Math.floor(Math.random() * 400);
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'bookreader-smoke-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

async function makePdf() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([600, 800]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('test first test second test third', { x: 40, y: 750, size: 18, font });
  page.drawText('BookReader smoke test page', { x: 40, y: 720, size: 14, font });
  const bytes = await doc.save();
  fs.writeFileSync(path.join(HOME, 'smoke.pdf'), bytes);
  return Buffer.from(bytes).toString('base64');
}

// EPUB erişilebilirlik kontrolü için küçük bir EPUB 3 fixture'ı oluşturur.
function makeEpub() {
  const dir = path.join(HOME, 'epub-src');
  fs.mkdirSync(path.join(dir, 'META-INF'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'OEBPS'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'mimetype'), 'application/epub+zip');
  fs.writeFileSync(path.join(dir, 'META-INF/container.xml'),
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
    + '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>'
    + '</rootfiles></container>');
  fs.writeFileSync(path.join(dir, 'OEBPS/content.opf'),
    '<?xml version="1.0" encoding="UTF-8"?>'
    + '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">'
    + '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
    + '<dc:identifier id="bookid">urn:uuid:a11y-test</dc:identifier>'
    + '<dc:title>Erisilebilirlik Testi</dc:title><dc:language>tr-TR</dc:language>'
    + '</metadata><manifest>'
    + '<item id="nav" href="chapter1.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
    + '</manifest><spine><itemref idref="nav"/></spine></package>');
  fs.writeFileSync(path.join(dir, 'OEBPS/chapter1.xhtml'),
    '<?xml version="1.0" encoding="utf-8"?>'
    + '<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="tr"><head><title>Bolum</title>'
    // Gerçek kitaplarda bulunan gömülü CSS ve stil özniteliği: CSP'nin stil
    // 'unsafe-inline' izninin neden korunduğunu bu fixture doğrular.
    + '<style>p { color: rgb(1, 2, 3); }</style></head>'
    + '<body><h1>Erisilebilirlik</h1><p style="font-weight: bold">Ornek metin.</p></body></html>');
  const out = path.join(HOME, 'a11y.epub');
  execFileSync('zip', ['-q', '-X', '-0', out, 'mimetype'], { cwd: dir });
  execFileSync('zip', ['-q', '-X', '-r', out, 'META-INF', 'OEBPS'], { cwd: dir });
  return fs.readFileSync(out).toString('base64');
}

async function waitForTarget() {
  for (let i = 0; i < 120; i++) {
    try {
      const targets = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json());
      const page = targets.find((t) => t.type === 'page' && t.url.includes('index.html'));
      if (page) return page;
    } catch (e) {}
    await sleep(500);
  }
  throw new Error('CDP hedefi bulunamadı (uygulama açılmadı?)');
}

(async () => {
  assert(fs.existsSync(APP), `AppImage bulunamadı: ${APP}`);
  const pdfBase64 = await makePdf();
  const epubBase64 = makeEpub();
  const child = spawn('xvfb-run', ['-a', APP, `--remote-debugging-port=${PORT}`], {
    env: { ...process.env, HOME, XDG_CONFIG_HOME: path.join(HOME, '.config') },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true, // tüm Electron süreç grubunu birlikte sonlandırabilmek için
  });
  let output = '';
  child.stdout.on('data', (d) => { output += d.toString(); });
  child.stderr.on('data', (d) => { output += d.toString(); });

  try {
    const target = await waitForTarget();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let id = 0;
    const pending = new Map();
    const cspErrors = [];
    const logEntries = [];
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
      if (m.method === 'Runtime.consoleAPICalled') {
        logEntries.push('console: ' + (m.params?.args || []).map(a => a.value || a.description).join(' '));
      }
      if (m.method === 'Log.entryAdded') {
        logEntries.push(`${m.params?.entry?.level}: ${m.params?.entry?.text}`);
        if (/content security policy|csp/i.test(m.params?.entry?.text || '')) {
          cspErrors.push(m.params.entry.text);
        }
      }
    };
    const send = (method, params = {}) => new Promise((resolve) => {
      const i = ++id;
      pending.set(i, resolve);
      ws.send(JSON.stringify({ id: i, method, params }));
    });
    await send('Log.enable');
    await send('Runtime.enable');
    const evaluate = async (expression, awaitPromise = false) => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
      if (r.result?.exceptionDetails) {
        throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
      }
      return r.result?.result?.value;
    };

    assert(target.url.startsWith('app://'), `Beklenmeyen sayfa şeması: ${target.url}`);
    console.log('ok  app:// üzerinden yüklendi');

    for (let i = 0; i < 60; i++) {
      if (await evaluate('!!window.bookReaderApp', false)) break;
      await sleep(250);
    }
    const ready = await evaluate(
      "window.bookReaderApp ? window.bookReaderApp.ready.then(() => 'ok').catch(e => 'hata: ' + e.message) : 'yok'", true);
    assert(ready === 'ok', `Uygulama başlatılamadı: ${ready}`);
    const globals = await evaluate(
      'JSON.stringify({Tesseract:typeof Tesseract,BookOcr:typeof BookOcr,app:typeof bookReaderApp})');
    assert(JSON.parse(globals).app === 'object', 'BookReaderApp başlatılmadı');
    const preloadApi = await evaluate("typeof window.electronAPI");
    assert(preloadApi === 'object', `Preload API yüklenmedi: ${preloadApi}`);
    assert(JSON.parse(globals).Tesseract === 'object', 'Tesseract yüklenmedi');
    console.log('ok  renderer global nesneleri');

    const aria = await evaluate(
      "JSON.stringify({tablist:!!document.querySelector('[role=tablist]'),"
      + "selected:[...document.querySelectorAll('[role=tab][aria-selected=true]')].length,"
      + "panels:document.querySelectorAll('[role=tabpanel]').length})");
    const ariaState = JSON.parse(aria);
    assert(ariaState.tablist && ariaState.selected === 1 && ariaState.panels >= 4,
      `ARIA sekmeleri eksik: ${aria}`);
    const tabBefore = await evaluate("document.querySelector('.tab-list .item.active')?.dataset.tab", false);
    await evaluate("document.querySelector('.tab-list').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))", false);
    const tabAfter = await evaluate("document.querySelector('.tab-list .item.active')?.dataset.tab", false);
    assert(tabAfter && tabAfter !== tabBefore, `'ArrowRight' sekmeyi değiştirmedi: ${tabBefore}`);
    console.log('ok  ARIA sekmeleri ve klavye gezinmesi');

    const assets = await evaluate(
      `Promise.all(['app://bundle/libs/ocr/worker.min.js',`
      + `'app://bundle/libs/ocr/tesseract-core-lstm.wasm.js',`
      + `'app://bundle/libs/ocr/lang/tur.traineddata.gz',`
      + `'app://bundle/libs/ocr/lang/eng.traineddata.gz']`
      + `.map(p => fetch(p).then(r => p.split('/').pop() + ':' + r.status)`
      + `.catch(e => p.split('/').pop() + ':ERR'))).then(a => a.join(' '))`, true);
    assert(!assets.includes(':ERR') && !assets.includes(':404'), `OCR varlıkları yüklenemedi: ${assets}`);
    console.log('ok  OCR varlıkları (app://):', assets);

    const ocrLangState = await evaluate(`(async () => {
      const select = document.getElementById('ocr-language-select');
      if (!select) return 'select yok';
      select.value = 'eng';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 150));
      return JSON.stringify({
        lang: window.bookReaderApp.getOcrLanguage?.(),
        stored: localStorage.getItem('ocrLanguage'),
        select: select.value,
        cacheId: window.SharedOcrLanguages?.cacheBookId('kitap', 'eng'),
      });
    })()`, true);
    const ocrLang = JSON.parse(ocrLangState);
    assert(ocrLang.lang === 'eng' && ocrLang.stored === 'eng' && ocrLang.select === 'eng',
      `OCR dili değişmedi: ${ocrLangState}`);
    assert(ocrLang.cacheId === 'kitap@eng', `OCR önbellek anahtarı hatalı: ${ocrLangState}`);
    console.log('ok  OCR dili seçimi: İngilizce varlığı ve önbellek ayrımı');

    for (let i = 0; i < 40; i++) {
      if (await evaluate('!!window.bookReaderApp', false)) break;
      await sleep(250);
    }
    const opened = await evaluate(`(async () => {
      try {
        const bin = atob('${pdfBase64}');
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        await window.bookReaderApp.loadBookFromBuffer(arr.buffer, 'smoke.pdf', 'pdf');
        return 'ok';
      } catch (e) { return 'hata: ' + (e && (e.stack || e.message)); }
    })()`, true);
    assert(opened === 'ok', `PDF açılamadı: ${opened}`);

    let rendered = false;
    for (let i = 0; i < 40; i++) {
      rendered = await evaluate(
        "!!document.querySelector('#pdf-container .pdf-page-container canvas')", false);
      if (rendered) break;
      await sleep(250);
    }
    assert(rendered, 'PDF ilk sayfası render edilmedi');
    console.log('ok  örnek PDF açıldı ve ilk sayfa render edildi');

    const infoState = await evaluate(`(async () => {
      document.querySelector('.tab-list .item[data-tab="info"]')?.click();
      await new Promise(r => setTimeout(r, 200));
      const labels = [...document.querySelectorAll('.sidebar .info .info-details dt')]
        .map(el => el.textContent);
      const values = [...document.querySelectorAll('.sidebar .info .info-details dd')]
        .map(el => el.textContent);
      return JSON.stringify({ labels, values });
    })()`, true);
    const info = JSON.parse(infoState);
    assert(['Konu', 'Anahtar kelimeler', 'Oluşturma tarihi', 'Üretici']
      .every(label => info.labels.includes(label)), `Bilgi alanları eksik: ${infoState}`);
    assert(info.values.includes('—'), `Eksik alanlar "—" gösterilmedi: ${infoState}`);
    console.log('ok  PDF Bilgi sekmesi alanları');

    const searchState = await evaluate(`(async () => {
      const box = document.querySelector('.sidebar .search-box');
      if (!box) return 'search box yok';
      document.querySelector('.tab-list .item[data-tab="search"]')?.click();
      box.value = 'test';
      box.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true}));
      for (let i = 0; i < 40; i++) {
        if (document.querySelectorAll('.sidebar .search-results .pdf-toolbar__result-item').length > 0) break;
        await new Promise(r => setTimeout(r, 250));
      }
      const items = document.querySelectorAll('.sidebar .search-results .pdf-toolbar__result-item').length;
      const highlights = document.querySelectorAll('.pdf-page-container[data-page="1"] .search-highlight').length;
      const counter = document.querySelector('.sidebar .search-counter')?.textContent || '';
      document.querySelector('[data-search-nav="next"]')?.click();
      await new Promise(r => setTimeout(r, 400));
      const counter2 = document.querySelector('.sidebar .search-counter')?.textContent || '';
      document.querySelector('[data-search-nav="clear"]')?.click();
      await new Promise(r => setTimeout(r, 200));
      const cleared = document.querySelectorAll('.sidebar .search-results .pdf-toolbar__result-item').length;
      return JSON.stringify({items, highlights, counter, counter2, cleared});
    })()`, true);
    const s = JSON.parse(searchState);
    assert(s.items >= 2, `arama sonuçları eksik: ${searchState}`);
    assert(s.highlights >= 2, `sayfa vurguları eksik: ${searchState}`);
    assert(s.counter === '1/4', `sayaç hatalı: ${s.counter}`);
    assert(s.counter2 === '2/4', `gezinme hatalı: ${s.counter2}`);
    assert(s.cleared === 0, `temizleme çalışmadı: ${s.cleared}`);
    console.log('ok  PDF araması: sonuçlar, vurgular, gezinme ve temizleme');

    const annotationState = await evaluate(`(async () => {
      const viewer = window.bookReaderApp.getPdfViewer();
      document.querySelector('.color-chip[data-color="green"]')?.click();
      const labelInput = document.getElementById('highlight-label-input');
      if (labelInput) labelInput.value = 'kanit';
      const span = [...document.querySelectorAll('.pdf-page-container[data-page="1"] .textLayer span')]
        .find(s => (s.textContent || '').trim().length > 3);
      if (!span) return 'metin katmanı yok';
      const range = document.createRange();
      range.selectNodeContents(span);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      viewer.highlightSelection();
      const highlights = viewer.getHighlights();
      let captured = null;
      await viewer.exportAnnotatedPdf({
        save: async (data, options) => { captured = options; return { success: true }; }
      });
      return JSON.stringify({
        highlights: highlights.length,
        annotations: captured?.annotations?.length || 0,
        rects: captured?.annotations?.[0]?.rects?.length || 0,
        summary: captured?.summary?.length || 0,
        color: highlights[0]?.color || '',
        rectColor: captured?.annotations?.[0]?.rects?.[0]?.color || '',
        label: captured?.summary?.[0]?.label || '',
        summaryColor: captured?.summary?.[0]?.color || '',
        status: document.querySelector('.notes-status')?.textContent || '',
      });
    })()`, true);
    const ann = JSON.parse(annotationState);
    assert(ann.highlights >= 1, `vurgu oluşmadı: ${annotationState}`);
    assert(ann.annotations >= 1, `PDF koordinatı üretilmedi: ${annotationState}`);
    assert(ann.rects >= 1, `vurgu dikdörtgeni yok: ${annotationState}`);
    assert(ann.summary >= 1, `özet yok: ${annotationState}`);
    assert(ann.color === 'green', `vurgu rengi kaydedilmedi: ${annotationState}`);
    assert(ann.rectColor === 'green', `dikdörtgen rengi yok: ${annotationState}`);
    assert(ann.label === 'kanit' && ann.summaryColor === 'green', `etiket/renk özeti yok: ${annotationState}`);
    assert(ann.status === 'PDF kaydedildi', `durum hatalı: ${annotationState}`);
    console.log('ok  vurgular PDF koordinatlarına çevrildi');

    const ttsState = await evaluate(`(async () => {
      const spoken = [];
      const fakeVoice = { name: 'Test TR', lang: 'tr-TR', default: true };
      const fakeSynth = {
        speak: ( utterance ) => spoken.push(utterance.text),
        cancel() {}, pause() {}, resume() {},
        getVoices: () => [fakeVoice], speaking: false, paused: false,
      };
      Object.defineProperty(window, 'speechSynthesis', { value: fakeSynth, configurable: true });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        value: class { constructor(text) { this.text = text; } }, configurable: true,
      });
      document.getElementById('tts-play')?.click();
      await new Promise(r => setTimeout(r, 300));
      return JSON.stringify({
        count: spoken.length,
        first: spoken[0] || '',
        status: document.querySelector('.tts-status')?.textContent || '',
        pressed: document.getElementById('tts-play')?.getAttribute('aria-pressed'),
        stopEnabled: !document.getElementById('tts-stop')?.disabled,
      });
    })()`, true);
    const tts = JSON.parse(ttsState);
    assert(tts.count >= 1, `TTS konuşma başlatılamadı: ${ttsState}`);
    assert(tts.first.includes('test'), `TTS metni beklenmedik: ${ttsState}`);
    assert(tts.status === 'Okunuyor' && tts.pressed === 'true' && tts.stopEnabled,
      `TTS durumu hatalı: ${ttsState}`);
    console.log('ok  sesli okuma: sayfa metni utterance oluşturdu');

    const fixtureNames = ['scanned-clean', 'scanned-skew', 'scanned-two-column'];
    const accuracy = [];
    for (const name of fixtureNames) {
      const pdf = fs.readFileSync(path.join(__dirname, 'fixtures', `${name}.pdf`)).toString('base64');
      const raw = await evaluate(`(async () => {
        try {
          window.bookReaderApp.setOcrLanguage?.('tur');
          const bin = atob('${pdf}');
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          await window.bookReaderApp.loadBookFromBuffer(arr.buffer, '${name}.pdf', 'pdf');
          for (let i = 0; i < 80; i++) {
            if (document.querySelector('#pdf-container .pdf-page-container canvas')) break;
            await new Promise(r => setTimeout(r, 250));
          }
          await window.bookReaderApp.getPdfViewer().recognizePage(1);
          for (let i = 0; i < 240; i++) {
            if (document.querySelectorAll('.ocr-word').length > 0) break;
            await new Promise(r => setTimeout(r, 250));
          }
          const words = [...document.querySelectorAll('.ocr-word')]
            .map(el => (el.textContent || '').trim()).filter(Boolean);
          return JSON.stringify({ words });
        } catch (e) { return JSON.stringify({ error: e && (e.stack || e.message) }); }
      })()`, true);
      const ocr = JSON.parse(raw);
      assert(!ocr.error, `${name} OCR hatası: ${raw}`);
      const normalize = (value) => value.toLocaleLowerCase('tr')
        .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      const expected = fs.readFileSync(path.join(__dirname, 'fixtures', `${name}.txt`), 'utf8');
      const expectedWords = normalize(expected).split(/\s+/).filter(Boolean);
      const found = new Set(ocr.words.map(normalize));
      const matched = expectedWords.filter(word => found.has(word)).length;
      const ratio = matched / expectedWords.length;
      assert(ratio >= 0.85, `${name} OCR doğruluğu düşük: ${Math.round(ratio * 100)}% (${raw})`);
      accuracy.push(`${name}: ${Math.round(ratio * 100)}%`);
    }
    console.log('ok  taranmış PDF OCR doğruluğu:', accuracy.join(', '));

    // Son fixture taranmış bir sayfa: metin katmanı yok, TTS OCR metnini okumalı.
    const scannedTtsState = await evaluate(`(async () => {
      const spoken = [];
      Object.defineProperty(window, 'speechSynthesis', {
        value: {
          speak: (u) => spoken.push(u.text), cancel() {}, pause() {}, resume() {},
          getVoices: () => [{ name: 'Test TR', lang: 'tr-TR', default: true }],
          speaking: false, paused: false,
        },
        configurable: true,
      });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        value: class { constructor(text) { this.text = text; } }, configurable: true,
      });
      document.getElementById('tts-play')?.click();
      await new Promise(r => setTimeout(r, 300));
      const play = document.getElementById('tts-play');
      return JSON.stringify({
        joined: spoken.join(' '),
        count: spoken.length,
        status: document.querySelector('.tts-status')?.textContent || '',
        pressed: play?.getAttribute('aria-pressed') || '',
        selection: (window.getSelection()?.toString() || '').slice(0, 40),
        pageText: (await window.bookReaderApp.getPdfViewer().getCurrentPageText()).slice(0, 80),
      });
    })()`, true);
    const scannedTts = JSON.parse(scannedTtsState);
    assert(scannedTts.count > 0 && /s[üu]tun/i.test(scannedTts.joined),
      `TTS taranmış sayfa metnini okumadı: ${scannedTtsState}`);
    console.log('ok  sesli okuma: taranmış sayfada OCR metni kullanıldı');

    const backupState = await evaluate(`(async () => {
      const backup = SharedBackup.createBackup({
        books: [{
          id: 'smoke-restore', title: 'Geri Yuklenen Kitap', author: 'Test', format: 'pdf',
          total_pages: 3, last_page: 1, last_cfi: '',
          added_at: new Date().toISOString(), last_read_at: '',
        }],
        highlights: { 'smoke-restore': [{ page: 1, text: 'ornek', groupId: 'g-restore' }] },
        ocrTexts: {},
      });
      const input = document.getElementById('backup-file-input');
      if (!input) return 'input yok';
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([JSON.stringify(backup)], 'backup.json', { type: 'application/json' }));
      input.files = dataTransfer.files;
      Object.defineProperty(window, 'confirm', { value: () => true, configurable: true });
      input.dispatchEvent(new Event('change', { bubbles: true }));
      for (let i = 0; i < 60; i++) {
        const books = await window.bookReaderApp.getLibrary().getAllBooks();
        if (books.some(b => b.id === 'smoke-restore')) break;
        await new Promise(r => setTimeout(r, 100));
      }
      const books = await window.bookReaderApp.getLibrary().getAllBooks();
      const found = books.find(b => b.id === 'smoke-restore');
      const cards = [...document.querySelectorAll('.book-card')]
        .filter(card => card.dataset.id === 'smoke-restore').length;
      return JSON.stringify({
        hasMeta: !!found,
        needsFile: !!found?.needsFile,
        cards,
        status: document.getElementById('backup-status')?.textContent || '',
      });
    })()`, true);
    const backup = JSON.parse(backupState);
    assert(backup.hasMeta && backup.cards >= 1, `kitap listeye eklenmedi: ${backupState}`);
    assert(backup.needsFile, `eksik dosya bayrağı yok: ${backupState}`);
    assert(backup.status.includes('kitap dosyası yedekte yok'), `sınırlama bildirilmedi: ${backupState}`);
    console.log('ok  yedek içe aktarma: kitap listeye eklendi, dosya sınırı bildirildi');

    const badBackupState = await evaluate(`(async () => {
      const bad = SharedBackup.createBackup({ books: [{ id: 'dup' }, { id: 'dup' }] });
      const input = document.getElementById('backup-file-input');
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([JSON.stringify(bad)], 'bad.json', { type: 'application/json' }));
      input.files = dataTransfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      for (let i = 0; i < 40; i++) {
        const text = document.getElementById('backup-status')?.textContent || '';
        if (text.includes('yinelenen')) break;
        await new Promise(r => setTimeout(r, 100));
      }
      const books = await window.bookReaderApp.getLibrary().getAllBooks();
      return JSON.stringify({
        status: document.getElementById('backup-status')?.textContent || '',
        hasDup: books.some(b => b.id === 'dup'),
      });
    })()`, true);
    const badBackup = JSON.parse(badBackupState);
    assert(badBackup.status.includes('yinelenen') && !badBackup.hasDup,
      `bozuk yedek kısmi yazdı: ${badBackupState}`);
    console.log('ok  bozuk yedek: yazmaya başlamadan reddedildi');
    const epubOpened = await evaluate(`(async () => {
      try {
        const bin = atob('${epubBase64}');
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        await window.bookReaderApp.loadBookFromBuffer(arr.buffer, 'a11y.epub', 'epub');
        return 'ok';
      } catch (e) { return 'hata: ' + (e && (e.stack || e.message)); }
    })()`, true);
    assert(epubOpened === 'ok', `EPUB açılamadı: ${epubOpened}`);
    let iframeReady = false;
    for (let i = 0; i < 120; i++) {
      iframeReady = await evaluate('!!document.querySelector("#epub-container iframe")', false);
      if (iframeReady) break;
      await sleep(250);
    }
    if (!iframeReady) {
      const debug = await evaluate(`JSON.stringify({
        html: document.querySelector('#epub-container')?.innerHTML?.slice(0, 600),
        error: document.querySelector('.error:not(.hidden)')?.textContent?.slice(0, 600),
        epubInstance: typeof window.EpubViewer
      })`, false);
      console.error('EPUB DEBUG:', debug);
      console.error('LOG:', logEntries.slice(-20).join(' | '));
    }
    assert(iframeReady, 'EPUB iframe’i oluşmadı');

    const a11yState = await evaluate(`(async () => {
      let iframe = document.querySelector('#epub-container iframe');
      for (let i = 0; i < 20 && iframe; i++) {
        document.getElementById('skip-to-content')?.click();
        if (document.activeElement === iframe) break;
        await new Promise(r => setTimeout(r, 250));
        iframe = document.querySelector('#epub-container iframe');
      }
      const focusedIframe = document.activeElement === iframe;
      iframe?.contentDocument?.body?.dispatchEvent(
        new KeyboardEvent('keyup', { key: 'Escape', bubbles: true }));
      await new Promise(r => setTimeout(r, 150));
      return JSON.stringify({
        title: iframe.getAttribute('title') || '',
        lang: iframe.getAttribute('lang') || '',
        dir: iframe.getAttribute('dir') || '',
        docLang: iframe.contentDocument?.documentElement?.getAttribute('lang') || '',
        paragraphColor: (() => {
          const p = iframe.contentDocument?.querySelector('p');
          return p ? iframe.contentWindow.getComputedStyle(p).color : '';
        })(),
        paragraphWeight: (() => {
          const p = iframe.contentDocument?.querySelector('p');
          return p ? iframe.contentWindow.getComputedStyle(p).fontWeight : '';
        })(),
        focusedIframe,
        afterEscape: document.activeElement?.id || '',
        tocRoles: [...document.querySelectorAll('.toc-list .item')].map(el => el.getAttribute('role')),
        live: document.getElementById('reader-loc')?.getAttribute('aria-live') || '',
      });
    })()`, true);
    const a11y = JSON.parse(a11yState);
    assert(a11y.title.startsWith('EPUB içeriği:'), `iframe başlığı yok: ${a11yState}`);
    assert(a11y.lang === 'tr-TR' && a11y.docLang === 'tr-TR', `iframe dili hatalı: ${a11yState}`);
    assert(a11y.dir === 'ltr', `iframe yönü hatalı: ${a11yState}`);
    assert(a11y.focusedIframe === true, `odak iframe'e geçmedi: ${a11yState}`);
    assert(a11y.afterEscape === 'skip-to-content', `Escape odağı geri almadı: ${a11yState}`);
    assert(a11y.tocRoles.length === 0 || a11y.tocRoles.every(r => r === 'button'),
      `İçindekiler rolleri hatalı: ${a11yState}`);
    assert(a11y.live === 'polite', `konum canlı bölge değil: ${a11yState}`);
    assert(a11y.paragraphColor === 'rgb(1, 2, 3)' && a11y.paragraphWeight === '700',
      `EPUB gömülü CSS / stil özniteliği uygulanmadı: ${a11yState}`);
    console.log('ok  EPUB erişilebilirliği: iframe ad/dil, odak ve ARIA');
    console.log('ok  EPUB gömülü CSS ve stil özniteliği CSP ile çalışıyor');


    assert(cspErrors.length === 0, `CSP ihlali: ${cspErrors.join(' | ')}`);
    console.log('ok  CSP ihlali yok');
    console.log('\nAPPIMAGE DUMAN TESTİ GEÇTİ');
    ws.close();
  } catch (err) {
    console.error('DUMAN TESTİ BAŞARISIZ:', err.message);
    console.error(output.slice(-2000));
    process.exitCode = 1;
  } finally {
    try { process.kill(-child.pid, 'SIGKILL'); } catch (e) { try { child.kill('SIGKILL'); } catch (_) {} }
    fs.rmSync(HOME, { recursive: true, force: true });
    process.exit(process.exitCode || 0);
  }
})().catch((err) => { console.error(err); process.exit(1); });
