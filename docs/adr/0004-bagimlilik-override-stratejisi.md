# Bağımlılık override stratejisi ve audit tabanı

- **Durum:** Kabul edildi
- **Tarih:** 2026-12-30
- **İlişkili:** package.json (`overrides`), scripts/audit-gate.js, CHANGELOG.md

## Bağlam

Build araç zinciri (electron-builder, c8, glob, minimatch, tar, node-gyp) hem
peer/compat çakışmaları hem de güvenlik bulguları üretiyordu. `npm audit fix`
körleması kurallı (curated) override'ları bozabilir; bu yüzden güncellemeler
bilinçli ve hedefli yapılmalıdır.

Aralık 2026 audit triyajında **9 moderate + 3 low** bulgu bulundu. Tümünün
**derleme araç zincirinde** olduğu, uygulamanın prod bağımlılıklarının
(electron-updater, mammoth, pdf-lib) runtime'da etkilenmediği doğrulandı.

## Karar

**Curated overrides** (package.json `overrides`), toplu `audit fix` yerine:

- `tar: ^8.2.3` — tar/node-gyp/@electron/rebuild (low) bulguları.
- `minimatch: 11.0.31` (test-exclude, glob@14.0.8, @electron/universal, `minimatch@^10`)
  — glob/minimatch/c8/electron-builder/dmg-builder (moderate) ReDoS zinciri.
- `semver` pin'leri (electron-updater, app-builder-lib) — compat için.

**Audit kapısı** (scripts/audit-gate.js) yalnızca **yüksek/kritik** bulgularda
kırmızıya düşürür; bilinen kabul listesi (ACCEPTED_HIGH: plist zinciri) vardır.

**Audit triyajı sonucu (12 → 1):** build-zinciri bulguları override'larla kapatıldı.
Kalan **1 moderate** — eslint'in `minimatch@11.0.20` ReDoS'i — kabul edildi:
yalnızca lint araç zincirinde (runtime'da değil, paketlenmez); eslint/@eslint/config-array
override'ı lock tarafında `invalid` duruma yol açtığı için uygulanamadı. Bu kabul
audit-gate.js taban notuna kalıcı olarak işlendi.

## Sonuçlar

- Build araç zinciri güvenlik kapısından geçer (0 high/critical).
- Override'lar bakım gerektirir: yeni bir bulgu/çakışma geldiğinde hedefli güncellenir,
  körlemesine `audit fix` çalıştırılmaz.
- Kalan 1 moderate bilinçli kabul (dev-only); kapıyı etkilemez.
- prod bağımlılıklar runtime'da etkilenmediği için end-user güvenliği doğrudan ilgili değildir.

**Feed sürüklenmesi (2026-12-31):** js-yaml 4.0.0–4.3.2 için çıkan YENİ yüksek advisory
(GHSA-2xrw-5p2q-h55j, DoS) audit-gate'i 4.1.171 release'ini bloke etti — kapı tasarlandığı
gibi çalıştı. Transitive `^4.1.0` aralığı 4.3.3'e izin verdiği için `npm update js-yaml`
ile çözüldü (package.json değişmedi); Dependabot transitive bump üretemedi (PR #8 kapatıldı).
glob (9.2.0–15.0.13, 3 advisory) ve minimatch 11.0.20'nin (eslint zinciri) ikinci advisory'si
moderate düzeyinde kalır; kapı yalnızca yüksek/kritikte bloklar.

**glob triyajı (2026-12-31, #2 takip işi):** test-exclude/c8 zincirini etkileyen üç glob
advisory'sinden GHSA-c2rc (backslash-ignore bypass) override 14.0.8 → **14.0.9** bump'i ile
kapandı (patch; glob@14.0.9'un minimatch `^11.0.8` bağımlılığı güvenli 11.0.31'e doğal
çözülüyor — ağaçta deduped; ölü `glob@14.0.8` anahtarı kaldırıldı). Kalan ikisi
(GHSA-ph72 → düzeltme 15.0.5'te, GHSA-w4g8 → 15.0.14'te) glob ≥15.0.14 major bump'i
istiyor: test-exclude@8.0.0 (EN GÜNCEL) glob `^13` beyan ediyor, c8@12.0.0 (en güncel)
test-exclude `^8` — upstream'de glob-15 yolu YOK; zorlamak, beyan aralığa göre iki major
sapma = coverage:check kapısı riski. Etki build-time yalnız (kapsam dosya filtreleme;
runtime/paketleme sıfır) → **bilinçli kabul**. Yeniden değerlendirme tetikleyicisi:
test-exclude/c8 `^15` beyanı veya glob 14.x backport'u. minimatch'in ikinci advisory'si
(GHSA-69rp, DFA cache) aynı kabul edilen zincirde (eslint 10.17 / config-array 0.23.7 —
yukarıdaki 2026-12-30 hedefli-override notu).

**Dependabot duruşu (2026-12-31, #7 takip işi):** Dependabot PR'ları bu repoda
**elle incelenir**; otomatik birleştirme (auto-merge) benimsenmez — eski #7 adayı
aşağıdaki kanıtla resmen rafa kalktı. Kanıt: (1) PR #8 (js-yaml 4.3.2→4.3.3):
js-yaml transitive (electron-builder zinciri) — Dependabot sürüm bump'ı üretemedi
(lock yalnız sürüm alanını tazeledi), PR'ın CI'ı aynı advisory ile düştü.
(2) minimatch PR (#1840078343) da başarısız. Duruş: build-zinciri düzeltmeleri
`npm update <pkg>` / hedefli override ile yapılır (bu ADR); Dependabot alert'leri
bildirim kaynağıdır, PR'ları körü güvenle birleştirilmez. Yanıt akışı:
docs/RELEASE.md §5 runbook ("Advisory release'i/CI'ı bloke etti").

## Değerlendirilen alternatifler

- *`npm audit fix` (tüm bulgular):* curated override'ları ve semver pin'lerini bozabilir; elendi.
- *eslint/minimatch'ı zorla 11.0.31'e çekmek:* denendi, lock `invalid` durum üretti; marjinal
  dev-only kazanç için kabul edildi (elendi). 2026-12-30'da **hedefli** override
  (`eslint` + `@eslint/config-array` → `minimatch: 11.0.31`; global değil, 3.x/5.x
  tüketicileri korunarak) yeniden denendi: npm nested minimatch'ı hedefe
  **yeniden çözümlandırmıyor** — `npm install` ve `npm update minimatch` 11.0.20'de
  ısrar edip `invalid` bayrağını sürdürüyor; tek gerçek çözüm tam `node_modules` +
  lock reinstall (tüm caret sürümleri kayar, dev-only marjinal bulgu için orantısız).
  Kabul yeniden doğrulandı.
