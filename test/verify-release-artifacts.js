// Release artefakt doğrulaması: indirilen/yerel AppImage'ın feed (latest-linux.yml
// + SHA512SUMS) ile birebir eşleştiğini, ELF bölümündeki GPG imzasının depo genel
// anahtarıyla doğrulandığını ve runtime'ın çalıştırılabilir olduğunu denetler.
// Kullanım:
//   node test/verify-release-artifacts.js <AppImage> <surum> [feedDizini] [--expect-signature] [--no-launch]
//   node test/verify-release-artifacts.js --remote <vX.Y.Z> [--expect-signature] [--allow-draft] [--repo o/r]
// İmza algoritması (AppImageSpec + appimagetool): gömülü imza, .sha256_sig ve
// .sig_key bölümleri sıfırlanarak hesaplanan SHA-256 hex digest'inin metin modunda
// detached PGP imzasıdır.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync, execFileSync } = require('child_process');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');

const REPO_ROOT = path.join(__dirname, '..');
const DEFAULT_PUBLIC_KEY = path.join(REPO_ROOT, 'docs', 'bookreader-release.asc');

async function sha512OfFile(filePath) {
    const { base64, size } = await new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha512');
        const stream = fs.createReadStream(filePath);
        stream.on('data', (chunk) => hash.update(chunk));
        stream.on('error', reject);
        stream.on('end', () => resolve({ base64: hash.digest('base64') }));
    });
    const hex = await new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha512');
        const stream = fs.createReadStream(filePath);
        stream.on('data', (chunk) => hash.update(chunk));
        stream.on('error', reject);
        stream.on('end', () => resolve(hash.digest('hex')));
    });
    return { size: fs.statSync(filePath).size, base64, hex };
}

function parseLatestLinuxYml(text) {
    const pick = (re) => { const m = re.exec(String(text)); return m ? m[1] : null; };
    const version = pick(/^\s*version:\s*(\S+)\s*$/m);
    const url = pick(/^\s*-\s*url:\s*(\S+)\s*$/m);
    const sha512Base64 = pick(/^\s*sha512:\s*(\S+)\s*$/m);
    const sizeText = pick(/^\s*size:\s*(\d+)\s*$/m);
    if (!version || !url || !sha512Base64 || !sizeText) {
        throw new Error('latest-linux.yml ayrıştırılamadı (version/url/sha512/size eksik)');
    }
    return { version, fileName: path.basename(url), sha512Base64, size: Number(sizeText) };
}

function parseSha512Sums(text, fileName) {
    for (const line of String(text).split(/\r?\n/)) {
        const m = /^([0-9a-fA-F]{128})\s+\*?(.+)$/.exec(line.trim());
        if (m && m[2].trim() === fileName) return m[1].toLowerCase();
    }
    return null;
}

function readExactly(fd, buffer, offset, length, position) {
    let read = 0;
    while (read < length) {
        const n = fs.readSync(fd, buffer, offset + read, length - read, position + read);
        if (n === 0) break;
        read += n;
    }
    return read;
}

function findElfSections(filePath) {
    const fd = fs.openSync(filePath, 'r');
    try {
        const head = Buffer.alloc(64);
        readExactly(fd, head, 0, 64, 0);
        if (!(head[0] === 0x7f && head[1] === 0x45 && head[2] === 0x4c && head[3] === 0x46)) {
            throw new Error(`ELF sihri yok: ${filePath}`);
        }
        if (head[5] !== 1) throw new Error('yalnızca little-endian ELF desteklenir');
        const is64 = head[4] === 2;
        if (!is64 && head[4] !== 1) throw new Error(`bilinmeyen ELF sınıfı: ${head[4]}`);
        const shoff = is64 ? Number(head.readBigUInt64LE(40)) : head.readUInt32LE(32);
        const shentsize = head.readUInt16LE(is64 ? 58 : 46);
        const shnum = head.readUInt16LE(is64 ? 60 : 48);
        const shstrndx = head.readUInt16LE(is64 ? 62 : 50);
        if (!shoff || !shnum || !shentsize) return [];
        const secHdrSize = is64 ? 64 : 40;
        const readSection = (index) => {
            const b = Buffer.alloc(secHdrSize);
            readExactly(fd, b, 0, secHdrSize, shoff + index * shentsize);
            return {
                nameOff: b.readUInt32LE(0),
                offset: is64 ? Number(b.readBigUInt64LE(24)) : b.readUInt32LE(16),
                size: is64 ? Number(b.readBigUInt64LE(32)) : b.readUInt32LE(20),
            };
        };
        const strSec = readSection(shstrndx);
        const strBuf = Buffer.alloc(strSec.size);
        readExactly(fd, strBuf, 0, strSec.size, strSec.offset);
        const out = [];
        for (let i = 0; i < shnum; i++) {
            const s = readSection(i);
            const end = strBuf.indexOf(0, s.nameOff);
            out.push({
                name: strBuf.toString('utf8', s.nameOff, end < 0 ? undefined : end),
                offset: s.offset,
                size: s.size,
            });
        }
        return out;
    } finally {
        fs.closeSync(fd);
    }
}

function findElfSection(filePath, name) {
    return findElfSections(filePath).find((s) => s.name === name) || null;
}

function extractSignatureText(filePath) {
    const sec = findElfSection(filePath, '.sha256_sig');
    if (!sec || !sec.size) return null;
    const fd = fs.openSync(filePath, 'r');
    try {
        const buf = Buffer.alloc(sec.size);
        readExactly(fd, buf, 0, sec.size, sec.offset);
        const nul = buf.indexOf(0);
        const text = buf.toString('utf8', 0, nul < 0 ? undefined : nul).trim();
        return text.includes('BEGIN PGP SIGNATURE') ? text : null;
    } finally {
        fs.closeSync(fd);
    }
}

async function computeSignedDigestHex(filePath, sectionNames) {
    const sections = findElfSections(filePath)
        .filter((s) => sectionNames.includes(s.name) && s.size > 0)
        .map((s) => [s.offset, s.offset + s.size])
        .sort((a, b) => a[0] - b[0]);
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        const stream = fs.createReadStream(filePath);
        let pos = 0;
        stream.on('data', (chunk) => {
            for (const [start, end] of sections) {
                const s = Math.max(0, start - pos);
                const e = Math.min(chunk.length, end - pos);
                if (s < e) chunk = Buffer.concat([chunk.subarray(0, s), Buffer.alloc(e - s), chunk.subarray(e)]);
            }
            hash.update(chunk);
            pos += chunk.length;
        });
        stream.on('error', reject);
        stream.on('end', () => resolve(hash.digest('hex')));
    });
}

function verifyGpgSignature({ signatureText, digestHex, publicKeyPath = DEFAULT_PUBLIC_KEY }) {
    if (spawnSync('gpg', ['--version'], { encoding: 'utf8' }).error) {
        throw new Error('gpg bulunamadı (doğrulama için gnupg gerekli)');
    }
    const gnupgHome = fs.mkdtempSync(path.join(os.tmpdir(), 'bookreader-gnupg-'));
    try {
        const env = { ...process.env, GNUPGHOME: gnupgHome };
        execFileSync('gpg', ['--batch', '--import', publicKeyPath], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
        const listOut = execFileSync('gpg', ['--batch', '--with-colons', '--list-keys'],
            { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
        const fprLine = String(listOut).split(/\r?\n/).find((l) => l.startsWith('fpr:'));
        const expectedFpr = fprLine ? fprLine.split(':')[9].toUpperCase() : null;
        if (!expectedFpr) throw new Error('genel anahtar parmak izi okunamadı');

        const sigPath = path.join(gnupgHome, 'imza.asc');
        const digestPath = path.join(gnupgHome, 'digest.txt');
        fs.writeFileSync(sigPath, signatureText, 'utf8');
        fs.writeFileSync(digestPath, digestHex, 'utf8');
        let statusOut = '';
        try {
            statusOut = String(execFileSync('gpg', ['--batch', '--status-fd', '1', '--verify', sigPath, digestPath],
                { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
        } catch (error) {
            throw new Error(`GPG imza doğrulaması başarısız: ${String(error.stdout || '').split(/\r?\n/).find((l) => l.includes('GNUPG')) || error.message}`);
        }
        const m = /\[GNUPG:\] VALIDSIG (\S+)/.exec(statusOut);
        if (!m) throw new Error('GPG VALIDSIG durumu alınamadı');
        if (m[1].toUpperCase() !== expectedFpr) {
            throw new Error(`GPG imza parmak izi uyumsuz: ${m[1]} !== ${expectedFpr}`);
        }
        return expectedFpr;
    } finally {
        fs.rmSync(gnupgHome, { recursive: true, force: true });
    }
}

async function verifyLocalArtifacts({
    appImagePath, version, feedVersion, channel = 'latest', feedDir, expectSignature = false, runtimeCheck = false, quiet = false,
    publicKeyPath = DEFAULT_PUBLIC_KEY,
}) {
    const log = (msg) => { if (!quiet) console.log(msg); };
    if (!appImagePath || !fs.existsSync(appImagePath)) {
        throw new Error(`AppImage bulunamadı: ${appImagePath}`);
    }
    const fileName = path.basename(appImagePath);
    const expectedName = `ePubViewer-${version}.AppImage`;
    if (fileName !== expectedName) {
        throw new Error(`dosya adı sürümle uyumsuz: beklenen ${expectedName}, bulunan ${fileName}`);
    }
    const head = Buffer.alloc(16);
    const fd = fs.openSync(appImagePath, 'r');
    try { readExactly(fd, head, 0, 16, 0); } finally { fs.closeSync(fd); }
    if (!(head[0] === 0x7f && head[1] === 0x45 && head[2] === 0x4c && head[3] === 0x46)) {
        throw new Error('AppImage ELF değil (sihir yok)');
    }
    if (!(head[8] === 0x41 && head[9] === 0x49 && head[10] === 2)) {
        throw new Error('AppImage type-2 sihri yok');
    }
    log(`ok  ELF type-2 denetimi geçti (${fileName})`);

    if (runtimeCheck) {
        const run = spawnSync(appImagePath, ['--appimage-version'], { encoding: 'utf8', timeout: 20000 });
        const out = `${run.stdout || ''}${run.stderr || ''}`.trim();
        if (run.status !== 0 || !out) {
            throw new Error(`--appimage-version çalıştırılamadı (exit ${run.status})`);
        }
        log(`ok  runtime çalıştırılabilir (${out.split(/\r?\n/)[0].slice(0, 60)})`);
    }

    const { size, base64, hex } = await sha512OfFile(appImagePath);
    log(`ok  sha512 hesaplandı (${size} bayt)`);

    const dir = feedDir || path.dirname(appImagePath);
    const feedName = `${channel}-linux.yml`;
    const ymlPath = path.join(dir, feedName);
    if (!fs.existsSync(ymlPath)) throw new Error(`${feedName} bulunamadı: ${ymlPath}`);
    const feed = parseLatestLinuxYml(fs.readFileSync(ymlPath, 'utf8'));
    const expectedFeedVersion = feedVersion || version;
    if (feed.version !== expectedFeedVersion) {
        throw new Error(`feed sürümü uyumsuz: beklenen sürüm ${expectedFeedVersion}, feed ${feed.version}`);
    }
    if (feed.fileName !== fileName) {
        throw new Error(`feed dosya adı uyumsuz: beklenen ${fileName}, feed ${feed.fileName}`);
    }
    if (feed.sha512Base64 !== base64) throw new Error('sha512 uyumsuzluğu (feed ile dosya eşleşmiyor)');
    if (feed.size !== size) throw new Error(`boyut uyumsuzluğu (feed): beklenen ${size}, feed ${feed.size}`);
    log(`ok  ${feedName} dosya ile eşleşiyor`);

    const sumsPath = path.join(dir, 'SHA512SUMS');
    if (!fs.existsSync(sumsPath)) throw new Error(`SHA512SUMS bulunamadı: ${sumsPath}`);
    const sumsHex = parseSha512Sums(fs.readFileSync(sumsPath, 'utf8'), fileName);
    if (!sumsHex) throw new Error(`SHA512SUMS içinde ${fileName} kaydı yok`);
    if (sumsHex !== hex) throw new Error('sha512 uyumsuzluğu (SHA512SUMS ile dosya eşleşmiyor)');
    log('ok  SHA512SUMS dosya ile eşleşiyor');

    const signatureText = extractSignatureText(appImagePath);
    if (signatureText) {
        const digestHex = await computeSignedDigestHex(appImagePath, ['.sha256_sig', '.sig_key']);
        const fingerprint = verifyGpgSignature({ signatureText, digestHex, publicKeyPath });
        log(`ok  GPG imzası doğrulandı (…${fingerprint.slice(-8)})`);
        return { size, sha512Base64: base64, sha512Hex: hex, signed: true, fingerprint };
    }
    if (expectSignature) {
        throw new Error('beklenen GPG imzası bulunamadı (.sha256_sig boş veya yok)');
    }
    log('ok  imza beklenmiyor; paket imzasız kabul edildi');
    return { size, sha512Base64: base64, sha512Hex: hex, signed: false, fingerprint: null };
}

async function downloadToFile(url, headers, destPath) {
    const resp = await fetch(url, { headers, redirect: 'follow' });
    if (!resp.ok || !resp.body) throw new Error(`indirme başarısız (${resp.status}): ${url.slice(0, 100)}`);
    await pipeline(Readable.fromWeb(resp.body), fs.createWriteStream(destPath));
}

async function verifyRemoteRelease({ tag, repo, token = '', channel = 'latest', appVersion, feedVersion, expectSignature = false, allowDraft = false, quiet = false }) {
    const log = (msg) => { if (!quiet) console.log(msg); };
    const { parseVersionFromTag } = require('../src/shared/ota-feed.js');
    const version = parseVersionFromTag(tag);
    if (!version) throw new Error(`geçersiz release etiketi: ${tag}`);
    const apiBase = `https://api.github.com/repos/${repo}`;
    const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
    const relResp = await fetch(`${apiBase}/releases/tags/${encodeURIComponent(tag)}`, {
        headers: { ...authHeaders, Accept: 'application/vnd.github+json', 'User-Agent': 'bookreader-release-check' },
    });
    let release = relResp.ok ? await relResp.json() : null;
    // Etiket sorgusu taslakları döndürmez: izin verildiyse listeden ara (yazma yetkili token ister).
    if (!release && relResp.status === 404 && allowDraft && token) {
        const listResp = await fetch(`${apiBase}/releases?per_page=100`, {
            headers: { ...authHeaders, Accept: 'application/vnd.github+json', 'User-Agent': 'bookreader-release-check' },
        });
        if (listResp.ok) release = (await listResp.json()).find((r) => r.tag_name === tag) || null;
    }
    if (!release) throw new Error(`release bulunamadı: ${tag} (HTTP ${relResp.status})`);
    if (release.tag_name !== tag) throw new Error(`release etiketi uyumsuz: ${release.tag_name}`);
    if (release.draft && !allowDraft) throw new Error('release taslak (draft); herkese açık yayın isteniyor');
    const baseAppVersion = appVersion || version.split('-')[0];
    const appName = `ePubViewer-${baseAppVersion}.AppImage`;
    const feedName = `${channel}-linux.yml`;
    const byName = new Map((release.assets || []).map((a) => [a.name, a]));
    const required = [appName, feedName, 'SHA512SUMS'];
    // Çoklu platform artefaktları: en az birer Windows/macOS/Linux paketi ve feed'i olmalı.
    const hasExt = (ext) => (release.assets || []).some((a) => String(a.name || '').toLowerCase().endsWith(ext));
    if (!hasExt('.exe')) throw new Error('release varlığı eksik: *.exe (Windows)');
    if (!hasExt('.dmg')) throw new Error('release varlığı eksik: *.dmg (macOS)');
    if (!hasExt('.deb')) throw new Error('release varlığı eksik: *.deb (Linux)');
    if (!hasExt('.rpm')) throw new Error('release varlığı eksik: *.rpm (Linux)');
    if (!hasExt('.pacman')) throw new Error('release varlığı eksik: *.pacman (Linux)');
    if (!byName.has('latest.yml') && !byName.has('beta.yml')) throw new Error('release varlığı eksik: latest.yml (Windows feed)');
    if (!byName.has('latest-mac.yml') && !byName.has('beta-mac.yml')) throw new Error('release varlığı eksik: latest-mac.yml (macOS feed)');
    for (const r of required) {
        if (!byName.has(r)) throw new Error(`release varlığı eksik: ${r}`);
    }
    log(`ok  release bulundu (${tag}, draft=${!!release.draft}, ${release.assets.length} varlık)`);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bookreader-release-'));
    try {
        for (const name of [appName, feedName, 'SHA512SUMS']) {
            const asset = byName.get(name);
            const dest = path.join(tmpDir, name);
            if (token) {
                await downloadToFile(`${apiBase}/releases/assets/${asset.id}`,
                    { ...authHeaders, Accept: 'application/octet-stream', 'User-Agent': 'bookreader-release-check' }, dest);
            } else {
                await downloadToFile(asset.browser_download_url, { 'User-Agent': 'bookreader-release-check' }, dest);
            }
            const actualSize = fs.statSync(dest).size;
            if (asset.size && actualSize !== asset.size) {
                throw new Error(`varlık boyutu uyumsuz: ${name} beklenen ${asset.size}, inen ${actualSize}`);
            }
            log(`ok  varlık indirildi (${name}, ${actualSize} bayt)`);
        }
        fs.chmodSync(path.join(tmpDir, appName), 0o755);
        return await verifyLocalArtifacts({
            appImagePath: path.join(tmpDir, appName), version: baseAppVersion,
            feedVersion: feedVersion || version, channel, feedDir: tmpDir,
            expectSignature, runtimeCheck: true, quiet,
        });
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
}

if (require.main === module) {
    (async () => {
        const args = process.argv.slice(2);
        const hasFlag = (name) => args.includes(name);
        const flagValue = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
        const positional = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
        const expectSignature = hasFlag('--expect-signature');
        try {
            if (hasFlag('--remote')) {
                const tag = flagValue('--remote') || process.env.RELEASE_TAG || process.env.GITHUB_REF_NAME || '';
                const repo = flagValue('--repo') || process.env.GITHUB_REPOSITORY || 'sevinsaygi3080-tech/bookreader';
                const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';
                await verifyRemoteRelease({
                    tag, repo, token, expectSignature, allowDraft: hasFlag('--allow-draft'),
                    channel: flagValue('--channel') || 'latest',
                    appVersion: flagValue('--app-version') || undefined,
                    feedVersion: flagValue('--feed-version') || undefined,
                });
            } else {
                const [appImage, versionArg, feedDirArg] = positional;
                if (!appImage) throw new Error('kullanım: verify-release-artifacts.js <AppImage> [surum] [feedDizini] | --remote <tag>');
                const version = versionArg
                    || (/ePubViewer-(\d+\.\d+\.\d+)\.AppImage$/.exec(path.basename(appImage)) || [])[1]
                    || require('../package.json').version;
                await verifyLocalArtifacts({
                    appImagePath: path.resolve(appImage),
                    version,
                    feedVersion: flagValue('--feed-version') || undefined,
                    channel: flagValue('--channel') || 'latest',
                    feedDir: feedDirArg,
                    expectSignature,
                    runtimeCheck: !hasFlag('--no-launch'),
                });
            }
            console.log('RELEASE ARTEFAKT DOĞRULAMASI GEÇTİ');
        } catch (error) {
            console.error('RELEASE ARTEFAKT DOĞRULAMASI BAŞARISIZ:', error.message);
            process.exit(1);
        }
    })();
}

module.exports = {
    parseLatestLinuxYml,
    parseSha512Sums,
    findElfSections,
    findElfSection,
    extractSignatureText,
    computeSignedDigestHex,
    verifyGpgSignature,
    verifyLocalArtifacts,
    verifyRemoteRelease,
    sha512OfFile,
};
