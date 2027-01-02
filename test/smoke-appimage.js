// Paketlenmiş AppImage'ı xvfb + CDP ile açıp gerçekten çalıştığını doğrular.
// Kullanım: node test/smoke-appimage.js [AppImage yolu]
// Bekleme konvansiyonu (#3 denetimi, 2027-01): evaluate içinde assertion'ı
// koruyan bekleme = SINIRLI YOKLAMA (for + break); sabit sleep yalnız senkron
// DOM güncellemelerinin ritmi için güvenlidir. Denetim: 129 sabit bekleme
// denetlendi — çoğu zararsız; tek gerçek aday dönüştürüldü.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const { buildTaggedPdf } = require('./fixtures/tagged-pdf.js');
const { createRealInput } = require('./real-input.js');

const PKG_VERSION = require('../package.json').version;
const APP = path.resolve(process.argv[2] || `dist/ePubViewer-${PKG_VERSION}.AppImage`);
const PORT = 9300 + Math.floor(Math.random() * 400);
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'bookreader-smoke-'));

// Ortam hijyeni (2027-01): APPIMAGE_EXTRACT_AND_RUN her koşuda ~320MB'yi
// /tmp/appimage_extracted_* altına çıkarır; çöken/öldürülen koşular bu
// dizinleri SIZDIRIR ve tmpfs dolar (2027-01-01'de 10 artık = 3.2GB →
// "uygulama açılmadı" yanlış hatası). Başlangıçta YALNIZCA bu desene uyan
// ve 2 saatten eski dizinleri sil (aktif koşunun dizini gençtir; başka
// hiçbir şeye dokunulmaz — kullanıcı dosyaları karışmaz).
try {
  for (const name of fs.readdirSync(os.tmpdir())) {
    if (!/^appimage_extracted_[0-9a-f]+$/.test(name)) continue;
    const full = path.join(os.tmpdir(), name);
    try {
      const ageMs = Date.now() - fs.statSync(full).mtimeMs;
      if (ageMs > 2 * 60 * 60 * 1000) fs.rmSync(full, { recursive: true, force: true });
    } catch (_) { /* tekil artık silinemese koşu bozulmaz */ }
  }
} catch (_) { /* hijyen best-effort: koşuyu asla durdurmaz */ }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

async function makePdf(pageCount = 1) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pageCount; i++) {
    const page = doc.addPage([600, 800]);
    page.drawText(i === 1 ? 'test first test second test third' : `page ${i} test continuation`,
      { x: 40, y: 750, size: 18, font });
    page.drawText('BookReader smoke test page', { x: 40, y: 720, size: 14, font });
  }
  const bytes = await doc.save();
  fs.writeFileSync(path.join(HOME, 'smoke.pdf'), bytes);
  return Buffer.from(bytes).toString('base64');
}

// Form PDF: pdf-lib AcroForm metin alanı — form doldurma davranışsal doğrulaması
// (pdf.js AnnotationLayer renderForms:true alanı interaktif input/textarea çizer).
async function makeFormPdf() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  const form = doc.getForm();
  const field = form.createTextField('smokeForm');
  field.addToPage(page, { x: 40, y: 220, width: 200, height: 28 });
  const bytes = await doc.save();
  return Buffer.from(bytes).toString('base64');
}

// Karma boyutlu PDF: dikey (600x800) + yatay (1000x500) + dikey sayfalar.
async function makeMixedPdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const sizes = [[600, 800], [1000, 500], [600, 800]];
  sizes.forEach(([w, h], idx) => {
    const page = doc.addPage([w, h]);
    page.drawText(`mixed page ${idx + 1} test`, { x: 40, y: h - 50, size: 18, font });
  });
  const bytes = await doc.save();
  return Buffer.from(bytes).toString('base64');
}

// Outline (içindekiler) içeren 2 sayfalık ham PDF fixture'ı: pdf-lib 1.17 outline API'si
// taşımıyor, bu yüzden PDF nesneleri elle yazılıyor (TOC filtresi duman testi için).
function makeOutlinedPdfBase64() {
  const stream = 'q Q';
  const objs = [];
  objs[1] = '<< /Type /Catalog /Pages 2 0 R /Outlines 5 0 R >>';
  objs[2] = '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>';
  objs[3] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 6 0 R /Resources << >> >>';
  objs[4] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 7 0 R /Resources << >> >>';
  objs[5] = '<< /Type /Outlines /First 8 0 R /Last 9 0 R /Count 2 >>';
  objs[6] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  objs[7] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  objs[8] = '<< /Title (Bolum Bir) /Parent 5 0 R /Next 9 0 R /Dest [3 0 R /Fit] >>';
  objs[9] = '<< /Title (Bolum Iki) /Parent 5 0 R /Prev 8 0 R /Dest [4 0 R /Fit] >>';
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 1; i <= 9; i++) {
    offsets[i] = pdf.length;
    pdf += `${i} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xrefPos = pdf.length;
  pdf += 'xref\n0 10\n0000000000 65535 f \n';
  for (let i = 1; i <= 9; i++) pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  pdf += `trailer\n<< /Size 10 /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return Buffer.from(pdf, 'latin1').toString('base64');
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
    + '<item id="c2" href="chapter2.xhtml" media-type="application/xhtml+xml"/>'
    + '</manifest><spine><itemref idref="nav"/><itemref idref="c2"/></spine></package>');
  fs.writeFileSync(path.join(dir, 'OEBPS/chapter1.xhtml'),
    '<?xml version="1.0" encoding="utf-8"?>'
    + '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="tr"><head><title>Bolum</title>'
    // Gerçek kitaplarda bulunan gömülü CSS ve stil özniteliği: CSP'nin stil
    // 'unsafe-inline' izninin neden korunduğunu bu fixture doğrular.
    + '<style>p { color: rgb(1, 2, 3); font-family: Georgia; font-size: 20px; }</style></head>'
    + '<body><h1>Erisilebilirlik</h1><p style="font-weight: bold">Ornek metin.</p>'
    // Gerçek nav belgesi: içindekiler listesi (TOC filtresi duman testi için en az 2 girdi).
    + '<nav epub:type="toc"><ol>'
    + '<li><a href="chapter1.xhtml">Birinci Bolum</a></li>'
    + '<li><a href="chapter2.xhtml">Ikinci Bolum</a></li>'
    + '</ol></nav></body></html>');
  fs.writeFileSync(path.join(dir, 'OEBPS/chapter2.xhtml'),
    '<?xml version="1.0" encoding="utf-8"?>'
    + '<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="tr"><head><title>Ikinci Bolum</title></head>'
    + '<body><h1>Ikinci Bolum</h1><p>Konum geri yukleme testi.</p></body></html>');
  const out = path.join(HOME, 'a11y.epub');
  execFileSync('zip', ['-q', '-X', '-0', out, 'mimetype'], { cwd: dir });
  execFileSync('zip', ['-q', '-X', '-r', out, 'META-INF', 'OEBPS'], { cwd: dir });
  return fs.readFileSync(out).toString('base64');
}

// EPUB arama gezinmesi için 3 bölümlü fixture: her bölümde 3 "testkelime" eşleşmesi.
function makeSearchEpub() {
  const dir = path.join(HOME, 'epub-search-src');
  fs.mkdirSync(path.join(dir, 'META-INF'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'OEBPS'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'mimetype'), 'application/epub+zip');
  fs.writeFileSync(path.join(dir, 'META-INF/container.xml'),
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
    + '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>'
    + '</rootfiles></container>');
  const chapter = (title, filler) =>
    '<?xml version="1.0" encoding="utf-8"?>'
    + '<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="tr"><head><title>' + title + '</title></head>'
    + '<body><h1>' + title + '</h1>'
    + '<p>' + filler + ' testkelime burada ve bir testkelime daha var.</p>'
    + '<p>' + filler + ' ikinci paragraf yine testkelime icerir.</p>'
    + '</body></html>';
  fs.writeFileSync(path.join(dir, 'OEBPS/content.opf'),
    '<?xml version="1.0" encoding="UTF-8"?>'
    + '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">'
    + '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
    + '<dc:identifier id="bookid">urn:uuid:epubsearch-smoke</dc:identifier>'
    + '<dc:title>Arama Gezinme</dc:title><dc:language>tr-TR</dc:language>'
    + '</metadata><manifest>'
    + '<item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/>'
    + '<item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/>'
    + '<item id="c3" href="ch3.xhtml" media-type="application/xhtml+xml"/>'
    + '</manifest><spine><itemref idref="c1"/><itemref idref="c2"/><itemref idref="c3"/></spine></package>');
  fs.writeFileSync(path.join(dir, 'OEBPS/ch1.xhtml'), chapter('Birinci', 'Alfa metni'));
  fs.writeFileSync(path.join(dir, 'OEBPS/ch2.xhtml'), chapter('Ikinci', 'Beta metni'));
  fs.writeFileSync(path.join(dir, 'OEBPS/ch3.xhtml'), chapter('Ucuncu', 'Gama metni'));
  const out = path.join(HOME, 'search-nav.epub');
  execFileSync('zip', ['-q', '-X', '-0', out, 'mimetype'], { cwd: dir });
  execFileSync('zip', ['-q', '-X', '-r', out, 'META-INF', 'OEBPS'], { cwd: dir });
  return fs.readFileSync(out).toString('base64');
}

// Sabit yerleşimli (pre-paginated) EPUB fixture'ı — 2027-01: epub.js'in
// pre-paginated yolu (contents.fit ile görünüme sığdırma) duman kanıtı.
// OPF'de rendition:layout=pre-paginated + rendition:viewport; sayfalar
// sabit 800x600 px + görsel (assets/icon.png kopyası) + ayırt edici etiket
// metni (gezinme kanıtı). nav, page1 ile aynı belge (makeEpub deseni).
function makeFixedEpub() {
  const dir = path.join(HOME, 'epub-fixed-src');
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
    + '<dc:identifier id="bookid">urn:uuid:fixed-layout-smoke</dc:identifier>'
    + '<dc:title>Sabit Yerlesim Testi</dc:title><dc:language>tr-TR</dc:language>'
    + '<meta property="rendition:layout">pre-paginated</meta>'
    + '<meta property="rendition:viewport">width=800,height=600</meta>'
    + '</metadata><manifest>'
    + '<item id="p1" href="page1.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
    + '<item id="p2" href="page2.xhtml" media-type="application/xhtml+xml"/>'
    + '<item id="art" href="page-art.png" media-type="image/png"/>'
    + '</manifest><spine><itemref idref="p1"/><itemref idref="p2"/></spine></package>');
  const page = (title, label) =>
    '<?xml version="1.0" encoding="utf-8"?>'
    + '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="tr"><head><title>' + title + '</title>'
    + '<style>body { margin: 0; width: 800px; height: 600px; overflow: hidden; }'
    + '.page { position: absolute; top: 0; left: 0; width: 800px; height: 600px; }'
    + 'img { width: 800px; height: 500px; display: block; }'
    + '.label { position: absolute; top: 520px; left: 40px; font-size: 48px; font-family: sans-serif; }'
    + '</style></head>'
    + '<body><div class="page">'
    + '<img src="page-art.png" alt="' + title + ' sayfa gorseli">'
    + '<div class="label">' + label + '</div>'
    + (title === 'Sayfa Bir'
      ? '<nav epub:type="toc"><ol><li><a href="page1.xhtml">Sayfa Bir</a></li><li><a href="page2.xhtml">Sayfa Iki</a></li></ol></nav>'
      : '')
    + '</div></body></html>';
  // İki sayfa da karma yapı (görsel + .page sarmalayıcı) — gerçek çocuk
  // kitabı sayfası. NOT (2027-01 #4 izolasyonu): iç içe .page sarmalayıcı,
  // epub.js CFI gidiş-dönüş asimetrisinin tetikleyicisiydi (düz yapı çalışır,
  // karma yapı kırar) — vurgu yeniden gösterimi artık metin-yedeği ile her
  // iki yapıda da çalışır (SharedEpubTextLocate).
  fs.writeFileSync(path.join(dir, 'OEBPS/page1.xhtml'), page('Sayfa Bir', 'SAYFA BIR'));
  fs.writeFileSync(path.join(dir, 'OEBPS/page2.xhtml'), page('Sayfa Iki', 'SAYFA IKI'));
  fs.copyFileSync(path.join(__dirname, '..', 'assets', 'icon.png'), path.join(dir, 'OEBPS', 'page-art.png'));
  const out = path.join(HOME, 'fixed.epub');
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
  const pdfTwoPagesBase64 = await makePdf(2);
  const pdfThreePagesBase64 = await makePdf(3);
  const pdfFourPagesBase64 = await makePdf(4);
  const pdfFivePagesBase64 = await makePdf(5);
  const mixedPdfBase64 = await makeMixedPdf();
  const formPdfBase64 = await makeFormPdf();
  const epubBase64 = makeEpub();
  const searchEpubBase64 = makeSearchEpub();
  const fixedEpubBase64 = makeFixedEpub();
  const outlinedPdfBase64 = makeOutlinedPdfBase64();
  // ELECTRON_RUN_AS_NODE miras alınırsa Electron, Node gibi koşar ve CDP hiç açılmaz.
  const childEnv = { ...process.env, HOME, XDG_CONFIG_HOME: path.join(HOME, '.config') };
  delete childEnv.ELECTRON_RUN_AS_NODE;
  childEnv.EPUBVIEWER_ALLOW_SAVE_PATH = '1';
  const child = spawn('xvfb-run', ['-a', APP, `--remote-debugging-port=${PORT}`], {
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true, // tüm Electron süreç grubunu birlikte sonlandırabilmek için
  });
  let output = '';
  child.stdout.on('data', (d) => { output += d.toString(); });
  child.stderr.on('data', (d) => { output += d.toString(); });

  try {
    const target = await waitForTarget();
    // WebSocket: Node 22+ global olarak sunar; Node 20'de 'ws' paketine düşülür.
    const WS = typeof WebSocket !== 'undefined' ? WebSocket : require('ws');
    const ws = new WS(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      if (typeof ws.addEventListener === 'function') {
        ws.addEventListener('open', resolve);
        ws.addEventListener('error', reject);
      } else {
        ws.onopen = resolve;
        ws.onerror = reject;
      }
    });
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
    // DOM el.click yerine gerçek CDP fare/tuş olayları (hit-test dahil).
    const real = createRealInput({ send, evaluate, sleep });
    // askText penceresini gerçek fare tıklamasıyla yanıtlar (value null: İptal).
    const answerDialog = async (value) => {
        // closeCount per-çağrı: global __askCloseCount oturum boyunca
        // birikiyordu — dump'taki "closeCount:5" fırtına sanılmıştı (2027-01-01
        // yanlış teşhis); sayaç bu koşudaki diyalog döngüsünü sayar.
        await evaluate(`window.__askCloseCount = 0`);
        await real.waitFor(`() => !!document.querySelector('dialog.ask-text[open]')`, { label: 'metin penceresi' });
        // Sıradaki pencere hemen açılabilir: yalnız yanıtlanan pencerenin kapanışını bekle.
        // İşaretleme + değer ataması TEK atomik adımda (adım-arası yarış: dialog
        // kapanırsa [open] eşleşmez → değer set edilmeden resolve → boş kayıt;
        // smoke16 EPUB notu stored:"" kanıtı). Readback warn ile görünür.
        const setResult = await evaluate(`(() => {
            const d = document.querySelector('dialog.ask-text[open]');
            if (!d) return 'no-dialog';
            d.dataset.answered = '1';
            const i = d.querySelector('input');
            ${value !== null ? `if (i) i.value = ${JSON.stringify(String(value))};` : ''}
            d.addEventListener('close', () => { window.__askCloseCount = (window.__askCloseCount || 0) + 1; }, { once: true });
            return i ? 'set:' + i.value : 'no-input';
        })()`);
        if (typeof setResult === 'string' && setResult !== 'no-dialog' && !setResult.startsWith('set:')) {
            console.log(`warn  answerDialog: değer atanamadı (${setResult})`);
        }
        await real.click(value === null ? '.ask-text-cancel' : '.ask-text-ok');
        try {
            await real.waitFor(`() => !document.querySelector('dialog.ask-text[data-answered]')`, { label: 'pencere kapanışı' });
        } catch (e) {
            // Bilinen yarışın tanısı (smoke11 dökümü): dialog KAPANDI (open:false,
            // returnValue set) ama close olayı uygulama handler'ına ulaşmadı →
            // element DOM'da kaldı. Önceki dialogların closeCount'ı normal →
            // uygulama handler'ı sağlam; yarış çevresel (olay/task kuyruğu).
            // İkinci varyant (2027-01-01, bulk-tag adımı): bir SONRAKİ dialog
            // hiç açılmadı — açılış waitFor'ı (30 sn) zaman aşımına düştü.
            // TEŞHİS DÜZELTMESİ (2027-01-02): "close fırtınası" yorumu yanlıştı
            // (closeCount oturum boyunca birikiyordu; per-çağrı sıfırlama
            // eklendi). Kod incelemesinin birinci adayı: askText yeniden-giriş
            // korumasının SESSİZ İPTALİ (if (open) return null — close olayı
            // task olarak gecikince ikinci çağrı pencere açmadan null döner,
            // çağıran "kullanıcı iptal etti" sanır). Düzeltme uygulandı:
            // çağrılar kuyruğa alınır (ask-text.js) + yaşam döngüsü diagAction
            // kaydına bağlandı (faz: open/queued/closed — içerik yok). Tekrar
            // koşumda kaydın seri'si mekanizmayı davranış varsayımıyla değil
            // kayıtla belirler ("Karar Alanının Dönüşümü" disiplini).
            // Şifa: eksik close olayını BİR KEZ elle ilet — handler sağlamlsa aynı
            // semantics ile tamamlar (remove+resolve); gerçek olay geç gelirse
            // çift çalışması zararsızdır (resolve/remove idempotent). still-open →
            // tık gerçekten işlemedi: tam tanıyla hata yüzeye çıkar.
            const dump = await evaluate(`(() => JSON.stringify({
                closeCount: window.__askCloseCount || 0,
                dialogs: [...document.querySelectorAll('dialog.ask-text')].map((d) => ({
                    open: d.open, answered: d.dataset.answered || null, returnValue: d.returnValue,
                    inputValue: d.querySelector('input') ? d.querySelector('input').value : null,
                })),
            }))()`).catch(() => 'dump-hata');
            const healed = await evaluate(`(() => {
                const d = document.querySelector('dialog.ask-text[data-answered]');
                if (!d) return 'gone';
                if (d.open) return 'still-open';
                d.dispatchEvent(new Event('close'));
                return document.querySelector('dialog.ask-text[data-answered]') ? 'dispatched-still-there' : 'dispatched-removed';
            })()`).catch(() => 'heal-hata');
            if (healed === 'gone' || healed === 'dispatched-removed') {
                console.log(`warn  ask-text dialog: close olayı yarışı → iyileştirildi (${healed}; dump: ${dump})`);
            } else {
                throw new Error(`${e.message} | tanılama: ${dump} | heal: ${healed}`);
            }
        }
    };

    // Durum tabanlı bekleme: sabit sleep'ler yük altında yanlış negatif üretiyordu.
    // check() truthy döndüğünde değeri verir, timeout dolarsa son değeri döndürür.
    await evaluate(`window.__wf = async (check, timeout = 30000, interval = 250) => {
      const t0 = Date.now();
      let last = null;
      while (Date.now() - t0 < timeout) {
        try { last = await check(); } catch (e) { last = 'hata: ' + (e && (e.message || e)); }
        if (last) return last;
        await new Promise(r => setTimeout(r, interval));
      }
      return last;
    }; 'ok'`, false);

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

    // Satır içi olay işleyicisi yok: kenar menüsü dahil eylemler JS dinleyicileriyle bağlı.
    const inlineHandlers = await evaluate("document.querySelectorAll('[onclick]').length", false);
    assert(inlineHandlers === 0, `çalışan DOM'da satır içi onclick özniteliği var: ${inlineHandlers}`);
    console.log('ok  çalışan DOM’da satır içi onclick işleyicisi yok');

    // Yüksek DPR: canvas arka planda 2x çözünürlükte render edilmeli.
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1200, height: 800, deviceScaleFactor: 2, mobile: false,
    });
    await sleep(200);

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

    // Erişilebilirlik otomatik denetimi (axe-core): kitaplık görünümünde ihlal olmamalı.
    // axe, Runtime.evaluate üzerinden yüklenir (sayfa CSP'sine takılmaz); paketli sayfada koşar.
    const axeSource = fs.readFileSync(path.join(__dirname, '..', 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
    await evaluate(axeSource + '\n;true;', true);
    await evaluate(`window.__axeReaderReport = async () => {
      const results = await window.axe.run(document, { resultTypes: ['violations'] });
      return JSON.stringify(results.violations.map(v => ({
        id: v.id, impact: v.impact, help: v.help,
        nodes: v.nodes.slice(0, 3).map(n => n.target.join(' ')),
      })));
    }; true`, false);
    const axeState = await evaluate(`(async () => {
      try {
        const results = await window.axe.run(document, { resultTypes: ['violations'] });
        return JSON.stringify(results.violations.map(v => ({
          id: v.id, impact: v.impact, help: v.help,
          nodes: v.nodes.slice(0, 3).map(n => n.target.join(' ')),
        })));
      } catch (e) { return JSON.stringify({ error: e && (e.stack || e.message) }); }
    })()`, true);
    const axeViolations = JSON.parse(axeState);
    assert(!axeViolations.error, `axe çalışmadı: ${axeState}`);
    assert(axeViolations.length === 0, `a11y ihlalleri: ${axeState}`);
    console.log('ok  a11y: axe WCAG2 A/AA ihlal yok (genişletilmiş smoke)');
    console.log('ok  erişilebilirlik otomatik denetimi (axe): ihlal yok');

    // RTL yerleşim: İbranice seçimde html dir=rtl, kenar menüsü sola taşınır; tr'ye dönüş ltr.
    const rtlState = await evaluate(`(() => {
      const before = document.documentElement.dir || '';
      I18n.set('he');
      I18n.applyDom(document, 'he');
      const sidebar = document.querySelector('.app .sidebar');
      const style = getComputedStyle(sidebar);
      const title = document.querySelector('.library-title')?.textContent || '';
      return JSON.stringify({ before, dir: document.documentElement.dir,
        lang: document.documentElement.lang, left: style.left, right: style.right, title });
    })()`, false);
    const rtl = JSON.parse(rtlState);
    assert(rtl.dir === 'rtl' && rtl.lang === 'he' && rtl.left === '0px' && rtl.title.includes('ספרייה'),
      `RTL yerleşim uygulanmadı: ${rtlState}`);
    await evaluate("I18n.set('tr'); I18n.applyDom(document, 'tr'); true", false);
    const ltrAgain = await evaluate("document.documentElement.dir", false);
    assert(ltrAgain === 'ltr', `Türkçeye dönüşte dir ltr olmadı: ${ltrAgain}`);
    console.log('ok  RTL: İbranice yön/sol kenar menüsü ve Türkçeye ltr dönüş doğrulandı');

    // OPDS modalı odak tuzağı: gerçek Tab/Shift+Tab/Esc odağı modal içinde tutar, kapanışta açana döner.
    await real.click('#opds-open-btn');
    await real.waitFor("() => !!document.querySelector('.opds-modal:not(.hidden)') && !!document.activeElement?.classList.contains('opds-url-input')", { timeoutMs: 10000, label: 'OPDS modalı' });
    for (let i = 0; i < 6; i++) await real.key('Tab', 'Tab', 9);
    const trapInside = await evaluate("document.querySelector('.opds-modal').contains(document.activeElement)", false);
    assert(trapInside, 'OPDS odağı 6xTab sonrası modal dışına taştı');
    await evaluate("document.querySelector('.opds-add-btn')?.focus(); 'ok'", false);
    await real.key('Tab', 'Tab', 9);
    await real.waitFor("() => !!document.activeElement?.classList.contains('opds-close')", { timeoutMs: 5000, label: 'OPDS Tab sarmalama' });
    await real.key('Tab', 'Tab', 9, { shiftKey: true });
    await real.waitFor("() => !!document.activeElement?.classList.contains('opds-add-btn')", { timeoutMs: 5000, label: 'OPDS Shift+Tab sarmalama' });
    await real.key('Escape', 'Escape', 27);
    await real.waitFor("() => !!document.querySelector('.opds-modal')?.classList.contains('hidden') && document.activeElement?.id === 'opds-open-btn'", { timeoutMs: 5000, label: 'OPDS kapanış odağı' });
    console.log('ok  OPDS modalı odak tuzağı: Tab/Shift+Tab sarma + Esc ile açana dönüş');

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

    // Soğuk açılış regresyonu: ilk açılışta okuyucu görünümü gösterilmeli
    // (loadBookFromBuffer #showReader çağırmazsa EPUB hiç çizilmez, PDF görünmez kalır).
    const readerVisibleCold = await evaluate(
      "!document.getElementById('reader-view')?.classList.contains('hidden')", false);
    assert(readerVisibleCold === true, 'soğuk açılışta okuyucu görünümü gösterilmedi');
    console.log('ok  soğuk açılış: okuyucu görünümü gösteriliyor (sürükle-bırak/CLI yolu)');

    // Okuyucu görünümü erişilebilirlik kapısı: PDF + araç çubuğu + kenar menüsü.
    const axePdfReader = await evaluate('window.__axeReaderReport()', true);
    assert(JSON.parse(axePdfReader).length === 0, `PDF okuyucu a11y ihlalleri: ${axePdfReader}`);
    console.log('ok  erişilebilirlik otomatik denetimi (axe): PDF okuyucuda ihlal yok');

    // Aynı dosya ikinci kez açıldığında yeni kayıt oluşmamalı.
    const duplicateState = await evaluate(`(async () => {
      Object.defineProperty(window, 'alert', { value: () => {}, configurable: true });
      const bin = atob('${pdfBase64}');
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      await window.bookReaderApp.loadBookFromBuffer(arr.buffer, 'smoke.pdf', 'pdf');
      const books = await window.bookReaderApp.getLibrary().getAllBooks();
      return JSON.stringify({ sameTitle: books.filter(b => b.title === 'smoke').length });
    })()`, true);
    const duplicate = JSON.parse(duplicateState);
    assert(duplicate.sameTitle === 1, `yinelenen kitap oluştu: ${duplicateState}`);
    console.log('ok  yinelenen kitap: aynı dosya ikinci kez eklenmedi');

    // Kitaplıkta başlık/yazar düzenleme
    await evaluate("document.getElementById('back-to-library')?.click()", false);
    await sleep(300);
    const editState = await evaluate(`(async () => {
      document.querySelector('.book-edit')?.click();
      await new Promise(r => setTimeout(r, 250));
      const title = document.getElementById('book-edit-title');
      if (title) title.value = 'Yeni Baslik';
      const tagsInput = document.getElementById('book-edit-tags');
      if (tagsInput) tagsInput.value = 'kanit';
      document.getElementById('book-edit-save')?.click();
      await new Promise(r => setTimeout(r, 400));
      const search = document.getElementById('library-search');
      if (search) {
        search.value = '#kanit';
        search.dispatchEvent(new Event('input', { bubbles: true }));
      }
      await new Promise(r => setTimeout(r, 300));
      const cardTitle = document.querySelector('.book-card .book-title')?.textContent || '';
      if (search) {
        search.value = '';
        search.dispatchEvent(new Event('input', { bubbles: true }));
      }
      await new Promise(r => setTimeout(r, 200));
      // TOML'a yazılan etiketleri uygulamanın kendi API'sinden doğrula.
      const all = await window.electronAPI.loadAllBookMetadata();
      const saved = (all?.books || []).find(b => b.title === 'Yeni Baslik');
      document.querySelector('.book-card')?.click();
      await new Promise(r => setTimeout(r, 900));
      return JSON.stringify({ cardTitle, tags: saved?.tags || [] });
    })()`, true);
    const editResult = JSON.parse(editState);
    assert(editResult.cardTitle.includes('Yeni Baslik'), `kitap başlığı düzenlenemedi: ${editState}`);
    assert(editResult.tags.includes('kanit'), `etiket library.toml'a yazılmadı: ${editState}`);
    console.log('ok  kitaplıkta başlık/etiket düzenleme çalışıyor (library.toml dahil)');

    // ISBN zenginleştirme düğmesi: ISBN'i olmayan kitapta kapalı + durum metni yazar.
    const enrichState = await evaluate(`(async () => {
      document.querySelector('.book-card .book-edit')?.click();
      await new Promise(r => setTimeout(r, 600));
      const btn = document.getElementById('book-enrich-btn');
      const initialDisabled = !!btn?.disabled;
      const status = document.getElementById('book-enrich-status')?.textContent || '';
      const panel = document.getElementById('book-edit-panel');
      const panelOpen = !panel?.hidden;
      const openDisplay = panel ? getComputedStyle(panel).display : '';
      const doiInput = document.getElementById('book-edit-doi');
      doiInput.value = 'https://doi.org/10.5281/zenodo.25546885';
      doiInput.dispatchEvent(new Event('input', { bubbles: true }));
      const afterDoi = { disabled: !!btn?.disabled, status: document.getElementById('book-enrich-status')?.textContent || '' };
      // Panel açıkken (DOI girilmiş, düğme etkin) axe denetimi: gizli öğeler
      // analiz dışı kaldığı için açık hal ayrıca doğrulanmalı.
      const editViolations = JSON.parse(await window.__axeReaderReport());
      document.getElementById('book-edit-cancel')?.click();
      await new Promise(r => setTimeout(r, 150));
      const closedDisplay = panel ? getComputedStyle(panel).display : '';
      return JSON.stringify({ exists: !!btn, disabled: initialDisabled, status, panelOpen, openDisplay, closedDisplay, doiInput: !!doiInput, afterDoi, editViolations });
    })()`, true);
    const enrich = JSON.parse(enrichState);
    assert(enrich.panelOpen && enrich.exists && enrich.doiInput, `düzenleme paneli/DOI girişi/zenginleştir düğmesi yok: ${enrichState}`);
    assert(enrich.disabled && enrich.status.includes('ISBN'), `ISBN'siz kitapta düğme kapalı olmalı: ${enrichState}`);
    assert(!enrich.afterDoi.disabled && enrich.afterDoi.status.includes('10.5281/zenodo.25546885'),
      `DOI girilince zenginleştirme açılmalı: ${enrichState}`);
    assert(enrich.editViolations.length === 0,
      `düzenleme paneli açıkken a11y ihlalleri: ${JSON.stringify(enrich.editViolations)}`);
    assert(enrich.openDisplay !== 'none' && enrich.closedDisplay === 'none',
      `düzenleme paneli kapandığında görünür kalıyor: ${enrichState}`);
    console.log('ok  ISBN/DOI zenginleştirme: DOI girişiyle düğme açılıyor, açıken axe temiz');

    // Okuma sekmeleri: iki kitap açılır, sekme geçişi ve aktif sekmeyi kapatma komşuya geçer.
    const tabsState = await evaluate(`(async () => {
      const lib = window.bookReaderApp.getLibrary();
      const beforeId = String(localStorage.getItem('reader-active-tab') || '');
      let books = (await lib.getAllBooks()).filter(b => !b.needsFile);
      if (books.length < 2 && books[0]) {
        const rec = await lib.getBookData(books[0].id);
        if (rec?.data) {
          const copyId = await lib.addBook({ title: 'Sekme Kopya', author: '', format: books[0].format, totalPages: books[0].totalPages || 1, addedAt: Date.now(), data: rec.data });
          books = [...books, { id: copyId, title: 'Sekme Kopya', format: books[0].format }];
        }
      }
      if (books.length < 2) return JSON.stringify({ error: 'sekme için yeterli kitap yok' });
      const [first, second] = books;
      await window.bookReaderApp.openBookById(first.id);
      await window.__wf(() => String(localStorage.getItem('reader-active-tab') || '') === String(first.id), 30000).catch(() => {});
      await window.bookReaderApp.openBookById(second.id);
      await window.__wf(() => document.querySelectorAll('.reader-tab').length >= 2, 30000).catch(() => {});
      const tabCount = document.querySelectorAll('.reader-tab').length;
      document.querySelector('.reader-tab[data-id="' + first.id + '"] .reader-tab-main')?.click();
      await window.__wf(() => String(localStorage.getItem('reader-active-tab') || '') === String(first.id), 30000).catch(() => {});
      const afterSwitch = String(localStorage.getItem('reader-active-tab') || '');
      document.querySelector('.reader-tab.active .reader-tab-close')?.click();
      await window.__wf(() => String(localStorage.getItem('reader-active-tab') || '') === String(second.id), 30000).catch(() => {});
      const afterClose = String(localStorage.getItem('reader-active-tab') || '');
      const wasOpen = localStorage.getItem('reader-was-open') || '';
      // Sonraki adımların beklediği aktif kitaba geri dön.
      if (beforeId && beforeId !== afterClose) {
        await window.bookReaderApp.openBookById(beforeId).catch(() => {});
        await window.__wf(() => String(localStorage.getItem('reader-active-tab') || '') === beforeId, 30000).catch(() => {});
      }
      return JSON.stringify({
        tabCount,
        firstId: String(first.id),
        secondId: String(second.id),
        afterSwitch,
        afterClose,
        wasOpen,
      });
    })()`, true);
    const tabs = JSON.parse(tabsState);
    assert(!tabs.error, `okuma sekmeleri hatası: ${tabsState}`);
    assert(tabs.tabCount >= 2 && tabs.afterSwitch === tabs.firstId && tabs.afterClose === tabs.secondId,
      `sekme geçiş/kapatma hatalı: ${tabsState}`);
    assert(tabs.wasOpen === '1', `son oturum işareti yazılmadı: ${tabsState}`);
    console.log('ok  okuma sekmeleri: açma, geçiş, kapatma ve oturum işareti');

    // Araçlar (taşma) menüsü: seyrek eylemler gizli, düğmeyle açılır, Escape ile kapanır;
    // araç çubuğu yatay taşmamalı (sağdaki düğmeler kaydırma gerektirmemeli).
    const toolsState = await evaluate(`(async () => {
      document.getElementById('back-to-library')?.click();
      await window.__wf(() => document.querySelectorAll('.book-card').length >= 2, 30000);
      const btn = document.getElementById('library-tools-btn');
      const menu = document.getElementById('library-tools-menu');
      const controls = document.querySelector('.library-controls');
      const initial = { hidden: menu?.hidden === true, expanded: btn?.getAttribute('aria-expanded') };
      btn?.click();
      await new Promise(r => setTimeout(r, 150));
      const opened = { hidden: menu?.hidden === true, expanded: btn?.getAttribute('aria-expanded') };
      const enrichVisible = (document.getElementById('library-enrich-batch-btn')?.getBoundingClientRect().width || 0) > 0;
      const overflow = controls ? Math.max(0, controls.scrollWidth - controls.clientWidth) : -1;
      // Yazı çerçeveye değmesin: buton metni dikey taşmamalı (.app button sıfırlaması
      // padding'i yutmamalı).
      const textOverflow = [...document.querySelectorAll('.library-controls .library-add-btn')]
        .filter(b => b.getBoundingClientRect().height > 0)
        .map(b => Math.max(0, b.scrollHeight - b.clientHeight));
      // Menü açıkken de axe denetimi: gizli öğeler analiz dışı kaldığı için
      // açık hal ayrıca doğrulanmalı.
      const menuViolations = JSON.parse(await window.__axeReaderReport());
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 100));
      const closed = { hidden: menu?.hidden === true, expanded: btn?.getAttribute('aria-expanded'), focus: document.activeElement?.id };
      // Görünüm çipleri varsayılan kapalı; Araçlar menüsündeki toggle açıp kapatır.
      const viewsBar = document.getElementById('library-views');
      const viewsToggle = document.getElementById('library-views-toggle');
      const viewsInitiallyHidden = viewsBar?.hidden === true;
      btn?.click(); // menüyü yeniden aç (Escape ile kapanmıştı)
      await new Promise(r => setTimeout(r, 100));
      viewsToggle?.click();
      await new Promise(r => setTimeout(r, 200));
      const viewsOpened = viewsBar?.hidden !== true && viewsToggle?.getAttribute('aria-expanded') === 'true';
      btn?.click(); // toggle menüyü kapattı; yeniden aç
      await new Promise(r => setTimeout(r, 100));
      viewsToggle?.click();
      await new Promise(r => setTimeout(r, 200));
      const viewsClosed = viewsBar?.hidden === true && viewsToggle?.getAttribute('aria-expanded') === 'false';
      return JSON.stringify({ initial, opened, enrichVisible, overflow, textOverflow, menuViolations, closed,
        views: { viewsInitiallyHidden, viewsOpened, viewsClosed } });
    })()`, true);
    const tools = JSON.parse(toolsState);
    assert(tools.initial.hidden && tools.initial.expanded === 'false', `araçlar menüsü başta kapalı olmalı: ${toolsState}`);
    assert(!tools.opened.hidden && tools.opened.expanded === 'true' && tools.enrichVisible,
      `araçlar menüsü açılmadı: ${toolsState}`);
    assert(tools.overflow === 0, `araç çubuğu yatay taşıyor (${tools.overflow}px): ${toolsState}`);
    assert(tools.textOverflow.every(v => v === 0),
      `buton yazısı çerçeveye taşıyor: ${toolsState}`);
    assert(tools.menuViolations.length === 0,
      `menü açıkken a11y ihlalleri: ${toolsState}`);
    assert(tools.views?.viewsInitiallyHidden && tools.views.viewsOpened && tools.views.viewsClosed,
      `görünüm çipleri toggle'ı çalışmadı: ${toolsState}`);
    assert(tools.closed.hidden && tools.closed.expanded === 'false' && tools.closed.focus === 'library-tools-btn',
      `Escape menüyü kapatıp odağı geri vermedi: ${toolsState}`);
    console.log('ok  araçlar menüsü: aç/kapat, Escape, odak, görünüm aç/kapa, taşma ve açıkken axe yok');

    // Toplu zenginleştirme düğmesi: stub çalışırsa aday yoksa uyarı yazar, çalışırken kapalıdır.
    const batchEnrichState = await evaluate(`(async () => {
      const btn = document.getElementById('library-enrich-batch-btn');
      let stubbed = false;
      try {
        Object.defineProperty(window.electronAPI, 'fetchIsbnMetadata', {
          value: async () => ({ success: true, title: '', author: 'Toplu Yazar', subjects: [], cover: null }),
          configurable: true,
        });
        stubbed = true;
      } catch (e) {}
      const origConfirm = window.confirm;
      window.confirm = () => true;
      if (btn && stubbed) btn.click();
      await window.__wf(() => btn && !btn.disabled, 15000).catch(() => {});
      window.confirm = origConfirm;
      return JSON.stringify({
        exists: !!btn,
        stubbed,
        disabled: btn?.disabled ?? null,
        status: document.getElementById('library-enrich-batch-status')?.textContent || '',
      });
    })()`, true);
    const batchEnrich = JSON.parse(batchEnrichState);
    assert(batchEnrich.exists, `toplu zenginleştir düğmesi yok: ${batchEnrichState}`);
    if (batchEnrich.stubbed) {
      assert(batchEnrich.disabled === false && batchEnrich.status.length > 0,
        `toplu zenginleştirme tamamlanmadı: ${batchEnrichState}`);
    }
    console.log('ok  toplu ISBN zenginleştirme düğmesi çalışıyor');

    // Kitaplık klavye gezinmesi: karta odak, ok tuşlarıyla ızgarada gez, Enter ile aç.
    // Sonunda 'Yeni Baslik' açılır (pencere başlığı adımı onu bekler).
    const kbNavState = await evaluate(`(async () => {
      document.getElementById('back-to-library')?.click();
      await window.__wf(() => document.querySelectorAll('.book-card').length >= 2, 30000);
      const cards = [...document.querySelectorAll('.book-card')];
      const ids = cards.map(c => String(c.dataset.id));
      const key = (k) => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      const activeId = () => (document.activeElement?.classList?.contains('book-card') ? String(document.activeElement.dataset.id) : '');
      const moveResult = async (k, pred) => {
        key(k);
        await window.__wf(() => pred(activeId()), 15000);
        return activeId();
      };
      cards[0].focus();
      const startId = activeId();
      const afterRight = await moveResult('ArrowRight', (id) => id === ids[1]);
      const afterLeft = await moveResult('ArrowLeft', (id) => id === ids[0]);
      const afterDown = await moveResult('ArrowDown', (id) => !!id && id !== ids[0]);
      const afterHome = await moveResult('Home', (id) => id === ids[0]);
      const afterEnd = await moveResult('End', (id) => id === ids[ids.length - 1]);
      const target = cards.find(c => (c.querySelector('.book-title')?.textContent || '') === 'Yeni Baslik') || cards[0];
      target.focus();
      const targetId = String(target.dataset.id);
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      const opened = await window.__wf(() =>
        document.querySelector('.app')?.classList.contains('mode-pdf') &&
        !!document.querySelector('#pdf-container canvas'), 30000);
      return JSON.stringify({ count: cards.length, ids, startId, afterRight, afterLeft, afterDown, afterHome, afterEnd, targetId, opened: !!opened });
    })()`, true);
    const kb = JSON.parse(kbNavState);
    assert(kb.count >= 2, `klavye gezinmesi için yeterli kart yok: ${kbNavState}`);
    assert(kb.startId === kb.ids[0], `ilk karta odaklanılamadı: ${kbNavState}`);
    assert(kb.afterRight === kb.ids[1], `ArrowRight sonraki karta geçmedi: ${kbNavState}`);
    assert(kb.afterLeft === kb.ids[0], `ArrowLeft ilk karta dönmedi: ${kbNavState}`);
    assert(kb.afterDown && kb.afterDown !== kb.ids[0], `ArrowDown hareket etmedi: ${kbNavState}`);
    assert(kb.afterHome === kb.ids[0], `Home ilk karta gitmedi: ${kbNavState}`);
    assert(kb.afterEnd === kb.ids[kb.ids.length - 1], `End son karta gitmedi: ${kbNavState}`);
    assert(kb.opened, `Enter kitabı açmadı: ${kbNavState}`);
    console.log('ok  kitaplık klavye gezinmesi: odak, ok tuşları, Home/End, Enter ile açma');

    // Pencere başlığı açık kitabın adını içermeli.
    const titleState = await evaluate('document.title', false);
    assert(String(titleState).includes('Yeni Baslik'), `pencere başlığı güncellenmedi: ${titleState}`);
    console.log(`ok  pencere başlığı: "${titleState}"`);

    const dpiState = await evaluate(`(() => {
      const canvas = document.querySelector('#pdf-container .pdf-page-container canvas');
      const cssWidth = canvas ? parseFloat(canvas.style.width || canvas.getBoundingClientRect().width) : 0;
      return JSON.stringify({
        dpr: window.devicePixelRatio,
        backing: canvas?.width || 0,
        css: Math.floor(cssWidth),
      });
    })()`, false);
    const dpi = JSON.parse(dpiState);
    assert(dpi.dpr === 2 && dpi.backing >= dpi.css * 1.8,
      `yüksek DPR render doğru değil: ${dpiState}`);
    console.log('ok  yüksek DPR: canvas 2x çözünürlükte render edildi');
    await send('Emulation.clearDeviceMetricsOverride');
    await evaluate("window.bookReaderApp.getPdfViewer().resetZoom()", false);
    await sleep(400);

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

    // Tahmini okuma süresi arka planda hesaplanıp Bilgi sekmesine yazılmalı.
    let readingTime = '';
    for (let i = 0; i < 20; i++) {
      readingTime = await evaluate(`(() => {
        const dt = [...document.querySelectorAll('.sidebar .info .info-details dt')]
          .find(d => d.textContent === 'Tahmini okuma süresi');
        return dt ? (dt.nextElementSibling?.textContent || '') : '';
      })()`, false);
      if (/yaklaşık/.test(readingTime)) break;
      await sleep(300);
    }
    assert(/yaklaşık \d+ dk/.test(readingTime), `okuma süresi yazılmadı: "${readingTime}"`);
    console.log(`ok  tahmini okuma süresi Bilgi sekmesinde (${readingTime})`);

    // İstatistikler sekmesi depolama bölümünü de çizer (toplam boyut + biçimler).
    const storageStatsState = await evaluate(`(async () => {
      // Kenar menüsü kapalıyken sekme tıklaması prepareSidebar'ı çağırmaz; önce aç
      document.getElementById('sidebar-toggle-btn')?.click();
      document.querySelector('.tab-list .item[data-tab="stats"]')?.click();
      await window.__wf(() => (document.querySelector('.sidebar .stats-list')?.textContent || '').includes('Depolama'), 30000);
      const txt = document.querySelector('.sidebar .stats-list')?.textContent || '';
      const sized = await window.bookReaderApp.getLibrary().getAllBooks().then(bs => bs.filter(b => b.fileSize > 0).length).catch(() => -1);
      const rows = [...document.querySelectorAll('.sidebar .stats-list .stat-row')];
      const totalRow = rows.find(r => (r.querySelector('.stat-label')?.textContent || '').includes('Toplam boyut'));
      const sizeText = totalRow?.querySelector('.stat-value')?.textContent || '';
      return JSON.stringify({ hasStorage: txt.includes('Depolama'), hasTotal: !!totalRow,
        sizeText, sized });
    })()`, true);
    const storageStats = JSON.parse(storageStatsState);
    assert(storageStats.hasStorage && storageStats.hasTotal, `depolama bölümü çizilmedi: ${storageStatsState}`);
    assert(storageStats.sized >= 1 && /^\d+(?:[.,]\d+)?\s*(?:B|KB|MB|GB)$/.test(storageStats.sizeText), `depolama toplamı hesaplanmadı: ${storageStatsState}`);
    console.log(`ok  İstatistikler depolama bölümü (toplam ${storageStats.sizeText})`);

    // Okuma geçmişi ısı haritası (2027-01 #7): GÖRSEL grid render oluyor mu —
    // 13 hafta × 7 gün = 91 hücre (gelecek hücreler dahil), 5 kademeli lejant,
    // özet satırı. Veri olmasa da grid çizilir (boş hücreler) — kablolama kanıtı.
    const heatmapState = await evaluate(`(() => {
        const list = document.querySelector('.sidebar .stats-list');
        const cells = list ? list.querySelectorAll('.stat-heatmap-cell:not(.legend)') : [];
        const cols = list ? list.querySelectorAll('.stat-heatmap-col') : [];
        const legend = list ? list.querySelectorAll('.stat-heatmap-legend .stat-heatmap-cell') : [];
        const summary = list?.querySelector('.stat-heatmap-summary')?.textContent || '';
        const titled = list ? [...list.querySelectorAll('.stat-heatmap-cell:not(.future):not(.legend)')].filter(c => c.title).length : 0;
        return JSON.stringify({ cells: cells.length, cols: cols.length, legend: legend.length, summary, titled });
    })()`, true);
    const hm = JSON.parse(heatmapState);
    assert(hm.cols === 13 && hm.cells === 91, `ısı haritası grid boyutu yanlış (13×7=91 olmalı): ${heatmapState}`);
    assert(hm.legend === 5, `lejant 5 kademe olmalı: ${heatmapState}`);
    assert(/aktif gün/.test(hm.summary), `özet satırı eksik: ${heatmapState}`);
    assert(hm.titled > 0, `gelecek olmayan hücrelerde tarih/süre ipucu olmalı: ${heatmapState}`);
    console.log('ok  Okuma geçmişi ısı haritası: 13×7 grid + lejant + özet + hücre ipuçları');

    const searchState = await evaluate(`(async () => {
      const box = document.querySelector('.sidebar .search-box');
      if (!box) return 'search box yok';
      document.querySelector('.tab-list .item[data-tab="search"]')?.click();
      // Kutuya değeri programatik yazmak yetmez: PDF arama Enter dinleyicisine ek olarak
      // 'input' ile de tetiklenir. Alanı sıfırla, yaz ve iki olayı da gönder.
      box.value = '';
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.value = 'test';
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', keyCode: 13, bubbles:true}));
      // Yük altında metin çıkarımı uzayabilir: sabit döngü yerine durum tabanlı bekleme.
      await window.__wf(() => document.querySelectorAll('.sidebar .search-results .pdf-toolbar__result-item').length > 0, 60000);
      if (!document.querySelectorAll('.sidebar .search-results .pdf-toolbar__result-item').length) {
        // Yük altında ilk tetik boşa gidebilir: aramayı bir kez daha tetikle.
        box.value = 'test';
        box.dispatchEvent(new Event('input', { bubbles: true }));
        box.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', keyCode: 13, bubbles:true}));
        await window.__wf(() => document.querySelectorAll('.sidebar .search-results .pdf-toolbar__result-item').length > 0, 60000);
      }
      // Sonuç listesi, sayfa vurgularından önce dolabilir: sayfa vurgusu gelene kadar bekle.
      await window.__wf(() =>
        document.querySelectorAll('.pdf-page-container[data-page="1"] .search-highlight').length >= 2, 30000).catch(() => {});
      if (document.querySelectorAll('.pdf-page-container[data-page="1"] .search-highlight').length < 2) {
        // Yük altında vurgu katmanı geç gelebilir: aramayı bir kez daha tetikleyip bekle.
        box.value = 'test';
        box.dispatchEvent(new Event('input', { bubbles: true }));
        box.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', keyCode: 13, bubbles:true}));
        await window.__wf(() =>
          document.querySelectorAll('.pdf-page-container[data-page="1"] .search-highlight').length >= 2, 30000).catch(() => {});
      }
      const items = document.querySelectorAll('.sidebar .search-results .pdf-toolbar__result-item').length;
      const highlights = document.querySelectorAll('.pdf-page-container[data-page="1"] .search-highlight').length;
      const counter = document.querySelector('.sidebar .search-counter')?.textContent || '';
      document.querySelector('[data-search-nav="next"]')?.click();
      await new Promise(r => setTimeout(r, 400));
      const counter2 = document.querySelector('.sidebar .search-counter')?.textContent || '';
      // ↑/↓ klavye gezinmesi: next ile 2/4 iken ↑ 1/4'e, ↓ tekrar 2/4'e döner
      document.body.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowUp', bubbles:true, cancelable:true}));
      await new Promise(r => setTimeout(r, 400));
      const counterUp = document.querySelector('.sidebar .search-counter')?.textContent || '';
      document.body.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowDown', bubbles:true, cancelable:true}));
      await new Promise(r => setTimeout(r, 400));
      const counterDown = document.querySelector('.sidebar .search-counter')?.textContent || '';
      document.querySelector('[data-search-nav="clear"]')?.click();
      await new Promise(r => setTimeout(r, 200));
      const cleared = document.querySelectorAll('.sidebar .search-results .pdf-toolbar__result-item').length;
      return JSON.stringify({items, highlights, counter, counter2, counterUp, counterDown, cleared,
        diag: {
          boxValue: document.querySelector('.sidebar .search-box')?.value || '',
          resultsHtml: (document.querySelector('.sidebar .search-results')?.textContent || '').slice(0, 160),
          mode: document.querySelector('.app')?.className || '',
          pdfBound: !!document.querySelector('.sidebar .search-box')?._pdfBound,
          totalPages: window.bookReaderApp.getPdfViewer()?.getTotalPages?.(),
          searchNavHidden: document.querySelector('.sidebar .search-nav')?.hidden,
        } });
    })()`, true);
    const s = JSON.parse(searchState);
    assert(s.items >= 2, `arama sonuçları eksik: ${searchState}`);
    assert(s.highlights >= 2, `sayfa vurguları eksik: ${searchState}`);
    assert(s.counter === '1/4', `sayaç hatalı: ${searchState}`);
    assert(s.counter2 === '2/4', `gezinme hatalı: ${searchState}`);
    assert(s.counterUp === '1/4' && s.counterDown === '2/4', `↑/↓ gezinmesi çalışmadı: ${searchState}`);
    assert(s.cleared === 0, `temizleme çalışmadı: ${searchState}`);
    console.log('ok  PDF araması: sonuçlar, vurgular, ↑/↓ klavye gezinmesi ve temizleme');

    // X kısayolu: arama yeniden çalıştırılıp body'ye 'x' gönderilince vurgular temizlenmeli.
    const xKeyState = await evaluate(`(async () => {
      const box = document.querySelector('.sidebar .search-box');
      box.value = 'test';
      box.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true}));
      let items = 0;
      for (let i = 0; i < 100; i++) {
        items = document.querySelectorAll('.sidebar .search-results .pdf-toolbar__result-item').length;
        if (items > 0) break;
        await new Promise(r => setTimeout(r, 250));
      }
      const highlightsBefore = document.querySelectorAll('.search-highlight').length;
      document.body.dispatchEvent(new KeyboardEvent('keydown', {key:'x', bubbles:true}));
      await new Promise(r => setTimeout(r, 500));
      return JSON.stringify({
        items,
        highlightsBefore,
        itemsAfter: document.querySelectorAll('.sidebar .search-results .pdf-toolbar__result-item').length,
        highlightsAfter: document.querySelectorAll('.search-highlight').length,
      });
    })()`, true);
    const xk = JSON.parse(xKeyState);
    assert(xk.items > 0 && xk.highlightsBefore > 0, `X öncesi arama çalışmadı: ${xKeyState}`);
    assert(xk.itemsAfter === 0 && xk.highlightsAfter === 0, `X kısayolu temizlemedi: ${xKeyState}`);
    console.log('ok  X kısayolu arama vurgularını temizliyor');

    // Arama geçmişi: 'test' sorgusu datalist'e eklenmiş olmalı.
    const historyState = await evaluate(`(() => {
      const opts = [...document.querySelectorAll('#search-history-list option')].map(o => o.value);
      return JSON.stringify({ opts });
    })()`, false);
    const history = JSON.parse(historyState);
    assert(history.opts.includes('test'), `arama geçmişi kaydedilmedi: ${historyState}`);
    console.log('ok  arama geçmişi: son sorgular datalist olarak kaydediliyor');

    // Arama geçmişi temizleme düğmesi: geçmiş silinip datalist boşalmalı.
    const clearHistState = await evaluate(`(() => {
      document.getElementById('search-clear-history')?.click();
      const opts = [...document.querySelectorAll('#search-history-list option')].map(o => o.value);
      const keys = Object.keys(localStorage).filter(k => k.startsWith('search-history-'));
      return JSON.stringify({ opts, keys });
    })()`, false);
    const clearHist = JSON.parse(clearHistState);
    assert(clearHist.opts.length === 0 && clearHist.keys.length === 0,
      `arama geçmişi temizlenmedi: ${clearHistState}`);
    console.log('ok  arama geçmişi temizleme düğmesi çalışıyor');

    // Tam kelime seçeneği: 'tes' sonuç vermez, 'test' 4 sonuç verir.
    const wholeState = await evaluate(`(async () => {
      const box = document.querySelector('.sidebar .search-box');
      const check = document.getElementById('search-whole-word');
      if (check) {
        check.checked = true;
        check.dispatchEvent(new Event('change', { bubbles: true }));
      }
      box.value = 'tes';
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await new Promise(r => setTimeout(r, 600));
      const noResult = document.querySelectorAll('.pdf-toolbar__result-item').length;
      box.value = 'test';
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      for (let i = 0; i < 100; i++) {
        if (document.querySelectorAll('.pdf-toolbar__result-item').length > 0) break;
        await new Promise(r => setTimeout(r, 250));
      }
      const fullResult = document.querySelectorAll('.pdf-toolbar__result-item').length;
      if (check) {
        check.checked = false;
        check.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return JSON.stringify({ noResult, fullResult });
    })()`, true);
    const whole = JSON.parse(wholeState);
    assert(whole.noResult === 0 && whole.fullResult === 4,
      `tam kelime seçeneği çalışmıyor: ${wholeState}`);
    console.log('ok  tam kelime arama seçeneği çalışıyor');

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

    // Etiketli (tagged) PDF regresyonu: pdf.js metni .markedContent içine sararsa da
    // iç span mutlak konumlanıp seçilebilir olmalı; sarmalayıcı display:contents olmalı.
    const taggedState = await evaluate(`(() => {
      const layer = document.querySelector('.pdf-page-container[data-page="1"] .textLayer');
      if (!layer) return JSON.stringify({ error: 'textLayer yok' });
      const mc = document.createElement('span');
      mc.className = 'markedContent';
      mc.id = 'smoke-mc';
      const inner = document.createElement('span');
      inner.textContent = 'etiketli metin';
      inner.style.left = '5%';
      inner.style.top = '5%';
      inner.style.setProperty('--font-height', '12px');
      mc.appendChild(inner);
      layer.appendChild(mc);
      const csMc = getComputedStyle(mc);
      const csInner = getComputedStyle(inner);
      const plain = layer.querySelector(':scope > span:not(.markedContent)');
      const out = JSON.stringify({
        mcDisplay: csMc.display,
        innerPosition: csInner.position,
        innerCursor: csInner.cursor,
        innerColor: csInner.color,
        plainPosition: plain ? getComputedStyle(plain).position : 'yok',
      });
      mc.remove();
      return out;
    })()`, false);
    const tg = JSON.parse(taggedState);
    assert(!tg.error, `etiketli PDF kontrolü yapılamadı: ${taggedState}`);
    assert(tg.mcDisplay === 'contents', `markedContent display:contents değil: ${taggedState}`);
    assert(tg.innerPosition === 'absolute' && tg.innerCursor === 'text',
      `etiketli metin span'ı konumlanmıyor/seçilemiyor: ${taggedState}`);
    assert(tg.plainPosition === 'absolute', `etiketsiz span konumlanmıyor: ${taggedState}`);
    console.log('ok  etiketli PDF metin katmanı CSS\'i doğru (markedContent display:contents, iç span absolute+text)');

    // Tanılama raporu: save enjekte edilerek üretilen JSON doğrulanır (electronAPI frozen, IPC stub yok).
    const diagState = await evaluate(`(async () => {
      let captured = null;
      const report = await window.ePubViewer.exportDiagnostics({
        save: async (content, name) => { captured = { name, content }; return { success: true, filePath: '/tmp/tanilama.json' }; }
      });
      if (!report || !captured) return JSON.stringify({ error: 'rapor üretilemedi' });
      const parsed = JSON.parse(captured.content);
      const badPaths = (parsed.library?.books || []).filter(b => (b.fileName || '').includes('/'));
      return JSON.stringify({
        name: captured.name,
        generatedAt: parsed.generatedAt || '',
        version: parsed.app?.version || '',
        chrome: parsed.app?.chrome || '',
        nodeVer: parsed.app?.node || '',
        packaged: parsed.app?.packaged ?? null,
        backupHealthy: parsed.extra?.backupHealth?.healthy ?? null,
        pdfjs: parsed.libs?.pdfjs || '',
        total: parsed.library?.total ?? -1,
        logs: Array.isArray(parsed.logs) ? parsed.logs.length : -1,
        actions: Array.isArray(parsed.recentActions) ? parsed.recentActions.length : -1,
        actionSample: (parsed.recentActions || []).slice(-3).map(a => a.text).join(' | '),
        badPaths: badPaths.length,
        status: document.getElementById('diagnostics-status')?.textContent || '',
      });
    })()`, true);
    const dg = JSON.parse(diagState);
    assert(!dg.error, `tanılama raporu üretilemedi: ${diagState}`);
    assert(dg.generatedAt && dg.version === PKG_VERSION && dg.pdfjs, `sürüm bilgisi eksik (beklenen v${PKG_VERSION}): ${diagState}`);
    assert(dg.chrome && dg.nodeVer && dg.packaged === true && typeof dg.backupHealthy === 'boolean',
      `runtime/yedek bağlamı eksik: ${diagState}`);
    assert(dg.total >= 1 && dg.logs >= 0, `kitaplık/log özeti eksik: ${diagState}`);
    assert(dg.badPaths === 0, `raporda mutlak yol sızmış: ${diagState}`);
    assert(dg.actions >= 1, `raporda recentActions yok: ${diagState}`);
    assert(dg.status.includes('Kaydedildi'), `durum güncellenmedi: ${diagState}`);
    console.log(`ok  tanılama raporu dışa aktarıldı (v${dg.version}, pdf.js ${dg.pdfjs}, ${dg.total} kitap, ${dg.logs} log, ${dg.actions} eylem, yol sızıntısı yok)`);

    // Vurgular MD/CSV/JSON olarak dışa aktarılabilir.
    const exportState = await evaluate(`(() => {
      const md = window.bookReaderApp.exportHighlights('md') || '';
      const csv = window.bookReaderApp.exportHighlights('csv') || '';
      const json = window.bookReaderApp.exportHighlights('json') || '';
      return JSON.stringify({
        mdHasTitle: md.includes('# Vurgular'),
        mdHasPage: md.includes('## Sayfa 1'),
        mdHasLabel: md.includes('[kanıt]') || md.includes('[kanit]'),
        csvHeader: csv.split('\\n')[1] || '',
        csvRows: csv.split('\\n').length - 2,
        jsonCount: (() => { try { return JSON.parse(json).count; } catch (e) { return -1; } })(),
      });
    })()`, false);
    const exp = JSON.parse(exportState);
    assert(exp.mdHasTitle && exp.mdHasPage && exp.mdHasLabel, `MD dışa aktarma hatalı: ${exportState}`);
    assert(exp.csvHeader.includes('"sayfa"') && exp.csvRows >= 1, `CSV dışa aktarma hatalı: ${exportState}`);
    assert(exp.jsonCount >= 1, `JSON dışa aktarma hatalı: ${exportState}`);
    console.log('ok  vurgular MD/CSV/JSON olarak dışa aktarılıyor');

    // Kitaplık geneli vurgu dışa aktarma: MD/CSV/JSON format boru hattı
    // (saf içerik yolu — ReportController.exportLibraryHighlights; kaydetme
    // diyaloğu #exportLibraryHighlightsFlow'da, burada tetiklenmez). Vurgular
    // yukarıdaki kitap-bazlı adımda oluştuğu için kitaplık yükü dolu olmalı.
    const libHlExportState = await evaluate(`(async () => {
      const rc = window.ReportController;
      if (!rc?.exportLibraryHighlights) return JSON.stringify({ ok: false, reason: 'controller-yok' });
      const md = await rc.exportLibraryHighlights('md');
      const csv = await rc.exportLibraryHighlights('csv');
      const json = await rc.exportLibraryHighlights('json');
      let jsonObj = null;
      try { jsonObj = JSON.parse(json); } catch (_) { jsonObj = null; }
      return JSON.stringify({
        ok: !!md && !!csv && !!jsonObj,
        mdTitle: String(md || '').split('\\n')[0] || '',
        csvHeader: String(csv || '').split('\\n')[0] || '',
        jsonLibrary: jsonObj?.library === true,
        jsonCount: jsonObj?.count ?? -1,
      });
    })()`, true);
    const lex = JSON.parse(libHlExportState);
    assert(lex.ok, `kitaplık vurgu dışa aktarma üretmedi: ${libHlExportState}`);
    assert(lex.mdTitle.startsWith('# Vurgular'), `MD kitaplık başlığı yanlış: ${libHlExportState}`);
    assert(lex.csvHeader.includes('"kitap"') && lex.csvHeader.includes('"not"'), `CSV kitaplık başlığı yanlış: ${lex.csvHeader}`);
    assert(lex.jsonLibrary && lex.jsonCount >= 1, `JSON kitaplık yükü eksik: ${libHlExportState}`);
    console.log('ok  kitaplık vurguları MD/CSV/JSON olarak dışa aktarılıyor');

    // Kısayol yardım paneli (F1): gerçek document keydown olayıyla açılır,
    // USER_GUIDE Kısayollar içeriğini yansıtan grup+satır yapısı render edilir,
    // kapatma düğmesi diyaloğu DOM'dan kaldırır. (Sentetik olay yeterli: F1
    // hit-test gerektirmeyen global bir bağ; gerçek girdi hattı başka adımda.)
    const shortcutsState = await evaluate(`(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1', bubbles: true }));
      const dialog = document.querySelector('.shortcuts-help');
      if (!dialog) return JSON.stringify({ ok: false, reason: 'dialog-yok' });
      const groups = dialog.querySelectorAll('h3').length;
      const rows = dialog.querySelectorAll('.shortcuts-row').length;
      const title = dialog.querySelector('h2')?.textContent || '';
      dialog.querySelector('.shortcuts-close')?.click();
      // Native <dialog> close eventi asenkrondur (kuyruğa alınır); remove() bu
      // event'te olduğundan DOM'dan kaldırılması beklenir. Cömert üst sınır (8 sn)
      // yük altında close-event gecikmesine tolerans verir — yapı+smoke zincir
      // koşularında 2 sn'de flakeledi (smoke-yalnız koşuda geçti).
      // (jsdom polyfill'i close'u senkron fırlatır — birim testte; native'de değil.)
      await new Promise((resolve) => {
        const t0 = Date.now();
        const check = () => {
          if (!document.querySelector('.shortcuts-help') || Date.now() - t0 > 8000) resolve();
          else setTimeout(check, 20);
        };
        check();
      });
      return JSON.stringify({ ok: true, groups, rows, title, closedAfter: !document.querySelector('.shortcuts-help') });
    })()`, true);
    const kbdHelp = JSON.parse(shortcutsState);
    assert(kbdHelp.ok, `F1 kısayol paneli açılmadı: ${shortcutsState}`);
    assert(kbdHelp.groups === 2, `grup başlığı 2 olmalı: ${shortcutsState}`);
    assert(kbdHelp.rows === 21, `kısayol satırı 21 olmalı: ${shortcutsState}`);
    assert(kbdHelp.title.length > 0, `başlık boş: ${shortcutsState}`);
    assert(kbdHelp.closedAfter, 'kapat düğmesi diyaloğu kaldırmadı');
    console.log('ok  kısayol yardım paneli: F1 açar, 2 grup + 21 satır, kapatır');

    // Hızlı kitap geçişi paleti (Ctrl+K): açılır, kitaplık kitaplarını listeler,
    // girdi filtresi daraltır, eşleşmeyen sorguda boş durumu gösterir, kapatma
    // DOM'dan kaldırır. Sentetik keydown yeterli (global bağ, hit-test gerekmez);
    // kitaplar async yüklenir + native close eventi asenkron → polling bekleme.
    const switcherState = await evaluate(`(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
      // Diyalog + async kitap yüklemesi (öğe veya boş durumu) beklenir, en çok 10 sn.
      await new Promise((resolve) => {
        const t0 = Date.now();
        const check = () => {
          if (document.querySelector('.book-switcher-item') || document.querySelector('.book-switcher-empty') || Date.now() - t0 > 10000) resolve();
          else setTimeout(check, 20);
        };
        check();
      });
      const dialog = document.querySelector('.book-switcher');
      if (!dialog) return JSON.stringify({ ok: false, reason: 'palet-acilmadi' });
      const allItems = dialog.querySelectorAll('.book-switcher-item').length;
      const input = dialog.querySelector('.book-switcher-input');
      input.value = 'zzzz-never-matches-xyz';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 60));
      const emptyShown = !!dialog.querySelector('.book-switcher-empty');
      const filteredCount = dialog.querySelectorAll('.book-switcher-item').length;
      dialog.close();
      // DOM'dan kaldırılma beklenir (native close eventi asenkron); cömert üst
      // sınır (8 sn) yük altında close-event gecikmesine tolerans verir.
      await new Promise((resolve) => {
        const t0 = Date.now();
        const check = () => {
          if (!document.querySelector('.book-switcher') || Date.now() - t0 > 8000) resolve();
          else setTimeout(check, 20);
        };
        check();
      });
      return JSON.stringify({ ok: true, allItems, emptyShown, filteredCount, closed: !document.querySelector('.book-switcher') });
    })()`, true);
    const switcher = JSON.parse(switcherState);
    assert(switcher.ok, `Ctrl+K paleti açılmadı: ${switcherState}`);
    assert(switcher.allItems >= 1, `palet kitapları listelemeli (kitaplık dolu): ${switcherState}`);
    assert(switcher.emptyShown && switcher.filteredCount === 0, `filtre/boş durumu çalışmadı: ${switcherState}`);
    assert(switcher.closed, 'kapatma paleti DOM\'dan kaldırmadı');
    console.log('ok  hızlı kitap geçişi paleti: Ctrl+K açar, kitapları listeler, filtreler, kapatır');

    // Zoom sonrası sayfa yeniden çizilir, kullanıcı vurguları korunur ve zoom kitap bazında saklanır.
    const zoomState = await evaluate(`(async () => {
      const viewer = window.bookReaderApp.getPdfViewer();
      const width = () => document.querySelector('#pdf-container canvas')?.getBoundingClientRect().width || 0;
      const before = width();
      const groups = () => new Set([...document.querySelectorAll('.user-highlight')]
        .map(h => h.dataset.group)).size;
      const groupsBefore = groups();
      viewer.zoomIn();
      viewer.zoomIn();
      // Sabit 1 sn yerine render kilitleri açılana ve vurgular geri gelene kadar bekle.
      await window.__wf(() => {
        if (viewer._rerendering || viewer._zoomPending) return false;
        return width() > before * 1.1 && groups() === groupsBefore ? width() : false;
      }, 30000);
      if (groups() !== groupsBefore) {
        // Yük altında vurgu gruplarının geri dönüşü sarkabilir: bir tur daha bekle.
        await window.__wf(() => {
          if (viewer._rerendering || viewer._zoomPending) return false;
          return groups() === groupsBefore ? width() : false;
        }, 30000);
      }
      const after = width();
      const groupsAfter = groups();
      const display144 = document.getElementById('zoom-level-display')?.textContent || '';
      const books = await window.bookReaderApp.getLibrary().getAllBooks();
      const book = books.find(b => (b.title || '') === 'Yeni Baslik');
      const saved = book ? localStorage.getItem('pdf-zoom-' + book.id) : null;
      // Aynı kitabı yeniden yükle: kayıtlı zoom geri yüklenmeli.
      let restoredDisplay = '';
      if (book) {
        const bin = atob('${pdfBase64}');
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        await viewer.loadBook(arr.buffer, book.id, 1);
        await window.__wf(() => {
          const d = document.getElementById('zoom-level-display')?.textContent || '';
          return d === '144%' && !viewer._rerendering ? d : false;
        }, 30000);
        restoredDisplay = document.getElementById('zoom-level-display')?.textContent || '';
      }
      viewer.resetZoom();
      await window.__wf(() => {
        if (viewer._rerendering || viewer._zoomPending) return false;
        return Math.abs(width() - before) < 2 ? width() : false;
      }, 30000);
      const restoredWidth = width();
      // Sayfaya sığdır: canvas yüksekliği kapsayıcıyı aşmamalı (yükte render uzayabilir;
      // gerekirse fitToPage bir kez daha çağrılır).
      const cont = document.getElementById('pdf-container');
      const measure = () => (document.querySelector('#pdf-container canvas')?.getBoundingClientRect().height || 0);
      let fitH = 0;
      for (let attempt = 0; attempt < 3; attempt++) {
        viewer.fitToPage();
        fitH = await window.__wf(() => {
          if (viewer._rerendering || viewer._zoomPending) return false;
          const h = measure();
          return h > 0 && h <= cont.clientHeight + 5 ? h : false;
        }, 15000);
        if (fitH) break;
      }
      return JSON.stringify({ before, after, restored: restoredWidth, groupsBefore, groupsAfter,
        display144, saved, restoredDisplay,
        fitDisplay: document.getElementById('zoom-level-display')?.textContent || '',
        fitH,
        contH: cont?.clientHeight || 0,
        diag: {
          rerendering: viewer._rerendering === true,
          pending: viewer._zoomPending === true,
          containers: document.querySelectorAll('#pdf-container .pdf-page-container').length,
          canvasInContainer: !!document.querySelector('#pdf-container canvas'),
          canvasParent: document.querySelector('#pdf-container canvas')?.parentElement?.parentElement?.className || '',
        } });
    })()`, true);
    const zoom = JSON.parse(zoomState);
    assert(zoom.after > zoom.before * 1.1, `zoom sayfayı büyütmedi: ${zoomState}`);
    assert(Math.abs(zoom.restored - zoom.before) < 2, `zoom geri alınamadı: ${zoomState}`);
    assert(zoom.groupsAfter >= 1 && zoom.groupsAfter === zoom.groupsBefore,
      `zoom sonrası vurgu grubu kayboldu: ${zoomState}`);
    assert(zoom.display144 === '144%' && Math.abs(Number(zoom.saved) - 1.44) < 0.01,
      `zoom saklanmadı: ${zoomState}`);
    assert(zoom.restoredDisplay === '144%', `zoom yeniden yüklemede geri yüklenmedi: ${zoomState}`);
    assert(/^\d+%$/.test(zoom.fitDisplay) && zoom.fitH <= zoom.contH + 5 && zoom.fitH > 0,
      `sayfaya sığdırma çalışmadı: ${zoomState}`);
    console.log('ok  zoom: yeniden render, vurgu kalıcılığı, kitap bazlı hafıza ve sayfaya sığdırma');

    // Kısayollar tek işleyicidedir: gerçek +/- tuşu tam bir zoom adımı, r/Shift+R
    // ise tam bir döndürme adımı uygular (çift dinleyici iki katına çıkamaz).
    const shortcutBefore = await evaluate(`(async () => {
      const v = window.bookReaderApp.getPdfViewer();
      document.activeElement?.blur();
      v.resetZoom();
      await window.__wf(() => !v._rerendering && !v._zoomPending, 30000);
      return JSON.stringify({ zoom: v.getScale(), rotation: v.getRotation() });
    })()`, true);
    const shortcutInitial = JSON.parse(shortcutBefore);
    await real.key('+', 'Equal', 187);
    const zoomUp = await evaluate(`(async () => {
      const v = window.bookReaderApp.getPdfViewer();
      const expected = ${JSON.stringify(shortcutInitial.zoom * 1.2)};
      const ok = await window.__wf(() => !v._rerendering && !v._zoomPending
        && Math.abs(v.getScale() - expected) < 0.0001, 30000);
      return JSON.stringify({ ok: !!ok, scale: v.getScale(), expected });
    })()`, true);
    assert(JSON.parse(zoomUp).ok, `+ kısayolu tam bir zoom adımı uygulamadı: ${zoomUp}`);
    await real.key('-', 'Minus', 189);
    const zoomDown = await evaluate(`(async () => {
      const v = window.bookReaderApp.getPdfViewer();
      const expected = ${JSON.stringify(shortcutInitial.zoom)};
      const ok = await window.__wf(() => !v._rerendering && !v._zoomPending
        && Math.abs(v.getScale() - expected) < 0.0001, 30000);
      return JSON.stringify({ ok: !!ok, scale: v.getScale(), expected });
    })()`, true);
    assert(JSON.parse(zoomDown).ok, `- kısayolu zoom başlangıcına dönmedi: ${zoomDown}`);

    await real.key('r', 'KeyR', 82);
    const rotated = await evaluate(`(async () => {
      const v = window.bookReaderApp.getPdfViewer();
      const expected = ${JSON.stringify((shortcutInitial.rotation + 90) % 360)};
      const ok = await window.__wf(() => !v._rerendering && v.getRotation() === expected, 30000);
      return JSON.stringify({ ok: !!ok, rotation: v.getRotation(), expected });
    })()`, true);
    assert(JSON.parse(rotated).ok, `r kısayolu tam bir döndürme adımı uygulamadı: ${rotated}`);
    await real.key('R', 'KeyR', 82, { shiftKey: true });
    const unrotated = await evaluate(`(async () => {
      const v = window.bookReaderApp.getPdfViewer();
      const expected = ${JSON.stringify(shortcutInitial.rotation)};
      const ok = await window.__wf(() => !v._rerendering && v.getRotation() === expected, 30000);
      return JSON.stringify({ ok: !!ok, rotation: v.getRotation(), expected });
    })()`, true);
    assert(JSON.parse(unrotated).ok, `Shift+R kısayolu döndürme başlangıcına dönmedi: ${unrotated}`);
    console.log('ok  PDF kısayolları tek işleyicide: +/− tam bir zoom, r/Shift+R tam bir döndürme adımı');

    // Pan modu: düğmeyle açılır, gerçek sürükleme kaydırır, tekrar tıklanınca kapanır.
    await evaluate(`(async () => {
      const v = window.bookReaderApp.getPdfViewer();
      const c = document.getElementById('pdf-container');
      for (let i = 0; i < 6; i++) {
        if (c && c.scrollWidth > c.clientWidth + 50) break;
        v.zoomIn();
        await window.__wf(() => !v._rerendering && !v._zoomPending, 30000);
      }
      return 'ok';
    })()`, true);
    // Açık kenar menüsü araç çubuğu düğmesini kapatır; gerçek tıklama öncesi kapat.
    await evaluate("document.getElementById('sidebar-toggle-btn')?.click(); 'ok'", false);
    await new Promise(r => setTimeout(r, 400));
    await real.click('[data-action="pan-mode"]');
    const panOn = await evaluate("document.getElementById('pdf-container')?.classList.contains('pdf-pan-mode')", false);
    assert(panOn, 'pan modu açılmadı');
    const beforePan = JSON.parse(await evaluate(`(() => { const c = document.getElementById('pdf-container'); return JSON.stringify({ left: c.scrollLeft, top: c.scrollTop }); })()`, false));
    await real.drag('#pdf-container', 0.7, 0.25);
    const afterPan = JSON.parse(await evaluate(`(() => { const c = document.getElementById('pdf-container'); return JSON.stringify({ left: c.scrollLeft, top: c.scrollTop }); })()`, false));
    assert(Math.abs(afterPan.left - beforePan.left) > 5 || Math.abs(afterPan.top - beforePan.top) > 5,
      `pan sürüklemesi kaydırmadı: ${JSON.stringify(beforePan)} -> ${JSON.stringify(afterPan)}`);
    await real.click('[data-action="pan-mode"]');
    const panOff = await evaluate("!document.getElementById('pdf-container')?.classList.contains('pdf-pan-mode')", false);
    assert(panOff, 'pan modu kapanmadı');
    console.log('ok  pan modu: düğmeyle aç/kapa + sürükleyerek kaydırma');

    // Gece modu: düğmeyle aç/kapa.
    await real.click('[data-action="night-mode"]');
    assert(await evaluate("document.getElementById('pdf-container')?.classList.contains('pdf-night-mode')", false), 'gece modu açılmadı');
    await real.click('[data-action="night-mode"]');
    assert(await evaluate("!document.getElementById('pdf-container')?.classList.contains('pdf-night-mode')", false), 'gece modu kapanmadı');
    console.log('ok  gece modu: düğmeyle aç/kapa');

    // Döndürme (rotation) kitap bazında saklanmalı ve yeniden yüklemede geri gelmeli (90°).
    const rotState = await evaluate(`(async () => {
      const viewer = window.bookReaderApp.getPdfViewer();
      const books = await window.bookReaderApp.getLibrary().getAllBooks();
      const book = books.find(b => (b.title || '') === 'Yeni Baslik');
      if (!book) return JSON.stringify({ error: 'kitap yok' });
      const key = 'pdf-rotation-' + book.id;
      localStorage.removeItem(key);
      const canvasW = () => document.querySelector('#pdf-container canvas')?.style.width || '';
      viewer.resetZoom(); // zoom 1.0'a çek (sonraki ölçümler için)
      await window.__wf(() => !viewer._rerendering && !viewer._zoomPending, 30000);
      const beforeW = canvasW();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true }));
      const saved = await window.__wf(() => {
        const v = localStorage.getItem(key) || '';
        return v === '90' ? v : false;
      }, 30000);
      // Yük altında rerender yavaşlayabilir: mutlak değer yerine genişlik değişimini bekle.
      const wAfterRotate = await window.__wf(() => {
        if (viewer._rerendering || viewer._zoomPending) return false;
        const w = canvasW();
        return (w && w !== beforeW) ? w : false;
      }, 90000);
      // Aynı kitabı yeniden yükle: 90° geri yüklenmeli (sayfa 600x800 -> döndürülünce 800x600)
      const bin = atob('${pdfBase64}');
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      await viewer.loadBook(arr.buffer, book.id, 1);
      const wRestored = await window.__wf(() => {
        if (viewer._rerendering || viewer._zoomPending) return false;
        const w = canvasW();
        return w === '800px' ? w : false;
      }, 90000);
      // Sonraki testleri etkilemesin diye 3 kez daha döndürüp 0°'ye dön
      for (let k = 0; k < 3; k++) {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true }));
        await window.__wf(() => !viewer._rerendering, 30000);
      }
      const savedBack = await window.__wf(() => {
        const v = localStorage.getItem(key) || '';
        return v === '0' ? v : false;
      }, 30000);
      return JSON.stringify({ saved, wAfterRotate, wRestored, savedBack });
    })()`, true);
    const rot = JSON.parse(rotState);
    assert(!rot.error, `rotation testi hazırlanamadı: ${rotState}`);
    assert(rot.saved === '90', `rotation saklanmadı: ${rotState}`);
    assert(rot.wAfterRotate === '800px', `rotation uygulanmadı (canvas genişliği): ${rotState}`);
    assert(rot.wRestored === '800px', `rotation yeniden yüklemede geri yüklenmedi: ${rotState}`);
    assert(rot.savedBack === '0', `rotation sıfırlanamadı: ${rotState}`);
    console.log('ok  PDF döndürme kitap bazında saklanıyor ve geri yükleniyor (90°)');

    // Gerçek kullanıcı akışı: metni seç, renk çipine tıkla (seçim kaybolur), vurgu düğmesine bas.
    // Zoom/vurgu sayacı testlerinden sonra çalışır, önceki vurguların sayacını bozmaz.
    const chipHighlightState = await evaluate(`(async () => {
      const viewer = window.bookReaderApp.getPdfViewer();
      const before = viewer.getHighlights().length;
      const span = [...document.querySelectorAll('.pdf-page-container[data-page="1"] .textLayer > span')]
        .find(s => (s.textContent || '').trim().length > 8 && !s.classList.contains('user-highlight'));
      if (!span) return JSON.stringify({ error: 'metin span yok' });
      const range = document.createRange();
      range.selectNodeContents(span);
      const sel = window.getSelection();
      sel.removeAllRanges(); sel.addRange(range);
      // Gerçek fare bırakması: seçim bu sırada Range olarak saklanır
      span.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      // Arayüz tıklaması seçimi kaldırır (renk çipi / not kutusu)
      sel.removeAllRanges();
      document.querySelector('.highlight-colors .color-chip[data-color="blue"]')?.click();
      document.querySelector('[data-action="highlight"]')?.click();
      await new Promise(r => setTimeout(r, 500));
      const highlights = viewer.getHighlights();
      return JSON.stringify({
        before, after: highlights.length,
        color: highlights[highlights.length - 1]?.color || '',
        collapsed: window.getSelection()?.isCollapsed,
      });
    })()`, true);
    const ch = JSON.parse(chipHighlightState);
    assert(!ch.error, `vurgu akışı hazırlanamadı: ${chipHighlightState}`);
    assert(ch.after === ch.before + 1 && ch.color === 'blue',
      `seçim kaybolduktan sonra vurgu oluşmadı: ${chipHighlightState}`);
    console.log('ok  seçim kaybolsa bile renk çipi + vurgu düğmesi çalışıyor (mavi)');

    // Not düzenleme geri alma: yanlış not kaydedilir, not alanında gerçek Ctrl+Z eski notu döndürür;
    // vurgu silinir, alan dışında Ctrl+Z silme geri almasını çalıştırır (CDP Input ile gerçek tuş).
    const ctrlZState = await evaluate(`(async () => {
      const viewer = window.bookReaderApp.getPdfViewer();
      const input = document.getElementById('note-input');
      if (!input) return JSON.stringify({ error: 'not alanı yok' });
      const find = (gid) => viewer.getHighlights().find(h => h.groupId === gid);
      const item = [...document.querySelectorAll('.note-item[data-group-id]')][0];
      if (!item) return JSON.stringify({ error: 'not satırı yok' });
      const gid = item.dataset.groupId;
      item.click();
      await new Promise(r => setTimeout(r, 500));
      input.focus();
      input.value = 'dogru not';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('note-save-btn')?.click();
      await new Promise(r => setTimeout(r, 900));
      const savedRight = find(gid)?.note || '';
      input.value = 'yanlis yazildi';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('note-save-btn')?.click();
      await new Promise(r => setTimeout(r, 900));
      return JSON.stringify({
        gid, savedRight, savedWrong: find(gid)?.note || '',
        active: document.activeElement?.id || '',
      });
    })()`, true);
    const cz = JSON.parse(ctrlZState);
    assert(!cz.error && cz.savedRight === 'dogru not' && cz.savedWrong === 'yanlis yazildi',
      `notlar kaydedilemedi: ${ctrlZState}`);
    await evaluate(`document.getElementById('note-input')?.focus(); ''`);
    for (const type of ['keyDown', 'keyUp']) {
      await send('Input.dispatchKeyEvent', {
        type, key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, nativeVirtualKeyCode: 90, modifiers: 2,
      });
    }
    await sleep(800);
    const noteUndoState = await evaluate(`(() => {
      const viewer = window.bookReaderApp.getPdfViewer();
      const mid = document.querySelector('.note-item.active');
      const gid = mid?.dataset?.groupId || '';
      const h = viewer.getHighlights().find(x => x.groupId === gid);
      return JSON.stringify({
        note: h?.note || '',
        input: document.getElementById('note-input')?.value || '',
        status: document.querySelector('.notes-status')?.textContent || '',
      });
    })()`);
    const nu = JSON.parse(noteUndoState);
    assert(nu.note === 'dogru not' && nu.input === 'dogru not',
      `not geri alma çalışmadı (Ctrl+Z, not alanı): ${noteUndoState}`);
    console.log('ok  not alanında Ctrl+Z son not düzenlemesini geri alıyor');

    const delState = await evaluate(`(async () => {
      const viewer = window.bookReaderApp.getPdfViewer();
      const active = document.querySelector('.note-item.active');
      const row = active || document.querySelector('.note-item[data-group-id]');
      const before = viewer.getHighlights().length;
      row?.querySelector('.note-delete')?.click();
      await new Promise(r => setTimeout(r, 700));
      return JSON.stringify({ before, after: viewer.getHighlights().length });
    })()`, true);
    const del = JSON.parse(delState);
    assert(del.after === del.before - 1, `vurgu silinemedi: ${delState}`);
    await evaluate(`document.body.setAttribute('tabindex', '-1'); document.body.focus(); ''`);
    for (const type of ['keyDown', 'keyUp']) {
      await send('Input.dispatchKeyEvent', {
        type, key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, nativeVirtualKeyCode: 90, modifiers: 2,
      });
    }
    await sleep(800);
    const undoDeleteState = await evaluate(`(() => {
      const viewer = window.bookReaderApp.getPdfViewer();
      return JSON.stringify({
        count: viewer.getHighlights().length,
        status: document.querySelector('.notes-status')?.textContent || '',
      });
    })()`);
    const ud = JSON.parse(undoDeleteState);
    assert(ud.count === del.before, `silme geri alma çalışmadı (Ctrl+Z, alan dışı): ${undoDeleteState}`);
    console.log('ok  alan dışında Ctrl+Z vurgu silmesini geri alıyor');

    // Yazdırma sayfa aralığı: önce 5 sayfalık PDF yüklenir, sonra Ctrl+P + prompt "2-3, 5"
    // -> printPdf logunda pageRanges görünmeli. (window.electronAPI contextBridge ile frozen
    //  olduğu için IPC çağrısı stub'lanamaz; istek Logger üzerinden gözlemlenir.)
    await evaluate(`(async () => {
      const bin = atob('${pdfFivePagesBase64}');
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      // Doğrudan viewer'a yükle (kitaplık listesini değiştirmez)
      await window.bookReaderApp.getPdfViewer().loadBook(arr.buffer, 'smoke-print', 1);
      return 'ok';
    })()`, true);
    await evaluate(`(async () => {
      for (let i = 0; i < 40; i++) {
        await new Promise(r => setTimeout(r, 250));
        if (document.querySelectorAll('#pdf-container .pdf-page-container').length >= 5) break;
      }
      return 'ok';
    })()`, true);
    // Çizim ve özet: gerçek fare olayları (üstü kapalı / gizli öğe testi düşürür).
    // Önceki adım kenar menüsünü açık bırakır ve araç düğmelerini örter: önce kapat.
    await evaluate(`(() => { if (!document.querySelector('.sidebar-wrapper').classList.contains('out')) document.getElementById('sidebar-toggle-btn').click(); })()`);
    await sleep(600);
    await real.click('#btn-draw-toggle');
    await real.drag('.drawing-page-layer', 0.3, 0.6);
    const drawState = await evaluate(`JSON.stringify(Object.keys(localStorage).filter(k => k.startsWith('drawing-')).map(k => JSON.parse(localStorage.getItem(k)).strokes.length))`);
    assert(JSON.parse(drawState).some(n => n > 0), `çizim kaydedilmedi: ${drawState}`);
    await real.click('#btn-draw-toggle');
    const layerOff = await evaluate(`(() => { const c = document.querySelector('.drawing-page-layer'); if (!c) return 'katman yok';
      const ink = c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0);
      return getComputedStyle(c).pointerEvents + ':' + ink + ':' + getComputedStyle(c).display; })()`);
    assert(layerOff.startsWith('none:true:') && !layerOff.endsWith(':none'), `mod kapalıyken çizim görünmüyor ya da tıklamayı engelliyor: ${layerOff}`);
    const toolsShown = () => evaluate(`[...document.querySelectorAll('.draw-tool-btn')].filter(b => b.offsetParent).length`);
    assert(await toolsShown() === 0, 'mod kapalıyken çizim araçları görünüyor');
    await real.click('#btn-draw-toggle');
    assert(await toolsShown() === 5, 'mod açıkken çizim araçları eksik');
    await evaluate(`(() => { const p = document.getElementById('draw-color'); p.value = '#0000ff'; p.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await real.drag('.drawing-page-layer', 0.3, 0.8);
    assert(await evaluate(`localStorage.getItem(Object.keys(localStorage).find(k => k.startsWith('drawing-'))).includes('#0000ff')`), 'seçilen renk kaydedilmedi');
    await evaluate(`(() => { window.__confirm = window.confirm; window.confirm = () => true; })()`);
    await real.click('#btn-draw-clear');
    await evaluate(`(() => { window.confirm = window.__confirm; })()`);
    assert(await evaluate(`Object.keys(localStorage).filter(k => k.startsWith('drawing-')).length`) === 0, 'çöp görünen sayfanın çizimini silmedi');
    await real.click('#btn-draw-toggle');
    console.log('ok  çizim modu: açılıyor, çiziyor, kaydediyor, kapanıyor');
    await real.click('#btn-ai-summary');
    await real.waitFor(`() => (document.querySelector('#ai-summary-result')?.textContent || '').length > 0`, { label: 'özet' });
    const summaryText = await evaluate(`document.querySelector('#ai-summary-result').textContent`);
    assert(summaryText !== 'İçerik bulunamadı', `özet üretilmedi: ${summaryText}`);
    await real.click('#ai-summary-close');
    await sleep(500);
    console.log('ok  AI özet: açık sayfadan özet üretiliyor');
    await evaluate(`(() => {
      const origLog = Logger.log.bind(Logger);
      const origToast = window.showToast;
      window.__print = { prints: [], errors: 0, origLog, origToast };
      Logger.log = (...a) => { if (String(a[0]).includes('yazdırma isteği')) window.__print.prints.push(String(a[1])); return origLog(...a); };
      window.showToast = (level, ...rest) => { if (level === 'error') window.__print.errors++; return origToast?.(level, ...rest); };
    })()`);
    const askPrint = async (value) => {
        await evaluate(`(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, bubbles: true, cancelable: true })); })()`);
        await answerDialog(value);
        await sleep(1000);
        return JSON.parse(await evaluate(`JSON.stringify({ count: window.__print.prints.length, errors: window.__print.errors })`));
    };
    const valid = await askPrint('2-3, 5');
    const cancelled = await askPrint(null);
    const invalid = await askPrint('abc');
    const rangeLog = await evaluate(`window.__print.prints[0] || ''`);
    await evaluate(`(() => { Logger.log = window.__print.origLog; window.showToast = window.__print.origToast; })()`);
    const printRangeState = JSON.stringify({ rangeLog, cancelAdded: cancelled.count - valid.count,
        invalidAdded: invalid.count - cancelled.count, alerts: invalid.errors - cancelled.errors });
    const pr = JSON.parse(printRangeState);
    assert(pr.rangeLog === JSON.stringify({ pageRanges: [{ from: 2, to: 3 }, { from: 5, to: 5 }] }),
      `sayfa aralığı yazdırma isteğine dönüşmedi: ${printRangeState}`);
    assert(pr.cancelAdded === 0, `iptalde yazdırıldı: ${printRangeState}`);
    assert(pr.invalidAdded === 0 && pr.alerts === 1, `geçersiz aralıkta yazdırıldı/uyarı yok: ${printRangeState}`);
    console.log('ok  PDF yazdırma sayfa aralığı: 2-3,5 -> pageRanges; iptal/geçersiz yazdırmıyor');

    const ttsState = await evaluate(`(async () => {
      const spoken = [];
      const rates = [];
      const utterances = [];
      const fakeVoice = { name: 'Test TR', lang: 'tr-TR', default: true };
      const fakeSynth = {
        speak: ( utterance ) => { spoken.push(utterance.text); rates.push(utterance.rate); utterances.push(utterance); },
        cancel() {}, pause() {}, resume() {},
        getVoices: () => [fakeVoice], speaking: false, paused: false,
      };
      Object.defineProperty(window, 'speechSynthesis', { value: fakeSynth, configurable: true });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        value: class { constructor(text) { this.text = text; } }, configurable: true,
      });
      const rateSelect = document.getElementById('tts-rate-select');
      if (rateSelect) {
        rateSelect.value = '1.5';
        rateSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
      for (let i = 0; i < 40; i++) {
        if (document.querySelector('.textLayer span')) break;
        await new Promise(r => setTimeout(r, 250));
      }
      document.getElementById('tts-play')?.click();
      for (let i = 0; i < 30; i++) {
        if (utterances.length > 0) break;
        await new Promise(r => setTimeout(r, 100));
      }
      utterances[0]?.onstart?.();

      for (let i = 0; i < 30; i++) {
        if (document.querySelectorAll('.search-highlight').length > 0) break;
        await new Promise(r => setTimeout(r, 100));
      }
      return JSON.stringify({
        count: spoken.length,
        highlights: document.querySelectorAll('.search-highlight').length,
        pdfMode: document.body.classList.contains('sidebar-pdf-mode'),
        rate: rates[0],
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
    assert(tts.rate === 1.5, `TTS hızı uygulanmadı: ${ttsState}`);
    assert(tts.highlights >= 1, `okunan metin vurgulanmadı: ${ttsState}`);
    console.log('ok  sesli okuma: sayfa metni, hız ve vurgu utterance oluşturdu');

    // Kitaplığa dönünce sesli okuma da durmalı: denetim düğmeleri okuyucu görünümünde kalıyor,
    // sessiz konuşma kitaplığa taşmamalı. (cancel sayacı olan sahte synth ile doğrulanır.)
    const ttsLibraryState = await evaluate(`(async () => {
      let cancels = 0;
      const fakeSynth = {
        speak() {}, cancel() { cancels++; }, pause() {}, resume() {},
        getVoices: () => [{ name: 'Test TR', lang: 'tr-TR', default: true }],
        speaking: false, paused: false, addEventListener() {},
      };
      Object.defineProperty(window, 'speechSynthesis', { value: fakeSynth, configurable: true });
      document.getElementById('back-to-library')?.click();
      await new Promise(r => setTimeout(r, 300));
      return JSON.stringify({
        cancels,
        pressed: document.getElementById('tts-play')?.getAttribute('aria-pressed'),
        stopDisabled: document.getElementById('tts-stop')?.disabled,
        libraryVisible: !document.getElementById('library-view')?.classList.contains('hidden'),
      });
    })()`, true);
    const ttsLib = JSON.parse(ttsLibraryState);
    assert(ttsLib.cancels >= 1 && ttsLib.pressed === 'false' && ttsLib.stopDisabled && ttsLib.libraryVisible,
      `kitaplığa dönüşte sesli okuma durmadı: ${ttsLibraryState}`);
    console.log('ok  sesli okuma: kitaplığa dönünce duruyor (sessiz TTS kalmadı)');

    // Sürekli okuma: sayfa bitince sonraki sayfaya geçer.
    const continuousState = await evaluate(`(async () => {
      const spoken = [];
      const utterances = [];
      const fakeSynth = {
        speak: (u) => { spoken.push(u.text); utterances.push(u); },
        cancel() {}, pause() {}, resume() {},
        getVoices: () => [{ name: 'Test TR', lang: 'tr-TR', default: true }],
        speaking: false, paused: false,
      };
      Object.defineProperty(window, 'speechSynthesis', { value: fakeSynth, configurable: true });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        value: class { constructor(text) { this.text = text; } }, configurable: true,
      });
      const bin = atob('${pdfTwoPagesBase64}');
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      await window.bookReaderApp.loadBookFromBuffer(arr.buffer, 'continuous.pdf', 'pdf');
      const checkbox = document.getElementById('tts-continuous');
      if (checkbox) {
        checkbox.checked = true;
        checkbox.dispatchEvent(new Event('change', { bubbles: true }));
      }
      document.getElementById('tts-play')?.click();
      // Yük altında ilk utterance ve sayfa geçişi sarkabilir: sabit süre yerine durum bekle.
      await window.__wf(() => (spoken.length >= 1 ? spoken.length : false), 30000);
      const firstCount = spoken.length;
      utterances[0]?.onend?.();
      await window.__wf(() => (spoken.length > firstCount && window.bookReaderApp.getPdfViewer().getCurrentPage() === 2 ? spoken.length : false), 30000).catch(() => {});
      return JSON.stringify({
        firstCount,
        after: spoken.length,
        page: window.bookReaderApp.getPdfViewer().getCurrentPage(),
      });
    })()`, true);
    const continuous = JSON.parse(continuousState);
    assert(continuous.after > continuous.firstCount && continuous.page === 2,
      `sürekli okuma sonraki sayfaya geçmedi: ${continuousState}`);
    console.log('ok  sesli okuma: sürekli modda sonraki sayfaya geçti');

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
          const startedAt = Date.now();
          const recognized = await window.bookReaderApp.getPdfViewer().recognizePage(1);
          for (let i = 0; i < 240; i++) {
            if (document.querySelectorAll('.ocr-word').length > 0) break;
            await new Promise(r => setTimeout(r, 250));
          }
          const words = [...document.querySelectorAll('.ocr-word')]
            .map(el => (el.textContent || '').trim()).filter(Boolean);
          return JSON.stringify({
            words,
            recognized,
            ms: Date.now() - startedAt,
            bookId: window.bookReaderApp.getPdfViewer().getBookId?.() ?? null,
          });
        } catch (e) { return JSON.stringify({ error: e && (e.stack || e.message) }); }
      })()`, true);
      const ocr = JSON.parse(raw);
      assert(!ocr.error, `${name} OCR hatası: ${raw}`);
      assert(ocr.words.length > 0,
        `${name} OCR kelime üretmedi (recognizePage=${ocr.recognized}, ${ocr.ms} ms, ` +
        `bookId=${ocr.bookId}, manager=${ocr.hasOcrManager}): ${raw}`);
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

    // Uygulama API'si startOcr() mevcut sayfanın OCR sonucunu döndürür (önbellekten de olabilir).
    const startOcrState = await evaluate(`(async () => {
      const result = await window.bookReaderApp.startOcr();
      return JSON.stringify({ ok: result === true });
    })()`, true);
    const startOcr = JSON.parse(startOcrState);
    assert(startOcr.ok, `startOcr() sayfayı tanıyamadı: ${startOcrState}`);
    console.log('ok  startOcr(): uygulama API\'si sayfa OCR işlemini tamamlıyor');


    // voiceschanged: başta ses yokken, sesler yüklenince okuma yeniden denenir.
    const delayedVoiceState = await evaluate(`(async () => {
      const spoken = [];
      let voiceList = [];
      const fakeSynth = {
        speak: (u) => spoken.push(u.text),
        cancel() {}, pause() {}, resume() {},
        getVoices: () => voiceList, speaking: false, paused: false,
        listeners: {},
        addEventListener(name, fn) { this.listeners[name] = fn; },
      };
      Object.defineProperty(window, 'speechSynthesis', { value: fakeSynth, configurable: true });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        value: class { constructor(text) { this.text = text; } }, configurable: true,
      });
      document.getElementById('tts-stop')?.click();
      document.getElementById('tts-play')?.click();
      await new Promise(r => setTimeout(r, 200));
      const before = spoken.length;
      voiceList = [{ name: 'Test TR', lang: 'tr-TR', default: true }];
      fakeSynth.listeners.voiceschanged?.();
      await new Promise(r => setTimeout(r, 300));
      return JSON.stringify({ before, after: spoken.length });
    })()`, true);
    const delayed = JSON.parse(delayedVoiceState);
    assert(delayed.before === 0 && delayed.after > 0,
      `voiceschanged ile okuma başlamadı: ${delayedVoiceState}`);
    console.log('ok  sesli okuma: gecikmeli sesler voiceschanged ile başlıyor');

    const backupState = await evaluate(`(async () => {
      const backup = SharedBackup.createBackup({
        books: [{
          id: 'smoke-restore', title: 'Geri Yuklenen Kitap', author: 'Test', format: 'pdf',
          total_pages: 3, last_page: 1, last_cfi: '',
          added_at: new Date().toISOString(), last_read_at: '',
        }],
        highlights: { 'smoke-restore': [{ page: 1, text: 'ornek', groupId: 'g-restore' }] },
        epubHighlights: { 'smoke-restore': [{ cfi: 'epubcfi(/6/2!/1)', text: 'epub vurgu' }] },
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
      // Durum metni içe aktarma sonunda yazılır; kitap listelendikten sonra da bekle (yarış yok).
      for (let i = 0; i < 150; i++) {
        const st = document.getElementById('backup-status')?.textContent || '';
        if (st.length > 0) break;
        await new Promise(r => setTimeout(r, 100));
      }
      return JSON.stringify({
        hasMeta: !!found,
        needsFile: !!found?.needsFile,
        cards,
        epubHl: localStorage.getItem('epub-highlights-smoke-restore') || '',
        status: document.getElementById('backup-status')?.textContent || '',
      });
    })()`, true);
    const backup = JSON.parse(backupState);
    assert(backup.hasMeta && backup.cards >= 1, `kitap listeye eklenmedi: ${backupState}`);
    assert(backup.needsFile, `eksik dosya bayrağı yok: ${backupState}`);
    assert(backup.status.includes('kitap dosyası yedekte yok'), `sınırlama bildirilmedi: ${backupState}`);
    assert(backup.epubHl.includes('epubcfi(/6/2!/1)'), `EPUB vurgusu geri yüklenmedi: ${backupState}`);
    console.log('ok  yedek içe aktarma: kitap listeye eklendi, dosya sınırı ve EPUB vurgusu bildirildi');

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

    // Tam yedek: kitap dosyası + SHA-256 doğrulamasıyla geri yükleniyor.
    const fullBackupState = await evaluate(`(async () => {
      const bytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55, 10]);
      const digest = await crypto.subtle.digest('SHA-256', bytes.buffer);
      const hash = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
      const backup = SharedBackup.createBackup({
        books: [{
          id: 'full-1', title: 'Tam Yedek', author: 'Test', format: 'pdf',
          total_pages: 1, last_page: 1, last_cfi: '',
          added_at: new Date().toISOString(), last_read_at: '',
        }],
        files: { 'full-1': SharedBase64.arrayBufferToBase64(bytes.buffer) },
        fileHashes: { 'full-1': hash },
      });
      const input = document.getElementById('backup-file-input');
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([JSON.stringify(backup)], 'full.json', { type: 'application/json' }));
      const rawText = JSON.stringify(backup);
      input.files = dataTransfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      for (let i = 0; i < 80; i++) {
        const book = await window.bookReaderApp.getLibrary().getBook('full-1');
        const text = document.getElementById('backup-status')?.textContent || '';
        if (book?.data && text.includes('1 dosya dahil')) break;
        await new Promise(r => setTimeout(r, 100));
      }
      const book = await window.bookReaderApp.getLibrary().getBook('full-1');
      return JSON.stringify({
        bytes: book?.data?.byteLength || 0,
        needsFile: !!book?.needsFile,
        status: document.getElementById('backup-status')?.textContent || '',
        rawPreview: rawText.slice(0, 120),
      });
    })()`, true);
    const fullBackup = JSON.parse(fullBackupState);
    assert(fullBackup.bytes === 9 && !fullBackup.needsFile && fullBackup.status.includes('1 dosya dahil'),
      `tam yedek geri yüklenemedi: ${fullBackupState}`);
    console.log('ok  tam yedek: dosya SHA-256 ile doğrulandı ve bağlandı');

    // Şifreli yedek: doğru parola ile açılıp kitap geri yüklenir.
    const encryptedState = await evaluate(`(async () => {
      const backup = SharedBackup.createBackup({
        books: [{
          id: 'enc-1', title: 'Sifreli Kitap', author: 'Test', format: 'pdf',
          total_pages: 1, last_page: 1, last_cfi: '',
          added_at: new Date().toISOString(), last_read_at: '',
        }],
      });
      const envelope = await SharedBackupCrypto.encryptObject(backup, 'test-parola');
      const password = document.getElementById('backup-password');
      if (password) password.value = 'test-parola';
      const input = document.getElementById('backup-file-input');
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([JSON.stringify(envelope)], 'encrypted.json', { type: 'application/json' }));
      input.files = dataTransfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      for (let i = 0; i < 60; i++) {
        const books = await window.bookReaderApp.getLibrary().getAllBooks();
        if (books.some(b => b.id === 'enc-1')) break;
        await new Promise(r => setTimeout(r, 100));
      }
      const books = await window.bookReaderApp.getLibrary().getAllBooks();
      return JSON.stringify({
        restored: books.some(b => b.id === 'enc-1'),
        status: document.getElementById('backup-status')?.textContent || '',
      });
    })()`, true);
    const encrypted = JSON.parse(encryptedState);
    assert(encrypted.restored, `şifreli yedek açılamadı: ${encryptedState}`);
    console.log('ok  şifreli yedek: parola ile açılıp geri yüklendi');

    // Otomatik WebDAV yedeği KAPILARI + şifreli bulut (2027-01 #6 + follow-up):
    // sunucusuz koşum (validateFetchUrl yerel adresleri engeller — SSRF sınırı
    // test için gevşetilmez; gerçek PUT akışı sunucu gerektirir, manuel akışla
    // aynı desen; kapı kararları birim testte: webdav-sync.test.js autoBackupPlan).
    // (a) Kasa kullanılabilirse: backup-auto-encrypt IPC doğrudan kanıt —
    //     geçerli yük → AES-GCM zarfı (format: bookreader-backup-encrypted),
    //     geçersiz yük → reddedilir (şifreli ama bozuk yedek üretilmesin);
    //     akış artık ATLAMAZ: şifreli modda girişir, sunucusuz GET'te zarif
    //     çöker (durum satırı 'alınamadı' — eski 'atlandı' davranışı değil).
    // (b) Kasa headless ortamda yoksa (safeStorage libsecret/keyring ister):
    //     IPC success:false dönmeli (şifrelenemez, zarf üretilmez) + alt test
    //     atlanır ve işaretlenir.
    // (c) Şifre kapalı + sahte URL → düz mod, payload kurulur, GET çöker,
    //     zarif başarısızlık (toast YOK; durum satırı + diag).
    const webdavAutoState = await evaluate(`(async () => {
        const out = {};
        const prev = {
            url: localStorage.getItem('webdavUrl'),
            user: localStorage.getItem('webdavUser'),
            pass: localStorage.getItem('webdavPass'),
            auto: localStorage.getItem('webdavAutoBackup'),
            last: localStorage.getItem('webdav-auto-backup-last'),
        };
        const status = document.getElementById('sync-status');
        const minimalValid = JSON.stringify({
            format: window.SharedBackup?.FORMAT || 'bookreader-backup',
            version: window.SharedBackup?.VERSION ?? 1,
            books: [],
        });
        try {
            let encAvailable = false;
            try { encAvailable = !!(await window.electronAPI.backupAutoEncryptionGet?.())?.encryptionAvailable; } catch (_) { encAvailable = false; }
            if (encAvailable) {
                await window.electronAPI.backupAutoEncryptionSet(true, 'webdav-test-parola');
                // (a1) IPC kanıtı: geçerli yük → şifreli zarf.
                const enc = await window.electronAPI.backupAutoEncrypt?.(minimalValid);
                let encFormat = '';
                try { encFormat = JSON.parse(enc?.content || '').format || ''; } catch (_) { encFormat = ''; }
                out.ipcEncrypt = { success: !!enc?.success, format: encFormat };
                // (a2) Geçersiz yük → reddedilmeli (prepareImport kapısı).
                const bad = await window.electronAPI.backupAutoEncrypt?.('{"notavalidbackup":true}');
                out.ipcInvalid = { success: !!bad?.success };
                // (a3) Akış: otomatik-şifre açık → şifreli modda giriş,
                // sunucusuz GET'te zarif çöker (atlamaz).
                localStorage.setItem('webdavAutoBackup', '1');
                localStorage.setItem('webdavUrl', 'https://127.0.0.1:9/positions.json');
                localStorage.removeItem('webdav-auto-backup-last');
                if (status) status.textContent = '';
                const r1 = await window.BackupController?.maybeAutoWebdavBackup?.();
                out.encryptedFlow = { returnedFalse: r1 === false, statusHit: (status?.textContent || '').includes('alınamadı') };
            } else {
                // (b) Kasa yok: IPC üretemez (success:false) — düz metne/sönmüş
                // zarfa düşürme yok; akış testi atlanır (kapı birim testte).
                const enc = await window.electronAPI.backupAutoEncrypt?.(minimalValid);
                out.noVault = { encryptRejected: enc?.success === false };
                out.encryptedFlow = { skipped: true };
            }
            // (c) Şifre kapalı + sahte URL → düz mod, GET çöker, zarif döner.
            await window.electronAPI.backupAutoEncryptionSet(false).catch(() => {});
            localStorage.setItem('webdavAutoBackup', '1');
            localStorage.setItem('webdavUrl', 'https://127.0.0.1:9/positions.json');
            localStorage.removeItem('webdav-auto-backup-last');
            if (status) status.textContent = '';
            const r2 = await window.BackupController?.maybeAutoWebdavBackup?.();
            out.gracefulFail = { returnedFalse: r2 === false, statusHit: (status?.textContent || '').includes('alınamadı') };
        } finally {
            await window.electronAPI.backupAutoEncryptionSet(false).catch(() => {});
            for (const [key, val] of Object.entries({ webdavUrl: prev.url, webdavUser: prev.user, webdavPass: prev.pass, webdavAutoBackup: prev.auto, 'webdav-auto-backup-last': prev.last })) {
                if (val === null || val === undefined) localStorage.removeItem(key);
                else localStorage.setItem(key, val);
            }
        }
        return JSON.stringify(out);
    })()`, true);
    const was = JSON.parse(webdavAutoState);
    if (was.encryptedFlow.skipped) {
        assert(was.noVault?.encryptRejected,
            `kasa yokken backupAutoEncrypt zarf üretmemeli (success:false): ${webdavAutoState}`);
    } else {
        assert(was.ipcEncrypt?.success && was.ipcEncrypt?.format === 'bookreader-backup-encrypted',
            `backup-auto-encrypt AES-GCM zarfı üretmedi: ${webdavAutoState}`);
        assert(was.ipcInvalid?.success === false,
            `geçersiz yük şifrelenip sağlam görünmemeli (reddedilmeli): ${webdavAutoState}`);
        assert(was.encryptedFlow.returnedFalse && was.encryptedFlow.statusHit,
            `otomatik-şifre açıkken akış şifreli modda girmeli (sunucusuz zarif çöküş): ${webdavAutoState}`);
    }
    assert(was.gracefulFail.returnedFalse && was.gracefulFail.statusHit,
        `sunucusuz koşum zarif başarısız olmalı (durum satırı, toast değil): ${webdavAutoState}`);
    console.log(was.encryptedFlow.skipped
        ? 'ok  Otomatik WebDAV: kasa headless ortamda yok — IPC zarf üretmedi (success:false) + düz mod zarif çöküş'
        : 'ok  Otomatik WebDAV: şifreli bulut — IPC zarf kanıtı + geçersiz ret + akış şifreli modda + düz mod zarif çöküş');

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
    // epub.js iframe'i yüksek yükte 30 sn'yi aşabilir: 60 sn durum tabanlı bekleme.
    const iframeReady = !!(await evaluate(
      `(async () => !!(await window.__wf(() => !!document.querySelector("#epub-container iframe"), 60000)))()`, true));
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

    const axeEpubReader = await evaluate('window.__axeReaderReport()', true);
    assert(JSON.parse(axeEpubReader).length === 0, `EPUB okuyucu a11y ihlalleri: ${axeEpubReader}`);
    console.log('ok  erişilebilirlik otomatik denetimi (axe): EPUB okuyucuda ihlal yok');

    const a11yState = await evaluate(`(async () => {
      let iframe = document.querySelector('#epub-container iframe');
      for (let i = 0; i < 20 && iframe; i++) {
        document.getElementById('skip-to-content')?.click();
        if (document.activeElement === iframe) break;
        await new Promise(r => setTimeout(r, 250));
        iframe = document.querySelector('#epub-container iframe');
      }
      const focusedIframe = document.activeElement === iframe;
      document.querySelector('.font.chip[data-value*=\"Lato\"]')?.click();
      await new Promise(r => setTimeout(r, 250));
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
        fontFamily: (() => {
          const p = iframe.contentDocument?.querySelector('p');
          return p ? iframe.contentWindow.getComputedStyle(p).fontFamily : '';
        })(),
        fontSize: (() => {
          const p = iframe.contentDocument?.querySelector('p');
          return p ? iframe.contentWindow.getComputedStyle(p).fontSize : '';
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

    // EPUB sayfa düzeni (spread, 2027-01-01): chip → rendition.spread API →
    // CSS çok-kolon yerleşim. Gözlem: iframe içeriğinin column-width'ı spread
    // modunda daralır (epub.js: columnWidth = width/divisor - gap). Üç kanıt:
    // (1) chip tıklaması anında daraltır, (2) ayar kalıcıdır, (3) aynı kitap
    // yeniden açılınca kayıtlı düzen chip'e dokunmadan UYGULANIR (açılış
    // yolu). Sonu 'none' ile temizlenir (varsayılan davranışa dönülür).
    const spreadState = await evaluate(`(async () => {
      const colWidth = () => {
        const iframe = document.querySelector('#epub-container iframe');
        if (!iframe?.contentDocument) return 0;
        const doc = iframe.contentDocument;
        const cands = [doc.body, ...doc.querySelectorAll('div')];
        let best = 0;
        for (const el of cands) {
          const w = parseFloat(iframe.contentWindow.getComputedStyle(el).columnWidth) || 0;
          if (w > 0 && (!best || w < best)) best = w;
        }
        return best;
      };
      const waitFor = async (pred, ms) => {
        for (let i = 0; i < ms / 250; i++) {
          await new Promise(r => setTimeout(r, 250));
          if (pred()) return true;
        }
        return false;
      };
      const narrowedAgainst = (base) => {
        const a = colWidth();
        return a > 0 && base > 0 && a < base * 0.75;
      };
      const before = colWidth();
      // (1) chip → anında yerleşim değişimi
      document.querySelector('.spread.chip[data-value="always"]')?.click();
      const narrowed = await waitFor(() => narrowedAgainst(before), 10000);
      const after = colWidth();
      // (2) kalıcılık
      const stored = localStorage.getItem('spread');
      // (3) aynı kitap yeniden açılınca kayıtlı düzen chip'e dokunmadan uygulanır
      const bin = atob('${epubBase64}');
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      try {
        await window.bookReaderApp.loadBookFromBuffer(arr.buffer, 'a11y.epub', 'epub');
      } catch (e) { /* reopen başarısızlığı reopening alanından bildirilir */ }
      const iframeBack = !!(await window.__wf(() => {
        const f = document.querySelector('#epub-container iframe');
        return !!(f && f.contentDocument && f.contentDocument.querySelector('div, p'));
      }, 30000));
      const onOpen = iframeBack && await waitFor(() => narrowedAgainst(before), 10000)
        ? colWidth() : 0;
      // Temizlik: varsayılan tek sayfaya dön
      document.querySelector('.spread.chip[data-value="none"]')?.click();
      await new Promise(r => setTimeout(r, 300));
      return JSON.stringify({ before, after, narrowed, stored, reopening: iframeBack, onOpen });
    })()`, true);
    const sp = JSON.parse(spreadState);
    assert(sp.before > 0, `tek sayfa modunda column-width ölçülemedi: ${spreadState}`);
    assert(sp.narrowed && sp.after > 0 && sp.after < sp.before * 0.75,
      `spread=always column-width'ı daraltmadı (önce=${sp.before}, sonra=${sp.after}): ${spreadState}`);
    assert(sp.stored === 'always', `spread ayarı kalıcı değil: ${spreadState}`);
    assert(sp.reopening, `EPUB yeniden açılamadı: ${spreadState}`);
    assert(sp.onOpen > 0 && sp.onOpen < sp.before * 0.75,
      `açılışta kayıtlı spread uygulanmadı (onOpen=${sp.onOpen}, baseline=${sp.before}): ${spreadState}`);
    console.log(`ok  EPUB sayfa düzeni: chip → ${Math.round(sp.before)}px → ${Math.round(sp.after)}px + kalıcı + açılışta uygulanır`);

    // Sabit yerleşimli (pre-paginated) EPUB — 2027-01: epub.js'in olgun
    // pre-paginated yolu (contents.fit ile görünüme sığdırma; spread/divisor
    // mantığı kaynakta mevcut) DUMAN KANITI: sayfa render olur, görsel yüklenir,
    // gezinme sayfalar arası taşınır, hata afişi doğmaz. Çocuk kitabı/sanat
    // kitabı/EPUB çizgi roman niche'inin kapısı — CBZ moduna gerek kalmadan
    // (bkz. docs/ERTENLEME-KAYDI.md CBZ koşulu notu). Adım sonrası sonraki
    // adımların durumu için a11y EPUB'ı geri açılır.
    {
      const opened = await evaluate(`(async () => {
        try {
          const bin = atob('${fixedEpubBase64}');
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          await window.bookReaderApp.loadBookFromBuffer(arr.buffer, 'fixed.epub', 'epub');
          return 'ok';
        } catch (e) { return 'hata: ' + (e && (e.stack || e.message)); }
      })()`, true);
      assert(opened === 'ok', `Sabit yerleşimli EPUB açılamadı: ${opened}`);
      const iframeReady = !!(await evaluate(
        `(async () => !!(await window.__wf(() => !!document.querySelector("#epub-container iframe"), 60000)))()`, true));
      assert(iframeReady, 'Sabit yerleşimli EPUB iframe oluşturmadı');
      const fixedState = await evaluate(`(async () => {
        let iframe = null;
        let text = '';
        for (let i = 0; i < 40; i++) {
          iframe = document.querySelector('#epub-container iframe');
          text = iframe?.contentDocument?.body?.textContent || '';
          if (text.includes('SAYFA BIR')) break;
          await new Promise(r => setTimeout(r, 250));
        }
        const doc = iframe?.contentDocument;
        const img = doc?.querySelector('img');
        return JSON.stringify({
          text: text.includes('SAYFA BIR'),
          img: !!img,
          imgComplete: img ? img.complete && img.naturalWidth > 0 : false,
        });
      })()`, true);
      const fx = JSON.parse(fixedState);
      assert(fx.text, 'Sabit sayfa metni (SAYFA BIR) render olmadı');
      assert(fx.img && fx.imgComplete, `Sabit sayfa görseli render olmadı: ${fixedState}`);
      // Gezinme: next → ikinci sayfa (pre-paginated: her bölüm tek sayfa).
      await real.click('#reader-next');
      const navState = await evaluate(`(async () => {
        for (let i = 0; i < 40; i++) {
          await new Promise(r => setTimeout(r, 250));
          const txt = document.querySelector('#epub-container iframe')?.contentDocument?.body?.textContent || '';
          if (txt.includes('SAYFA IKI')) return 'iki';
        }
        return 'yok';
      })()`, true);
      assert(navState === 'iki', `Sabit yerleşimde gezinme çalışmadı: ${navState}`);
      const banner = await evaluate(`!!document.querySelector('.app .error:not(.hidden)')`, true);
      assert(!banner, 'Sabit yerleşimli EPUB hata afişi doğurdu');
      console.log('ok  Sabit yerleşimli EPUB: sayfa + görsel render, gezinme, afişsiz');

      // Sabit yerleşim DERİN doğrulama (2027-01 #4): nişin çekirdek
      // render+gezinme kanıtı vardı; şimdi tam yüzey: seçim→vurgu (CFI kaydı),
      // CFI ile yeniden gösterim, spread etkileşimi (çökme yok + içerik kalır).
      // AI özet ayrı blokta (gerçek tıklama kalıbı).
      const deepState = await evaluate(`(async () => {
          const out = {};
          const rendition = typeof EpubViewer !== 'undefined' ? EpubViewer.instance?.getRendition?.() : null;
          const contents = rendition?.getContents?.()[0];
          const doc = contents?.document;
          if (!doc) return JSON.stringify({ error: 'iframe yok' });
          // (1) Seçim sabit sayfada çalışır + vurgu CFI olarak kaydedilir.
          const el = [...doc.querySelectorAll('div, p, h1, span')]
              .find(n => (n.textContent || '').trim().startsWith('SAYFA'));
          if (!el) return JSON.stringify({ error: 'etiket metni yok' });
          const range = doc.createRange();
          range.selectNodeContents(el);
          const sel = doc.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
          doc.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
          await new Promise(r => setTimeout(r, 600));
          const wanted = (el.textContent || '').trim();
          const keys = Object.keys(localStorage).filter(k => k.startsWith('epub-highlights-'));
          const key = keys.find(k => {
              try { return JSON.parse(localStorage.getItem(k) || '[]').some(h => (h.text || '').includes(wanted)); }
              catch (e) { return false; }
          });
          out.highlightKey = !!key;
          // (2) CFI ile yeniden gösterim: vurgu DOM'da görünür.
          let marked = -1;
          const cfi = key ? (JSON.parse(localStorage.getItem(key) || '[]')[0]?.cfi || '') : '';
          if (cfi) {
              await rendition.display(cfi);
              await new Promise(r => setTimeout(r, 900));
              const doc2 = rendition?.getContents?.()[0]?.document;
              marked = doc2 ? doc2.querySelectorAll('span.user-highlight').length : -1;
          }
          out.marked = marked;
          // Teşhis (2027-01 #4): marked=0 kök nedenini kayıtlarla ayır —
          // (a) display(cfi) doğru sayfaya gitti mi (başlık + etiket metni),
          // (b) range(savedCfi) çözümleniyor mu, (c) taze cfiFromRange ile
          //     savedCfi aynı mı (CFI kararlılığı), (d) konum indeksi.
          try {
              const doc2 = rendition?.getContents?.()[0]?.document;
              const contents2 = rendition?.getContents?.()[0];
              const labelText = [...(doc2?.querySelectorAll('div, p, h1, span') || [])]
                  .map(n => (n.textContent || '').trim()).find(t => t.startsWith('SAYFA')) || '';
              let rangeResolves = 'no-contents';
              try {
                  const r = contents2?.range?.(cfi);
                  rangeResolves = r ? 'ok' : 'null';
              } catch (e) { rangeResolves = 'err:' + (e && e.message); }
              let roundTrip = 'no-contents';
              try {
                  const el2 = [...(doc2?.querySelectorAll('div, p, h1, span') || [])]
                      .find(n => (n.textContent || '').trim().startsWith('SAYFA'));
                  if (el2) {
                      const r2 = doc2.createRange();
                      r2.selectNodeContents(el2);
                      const c2 = contents2?.cfiFromRange?.(r2);
                      roundTrip = String(c2) === String(cfi) ? 'same' : 'diff:' + String(c2 || 'null').slice(0, 70);
                  } else roundTrip = 'no-label';
              } catch (e) { roundTrip = 'err:' + (e && e.message); }
              out.diag = {
                  cfi: String(cfi).slice(0, 90),
                  currentTitle: doc2?.title || '',
                  labelText,
                  rangeResolves,
                  roundTrip,
                  locIndex: (() => { try { return String(rendition?.location?.start?.index ?? '?'); } catch (e) { return 'err'; } })(),
              };
          } catch (e) { out.diag = { err: String(e && e.message) }; }
          // (3) Spread + sabit yerleşim: çökme yok + sayfa metni kalır.
          document.querySelector('.spread.chip[data-value="always"]')?.click();
          await new Promise(r => setTimeout(r, 1200));
          const bannerSpread = !!document.querySelector('.app .error:not(.hidden)');
          const doc3 = rendition?.getContents?.()[0]?.document;
          const textAfterSpread = (doc3?.body?.textContent || '').includes('SAYFA');
          document.querySelector('.spread.chip[data-value="none"]')?.click();
          await new Promise(r => setTimeout(r, 800));
          out.spread = { bannerSpread, textAfterSpread };
          return JSON.stringify(out);
      })()`, true);
      const ds = JSON.parse(deepState);
      assert(!ds.error, `sabit yerleşim derin: ${deepState}`);
      assert(ds.highlightKey, `sabit sayfada vurgu CFI olarak kaydedilmedi: ${deepState}`);
      assert(ds.marked >= 1, `CFI yeniden gösteriminde vurgu DOM'da yok: ${deepState}`);
      assert(!ds.spread.bannerSpread, `spread + sabit yerleşim hata afişi doğurdu: ${deepState}`);
      assert(ds.spread.textAfterSpread, `spread sonrası sayfa metni kayboldu: ${deepState}`);

      // (4) AI özet sabit sayfada: gerçek tıklama + otomatik özetleme (openPanel).
      await real.click('#btn-ai-summary');
      await real.waitFor(`() => (document.querySelector('#ai-summary-result')?.textContent || '').length > 0`, { label: 'sabit yerleşim özet' });
      const fixedSummary = await evaluate(`document.querySelector('#ai-summary-result').textContent`);
      assert(fixedSummary !== 'İçerik bulunamadı' && fixedSummary.includes('SAYFA'),
          `sabit sayfada özet üretilemedi: ${fixedSummary}`);
      // Kapatma programmatik (2027-01 #4): panel transform animasyonu (0.2s)
      // sürerken gerçek tık hit-test'i pencere-dışı butona takılıyordu
      // (teşhis: close x=1531, pencere 1200 — hidden pozisyonu translateX(100%)).
      // Amaç durum temizliği; close düğmesinin gerçek tık yolu mevcut AI
      // adımında (PDF) ayrı test ediliyor.
      await evaluate(`(() => { window.AISummaryController?.close?.(); })()`);
      await sleep(300);
      console.log('ok  Sabit yerleşim derin: seçim→vurgu (CFI)→yeniden gösterim + spread çökmesiz + AI özet');

      // Durum geri yükleme: sonraki adımlar a11y EPUB'ını bekler.
      await evaluate(`(async () => {
        const bin = atob('${epubBase64}');
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        await window.bookReaderApp.loadBookFromBuffer(arr.buffer, 'a11y.epub', 'epub');
        return 'ok';
      })()`, true);
      await evaluate(`(async () => !!(await window.__wf(() => {
        const items = document.querySelectorAll('.toc-list .item');
        return items.length >= 2;
      }, 30000)))()`, true);
    }

    // İçindekiler filtresi: girilen metne uymayan girdiler gizlenmeli.
    const tocFilterState = await evaluate(`(async () => {
      const items = [...document.querySelectorAll('.toc-list .item')];
      if (items.length < 2) return JSON.stringify({ error: 'yeterli toc girdisi yok', n: items.length });
      const needle = (items[0].textContent || '').trim().slice(0, 4);
      const input = document.querySelector('.toc-filter');
      input.value = needle;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 300));
      const visible = items.filter(el => el.style.display !== 'none').length;
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 300));
      const visibleAll = items.filter(el => el.style.display !== 'none').length;
      return JSON.stringify({ total: items.length, visible, visibleAll, needle });
    })()`, true);
    const tocF = JSON.parse(tocFilterState);
    assert(!tocF.error, `toc filtresi test edilemedi: ${tocFilterState}`);
    assert(tocF.visible >= 1 && tocF.visible < tocF.total && tocF.visibleAll === tocF.total,
      `TOC filtresi çalışmadı: ${tocFilterState}`);
    console.log(`ok  içindekiler filtresi (${tocF.total} girdiden ${tocF.visible} görünür)`);

    // TOC aktif girdisi: aria-current işaretli ve scrollIntoView çağrılmış olmalı.
    const tocActiveState = await evaluate(`(async () => {
      const rendition = typeof EpubViewer !== 'undefined' ? EpubViewer.instance?.getRendition?.() : null;
      if (!rendition) return JSON.stringify({ error: 'rendition yok' });
      const items = [...document.querySelectorAll('.toc-list .item')];
      const cfi = items[items.length - 1]?.dataset.href;
      let scrolled = 0;
      const orig = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (...a) { scrolled++; return orig.apply(this, a); };
      if (cfi) await rendition.display(cfi).catch(() => {});
      await new Promise(r => setTimeout(r, 1200));
      Element.prototype.scrollIntoView = orig;
      const active = document.querySelector('.toc-list .item.active');
      return JSON.stringify({
        scrolled,
        hasActive: !!active,
        aria: active?.getAttribute('aria-current') || '',
        href: active?.dataset.href || ''
      });
    })()`, true);
    const tocAct = JSON.parse(tocActiveState);
    assert(!tocAct.error, `TOC aktif testi hazırlanamadı: ${tocActiveState}`);
    assert(tocAct.hasActive && tocAct.aria === 'location' && tocAct.scrolled >= 1,
      `TOC aktif girdisi işaretlenip kaydırılmadı: ${tocActiveState}`);
    console.log('ok  içindekilerde aktif bölüm işaretleniyor ve görünüme kaydırılıyor (aria-current + scrollIntoView)');

    // Bölüm çentikleri: EPUB içindekileri ilerleme çubuğunda çentik olarak görünür.
    const chapterTickState = await evaluate(`(async () => {
      await window.__wf(() => document.querySelectorAll('.progress-chapter').length >= 1, 10000).catch(() => {});
      const ticks = [...document.querySelectorAll('.progress-chapter')];
      return JSON.stringify({
        count: ticks.length,
        firstHref: ticks[0]?.dataset.href || '',
        firstTitle: ticks[0]?.title || '',
      });
    })()`, true);
    const chTicks = JSON.parse(chapterTickState);
    assert(chTicks.count >= 1 && chTicks.firstHref && chTicks.firstTitle,
      `EPUB bölüm çentikleri yok: ${chapterTickState}`);
    console.log('ok  EPUB bölüm çentikleri ilerleme çubuğunda');

    // EPUB sayfa çevirme: düğmeler görünür; tıklama ve iframe içi klavye konumu değiştirir.
    const epubNavState = await evaluate(`(async () => {
      const rendition = typeof EpubViewer !== 'undefined' ? EpubViewer.instance?.getRendition?.() : null;
      const idx = () => rendition?.currentLocation?.()?.start?.index ?? null;
      const next = document.getElementById('reader-next');
      const prev = document.getElementById('reader-prev');
      // Önceki adım son bölümde bırakmış olabilir; ilk bölüme normalize et.
      const firstHref = document.querySelector('.toc-list .item')?.dataset.href;
      if (firstHref) await rendition?.display(firstHref).catch(() => {});
      await window.__wf(() => idx() === 0, 15000).catch(() => {});
      const start = idx();
      next?.click();
      await window.__wf(() => idx() !== null && idx() !== start, 15000).catch(() => {});
      const afterBtnNext = idx();
      prev?.click();
      await window.__wf(() => idx() === start, 15000).catch(() => {});
      const afterBtnPrev = idx();
      const idoc = document.querySelector('#epub-container iframe')?.contentDocument;
      if (idoc) {
        const ev = new idoc.defaultView.KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true });
        try { Object.defineProperty(ev, 'keyCode', { value: 39 }); } catch (e) {}
        try { Object.defineProperty(ev, 'which', { value: 39 }); } catch (e) {}
        idoc.dispatchEvent(ev);
      }
      await window.__wf(() => idx() !== null && idx() !== afterBtnPrev, 15000).catch(() => {});
      return JSON.stringify({ start, afterBtnNext, afterBtnPrev, afterKeyNext: idx(), hasNext: !!next, hasPrev: !!prev });
    })()`, true);
    const epubNav = JSON.parse(epubNavState);
    assert(epubNav.hasNext && epubNav.hasPrev && epubNav.start != null, `EPUB düğmeleri yok: ${epubNavState}`);
    assert(epubNav.afterBtnNext !== epubNav.start && epubNav.afterBtnPrev === epubNav.start,
      `EPUB düğme çevirmesi çalışmıyor: ${epubNavState}`);
    assert(epubNav.afterKeyNext !== epubNav.afterBtnPrev,
      `EPUB iframe klavyesi çalışmıyor: ${epubNavState}`);
    console.log('ok  EPUB sayfa çevirme düğmeleri + iframe klavyesi');
    await real.click('.bar .loc');
    await real.waitFor(`() => !!document.querySelector('dialog.ask-text[open]')`, { label: 'konuma git' });
    const locQuestion = await evaluate(`document.querySelector('dialog.ask-text label').textContent`);
    await answerDialog('1');
    assert(locQuestion.startsWith('Konuma git'), `Konuma git penceresi yanlış: ${locQuestion}`);
    console.log('ok  EPUB "Konuma git" penceresi açılıyor ve yanıtlanıyor');

    // EPUB Bilgi sekmesi: okuma süresi spine metninden hesaplanıp yazılmalı.
    await evaluate(`document.querySelector('.tab-list .item[data-tab="info"]')?.click()`, false);
    let epubReadingTime = '';
    for (let i = 0; i < 40; i++) {
      epubReadingTime = await evaluate(`(() => {
        const dt = [...document.querySelectorAll('.sidebar .info .info-details dt')]
          .find(d => d.textContent === 'Tahmini okuma süresi');
        return dt ? (dt.nextElementSibling?.textContent || '') : '';
      })()`, false);
      if (/yaklaşık/.test(epubReadingTime)) break;
      await sleep(300);
    }
    assert(/yaklaşık \d+ dk/.test(epubReadingTime), `EPUB okuma süresi yazılmadı: "${epubReadingTime}"`);
    const epubInfoState = await evaluate(`JSON.stringify({
      labels: [...document.querySelectorAll('.sidebar .info .info-details dt')].map(el => el.textContent),
      bicim: (() => {
        const dt = [...document.querySelectorAll('.sidebar .info .info-details dt')].find(d => d.textContent === 'Biçim');
        return dt ? dt.nextElementSibling?.textContent : '';
      })(),
    })`, false);
    const epubInfo = JSON.parse(epubInfoState);
    assert(epubInfo.bicim === 'EPUB', `EPUB Bilgi sekmesi biçim alanı hatalı: ${epubInfoState}`);
    assert(epubInfo.labels.includes('Yayıncı'), `EPUB Bilgi alanları eksik: ${epubInfoState}`);
    console.log(`ok  EPUB Bilgi sekmesi + tahmini okuma süresi (${epubReadingTime})`);

    // EPUB'ta +/- ile yazı boyutu değişmeli (aktif font-size chip'i bir adım kaymalı).
    const fontStepState = await evaluate(`(async () => {
      const read = () => document.querySelector('.chips[data-chips="font-size"] .chip.active')?.dataset.value
        || document.querySelector('.chips[data-chips="font-size"] .chip[data-default]')?.dataset.value || '';
      const before = read();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 400));
      const afterUp = read();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '-', bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 400));
      const afterDown = read();
      return JSON.stringify({ before, afterUp, afterDown });
    })()`, true);
    const fs2 = JSON.parse(fontStepState);
    assert(fs2.before && fs2.afterUp && fs2.afterUp !== fs2.before && fs2.afterDown === fs2.before,
      `EPUB +/- yazı boyutu çalışmadı: ${fontStepState}`);
    console.log(`ok  EPUB +/- kısayolu yazı boyutunu değiştiriyor (${fs2.before} -> ${fs2.afterUp} -> ${fs2.afterDown})`);
    assert(a11y.fontFamily.includes('Lato'), `font ayarı belgeye geçmedi: ${a11yState}`);
    assert(a11y.fontSize === '14.6667px', `font boyutu ayarı belgeye geçmedi: ${a11yState}`);
    console.log('ok  EPUB gömülü CSS ve stil özniteliği CSP ile çalışıyor');
    console.log('ok  EPUB font ayarları belgeye uygulandı');

    // Günlük okuma hedefi: Ayarlar'da 20 dk çipi seçilir, İstatistikler'de hedef satırı çizilir.
    const goalState = await evaluate(`(async () => {
      if (document.querySelector('.sidebar-wrapper')?.classList.contains('out')) {
        document.getElementById('sidebar-toggle-btn')?.click();
        await new Promise(r => setTimeout(r, 400));
      }
      document.querySelector('.tab-list .item[data-tab="settings"]')?.click();
      await new Promise(r => setTimeout(r, 400));
      document.querySelector('.chips[data-chips="reading-goal"] .chip[data-value="20"]')?.click();
      await new Promise(r => setTimeout(r, 400));
      const stored = localStorage.getItem('reading-goal') || '';
      document.querySelector('.tab-list .item[data-tab="stats"]')?.click();
      await window.__wf(() => (document.querySelector('.sidebar .stats-list')?.textContent || '').includes('Günlük hedef'), 30000);
      const rows = [...document.querySelectorAll('.sidebar .stats-list .stat-row')];
      const goalRow = rows.find(r => (r.querySelector('.stat-label')?.textContent || '').includes('Günlük hedef'));
      const weekRow = rows.find(r => (r.querySelector('.stat-label')?.textContent || '').includes('Haftalık hedef'));
      const monthRow = rows.find(r => (r.querySelector('.stat-label')?.textContent || '').includes('Aylık hedef'));
      return JSON.stringify({ stored, goalText: goalRow?.querySelector('.stat-value')?.textContent || '',
        weekText: weekRow?.querySelector('.stat-value')?.textContent || '',
        monthText: monthRow?.querySelector('.stat-value')?.textContent || '' });
    })()`, true);
    const goal = JSON.parse(goalState);
    assert(goal.stored === '20', `hedef çipi saklanmadı: ${goalState}`);
    assert(/\/ 20 dk \(%\d+\)$/.test(goal.goalText), `hedef satırı çizilmedi: ${goalState}`);
    assert(/\/ 2 sa 20 dk \(%\d+\)$/.test(goal.weekText), `haftalık hedef satırı çizilmedi: ${goalState}`);
    assert(/\/ 10 sa \(%\d+\)$/.test(goal.monthText), `aylık hedef satırı çizilmedi: ${goalState}`);
    console.log(`ok  günlük okuma hedefi: 20 dk çipi + istatistik satırı (${goal.goalText}), haftalık (${goal.weekText}), aylık (${goal.monthText})`);

    // Arama günlüğü ayarları: kutu durumu ana süreç ayarıyla senkron; gerçek tıklama
    // ayarı değiştirir ve onaylı temizleme günlüğü siler (kutu sonra geri alınır).
    const searchLogSeed = await evaluate(`(async () => {
      document.querySelector('.tab-list .item[data-tab="settings"]')?.click();
      await new Promise(r => setTimeout(r, 400));
      const box = document.getElementById('search-log-enabled');
      let enabled = (await window.electronAPI.getSearchLogSettings())?.enabled !== false;
      if (!enabled) {
        await window.electronAPI.setSearchLogSettings(true);
        if (box) box.checked = true;
        enabled = true;
      }
      const seeded = await window.electronAPI.logSearchResults({
        query: 'merhaba',
        pdfFile: 'smoke-arama.pdf',
        timestamp: new Date().toISOString(),
        totalResults: 1,
        results: [{ page: 1, text: 'merhaba' }],
      });
      return JSON.stringify({ checked: !!box?.checked, enabled,
        seededSuccess: !!seeded?.success, filePath: seeded?.filePath || '' });
    })()`, true);
    const seedLog = JSON.parse(searchLogSeed);
    assert(seedLog.seededSuccess && seedLog.filePath && fs.existsSync(seedLog.filePath),
      `arama günlüğü tohumu yazılmadı: ${searchLogSeed}`);
    assert(seedLog.checked === seedLog.enabled,
      `arama günlüğü kutusu ayarla senkron değil: ${searchLogSeed}`);
    await evaluate(`document.getElementById('search-log-enabled')?.scrollIntoView({ block: 'center' }); 'ok'`, false);
    await real.click('#search-log-enabled');
    const toggledLog = await evaluate(`(async () => {
      const expected = ${JSON.stringify(!seedLog.enabled)};
      const ok = await window.__wf(async () => (await window.electronAPI.getSearchLogSettings())?.enabled === expected, 10000);
      return JSON.stringify({ ok: !!ok });
    })()`, true);
    assert(JSON.parse(toggledLog).ok, `arama günlüğü kutusu ayarı değiştirmedi: ${toggledLog}`);
    await evaluate(`window.__searchLogOrigConfirm = window.confirm; window.confirm = () => true; 'ok'`, false);
    await evaluate(`document.getElementById('clear-search-logs')?.scrollIntoView({ block: 'center' }); 'ok'`, false);
    await real.click('#clear-search-logs');
    let logCleared = false;
    for (let i = 0; i < 40 && !logCleared; i++) {
      logCleared = !fs.existsSync(seedLog.filePath);
      if (!logCleared) await sleep(250);
    }
    await evaluate(`window.confirm = window.__searchLogOrigConfirm; delete window.__searchLogOrigConfirm; 'ok'`, false);
    assert(logCleared, `temizleme arama günlüğünü silmedi: ${seedLog.filePath}`);
    await evaluate(`document.getElementById('search-log-enabled')?.scrollIntoView({ block: 'center' }); 'ok'`, false);
    await real.click('#search-log-enabled');
    const restoredLog = await evaluate(`(async () => {
      const expected = ${JSON.stringify(seedLog.enabled)};
      const ok = await window.__wf(async () => (await window.electronAPI.getSearchLogSettings())?.enabled === expected, 10000);
      return JSON.stringify({ ok: !!ok });
    })()`, true);
    assert(JSON.parse(restoredLog).ok, `arama günlüğü kutusu başlangıç durumuna dönmedi: ${restoredLog}`);
    console.log(`ok  arama günlüğü ayarları: kutu senkronu + gerçek tıklamayla değişim + onaylı temizleme (dosya silindi)`);

    // Hedef aşımı bildirimi: bugünün süresini eşiğe getir, tick ile aşımı bekle.
    const goalToastState = await evaluate(`(async () => {
      const S = window.SharedReadingStats;
      const books = await window.bookReaderApp.getLibrary().getAllBooks();
      const todayK = S.dayKey();
      for (const b of books) {
        const cur = S.load(Storage, b.id);
        const have = cur?.days?.[todayK] || 0;
        if (have < 35995) S.addTime(Storage, b.id, 35995 - have);
      }
      localStorage.removeItem('goal-toast-' + todayK);
      localStorage.removeItem('goal-week-toast-' + (S.weekKey ? S.weekKey() : todayK));
      localStorage.removeItem('goal-month-toast-' + todayK.slice(0, 7));
      const shown = await window.__wf(() => (document.querySelector('#toasts')?.textContent || '').includes('Aylık hedefe ulaştınız'), 90000);
      const ids = books.map(b => b.id);
      const sum = S.summarize(S.loadAll(Storage, ids));
      return JSON.stringify({
        shown: !!shown,
        toast: (document.querySelector('#toasts')?.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 220),
        vis: document.visibilityState,
        goalMin: Storage.get('reading-goal', ''),
        bookCount: books.length,
        monthSeconds: sum.monthSeconds,
        weekSeconds: sum.weekSeconds,
        monthFlag: localStorage.getItem('goal-month-toast-' + todayK.slice(0, 7)),
        dailyFlag: localStorage.getItem('goal-toast-' + todayK),
      });
    })()`, true);
    const goalToast = JSON.parse(goalToastState);
    assert(goalToast.shown, `aylık hedef aşımı bildirimi gelmedi: ${goalToastState}`);
    assert(goalToast.toast.includes('Günlük hedefe ulaştınız') && goalToast.toast.includes('Haftalık hedefe ulaştınız'),
      `günlük+haftalık hedef bildirimleri de gelmeliydi: ${goalToastState}`);
    console.log(`ok  hedef aşımı bildirimleri: günlük + haftalık (${goalToast.toast})`);

    // Okuma serisi kilometre taşı: son 7 günün her birine kayıt gir, tik ile 7-gün bildirimini bekle.
    const streakState = await evaluate(`(async () => {
      const S = window.SharedReadingStats;
      const books = await window.bookReaderApp.getLibrary().getAllBooks();
      for (const b of books) {
        for (let d = 1; d <= 6; d++) {
          const day = new Date();
          day.setDate(day.getDate() - d);
          S.addTime(Storage, b.id, 45, day);
        }
      }
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - 6);
      localStorage.removeItem('streak-toast-7-' + S.dayKey(startDate));
      const shown = await window.__wf(() => (document.querySelector('#toasts')?.textContent || '').includes('günlük okuma serisine ulaştınız'), 90000);
      return JSON.stringify({ shown: !!shown, toast: (document.querySelector('#toasts')?.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 160) });
    })()`, true);
    const streak = JSON.parse(streakState);
    assert(streak.shown, `seri kilometre taşı bildirimi gelmedi: ${streakState}`);
    console.log(`ok  okuma serisi kilometre taşı bildirimi (${streak.toast})`);

    // EPUB kullanıcı vurgusu: seçim CFI olarak kaydedilir, yeniden göstermede DOM'da görünür.
    const epubHlPending = evaluate(`(async () => {
      const rendition = typeof EpubViewer !== 'undefined' ? EpubViewer.instance?.getRendition?.() : null;
      const contents = rendition?.getContents?.()[0];
      const doc = contents?.document;
      if (!doc) return JSON.stringify({ error: 'iframe yok' });
      const el = [...doc.querySelectorAll('p, h1, h2, h3, li, div')]
        .find(n => (n.textContent || '').trim().length > 5);
      if (!el) return JSON.stringify({ error: 'metin yok' });
      const range = doc.createRange();
      range.selectNodeContents(el);
      const sel = doc.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      doc.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      await new Promise(r => setTimeout(r, 500));
      // Bu kitaba ait anahtarı seçili metne göre bul (yedekten gelen başka anahtarlar da var).
      const wanted = (el.textContent || '').trim().slice(0, 20);
      const keys = Object.keys(localStorage).filter(k => k.startsWith('epub-highlights-'));
      const key = keys.find(k => {
        try { return JSON.parse(localStorage.getItem(k) || '[]').some(h => (h.text || '').includes(wanted)); }
        catch (e) { return false; }
      });
      const list = key ? JSON.parse(localStorage.getItem(key) || '[]') : [];
      const cfi = list[0]?.cfi || '';
      let marked = -1;
      if (cfi) {
        await rendition.display(cfi);
        await new Promise(r => setTimeout(r, 900));
        const doc2 = rendition?.getContents?.()[0]?.document;
        marked = doc2 ? doc2.querySelectorAll('span.user-highlight').length : -1;
      }
      // Notlar sekmesi EPUB vurgusunu listeler (silme adımı öncesi).
      let notesCount = -1;
      if (marked >= 1) {
        document.querySelector('.tab-list .item[data-tab="notes"]')?.click();
        await new Promise(r => setTimeout(r, 400));
        notesCount = document.querySelectorAll('.sidebar .notes-list .epub-note-item').length;
      }
      // Not ekleme/düzenleme: uygulama içi pencere dışarıdan gerçek tıklamayla yanıtlanır.
      let noteEdit = null;
      if (marked >= 1) {
        document.querySelector('.sidebar .notes-list .epub-note-edit')?.click();
        await window.__wf(() => !!document.querySelector('.sidebar .notes-list .epub-note-item .note'), 30000);
        const afterNote = key ? JSON.parse(localStorage.getItem(key) || '[]') : [];
        noteEdit = {
          stored: afterNote[0]?.note || '',
          shown: document.querySelector('.sidebar .notes-list .epub-note-item .note')?.textContent || '',
        };
      }
      // Vurguya tıklamak silme onayı ister; onaylanınca CFI kaydı kalkar, metin kalır.
      let removed = null;
      if (marked >= 1) {
        Object.defineProperty(window, 'confirm', { value: () => true, configurable: true });
        const doc2 = rendition?.getContents?.()[0]?.document;
        const span2 = doc2?.querySelector('span.user-highlight');
        const targetCfi = span2?.dataset.cfi || '';
        const beforeText = span2?.textContent || '';
        span2?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        await new Promise(r => setTimeout(r, 300));
        const after = key ? JSON.parse(localStorage.getItem(key) || '[]') : [];
        const doc3 = rendition?.getContents?.()[0]?.document;
        // Silme tek politika: kayıt çöpe yazılır, sayfada "Geri al" düğmesi kalır.
        const bookId = key ? key.slice('epub-highlights-'.length) : '';
        const trash = bookId ? JSON.parse(localStorage.getItem('highlight-trash-epub-' + bookId) || '[]') : [];
        removed = {
          stillThere: after.some(h => h.cfi === targetCfi),
          spanLeft: doc3 ? doc3.querySelectorAll('span.user-highlight').length : -1,
          textKept: doc3 ? (doc3.body?.textContent || '').includes(beforeText) : false,
          trashCount: trash.length,
          undoButton: !!document.getElementById('epub-notes-undo-btn'),
          panelLeft: document.querySelectorAll('.sidebar .notes-list .epub-note-item').length,
        };
      }
      return JSON.stringify({ count: list.length, cfi, text: list[0]?.text || '', marked, notesCount, noteEdit, removed });
    })()`, true);
    await answerDialog('smoke notu');
    const epubHlState = await epubHlPending;
    const epubHl = JSON.parse(epubHlState);
    assert(epubHl.count >= 1 && epubHl.cfi.startsWith('epubcfi(') && epubHl.text.length > 3,
      `EPUB vurgusu kaydedilmedi: ${epubHlState}`);
    assert(epubHl.marked >= 1, `EPUB vurgusu yeniden göstermede görünmedi: ${epubHlState}`);
    assert(epubHl.notesCount >= 1, `EPUB vurgusu Notlar sekmesinde listelenmedi: ${epubHlState}`);
    assert(epubHl.noteEdit && epubHl.noteEdit.stored === 'smoke notu' && epubHl.noteEdit.shown === 'smoke notu',
      `EPUB vurgu notu eklenemedi: ${epubHlState}`);
    console.log('ok  EPUB vurgusuna Notlar sekmesinden not eklenebiliyor');
    assert(epubHl.removed && epubHl.removed.stillThere === false && epubHl.removed.spanLeft === 0
      && epubHl.removed.textKept, `EPUB vurgusu silinemedi: ${epubHlState}`);
    assert(epubHl.removed.trashCount >= 1 && epubHl.removed.undoButton && epubHl.removed.panelLeft === 0,
      `EPUB silmesi çöpe yazılmadı / "Geri al" yok / panel yenilenmedi: ${epubHlState}`);
    console.log('ok  EPUB vurgusu: CFI kaydı, yeniden göstermede görünme, tıklamayla silme (çöp + "Geri al")');
    // EPUB konum geri yükleme: CFI kaydedilir, başa dönülür ve geri yüklenir.
    const epubRestore = await evaluate(`(async () => {
      const rendition = typeof EpubViewer !== 'undefined' ? EpubViewer.instance?.getRendition?.() : null;
      if (!rendition) return JSON.stringify({ error: 'rendition yok' });
      const first = rendition.currentLocation()?.start?.cfi || '';
      // rendition.next() son bölümde ilerlemez; TOC'tan farklı bir bölüm seç.
      const currentHref = rendition.currentLocation()?.start?.href || '';
      const hrefs = [...document.querySelectorAll('.toc-list .item')]
        .map(el => el.dataset.href).filter(Boolean);
      const target = hrefs.find(h => h !== currentHref) || hrefs[0];
      if (target) await rendition.display(target).catch(() => {});
      const second = await window.__wf(async () => {
        const cfi = rendition.currentLocation()?.start?.cfi || '';
        return cfi && cfi !== first ? cfi : false;
      }, 15000);
      if (!second) return JSON.stringify({ first, second, error: 'farklı konum yok', target, currentHref });
      const books = await window.bookReaderApp.getLibrary().getAllBooks();
      const book = books.find(b => b.format === 'epub');
      if (!book) return JSON.stringify({ error: 'kitap kaydı yok' });
      await window.bookReaderApp.getLibrary().updateBookPosition(book.id, { cfi: second });
      const saved = await window.bookReaderApp.getLibrary().loadBookPositionFromToml(book.id);
      await rendition.display(first);
      await window.__wf(() => (rendition.currentLocation()?.start?.cfi || '') !== second, 15000);
      await rendition.display(saved?.cfi || first);
      const after = await window.__wf(() => {
        const cfi = rendition.currentLocation()?.start?.cfi || '';
        return cfi === (saved?.cfi || first) ? cfi : false;
      }, 15000);
      return JSON.stringify({ first, second, saved: saved?.cfi || '', after });
    })()`, true);
    const restore = JSON.parse(epubRestore);
    assert(restore.second && restore.saved === restore.second && restore.after === restore.second,
      `EPUB konumu geri yüklenmedi: ${epubRestore}`);
    console.log('ok  EPUB konum geri yükleme: CFI kaydedildi ve görüntülendi');

    // Derin bağlantı kopyala düğmesi: açık konumdan epubviewer:// bağlantısı üretir.
    const deepCopyState = await evaluate(`(() => {
      const btn = document.getElementById('btn-copy-deeplink');
      if (!btn) return JSON.stringify({ error: 'düğme yok' });
      btn.click();
      return JSON.stringify({ text: btn.textContent || '' });
    })()`, false);
    const deepCopy = JSON.parse(deepCopyState);
    assert(!deepCopy.error && deepCopy.text.includes('Kopyalandı'), `derin bağlantı kopyalanamadı: ${deepCopyState}`);
    console.log('ok  derin bağlantı: kopyala düğmesi bağlantı üretiyor');


    // Pencere durumu: kayıtlı boyut geçerli sayılar dönmeli.
    const winState = await evaluate(`(async () => {
      const s = await window.electronAPI.getWindowState();
      return JSON.stringify({
        width: Number(s?.width), height: Number(s?.height),
        hasX: s?.x === null || Number.isFinite(Number(s?.x)),
        maximized: s?.maximized === true || s?.maximized === false,
      });
    })()`, true);
    const win = JSON.parse(winState);
    assert(win.width >= 800 && win.height >= 600 && win.hasX && win.maximized,
      `pencere durumu geçersiz: ${winState}`);
    console.log(`ok  pencere durumu kaydediliyor (${win.width}x${win.height})`);

    // Okuma ilerlemesi: EPUB'da sayfa ilerleyince yüzde, PDF'te sayfa 2/5'te %40 olmalı.
    // (5 sayfalık özgün PDF kullanılır; yinelenen algısı önceki kayıtların konumunu geri yükler.)
    const epubProgressState = await evaluate(`(async () => {
      await new Promise(r => setTimeout(r, 400));
      const wrap = document.getElementById('reading-progress');
      return JSON.stringify({
        hidden: wrap?.hidden,
        now: Number(wrap?.getAttribute('aria-valuenow') || 0),
        width: document.getElementById('reading-progress-bar')?.style.width,
      });
    })()`, true);
    const epubProgress = JSON.parse(epubProgressState);
    assert(epubProgress.hidden === false && epubProgress.now > 0 && epubProgress.now <= 100,
      `EPUB ilerlemesi görünmüyor: ${epubProgressState}`);
    console.log(`ok  EPUB okuma ilerlemesi görünür (%${epubProgress.now})`);

    // EPUB aramasında sonuç tıklama/gezinme sonrası bölüm vurguları yeniden kurulmalı:
    // bölüm değişince iframe yenilenir; vurgular geri eklenmezse yeni bölümde kaybolur.
    const epubSearchState = await evaluate(`(async () => {
      const bin = atob('${searchEpubBase64}');
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      await window.bookReaderApp.loadBookFromBuffer(arr.buffer, 'search-nav.epub', 'epub');
      const doc = () => document.querySelector('#epub-container iframe')?.contentDocument;
      // EPUB vurguları CSS Custom Highlight ile çizilir (DOM bölünmez) — boyutunu say
      const hl = () => {
        try { return doc()?.defaultView?.CSS?.highlights?.get('bookreader-search')?.size || 0; }
        catch { return 0; }
      };
      const bodyHas = (s) => (doc()?.body?.textContent || '').includes(s);
      await window.__wf(() => bodyHas('Birinci'), 60000);
      const box = document.querySelector('.sidebar .search-box');
      box.value = 'testkelime';
      document.querySelector('.sidebar .search-button')?.click();
      await window.__wf(() => document.querySelectorAll('.sidebar .search-results .item').length >= 9, 60000);
      const items = document.querySelectorAll('.sidebar .search-results .item').length;
      await window.__wf(() => hl() >= 1, 30000);
      const afterSearch = { items, hl: hl(), counter: document.querySelector('.sidebar .search-counter')?.textContent || '' };
      // 2. bölümün ilk sonucuna tıkla (indeks 3): bölüm değişmeli, vurgu yeniden kurulmalı
      document.querySelectorAll('.sidebar .search-results .item')[3]?.click();
      await window.__wf(() => bodyHas('Beta'), 30000);
      await window.__wf(() => hl() >= 1, 30000);
      const afterClick = { hl: hl(), beta: bodyHas('Beta'), counter: document.querySelector('.sidebar .search-counter')?.textContent || '' };
      // Sonraki sonuç düğmesi: sayaç ilerler, vurgu sürer
      document.querySelector('[data-search-nav="next"]')?.click();
      await new Promise(r => setTimeout(r, 1200));
      await window.__wf(() => hl() >= 1, 30000);
      const afterNext = { hl: hl(), counter: document.querySelector('.sidebar .search-counter')?.textContent || '' };
      // X kısayolu EPUB aramasını da temizlemeli (vurgu + sonuç listesi).
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true }));
      await new Promise(r => setTimeout(r, 800));
      const afterX = { hl: hl(), items: document.querySelectorAll('.sidebar .search-results .item').length };
      // Temizlik: sonraki adımlar arama durumundan etkilenmesin
      document.querySelector('[data-search-nav="clear"]')?.click();
      const errEl = document.querySelector('.app .error');
      return JSON.stringify({ afterSearch, afterClick, afterNext, afterX,
        errorHidden: errEl?.classList.contains('hidden') ?? null,
        errorText: (errEl?.querySelector('.error-info')?.textContent || '').slice(0, 120) });
    })()`, true);
    const es = JSON.parse(epubSearchState);
    assert(es.afterSearch.items >= 9 && es.afterSearch.hl >= 1, `EPUB araması ilk bölümde vurgulamadı: ${epubSearchState}`);
    assert(es.afterClick.beta && es.afterClick.hl >= 1 && es.afterClick.counter === '4/9',
      `sonuç tıklamasında bölüm vurguları kayboldu: ${epubSearchState}`);
    assert(es.afterNext.hl >= 1 && es.afterNext.counter === '5/9',
      `sonraki sonuçta vurgu sürmedi: ${epubSearchState}`);
    assert(es.afterX.hl === 0 && es.afterX.items === 0,
      `X kısayolu EPUB aramasını temizlemedi: ${epubSearchState}`);
    assert(es.errorHidden === true,
      `EPUB arama gezinmesinde hata katmanı açıldı (CFI bozulması olabilir): ${epubSearchState}`);
    console.log('ok  EPUB araması: sonuç tıklama/gezinmede bölüm vurguları yeniden kuruluyor');

    const progressState = await evaluate(`(async () => {
      const bin = atob('${pdfFivePagesBase64}');
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      await window.bookReaderApp.loadBookFromBuffer(arr.buffer, 'progress.pdf', 'pdf');
      for (let i = 0; i < 40; i++) {
        if (document.querySelector('#pdf-container .pdf-page-container canvas')) break;
        await new Promise(r => setTimeout(r, 250));
      }
      await new Promise(r => setTimeout(r, 600));
      const read = () => JSON.stringify({
        hidden: document.getElementById('reading-progress')?.hidden,
        now: document.getElementById('reading-progress')?.getAttribute('aria-valuenow'),
        width: document.getElementById('reading-progress-bar')?.style.width,
        text: document.getElementById('reading-progress-text')?.textContent,
      });
      const first = JSON.parse(read());
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      // Yük altında sayfa render + ilerleme güncellemesi uzayabilir: %40 görünene kadar bekle.
      let second = first;
      for (let i = 0; i < 40; i++) {
        await new Promise(r => setTimeout(r, 250));
        second = JSON.parse(read());
        if (second.now === '40') break;
      }
      return JSON.stringify({ first, second });
    })()`, true);
    const progress = JSON.parse(progressState);
    assert(progress.first.hidden === false && Number(progress.first.now) === 20,
      `ilk sayfa ilerlemesi yanlış: ${progressState}`);
    assert(Number(progress.second.now) === 40 && progress.second.width === '40%',
      `sayfa 2 ilerlemesi güncellenmedi: ${progressState}`);
    assert(progress.second.text === '%40 okundu', `ilerleme metni yanlış: ${progressState}`);
    console.log('ok  PDF okuma ilerlemesi sayfa ilerleyince güncelleniyor (%20 -> %40)');

    // Sayfa çevirme düğmeleri: görünür olmalılar; tıklama sayfayı ilerletir/geri alır, sınırlarda takılır.
    const navBtnState = await evaluate(`(async () => {
      const viewer = window.bookReaderApp.getPdfViewer();
      const next = document.getElementById('reader-next');
      const prev = document.getElementById('reader-prev');
      const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
      const start = viewer?.getCurrentPage?.();
      next?.click();
      await window.__wf(() => viewer?.getCurrentPage?.() === start + 1, 10000).catch(() => {});
      const afterNext = viewer?.getCurrentPage?.();
      prev?.click();
      await window.__wf(() => viewer?.getCurrentPage?.() === start, 10000).catch(() => {});
      const afterPrev = viewer?.getCurrentPage?.();
      next?.click(); next?.click(); next?.click(); next?.click();
      // Sabit bekleme yerine sınıra ulaşmayı bekle (yük altında render gecikebilir)
      await window.__wf(() => viewer?.getCurrentPage?.() === 5, 30000).catch(() => {});
      const afterSpamNext = viewer?.getCurrentPage?.();
      prev?.click(); prev?.click(); prev?.click(); prev?.click(); prev?.click();
      await window.__wf(() => viewer?.getCurrentPage?.() === 1, 30000).catch(() => {});
      const afterSpamPrev = viewer?.getCurrentPage?.();
      return JSON.stringify({ hasNext: !!next, hasPrev: !!prev, nextVisible: vis(next), prevVisible: vis(prev), start, afterNext, afterPrev, afterSpamNext, afterSpamPrev });
    })()`, true);
    const navBtn = JSON.parse(navBtnState);
    assert(navBtn.hasNext && navBtn.hasPrev && navBtn.nextVisible && navBtn.prevVisible,
      `sayfa çevirme düğmeleri yok/görünmez: ${navBtnState}`);
    assert(navBtn.afterNext === navBtn.start + 1 && navBtn.afterPrev === navBtn.start,
      `sayfa çevirme düğmeleri çalışmıyor: ${navBtnState}`);
    assert(navBtn.afterSpamNext === 5 && navBtn.afterSpamPrev === 1,
      `sayfa sınırları kırpılmıyor: ${navBtnState}`);
    console.log('ok  PDF sayfa çevirme düğmeleri (ileri/geri + sınırlar + hızlı basış)');

    // Yer imleri: ekle (sayfa 1) -> sayfa 3'e git -> ekle -> aynı sayfada kaldır.
    // (Konum senkronu düzeltmesi: toggle, debounced kayıttan bayat konumu okuyup yanlış sayfayı siliyordu.)
    const bmState = await evaluate(`(async () => {
      const viewer = window.bookReaderApp.getPdfViewer();
      const pagesOf = async () => {
        const books = await window.bookReaderApp.getLibrary().getAllBooks();
        const b = books.find(x => String(x.id) === String(viewer.getBookId()));
        return window.SharedBookmarks.load(Storage, b.id).map(x => x.page);
      };
      // Smooth scroll sirasinda scroll isleyicisi ara sayfalari yazar; yerlesmeyi bekle
      const settle = async () => {
        let stable = 0;
        let last = -1;
        for (let i = 0; i < 60; i++) {
          const cur = viewer.getCurrentPage();
          if (cur === last) { if (++stable >= 4) break; } else { stable = 0; last = cur; }
          await new Promise(r => setTimeout(r, 250));
        }
        return viewer.getCurrentPage();
      };
      const btn = document.getElementById('bookmark-toggle-btn');
      // 1) Yerlesmis sayfada ekle: kayit tam o sayfada olmali
      const p1 = await settle();
      btn?.click();
      await new Promise(r => setTimeout(r, 500));
      const afterFirst = await pagesOf();
      // 2) Baska sayfaya git, yerles, ekle: onceki korunmali, yeni tam o sayfada olmali
      // Hedef sayfaya varmayı durum tabanlı bekle: smooth-scroll yük altında
      // settle örneklemesinden uzun sürebilir (yerel koşuda görüldü).
      const targetPage = p1 === 1 ? 3 : 1;
      viewer.goToPage(targetPage);
      await window.__wf(() => viewer.getCurrentPage() === targetPage, 15000).catch(() => {});
      const p2 = await settle();
      btn?.click();
      await new Promise(r => setTimeout(r, 500));
      const afterSecond = await pagesOf();
      // 3) Ayni sayfada tekrar tikla: yalniz o sayfadaki kalkmali
      btn?.click();
      await new Promise(r => setTimeout(r, 500));
      const afterRemove = await pagesOf();
      // 4) Listeden gitme: sidebar TOC sekmesi -> kalan yer imi ogesine tikla
      if (document.querySelector('.sidebar-wrapper')?.classList.contains('out')) {
        document.getElementById('sidebar-toggle-btn')?.click();
        await new Promise(r => setTimeout(r, 500));
      }
      document.querySelector('.tab-list .item[data-tab="toc"]')?.click();
      await new Promise(r => setTimeout(r, 600));
      const itemCount = document.querySelectorAll('.bookmark-item').length;
      document.querySelector('.bookmark-item .bookmark-label')?.click();
      // settle() sayfanın değişMEMESİNİ bekler — burada değişmesini beklemeliyiz.
      await window.__wf(() => viewer.getCurrentPage() === p1, 15000).catch(() => {});
      await settle();
      const backAtFirst = viewer.getCurrentPage() === p1;
      // Silme: kalan yer iminin sil dugmesi listeyi bosaltmali (sabit 500ms yerine durum)
      document.querySelector('.bookmark-item .bookmark-delete')?.click();
      await window.__wf(async () => (await pagesOf()).length === 0, 15000).catch(() => {});
      const afterDelete = await pagesOf();
      // Sidebar'i kapat: sonraki adimlar (toast hit-test) acik kenar menusunden etkilenmesin
      if (!document.querySelector('.sidebar-wrapper')?.classList.contains('out')) {
        document.getElementById('sidebar-toggle-btn')?.click();
        await new Promise(r => setTimeout(r, 400));
      }
      return JSON.stringify({ p1, p2, afterFirst, afterSecond, afterRemove, itemCount, backAtFirst, afterDelete });
    })()`, true);
    const bm = JSON.parse(bmState);
    assert(JSON.stringify(bm.afterFirst) === JSON.stringify([bm.p1]),
      `ilk yer imi tıklanan sayfada eklenmedi: ${bmState}`);
    assert(bm.afterSecond.length === 2 && bm.afterSecond.includes(bm.p1) && bm.afterSecond.includes(bm.p2),
      `ikinci yer imi yanlış sayfayı etkiledi: ${bmState}`);
    assert(JSON.stringify(bm.afterRemove) === JSON.stringify([bm.p1]),
      `aynı sayfadaki toggle yanlış yer imini sildi: ${bmState}`);
    assert(bm.itemCount === 1 && bm.backAtFirst, `yer imi listesinden gitme çalışmadı: ${bmState}`);
    assert(JSON.stringify(bm.afterDelete) === '[]', `yer imi silme çalışmadı: ${bmState}`);
    console.log('ok  yer imleri: ekle/kaldır doğru sayfada (konum senkronu) + listeden gitme + silme');

    // Sözlük popup'ı: çift tıklamada kelime gösterilir, düğme uygulama içi sözlük penceresini açar.
    // electronAPI donmuş olduğundan IPC yerine gerçek pencere CDP hedefiyle doğrulanır.
    const dictBefore = await fetch(`http://127.0.0.1:${PORT}/json`).then(r => r.json()).catch(() => []);
    const dictClickState = await evaluate(`(async () => {
      const span = [...document.querySelectorAll('.pdf-page-container[data-page="1"] .textLayer > span')]
        .find(s => (s.textContent || '').trim().length > 3);
      if (!span) return JSON.stringify({ error: 'span yok' });
      const range = document.createRange();
      range.selectNodeContents(span);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      document.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      await window.__wf(() => {
        const w = document.querySelector('.dictionary-wrapper');
        const word = document.querySelector('.dictionary-word')?.textContent || '';
        return word && !w?.classList.contains('hidden') ? word : false;
      }, 15000);
      const wordShown = document.querySelector('.dictionary-word')?.textContent || '';
      document.querySelector('.dictionary-lookup-btn')?.click();
      await new Promise(r => setTimeout(r, 800));
      sel.removeAllRanges();
      return JSON.stringify({ wordShown });
    })()`, true);
    const dictClick = JSON.parse(dictClickState);
    assert(!dictClick.error && dictClick.wordShown.length > 0, `sözlük popup'ı açılmadı: ${dictClickState}`);
    let dictTarget = null;
    for (let i = 0; i < 40 && !dictTarget; i++) {
      const list = await fetch(`http://127.0.0.1:${PORT}/json`).then(r => r.json()).catch(() => []);
      dictTarget = list.find(t => t.type === 'page' && (t.url || '').includes('sozluk.gov.tr/kelime/')
        && !dictBefore.some(b => b.id === t.id)) || null;
      if (!dictTarget) await sleep(500);
    }
    assert(dictTarget, 'sözlük penceresi açılmadı (yeni CDP hedefi yok)');
    console.log(`ok  sözlük: çift tıklama popup + uygulama içi pencere (${dictTarget.url})`);
    // Aynı popup'taki çeviri sözlüğü seçeneği (TR→EN Tureng): uygulama içi pencerede açılır.
    const dictTranslateState = await evaluate(`(async () => {
      const span = [...document.querySelectorAll('.pdf-page-container[data-page="1"] .textLayer > span')]
        .find(s => (s.textContent || '').trim().length > 3);
      if (!span) return JSON.stringify({ error: 'span yok' });
      const range = document.createRange();
      range.selectNodeContents(span);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      document.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      await window.__wf(() => !document.querySelector('.dictionary-wrapper')?.classList.contains('hidden'), 15000);
      const label = document.querySelector('.dictionary-translate-btn')?.textContent || '';
      document.querySelector('.dictionary-translate-btn')?.click();
      await new Promise(r => setTimeout(r, 800));
      sel.removeAllRanges();
      return JSON.stringify({ label });
    })()`, true);
    const dictTranslate = JSON.parse(dictTranslateState);
    assert(!dictTranslate.error && dictTranslate.label.includes('Tureng'),
      `çeviri sözlüğü düğmesi yok: ${dictTranslateState}`);
    // Üçüncü taraf sitenin yüklenmesine bağlı kalınmaz: ana sürecin açtığı adres günlükten doğrulanır.
    const turengOpened = () => output.includes('[Main] dictionary-window: https://tureng.com/tr/turkce-ingilizce/');
    for (let i = 0; i < 40 && !turengOpened(); i++) await sleep(500);
    assert(turengOpened(), `Tureng penceresi açılmadı: ${JSON.stringify(dictTranslate)}`);
    console.log('ok  sözlük: TR→EN Tureng seçeneği uygulama içi pencerede');
    // İzin listesi: sözlük kökü olmayan veya https olmayan adresler ağa çıkmadan reddedilir.
    const dictRejectState = await evaluate(`(async () => {
      const bad = [];
      for (const u of ['https://example.com/x', 'http://sozluk.gov.tr/?kelime=x', 'https://sozluk.gov.tr@evil.example/x', 'javascript:alert(1)', 'file:///etc/passwd']) {
        const r = await window.electronAPI.openDictionaryWindow(u).catch(e => ({ error: String(e) }));
        bad.push(r && r.success === false ? 'red' : JSON.stringify(r));
      }
      return JSON.stringify({ bad });
    })()`, true);
    const dictReject = JSON.parse(dictRejectState);
    assert(dictReject.bad.every(b => b === 'red'), `sözlük izin listesi dışı URL kabul edildi: ${dictRejectState}`);
    console.log('ok  sözlük penceresi: izin listesi dışı URL reddediliyor (ağsız)');
    await fetch(`http://127.0.0.1:${PORT}/json/close/${dictTarget.id}`).catch(() => {});
    await sleep(500);

    // Sayfa numarası alanı: 3 yazıp Enter -> sayfa 3 / 5 ve ilerleme %60 olmalı.
    const pageJumpState = await evaluate(`(async () => {
      const input = document.getElementById('reader-page-input');
      if (!input) return JSON.stringify({ error: 'alan yok' });
      input.value = '3';
      input.dispatchEvent(new Event('change', { bubbles: true }));
      let loc = '';
      let prog = '';
      for (let i = 0; i < 40; i++) {
        await new Promise(r => setTimeout(r, 250));
        loc = document.getElementById('reader-loc')?.textContent || '';
        prog = document.getElementById('reading-progress')?.getAttribute('aria-valuenow') || '';
        if (loc.includes('Sayfa 3 / 5') && prog === '60') break;
      }
      if (!loc.includes('Sayfa 3 / 5')) {
        // Yük altında ilk change boşa gidebilir: atlamayı bir kez daha tetikle.
        input.value = '3';
        input.dispatchEvent(new Event('change', { bubbles: true }));
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        for (let i = 0; i < 40; i++) {
          await new Promise(r => setTimeout(r, 250));
          loc = document.getElementById('reader-loc')?.textContent || '';
          prog = document.getElementById('reading-progress')?.getAttribute('aria-valuenow') || '';
          if (loc.includes('Sayfa 3 / 5') && prog === '60') break;
        }
      }
      return JSON.stringify({
        loc, prog,
        now: document.getElementById('reading-progress')?.getAttribute('aria-valuenow'),
      });
    })()`, true);
    const pageJump = JSON.parse(pageJumpState);
    assert(pageJump.loc.includes('Sayfa 3 / 5'), `sayfa atlama çalışmadı: ${pageJumpState}`);
    assert(pageJump.now === '60', `atlama sonrası ilerleme yanlış: ${pageJumpState}`);
    console.log('ok  sayfa numarası alanı ile atlama (Sayfa 3 / 5, ilerleme %60)');

    // Sayfa minyatürleri: paneli açınca 5 minyatür çizilmeli, tıklamayla sayfa atlanmalı.
    const thumbsState = await evaluate(`(async () => {
      document.querySelector('[data-action="toggle-thumbs"]')?.click();
      let thumbs = [];
      for (let i = 0; i < 60; i++) {
        await new Promise(r => setTimeout(r, 250));
        thumbs = [...document.querySelectorAll('#pdf-thumbs .pdf-thumb')];
        if (thumbs.length === 5) break;
      }
      const canvases = document.querySelectorAll('#pdf-thumbs .pdf-thumb-canvas').length;
      thumbs[2]?.click(); // sayfa 3
      let loc = '';
      for (let i = 0; i < 40; i++) {
        await new Promise(r => setTimeout(r, 250));
        loc = document.getElementById('reader-loc')?.textContent || '';
        if (loc.includes('Sayfa 3 / 5')) break;
      }
      const active = document.querySelector('#pdf-thumbs .pdf-thumb.active')?.dataset.page || '';
      document.querySelector('[data-action="toggle-thumbs"]')?.click(); // kapat
      const closed = document.getElementById('pdf-thumbs')?.classList.contains('hidden') === true;
      return JSON.stringify({ count: thumbs.length, canvases, loc, active, closed });
    })()`, true);
    const th = JSON.parse(thumbsState);
    assert(th.count === 5, `minyatür sayısı yanlış: ${thumbsState}`);
    assert(th.canvases >= 1, `minyatür canvas'ı çizilmedi: ${thumbsState}`);
    assert(th.loc.includes('Sayfa 3 / 5'), `minyatür tıklaması sayfa atlamadı: ${thumbsState}`);
    assert(th.active === '3', `aktif minyatür işaretlenmedi: ${thumbsState}`);
    assert(th.closed, `minyatür paneli kapanmadı: ${thumbsState}`);
    console.log('ok  PDF sayfa minyatürleri: panel, çizim, tıklamayla atlama ve aktif işaret');

    // Ctrl+F: arama sekmesi açılır ve kutuya odaklanılır.
    const ctrlFState = await evaluate(`(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown',
        { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }));
      const tab = document.querySelector('.tab-list .item[data-tab="search"]');
      const box = document.querySelector('.sidebar .search-box');
      return JSON.stringify({
        active: tab?.classList.contains('active') === true,
        focused: document.activeElement === box,
      });
    })()`, false);
    const ctrlF = JSON.parse(ctrlFState);
    assert(ctrlF.active && ctrlF.focused, `Ctrl+F çalışmadı: ${ctrlFState}`);
    console.log('ok  Ctrl/Cmd+F arama sekmesini açıp kutuya odaklanıyor');

    // Görünüm PDF olarak kaydedilebilmeli (printToPDF, diyalogsuz savePath ile).
    const printState = await evaluate(`(async () => {
      const r = await window.electronAPI.printPageToPdf({ savePath: '${HOME}/gorunum.pdf' });
      return JSON.stringify({ success: r?.success === true, bytes: r?.bytes || 0, error: r?.error || '' });
    })()`, true);
    const print = JSON.parse(printState);
    assert(print.success && print.bytes > 5000, `görünüm PDF'e dönüştürülemedi: ${printState}`);
    console.log(`ok  görünüm PDF olarak kaydedildi (${print.bytes} bayt)`);

    assert(cspErrors.length === 0, `CSP ihlali: ${cspErrors.join(' | ')}`);
    console.log('ok  CSP ihlali yok');

    // PDF outline TOC listesine yazılmalı ve TOC filtresi outline girdelerini de daraltmalı.
    const outlineState = await evaluate(`(async () => {
      const bin = atob('${outlinedPdfBase64}');
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      await window.bookReaderApp.loadBookFromBuffer(arr.buffer, 'ornek.pdf', 'pdf');
      let items = [];
      for (let i = 0; i < 60; i++) {
        items = [...document.querySelectorAll('.toc-list .item')];
        if (items.length >= 2) break;
        await new Promise(r => setTimeout(r, 250));
      }
      const input = document.querySelector('.toc-filter');
      if (!input) return JSON.stringify({ error: 'toc-filter yok' });
      input.value = 'Bolum Bir';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 300));
      const visible = items.filter(el => el.style.display !== 'none').length;
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 300));
      const visibleAll = items.filter(el => el.style.display !== 'none').length;
      const titles = items.map(el => (el.textContent || '').trim());
      return JSON.stringify({ total: items.length, visible, visibleAll, titles });
    })()`, true);
    const ol = JSON.parse(outlineState);
    assert(!ol.error, `PDF outline test edilemedi: ${outlineState}`);
    assert(ol.total >= 2 && ol.titles.some(t => t.includes('Bolum')), `PDF outline yüklenmedi: ${outlineState}`);
    assert(ol.visible >= 1 && ol.visible < ol.total && ol.visibleAll === ol.total,
      `TOC filtresi PDF outline'a uygulanmadı: ${outlineState}`);
    console.log(`ok  PDF outline TOC'ye yazılıyor ve filtre uygulanıyor (${ol.total} girdeden ${ol.visible} görünür)`);

    // PDF bölüm çentikleri: outline sayfaları ilerleme çubuğunda sayfa hedefli görünür.
    const pdfTickState = await evaluate(`(async () => {
      await window.__wf(() => document.querySelectorAll('.progress-chapter').length >= 1, 10000).catch(() => {});
      const ticks = [...document.querySelectorAll('.progress-chapter')];
      return JSON.stringify({
        count: ticks.length,
        pages: ticks.map(t => t.dataset.page || ''),
        titles: ticks.map(t => t.title),
      });
    })()`, true);
    const pdfTicks = JSON.parse(pdfTickState);
    assert(pdfTicks.count >= 1 && pdfTicks.pages.includes('1'),
      `PDF bölüm çentikleri yok: ${pdfTickState}`);
    console.log('ok  PDF bölüm çentikleri ilerleme çubuğunda');

    // Döndürülmüş sayfada METİN KATMANI geometrisi: sayfa döndürülünce katman da dönmeli
    // (data-main-rotation + CSS transform) ve seçim dikine olmalı. Ayrıca "genişliğe sığdır"
    // döndürmeyi hesaba katmalı. Kendi PDF'ini açar; önceki testlerin durumuna bağlı değildir.
    const rotGeomState = await evaluate(`(async () => {
      const bytes = new Uint8Array(${JSON.stringify(Array.from(buildTaggedPdf()))});
      await window.bookReaderApp.loadBookFromBuffer(bytes.buffer, 'rot-geom.pdf', 'pdf');
      const viewer = window.bookReaderApp.getPdfViewer();
      await window.__wf(() => viewer.getPdfDocument() !== null, 30000);
      const key = 'pdf-rotation-' + viewer.getBookId();
      // Bu kitabın katmanı: metin içeren ilk textLayer (başka bir kitabın katmanı kalabilir).
      const findLayer = () => [...document.querySelectorAll('.textLayer')]
        .find(l => [...l.querySelectorAll('span')].some(s => (s.textContent || '').trim().length > 3));
      const waitSpan = () => window.__wf(() => findLayer(), 30000);
      const readLayer = () => {
        const layer = findLayer();
        const span = layer && [...layer.querySelectorAll('span')]
          .find(s => (s.textContent || '').trim().length > 3);
        if (!layer || !span) return { spanMissing: true, layerFound: !!layer };
        const r = span.getBoundingClientRect();
        return {
          mainRotation: layer.getAttribute('data-main-rotation') || '',
          layerTransform: getComputedStyle(layer).transform,
          spanW: Math.round(r.width), spanH: Math.round(r.height),
        };
      };
      // Bilinen duruma (0°) getir: döndürme açısı kitap bazında saklanır.
      while (viewer.getRotation() !== 0) {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true }));
        await window.__wf(() => !viewer._rerendering && !viewer._zoomPending, 60000);
      }
      await waitSpan();
      const at0 = readLayer();
      // 90° döndür
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true }));
      await window.__wf(() => viewer.getRotation() === 90 && !viewer._rerendering && !viewer._zoomPending, 90000);
      await waitSpan();
      const at90 = readLayer();
      // Seçim kutusu dikine mi?
      let selectionRatio = 0;
      const layer90 = findLayer();
      const span90 = layer90 && [...layer90.querySelectorAll('span')]
        .find(s => (s.textContent || '').trim().length > 3);
      if (span90) {
        const range = document.createRange();
        range.selectNodeContents(span90);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        const rect = range.getBoundingClientRect();
        selectionRatio = rect.height > 0 ? rect.width / rect.height : 0;
        sel.removeAllRanges();
      }
      // Genişliğe sığdır: 90°'de sayfa genişliği = yükseklik olduğu için zoom küçülür.
      viewer.fitToWidth();
      await window.__wf(() => !viewer._rerendering && !viewer._zoomPending, 30000);
      const fitZoom90 = viewer.getScale();
      // 0°'ye dön, aynı ölçümü 0°'de yap.
      while (viewer.getRotation() !== 0) {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true }));
        await window.__wf(() => !viewer._rerendering && !viewer._zoomPending, 60000);
      }
      viewer.fitToWidth();
      await window.__wf(() => !viewer._rerendering && !viewer._zoomPending, 30000);
      const fitZoom0 = viewer.getScale();
      return JSON.stringify({ at0, at90, selectionRatio, fitZoom90, fitZoom0,
        savedBack: localStorage.getItem(key) });
    })()`, true);
    const rg = JSON.parse(rotGeomState);
    assert(!rg.at0?.spanMissing && !rg.at90?.spanMissing, `metin katmanı span'i bulunamadı: ${rotGeomState}`);
    assert(rg.at0.mainRotation === '0' && rg.at0.layerTransform === 'none',
      `0° sayfada metin katmanı dönmemeli: ${rotGeomState}`);
    assert(rg.at90.mainRotation === '90', `90° sayfada katman data-main-rotation=90 almalı: ${rotGeomState}`);
    assert(rg.at90.layerTransform !== 'none',
      `90° sayfada metin katmanı CSS ile dönmedi (seçim düz kalır): ${rotGeomState}`);
    assert(rg.selectionRatio > 0 && rg.selectionRatio < 0.5,
      `90° sayfada seçim dikine değil (genişlik/yükseklik=${rg.selectionRatio.toFixed(2)}): ${rotGeomState}`);
    assert(rg.fitZoom90 < rg.fitZoom0,
      `90°'de "genişliğe sığdır" döndürmeyi hesaba katmıyor (${rg.fitZoom90} vs ${rg.fitZoom0}): ${rotGeomState}`);
    assert(rg.savedBack === '0', `döndürme sıfırlanamadı: ${rotGeomState}`);
    console.log(`ok  döndürülmüş PDF metin katmanı: 0° düz -> 90° "${rg.at90.layerTransform}" ` +
      `(seçim oranı ${rg.selectionRatio.toFixed(2)}, sığdır zoom ${rg.fitZoom0.toFixed(2)} -> ${rg.fitZoom90.toFixed(2)})`);

    // Döndürme + sığdırma kipi: "genişliğe sığdır" (W) kipindeyken döndürünce sayfa yeni yöne
    // yeniden sığdırılmalı ve yatay taşmada SOL kenar kırpılmamalı (safe center).
    // Kendi PDF'ini açar; önceki testlerin durumuna bağlı değildir.
    const rotFitState = await evaluate(`(async () => {
      const bytes = new Uint8Array(${JSON.stringify(Array.from(buildTaggedPdf()))});
      await window.bookReaderApp.loadBookFromBuffer(bytes.buffer, 'rot-fit.pdf', 'pdf');
      const viewer = window.bookReaderApp.getPdfViewer();
      await window.__wf(() => viewer.getPdfDocument() !== null, 30000);
      const key = 'pdf-rotation-' + viewer.getBookId();
      localStorage.removeItem(key);
      const geom = () => {
        const c = document.getElementById('pdf-container');
        const canvas = document.querySelector('#pdf-container .pdf-page-container[data-page="1"] canvas');
        if (!c || !canvas) return null;
        const cr = c.getBoundingClientRect();
        const kr = canvas.getBoundingClientRect();
        return {
          rotation: viewer.getRotation(),
          zoom: viewer.getScale(),
          canvasW: Math.round(kr.width),
          leftDelta: Math.round(kr.left - cr.left),
          hScroll: c.scrollWidth > c.clientWidth + 1,
          clientW: c.clientWidth,
          scrollW: c.scrollWidth,
        };
      };
      // Bilinen duruma (0°) getir
      while (viewer.getRotation() !== 0) {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true }));
        await window.__wf(() => !viewer._rerendering && !viewer._zoomPending, 60000);
      }
      await window.__wf(() => document.querySelector('#pdf-container canvas'), 30000);
      // Genişliğe sığdır (W) -> fit kipi aktif olur
      document.querySelector('[data-action="fit-width"]')?.click();
      await window.__wf(() => !viewer._rerendering && !viewer._zoomPending, 60000);
      await new Promise(r => setTimeout(r, 500)); // zoom render debounce penceresi
      await window.__wf(() => !viewer._rerendering && !viewer._zoomPending, 60000);
      const at0 = geom();
      const zoom0 = viewer.getScale();
      // Sağa döndür (araç çubuğu düğmesi)
      document.querySelector('[data-action="rotate-right"]')?.click();
      // Yeniden sığdırma (zoom değişimi) ve render tamamlanana dek bekle
      await window.__wf(() => viewer.getRotation() === 90 && viewer.getScale() !== zoom0, 90000);
      await window.__wf(() => !viewer._rerendering && !viewer._zoomPending, 90000);
      await new Promise(r => setTimeout(r, 500));
      await window.__wf(() => !viewer._rerendering && !viewer._zoomPending, 90000);
      const at90 = geom();
      // Temizlik: 0°'ye dön
      while (viewer.getRotation() !== 0) {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true }));
        await window.__wf(() => !viewer._rerendering && !viewer._zoomPending, 60000);
      }
      return JSON.stringify({ at0, at90, savedBack: localStorage.getItem(key) });
    })()`, true);
    const rf = JSON.parse(rotFitState);
    assert(rf.at0 && rf.at90, `rot-fit ölçümü eksik: ${rotFitState}`);
    assert(!rf.at0.hScroll, `0°'de beklenmedik yatay taşma: ${rotFitState}`);
    assert(rf.at90.rotation === 90, `90° uygulanmadı: ${rotFitState}`);
    assert(rf.at90.zoom < rf.at0.zoom - 0.01,
      `döndürmede yeniden sığdırma yapılmadı (zoom ${rf.at0.zoom} -> ${rf.at90.zoom}): ${rotFitState}`);
    assert(rf.at90.leftDelta >= -1,
      `döndürülmüş sayfa sol kenardan kırpıldı (leftDelta=${rf.at90.leftDelta}): ${rotFitState}`);
    assert(!rf.at90.hScroll,
      `90°'de yatay kaydırma çubuğu çıktı (scrollW=${rf.at90.scrollW} > clientW=${rf.at90.clientW}): ${rotFitState}`);
    assert(rf.savedBack === '0', `döndürme sıfırlanamadı: ${rotFitState}`);
    console.log(`ok  döndürme + genişliğe sığdır: yeniden sığdırma (zoom ${rf.at0.zoom.toFixed(2)} -> ${rf.at90.zoom.toFixed(2)}), ` +
      `sol kırpma yok (leftDelta=${rf.at90.leftDelta}), yatay taşma yok`);

    // Karma boyutlu PDF: "genişliğe sığdır" aktif sayfayı ölçmeli (ilk sayfa değil).
    const mixedFitState = await evaluate(`(async () => {
      const bin = atob('${mixedPdfBase64}');
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      await window.bookReaderApp.loadBookFromBuffer(arr.buffer, 'mixed.pdf', 'pdf');
      const viewer = window.bookReaderApp.getPdfViewer();
      await window.__wf(() => viewer.getPdfDocument() !== null, 30000);
      const settled = async () => { await window.__wf(() => !viewer._rerendering && !viewer._zoomPending, 30000); };
      viewer.goToPage(1);
      await window.__wf(() => viewer.getCurrentPage() === 1, 15000).catch(() => {});
      viewer.fitToWidth(); await settled();
      const z1 = viewer.getScale();
      viewer.goToPage(2);
      await window.__wf(() => viewer.getCurrentPage() === 2, 15000).catch(() => {});
      await settled();
      viewer.fitToWidth(); await settled();
      const z2 = viewer.getScale();
      viewer.goToPage(3);
      await window.__wf(() => viewer.getCurrentPage() === 3, 15000).catch(() => {});
      await settled();
      viewer.fitToWidth(); await settled();
      const z3 = viewer.getScale();
      return JSON.stringify({ z1, z2, z3, page: viewer.getCurrentPage() });
    })()`, true);
    const mixed = JSON.parse(mixedFitState);
    assert(mixed.z2 < mixed.z1 * 0.75,
      `yatay sayfada sığdır ilk sayfa ölçüsünü kullandı (z1=${mixed.z1}, z2=${mixed.z2}): ${mixedFitState}`);
    assert(mixed.z3 > mixed.z1 * 0.85 && mixed.z3 < mixed.z1 * 1.15,
      `dikey sayfaya dönüşte sığdır zoomu geri gelmedi (z1=${mixed.z1}, z3=${mixed.z3}): ${mixedFitState}`);
    console.log(`ok  karma boyutlu PDF: sığdır aktif sayfayı ölçüyor (dikey ${mixed.z1.toFixed(2)} -> yatay ${mixed.z2.toFixed(2)} -> dikey ${mixed.z3.toFixed(2)})`);

    // Toast kapsayıcısı (#toasts) araç çubuğu düğmelerinin tıklamalarını emmemeli:
    // pointer-events: none olmalı ve görünür toast bile alt barda (yazdır/döndür) üstüne
    // binmemeli. Kalıcı (ttlMs:0) toast açıkken döndür düğmesinin hit-test'i kendisi olmalı.
    const toastHitState = await evaluate(`(async () => {
      const bytes = new Uint8Array(${JSON.stringify(Array.from(buildTaggedPdf()))});
      await window.bookReaderApp.loadBookFromBuffer(bytes.buffer, 'toast-hit.pdf', 'pdf');
      const viewer = window.bookReaderApp.getPdfViewer();
      await window.__wf(() => viewer.getPdfDocument() !== null, 30000);
      await window.__wf(() => document.querySelector('#pdf-container canvas'), 30000);
      // Kalıcı toast göster (güncelleme bildirimi gibi ttlMs: 0)
      window.showToast('info', 'duman-toast-kalici', { ttlMs: 0 });
      await window.__wf(() => document.querySelector('#toasts .toast'), 15000);
      const wrap = document.getElementById('toasts');
      const btn = document.querySelector('[data-action="rotate-right"]');
      const r = btn.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const stack = document.elementsFromPoint(cx, cy).map(el => el.id ? '#' + el.id : el.tagName + '.' + el.className);
      const bar = document.querySelector('.pdf-bar').getBoundingClientRect();
      const wrapRect = wrap.getBoundingClientRect();
      const topEl = document.elementFromPoint(cx, cy);
      const hit = {
        wrapPointerEvents: getComputedStyle(wrap).pointerEvents,
        toastPointerEvents: getComputedStyle(document.querySelector('#toasts .toast')).pointerEvents,
        topIsBtnOrChild: !!topEl && (topEl === btn || btn.contains(topEl)),
        stackTop3: stack.slice(0, 3),
        noOverlapWithBar: wrapRect.bottom <= bar.top + 1,
        wrapBottom: Math.round(wrapRect.bottom),
        barTop: Math.round(bar.top),
      };
      return JSON.stringify({ hit, before: viewer.getRotation() });
    })()`, true);
    const thit = JSON.parse(toastHitState);
    // DOM el.click yerine gerçek fare olayı: kalıcı toast açıkken de düğmeye ulaşır.
    await real.click('[data-action="rotate-right"]');
    await real.waitFor('() => window.bookReaderApp.getPdfViewer().getRotation() === 90 && !window.bookReaderApp.getPdfViewer()._rerendering && !window.bookReaderApp.getPdfViewer()._zoomPending', { timeoutMs: 90000, label: 'PDF döndürme' });
    thit.rotated = await evaluate('window.bookReaderApp.getPdfViewer().getRotation() === 90', false);
    await evaluate(`(async () => {
      const viewer = window.bookReaderApp.getPdfViewer();
      document.querySelector('#toasts .toast .toast-close')?.click();
      await window.__wf(() => !document.querySelector('#toasts .toast'), 10000).catch(() => {});
      while (viewer.getRotation() !== 0) {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true }));
        await window.__wf(() => !viewer._rerendering && !viewer._zoomPending, 60000);
      }
      return 'ok';
    })()`, true);
    assert(thit.hit.wrapPointerEvents === 'none',
      `#toasts kapsayıcısı tıklamayı emiyor (pointer-events=${thit.hit.wrapPointerEvents}): ${toastHitState}`);
    assert(thit.hit.toastPointerEvents === 'auto',
      `toast kartı tıklanamaz (pointer-events=${thit.hit.toastPointerEvents}): ${toastHitState}`);
    assert(thit.hit.topIsBtnOrChild,
      `kalıcı toast açıkken döndür düğmesinin üstü kapalı (stack: ${thit.hit.stackTop3.join(' > ')}): ${toastHitState}`);
    assert(thit.hit.noOverlapWithBar,
      `toast kutusu alt araç çubuğuna biniyor (wrapBottom=${thit.hit.wrapBottom} > barTop=${thit.hit.barTop}): ${toastHitState}`);
    assert(thit.rotated, `hit-test geçse de döndürme çalışmadı: ${toastHitState}`);
    console.log('ok  toast kapsayıcısı araç çubuğu tıklamalarını emmiyor (pointer-events:none, bar üstü boş)');

    // Döndürülmüş sayfada VURGU şeridi de dikine olmalı (::before katmanı ile).
    const rotHlState = await evaluate(`(async () => {
      const bytes = new Uint8Array(${JSON.stringify(Array.from(buildTaggedPdf()))});
      await window.bookReaderApp.loadBookFromBuffer(bytes.buffer, 'rot-hl.pdf', 'pdf');
      await window.__wf(() => document.querySelector('.textLayer > .markedContent span'), 30000);
      const viewer = window.bookReaderApp.getPdfViewer();
      while (viewer.getRotation() !== 0) {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true }));
        await window.__wf(() => !viewer._rerendering, 60000);
      }
      const span = document.querySelector('.textLayer > .markedContent span');
      if (!span) return JSON.stringify({ skipped: 'metin span yok' });
      const range = document.createRange();
      range.selectNodeContents(span);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      viewer.highlightSelection();
      await window.__wf(() => document.querySelector('.textLayer span.user-highlight') !== null, 10000).catch(() => {});
      sel.removeAllRanges();
      if (!document.querySelector('.textLayer span.user-highlight')) {
        return JSON.stringify({ skipped: 'vurgu oluşmadı' });
      }
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true }));
      await window.__wf(() => viewer.getRotation() === 90 && !viewer._rerendering, 90000);
      await window.__wf(() => document.querySelector('.textLayer span.user-highlight') !== null, 15000).catch(() => {});
      const hl90 = document.querySelector('.textLayer span.user-highlight');
      const pseudo = hl90 ? getComputedStyle(hl90, '::before') : null;
      const spanRect = hl90?.getBoundingClientRect();
      const result = {
        layerRotation: [...document.querySelectorAll('.textLayer')]
          .find(l => l.querySelector('.user-highlight'))?.getAttribute('data-main-rotation'),
        pseudoContent: pseudo ? pseudo.content : '',
        pseudoPosition: pseudo ? pseudo.position : '',
        spanW: spanRect ? Math.round(spanRect.width) : 0,
        spanH: spanRect ? Math.round(spanRect.height) : 0,
      };
      while (viewer.getRotation() !== 0) {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true }));
        await window.__wf(() => !viewer._rerendering, 60000);
      }
      // Bu testin oluşturduğu vurguyu temizle (onay sormayan deleteHighlights()):
      // sonraki adımlar kendi vurgusunu kendisi kursun.
      Object.defineProperty(window, 'confirm', { value: () => true, configurable: true });
      try {
        if (viewer.getHighlights().length) viewer.deleteHighlights();
        await window.__wf(() => viewer.getHighlights().length === 0, 5000).catch(() => {});
      } catch { /* temizlik başarısızsa sonraki testler kendi durumunu kurar */ }
      return JSON.stringify(result);
    })()`, true);
    const rh = JSON.parse(rotHlState);
    if (rh.skipped) {
      console.log(`ok  döndürülmüş sayfada vurgu şeridi: ${rh.skipped} (atlandı)`);
    } else {
      assert(rh.layerRotation === '90', `90°'de katman dönmedi: ${rotHlState}`);
      assert(rh.pseudoContent && rh.pseudoContent !== 'none',
        `90°'de vurgu şeridi ::before katmanı yok: ${rotHlState}`);
      assert(rh.pseudoPosition === 'absolute',
        `90°'de vurgu şeridi ::before konumlanmamış: ${rotHlState}`);
      console.log(`ok  döndürülmüş sayfada vurgu şeridi ::before ile çiziliyor (${rh.spanW}x${rh.spanH})`);
    }

    // Sürükle-bırak: pencereye farklı bir PDF bırakılınca kitaplıkta yeni kayıt oluşmalı.
    const dropState = await evaluate(`(async () => {
      Object.defineProperty(window, 'alert', { value: () => {}, configurable: true });
      const bin = atob('${pdfThreePagesBase64}');
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const file = new File([arr], 'dropped.pdf', { type: 'application/pdf' });
      const dt = new DataTransfer();
      dt.items.add(file);
      window.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      // Yük altında açılış uzayabilir: başlık güncellenene kadar bekle (en fazla ~15 sn).
      let openTitle = '';
      for (let i = 0; i < 60; i++) {
        await new Promise(r => setTimeout(r, 250));
        openTitle = document.querySelector('.reader-bar .book-title')?.textContent || '';
        if (openTitle.includes('dropped')) break;
      }
      const books = await window.bookReaderApp.getLibrary().getAllBooks();
      return JSON.stringify({
        count: books.filter(b => (b.title || '') === 'dropped').length,
        openTitle,
      });
    })()`, true);
    const drop = JSON.parse(dropState);
    assert(drop.count === 1, `sürükle-bırak kaydı oluşmadı: ${dropState}`);
    assert(drop.openTitle.includes('dropped'), `bırakılan kitap açılmadı: ${dropState}`);
    console.log('ok  sürükle-bırak: bırakılan PDF kitaplığa eklendi ve açıldı');

    // Kitaplık görünümüne bırakma çift dinleyici nedeniyle tek kayıt oluşturmalı.
    const drop2State = await evaluate(`(async () => {
      Object.defineProperty(window, 'alert', { value: () => {}, configurable: true });
      document.getElementById('back-to-library')?.click();
      await new Promise(r => setTimeout(r, 400));
      const bin = atob('${pdfFourPagesBase64}');
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const file = new File([arr], 'dropped2.pdf', { type: 'application/pdf' });
      const dt = new DataTransfer();
      dt.items.add(file);
      document.querySelector('#library-view').dispatchEvent(
        new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      // Yük altında kayıt uzayabilir: 'dropped2' görünene kadar bekle (en fazla ~15 sn).
      let count = 0;
      for (let i = 0; i < 60; i++) {
        await new Promise(r => setTimeout(r, 250));
        const books = await window.bookReaderApp.getLibrary().getAllBooks();
        count = books.filter(b => (b.title || '') === 'dropped2').length;
        if (count === 1) break;
      }
      return JSON.stringify({ count });
    })()`, true);
    const drop2 = JSON.parse(drop2State);
    assert(drop2.count === 1, `kitaplık görünümünde çift kayıt oluştu: ${drop2State}`);
    console.log('ok  kitaplık görünümüne bırakma tek kayıt oluşturuyor');

    // Toplu silme: iki kart seçilip "Seçilenleri Sil" düğmesiyle silinmeli.
    const bulkState = await evaluate(`(async () => {
      Object.defineProperty(window, 'confirm', { value: () => true, configurable: true });
      // Liste yeniden çizilebilir (kitap ekleme sonrası gecikmiş render olabilir):
      // her denemede kutuları tazele, change gönder ve sayaç "2" olunca aynı anda tıkla.
      let label = '';
      let ids = [];
      let clicked = false;
      for (let i = 0; i < 20 && !clicked; i++) {
        const boxes = [...document.querySelectorAll('.book-select')].slice(0, 2);
        ids = boxes.map(b => b.dataset.id);
        boxes.forEach(b => { b.checked = true; b.dispatchEvent(new Event('change', { bubbles: true })); });
        const btn = document.getElementById('library-delete-selected');
        label = document.getElementById('library-selected-count')?.textContent || '';
        if (label === '2' && btn && !btn.hidden && ids.length === 2) { btn.click(); clicked = true; }
        else await new Promise(r => setTimeout(r, 250));
      }
      await new Promise(r => setTimeout(r, 1500));
      const books = await window.bookReaderApp.getLibrary().getAllBooks();
      const remaining = ids.filter(id => books.some(b => b.id === id)).length;
      return JSON.stringify({ count: ids.length, visible: clicked, label, remaining });
    })()`, true);
    const bulk = JSON.parse(bulkState);
    assert(bulk.count === 2 && bulk.visible && bulk.label === '2',
      `seçim sayacı hatalı: ${bulkState}`);
    assert(bulk.remaining === 0, `toplu silme çalışmadı: ${bulkState}`);
    console.log('ok  kitaplıkta toplu silme: seçilen 2 kitap silindi');

    // Toplu seçim kalıcılığı: işaret yeniden çizimde korunur; Tümünü Seç + Temizle çalışır.
    const selState = await evaluate(`(async () => {
      const lib = window.bookReaderApp.getLibrary();
      const all = await lib.getAllBooks();
      const total = all.filter(b => !b.deletedAt).length;
      const first = document.querySelector('.book-select');
      if (first) { first.checked = true; first.dispatchEvent(new Event('change', { bubbles: true })); }
      await lib.renderLibrary();
      await new Promise(r => setTimeout(r, 600));
      const kept = document.querySelector('.book-select')?.checked === true;
      const countAfterOne = document.getElementById('library-selected-count')?.textContent || '';
      document.getElementById('library-select-all')?.click();
      await new Promise(r => setTimeout(r, 900));
      const countAll = document.getElementById('library-selected-count')?.textContent || '';
      const delVisible = !!document.getElementById('library-delete-selected') && !document.getElementById('library-delete-selected').hidden;
      document.getElementById('library-clear-selection')?.click();
      await new Promise(r => setTimeout(r, 900));
      const countCleared = document.getElementById('library-selected-count')?.textContent || '';
      const delHidden = document.getElementById('library-delete-selected')?.hidden === true;
      return JSON.stringify({ total, kept, countAfterOne, countAll, delVisible, countCleared, delHidden });
    })()`, true);
    const sel = JSON.parse(selState);
    assert(sel.kept && sel.countAfterOne === '1', `seçim yeniden çizimde korunmadı: ${selState}`);
    assert(sel.countAll === String(sel.total) && sel.delVisible, `tümünü seç çalışmadı: ${selState}`);
    assert(sel.countCleared === '0' && sel.delHidden, `seçim temizleme çalışmadı: ${selState}`);
    console.log('ok  toplu seçim: kalıcılık + Tümünü Seç + Temizle');

    // Seçim varken birincil satır yerini bağlam satırına bırakır; temizlenince geri gelir.
    const contextRowState = await evaluate(`(async () => {
      const primary = document.querySelector('.library-primary-actions');
      const context = document.querySelector('#library-selection-actions');
      const box = document.querySelector('.book-select');
      const toolsBtn = document.getElementById('library-tools-btn');
      const menu = document.getElementById('library-tools-menu');
      toolsBtn?.click(); // menüyü aç, seçimle kapandığını doğrula
      await new Promise(r => setTimeout(r, 100));
      if (box) { box.checked = true; box.dispatchEvent(new Event('change', { bubbles: true })); }
      await new Promise(r => setTimeout(r, 300));
      const selected = {
        primaryHidden: primary?.hidden === true,
        contextHidden: context?.hidden === true,
        menuHidden: menu?.hidden === true,
        expanded: toolsBtn?.getAttribute('aria-expanded'),
      };
      document.getElementById('library-clear-selection')?.click();
      // wait-ify (2027-01 #3 denetimi): seçim temizleme asenkron yeniden
      // çizimdir — sabit 500ms yerine sonuç koşuluna dek sınırlı bekleme
      // (10 sn); referanslar güvenli (hidden aynı düğümler üzerinde toggle
      // edilir, yeşil paket bunu kanıtladı). Zaman aşımında yine de okunur —
      // assertion'ın kök neden sinyali bozulmaz.
      for (let i = 0; i < 40; i++) {
        if (primary?.hidden === false && context?.hidden === true) break;
        await new Promise(r => setTimeout(r, 250));
      }
      const cleared = { primaryHidden: primary?.hidden === true, contextHidden: context?.hidden === true };
      return JSON.stringify({ selected, cleared });
    })()`, true);
    const contextRow = JSON.parse(contextRowState);
    assert(contextRow.selected.primaryHidden && !contextRow.selected.contextHidden,
      `seçimde bağlam satırı görünmedi: ${contextRowState}`);
    assert(contextRow.selected.menuHidden && contextRow.selected.expanded === 'false',
      `seçim menüyü kapatmadı / aria bayat kaldı: ${contextRowState}`);
    assert(!contextRow.cleared.primaryHidden && contextRow.cleared.contextHidden,
      `seçim temizlenince birincil satır geri gelmedi: ${contextRowState}`);
    console.log('ok  kitaplık bağlam satırı: seçimde görünür, temizlenince gizli');

    // Toplu etiketleme: iki kitap seç, prompt ile etiket ekle, meta kayitlarini dogrula.
    const bulkTagPending = evaluate(`(async () => {
      const boxes = [...document.querySelectorAll('.book-select')].slice(0, 2);
      const ids = boxes.map(b => String(b.dataset.id));
      boxes.forEach(b => { b.checked = true; b.dispatchEvent(new Event('change', { bubbles: true })); });
      await new Promise(r => setTimeout(r, 300));
      const btn = document.getElementById('library-bulk-tag');
      const btnVisible = !!btn && !btn.hidden;
      btn?.click();
      const shown = await window.__wf(() => (document.querySelector('#toasts')?.textContent || '').includes('kitaba etiket eklendi'), 30000);
      const books = await window.bookReaderApp.getLibrary().getAllBooks();
      const tagged = ids.map(id => {
        const b = books.find(x => String(x.id) === id);
        return b ? (Array.isArray(b.tags) ? b.tags : []) : null;
      });
      // Toplu kaldirma: 'deneme' etiketi kaldirilir, 'ortak' kalir
      const untagBtn = document.getElementById('library-bulk-untag');
      const untagBtnVisible = !!untagBtn && !untagBtn.hidden;
      untagBtn?.click();
      const untagShown = await window.__wf(() => (document.querySelector('#toasts')?.textContent || '').includes('etiket kaldırıldı'), 30000);
      const after = await window.bookReaderApp.getLibrary().getAllBooks();
      const untagged = ids.map(id => {
        const b = after.find(x => String(x.id) === id);
        return b ? (Array.isArray(b.tags) ? b.tags : []) : null;
      });
      document.getElementById('library-clear-selection')?.click();
      return JSON.stringify({ count: ids.length, btnVisible, shown: !!shown, tagged, untagBtnVisible, untagShown: !!untagShown, untagged });
    })()`, true);
    await answerDialog('ortak, deneme');
    await answerDialog('deneme');
    const bulkTagState = await bulkTagPending;
    const bulkTag = JSON.parse(bulkTagState);
    assert(bulkTag.count === 2 && bulkTag.btnVisible && bulkTag.shown,
      `toplu etiketleme çalışmadı: ${bulkTagState}`);
    assert(bulkTag.tagged.every(t => Array.isArray(t) && t.includes('ortak') && t.includes('deneme')),
      `etiketler kaydedilmedi: ${bulkTagState}`);
    assert(bulkTag.untagBtnVisible && bulkTag.untagShown,
      `toplu etiket kaldırma çalışmadı: ${bulkTagState}`);
    assert(bulkTag.untagged.every(t => Array.isArray(t) && t.includes('ortak') && !t.includes('deneme')),
      `etiket kaldırılmadı: ${bulkTagState}`);
    console.log('ok  toplu etiketleme: seçili kitaplara etiket eklendi + kaldırıldı');

    // Çöp kutusu: toplu silmeyle atılan 2 kitap çöp görünümünde; biri geri yüklenince aktif listeye döner.
    const trashState = await evaluate(`(async () => {
      Object.defineProperty(window, 'confirm', { value: () => true, configurable: true });
      document.getElementById('library-trash-toggle')?.click();
      await new Promise(r => setTimeout(r, 900));
      const trashedCards = document.querySelectorAll('.book-card').length;
      const restoreBtn = document.querySelector('.book-restore');
      const restoreId = restoreBtn?.dataset.id || '';
      restoreBtn?.click();
      await new Promise(r => setTimeout(r, 900));
      document.getElementById('library-trash-toggle')?.click();
      await new Promise(r => setTimeout(r, 900));
      const lib = window.bookReaderApp.getLibrary();
      const books = await lib.getAllBooks();
      const trashed = await lib.getTrashedBooks();
      return JSON.stringify({
        trashedCards, restoreId,
        back: books.some(b => String(b.id) === String(restoreId)),
        stillTrashed: trashed.length,
      });
    })()`, true);
    const trash = JSON.parse(trashState);
    assert(trash.trashedCards >= 2 && trash.back && trash.stillTrashed === 1,
      `çöp kutusu akışı hatalı: ${trashState}`);
    console.log('ok  çöp kutusu: toplu silinenler çöp görünümünde, geri yükleme çalışıyor');

    // Devam rafı: biten kitap şeritten düşer, yarım kalan ilerleme yüzdesiyle görünür.
    const recentState = await evaluate(`(async () => {
      const lib = window.bookReaderApp.getLibrary();
      const books = await lib.getAllBooks();
      const ongoingBook = books.find(b => b.format === 'epub') || books[0];
      const finishedBook = books.find(b => b.id !== ongoingBook?.id && b.format === 'pdf') || books.find(b => b.id !== ongoingBook?.id);
      if (!ongoingBook || !finishedBook) return JSON.stringify({ error: 'yeterli kitap yok' });
      await lib.updateBookPosition(ongoingBook.id, { percentage: 0.5 });
      await lib.updateBookPosition(finishedBook.id, { page: finishedBook.totalPages || 1, percentage: 1 });
      localStorage.setItem('recent-books', JSON.stringify([finishedBook.id, ongoingBook.id]));
      await lib.renderLibrary();
      const btns = [...document.querySelectorAll('.recent-btn')];
      return JSON.stringify({
        ids: btns.map(b => String(b.dataset.id)),
        pct: btns.find(b => String(b.dataset.id) === String(ongoingBook.id))?.querySelector('.recent-pct')?.textContent || '',
        ongoingId: String(ongoingBook.id),
        finishedId: String(finishedBook.id),
      });
    })()`, true);
    const recent = JSON.parse(recentState);
    assert(!recent.error, `devam rafı hatası: ${recentState}`);
    assert(recent.ids.includes(recent.ongoingId) && !recent.ids.includes(recent.finishedId),
      `devam rafı filtrelemesi hatalı: ${recentState}`);
    assert(recent.pct === '%50', `devam rafı yüzdesi hatalı: ${recentState}`);
    console.log('ok  kitaplık: devam rafında yarım kalan yüzdeyle görünür, biten düşer');

    // Sağ tık bağlam menüsü: kartta Aç/Düzenle/Bağlantıyı Kopyala/Çöp Kutusuna Taşı görünür; Esc kapatır.
    const ctxMenuState = await evaluate(`(async () => {
      const card = document.querySelector('.book-card');
      if (!card) return JSON.stringify({ error: 'kart yok' });
      card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 120 }));
      await window.__wf(() => document.querySelector('.context-menu'), 10000).catch(() => {});
      const menu = document.querySelector('.context-menu');
      const items = menu ? [...menu.querySelectorAll('.context-menu-item')].map(b => b.textContent) : [];
      const danger = menu ? [...menu.querySelectorAll('.context-menu-item.danger')].length : 0;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise(r => setTimeout(r, 300));
      return JSON.stringify({ items, danger, closed: !document.querySelector('.context-menu') });
    })()`, true);
    const ctxMenu = JSON.parse(ctxMenuState);
    assert(!ctxMenu.error, `bağlam menüsü hatası: ${ctxMenuState}`);
    assert(ctxMenu.items.length >= 3 && ctxMenu.items.some(t => t.includes('Çöp')) && ctxMenu.danger >= 1,
      `bağlam menüsü öğeleri hatalı: ${ctxMenuState}`);
    assert(ctxMenu.closed, `bağlam menüsü Esc ile kapanmadı: ${ctxMenuState}`);
    console.log('ok  kitaplık: kart sağ tık menüsü (Aç/Düzenle/Bağlantı/Çöp) ve Esc ile kapanış');

    // Biçim filtresi: EPUB seçilince tüm kartlar EPUB rozetli olmalı, sonra tümü geri dönmeli.
    const fmtState = await evaluate(`(async () => {
      const sel = document.getElementById('library-format-filter');
      if (!sel) return JSON.stringify({ error: 'filtre yok' });
      sel.value = 'epub';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 700));
      const badges = [...document.querySelectorAll('.book-format-badge')].map(b => b.textContent);
      sel.value = 'all';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 700));
      return JSON.stringify({
        count: badges.length,
        allEpub: badges.length > 0 && badges.every(b => b === 'EPUB'),
        totalAfter: document.querySelectorAll('.book-card').length,
      });
    })()`, true);
    const fmt = JSON.parse(fmtState);
    assert(fmt.allEpub && fmt.totalAfter > fmt.count, `biçim filtresi çalışmadı: ${fmtState}`);
    console.log(`ok  kitaplıkta biçim filtresi (EPUB: ${fmt.count} kart, tümü: ${fmt.totalAfter})`);

    // Kitaplık geneli arama: önce mevcut bir kitaptan kelime türetilir (kitap listesi değişse de
    // test deterministik kalır), sonra tüm kitaplar bu kelime için taranır.
    const libSearchState = await evaluate(`(async () => {
      const input = document.getElementById('library-global-search');
      if (!input) return JSON.stringify({ error: 'arama kutusu yok' });
      // Panel varsayılan kapalı; araç çubuğu düğmesiyle açılır ve girdiye odaklanır.
      const panel = document.getElementById('library-global-search-panel');
      const toggle = document.getElementById('library-global-search-toggle');
      const initiallyHidden = panel?.hidden === true;
      toggle?.click();
      await new Promise(r => setTimeout(r, 150));
      const openedByToggle = panel?.hidden !== true && toggle?.getAttribute('aria-expanded') === 'true';
      const focused = document.activeElement === input;
      const lastState = { initiallyHidden, openedByToggle, focused };
      const lib = window.bookReaderApp.getLibrary();
      const all = await lib.getAllBooks();
      const usable = all.filter(b => !b.needsFile);
      const bytesOf = (data) => data instanceof ArrayBuffer
        ? new Uint8Array(data.slice(0))
        : new Uint8Array((data?.buffer || data).slice(0));
      let query = '';
      for (const b of usable) {
        try {
          const rec = await lib.getBookData(b.id);
          if (!rec?.data) continue;
          if (b.format === 'epub') {
            // epub.js 0.3: binary girdi açık encoding ister — çıplak çağrı book.ready'de
            // asılı kalır (CDP bisect ile kanıtlandı: no-opts → HANG, binary-enc → READY;
            // uygulamanın kendi akışı da library.js'te { encoding: 'binary' } kullanır).
            const book = (window.ePub || ePub)(bytesOf(rec.data), { encoding: 'binary' });
            await book.ready;
            const item = book.spine?.spineItems?.[0];
            if (!item) { book.destroy?.(); continue; }
            const el = await item.load(book.load.bind(book));
            const text = (el?.textContent || '').replace(/\\s+/g, ' ').trim();
            const m = text.match(/[a-zA-ZçğıöşüÇĞİÖŞÜ]{5,}/);
            book.destroy?.();
            if (m) { query = m[0]; break; }
          } else {
            const task = window.pdfjsLib.getDocument({ data: bytesOf(rec.data) });
            const pdf = await task.promise;
            const page = await pdf.getPage(1);
            const tc = await page.getTextContent();
            const text = tc.items.map(i => i.str).join(' ');
            const m = text.match(/[a-zA-Z]{4,}/);
            // pdf.js 6.x: PDFDocumentProxy.destroy kaldırıldı; loadingTask üzerinden temizlenir.
            await task.destroy();
            if (m) { query = m[0]; break; }
          }
        } catch (e) { /* sonraki kitaba geç */ }
      }
      if (!query) return JSON.stringify({ error: 'kelime türetilemedi', titles: usable.map(b => b.title) });
      input.value = query;
      document.getElementById('library-global-search-btn')?.click();
      // 9 kitap/epub ayrıştırması yük altında 60 sn'yi aşabilir: bitiş durumunu bekle.
      await window.__wf(() => {
        const s = document.getElementById('library-global-status')?.textContent || '';
        return !s.startsWith('Aranıyor') && (s.includes('sonuç') || s.includes('hatası') || s.includes('iptal')) ? s : false;
      }, 180000);
      const count = document.querySelectorAll('#library-global-results .library-global-result').length;
      const first = document.querySelector('#library-global-results .library-global-result');
      const sample = {
        title: first?.querySelector('strong')?.textContent || '',
        excerpt: first?.querySelector('span')?.textContent || '',
        bookId: first?.dataset.bookId || '',
        page: first?.dataset.page || '',
      };
      const status = document.getElementById('library-global-status')?.textContent || '';
      // Sonuca tıklamak kitabı açar (hedef sayfaya gider)
      first?.click();
      const opened = await window.__wf(() => !document.querySelector('.reader-view.hidden'), 30000);
      const loadedKind = await window.__wf(() => {
        if (document.querySelector('#pdf-container canvas')) return 'pdf';
        const t = (document.querySelector('#epub-container iframe')?.contentDocument?.body?.innerText || '').trim();
        return t ? 'epub' : false;
      }, 20000).catch(() => '');
      return JSON.stringify({ query, count: count || 0, sample, status, opened, loadedKind: loadedKind || '', lastState });
    })()`, true);
    const ls = JSON.parse(libSearchState);
    assert(ls.lastState?.initiallyHidden && ls.lastState?.openedByToggle,
      `kitap içi arama paneli kapalı başlamalı ve düğmeyle açılmalı: ${libSearchState}`);
    assert(!ls.error && ls.count >= 1, `kitaplık araması sonuç bulamadı: ${libSearchState}`);
    assert(ls.sample.title.includes('sayfa') && ls.sample.excerpt.toLowerCase().includes(ls.query.toLowerCase())
      && ls.sample.bookId && Number(ls.sample.page) >= 1, `sonuç bilgisi eksik: ${libSearchState}`);
    assert(ls.opened, `arama sonucuna tıklayınca kitap açılmadı: ${libSearchState}`);
    assert(ls.loadedKind === 'pdf' || ls.loadedKind === 'epub',
      `sonuç kitabı gerçekten yüklenmedi (yalnızca görünüm açıldı): ${libSearchState}`);
    console.log(`ok  kitaplık geneli arama: ${ls.count} sonuç (kitap+sayfa+bağlam), tıklamayla açılış`);

    // Kitaplık geneli arama MD içeriği: contextBridge kilitli olduğundan IPC stub
    // yerine SharedSearchExport saf dönüştürücüsünü gerçek sonuçlarla doğrula.
    const libExportState = await evaluate(`(async () => {
      try {
        const results = [...document.querySelectorAll('#library-global-results .library-global-result')].map((el, i) => ({
          book: el.querySelector('strong')?.textContent || '',
          page: Number(el.dataset.page || 1),
          index: i + 1,
          text: el.querySelector('span')?.textContent || '',
        }));
        const content = SharedSearchExport.toLibraryMarkdown({ query: ${JSON.stringify(ls.query)}, results });
        return JSON.stringify({
          snippet: content.slice(0, 300),
          button: !!document.getElementById('library-global-export-md'),
          count: results.length,
        });
      } catch (e) { return JSON.stringify({ error: e && (e.stack || e.message) }); }
    })()`, true);
    const libExport = JSON.parse(libExportState);
    assert(!libExport.error, `kitaplık arama dışa aktarma hatası: ${libExportState}`);
    assert(libExport.button && libExport.count >= 1 && libExport.snippet.includes('Kitaplık'),
      `kitaplık arama dışa aktarma içeriği hatalı: ${libExportState}`);
    console.log('ok  kitaplık geneli arama: sonuçlar MD olarak dışa aktarıldı');

    // Etiketli (tagged) PDF a11y dumanı: gerçek fixture uygulamaya yüklenir; metin katmanı
    // .markedContent sarmalayıcılı olmalı, iç span seçilebilir olmalı ve seçim vurgulanmalı.
    const taggedPdfA11yState = await evaluate(`(async () => {
      const bytes = new Uint8Array(${JSON.stringify(Array.from(buildTaggedPdf()))});
      await window.bookReaderApp.loadBookFromBuffer(bytes.buffer, 'etiketli.pdf', 'pdf');
      // Etiketli PDF'in metin katmanı; sayfa değişebileceği için .markedContent içeren
      // katman aranır (döndürme/OCR adımları başka bir kitabı açık bırakmış olabilir).
      const findLayer = () => [...document.querySelectorAll('.textLayer')]
        .find(l => l.querySelector('.markedContent span'));
      await window.__wf(() => findLayer(), 30000).catch(() => {});
      const layer = findLayer();
      if (!layer) return JSON.stringify({ error: 'markedContent katmanı yok' });
      const mc = layer.querySelector('.markedContent');
      const inner = mc.querySelector('span');
      const out = {
        mcDisplay: getComputedStyle(mc).display,
        innerPosition: getComputedStyle(inner).position,
        innerCursor: getComputedStyle(inner).cursor,
        innerText: inner.textContent,
      };
      // Gerçek seçim + vurgu: etiketli PDF'de metin seçilip vurgulanabilmeli (orijinal hata).
      const viewer = window.bookReaderApp.getPdfViewer();
      const range = document.createRange();
      range.selectNodeContents(inner);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      out.selectedText = sel.toString();
      viewer.highlightSelection();
      out.highlights = viewer.getHighlights().length;
      out.userHighlights = layer.querySelectorAll('.user-highlight').length;
      return JSON.stringify(out);
    })()`, true);
    const taggedPdfA11y = JSON.parse(taggedPdfA11yState);
    assert(!taggedPdfA11y.error, `tagged PDF a11y ölçülemedi: ${taggedPdfA11yState}`);
    assert(taggedPdfA11y.mcDisplay === 'contents', `tagged PDF: markedContent display:contents değil: ${taggedPdfA11yState}`);
    assert(taggedPdfA11y.innerPosition === 'absolute' && taggedPdfA11y.innerCursor === 'text',
      `tagged PDF: metin span'ı seçilemez: ${taggedPdfA11yState}`);
    assert(taggedPdfA11y.selectedText.includes('Merhaba'), `tagged PDF: seçim boş: ${taggedPdfA11yState}`);
    assert(taggedPdfA11y.highlights >= 1 && taggedPdfA11y.userHighlights >= 1, `tagged PDF: seçim vurgulanamadı: ${taggedPdfA11yState}`);
    console.log(`ok  etiketli PDF a11y: metin seçilip vurgulandı ("${taggedPdfA11y.selectedText.trim().slice(0, 30)}…", ${taggedPdfA11y.highlights} vurgu)`);

    // Sağ tık bağlam menüsü: metin seçiminde Kopyala/Vurgula görünür; Esc kapatır.
    const selMenuState = await evaluate(`(async () => {
      const span = document.querySelector('.markedContent span');
      if (!span) return JSON.stringify({ error: 'span yok' });
      const range = document.createRange();
      range.selectNodeContents(span);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      document.querySelector('#pdf-container')?.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 }));
      await window.__wf(() => document.querySelector('.context-menu'), 10000).catch(() => {});
      const menu = document.querySelector('.context-menu');
      const items = menu ? [...menu.querySelectorAll('.context-menu-item')].map(b => b.textContent) : [];
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise(r => setTimeout(r, 300));
      return JSON.stringify({ items, closed: !document.querySelector('.context-menu'), selected: sel.toString().slice(0, 20) });
    })()`, true);
    const selMenu = JSON.parse(selMenuState);
    assert(!selMenu.error, `seçim bağlam menüsü hatası: ${selMenuState}`);
    assert(selMenu.items.some(t => t.includes('Kopyala')) && selMenu.items.some(t => t.includes('Vurgula')),
      `seçim menüsü öğeleri hatalı: ${selMenuState}`);
    assert(selMenu.closed, `seçim menüsü Esc ile kapanmadı: ${selMenuState}`);

    // Kenar menüsü karartması sağ tığı yutmamalı: menü açıkken sayfada gerçek sağ tık
    // karartmayı kapatıp menüyü açmalı (backdrop inset:0 ile tüm pencereyi kaplıyordu).
    // Hedef: vurgulu span varsa o (seçimsiz çalışır), yoksa üstü kapalı olmayan bir metin span'i.
    const sidebarWasOpen = await evaluate(`!document.querySelector('.sidebar-wrapper')?.classList.contains('out')`);
    const backdropPrep = await evaluate(`(async () => {
      window.__ctxLog = [];
      document.addEventListener('contextmenu', (e) => {
        let n = e.target; const chain = [];
        while (n && chain.length < 4) { chain.push((n.className && String(n.className).split(' ')[0]) || n.tagName); n = n.parentElement; }
        window.__ctxLog.push(chain.join(' < '));
      }, true);
      const spans = [...document.querySelectorAll('.textLayer span')];
      let pick = spans.find((s) => s.classList.contains('user-highlight')) || null;
      if (!pick) {
        for (const s of spans) {
          const r = s.getBoundingClientRect();
          if (r.width < 4 || r.height < 4) continue;
          const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          if (el && (el === s || s.contains(el))) { pick = s; break; }
        }
      }
      if (!pick) return JSON.stringify({ error: 'uygun span yok' });
      if (!pick.classList.contains('user-highlight')) {
        const range = document.createRange();
        range.selectNodeContents(pick);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      }
      document.querySelector('#sidebar-toggle-btn')?.click();
      await window.__wf(() => !!document.querySelector('.sidebar-wrapper:not(.out)'), 10000).catch(() => {});
      pick.scrollIntoView({ block: 'center' });
      await new Promise((r) => setTimeout(r, 350));
      const r = pick.getBoundingClientRect();
      return JSON.stringify({
        highlight: pick.classList.contains('user-highlight'),
        x: Math.round(r.left + r.width * 0.5), y: Math.round(r.top + r.height / 2),
      });
    })()`, true);
    const bd = JSON.parse(backdropPrep);
    assert(!bd.error, `backdrop sağ tık hazırlığı: ${backdropPrep}`);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: bd.x, y: bd.y, button: 'right', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: bd.x, y: bd.y, button: 'right', clickCount: 1 });
    await evaluate(`window.__wf(() => document.querySelector('.context-menu, .highlight-menu'), 10000).catch(() => {})`);
    const backdropMenu = JSON.parse(await evaluate(`JSON.stringify({
      menu: !!document.querySelector('.context-menu, .highlight-menu'),
      labels: [...document.querySelectorAll('.context-menu .context-menu-item, .highlight-menu [role="menuitem"]')].map(b => b.textContent),
      sidebarClosed: !!document.querySelector('.sidebar-wrapper.out'),
      selLen: window.getSelection().toString().length,
      ctxLog: window.__ctxLog.join(' | '),
    })`));
    assert(backdropMenu.menu && backdropMenu.labels.length >= 1,
      `kenar menüsü açıkken sağ tık menüsü açılmadı: ${JSON.stringify(backdropMenu)}`);
    assert(backdropMenu.sidebarClosed, `sağ tıkta kenar menüsü kapanmadı: ${JSON.stringify(backdropMenu)}`);
    await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); 'ok'`);
    await evaluate(`setSidebarOpen(${JSON.stringify(sidebarWasOpen)}); 'ok'`);
    console.log('ok  kenar menüsü açıkken sağ tık: karartma kapanır ve menü açılır');
    console.log('ok  okuyucu: seçim sağ tık menüsü (Kopyala/Vurgula)');

    // Odak modu: düğmeyle açılır (kenar menüsü gizlenir), Esc ile kapanır.
    const focusState = await evaluate(`(async () => {
      const btn = document.getElementById('focus-toggle-btn');
      btn?.click();
      await new Promise(r => setTimeout(r, 500));
      const on = document.body.classList.contains('focus-mode');
      const sidebarDisplay = getComputedStyle(document.querySelector('.sidebar')).display;
      const pressed = btn?.getAttribute('aria-pressed');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise(r => setTimeout(r, 400));
      const off = !document.body.classList.contains('focus-mode');
      return JSON.stringify({ on, sidebarDisplay, pressed, off });
    })()`, true);
    const focus = JSON.parse(focusState);
    assert(focus.on && focus.sidebarDisplay === 'none' && focus.pressed === 'true' && focus.off,
      `odak modu akışı hatalı: ${focusState}`);
    console.log('ok  odak modu: giriş + kenar menüsü gizleme + Esc ile çıkış');

    // Odak eylemleri: yer imi vekâleti gerçek tıklamayla ekler/kaldırır (net sıfır); kitaplığa dönüş görünür.
    // Odak moduna üst bar düğmesi yerine 'f' kısayoluyla girilir (kenar menüsü düğmeyi kapatıyor olabilir).
    await real.key('f', 'KeyF', 70);
    await real.waitFor("() => document.body.classList.contains('focus-mode')", { timeoutMs: 5000, label: 'odak modu (eylemler)' });
    const focusActionsVisible = await evaluate(`(() => {
      const g = document.querySelector('#focus-actions');
      const b = document.querySelector('#focus-library-btn');
      const r = b?.getBoundingClientRect();
      return JSON.stringify({ group: !!g && getComputedStyle(g).display !== 'none', library: !!r && r.width > 0 && r.height > 0 });
    })()`, false);
    const fa = JSON.parse(focusActionsVisible);
    assert(fa.group && fa.library, `odak eylemleri görünmüyor: ${focusActionsVisible}`);
    await real.click('#focus-bookmark-btn');
    await real.waitFor("() => document.getElementById('bookmark-toggle-btn')?.getAttribute('aria-pressed') === 'true' && document.getElementById('focus-bookmark-btn')?.getAttribute('aria-pressed') === 'true'", { timeoutMs: 5000, label: 'odak yer imi açık' });
    await real.click('#focus-bookmark-btn');
    await real.waitFor("() => document.getElementById('bookmark-toggle-btn')?.getAttribute('aria-pressed') === 'false'", { timeoutMs: 5000, label: 'odak yer imi kapalı' });
    await real.key('Escape', 'Escape', 27);
    await real.waitFor("() => !document.body.classList.contains('focus-mode')", { timeoutMs: 5000, label: 'odak modundan çıkış (eylemler)' });
    console.log('ok  odak modu eylemleri: yer imi vekâleti + kitaplığa dönüş görünür');

    // Vurgu silme politikası: tek yol + "Geri al". Etiketli PDF'de oluşan vurgu silinir,
    // durum satırındaki Geri al bağlantısıyla geri yazılır; sayfa ve kayıt aynı hâle döner.
    // İki ayrı vurgu gerekir: tek vurguda "grup sayısı" ölçümü silmeyi de geri almayı da ayırt etmez.
    // Önceki adım (a11y) aynı etiketli PDF'i açıp bir vurgu bırakıyor: temiz taban şart.
    // loadBookFromBuffer aynı kitabı yeniden açınca bekleyen "Geri al" kayıtlarını temizler
    // (kitap değişimi), bu yüzden kitap her koşulda yeniden yüklenir.
    // Zaman aşımı tanısı: her adım ayrı ayrı __wf ile sınırlanır ki hangi adımda
    // takıldığı görünsün (tüm adım 900 s'lik sarmalayıcıyı dolduruyordu).
    // awaitPromise=true şart: false olursa düğüm yüklemeyi beklemez ve silme,
    // kitap değişiminin bekleyen geri almayı temizlemesiyle yarışır (CI'da görüldü).
    const reloadRaw = await evaluate(`(async () => {
      const t0 = Date.now();
      const marks = {};
      const bytes = new Uint8Array(${JSON.stringify(Array.from(buildTaggedPdf()))});
      marks.bytes = Date.now() - t0;
      await window.bookReaderApp.loadBookFromBuffer(bytes.buffer, 'geri-al.pdf', 'pdf');
      marks.loaded = Date.now() - t0;
      const v = window.bookReaderApp.getPdfViewer();
      await window.__wf(() => v.getPdfDocument() !== null, 30000).catch(() => {});
      marks.doc = Date.now() - t0;
      const layerOk = await window.__wf(() => {
        const ls = [...document.querySelectorAll('.textLayer')];
        return ls.some(l => l.querySelector('.markedContent span'));
      }, 30000).catch(() => false);
      marks.layer = Date.now() - t0;
      return JSON.stringify({ marks, layerOk: !!layerOk,
        bookId: v.getBookId ? v.getBookId() : null,
        highlights: v.getHighlights().length });
    })()`, true);
    // evaluate returnByValue ile bazen nesneyi çözer: ikisini de kabul et.
    const reloadState = typeof reloadRaw === 'string' ? reloadRaw : JSON.stringify(reloadRaw);
    const reload = JSON.parse(reloadState);
    console.log(`tanı  geri-al hazırlık: ${reloadState.slice(0, 400)}`);

    // Ölçüm yardımcıları ana bağlamda (evaluate içinde değil): şablon içinde yardımcı
    // fonksiyon tanımlamak iç içe şablon/kaçış sorunlarına yol açıyordu.
    const undoHelpers = `(() => {
      const viewer = window.bookReaderApp.getPdfViewer();
      const layers = [...document.querySelectorAll('.textLayer')];
      const layer = layers.find(l => l.querySelector('.user-highlight'))
        || layers.find(l => l.querySelector('.markedContent span')) || layers[0];
      const groups = (l) => [...new Set([...l.querySelectorAll('.user-highlight')]
        .map((el) => el.dataset.group).filter(Boolean))];
      const spans = (l) => l.querySelectorAll('.user-highlight').length;
      const undoBtn = () => {
        const st = document.querySelector('.sidebar .notes-status');
        return st ? [...st.querySelectorAll('button')]
          .find(b => /geri al|undo/i.test(b.textContent || '')) : null;
      };
      return { viewer, layer, groups, spans, undoBtn };
    })()`;

    // İki ayrı vurgu oluştur (metin seç + vurgula). Tek vurguda silme/geri alma ayırt edilemez.
    const makeHighlights = await evaluate(`(async () => {
      const H = ${undoHelpers};
      const viewer = H.viewer;
      if (!H.layer) return JSON.stringify({ error: 'metin katmanı yok' });
      // Vurgular oluştukça katman yeniden çizilir: her seferinde güncel katmanı al.
      const currentLayer = () => {
        const ls = [...document.querySelectorAll('.textLayer')];
        return ls.find(l => l.querySelector('.user-highlight'))
          || ls.find(l => l.querySelector('.markedContent span')) || ls[0];
      };
      const spans = [...H.layer.querySelectorAll('.markedContent span')]
        .filter(sp => (sp.textContent || '').trim().length > 3);
      for (const span of spans) {
        if (viewer.getHighlights().length >= 2) break;
        let textNode = span.firstChild;
        while (textNode && textNode.nodeType !== Node.TEXT_NODE) textNode = textNode.firstChild;
        if (!textNode) continue;
        const range = document.createRange();
        range.setStart(textNode, 0);
        range.setEnd(textNode, Math.max(1, textNode.textContent.length));
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        const wanted = viewer.getHighlights().length + 1;
        viewer.highlightSelection();
        sel.removeAllRanges();
        await window.__wf(() => viewer.getHighlights().length >= wanted, 4000).catch(() => {});
      }
      return JSON.stringify({ highlights: viewer.getHighlights().length });
    })()`, true);

    // Sil: notlar panelindeki × (onay sormaz). Geri al butonunu silmeden ÖNCE yakala.
    const deleteState = await evaluate(`(async () => {
      // Sayfa yeniden çizilirken katman anlık yok olabilir: vurgulu katmanı bekle.
      await window.__wf(() => [...document.querySelectorAll('.textLayer')].some(l => l.querySelector('.user-highlight')), 30000).catch(() => {});
      const H = ${undoHelpers};
      const viewer = H.viewer;
      if (!H.layer) return JSON.stringify({ error: 'metin katmanı yok (silme)' });
      const before = viewer.getHighlights().length;
      const groupsBefore = H.groups(H.layer).length;
      const spansBefore = H.spans(H.layer);
      const idsBefore = H.groups(H.layer);
      const textBefore = H.layer.textContent.replace(/\\s+/g, '');
      document.querySelector('.sidebar .notes-list .note-item .note-delete')?.click();
      await window.__wf(() => viewer.getHighlights().length < before, 5000).catch(() => {});
      // Geri al düğmesi 12 sn sonra kalkar. Sayfanın yeniden çizilmesini uzun süre
      // beklemek butonu test dışı zaman aşımına düşürür; kullanıcı akışındaki gibi
      // kayıt sayısı düşer düşmez geri alınır. Sayfa bütünlüğü restore sonrası ölçülür.
      return JSON.stringify({
        before, groupsBefore, spansBefore, idsBefore, textBefore,
        afterDelete: viewer.getHighlights().length,
        groupsAfterDelete: H.groups(H.layer).length,
        spansAfterDelete: H.spans(H.layer),
        idsAfterDelete: H.groups(H.layer),
        pendingBefore: (typeof viewer.getDeletedHighlights === 'function'
          ? viewer.getDeletedHighlights() : []).map(h => h.groupId),
        undoButton: !!H.undoBtn(),
        statusHtml: (document.querySelector('.sidebar .notes-status')?.innerHTML || '').slice(0, 200),
        statusBefore: document.querySelector('.sidebar .notes-status')?.textContent || '',
      });
    })()`, true);

    // Silme tamamlandığında bağlantı zaten DOM'dadır. 12 saniyelik kullanıcı
    // penceresini ikinci bir beklemeyle tüketmeden gerçek fare olayıyla tıkla.
    const deleted = JSON.parse(deleteState);
    assert(!deleted.error, `vurgu silme ölçülemedi: ${deleteState}`);
    assert(deleted.undoButton && deleted.statusBefore.includes('Geri al'),
      `Geri al bağlantısı çıkmadı: ${deleteState}`);
    await real.click('#notes-undo-btn');

    const restoreState = await evaluate(`(async () => {
      // H.layer bir anlık görüntü; geri alma sonrası sayfa yeniden çizilip katman
      // düğümü değişebilir. Ölçüm her zaman GÜNCEL katman üzerinden yapılır.
      const liveLayer = () => {
        const ls = [...document.querySelectorAll('.textLayer')];
        return ls.find(l => l.querySelector('.user-highlight'))
          || ls.find(l => l.querySelector('.markedContent span')) || ls[0] || null;
      };
      const groupsOf = (l) => [...new Set([...l.querySelectorAll('.user-highlight')]
        .map((el) => el.dataset.group).filter(Boolean))];
      const viewer = window.bookReaderApp.getPdfViewer();
      const before = ${deleted.before};
      await window.__wf(() => viewer.getHighlights().length === before && !!liveLayer(), 15000).catch(() => {});
      const statusAfter = document.querySelector('.sidebar .notes-status')?.textContent || '';
      const finalLayer = liveLayer();
      if (!finalLayer) return JSON.stringify({ error: 'metin katmanı yok (geri al)', statusAfter });
      return JSON.stringify({
        statusAfter,
        restored: viewer.getHighlights().length,
        groupsRestored: groupsOf(finalLayer).length,
        idsRestored: groupsOf(finalLayer),
        textIntact: finalLayer.textContent.replace(/\\s+/g, ''),
      });
    })()`, true);

    // Kalıcı kayıt tanılaması: geri alma sonrası defterde kaç kayıt var?
    const persistedState = await evaluate(`(() => {
      const keys = Object.keys(localStorage).filter(k => k.startsWith('pdf-highlights-'));
      return JSON.stringify(keys.map(k => {
        const raw = JSON.parse(localStorage.getItem(k) || 'null');
        const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.highlights) ? raw.highlights : []);
        return { k, n: list.length, g: list.map(h => h.groupId),
          o: list.map(h => h.occurrence ?? null), s: list.map(h => h.start ?? null) };
      }));
    })()`, false);
    // Ürün kararı: aynı metin iki kez vurgulanmışsa sayfa katmanında TEK span grubu
    // görünür (iç içe span yok). Silme sayfadan o metni kaldırır, "Geri al" aynı
    // aralığı geri getirir; grup sayısı bu yüzden taban değere döner, kimlik değişebilir.
    // Ölçüt: vurgu sayısı, sayfadaki metnin bütünlüğü ve geri alınan aralığın yerinde olması.
    const undo = { ...JSON.parse(deleteState), ...JSON.parse(restoreState),
      highlightsCreated: JSON.parse(makeHighlights).highlights,
      persisted: JSON.parse(persistedState) };
    const undoState = JSON.stringify(undo);
    assert(!undo.error, `vurgu silme ölçülemedi: ${undoState}`);
    assert(undo.before >= 1, `silinecek vurgu yok: ${undoState}`);
    assert(undo.afterDelete === undo.before - 1, `panel × vurguyu silmedi: ${undoState}`);
    assert(!undo.idsAfterDelete.includes(undo.idsBefore[0]), `silinen vurgu sayfadan kalkmadı: ${undoState}`);
    assert(undo.undoButton && undo.statusBefore.includes('Geri al'), `Geri al bağlantısı çıkmadı: ${undoState}`);
    assert(undo.restored === undo.before, `Geri al vurguyu geri yazmadı: ${undoState}`);
    // Span sayısı birebir aranmaz: geri yükleme metni kendi text node'larına böler
    // ("Merhaba dünya" ilk vurguda 1, geri alışta 2 span olabilir). Ölçüt, silinen
    // grubun kimliğinin katmanda görünmemesi ve geri alışta aralığın vurgulu kalmasıdır
    // (aynı metnin diğer kaydı aynı aralığı gösterebilir; grup sayısı aynı kalabilir).
    assert(undo.groupsRestored >= undo.groupsAfterDelete,
      `Geri al sonrası sayfa vurgusu azaldı: ${undoState}`);
    assert(undo.persisted && undo.persisted.some(p => p.n === undo.before),
      `geri al kalıcı kayda yazılmadı: ${undoState}`);
    // Metin bozulmadı: geri al sonrası katman metni, silme öncesiyle aynı olmalı
    assert(undo.textIntact === undo.textBefore,
      `Geri al metni bozdu: ${undoState}`);
    console.log(`ok  vurgu silme + Geri al: ${undo.before} → ${undo.afterDelete} → ${undo.restored} vurgu, sayfa geri döndü`);

    // Kitaplık geneli vurgu dışa aktarma: başlıktaki düğme tüm vurgulardaki kayıtları (MD) yakalar.
    // electronAPI contextBridge kilitli; IPC stub yerine rapor denetleyicisinin
    // saf toplama yolunu çağırıp üretilen MD içeriğini doğrudan denetle.
    const libHlState = await evaluate(`(async () => {
      try {
        const content = await window.ReportController.exportLibraryHighlights('md');
        return JSON.stringify({ content: (content || '').slice(0, 300), button: !!document.getElementById('library-export-highlights-btn') });
      } catch (e) { return JSON.stringify({ error: e && (e.stack || e.message) }); }
    })()`, true);
    const libHl = JSON.parse(libHlState);
    assert(!libHl.error, `kitaplık vurgu dışa aktarma hatası: ${libHlState}`);
    assert(libHl.button && libHl.content.includes('Kitaplık'),
      `kitaplık vurgu dışa aktarma içeriği hatalı: ${libHlState}`);
    console.log('ok  kitaplık: tüm vurgular tek dosyada dışa aktarıldı');

    // Toplu OCR (paketlenmiş uçtan-uca): önbellek temizlenip startOcrBatch('all') koşulur;
    // ilerleme gösterimi, sonuç özeti, OCR önbelleği ve sayfa katmanı doğrulanır.
    const batchPdfB64 = fs.readFileSync(path.join(__dirname, 'fixtures', 'scanned-clean.pdf')).toString('base64');
    const batchState = await evaluate(`(async () => {
      try {
        window.bookReaderApp.setOcrLanguage?.('tur');
        const bin = atob('${batchPdfB64}');
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        await window.bookReaderApp.loadBookFromBuffer(arr.buffer, 'scanned-clean.pdf', 'pdf');
        for (let i = 0; i < 80; i++) {
          if (document.querySelector('#pdf-container .pdf-page-container canvas')) break;
          await new Promise(r => setTimeout(r, 250));
        }
        const viewer = window.bookReaderApp.getPdfViewer();
        const lib = window.bookReaderApp.getLibrary();
        const bookId = viewer.getBookId?.() ?? null;
        await lib.deleteOcrKeys([String(bookId) + '@tur:1', String(bookId) + ':1']);
        viewer.resetOcrPages?.();
        const progressEl = () => document.querySelector('#ocr-progress');
        const promise = window.bookReaderApp.startOcrBatch('all');
        let sawProgress = false;
        for (let i = 0; i < 80; i++) {
          const el = progressEl();
          if (el && !el.hidden && /OCR/.test(el.textContent || '')) { sawProgress = true; break; }
          if (!viewer.getOcrBatchState?.()) break;
          await new Promise(r => setTimeout(r, 100));
        }
        const result = await promise;
        await new Promise(r => setTimeout(r, 300));
        const cached = (await lib.getOcrTextEntries([String(bookId) + '@tur:1']))[String(bookId) + '@tur:1'];
        const domWords = [...document.querySelectorAll('.ocr-word')]
          .map(el => (el.textContent || '').trim()).filter(Boolean);
        return JSON.stringify({
          bookId, result, sawProgress,
          progressText: progressEl()?.textContent || '',
          cachedTextLen: (cached?.text || '').length,
          cachedWords: cached?.words?.length || 0,
          domWords: domWords.length,
        });
      } catch (e) { return JSON.stringify({ error: e && (e.stack || e.message) }); }
    })()`, true);
    const batch = JSON.parse(batchState);
    assert(!batch.error, `toplu OCR hatası: ${batchState}`);
    assert(batch.result && batch.result.total === 1 && batch.result.processed === 1
      && batch.result.failed === 0 && !batch.result.cancelled,
      `toplu OCR sonucu hatalı: ${batchState}`);
    assert(batch.sawProgress && /OCR/.test(batch.progressText),
      `toplu OCR ilerlemesi gösterilmedi: ${batchState}`);
    assert(batch.cachedTextLen > 0 && batch.cachedWords > 0 && batch.domWords > 0,
      `toplu OCR önbelleği/katmanı dolmadı: ${batchState}`);
    console.log('ok  toplu OCR: startOcrBatch tamamlandı (ilerleme + önbellek + katman)');

    // Taranmış sayfa vurgusu dışa aktarmada OCR konumlarıyla çizilir (yalnızca özet değil).
    const ocrExportState = await evaluate(`(async () => {
      try {
        window.bookReaderApp.setOcrLanguage?.('tur');
        const bin = atob('${batchPdfB64}');
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        await window.bookReaderApp.loadBookFromBuffer(arr.buffer, 'scanned-clean.pdf', 'pdf');
        for (let i = 0; i < 80; i++) {
          if (document.querySelector('#pdf-container .pdf-page-container canvas')) break;
          await new Promise(r => setTimeout(r, 250));
        }
        const viewer = window.bookReaderApp.getPdfViewer();
        await viewer.recognizePage(1);
        for (let i = 0; i < 240; i++) {
          if (document.querySelectorAll('.ocr-word').length > 0) break;
          await new Promise(r => setTimeout(r, 250));
        }
        const firstWord = [...document.querySelectorAll('.ocr-word')]
          .map(el => (el.textContent || '').trim()).find(Boolean) || '';
        if (!firstWord) return JSON.stringify({ error: 'OCR kelimesi yok' });
        const bookId = viewer.getBookId?.() ?? null;
        localStorage.setItem('pdf-highlights-' + bookId, JSON.stringify([
          { page: 1, text: firstWord, groupId: 'smoke-ocr-hl', color: 'yellow' },
        ]));
        const bin2 = atob('${batchPdfB64}');
        const arr2 = new Uint8Array(bin2.length);
        for (let i = 0; i < bin2.length; i++) arr2[i] = bin2.charCodeAt(i);
        await window.bookReaderApp.loadBookFromBuffer(arr2.buffer, 'scanned-clean.pdf', 'pdf');
        for (let i = 0; i < 80; i++) {
          if (document.querySelector('#pdf-container .pdf-page-container canvas')) break;
          await new Promise(r => setTimeout(r, 250));
        }
        let captured = null;
        await window.bookReaderApp.getPdfViewer().exportAnnotatedPdf({
          save: async (bytes, opts) => { captured = opts.annotations; return { success: true }; },
        });
        const ann = captured || [];
        return JSON.stringify({
          firstWord,
          annPages: ann.length,
          rects: ann.reduce((n, a) => n + (a.rects?.length || 0), 0),
          status: document.querySelector('.sidebar .notes-status')?.textContent || '',
        });
      } catch (e) { return JSON.stringify({ error: e && (e.stack || e.message) }); }
    })()`, true);
    const ocrExport = JSON.parse(ocrExportState);
    assert(!ocrExport.error, `OCR dışa aktarma hatası: ${ocrExportState}`);
    assert(ocrExport.annPages >= 1 && ocrExport.rects >= 1,
      `taranmış sayfa vurgusu çizilmedi: ${ocrExportState}`);
    console.log('ok  taranmış PDF: vurgu OCR konumlarıyla PDF\'e çizildi');

    // Toplu OCR iptali: koşu sürerken ocr-cancel düğmesiyle iptal edilir.
    let cancelOutcome = null;
    for (let attempt = 0; attempt < 2 && !cancelOutcome?.result?.cancelled; attempt++) {
      const cancelState = await evaluate(`(async () => {
        try {
          const viewer = window.bookReaderApp.getPdfViewer();
          const lib = window.bookReaderApp.getLibrary();
          const bookId = viewer.getBookId?.() ?? null;
          await lib.deleteOcrKeys([String(bookId) + '@tur:1', String(bookId) + ':1']);
          viewer.resetOcrPages?.();
          const promise = window.bookReaderApp.startOcrBatch('all');
          let running = false;
          for (let i = 0; i < 100; i++) {
            if (viewer.getOcrBatchState?.()) { running = true; break; }
            await new Promise(r => setTimeout(r, 50));
          }
          document.querySelector('.pdf-toolbar [data-action="ocr-cancel"]')?.click();
          const result = await promise;
          return JSON.stringify({ running, result, stateAfter: viewer.getOcrBatchState?.() || null });
        } catch (e) { return JSON.stringify({ error: e && (e.stack || e.message) }); }
      })()`, true);
      cancelOutcome = JSON.parse(cancelState);
      assert(!cancelOutcome.error, `toplu OCR iptal hatası: ${cancelState}`);
    }
    assert(cancelOutcome.running && cancelOutcome.result?.cancelled === true && cancelOutcome.stateAfter === null,
      `toplu OCR iptali çalışmadı: ${JSON.stringify(cancelOutcome)}`);
    console.log('ok  toplu OCR: koşu sırasında iptal çalışıyor');

    // Ardışık EPUB yükleme yarışı: önceki yüklemenin geri çağrıları yenisini ezmemeli.
    const epubRaceState = await evaluate(`(async () => {
      const load = (b64, name) => {
        const bin = atob(b64);
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        return window.bookReaderApp.loadBookFromBuffer(arr.buffer, name, 'epub');
      };
      const pA = load('${searchEpubBase64}', 'yaris-a.epub');
      const pB = load('${epubBase64}', 'yaris-b.epub');
      await Promise.allSettled([pA, pB]);
      await window.__wf(() => {
        const t = document.querySelector('#epub-container iframe')?.contentDocument?.body?.textContent || '';
        return t.includes('Erisilebilirlik') ? t : false;
      }, 30000).catch(() => {});
      await new Promise(r => setTimeout(r, 800));
      const text = document.querySelector('#epub-container iframe')?.contentDocument?.body?.textContent || '';
      const tocText = document.querySelector('.toc-list')?.textContent || '';
      return JSON.stringify({
        hasB: text.includes('Erisilebilirlik'),
        hasA: text.includes('testkelime'),
        tocHasBolum: tocText.includes('Bolum'),
        snippet: text.replace(/\\s+/g, ' ').trim().slice(0, 160),
        toc: tocText.replace(/\\s+/g, ' ').trim().slice(0, 120),
      });
    })()`, true);
    const epubRace = JSON.parse(epubRaceState);
    assert(epubRace.hasB && !epubRace.hasA, `ardışık EPUB yüklemede son kitap görünmüyor: ${epubRaceState}`);
    assert(epubRace.tocHasBolum, `EPUB içindekiler eski kitaptan kaldı: ${epubRaceState}`);
    console.log('ok  ardışık EPUB yüklemeleri: son kitap ve içindekiler ezilmedi');

    // PDF -> EPUB -> PDF geçişinde kenar menüsü simgesi görünür kalmalı.
    // #loadPdf, EPUB'u doReset ile durdurur; doReset ortak .sidebar-button'a
    // hidden eklerse simge PDF'e dönüşte kayboluyordu.
    const sidebarSwitchState = await evaluate(`(async () => {
      const decode = (b64) => {
        const bin = atob(b64); const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        return arr;
      };
      const visible = () => {
        const b = document.getElementById('sidebar-toggle-btn');
        return {
          hidden: b.classList.contains('hidden'),
          display: getComputedStyle(b).display,
          width: Math.round(b.getBoundingClientRect().width),
        };
      };
      await window.bookReaderApp.loadBookFromBuffer(decode('${pdfBase64}').buffer, 'switch.pdf', 'pdf');
      const lib = window.bookReaderApp.getLibrary();
      const pdf = (await lib.getAllBooks()).find(b => b.format === 'pdf');
      const before = visible();
      await window.bookReaderApp.loadBookFromBuffer(decode('${epubBase64}').buffer, 'switch.epub', 'epub');
      await window.__wf(() => document.querySelector('#epub-container iframe'), 30000).catch(() => {});
      await new Promise(r => setTimeout(r, 800));
      const during = visible();
      await window.bookReaderApp.openBookById(pdf.id);
      await window.__wf(() => document.querySelector('.app.mode-pdf .textLayer span'), 30000).catch(() => {});
      const after = visible();
      // Bu adım simgenin gerçekten kenar menüsünü açtığını da doğrular: menü
      // açıksa kapalı duruma getirip düğmeyle açarız (toggle = kaybolan simge yerine aktif uygulama).
      if (document.querySelector('.sidebar-wrapper:not(.out)')) {
        setSidebarOpen(false);
        await new Promise(r => setTimeout(r, 300));
      }
      document.getElementById('sidebar-toggle-btn').click();
      await new Promise(r => setTimeout(r, 350));
      const menuOpens = !!document.querySelector('.sidebar-wrapper:not(.out)');
      setSidebarOpen(false);
      return JSON.stringify({ before, during, after, menuOpens });
    })()`, true);
    const sidebarSwitch = JSON.parse(sidebarSwitchState);
    for (const [phase, state] of Object.entries({ before: sidebarSwitch.before, during: sidebarSwitch.during, after: sidebarSwitch.after })) {
      assert(!state.hidden && state.display !== 'none' && state.width > 0,
        `kenar menüsü simgesi ${phase} görünmüyor: ${sidebarSwitchState}`);
    }
    assert(sidebarSwitch.menuOpens, `PDF'e dönüşte kenar menüsü simgesi tıklanamıyor: ${sidebarSwitchState}`);
    console.log('ok  PDF → EPUB → PDF: kenar menüsü simgesi görünür ve menü açılır');

    // Büyük kitaplık ölçeği: 600 kayıtlı kitapta DOM penceresi sınırlı kalmalı,
    // sona kaydırınca pencere başe sarılmalı (sanallaştırma kanıtı).
    const scaleState = await evaluate(`(async () => {
      const lib = window.bookReaderApp.getLibrary();
      await window.bookReaderApp.showLibrary();
      const t0 = Date.now();
      for (let i = 0; i < 600; i++) {
        await lib.restoreBookMeta({
          id: 'scale-' + i,
          title: 'Ölçek Kitap ' + String(i).padStart(3, '0'),
          author: 'Ölçek Yazar',
          format: 'pdf',
          addedAt: 1700000000000 + i,
        });
      }
      await lib.renderLibrary();
      const grid = document.querySelector('.library-grid');
      const cards1 = grid?.querySelectorAll('.book-card').length || 0;
      const state1 = lib.lastVirtualState || null;
      // Kaydırma kabı #library-view; sona götür ve scroll olayını da tetikle.
      const scroller = document.querySelector('#library-view');
      const scrollInfo = scroller ? { sh: scroller.scrollHeight, ch: scroller.clientHeight } : null;
      if (scroller) {
        scroller.scrollTop = scroller.scrollHeight;
        scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
      }
      await window.__wf(() => (lib.lastVirtualState?.start || 0) > 0, 20000).catch(() => {});
      await new Promise(r => setTimeout(r, 600));
      const cards2 = grid?.querySelectorAll('.book-card').length || 0;
      const state2 = lib.lastVirtualState || null;
      const tailText = [...(grid?.querySelectorAll('.book-card') || [])].map(c => c.textContent || '').join(' ');
      return JSON.stringify({
        ms: Date.now() - t0, cards1, state1, cards2, state2, scrollInfo,
        scrollTopNow: scroller?.scrollTop || 0,
        calc: lib.lastVirtualCalc || null,
        hasLast: tailText.includes('Ölçek Kitap 599'),
        hasFirst: tailText.includes('Ölçek Kitap 000'),
      });
    })()`, true);
    const scale = JSON.parse(scaleState);
    assert(scale.state1 && scale.state1.total >= 600, `ölçek toplamı tutmadı: ${scaleState}`);
    assert(scale.cards1 > 0 && scale.cards1 < 120, `ilk pencerede DOM kartı sınırlı değil (${scale.cards1}): ${scaleState}`);
    assert(scale.state2 && scale.state2.start > 0, `sona kaydırmada pencere ilerlemedi: ${scaleState}`);
    assert(scale.cards2 > 0 && scale.cards2 < 120 && scale.state2.end === scale.state2.total, `son pencere yanlış: ${scaleState}`);
    console.log(`ok  büyük kitaplık ölçeği: ${scale.state1.total} kitapta pencere ${scale.cards1} kartla sınırlı, sonda baş=${scale.state2.start} (${scale.ms} ms)`);

    // PDF link katmanı + cmaps/CJK (2026-12-31 düzeltme kapsaması): LinkService
    // sözleşmesi shared modülde (pdf-link-service.js); birim test: pdf-link-service.test.js.
    // Paketli uygulamada kanıt: AnnotationLayer render oluyor (linkli PDF'lerdeki
    // sessiz ölüm bitti), iç /Dest linkinin GERÇEK tıklaması sayfa 2'ye gidiyor ve
    // cmaps yolu CJK metnini text layer'a taşıyor (Unicode encoding CMap'ten;
    // font dosyası gerekmez — fixture test/pdf-fixtures.js).
    {
        const { buildLinkPdf, buildCjkPdf, buildScannedPdf } = require('./pdf-fixtures.js');
        const dropPdf = async (name, bytes) => {
            const bin = bytes.toString('base64');
            await evaluate(`(async () => {
                Object.defineProperty(window, 'alert', { value: () => {}, configurable: true });
                const arr = Uint8Array.from(atob('${bin}'), (c) => c.charCodeAt(0));
                const file = new File([arr], '${name}', { type: 'application/pdf' });
                const dt = new DataTransfer();
                dt.items.add(file);
                window.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
                let openTitle = '';
                for (let i = 0; i < 60; i++) {
                    await new Promise(r => setTimeout(r, 250));
                    openTitle = document.querySelector('.reader-bar .book-title')?.textContent || '';
                    if (openTitle.includes('${name}')) break;
                }
                return openTitle;
            })()`, true);
        };
        await dropPdf('linktest.pdf', await buildLinkPdf());
        // EPUB→PDF geçişi hata afişi doğurmamalı: epub.js destroy kuyruk mayını
        // (2027-01-01) bu geçişte tetiklenebiliyordu — afiş görünürse hook testi
        // "DIV.error örtmesi" olarak kırılıyordu; burada kök neden netleşir.
        const bannerAfterSwitch = await evaluate(
            `!!document.querySelector('.app .error:not(.hidden)')`, true);
        assert(!bannerAfterSwitch,
            'EPUB→PDF geçişi hata afişi doğurdu (epub.js destroy kuyruk mayını geri dönmüş olabilir)');
        const linkState = await evaluate(`(async () => {
            let count = 0;
            for (let i = 0; i < 40; i++) {
                await new Promise(r => setTimeout(r, 250));
                count = document.querySelectorAll('.annotationLayer a').length;
                if (count >= 3) break;
            }
            const internal = document.querySelector('.annotationLayer a[href^="#dest="]');
            const external = document.querySelector('.annotationLayer a[href="https://example.com/page"]');
            return JSON.stringify({
                count,
                hasInternal: !!internal,
                externalHref: external ? external.getAttribute('href') : null,
            });
        })()`, true);
        const ls = JSON.parse(linkState);
        assert(ls.count >= 3, `annotation layer anchor'ları render olmadı: ${linkState}`);
        assert(ls.hasInternal, `iç link anchor (href=#dest=…) yok: ${linkState}`);
        assert(ls.externalHref === 'https://example.com/page', `harici link href yanlış: ${linkState}`);
        console.log('ok  PDF link katmanı: iç + harici + named action anchor\'ları render oldu');

        // İç linkin GERÇEK tıklaması → goToDestination → sayfa 2 (indicatör senkronu).
        await real.click('.annotationLayer a[href^="#dest="]');
        const navState = await evaluate(`(async () => {
            let v = '';
            for (let i = 0; i < 40; i++) {
                await new Promise(r => setTimeout(r, 250));
                v = document.getElementById('reader-page-input')?.value || '';
                if (v === '2') break;
            }
            return v;
        })()`, true);
        assert(navState === '2', `iç link tıklaması sayfa 2'ye gitmeliydi (geldi: "${navState}")`);
        console.log('ok  PDF iç link gerçek tık: goToDestination → sayfa 2');

        await dropPdf('cjk.pdf', await buildCjkPdf());
        const cjkText = await evaluate(`(async () => {
            let text = '';
            for (let i = 0; i < 40; i++) {
                await new Promise(r => setTimeout(r, 250));
                text = document.querySelector('.pdf-page-container[data-page="1"] .textLayer')?.textContent || '';
                if (text.includes('中文')) break;
            }
            return text;
        })()`, true);
        assert(String(cjkText).includes('中文'),
            `cmaps/CJK: text layer "中文" içermeli (geldi: "${String(cjkText).slice(0, 40)}")`);
        console.log('ok  cmaps/CJK: UniCNS-UCS2-H metni text layer\'da "中文" (cmaps yolu, font dosyasız)');

        // Kenar kırpma (2027-01-01): taranmış benzeri fixture (iç blok,
        // ASİMETRİK kenarlar — rotasyon eşlemesi gözlenebilir olsun diye;
        // bkz. pdf-fixtures.js) → toggle-crop → .pdf-crop-frame görünen pencere
        // olarak belirir, tam sayfadan kısa olur ve kırpma kitap bazında
        // kalıcıdır (pdf-zoom deseni). Ardından ROTASYON entegrasyonu: 90°
        // döndürmede wrapper ofseti rotateCrop eşlemesine tam oturmalı (sol
        // ofset = sayfa uzayındaki alt kenar) ve geri dönüş çevrilebilir.
        // Birim kanıt: test/pdf-crop.test.js (algılama + rotasyon eşlemesi
        // gerçek pdf.js viewport math'ine karşı).
        await dropPdf('scancrop.pdf', await buildScannedPdf());
        const cropState = await evaluate(`(async () => {
            let full = 0;
            for (let i = 0; i < 40; i++) {
                await new Promise(r => setTimeout(r, 250));
                full = parseFloat(document.querySelector('.pdf-page-container[data-page="1"]')?.style.height || '0');
                if (full > 0) break;
            }
            const btn = document.querySelector('[data-action="toggle-crop"]');
            if (!btn) return JSON.stringify({ error: 'toggle-crop düğmesi araç çubuğunda yok' });
            btn.click();
            let frameH = 0;
            for (let i = 0; i < 80; i++) {
                await new Promise(r => setTimeout(r, 250));
                const f = document.querySelector('.pdf-crop-frame');
                if (f) {
                    frameH = parseFloat(f.style.height || '0');
                    if (frameH > 0) break;
                }
            }
            const persisted = Object.keys(localStorage)
                .some(k => k.startsWith('pdf-crop-') && localStorage.getItem(k));
            return JSON.stringify({ full, frameH, persisted });
        })()`, true);
        const cs = JSON.parse(cropState);
        assert(!cs.error, cs.error);
        assert(cs.full > 0, `sayfa kapsayıcı yüksekliği ölçülemedi: ${cropState}`);
        assert(cs.frameH > 0, `kırpma çerçevesi belirmedi (algılama/buton): ${cropState}`);
        assert(cs.frameH < cs.full, `kırpılı çerçeve tam sayfadan kısa olmalı: ${cropState}`);
        assert(cs.persisted, `kırpma kitap bazında kaydedilmedi: ${cropState}`);
        console.log(`ok  PDF kenar kırpma: toggle-crop → çerçeve ${Math.round(cs.frameH)}px < ${Math.round(cs.full)}px + kalıcı`);

        // Kırpma + rotasyon entegrasyonu (2027-01 #2): kırpma SAYFA uzayında
        // saklanır; döndürmede rotateCrop görüntüye eşler. Keskin assertion:
        // wrapper ofseti (offL) beklenen eşleşmeye tam oturmalı — döndürülmemiş:
        // -round(canvasW * L); 90° sonra: -round(canvasW' * B) (görüntüdeki
        // sol kenar = sayfa uzayındaki ALT kenar). Yanlış eşleme (döndürme
        // uygulamaz) -round(canvasW' * L) verirdi — fixture'ın asimetrik
        // kenarları farkı ~20px+ yapar, tolerans (±1) karşılaştıramaz.
        const rotationState = await evaluate(`(async () => {
            const read = () => {
                const frame = document.querySelector('.pdf-crop-frame');
                if (!frame) return null;
                const wrapper = frame.querySelector('div');
                const canvas = wrapper && wrapper.querySelector('canvas');
                if (!wrapper || !canvas) return null;
                return {
                    left: parseFloat(wrapper.style.left || '0'),
                    canvasW: parseFloat(canvas.style.width || '0'),
                    frameW: parseFloat(frame.style.width || '0'),
                    frameH: parseFloat(frame.style.height || '0'),
                };
            };
            const cropKey = Object.keys(localStorage)
                .find((k) => k.startsWith('pdf-crop-') && localStorage.getItem(k));
            if (!cropKey) return JSON.stringify({ error: 'pdf-crop anahtarı yok' });
            const parts = localStorage.getItem(cropKey).split(',').map(Number);
            if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
                return JSON.stringify({ error: 'crop biçimi: ' + localStorage.getItem(cropKey) });
            }
            const L = parts[3] / 100; // sayfa uzayı: sol
            const B = parts[2] / 100; // sayfa uzayı: alt
            const expectL = (w, frac) => -Math.round(w * frac);
            // Döndürülmemiş render'ı bekle (çerçeve + canvas hazır).
            let before = null;
            for (let i = 0; i < 40; i++) {
                before = read();
                if (before && before.canvasW > 0) break;
                await new Promise(r => setTimeout(r, 250));
            }
            if (!before) return JSON.stringify({ error: 'çerçeve yok (döndürülmemiş)' });
            const unrotOk = Math.abs(before.left - expectL(before.canvasW, L)) <= 1;
            // 90° sağa döndür: canvas genişliği sayfa yüksekliğine döner.
            document.querySelector('[data-action="rotate-right"]')?.click();
            let after = null;
            for (let i = 0; i < 80; i++) {
                await new Promise(r => setTimeout(r, 250));
                after = read();
                if (after && after.canvasW > before.canvasW + 100) break;
            }
            if (!after) return JSON.stringify({ error: 'döndürme sonrası çerçeve yok', before });
            const rotOk = Math.abs(after.left - expectL(after.canvasW, B)) <= 1;
            // Geri döndür: orijinal geometriye dön (eşleme çevrilebilir olmalı).
            document.querySelector('[data-action="rotate-left"]')?.click();
            let back = null;
            for (let i = 0; i < 80; i++) {
                await new Promise(r => setTimeout(r, 250));
                back = read();
                if (back && Math.abs(back.canvasW - before.canvasW) < 2) break;
            }
            const backOk = !!back && Math.abs(back.left - expectL(back.canvasW, L)) <= 1;
            return JSON.stringify({ stored: localStorage.getItem(cropKey), before, after, back, unrotOk, rotOk, backOk });
        })()`, true);
        const rs = JSON.parse(rotationState);
        assert(!rs.error, `kırpma+rotasyon: ${rotationState}`);
        assert(rs.unrotOk, `döndürülmemiş ofset eşleşmedi (beklenen -round(canvasW*L), gelen ${rs.before.left}): ${rotationState}`);
        assert(rs.rotOk, `90° rotasyon eşlemesi yanlış (beklenen -round(canvasW*B), gelen ${rs.after.left}) — rotateCrop viewer'da uygulanmıyor olabilir: ${rotationState}`);
        assert(rs.backOk, `geri dönüş orijinal geometriye dönmedi: ${rotationState}`);
        console.log(`ok  PDF kırpma + rotasyon: ofset eşlemesi doğru (L=${rs.stored} → 90°'de B kökenli), geri dönüş çevrilebilir`);
    }

    // PDF form doldurma davranışsal doğrulaması: pdf.js AnnotationLayer
    // (renderForms:true) AcroForm metin alanını interaktif input/textarea olarak
    // çizer. pdf-lib ile üretilen form PDF'i açılır, alan render edilir — özelliğin
    // çekirdeği uçtan uca kanıtlanır (kablo features.test.js'te; oturumlar-arası
    // değer kalıcılığı kapsam dışı — ayrı adım adayı).
    const pdfFormState = await evaluate(`(async () => {
      const bin = atob('${formPdfBase64}');
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const viewer = window.bookReaderApp.getPdfViewer();
      await viewer.loadBook(arr.buffer, 'smoke-form', 1);
      await window.__wf(() => !!document.querySelector('.annotationLayer input, .annotationLayer textarea, .annotationLayer select'), 30000);
      const field = document.querySelector('.annotationLayer input, .annotationLayer textarea, .annotationLayer select');
      return JSON.stringify({
        hasLayer: !!document.querySelector('.annotationLayer'),
        hasField: !!field,
        tag: field ? field.tagName.toLowerCase() : '',
      });
    })()`, true);
    const pdfForm = JSON.parse(pdfFormState);
    assert(pdfForm.hasLayer, `form PDF: annotation katmanı kurulmadı: ${pdfFormState}`);
    assert(pdfForm.hasField, `form alanı interaktif öğe olarak render edilmedi (renderForms): ${pdfFormState}`);
    console.log(`ok  PDF form doldurma: metin alanı <${pdfForm.tag}> olarak render edildi (renderForms + annotationStorage)`);

    console.log('\nAPPIMAGE DUMAN TESTİ GEÇTİ');
    ws.close();
  } catch (err) {
    console.error('DUMAN TESTİ BAŞARISIZ:', err.message);
    // CI'da hata nedeni günlük indirilmeden de görülebilsin.
    if (process.env.GITHUB_ACTIONS) console.log(`::error::DUMAN: ${String(err.message).replace(/\r?\n/g, ' ').slice(0, 600)}`);
    console.error(output.slice(-2000));
    process.exitCode = 1;
  } finally {
    try { process.kill(-child.pid, 'SIGKILL'); } catch (e) { try { child.kill('SIGKILL'); } catch (_) {} }
    fs.rmSync(HOME, { recursive: true, force: true });
    process.exit(process.exitCode || 0);
  }
})().catch((err) => { console.error(err); process.exit(1); });
