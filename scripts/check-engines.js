// Bağımlılık engine-sözleşme denetimi.
//
// node_modules ağacındaki her paketin engines.node gereksinimini proje minimum
// Node'una (package.json engines.node) karşi test eder. Proje minimum'unu
// karşilamayan bir bağımlılık varsa CI kırmızıya düşer.
//
// Amaç: jsdom/undici türü "sessiz sürüm tuzaklarını" build anında engellemek.
// npm engine-strict=false olduğu için bir bağımlılığın daha yeni Node istemesi
// kurulumda yakalanmaz; paket runtime'da patlar (ör. undici 8'in zstd kodu
// Node <22.19'da TypeError). Bu denetim o boşluğu kapatır: proje beyanı
// (engines.node) tüm bağımlılıkların gerçek gereksinimini kapsameli.
//
// Kullanım: node scripts/check-engines.js
// Çıkış: ihlal varsa 1. node_modules yoksa (önce npm ci) 1.
//
// Not: semver, electron-updater (prod bağımlılık) + overrides üzerinden ağaçta
// garantili olarak bulunur; ayrıca bir devDependency'ye gerek yoktur.
'use strict';
const fs = require('fs');
const path = require('path');
const semver = require('semver');

const ROOT = path.join(__dirname, '..');

// Bilinçli kabul edilen istisnalar (paket adı -> gerekçe). Şu an boş; ileride
// gerçek bir engine uyumsuzluğu amaçlanırsa buraya eklenir (audit-gate örüntüsü).
const ACCEPTED = new Map();

// package.json engines.node aralığından proje minimum Node sürümünü çıkarır.
function minNodeFromRange(range) {
    if (!range) return null;
    const min = semver.minVersion(range);
    return min ? String(min) : null;
}

// node_modules ağacını (iç içe dâhil) dolaşıp engines.node olan paketleri toplar.
function collectPackages(nmDir, depth = 0, out = []) {
    if (depth > 8) return out;
    let entries;
    try { entries = fs.readdirSync(nmDir, { withFileTypes: true }); } catch { return out; }
    for (const e of entries) {
        if (!e.isDirectory() || e.name === '.bin' || e.name === '.cache') continue;
        const full = path.join(nmDir, e.name);
        if (e.name.startsWith('@')) { collectPackages(full, depth, out); continue; }
        const pj = path.join(full, 'package.json');
        if (fs.existsSync(pj)) {
            try {
                const p = JSON.parse(fs.readFileSync(pj, 'utf8'));
                if (p.name && p.engines && p.engines.node) {
                    out.push({ name: p.name, version: p.version || '?', range: String(p.engines.node) });
                }
            } catch { /* bozuk package.json yoksay */ }
        }
        const nested = path.join(full, 'node_modules');
        if (fs.existsSync(nested)) collectPackages(nested, depth + 1, out);
    }
    return out;
}

// Saf mantık: proje minimum'unu karşilamayan bağımlılıkları bul (ağ yok).
function findViolations(packages, minNode, accepted = ACCEPTED) {
    const violations = [];
    const seen = new Set();
    for (const p of packages) {
        const key = `${p.name}@${p.version}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (accepted.has(p.name)) continue;
        let ok;
        try { ok = semver.satisfies(minNode, p.range); } catch { ok = true; /* geçersiz range yoksay */ }
        if (!ok) violations.push(`${key} engines.node "${p.range}" — proje minimum Node ${minNode} karşilmiyor`);
    }
    return { violations, scanned: seen.size };
}

function main() {
    const nm = path.join(ROOT, 'node_modules');
    if (!fs.existsSync(nm)) {
        console.error('node_modules yok; önce `npm ci` çalıştırın.');
        return 1;
    }
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const minNode = minNodeFromRange(pkg.engines && pkg.engines.node);
    if (!minNode) {
        console.log('package.json engines.node yok; engine denetimi atlandı.');
        return 0;
    }
    const packages = collectPackages(nm);
    const { violations, scanned } = findViolations(packages, minNode);
    console.log(`engine denetimi: ${scanned} benzersiz paket tarandı, proje minimum Node ${minNode}`);
    for (const v of violations) console.error(`::error message=${encodeURIComponent(v)}::${v}`);
    if (violations.length) {
        console.error(`ENGINE SÖZLEŞME DENETİMİ BAŞARISIZ (${violations.length} ihlal):`);
        console.error('  Çözüm: package.json engines.node tabanını yükseltin (.nvmrc/CI ile hizalı) veya');
        console.error('  bağımlılığı uyumlu bir sürüme sabitleyin; gerçek amaçlar için ACCEPTED listesi kullanın.');
        return 1;
    }
    console.log('ENGINE SÖZLEŞME DENETİMİ GEÇTİ');
    return 0;
}

if (require.main === module) process.exitCode = main();

module.exports = { minNodeFromRange, collectPackages, findViolations, ACCEPTED };
