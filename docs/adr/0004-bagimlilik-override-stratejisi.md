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
