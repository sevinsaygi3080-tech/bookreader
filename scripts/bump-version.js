// Sürüm yükseltme yardımcısı: package.json, README/CONTRIBUTING AppImage
// adları ve CHANGELOG başlığı tek adımda güncellenir.
// Kullanım: npm run bump -- <x.y.z>   (CHANGELOG'da ## Yayınlanmamış bölümü şart)
// Önce tüm yeni içerikler hesaplanır; hata durumunda hiçbir dosya yazılmaz.
'use strict';

const fs = require('fs');
const path = require('path');
const { joinWithinBase } = require('../src/shared/path-safety.js');

const VERSION_RE = /^\d+\.\d+\.\d+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function computePlan(root, version, date) {
    if (!VERSION_RE.test(version || '')) {
        throw new Error(`geçersiz sürüm: ${version} (x.y.z bekleniyor)`);
    }
    if (!DATE_RE.test(date || '')) {
        throw new Error(`geçersiz tarih: ${date} (YYYY-MM-DD bekleniyor)`);
    }
    const read = (rel) => fs.readFileSync(joinWithinBase(root, rel), 'utf8');

    const pkg = read('package.json');
    if (!/"version":\s*"\d+\.\d+\.\d+"/.test(pkg)) {
        throw new Error('package.json içinde sürüm alanı bulunamadı');
    }
    const files = [{
        rel: 'package.json',
        content: pkg.replace(/"version":\s*"\d+\.\d+\.\d+"/, `"version": "${version}"`),
        replacements: 1,
    }];

    for (const rel of ['README.md', 'CONTRIBUTING.md']) {
        const content = read(rel);
        const matches = content.match(/ePubViewer-\d+\.\d+\.\d+\.AppImage/g) || [];
        files.push({
            rel,
            content: content.replace(/ePubViewer-\d+\.\d+\.\d+\.AppImage/g, `ePubViewer-${version}.AppImage`),
            replacements: matches.length,
        });
    }

    const changelog = read('CHANGELOG.md');
    if (!changelog.includes('## Yayınlanmamış')) {
        throw new Error('CHANGELOG.md: ## Yayınlanmamış bölümü yok; önce değişiklik notlarını yazın');
    }
    files.push({
        rel: 'CHANGELOG.md',
        content: changelog.replace('## Yayınlanmamış', `## ${version} (${date})`),
        replacements: 1,
    });
    return files;
}

function bumpInRoot(root, version, date) {
    const plan = computePlan(root, version, date || new Date().toISOString().slice(0, 10));
    for (const file of plan) {
        fs.writeFileSync(joinWithinBase(root, file.rel), file.content);
    }
    return plan.map((f) => ({ file: f.rel, replacements: f.replacements }));
}

if (require.main === module) {
    try {
        const version = process.argv[2];
        if (!version) throw new Error('kullanım: npm run bump -- <x.y.z>');
        const root = process.env.BUMP_VERSION_ROOT || path.join(__dirname, '..');
        const changed = bumpInRoot(root, version);
        console.log(`Sürüm ${version} yazıldı:`);
        for (const c of changed) console.log(`- ${c.file} (${c.replacements} değişiklik)`);
    } catch (e) {
        console.error(e.message);
        process.exitCode = 1;
    }
}

module.exports = { bumpInRoot, computePlan };
