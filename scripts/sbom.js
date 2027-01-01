#!/usr/bin/env node
// SBOM birleştirme: CycloneDX BOM = npm üretim ağacı + vendored kütüphaneler +
// Electron çalışma zamanı.
//
// Neden birleştirme? npm ağacı yalnız package-lock'un bilinenlerini taşır; bu
// uygulamanın çalışan yükünün önemli kısmı vendored kütüphanelerdir
// (libs/versions.json — pdf.js, epub.js, JSZip, sanitize-html, Tesseract,
// normalize.css) ve Electron çalışma zamanı (devDependency olduğundan
// --omit dev üretimi dışında kalır). Yayımlanan artefakta "içinde ne var"
// sorusunun dürüst cevabı üç kaynağın birleşimidir.
//
// Kullanım:
//   npx --yes @cyclonedx/cyclonedx-npm@7.0.1 --package-lock-only --omit dev \
//       --spec-version 1.5 --output-file /tmp/npm-bom.json
//   node scripts/sbom.js /tmp/npm-bom.json sbom-cikti.json
//
// Kapsam dışı (bilinçli): fontlar ve OCR dil verisi (traineddata) — bunlar
// kod kütüphanesi değil varlıktır; lisans/köken konumları assets/fonts/licenses/
// ve docs/LIBS_VERSIONS.md'de belgelidir (bkz. docs/SBOM.md).
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// npm BOM'unu CycloneDX olarak doğrula (yanlış formatta sessiz birleşme yok).
function assertCycloneDx(bom, source) {
    if (!bom || bom.bomFormat !== 'CycloneDX') {
        throw new Error(`${source}: CycloneDX BOM değil (bomFormat eksik/yanlış)`);
    }
    if (!Array.isArray(bom.components)) {
        throw new Error(`${source}: components dizisi yok`);
    }
    return bom;
}

// Vendored kütüphaneler → CycloneDX bileşenleri. purl, bileşenin TÜREDİĞİ
// npm paketini işaret eder (tarayıcı araçlar için standart pratik); vendored
// kopyanın farkları description + versions.json note alanında belgelenir.
function vendoredComponents(versions) {
    return (versions.libraries || []).map((lib) => ({
        type: 'library',
        'bom-ref': `vendored-${lib.package}`,
        name: lib.label || lib.package,
        version: lib.version,
        description: lib.note
            ? `Vendored: ${lib.files.join(', ')} — ${lib.note}`
            : `Vendored: ${lib.files.join(', ')}`,
        purl: `pkg:npm/${lib.package}@${lib.version}`,
    }));
}

// Electron çalışma zamanı: package-lock'tan ÇÖZÜMLENMIŞ sürüm (electron-builder
// indirilen tam sürüm budur); lock'ta yoksa devDependencies'ten ^ soyulur.
function electronComponent(pkg, lock) {
    const locked = lock?.packages?.['node_modules/electron']?.version;
    const range = pkg.devDependencies?.electron || '';
    const version = locked || range.replace(/^[\^~>=<\s]*/, '');
    if (!version) {
        throw new Error('Electron sürümü bulunamadı (lock + devDependencies)');
    }
    return {
        type: 'framework',
        'bom-ref': 'electron-runtime',
        name: 'electron',
        version,
        description: 'Uygulama çalışma zamanı (asar içine gömülü; devDependency aralığından çözümlenmiş sürüm)',
        purl: `pkg:npm/electron@${version}`,
    };
}

// Birleştirme: npm bileşenleri + vendored + Electron; (name, version, bom-ref)
// sırasına göre deterministik dizilim (çıktı koşu koşuna aynı kalır — testler
// ve diff'ler için).
function buildSbom(npmBom, versions, pkg, lock) {
    const bom = assertCycloneDx(npmBom, 'npm BOM');
    const components = [
        ...bom.components,
        ...vendoredComponents(versions),
        electronComponent(pkg, lock),
    ];
    // Kod birimi sırası (localeCompare DEĞİL): ICU/yerge duyarlı sıralama
    // makinelar arası determinizmi bozar — SBOM diff'leri ve testler için
    // saf < karşılaştırması şart.
    const cmp3 = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
    components.sort((a, b) =>
        cmp3(String(a.name), String(b.name))
        || cmp3(String(a.version), String(b.version))
        || cmp3(String(a['bom-ref']), String(b['bom-ref'])));

    const metadata = bom.metadata && typeof bom.metadata === 'object' ? { ...bom.metadata } : {};
    const tools = Array.isArray(metadata.tools) ? [...metadata.tools] : [];
    tools.push({ name: 'scripts/sbom.js', version: '1.0.0' });
    metadata.tools = tools;
    if (!metadata.component) {
        metadata.component = {
            type: 'application',
            name: pkg.name,
            version: pkg.version,
        };
    }

    return {
        bomFormat: 'CycloneDX',
        specVersion: bom.specVersion || '1.5',
        serialNumber: bom.serialNumber, // npm BOM'un ürettiği seri no korunur
        version: 1,
        metadata,
        components,
    };
}

function main(argv) {
    if (argv.length < 3) {
        console.error('Kullanım: node scripts/sbom.js <npm-bom.json> <çıktı.json>');
        process.exitCode = 1;
        return;
    }
    const [, , inPath, outPath] = argv;
    let npmBom;
    let versions;
    let pkg;
    let lock;
    try {
        npmBom = readJson(inPath);
        versions = readJson(path.join(ROOT, 'libs', 'versions.json'));
        pkg = readJson(path.join(ROOT, 'package.json'));
        lock = readJson(path.join(ROOT, 'package-lock.json'));
    } catch (err) {
        console.error(`SBOM girdi hatası: ${err.message}`);
        process.exitCode = 1;
        return;
    }
    let bom;
    try {
        bom = buildSbom(npmBom, versions, pkg, lock);
    } catch (err) {
        console.error(`SBOM birleştirme hatası: ${err.message}`);
        process.exitCode = 1;
        return;
    }
    fs.writeFileSync(outPath, JSON.stringify(bom, null, 2) + '\n');
    const vendored = versions.libraries?.length || 0;
    console.log(`SBOM yazıldı: ${outPath} (${bom.components.length} bileşen: ${bom.components.length - vendored - 1} npm + ${vendored} vendored + 1 electron)`);
}

if (require.main === module) main(process.argv);

module.exports = { buildSbom, vendoredComponents, electronComponent, assertCycloneDx };