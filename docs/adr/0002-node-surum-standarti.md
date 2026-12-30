# Node sürüm standardı (22.22.2+)

- **Durum:** Kabul edildi
- **Tarih:** 2026-12-30
- **İlişkili:** ADR 0003, package.json (`engines`, `overrides`), .nvmrc, .github/workflows/ci.yml, CONTRIBUTING.md

## Bağlam

Bir bağımlılık zinciri sürüm tuzağı yarattı: **jsdom 31.3.0 → undici 8.14.1**,
undici 8'in zstd decompression kodu `createZstdDecompress` **Node ≥ 22.19** gerektirir;
jsdom 31.3.0'ın kendi `engines.node` beyanı ise `^22.22.2 || ^24.15.0 || >=26.0.0`.

Somut kırılma: yerel geliştirme Node **20.19.2**, CI Node **22** idi. jsdom 31 merge
edildiğinde CI yeşil kaldı (Node 22 ≥ 22.19) ama **yerel Node 20'de** `undici`
yüklenirken `TypeError: Cannot read properties of undefined (reading 'bind')` verdi;
jsdom'a bağımlı testler (ask-text, update-ui) düştü. `npm` varsayılan olarak
`engine-strict=false` olduğundan bu uyumsuzluk **kurulumda yakalanmaz**, ancak
runtime'da patlar.

Kök sorun: proje beyanı (`engines.node`) ile bağımlılıkların gerçek gereksinimi
arasındaki uyumsuzluk + yerel/CI sürüm hizasızlığı.

## Karar

Proje standardı **Node 22.22.2+**:

- `package.json` → `engines.node: ">=22.22.2"` (jsdom 31'in gerçek tabanı).
- `.nvmrc` → `22` (yerel/CI tek sürüm kaynağı; `nvm use` ile hizalanır).
- CI `node-compat` matrisi: test paketi **Node 22** (bloklayıcı) + **Node 24**
  (ileri-uyumluluk kanaryası, `continue-on-error`) üzerinde koşar.
- `scripts/check-engines.js` (ADR 0003) tüm bağımlılık ağacının `engines.node`
  gereksinimini proje minimumuna karşı denetler.
- jsdom geçici olarak 29'da tutulmuştu (ignore); Node standardı yerleşince **31'e
  yeniden geçildi** ve ignore kaldırıldı.

## Sonuçlar

- Geliştiriciler Node 22.22.2+ kullanmalı (`nvm install && nvm use`). Eski Node'da
  test suite bilinçli olarak kırılır — bu bir özellik, erken uyarıdır.
- Yerel/CI sürüm hizası sağlandı; "CI'da geçiyor ama bende kırılıyor" sınıfı sorunlar kapandı.
- jsdom/undici türü sürüm tuzakları CI matrisi + engine denetimiyle build anında yakalanır.
- Bedel: Node 22.22.2 öncesi sürümler desteklenmez (end-user'ları etkilemez — Electron
  kendi Node'unu paketler; bu standart yalnızca geliştirme/CI/build ortamı içindir).

## Değerlendirilen alternatifler

- *jsdom'u 29'da tutup Node 20 uyumluluğunu korumak:* geçici çözümdü; bağımlılık
  currency'sinden vazgeçer ve sürüm tuzığı riskini büyütür. Node standardıyla birlikte 31'e geçildi.
- *Sadece CI'yı Node 22'ye sabitlemek (yereli dayamak):* yerel/CI hizasızlığı sürerdirdi; elendi.
