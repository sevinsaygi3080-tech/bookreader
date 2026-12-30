// CHANGELOG.md'den bir sürümün bölümünü GitHub release notu olarak üretir.
// Amaç: release notları her sürümde gerçek kullanıcıya dönük değişiklikleri
// yansıtsın (genel "Otomatik yayın" metni yerine). release.yml bunu
// --notes-file ile kullanır; bölüm yoksa çağıran taraf genel metne düşer.
//
// Kullanım: node scripts/release-notes.js <sürüm|vX.Y.Z[-suffix]>
// stdout: o sürümün CHANGELOG bölümü (markdown). Bulunamazsa exit 1.
'use strict';
const fs = require('fs');
const path = require('path');

function escapeRegex(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// CHANGELOG metninden verilen sürümün bölümünü çıkarır: "## <sürüm> ..." başlığı
// ile bir sonraki "## " başlığı (veya dosya sonu) arası. v öneki ve beta soneki opsiyonel.
function extractSection(changelog, version) {
    const ver = escapeRegex(String(version || '').replace(/^v/, ''));
    if (!ver) return null;
    const lines = String(changelog).split('\n');
    const headRe = new RegExp(`^##\\s+v?${ver}\\b`);
    const start = lines.findIndex((l) => headRe.test(l));
    if (start === -1) return null;
    const body = [];
    for (let i = start + 1; i < lines.length; i++) {
        if (/^##\s/.test(lines[i])) break;
        body.push(lines[i]);
    }
    const text = body.join('\n').trim();
    return text || null;
}

function main() {
    const arg = process.argv[2];
    if (!arg) {
        console.error('kullanım: node scripts/release-notes.js <sürüm>');
        return 1;
    }
    const changelogPath = path.join(__dirname, '..', 'CHANGELOG.md');
    const changelog = fs.readFileSync(changelogPath, 'utf8');
    const section = extractSection(changelog, arg);
    if (!section) {
        console.error(`CHANGELOG.md içinde "${arg}" sürüm bölümü bulunamadı`);
        return 1;
    }
    process.stdout.write(section + '\n');
    return 0;
}

if (require.main === module) process.exitCode = main();

module.exports = { extractSection };
