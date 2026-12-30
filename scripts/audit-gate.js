// Bağımlılık güvenlik kapısı: yeni bir yüksek/kritik bulgu CI'ı kırmızıya düşürür.
//
// Kabul edilen paketler (bilinçli, dokümante edilmiş):
//   plist@3.x zinciri — app-builder-lib 26.18.1 (en güncel electron-builder)
//   plist@3.1.0'ı pin'li; plist@5.0.1+ aynı API'yi sağlamıyor (parsePlistFile/
//   savePlistFile kaldırıldı). Yalnızca macOS paketlemede (.app / pkg / imzalama)
//   kullanılan, üçüncü taraf girdi ayrıştırmayan bir yol. tar@8 ile kapandı.
//
// Audit tabanı (Aralık 2026 triyajı): build-zinciri bulguları override'larla
// kapatıldı — minimatch 11.0.31 + tar 8.2.3, glob/minimatch/c8/electron-builder
// (moderate) ve tar/node-gyp/@electron/rebuild (low) bulgularını çözdü (12→1).
// Kalan 1 moderate eslint'in minimatch@11.0.20 ReDoS'idir: yalnızca lint araç
// zincirinde (runtime'da değil, paketlenmez); npm override denemesi lock
// tarafında uygulanamadığı için kabul edildi. Kapı yüksek/kritikte kaldığından
// bu moderate'ı engellemez.
const { spawnSync } = require('node:child_process');

const ACCEPTED_HIGH = new Set([
  'plist',
  '@electron/osx-sign',
  '@electron/universal',
  'app-builder-lib',
]);

const run = spawnSync('npm', ['audit', '--json'], { encoding: 'utf8' });
let report;
try {
  report = JSON.parse(run.stdout || '');
} catch {
  console.error('npm audit çıktısı ayrıştırılamadı:');
  console.error(run.stdout || run.stderr || '(çıktı yok)');
  process.exit(1);
}

const summary = report.metadata?.vulnerabilities || {};
const bySeverity = Object.fromEntries(
  Object.entries(report.vulnerabilities || {}).map(([name, info]) => [name, info.severity]),
);

const critical = Object.keys(bySeverity).filter((n) => bySeverity[n] === 'critical');
const unexpectedHighs = Object.keys(bySeverity)
  .filter((n) => bySeverity[n] === 'high' && !ACCEPTED_HIGH.has(n));
const acceptedHighs = Object.keys(bySeverity)
  .filter((n) => bySeverity[n] === 'high' && ACCEPTED_HIGH.has(n));

const failures = [
  ...critical.map((n) => `kritik bulgu: ${n}`),
  ...unexpectedHighs.map((n) => `yüksek bulgu (kabul listesinde yok): ${n}`),
];
for (const f of failures) {
  console.error(`::error message=${encodeURIComponent(f)}::${f}`);
}
console.log(`audit özeti: ${summary.info || 0} info, ${summary.low || 0} low, ${summary.moderate || 0} moderate, ${summary.high || 0} high, ${summary.critical || 0} critical`);
if (acceptedHighs.length) {
  console.log(`kabul edilen high (plist zinciri, bilinçli): ${acceptedHighs.join(', ')}`);
}
if (failures.length) {
  console.error(`BAĞIMLILIK GÜVENLİK KAPISI BAŞARISIZ: ${failures.join(' | ')}`);
  process.exit(1);
}
console.log('BAĞIMLILIK GÜVENLİK KAPISI GEÇTİ');
