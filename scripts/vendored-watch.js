// Vendored kütüphane danışman izlemi: libs/versions.json ↔ npm registry + OSV.
// Aylık workflow (.github/workflows/vendored-watch.yml) bu betiği koşar; elle de
// çalıştırılabilir (node scripts/vendored-watch.js). Yalnızca yerleşik modüller
// kullanır (fs/path + global fetch): CI'da npm ci gerekmez (ota-health deseni).
//
// Çıkış kodları: 0 = bilinen açık yok (sürüm geriliği uyarıdır, bloklamaz),
// 1 = bilinen açık var (OSV), 2 = envanter okunamadı.
// Bilinçli gerilik (ör. epub.js externals farkı) envanterde `acceptBehind` ile
// işaretlenir; uyarı üretmez, gerekçe raporda görünür (audit-gate ACCEPTED deseni).
'use strict';
const fs = require('fs');
const path = require('path');

const MANIFEST = path.join(__dirname, '..', 'libs', 'versions.json');
const OSV_URL = 'https://api.osv.dev/v1/query';

function readManifest(file = MANIFEST) {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || !Array.isArray(parsed.libraries) || !parsed.libraries.length) {
        throw new Error('versions.json içinde geçerli bir "libraries" listesi yok');
    }
    return parsed;
}

// "x.y.z" sayısal karşılaştırma; eksik parça 0 sayılır. -1 / 0 / 1 döner.
function semverCompare(a, b) {
    const pa = String(a || '').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b || '').split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
        if ((pa[i] || 0) < (pb[i] || 0)) return -1;
        if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    }
    return 0;
}

async function fetchLatest(pkg, fetchImpl) {
    const res = await (fetchImpl || fetch)(`https://registry.npmjs.org/${encodeURIComponent(pkg)}/latest`);
    if (!res.ok) throw new Error(`npm registry HTTP ${res.status}`);
    const json = await res.json();
    return String(json.version || '');
}

function parseOsvResponse(json) {
    const vulns = Array.isArray(json && json.vulns) ? json.vulns : [];
    return vulns.map((v) => ({
        id: v.id || '?',
        summary: String(v.summary || v.details || '').split('\n')[0].slice(0, 120),
    }));
}

async function queryOsv(pkg, version, fetchImpl) {
    const res = await (fetchImpl || fetch)(OSV_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ version, package: { name: pkg, ecosystem: 'npm' } }),
    });
    if (!res.ok) throw new Error(`OSV HTTP ${res.status}`);
    return parseOsvResponse(await res.json());
}

// Tek kütüphane durumu: açık > bilinçli kabul > güncel/gerilik önceliğiyle.
function statusFor({ version, latest, vulns, acceptBehind }) {
    if (vulns && vulns.length) return { state: 'vulnerable', label: `BİLİNEN AÇIK (${vulns.length})` };
    if (!latest) return { state: 'unknown', label: 'npm en güncel sürümü belirlenemedi' };
    if (!version) return { state: 'unknown', label: 'vendored sürüm kaydı yok' };
    const cmp = semverCompare(version, latest);
    if (cmp === 0) return { state: 'current', label: 'güncel' };
    if (cmp > 0) return { state: 'ahead', label: `npm'en güncelinden yeni (sürüm kaydı şüpheli)` };
    const majorBehind = Number(String(version).split('.')[0]) < Number(String(latest).split('.')[0]);
    const label = majorBehind ? `major geride (npm: ${latest})` : `sürüm geride (npm: ${latest})`;
    if (acceptBehind) return { state: 'accepted', label: `${label} — bilinçli kabul edildi` };
    return { state: majorBehind ? 'major-behind' : 'behind', label };
}

async function main(opts = {}) {
    const fetchImpl = opts.fetchImpl || fetch;
    let manifest;
    try {
        manifest = readManifest(opts.manifestFile);
    } catch (e) {
        console.error(`::error::libs/versions.json okunamadı: ${e.message}`);
        return 2;
    }
    const warnings = [];
    const vulnerable = [];
    const lines = [];
    for (const lib of manifest.libraries) {
        let latest = '';
        let vulns = [];
        try {
            latest = await fetchLatest(lib.package, fetchImpl);
        } catch (e) {
            warnings.push(`${lib.label}: npm en güncel sürümü alınamadı (${e.message})`);
        }
        if (lib.version) {
            try {
                vulns = await queryOsv(lib.package, lib.version, fetchImpl);
            } catch (e) {
                warnings.push(`${lib.label}: OSV danışman sorgusu başarısız (${e.message})`);
            }
        }
        const st = statusFor({ version: lib.version, latest, vulns, acceptBehind: !!lib.acceptBehind });
        const mark = st.state === 'current' || st.state === 'accepted' ? 'ok  '
            : st.state === 'vulnerable' ? 'RİSK' : 'UYARI';
        const detail = vulns.length ? `: ${vulns.map((v) => v.id).join(', ')}` : '';
        lines.push(`${mark}  ${lib.label} ${lib.version || '?'} — ${st.label}${detail}`);
        if (st.state === 'vulnerable') vulnerable.push({ lib, vulns });
    }
    console.log('Vendored kütüphane danışman izlemi (libs/versions.json ↔ npm + OSV):');
    for (const l of lines) console.log(l);
    for (const w of warnings) console.log(`::warning::${w}`);
    if (vulnerable.length) {
        for (const { lib, vulns } of vulnerable) {
            console.error(`::error::${lib.label} ${lib.version} için bilinen açık: ${vulns.map((v) => `${v.id} (${v.summary})`).join('; ')} — docs/LIBS_VERSIONS.md güncelleme adımlarını izleyin`);
        }
        return 1;
    }
    const behind = lines.filter((l) => l.startsWith('UYARI')).length;
    console.log(behind
        ? `${behind} kütüphane geride (danışman, bloklamaz): güncelleme kararı bilinçli verilir.`
        : 'Tüm kütüphaneler güncel veya bilinçli kabul durumda; bilinen açık yok.');
    return 0;
}

if (require.main === module) {
    main().then((code) => process.exit(code)).catch((e) => { console.error(e); process.exit(2); });
}

module.exports = { readManifest, semverCompare, fetchLatest, queryOsv, parseOsvResponse, statusFor, main, MANIFEST };