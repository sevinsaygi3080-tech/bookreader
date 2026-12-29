// Canlı OTA yükseltme provası: paketli ESKİ istemciyi GERÇEK GitHub Releases
// beslemesi üzerinden yeni sürüme yükseltir ve akışı uçtan uca doğrular.
// Kullanım:
//   node test/ota-live-rehearsal.js <eskiAppImage> <beklenenSürüm>
// Örnek:
//   node test/ota-live-rehearsal.js /tmp/ePubViewer-4.1.168.AppImage 4.1.169
// UPDATE_FEED_URL KULLANILMAZ (env'de varsa reddedilir): istemci pakete gömülü
// app-update.yml (github provider) ile gerçek beslemeye gider. CI'daki
// test/update-channel-appimage.js aynı sözleşmeyi sahte yerel feed ile koşar;
// bu prova gerçek ağ + gerçek sürüm varlıkları ile sınar:
//   keşif (checkForUpdates) → kullanıcı onaylı tam indirme (eski istemcilerde
//   diferansiyel → NaN boyut → tam indirme yedeği yolu dahil) → indirme
//   sonrası sha512 kapısı → quitAndInstall öz-değiştirme → kendiliğinden
//   yeniden açılış → kitaplık/ayar verisi kurulumdan sağ çıkar → yeni istemci
//   kendi sürümünü 'güncel' bilir → kurulan dosyanın sha512'si release'ın
//   latest-linux.yml ve SHA512SUMS kayıtlarıyla birebir eşleşir.
// Gereksinimler: Xvfb, zip, FUSE (mount modu) veya APPIMAGE_EXTRACT_AND_RUN.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const { spawn, execFileSync } = require('child_process');

const REPO = process.env.GITHUB_REPOSITORY || 'sevinsaygi3080-tech/bookreader';
const OLD_APP = path.resolve(process.argv[2] || '');
const EXPECTED = String(process.argv[3] || '');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'bookreader-ota-live-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fail(message) { throw new Error(message); }

if (!fs.existsSync(OLD_APP)) fail(`eski AppImage bulunamadı: ${OLD_APP}`);
if (!/^\d+\.\d+\.\d+$/.test(EXPECTED)) fail(`beklenen sürüm semver olmalı: ${EXPECTED}`);
const OLD_VERSION = (/ePubViewer-(\d+\.\d+\.\d+)\.AppImage$/.exec(path.basename(OLD_APP)) || [])[1];
if (!OLD_VERSION) fail(`eski AppImage adı ePubViewer-<surum>.AppImage olmalı: ${path.basename(OLD_APP)}`);
if (OLD_VERSION === EXPECTED) fail('eski ve beklenen sürüm aynı; prova anlamsız');
if (process.env.UPDATE_FEED_URL) fail('UPDATE_FEED_URL tanımlı — canlı prova gerçek beslemeyle koşmalı');

// --- küçük HTTP yardımcıları: release varlıklarını herkese açık URL'den indir ---
function httpsGetBuffer(url, redirects = 5) {
    return new Promise((resolve, reject) => {
        https.get(url, { headers: { 'User-Agent': 'bookreader-ota-rehearsal' } }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
                res.resume();
                return resolve(httpsGetBuffer(new URL(res.headers.location, url).toString(), redirects - 1));
            }
            if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode}: ${url.slice(0, 120)}`)); }
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks)));
        }).on('error', reject);
    });
}

function sha512OfFile(file, encoding) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha512');
        const stream = fs.createReadStream(file);
        stream.on('data', (chunk) => hash.update(chunk));
        stream.on('error', reject);
        stream.on('end', () => resolve(hash.digest(encoding)));
    });
}

function md5HexOfFile(file) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('md5');
        const stream = fs.createReadStream(file);
        stream.on('data', (chunk) => hash.update(chunk));
        stream.on('error', reject);
        stream.on('end', () => resolve(hash.digest('hex')));
    });
}

// --- süreç yardımcıları (update-channel-appimage.js ile aynı yaklaşım) ---
function processCmdline(pid) {
    try { return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').filter(Boolean).join(' '); }
    catch (_) { return ''; }
}
function processesWithHome(homeDir) {
    const pids = [];
    for (const name of fs.readdirSync('/proc')) {
        if (!/^\d+$/.test(name)) continue;
        const pid = Number(name);
        if (pid === process.pid) continue;
        try {
            const env = fs.readFileSync(`/proc/${name}/environ`, 'utf8');
            const cmd = fs.readFileSync(`/proc/${name}/cmdline`, 'utf8');
            if (env.includes(`HOME=${homeDir}`) || cmd.includes(homeDir)) pids.push(pid);
        } catch (_) { /* süreç arada çıkmış olabilir */ }
    }
    return pids;
}
function processesWithEnv(predicate) {
    const pids = [];
    for (const name of fs.readdirSync('/proc')) {
        if (!/^\d+$/.test(name)) continue;
        try {
            const env = fs.readFileSync(`/proc/${name}/environ`, 'utf8').split('\0');
            if (predicate(env)) pids.push(Number(name));
        } catch (_) { /* yoksay */ }
    }
    return pids;
}
async function killProcessesWithHome(homeDir) {
    for (let round = 0; round < 8; round++) {
        const targets = processesWithHome(homeDir);
        if (!targets.length) return;
        for (const pid of targets) { try { process.kill(pid, 'SIGKILL'); } catch (_) {} }
        await sleep(300);
    }
}

// Kütüphane/veri işareti için minik bir EPUB üret (zip gerekir).
function makeEpubBase64() {
    const dir = path.join(HOME, 'epub-src');
    fs.mkdirSync(path.join(dir, 'META-INF'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'OEBPS'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'mimetype'), 'application/epub+zip');
    fs.writeFileSync(path.join(dir, 'META-INF', 'container.xml'),
        '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
        + '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>'
        + '</rootfiles></container>');
    fs.writeFileSync(path.join(dir, 'OEBPS', 'content.opf'),
        '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">'
        + '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">'
        + '<dc:identifier id="bookid">urn:uuid:ota-live-rehearsal</dc:identifier>'
        + '<dc:title>Canli OTA Provasi</dc:title><dc:language>tr-TR</dc:language>'
        + '</metadata><manifest><item id="c1" href="chapter.xhtml" media-type="application/xhtml+xml"/></manifest>'
        + '<spine><itemref idref="c1"/></spine></package>');
    fs.writeFileSync(path.join(dir, 'OEBPS', 'chapter.xhtml'),
        '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="tr">'
        + '<head><title>OTA</title></head><body><p>Canli yukseltme provasi isaret kitabi.</p></body></html>');
    const out = path.join(HOME, 'ota-canli-prova.epub');
    execFileSync('zip', ['-q', '-X', '-0', out, 'mimetype'], { cwd: dir });
    execFileSync('zip', ['-q', '-X', '-r', out, 'META-INF', 'OEBPS'], { cwd: dir });
    return fs.readFileSync(out).toString('base64');
}

(async () => {
    // 0) Release kayıtlarını önden al: hem istemcinin göreceği feed'i hem de
    //    bağımsız SHA512SUMS kaydını doğrula (ikisi birbirini de kessin).
    const feedUrl = `https://github.com/${REPO}/releases/download/v${EXPECTED}/latest-linux.yml`;
    const sumsUrl = `https://github.com/${REPO}/releases/download/v${EXPECTED}/SHA512SUMS`;
    const feedText = (await httpsGetBuffer(feedUrl)).toString('utf8');
    const pick = (re) => { const m = re.exec(feedText); return m ? m[1] : null; };
    const feedVersion = pick(/^\s*version:\s*(\S+)\s*$/m);
    const feedUrlPath = pick(/^\s*-\s*url:\s*(\S+)\s*$/m);
    const feedSha512B64 = pick(/^\s*sha512:\s*(\S+)\s*$/m);
    const feedSize = pick(/^\s*size:\s*(\d+)\s*$/m);
    if (feedVersion !== EXPECTED) fail(`beslemedeki sürüm ${feedVersion}, beklenen ${EXPECTED}`);
    if (path.basename(String(feedUrlPath)) !== `ePubViewer-${EXPECTED}.AppImage`) {
        fail(`beslemedeki dosya adı beklenenle uyumsuz: ${feedUrlPath}`);
    }
    const sumsText = (await httpsGetBuffer(sumsUrl)).toString('utf8');
    const sumsHex = (function parse() {
        for (const line of String(sumsText).split(/\r?\n/)) {
            const m = /^([0-9a-fA-F]{128})\s+\*?(.+)$/.exec(line.trim());
            if (m && m[2].trim() === `ePubViewer-${EXPECTED}.AppImage`) return m[1].toLowerCase();
        }
        return null;
    })();
    if (!sumsHex) fail(`SHA512SUMS içinde ePubViewer-${EXPECTED}.AppImage kaydı yok`);
    if (Buffer.from(String(feedSha512B64), 'base64').toString('hex') !== sumsHex) {
        fail('besleme sha512 ile SHA512SUMS kaydı birbirini tutmuyor');
    }
    console.log(`ok  canlı OTA: release kayıtları tutarlı (v${EXPECTED}, ${feedSize} bayt, sha512 besleme=SHA512SUMS)`);

    // 1) Tek kullanımlık kopya: quitAndInstall eski dosyayı sildiği için asıl
    //    paketin üstüne yazılmaz.
    const oldAppDir = path.join(HOME, 'old-app');
    fs.mkdirSync(oldAppDir, { recursive: true });
    const oldAppPath = path.join(oldAppDir, path.basename(OLD_APP));
    fs.copyFileSync(OLD_APP, oldAppPath);
    fs.chmodSync(oldAppPath, 0o755);
    const replacedPath = path.join(oldAppDir, `ePubViewer-${EXPECTED}.AppImage`);

    // 2) Kendi Xvfb'si: kurulum sonrası kendiliğinden açılan süreç de aynı
    //    display'i kullanmalı (xvfb-run olsaydı X sunucusu erken ölürdü).
    let displayNum = 90 + Math.floor(Math.random() * 400);
    while (fs.existsSync(`/tmp/.X11-unix/X${displayNum}`) || fs.existsSync(`/tmp/.X${displayNum}-lock`)) {
        displayNum = 90 + Math.floor(Math.random() * 400);
    }
    const xvfbChild = spawn('Xvfb', [`:${displayNum}`, '-ac', '-screen', '0', '1280x1024x24', '-nolisten', 'tcp'], {
        stdio: 'ignore', detached: true,
    });
    for (let i = 0; i < 40 && !fs.existsSync(`/tmp/.X11-unix/X${displayNum}`); i++) await sleep(100);

    const childEnv = { ...process.env, DISPLAY: `:${displayNum}`, HOME, XDG_CONFIG_HOME: path.join(HOME, '.config') };
    delete childEnv.ELECTRON_RUN_AS_NODE;
    delete childEnv.XAUTHORITY;
    delete childEnv.UPDATE_FEED_URL;

    const cdpPort = 9200 + Math.floor(Math.random() * 300);
    const child = spawn(oldAppPath, [`--remote-debugging-port=${cdpPort}`], {
        env: childEnv, stdio: ['ignore', 'pipe', 'pipe'], detached: true,
    });
    let output = '';
    child.stdout.on('data', (d) => { output += d.toString(); });
    child.stderr.on('data', (d) => { output += d.toString(); });

    let relaunchChild = null;
    try {
        // 3) CDP bağlantısı
        let target = null;
        for (let i = 0; i < 120; i++) {
            try {
                const list = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json());
                target = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
                if (target) break;
            } catch (_) {}
            await sleep(500);
        }
        if (!target) fail(`CDP hedefi bulunamadı: ${output.slice(-1000)}`);
        const WS = typeof WebSocket !== 'undefined' ? WebSocket : require('ws');
        const ws = new WS(target.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
        let id = 0;
        const pending = new Map();
        // quitAndInstall uygulama kapattığında CDP soketi kapanır ve bekleyen
        // evaluate'ler hiç sonuçlanmazdı — kurulum döngüsü asılırdı (ilk canlı
        // koşuda yaşandı). Kapanışta bekleyenler boş yanıtla çözülür; evaluate
        // ayrıca zaman aşımı yarışıyla korunur: undefined döner, akış dosya
        // ve süreç denetimleriyle devam eder.
        const settleAllPending = () => { for (const [, fn] of pending) fn({ id: -1, result: {} }); pending.clear(); };
        ws.onclose = settleAllPending;
        ws.onerror = settleAllPending;
        ws.onmessage = (e) => {
            const m = JSON.parse(e.data);
            if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
        };
        const send = (method, params = {}) => new Promise((resolve) => {
            const i = ++id;
            pending.set(i, resolve);
            ws.send(JSON.stringify({ id: i, method, params }));
        });
        const evaluate = async (expression, awaitPromise = false, timeoutMs = 30000) => {
            const r = await Promise.race([
                send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true }),
                sleep(timeoutMs).then(() => ({ __timeout: true })),
            ]);
            if (!r || r.__timeout) return undefined;
            if (r.result?.exceptionDetails) {
                throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
            }
            return r.result?.result?.value;
        };
        for (let i = 0; i < 60; i++) {
            if (await evaluate('typeof window.electronAPI', false) === 'object') break;
            await sleep(250);
        }
        let ready = 'yok';
        for (let i = 0; i < 60; i++) {
            ready = await evaluate(
                "window.bookReaderApp ? window.bookReaderApp.ready.then(() => 'ok').catch(e => 'hata: ' + e.message) : 'yok'", true);
            if (ready === 'ok') break;
            await sleep(500);
        }
        if (ready !== 'ok') fail(`eski istemci (${OLD_VERSION}) hazır olmadı: ${ready}`);

        // 4) Veri işaretleri: kitaplık (TOML) + diske senkron yazılan ayar.
        const epubBase64 = makeEpubBase64();
        await evaluate(`(async () => {
            const bytes = Uint8Array.from(atob(${JSON.stringify(epubBase64)}), c => c.charCodeAt(0));
            await window.bookReaderApp.loadBookFromBuffer(bytes.buffer, 'ota-canli-prova.epub', 'epub');
            return true;
        })()`, true);
        const preSearchSetting = await evaluate('window.electronAPI.getSearchLogSettings()', true);
        const searchMarkerEnabled = preSearchSetting?.enabled === false;
        const setSearchRes = await evaluate(
            `window.electronAPI.setSearchLogSettings(${searchMarkerEnabled})`, true);
        if (!setSearchRes?.success || setSearchRes.enabled !== searchMarkerEnabled) {
            fail(`kurulum öncesi ayar işareti yazılamadı: ${JSON.stringify(setSearchRes)}`);
        }
        const preMeta = await evaluate('window.electronAPI.loadAllBookMetadata()', true);
        const preBookId = preMeta?.books?.[0]?.id;
        if (!preMeta?.success || !preBookId) {
            fail(`kurulum öncesi kitaplık işareti yok: ${JSON.stringify(preMeta).slice(0, 300)}`);
        }
        console.log(`ok  canlı OTA: işaretler hazır (kitap=${preBookId}, arama günlüğü=${searchMarkerEnabled})`);

        // 5) Keşif: GERÇEK GitHub beslemesinden yeni sürüm görünmeli.
        let check = null;
        for (let i = 0; i < 120; i++) {
            check = await evaluate('window.electronAPI.checkForUpdates()', true).catch(() => null);
            if (check?.configured && !check.error) break;
            await sleep(1000);
        }
        if (!check?.configured || check.available !== true || check.version !== EXPECTED) {
            fail(`keşif beklenen sonucu vermedi: ${JSON.stringify(check)}`);
        }
        console.log(`ok  canlı OTA: keşif — ${OLD_VERSION} istemcisi ${check.version} sürümünü gerçek beslemeden gördü`);

        // 6) Kurulum: kullanıcı onayı akışı (installUpdate = Yükle düğmesinin
        //    arka ucu). Sonuç pencereye yazılır; başarıda uygulama kendini kapatır.
        // Yeniden açılış tespiti için temel süreç kümesi KURULUMDAN ÖNCE alınır;
        // kurulum sonrasında aynı HOME ile görünen yeni pid'ler yeniden açılıştır.
        const preInstallPids = new Set(processesWithEnv((env) => env.includes(`HOME=${HOME}`)));
        await evaluate(`(() => {
            window.__installResult = null;
            window.electronAPI.installUpdate().then(
                (r) => { window.__installResult = JSON.stringify(r); },
                (e) => { window.__installResult = 'ret:' + (e && e.message); }
            );
            return 'kurulum-basladi';
        })()`, false);
        const installStart = Date.now();
        let sawReplacement = false;
        while (Date.now() - installStart < 15 * 60 * 1000) {
            let res;
            try { res = await evaluate('window.__installResult', false); } catch (_) { /* süreç çıkmış olabilir */ }
            if (res) {
                const parsed = (() => { try { return JSON.parse(res); } catch (_) { return { raw: res }; } })();
                if (parsed && parsed.success === false) {
                    fail(`kurulum istemci içinde reddedildi: ${res}`);
                }
            }
            if (fs.existsSync(replacedPath)) { sawReplacement = true; break; }
            await sleep(2000);
        }
        if (!sawReplacement) fail('kurulum yeni paketi yerine taşımadı (15 dk içinde dosya değişimi gözlenmedi)');
        let oldGone = false;
        for (let i = 0; i < 20 && !oldGone; i++) {
            oldGone = !fs.existsSync(oldAppPath);
            if (!oldGone) await sleep(500);
        }
        if (!oldGone) fail('kurulum eski AppImage dosyasını kaldırmadı');
        const downloadSeconds = Math.round((Date.now() - installStart) / 1000);
        console.log(`ok  canlı OTA: paket indirildi, sha512 kapısından geçti, kendini değiştirdi (~${downloadSeconds} sn)`);

        // 7) Kurulan dosyanın bütünlüğü: baytlar release kayıtlarıyla birebir.
        const replacedShaB64 = await sha512OfFile(replacedPath, 'base64');
        const replacedShaHex = await sha512OfFile(replacedPath, 'hex');
        const replacedSize = fs.statSync(replacedPath).size;
        if (replacedShaB64 !== String(feedSha512B64)) fail('kurulan dosyanın sha512\'si besleme kaydıyla eşleşmiyor');
        if (replacedShaHex !== sumsHex) fail('kurulan dosyanın sha512\'si SHA512SUMS kaydıyla eşleşmiyor');
        if (String(feedSize) && replacedSize !== Number(feedSize)) {
            fail(`kurulan boyut uyumsuz: dosya ${replacedSize}, kayıt ${feedSize}`);
        }
        console.log(`ok  canlı OTA: kurulan dosya release kayıtlarıyla birebir (…${replacedShaHex.slice(-16)})`);

        // 8) Yeni sürüm kendiliğinden açılmalı (aynı HOME ile).
        const findRespawnPids = () => processesWithEnv((env) => env.includes(`HOME=${HOME}`))
            .filter((pid) => !preInstallPids.has(pid) && processCmdline(pid).includes('epubviewer-desktop'));
        let respawnPids = [];
        let sawRuntimeSpawn = false;
        const respawnDeadline = Date.now() + 45000;
        while (Date.now() < respawnDeadline) {
            respawnPids = findRespawnPids();
            if (respawnPids.length) break;
            if (!sawRuntimeSpawn) {
                sawRuntimeSpawn = processesWithHome(HOME)
                    .some((pid) => !preInstallPids.has(pid) && processCmdline(pid).startsWith(replacedPath));
            }
            await sleep(500);
        }
        if (!respawnPids.length && !sawRuntimeSpawn) {
            fail('kurulum sonrası yeni sürüm kendiliğinden açılmadı');
        }
        if (respawnPids.length) {
            await sleep(2000);
            const stillAlive = respawnPids.filter((pid) => { try { process.kill(pid, 0); return true; } catch (_) { return false; } });
            console.log(`ok  canlı OTA: yeni sürüm süreci kendiliğinden açıldı (${stillAlive.length}/${respawnPids.length} süreç 2 sn sonra hâlâ ayakta)`);
        } else {
            console.log('ok  canlı OTA: yeni sürüm runtime spawn edildi (canlı çocuk bu koşuda gözlenmedi)');
        }

        // Eski sürecin zarif çıkışı bitmeden süreç öldürülmez.
        const oldDeathDeadline = Date.now() + 30000;
        while (Date.now() < oldDeathDeadline) {
            const alivePre = processesWithHome(HOME).filter((pid) => preInstallPids.has(pid));
            if (child.exitCode !== null || alivePre.length === 0) break;
            await sleep(500);
        }

        // Kendiliğinden açılan süreç CDP'sizdir; veri doğrulaması için kapatıp
        // aynı HOME ile CDP'li yeniden açılır (kullanıcının yeniden başlatması).
        for (const pid of processesWithHome(HOME)) {
            if (!preInstallPids.has(pid)) { try { process.kill(pid, 'SIGKILL'); } catch (_) {} }
        }
        await sleep(1000);
        for (const pid of findRespawnPids()) { try { process.kill(pid, 'SIGKILL'); } catch (_) {} }
        // Extract modda yarım kalan extraction yeniden açılışı bozmasın.
        const replacedMd5 = await md5HexOfFile(replacedPath);
        fs.rmSync(`/tmp/appimage_extracted_${replacedMd5}`, { recursive: true, force: true });
        await sleep(300);
        // Yetim çocuklar profili kilitli tutmasın; relaunch kilidi yeniden alır.
        for (const pid of processesWithHome(HOME)) { try { process.kill(pid, 'SIGKILL'); } catch (_) {} }
        const profileDir = path.join(HOME, '.config', 'epubviewer-desktop');
        for (const name of ['SingletonLock', 'SingletonSocket', 'SingletonCookie']) {
            try { fs.unlinkSync(path.join(profileDir, name)); } catch (_) {}
        }

        // 9) Yeniden açılış: yeni istemci + veri doğrulaması.
        const relaunchPort = 9200 + Math.floor(Math.random() * 300) + 1000;
        relaunchChild = spawn(replacedPath, [`--remote-debugging-port=${relaunchPort}`], {
            env: { ...childEnv, APPIMAGE_SILENT_INSTALL: 'true' },
            stdio: ['ignore', 'pipe', 'pipe'], detached: true,
        });
        let relaunchOutput = '';
        relaunchChild.stdout.on('data', (d) => { relaunchOutput += d.toString(); });
        relaunchChild.stderr.on('data', (d) => { relaunchOutput += d.toString(); });
        let target2 = null;
        for (let i = 0; i < 240; i++) {
            try {
                const list = await fetch(`http://127.0.0.1:${relaunchPort}/json`).then((r) => r.json());
                target2 = list.find((t) => t.type === 'page' && t.url.includes('index.html'));
                if (target2) break;
            } catch (_) {}
            await sleep(500);
        }
        if (!target2) fail(`yeniden açılışta CDP hedefi bulunamadı: ${relaunchOutput.slice(-1000)}`);
        const WS2 = typeof WebSocket !== 'undefined' ? WebSocket : require('ws');
        const ws2 = new WS2(target2.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => { ws2.onopen = resolve; ws2.onerror = reject; });
        let id2 = 0;
        const pending2 = new Map();
        const settleAllPending2 = () => { for (const [, fn] of pending2) fn({ id: -1, result: {} }); pending2.clear(); };
        ws2.onclose = settleAllPending2;
        ws2.onerror = settleAllPending2;
        ws2.onmessage = (e) => {
            const m = JSON.parse(e.data);
            if (m.id && pending2.has(m.id)) { pending2.get(m.id)(m); pending2.delete(m.id); }
        };
        const send2 = (method, params = {}) => new Promise((resolve) => {
            const i = ++id2;
            pending2.set(i, resolve);
            ws2.send(JSON.stringify({ id: i, method, params }));
        });
        const evaluate2 = async (expression, awaitPromise = false, timeoutMs = 30000) => {
            const r = await Promise.race([
                send2('Runtime.evaluate', { expression, awaitPromise, returnByValue: true }),
                sleep(timeoutMs).then(() => ({ __timeout: true })),
            ]);
            if (!r || r.__timeout) return undefined;
            if (r.result?.exceptionDetails) {
                throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
            }
            return r.result?.result?.value;
        };
        for (let i = 0; i < 60; i++) {
            if (await evaluate2('typeof window.electronAPI', false) === 'object') break;
            await sleep(250);
        }
        let ready2 = 'yok';
        for (let i = 0; i < 60; i++) {
            ready2 = await evaluate2(
                "window.bookReaderApp ? window.bookReaderApp.ready.then(() => 'ok').catch(e => 'hata: ' + e.message) : 'yok'", true);
            if (ready2 === 'ok') break;
            await sleep(500);
        }
        if (ready2 !== 'ok') fail(`kurulum sonrası yeni istemci hazır olmadı: ${ready2}`);

        let postCheck = null;
        for (let i = 0; i < 60; i++) {
            postCheck = await evaluate2('window.electronAPI.checkForUpdates()', true).catch(() => null);
            if (postCheck?.configured && !postCheck.error) break;
            await sleep(1000);
        }
        if (!postCheck?.configured || postCheck.available !== false) {
            fail(`yeni istemci kendisini güncel bilmiyor: ${JSON.stringify(postCheck)}`);
        }
        const postSearchSetting = await evaluate2('window.electronAPI.getSearchLogSettings()', true);
        if (postSearchSetting?.enabled !== searchMarkerEnabled) {
            fail(`kurulum sonrası ayar işareti kayboldu: ${JSON.stringify(postSearchSetting)}`);
        }
        const postMeta = await evaluate2('window.electronAPI.loadAllBookMetadata()', true);
        if (!postMeta?.success || !(postMeta.books || []).some((b) => b.id === preBookId)) {
            fail(`kurulum sonrası kitaplık işareti kayboldu: ${JSON.stringify(postMeta).slice(0, 300)}`);
        }
        try { ws2.close(); } catch (_) {}
        try { ws.close(); } catch (_) {}
        console.log(`ok  canlı OTA: ${EXPECTED} istemcisi kendini güncel biliyor; kitaplık ve ayar kurulumdan sağ çıktı`);
        console.log(`CANLI OTA YÜKSELTME PROVASI GEÇTİ (${OLD_VERSION} → ${EXPECTED}, gerçek besleme)`);
    } catch (err) {
        console.error('CANLI OTA PROVASI BAŞARISIZ:', err.message);
        console.error(output.slice(-2000));
        process.exitCode = 1;
    } finally {
        try { process.kill(-child.pid, 'SIGKILL'); } catch (_) { try { child.kill('SIGKILL'); } catch (_) {} }
        if (relaunchChild) {
            try { process.kill(-relaunchChild.pid, 'SIGKILL'); } catch (_) { try { relaunchChild.kill('SIGKILL'); } catch (_) {} }
        }
        try { process.kill(-xvfbChild.pid, 'SIGKILL'); } catch (_) { try { xvfbChild.kill('SIGKILL'); } catch (_) {} }
        await killProcessesWithHome(HOME);
        fs.rmSync(HOME, { recursive: true, force: true });
        process.exit(process.exitCode || 0);
    }
})().catch((err) => { console.error(err); process.exit(1); });
