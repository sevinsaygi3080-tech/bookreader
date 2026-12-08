#!/usr/bin/env node
/**
 * Belge ↔ kod denetimi (docs:check).
 *
 * README/CONTRIBUTING/ARCHITECTURE/USER_GUIDE gibi belgelerdeki ÖLÇÜLEBİLİR iddiaları
 * kodun kendisiyle karşılaştırır. Amaç: sürüm numarası, test sayısı, IndexedDB şeması
 * gibi sayıların belgede geride kalmasını (ve yanlış migration varsayımı doğurmasını)
 * elle değil, tek komutla yakalamak.
 *
 * Kullanım:
 *   node test/docs-check.js          → sapmaları listeler, sapma varsa EXIT=1
 *   node test/docs-check.js --json   → makine okunur çıktı
 *
 * Denetimler yalnızca "belge X diyor, kod Y diyor" biçimindeki kesin iddiaları hedefler;
 * üslup/ifade denetimi yapmaz.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => {
    const p = path.join(ROOT, rel);
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
};
const readJson = (rel) => {
    const raw = read(rel);
    if (!raw) return null;
    try { return JSON.parse(raw); } catch { return null; }
};

const pkg = readJson('package.json') || {};
const VERSION = String(pkg.version || '');

const problems = [];
const checked = [];
const report = (doc, claim, actual, ok) => {
    checked.push({ doc, claim, actual, ok });
    if (!ok) problems.push({ doc, claim, actual });
};

// ---------------------------------------------------------------- sürüm numarası
// Belgelerde geçen "4.0.4" gibi sürüm izleri package.json sürümüyle aynı olmalı.
// İzin: CHANGELOG (geçmiş sürümleri anlatır) ve .md içindeki "4.0.5 (2026-…" başlıkları.
const VERSION_DOCS = ['README.md', 'CONTRIBUTING.md', 'docs/ARCHITECTURE.md', 'docs/USER_GUIDE.md', 'docs/OCR_DESIGN.md'];
const appImageName = (v) => `ePubViewer-${v}.AppImage`;
for (const doc of VERSION_DOCS) {
    const text = read(doc);
    // Belgenin kendisi yoksa bu denetimin konusu değil (silinmiş belge ayrı bir iştir).
    if (text === null) continue;
    const found = [...text.matchAll(/ePubViewer-(\d+\.\d+\.\d+)\.AppImage/g)].map((m) => m[1]);
    const stale = [...new Set(found.filter((v) => v !== VERSION))];
    report(doc, `AppImage adı ${appImageName(VERSION)}`, stale.length ? `eski sürüm: ${stale.join(', ')}` : 'uyumlu', stale.length === 0);
}

// ---------------------------------------------------------------- test sayısı
// "N test" iddiası gerçek dosya sayısıyla değil, çalıştırılan test sayısıyla kıyaslanır;
// tam sayıyı gömmek kırılgan olduğu için belge "npm test" ifadesini kullanmalı.
// Burada yalnızca sabit sayı iddiası ("375 test") yakalanır.
const TEST_COUNT_CLAIM = /(\d{3,4})\s*(?:test|tests)\b/gi;
for (const doc of ['README.md', 'CONTRIBUTING.md']) {
    const text = read(doc);
    if (text === null) continue;
    const claims = [...text.matchAll(TEST_COUNT_CLAIM)].map((m) => m[0]);
    report(doc, 'sabit test sayısı iddiası yok', claims.length ? claims.join(', ') : 'yok', claims.length === 0);
}

// ---------------------------------------------------------------- IndexedDB şeması
// ARCHITECTURE.md'deki "sürüm N" iddiası library.js DB_VERSION ile aynı olmalı.
const arch = read('docs/ARCHITECTURE.md');
const library = read('src/renderer/library.js') || '';
const dbVersionMatch = library.match(/DB_VERSION\s*=\s*(\d+)/);
if (arch !== null && dbVersionMatch) {
    const codeVersion = Number(dbVersionMatch[1]);
    const archMatch = arch.match(/(?:IndexedDB|şema)[^\n]{0,80}?sürüm[^\n\d]{0,10}(\d+)/i);
    const docVersion = archMatch ? Number(archMatch[1]) : null;
    report('docs/ARCHITECTURE.md', `IndexedDB sürüm ${codeVersion}`,
        docVersion === null ? 'belgede sayı bulunamadı' : `belge ${docVersion} diyor`,
        docVersion === codeVersion);
}

// ---------------------------------------------------------------- belgede geçen dosya yolları
// Belge "şu dosya şunu yapar" diyorsa o dosya gerçekten var olmalı (silinmiş/taşınmış test
// dosyası sessizce belgede kalıyordu).
const PATH_DOCS = ['README.md', 'CONTRIBUTING.md', 'docs/ARCHITECTURE.md', 'docs/USER_GUIDE.md', 'docs/OCR_DESIGN.md'];
const PATH_RE = /\b((?:src|test|libs|assets|docs)\/[A-Za-z0-9_\-./]+\.(?:js|mjs|cjs|css|html|json|md))\b/g;
const IGNORED_PATHS = new Set([
    // Belgede örnek/şablon olarak geçen, üründe bulunmayan yollar buraya eklenir.
]);
for (const doc of PATH_DOCS) {
    const text = read(doc);
    if (text === null) continue;
    const missing = [];
    for (const m of text.matchAll(PATH_RE)) {
        const rel = m[1].replace(/[.,;:)]+$/, '');
        if (IGNORED_PATHS.has(rel)) continue;
        if (!fs.existsSync(path.join(ROOT, rel))) missing.push(rel);
    }
    const unique = [...new Set(missing)];
    report(doc, 'belgede geçen dosyalar var', unique.length ? `yok: ${unique.join(', ')}` : 'hepsi var', unique.length === 0);
}

// ---------------------------------------------------------------- npm script adları
// Belge "npm run X" diyorsa package.json'da X tanımlı olmalı.
const scripts = pkg.scripts || {};
for (const doc of PATH_DOCS) {
    const text = read(doc);
    if (text === null) continue;
    const used = [...new Set([...text.matchAll(/npm run ([a-z][\w:-]*)/g)].map((m) => m[1]))];
    const missing = used.filter((name) => !scripts[name]);
    report(doc, 'npm run adları tanımlı', missing.length ? `tanımsız: ${missing.join(', ')}` : `${used.length} ad uyumlu`, missing.length === 0);
}

// ---------------------------------------------------------------- çıktı
const asJson = process.argv.includes('--json');
if (asJson) {
    console.log(JSON.stringify({ version: VERSION, checked, problems }, null, 2));
} else {
    console.log(`Belge ↔ kod denetimi (sürüm ${VERSION})\n`);
    for (const c of checked) {
        console.log(`${c.ok ? 'ok  ' : 'HATA'} ${c.doc}: ${c.claim}${c.ok ? '' : ` — ${c.actual}`}`);
    }
    console.log('');
    if (problems.length) {
        console.log(`${problems.length} sapma bulundu. Belgeyi koda uydurun (ya da tersi), sonra tekrar çalıştırın.`);
    } else {
        console.log(`Belge ↔ kod denetimi GEÇTİ (${checked.length} iddia).`);
    }
}
process.exit(problems.length ? 1 : 0);
