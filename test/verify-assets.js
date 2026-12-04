// Vendored varlıkların SHA-256 bütünlüğünü assets/integrity.sha256 ile doğrular.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const manifest = path.join(ROOT, 'assets', 'integrity.sha256');
const lines = fs.readFileSync(manifest, 'utf8').split(/\r?\n/).filter(Boolean);
let failed = false;

for (const line of lines) {
    const [expected, file] = line.split(/\s+/, 2);
    const filePath = path.join(ROOT, file);
    if (!fs.existsSync(filePath)) {
        console.error(`EKSİK: ${file}`);
        failed = true;
        continue;
    }
    const actual = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
    if (actual !== expected) {
        console.error(`BÜTÜNLÜK HATASI: ${file}\n  beklenen: ${expected}\n  gerçek:   ${actual}`);
        failed = true;
    } else {
        console.log(`ok  ${file}`);
    }
}

if (failed) process.exit(1);
console.log(`\n${lines.length} varlık SHA-256 ile doğrulandı`);
