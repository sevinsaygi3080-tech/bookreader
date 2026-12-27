// GitHub Release asset yükleme yardımcısı: tek komutla tüm paketleri yükler.
// Yaşanan hata modlarına karşı dayanıklıdır:
//   - Yarım kalan yüklemeler GitHub'da `state: starter` asset bırakır ve aynı adla
//     yeniden yükleme HTTP 422 döner → her denemeden önce temizlenir.
//   - Büyük dosyalarda (AppImage/deb ~130 MB) ağ zaman aşımı olur → üstel bekleme
//     ile tekrar denenir.
//   - Küçük dosyalar (feed/SHA512SUMS) önce yüklenir; büyük dosya takılırsa
//     yine de kullanılabilir bir release kalır.
// Kullanım:
//   GH_TOKEN=... node scripts/upload-release-assets.js <tag> <dosya...> [--replace]
//   [--attempts 5] [--timeout-ms 900000] [--repo owner/name]
// Token GH_TOKEN veya GITHUB_TOKEN ortam değişkeninden okunur; koda yazılmaz.
'use strict';

const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');

const API_HOST = 'api.github.com';
const UPLOAD_HOST = 'uploads.github.com';
const DEFAULT_REPO = 'sevinsaygi3080-tech/bookreader';
const DEFAULT_ATTEMPTS = 5;
const DEFAULT_TIMEOUT_MS = 900000; // 15 dk: ~130 MB yükleme için gerekti

function parseArgs(argv) {
    const opts = {
        tag: '',
        files: [],
        repo: process.env.GITHUB_REPOSITORY || DEFAULT_REPO,
        replace: false,
        attempts: DEFAULT_ATTEMPTS,
        timeoutMs: DEFAULT_TIMEOUT_MS,
    };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--replace') { opts.replace = true; continue; }
        if (a === '--attempts') { opts.attempts = Number(argv[++i]); continue; }
        if (a === '--timeout-ms') { opts.timeoutMs = Number(argv[++i]); continue; }
        if (a === '--repo') { opts.repo = argv[++i]; continue; }
        if (a.startsWith('--')) throw new Error(`tanınmayan seçenek: ${a}`);
        if (!opts.tag) opts.tag = a;
        else opts.files.push(a);
    }
    if (!opts.tag || !opts.files.length) {
        throw new Error('kullanım: node scripts/upload-release-assets.js <tag> <dosya...> [--replace]');
    }
    if (!Number.isInteger(opts.attempts) || opts.attempts < 1) throw new Error('--attempts pozitif tam sayı olmalı');
    if (!Number.isInteger(opts.timeoutMs) || opts.timeoutMs < 1000) throw new Error('--timeout-ms ≥1000 olmalı');
    if (!/^[^/\s]+\/[^/\s]+$/.test(opts.repo)) throw new Error('--repo "sahip/depo" biçiminde olmalı');
    // Küçük dosyalar önce: büyük dosya takılsa bile feed/toplam dosyası yüklenmiş olur
    opts.files.sort((a, b) => fs.statSync(a).size - fs.statSync(b).size);
    return opts;
}

// Mevcut asset ile yerel dosya karşılaştırması: atla / yükle / değiştir kararı.
function planAssetAction(localPath, assets, { replace = false } = {}) {
    const name = path.basename(localPath);
    const size = fs.statSync(localPath).size;
    const existing = (Array.isArray(assets) ? assets : []).find((a) => a.name === name);
    if (!existing) return { action: 'upload', name, size, existing: null };
    if (replace) return { action: 'replace', name, size, existing };
    if (existing.state === 'uploaded' && existing.size === size) {
        return { action: 'skip', name, size, existing };
    }
    // starter / boyutu uyuşmayan asset: silinip yeniden yüklenmeli
    return { action: 'replace', name, size, existing };
}

function requestJson(token, method, urlPath, body, host = API_HOST) {
    return new Promise((resolve, reject) => {
        const headers = {
            'Authorization': `token ${token}`,
            'Accept': 'application/vnd.github.v3+json',
            'User-Agent': 'epubviewer-release-upload',
        };
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        const req = https.request({ host, path: urlPath, method, headers }, (res) => {
            let text = '';
            res.on('data', (c) => { text += c; });
            res.on('end', () => {
                let parsed = null;
                try { parsed = text ? JSON.parse(text) : null; } catch { /* hata mesajı düz metin olabilir */ }
                if (res.statusCode >= 200 && res.statusCode < 300) resolve({ status: res.statusCode, body: parsed });
                else reject(new Error(`HTTP ${res.statusCode}: ${parsed?.message || text.slice(0, 160)}`));
            });
        });
        req.on('error', reject);
        if (body !== undefined) req.write(body);
        req.end();
    });
}

function uploadFile(token, repo, releaseId, localPath, timeoutMs) {
    const name = path.basename(localPath);
    const size = fs.statSync(localPath).size;
    const urlPath = `/repos/${repo}/releases/${releaseId}/assets?name=${encodeURIComponent(name)}`;
    return new Promise((resolve, reject) => {
        const req = https.request({
            host: UPLOAD_HOST,
            path: urlPath,
            method: 'POST',
            headers: {
                'Authorization': `token ${token}`,
                'Accept': 'application/vnd.github.v3+json',
                'User-Agent': 'epubviewer-release-upload',
                'Content-Type': 'application/octet-stream',
                'Content-Length': size,
            },
        }, (res) => {
            let text = '';
            res.on('data', (c) => { text += c; });
            res.on('end', () => {
                let parsed = null;
                try { parsed = text ? JSON.parse(text) : null; } catch { /* yoksay */ }
                if (res.statusCode === 201) resolve(parsed);
                else reject(new Error(`HTTP ${res.statusCode}: ${parsed?.message || text.slice(0, 160)}`));
            });
        });
        req.setTimeout(timeoutMs, () => req.destroy(new Error(`zaman aşımı (${Math.round(timeoutMs / 1000)} sn)`)));
        req.on('error', reject);
        // Akış ile yükle: 130 MB dosyayı belleğe almadan gönder
        const stream = fs.createReadStream(localPath);
        stream.on('error', (err) => { req.destroy(err); });
        stream.pipe(req);
    });
}

async function run(argv, token) {
    const opts = parseArgs(argv);
    if (!token) throw new Error('GH_TOKEN veya GITHUB_TOKEN ortam değişkeni gerekli');
    const rel = await requestJson(token, 'GET', `/repos/${opts.repo}/releases/tags/${encodeURIComponent(opts.tag)}`);
    const releaseId = rel.body?.id;
    if (!releaseId) throw new Error(`release bulunamadı: ${opts.tag}`);

    let failed = 0;
    for (const file of opts.files) {
        let done = false;
        for (let attempt = 1; attempt <= opts.attempts; attempt++) {
            try {
                const assets = (await requestJson(token, 'GET', `/repos/${opts.repo}/releases/${releaseId}/assets`)).body;
                const plan = planAssetAction(file, assets, { replace: opts.replace });
                if (plan.action === 'skip') {
                    console.log(`atlandı: ${plan.name} (zaten yüklü, ${(plan.size / 1048576).toFixed(1)} MB)`);
                    done = true;
                    break;
                }
                if (plan.existing) {
                    await requestJson(token, 'DELETE', `/repos/${opts.repo}/releases/assets/${plan.existing.id}`);
                    console.log(`eski/tamamlanmamış asset silindi: ${plan.name}`);
                }
                console.log(`yükleniyor: ${plan.name} (${(plan.size / 1048576).toFixed(1)} MB, deneme ${attempt}/${opts.attempts})...`);
                const uploaded = await uploadFile(token, opts.repo, releaseId, file, opts.timeoutMs);
                console.log(`  ok: ${uploaded?.name || plan.name} (state: ${uploaded?.state || 'uploaded'})`);
                done = true;
                break;
            } catch (err) {
                console.error(`  deneme ${attempt} başarısız: ${err.message}`);
                if (attempt < opts.attempts) await new Promise((r) => setTimeout(r, 2000 * attempt));
            }
        }
        if (!done) {
            console.error(`HATA: ${path.basename(file)} ${opts.attempts} denemede yüklenemedi`);
            failed++;
        }
    }
    console.log(failed ? `Tamamlandı: ${opts.files.length - failed}/${opts.files.length} yüklendi, ${failed} hata` : `Tüm varlıklar yüklendi (${opts.files.length})`);
    return failed;
}

if (require.main === module) {
    run(process.argv.slice(2), process.env.GH_TOKEN || process.env.GITHUB_TOKEN)
        .then((failed) => { process.exitCode = failed ? 1 : 0; })
        .catch((err) => { console.error(err.message); process.exitCode = 1; });
}

module.exports = { parseArgs, planAssetAction, run };
