# OTA sağlık izlemi

- **Durum:** Kabul edildi
- **Tarih:** 2026-12-30
- **İlişkili:** test/ota-health-check.js, test/ota-health-check.test.js, .github/workflows/ota-health.yml, test/verify-release-artifacts.js

## Bağlam

Otomatik güncelleme, uygulamanın temel vaadi. Ancak release anındaki doğrulama
(`verify-release-artifacts.js --remote`) yalnızca **Linux AppImage** feed'ini denetliyordu.

Somut boşluk: **v4.1.169 Windows 404** vakası. `latest.yml` feed'i `ePubViewer Setup …exe`
(boşluklu) url ilan ediyordu; electron-updater boşlukları tireye çevirdiği için
`ePubViewer-Setup-…exe` aradı, gerçek varlık ise `ePubViewer.Setup…exe` (noktalı) idi →
indirme 404. Bu, release anında fark edilmedi ve ancak sonradan manuel bulundu.

Ayrıca release **sonrası** kaymalar (varlık silinme/bozulma, feed sürüm kayması)
hiçbir periyodik mekanizmayla yakalanmıyordu.

## Karar

Hafif, periyodik bir sağlık izlemi eklenir — büyük artefakt **indirmeden**:

- `test/ota-health-check.js`: GitHub API + küçük feed dosyalarıyla çalışır. Her platform
  feed'i (latest-linux.yml, latest.yml, latest-mac.yml + beta varyantları) için denetler:
  - feed url'i gerçek bir varlıkla eşleşiyor mu (olası 404 sınıfı),
  - feed url boşluk içeriyor mu (electron-updater tireye çevirir),
  - feed size == varlık size (artefakt kayması),
  - feed version == release sürümü,
  - zorunlu varlıklar (AppImage / latest-linux.yml / SHA512SUMS).
- `.github/workflows/ota-health.yml`: **her 6 saatte** + `workflow_dispatch`; en güncel
  release'i denetler, tutarsızlıkta kırmızı.
- **Tam doğrulama** (sha512 + GPG imzası + runtime) release anında `verify-release`'de kalır.

## Sonuçlar

- Windows 404 sınıfı feed/varlık uyumsuzlukları kullanıcılardan **önce** yakalanır
  (regresyon kanıtı: v4.1.169'u başarısız, v4.1.170'i geçer diye doğrulandı).
- Tüm platform feed'leri (Linux + Windows + macOS) kapsanır.
- Ucuzdur: yalnızca küçük yml dosyaları + API; büyük artefaktlar inmez.
- Release anındaki tam doğrulama ile birlikte katmanlı koruma oluşur.

## Değerlendirilen alternatifler

- *Periyodik tam doğrulama (AppImage indirip sha512+GPG):* her 6 saatte ~130 MB indirme
  israfı; hafif tutarlılık kapısı + release anında tam doğrulama daha dengeli, böyle seçildi.
- *Sadece release anına güvenmek:* release sonrası kaymaları ve çok platformlu feed
  hatalarını kaçırıyordu (Windows 404 kanıtı); elendi.
