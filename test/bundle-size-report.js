// Bundle boyut trendi raporu: AppImage (varsa diğer Linux paketleri) boyutlarını
// dist JSON'una yazar; önceki raporla karşılaştırıp büyümeyi bildirir.
// Kullanım: node test/bundle-size-report.js [AppImage yolu] [çıktı JSON]
const fs = require('fs');
const path = require('path');

const APP = path.resolve(process.argv[2] || `dist/ePubViewer-${require('../package.json').version}.AppImage`);
const OUTPUT = path.resolve(process.argv[3] || 'dist/bundle.json');
const MB = 1024 * 1024;

if (!fs.existsSync(APP)) {
  console.error(`AppImage bulunamadı: ${APP} (önce npm run dist -- --linux AppImage --publish never)`);
  process.exit(1);
}
const appBytes = fs.statSync(APP).size;
// deb/rpm/pacman adları sürümlü olduğu için dizinde ara
const dir = path.dirname(APP);
const others = fs.readdirSync(dir)
  .filter((f) => /\.(deb|rpm|pacman)$/.test(f))
  .map((f) => ({ name: f, bytes: fs.statSync(path.join(dir, f)).size }));

let previous = null;
try { previous = JSON.parse(fs.readFileSync(OUTPUT, 'utf8')); } catch { /* ilk rapor */ }

const entry = {
  date: new Date().toISOString(),
  version: require('../package.json').version,
  appImage: { name: path.basename(APP), bytes: appBytes, mb: +(appBytes / MB).toFixed(2) },
  packages: others.map((p) => ({ ...p, mb: +(p.bytes / MB).toFixed(2) })),
};
if (previous?.appImage?.bytes) {
  entry.deltaMB = +((appBytes - previous.appImage.bytes) / MB).toFixed(2);
  entry.previousVersion = previous.version || null;
  entry.previousDate = previous.date || null;
}

fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
fs.writeFileSync(OUTPUT, JSON.stringify(entry, null, 2) + '\n');

console.log(`AppImage: ${entry.appImage.mb} MB (${path.basename(APP)})`);
for (const p of entry.packages) console.log(`${p.name}: ${p.mb} MB`);
if (entry.deltaMB !== undefined) {
  const sign = entry.deltaMB >= 0 ? '+' : '';
  console.log(`önceki rapora göre (${entry.previousVersion}): ${sign}${entry.deltaMB} MB`);
}
console.log(`rapor yazıldı: ${OUTPUT}`);
