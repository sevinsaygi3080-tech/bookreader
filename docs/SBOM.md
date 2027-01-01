# SBOM (Software Bill of Materials)

Her yayında bir CycloneDX 1.5 SBOM'u bulunur: "çıktı artefakta ne var" sorusunun
makine-okunur cevabı. Güven yığınını tamamlar: GPG imzası (paket bütünlüğü),
build attestation'ı (çıplık zinciri), audit-gate (bağımlılık açıkları) ve SBOM
(envanter — tarayıcı araçlar ve distro paketçileri için girdi).

## İçerik

SBOM üç kaynağın birleşimidir (`scripts/sbom.js`, deterministik dizilim):

1. **npm üretim ağacı** — asar'a gömülen bağımlılık ağacı; package-lock.json'dan
   `@cyclonedx/cyclonedx-npm` ile üretilir (`--omit dev`: build araçları
   artefakta değil).
2. **Vendored kütüphaneler** — `libs/versions.json` envanteri: pdf.js, epub.js,
   JSZip, sanitize-html, Tesseract.js, normalize.css. purl, bileşenin türediği
   npm paketini işaret eder; vendored kopyanın farkları (ör. epub.js resmi dist,
   sanitize-html esbuild paketi) description alanında belgelenir.
3. **Electron çalışma zamanı** — lock'tan çözümlenmiş tam sürüm. Electron
   devDependency aralığında olduğundan `--omit dev` üretimi dışında kalır;
   kullanıcıya ulaşan çalıştırma kabuğu odur, bu yüzden ayrı bileşen olarak eklenir.

Kapsam dışı (bilinçli): fontlar ve OCR dil verisi (traineddata) — kod
kütüphanesi değil varlıktır; lisans/köken konumları
`assets/fonts/licenses/` + `docs/LIBS_VERSIONS.md`.

## Nereden alınır

Yayınlanan her release'te `bookreader-sbom-<tag>.json` asset'i bulunur. SBOM
workflow'u (`.github/workflows/sbom.yml`) `release: published` tetikleyicisiyle
çalışır — release.yml taslak açar, verify-release yayınlar; SBOM ancak yayından
SONRA eklenir (tag anında eklenseydi taslak sil-yeniden oluştur akışı asset'i
silerdi). `workflow_dispatch` elle yeniden üretim sağlar (yalnız artifact).

## Yerel yeniden üretim

```bash
npx --yes @cyclonedx/cyclonedx-npm@7.0.1 \
    --package-lock-only --omit dev --spec-version 1.5 \
    --output-file /tmp/npm-bom.json
node scripts/sbom.js /tmp/npm-bom.json bookreader-sbom.json
```

`@cyclonedx/cyclonedx-npm` sürümü workflow'da pinlidir (ADR 0004 curated
araç zinciri ruhu); yerel koşumda da aynı sürümü kullanın.

## Doğrulama ve tarama

CycloneDX bir OWASP standardıdır; yaygın tarayıcılar bu dosyayı doğrudan
okur (ör. `osv-scanner --sbom`, `grype sbom:`). Yapısal bekçiler:
`scripts/sbom.js` birleştirme sıranında girdiyi doğrular (CycloneDX formu,
components dizisi); `test/sbom.test.js` envanter tutarlılığını ve workflow
pin'lerini denetler (versions.json/package.json/lock kayması yakalanır).

## Neden devDependencies yok?

Artefakt (asar) yalnız üretim ağacını taşır; eslint/c8/electron-builder gibi
araçlar build zamanadır. Tam ağacın açık duruşu zaten audit-gate ile
(yayın kapısı, tam lock'a karşı `npm audit`) korunur; SBOM artefaktin içini
belgeler, build zincirini değil.