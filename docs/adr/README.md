# Karar Kayıtları (ADR)

Bu dizin, projedeki önemli/miras bırakan kararları kısa kayıtlarla belgeler.
Her kayıt: **Bağlam** (neden), **Karar** (ne), **Sonuçlar** (bedel/etki) içerir.
Amaç: gelecekteki bakımın "neden böyle?" sorusunu kod/commit dışında da yanıtlayabilmesi.

## Kayıtlar

| # | Başlık | Durum | Tarih |
|---|--------|-------|-------|
| [0001](0001-platform-imzalama-politikasi.md) | Platform imzalama politikası | Kabul edildi | 2026-12 |
| [0002](0002-node-surum-standarti.md) | Node sürüm standardı (22.22.2+) | Kabul edildi | 2026-12-30 |
| [0003](0003-engine-sozlesme-denetimi.md) | Bağımlılık engine-sözleşme denetimi | Kabul edildi | 2026-12-30 |
| [0004](0004-bagimlilik-override-stratejisi.md) | Bağımlılık override stratejisi ve audit tabanı | Kabul edildi | 2026-12-30 |
| [0005](0005-ota-saglik-izlemi.md) | OTA sağlık izlemi | Kabul edildi | 2026-12-30 |
| [0006](0006-appstream-metadata-reddi.md) | AppStream metadata | **Reddedildi** | 2026-12-30 |
| [0007](0007-crok-raporlama-yerel-kayit.md) | Çökme raporlama: yerel kayıt, gönderim yok | Kabul edildi | 2026-12-30 |
| [0008](0008-yerel-metin-ozetleme-motoru.md) | Yerel metin özetleme motoru: gözetimsiz graf (TextRank) | Kabul edildi | 2027-01-01 |

## Durumlar

- **Kabul edildi** — karar yürürlükte.
- **Reddedildi** — değerlendirildi ama bilinçli olarak uygulanmadı (gerekçe kayıtlı).
- **Vazgedildi / geçersiz kılındı** — eski karar; yerine yeni kayıt var (karşı-bağlantı verilir).

## Yeni kayıt nasıl eklenir

1. [SARALACAK.md](SARALACAK.md) dosyasını kopyala, bir sonraki numarayı ver: `0007-kisa-baslik.md`.
2. Bağlam/Karar/Sonuçlar bölümlerini doldur; durumu ve tarihi yaz.
3. Yukarıdaki tabloya satır ekle.
4. Karar geri alınırsa yeni bir kayıt ekle ve eskisini "geçersiz kılındı" yap (silmeyin — iz kalsın).

> Not: Bu dizin `docs:check` kapsamı dışındadır (PATH_DOCS sabit listesi); bu yüzden
> buradaki yol/sürüm referansları otomatik denetlenmez — dikkatli yazın.
