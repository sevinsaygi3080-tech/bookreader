# BookReader — Takip İşleri

- **Durum:** Arşivlenmiş — 4.0.14–4.1.x döneminin iş listesi; tüm kalemler tamamlandı
- **Tarih:** 2026-12-30 (konsolidasyon)
- **Detaylı kayıtlar:** [TAKIP_ISLERI-arsiv.md](TAKIP_ISLERI-arsiv.md)

Bu belge 4.0.14 hazırlığında "değer / emek" sıralamasıyla oluşturulmuş, 4.1.x
boyunca ~170 tamamlanan kalemle büyümüştü (41 KB). Konsolidasyonda özet + durum
belgesine indirgendi; detaylı kayıtlar (kalem açıklamaları, ~150 satırlık
tamamlananlar tablosu, özet sıralama) arşiv dosyasına taşındı — içerik
korunmuştur. Aktif takip artık `CHANGELOG.md` (sürüm notları) ve `docs/adr/`
(kararlar) üzerinden yürüyor; bu belge yeniden bir iş listesi değildir.

Değer ölçütü (arşiv için kayıt): (1) kullanıcıyı doğrudan etkileyen veri
kaybı/bozulma riski, (2) ürünün vaadini (çevrimdışı, güvenli, hızlı) gerçekten
tutup tutmaması, (3) sonraki işleri ucuzlatan altyapı, (4) bakım yükü.

## Açık / ertelenmiş işler

| # | İş | Durum |
| --- | --- | --- |
| 7 | `script.js` kademeli ayrıştırma — BookReaderApp içi metot gruplarının isteğe bağlı alt-modüllere bölünmesi | **Ertelendi** — davranışsal değer düşük, fırsat maliyeti yüksek; yalnızca yeni özellik eklenirken değerlendirilir. Ratchet 159 → 0 tamamlandı; script.js ~50 satıra indi (yalnızca ReadableStream polyfill'i + işaretçi yorumları), başlatma `bootstrap.js`'te |

## Tamamlananlar (özet)

Detaylı açıklamalar ve ince taneli tamamlananlar tablosu:
[TAKIP_ISLERI-arsiv.md](TAKIP_ISLERI-arsiv.md).

| # | İş | Durum / kanıt |
| --- | --- | --- |
| 1 | Belge ↔ kod gerçeği denetimi | Tamamlandı — `npm run docs:check` (CI/release ortak adımı) |
| 2 | Toplu OCR | Tamamlandı — `ocr/ocr-batch.js` + `PdfViewer.recognizePages` |
| 3 | Kitaplık ölçeklenmesi | Tamamlandı — sanallaştırılmış ızgara + sayfalı metaveri; 5000 kitapta çizim 0,49 sn |
| 4 | Geri alınabilirlik / çöp kutusu | Tamamlandı — soft delete + 30 gün + Çöp Kutusu görünümü |
| 5 | Ortak toast katmanı | Tamamlandı — `shared/notify.js` |
| 6 | Güncelleme akışı görünür | Tamamlandı — sessiz denetim + toast eylemleri |
| 8 | EPUB vurgu paritesi | Tamamlandı — `highlight=<cfi>` derin bağlantı + tıklanabilir ilerleme |
| 9 | Taranmış PDF'te vurgu → PDF'e gömme | Tamamlandı — OCR kelime konumlarından çizim |
| 10 | i18n kapsam denetimi | Tamamlandı — `docs:check` tr/en eşitliği + sabit metin baseline |
| 11 | Kitaplık geneli arama/vurgu dışa aktarma | Tamamlandı — MD/CSV + tek dosya vurgu toplama |
| 12 | Erişilebilirlik otomatik denetimi | Tamamlandı — axe smoke adımı (kitaplık + PDF + EPUB okuyucu) |
| 13 | Okuma oturumu (odak) modu | Tamamlandı (4.0.11) — F tuşu, Esc ile çıkış |
| 14 | ISBN/DOI üstveri zenginleştirme (opt-in) | Tamamlandı — Open Library / DataCite / Crossref |
| 15 | Raf / koleksiyon / akıllı liste | Tamamlandı — "Devam et" rafı + kayıtlı görünümler + kural listeleri |
| 16 | CI/yayın adımları tekilleştirme | Tamamlandı — `.github/actions/verify` composite action |
| 17 | Yedek orkestrasyonu tek modül | Tamamlandı — `shared/backup-import.js` + `assembleExport` |
| 18 | Prettier kararı | Tamamlandı — kaldırıldı (ESLint kalite kapısıdır) |
| 19 | Main süreç i18n'leştirme | Tamamlandı (4.1.146) — `app.getLocale()` + `shared/i18n.js`, 40 metin |