// OTA sağlık izlemi: yayınlanmış bir release'in OTA feed'lerinin (latest-linux.yml,
// latest.yml, latest-mac.yml, beta varyantları) gerçek varlıklarla tutarlılığını
// HAFİF doğrular. Büyük artefakt INDIRMAZ; GitHub API + küçük feed dosyalarıyla
// çalışır, böylece periyodik (ör. her 6 saat) koşpta ucuzdur.
//
// Yakaladığı hata sınıfları:
//   - feed url'i hiçbir varlıkla eşleşmiyor  → olas 404 (Windows 404 vakası:
//     "ePubViewer Setup …exe" boşluklu feed vs "ePubViewer.Setup…exe" noktalı varlık)
//   - feed url'i boşluk içeriyor              → electron-updater boşlukları tireye
//     çevirir; boşluklu ad pratikte hiç çalışmadığı için erken uyarı
//   - feed size != varlık size                → artefakt değişmiş/yeniden yüklenmiş
//   - feed version != release sürümü          → feed sürüm kayması
//   - zorunlu varlık eksik                    → AppImage / latest-linux.yml / SHA512SUMS
//
// Tam doğrulama (sha512 + GPG imzası + runtime) release anında
// verify-release-artifacts.js --remote ile yapılır; bu betik yalnızca hafif
// tutarlılık kapısıdır ve release SONRASI kaymaları yakalar.
//
// Kullanım:
//   node test/ota-health-check.js --latest
//   node test/ota-health-check.js --tag v4.1.170
//   node test/ota-health-check.js --repo owner/name --latest
// Çıkış: tutarsızlık varsa 1. GITHUB_TOKEN/GH_TOKEN varsa kimlik doğrulamalı.
'use strict';
const path = require('path');

const API = 'https://api.github.com';
const DEFAULT_REPO = 'sevinsaygi3080-tech/bookreader';
const FEED_NAMES = ['latest-linux.yml', 'latest.yml', 'latest-mac.yml', 'beta-linux.yml', 'beta.yml', 'beta-mac.yml'];

// Saf mantık (ağ yok, birim test edilebilir).
function parseFeed(text) {
    const s = String(text || '');
    const pick = (re) => { const m = re.exec(s); return m ? m[1].trim() : null; };
    const size = pick(/^\s*size:\s*(\d+)\s*$/m);
    return {
        version: pick(/^version:\s*(\S+)\s*$/m),
        url: pick(/^\s*-?\s*url:\s*(.+?)\s*$/m),
        sha512: pick(/^\s*sha512:\s*(\S+)\s*$/m),
        size: size ? Number(size) : null,
    };
}

function checkFeed(feed, assetsByName) {
    const problems = [];
    if (!feed.version) problems.push('version eksik');
    if (!feed.sha512) problems.push('sha512 eksik');
    if (!feed.size) problems.push('size eksik');
    if (!feed.url) { problems.push('url eksik'); return problems; }
    if (/\s/.test(feed.url)) problems.push(`url boşluk içeriyor (electron-updater tireye çevirir → 404 riski): "${feed.url}"`);
    const base = path.basename(feed.url);
    const asset = assetsByName.get(base);
    if (!asset) problems.push(`url '${feed.url}' hiçbir varlıkla eşleşmiyor (olası 404)`);
    else if (feed.size && asset.size != null && feed.size !== asset.size) {
        problems.push(`size uyumsuz: feed ${feed.size} != varlık ${asset.size} (${base})`);
    }
    return problems;
}

function checkRequired(assets) {
    const names = assets.map((a) => a.name);
    const problems = [];
    for (const r of ['latest-linux.yml', 'SHA512SUMS']) if (!names.includes(r)) problems.push(`zorunlu varlık eksik: ${r}`);
    if (!names.some((n) => n.toLowerCase().endsWith('.appimage'))) problems.push('AppImage varlığı yok');
    return problems;
}

// Ağ katmanı.
async function ghFetch(url, token, accept) {
    const headers = { 'User-Agent': 'bookreader-ota-health' };
    if (accept) headers.Accept = accept;
    if (token) headers.Authorization = `Bearer ${token}`;
    const resp = await fetch(url, { headers, redirect: 'follow' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${url}`);
    return resp;
}

async function getRelease(repo, tag, token) {
    const url = tag
        ? `${API}/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`
        : `${API}/repos/${repo}/releases/latest`;
    return (await ghFetch(url, token, 'application/vnd.github+json')).json();
}

async function getAssetText(asset, token) {
    return (await ghFetch(asset.browser_download_url, token)).text();
}

async function run({ repo, tag, token }) {
    const release = await getRelease(repo, tag, token);
    const assets = release.assets || [];
    const assetsByName = new Map(assets.map((a) => [a.name, a]));
    const releaseVersion = String(release.tag_name || '').replace(/^v/, '');
    const problems = checkRequired(assets).map((p) => `[release] ${p}`);

    const feeds = assets.filter((a) => FEED_NAMES.includes(a.name));
    if (!feeds.length) problems.push('[release] hiç OTA feed varlığı yok');
    for (const feedAsset of feeds) {
        const feed = parseFeed(await getAssetText(feedAsset, token));
        if (feed.version && feed.version !== releaseVersion) {
            problems.push(`[${feedAsset.name}] feed sürümü ${feed.version} != release ${releaseVersion}`);
        }
        for (const p of checkFeed(feed, assetsByName)) problems.push(`[${feedAsset.name}] ${p}`);
    }
    return { release, problems, feedCount: feeds.length };
}

if (require.main === module) {
    (async () => {
        const args = process.argv.slice(2);
        const tagIndex = args.indexOf('--tag');
        const tag = tagIndex >= 0 ? args[tagIndex + 1] : null;
        const repoIndex = args.indexOf('--repo');
        const repo = (repoIndex >= 0 ? args[repoIndex + 1] : null) || process.env.GITHUB_REPOSITORY || DEFAULT_REPO;
        const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
        try {
            const { release, problems, feedCount } = await run({ repo, tag, token });
            console.log(`release: ${release.tag_name} (${release.assets.length} varlık, ${feedCount} feed doğrulandı)`);
            if (problems.length) {
                console.error(`OTA SAĞLIK KONTROLÜ BAŞARISIZ (${problems.length} sorun):`);
                for (const p of problems) console.error(`  - ${p}`);
                process.exit(1);
            }
            console.log('OTA SAĞLIK KONTROLÜ GEÇTİ');
        } catch (err) {
            console.error('OTA sağlık kontrolü hatası:', err.message);
            process.exit(1);
        }
    })();
}

module.exports = { parseFeed, checkFeed, checkRequired, run, FEED_NAMES };
