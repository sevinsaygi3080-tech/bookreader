# Kısa Başlık

- **Durum:** Kabul edildi | Reddedildi | Vazgedildi | Geçersiz kılındı (NNNN ile) | Kısmen ertelendi
- **Tarih:** YYYY-MM-DD
- **İlişkili:** (varsa diğer ADR #, docs/RELEASE.md, commit)

## Bağlam

Hangi problem/ihtiyaç bu kararı doğurdu? Kısıtlar, önceki durum, neden şimdi
görüşülmesi gerektiği. Okuyanın "neden böyle?" sorusuna yanıt verecek kadar bağlam.

## Karar

Ne karar verildi (tek net paragraf/madde). Seçenekler değerlendirildiyse hangisi
neden seçildi, diğerleri neden elendi.

## Sonuçlar

Kararın bedelleri, kabul edilen riskler, izlenen davranışlar ve yeni kısıtlar.
Olumlu ve olumsuz etkiler dürüstçe.

## Değerlendirilen alternatifler (opsiyonel)

Düşünülen ama seçilmeyen yollar + neden. Bir seçeneğin karşılaştırmada bulunmaması
tek bir nedene indirgenmez; her alternatif üç değerli hükümle kaydedilir:

- **elendi** — somut gerekçe var (eleme sırası: maddi engel → bilgi → kabul);
- **ertelendi** — yeniden inceleme koşulu var (aşağıdaki "Yeniden değerlendirme");
- **belirlenemiyor** — kanıt yetersiz kaldı; meşru bir sonuçtur, olumsuza çevrilmez.

"Değerlendirmediğim" ile "değerlendirip eledi" aynı haneye yazılmaz; gerekçesi
yazılmayan bir eleme, bulunmamış gerekçe sanılmasın diye ayrıca işaretlenir.

## Yeniden değerlendirme

- **Tetikleyici:** Bu kararın ne zaman yeniden açılacağı — gözlenebilir bir koşul
  (yalnız tarih değil). "Değişmedi" iddiası koşul ister: değişseydi görülecek
  olan şey de yazılır.
- **Koşulun gerçekleşme biçimi:** Tetikleyicinin gerçekleştiğine nasıl karar
  verilecek (hangi kayıt, kim denetler)? Bu öğe olmadan erteleme sınanamaz.
- **Yeniden incelede hüküm:** üç değerli — destekleniyor / desteklenmiyor /
  belirlenemiyor. "Belirlenemiyor" olumsuza çevrilemez; hangi hükmü düşürdüğü
  yazılır.

---

*Yöntem notu: üç değerli hüküm, elemelerin gerekçe kaydı ve erteleme koşullu
yapısı "Karar Alanının Dönüşümü" (V. Şahbaz, Ekim 2026) kayıt disiplininden
alınmıştır (B2, B16, E.9); bu projedeki ADR ekleri ve yeniden değerlendirme
tetikleyicileri pratikle zaten aynı yönde ilerliyordu, şablon onları adlandırır.*