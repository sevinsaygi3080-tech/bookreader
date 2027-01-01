# Yayın ve imzalama kılavuzu

Bu belge BookReader'ın Windows/macOS imzalama ve otomatik güncelleme (OTA) kanalını
yapılandırmayı anlatır. Kod iskeleti hazırdır; gerçek sertifika ve feed üretim kararıdır.

## 1. İmzasız derleme (doğrulama amaçlı)

```bash
npm ci
npm run dist -- --linux --publish never   # AppImage
npm run dist -- --win --publish never     # Windows NSIS
npm run dist -- --mac --publish never     # macOS DMG
```

CI da aynı komutları kullanır. `--publish never` olmadan electron-builder GitHub token'ı
olmadan yayın denemesi yapabilir. macOS için `assets/icon.png` **512×512** olmalıdır.

Doğrulama:

```bash
node test/smoke-appimage.js dist/ePubViewer-4.0.0.AppImage
npm run benchmark
npm run memory:profile
npm run startup:profile
npm run update:check
```

## 2. Windows kod imzalama

Electron Builder `CSC_LINK` ve `CSC_KEY_PASSWORD` kullanır:

```bash
export CSC_LINK=/güvenli/yol/sertifika.pfx
export CSC_KEY_PASSWORD='sertifika-parolası'
npm run dist -- --win --publish never
```

`CSC_LINK` dosya yolu yerine base64 içerik de olabilir. Sertifika ve parola **depoya yazılmamalı**;
CI'da GitHub Secrets kullanın (`CSC_LINK`, `CSC_KEY_PASSWORD`).

## 3. macOS imzalama ve notarizasyon

Apple Developer ID sertifikası gerekir:

```bash
export CSC_LINK=/güvenli/yol/DeveloperIDApplication.p12
export CSC_IDENTITY_AUTO_DISCOVERY=true
# Notarizasyon için (isteğe bağlı ama dağıtım için önerilir):
export APPLE_ID='apple-id@example.com'
export APPLE_APP_SPECIFIC_PASSWORD='uygulamaya-özel-parola'
export APPLE_TEAM_ID='TEAMID'
npm run dist -- --mac --publish never
```

macOS Gatekeeper için yalnızca imza yetmez; DMG'nin notarize edilmesi gerekir. Notarizasyon
yapılmadığında kullanıcılar "geliştirici doğrulanamadı" uyarısı görür.

### CI'da etkinleştirme (GitHub Secrets → env)

Yukarıdaki `export`'lar yerel geliştirme içindir. CI'da GitHub Secrets **otomatik ortam
değişkeni değildir** — win/mac derleme adımlarındaki `env:` bloğuna açıkça eşlenmelidirler.
Secret'lar eklendiğinde derleme adımına şunlar eklenir (env adı = secret adı):

- **Windows:** `CSC_LINK` (.pfx), `CSC_KEY_PASSWORD`
- **macOS:** `CSC_LINK` (.p12), `CSC_KEY_PASSWORD` + notarization için `APPLE_ID`,
  `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` (§3); `CSC_IDENTITY_AUTO_DISCOVERY` için §3.

Secret yoksa electron-builder imzasız derler — mevcut davranış bozulmaz. Not: imza ve
notarizasyon yalnızca gerçek sertifika + Apple Developer hesabıyla doğrulanabilir; bu,
kaynak/bütçe gerektiren bir kullanıcı kararıdır (bkz. ADR 0001).

## 4. Otomatik güncelleme beslemesi

Paketlenmiş uygulamada electron-builder `resources/app-update.yml` dosyasını üretir
(owner/repo GitHub provider) — yani `UPDATE_FEED_URL` tanımlanmasa bile GitHub Release asset'lerindeki
`latest-linux.yml` üzerinden OTA çalışır. Geliştirme ortamında bu dosya yoksa kanal kapalıdır
(güvenli varsayılan).

Fork'lar ve yerel test için generic provider override kullanılabilir:

```bash
export UPDATE_FEED_URL=https://example.com/updates/
```

Bu dizin altında platform bazlı dosyalar bulunur:

- `latest-linux.yml` (Linux)
- `latest-mac.yml` (macOS)
- `latest.yml` (Windows)

Örnek `latest-linux.yml`:

```yaml
version: 4.1.0
files:
  - url: ePubViewer-4.1.0.AppImage
    sha512: <base64 sha512>
    size: 123456789
    blockMapSize: 456
    blockMapSha512: <base64 sha512>
releaseDate: '2026-12-01T00:00:00.000Z'
```

`latest-*.yml` besleme dosyalarını electron-builder değil, release iş akışı üretir
(`test/make-ota-feed.js` / `test/make-update-feed.js`) ve release varlıklarına yükler.
Buna karşılık `resources/app-update.yml` (provider bilgisi) `package.json` içindeki
`build.publish` (github) tanımı sayesinde her paketlemede üretilir — CI'daki
`--publish never` bunu engellemez (yerel `--dir` derlemesiyle doğrulandı). Token yalnızca
GitHub Secrets'ta tutulmalıdır; paketleme sırasında yayın yapılmaz. Beslemede
blockmap alanı olmadığı için istemciler diferansiyel indirmeyi kapatır ve tam
indirir; indirme sonrası sha512 kapısı ana süreçte doğrulanır (4.1.166 → 4.1.168
ve 4.1.168 → 4.1.169 canlı yükseltme provalarıyla doğrulandı).

Canlı prova, CI'daki sahte yerel besleme testinden farklı olarak gerçek GitHub
Releases beslemesini ve gerçek sürüm varlığını kullanır:

```bash
node test/ota-live-rehearsal.js <eskiAppImage> <beklenenSurum>
```

`UPDATE_FEED_URL` tanımlıysa prova reddedilir; istemci pakete gömülü
`app-update.yml` ile gider. Prova keşfi, tam indirmeyi, sha512 kapısını,
`quitAndInstall` öz-değiştirmesini, kurulan paketin besleme/SHA512SUMS kayıtlarıyla
birebir eşleşmesini ve kitaplık/ayar verisinin kurulumdan sağ çıkmasını denetler.
4.1.168 → 4.1.169 koşusunda dört katman da geçti; kurulum sonrası kendiliğinden
açılan yeni süreçte yalnızca runtime spawn kanıtı gözlendi, veri aynı `HOME` ile
CDP'li yeniden açılışta doğrulandı.

## 4b. Tag ile otomatik yayın (CI, #2)

`ci.yml` yalnızca `main` push'larında çalışır; `v*` etiketleri ayrıca CI tetiklemez.
Böylece aynı SHA'da iki CI + bir Release yerine ana CI + Release koşusu kalır; etiket
doğrulaması `release.yml` içindeki tam paketle yapılır ve macOS runner tekrarları azalır.

`v*` tag'i atılınca `.github/workflows/release.yml` çalışır:

1. Tam doğrulama: bundle sürümü, varlık bütünlüğü, lint, `npm run coverage:check`, AppImage derleme,
   duman testi (`test/smoke-appimage.js`).
2. OTA feed üretimi: `node test/make-ota-feed.js dist-release/ePubViewer-<surum>.AppImage <surum> dist-release`
   → `latest-linux.yml` + `SHA512SUMS` (`src/shared/ota-feed.js`, test: `test/ota-feed.test.js`).
3. Artefakt doğrulama (yerel): `node test/verify-release-artifacts.js <AppImage> <surum> dist-release`
   ELF/feed/SHA512SUMS eşleşmesini ve (secret varsa) gömülü GPG imzasını denetler.
4. GitHub Release: `gh release create` ile AppImage + feed dosyaları yüklenir.
5. Artefakt doğrulama (uzak): `node test/verify-release-artifacts.js --remote <tag>`
   yayınlanan varlıkları yeniden indirip aynı denetimleri yapar; sapma release iş akışını düşürür.

Release her zaman taslak açılır; Linux, Windows ve macOS varlıkları `verify-release`
işinde doğrulanınca yayınlanır. Bir iş başarısız olursa taslak kalır.

`APPIMAGE_SIGNING_KEY` secret'ı **yoksa** release otomatik olarak TASLAK (draft) açılır —
herkese açık imzasız paket yayınlanmaz. Secret **varsa** AppImage imzalanır ve release
herkese açık yayınlanır. Yerelde feed üretimi:

```bash
npm run ota:feed   # dist/ePubViewer-4.0.0.AppImage için latest-linux.yml + SHA512SUMS üretir
```

Manuel/yarım kalmış release'ı tamamlamak için tek komutluk yükleyici ( Actions kotası kullanmadan):

```bash
GH_TOKEN=... npm run release:upload -- v4.1.156 dist/*.AppImage dist/*.deb dist/latest-linux.yml dist/SHA512SUMS
```

`scripts/upload-release-assets.js` küçük dosyaları önce yükler, yarım kalan (`starter`) asset'leri
silip yeniden dener, ağ zaman aşımında üstel beklemeyle tekrar eder ve zaten yüklü dosyaları atlar
(`--replace` ile zorla değiştirilebilir).

Doğrulama: `npm run update:check` yerel bir feed ile `check-for-updates` yolunu test eder;
`UPDATE_FEED_URL` tanımlıysa yeni sürüm bilgisi döner.

## 4c. Sadece Linux: tek GPG anahtarıyla imzalı yayın (en düşük maliyet)

Windows/macOS sertifikası almadan, yalnızca Linux AppImage'ı imzalayıp herkese açık yayınlamak
için tek bir GPG anahtarı yeterlidir. macOS/Windows derlemeleri imzasız ve test amaçlı kalır;
release iş akışı zaten yalnızca Linux AppImage üretir.

**1) Anahtarı üret** (CI'da parola sorulamayacağı için **parolasız** — `--passphrase ''` şart):

```bash
gpg --batch --yes --pinentry-mode loopback --passphrase '' \
  --quick-generate-key "BookReader Release CI <release@ornek.com>" rsa3072 sign never
```

Parolalı anahtar CI'da gpgme/pinentry'de takılır; imzalama zaman aşımına uğrar.

**2) Özel anahtarı GitHub secret'ına ekle** (bana/depoya yapıştırılmaz; doğrudan secret olarak):

```bash
FPR=$(gpg --list-secret-keys --with-colons 'BookReader Release CI' | awk -F: '/^fpr/{print $10; exit}')
gpg --batch --yes --pinentry-mode loopback --passphrase '' --armor --export-secret-keys "$FPR" \
  | base64 -w0 > /tmp/appimage-signing-key.b64
# GitHub → Settings → Secrets and variables → Actions → New repository secret:
#   Name:  APPIMAGE_SIGNING_KEY
#   Value: /tmp/appimage-signing-key.b64 içeriği (tek satır base64)
# gh CLI kullanılıyorsa: gh secret set APPIMAGE_SIGNING_KEY < /tmp/appimage-signing-key.b64
```

**3) Genel anahtar depoda yayımlanır**: `docs/bookreader-release.asc` (bu dosya gizli değildir).
Parmak izi: `861B 2B43 8D1E 7F0F FB2C C046 79A9 4438 9878 7062`.

**4) Etkisi**: secret eklenir eklenmez kod değişikliği gerekmeden `v*` tag'leri imzalı AppImage
+ feed ile **herkese açık** release üretir. Secret yoksa eskisi gibi taslak açılır.
Not: electron-builder 26 (appimage-12) kendiliğinden imzalamaz; workflow anahtarı içe aktarıp
AppImage'ı AppDir'a açar ve güncel `appimagetool --sign` ile imzalı yeniden üretir. Bu yüzden
imzalama adımı duman testi ve OTA feed üretiminden **önce** çalışır (feed imzalı dosyanın
SHA-512'sini içerir).

**5) Kullanıcı doğrulaması**:

```bash
gpg --import docs/bookreader-release.asc
./ePubViewer-4.1.0.AppImage --appimage-signature   # gömülü imzayı yazdırır
# Gerçek doğrulama için AppImageKit 'validate' aracı:
# validate ePubViewer-4.1.0.AppImage
```

**Sınır**: bu adım yayını açar, **OTA'yı açmaz**. Uygulama içi güncelleme için ayrıca gerçek bir
HTTPS feed adresi (`UPDATE_FEED_URL`, örn. GitHub Pages) gerekir — bkz. bölüm 4.

**Attestation (tüm platformlar)**: release iş akışı, her platformun artefaktları için
`actions/attest-build-provenance@v4` ile build provenance kaydı üretir (sertifika gerektirmez;
depo PUBLIC olduğu için GitHub üzerinde ücretsiz). Linux'ta GPG imzalama adımından **sonra**
çalışar (imzalı AppImage'in kimliği attestation'a girer). Kullanıcı doğrulaması:
`gh attestation verify <dosya> --repo sevinsaygi3080-tech/bookreader` — bölüm USER_GUIDE'da
("Yayın bütünlüğünü doğrulama"). İmzasız Windows/macOS paketleri için "bu depo + bu CI"
güvence katmanıdır; kod imzalama (bölüm 2-3) yerini tutmaz.

## 5. Güvenlik notları

- Her yayında CycloneDX SBOM asset'i üretilir (`bookreader-sbom-<tag>.json`);
  üretim ve kapsam: `docs/SBOM.md`.
- Sertifika ve parolaları depoya, issue'lara veya log'lara yazmayın.
- İmzasız paketler yalnızca test içindir; kullanıcıya imzalı paket sunun.
- OTA feed'i HTTPS üzerinden sunun; bu belgedeki yerel HTTP feed yalnızca test amaçlıdır.
- macOS notarizasyonu ve Windows SmartScreen için imza zinciri doğrulaması yapın.

### Advisory release'i/CI'ı bloke etti: yanıt akışı (runbook)

Kanıt: 2026-12-31 js-yaml olayı — GHSA-2xrw-5p2q-h55j (yüksek, DoS) tag atıldıktan
41 sn sonra release'i bloke etti; `audit-gate` tasarlandığı gibi yakaladı. Akış:

1. **Kapıyı oku**: `BAĞIMLILIK GÜVENLİK KAPISI BAŞARISIZ: yüksek bulgu (kabul listesinde
   yok): <pkg>` → lokalde `npm audit` çalıştır; paket + GHSA + ciddiyeti tespit et.
2. **Transitive mi doğrudan mı?** `npm ls <pkg>`; transitive ise üst paketin semver
   aralığına bak (düzeltme aralığın içinde mi?).
3. **Düzeltme yolu** (tercih sırası):
   a. Üst aralık düzeltmeye izin veriyorsa → `npm update <pkg>` (yalnız lock;
      package.json değişmez — js-yaml 4.3.3 çözümünün birebir deseni).
   b. Aralık engelliyorsa → hedefli override (ADR 0004 deseni) + `npm install`.
      Kör `npm audit fix --force` YASAK (curated override'ları ve semver pin'lerini
      bozabilir — ADR 0004 "Değerlendirilen alternatifler").
   c. Dev-only ve düzeltilemiyorsa (ör. override lock'u `invalid` yapıyorsa) →
      audit-gate.js ACCEPTED listesine not + ADR 0004'e tarihli kayıt.
4. **Doğrula**: `npm audit` (bulgu düşmeli) + `node scripts/audit-gate.js` + tam kapılar
   (test/lint/docs:check/verify:assets).
5. **Yeniden tag** (release YAYINLANMADIYSA — taslak/kök): `git tag -d <tag>` +
   `git push origin :refs/tags/<tag>` + düzeltme commit'i üzerine yeni tag + push.
   Yayınlanmışsa tag silinmez; yeni patch release çıkarılır.
6. **Bozuk Dependabot PR'ı**: açıklayıcı yorumla kapat (Dependabot transitive bump
   üretemez — PR #8 kanıtı; bkz. ADR 0004 Dependabot duruşu).
7. **Kayıt**: ADR 0004'e tarihli not; kullanıcıya dönükse CHANGELOG maddesi.
