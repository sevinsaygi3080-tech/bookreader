# Yerel metin özetleme motoru: gözetimsiz graf (TextRank), eğitimli model yok

- **Durum:** Kabul edildi (eğitimli/bulut özetleme reddedildi)
- **Tarih:** 2027-01-01
- **İlişkili:** `src/shared/text-summary.js`, `src/renderer/ai-summary-controller.js`, `docs/USER_GUIDE.md` (Özet ve soru-cevap), CHANGELOG 4.1.174, `PRIVACY.md`

## Bağlam

BookReader'ın temel gizlilik sözü (`PRIVACY.md`):

> "BookReader çevrimdışı çalışır... açılış sırasında üçüncü taraf bir sunucuya istek gönderilmez."
> "Bütün bu veriler cihazınızdadır; uygulama bunları hiçbir yere göndermez."

Okuma akışına yerel bir **özet + soru-cevap** özelliği gerekliydi ("AI Özet" düğmesi —
ağ yok, API anahtarı yok). Kısıtlar: (1) tamamen yerel/offline (gizlilik sözü),
(2) bulut API anahtarı yok, (3) model indirme/paket maliyeti yok, (4) Türkçe kalite.

Önceki durum: `SharedTextSummary` frekans-ortalaması puanlaması kullanıyordu
(cümle bazlı merkezilik yok → zayıf özetler). 4.1.174 döngüsünde motor gözetimsiz
graf özetlemesine geçti; bu kayıt o yaklaşımı biçimsel olarak belgeler (yöntem:
"Karar Alanının Dönüşümü" turu, bkz. `text-summary.js` başlığı + CHANGELOG 4.1.174).

## Karar

**Yerel, gözetimsiz graf (TextRank/LexRank deseni) extractive özetleme; eğitimli model yok.**

1. **Motor:** cümle-cümle benzerlik grafiği belgenin KENDİ istatistiklerinden kurulur
   ("belgeden öğrenme"nin gradient'siz hâli); cümle merkeziliği + konum eğilimi
   (tez/ilk cümleler) + MMR yinelenme elemesi (Jaccard > 0.75 sert kapı).
2. **Eğitimli model YOK:** cihaz-içi gradient eğitimicorpus-ğırlıklı öğrenme
   kullanılmaz; hazır mikro model (Transformer vb.) paketlenmez/indirilmez.
3. **Sıfır yeni bağımlılık** (+0KB paket); SAF mantık (DOM yok, test edilebilir);
   API değişmedi (`ai-summary-controller` dokunulmadı).
4. **Türkçe:** hafif ek ayrıştırma (stem) YALNIZ eşleştirme katmanında (benzerlik,
   anahtar kelime, soru-cevap); çıktı daima yüzey biçiminde.
5. **Extractive sınır:** orijinal cümleler seçilir, yeniden ifade (abstractive)
   üretilmez.

Gerekçe: gizlilik sözü bulut/LLM özetlemeyi eler; gradient-eitimli model cihazda
eğitim sinyeti üretmez; hazır mikro model Türkçe kalite + paket maliyeti taşır. Gözetimsiz
graf yaklaşımı bu kısıtların hepsini karşılar ve frekans puanlamasından ölçülebilir
daha iyi merkezilik sağlar.

## Sonuçlar

- `PRIVACY.md` sözü bozulmaz: özet/soru-cevap tamamen yerel, hiçbir veri cihazdan çıkmaz.
- Özet kalitesi arttı (cümle merkeziliği + MMR; neredeyse aynı cümleler üç kez seçilmiyor).
- Paket maliyeti sıfır (model/bağımlılık yok; +0KB).
- Dürüst sınır: extractive — orijinal cümleler seçilir, yeniden ifade üretilmez;
  özet referans/akademik metinde en başarılı sonuç verir (USER_GUIDE'da açıkça belgeli).
- Türkçe ödünüş: ek-sonu ödünç sözcüklerde aşırı birleşme ('madde' → 'mad') kabul
  edildi (tutarlı deterministik ayrıştırma; kaçırmaktan çok yanlış birleştirme;
  mikro ölçek). Bilinçli dışlanmalar `text-summary.js` yorumunda belgelendi.

## Değerlendirilen alternatifler

- *Gradient-eitimli model (cihaz-içi eğitim / korpus-ğırlıklı öğrenme):* cihazda
  eğitim sinyeti/korpusu yok; elendi.
- *Hazır mikro model (küçük Transformer özet modeli):* Türkçe kalite belirsiz +
  paket/indirme maliyeti (model boyutu); elendi.
- *Bulut/LLM özetleme (API):* `PRIVACY.md'yi çiğner (üçüncü tarafa istek + olası
  veri gönderimi); elendi.
- *Frekans-ortalaması puanlaması (önceki yaklaşım):* cümle bazlı merkezilik yok,
  özetler zayıf; graf merkeziliğiyle değiştirildi.

## Yeniden değerlendirme

- **Tetikleyici:** Yerel çalışan (eğitimsiz), Türkçe özet kalitesinde TextRank'ı
  doğrulanabilir şekilde aşan ve paket maliyeti kabul edilebilir (ör. birkaç MB'ın
  altında, büyük indirme gerektirmeyen) bir model/sınıflayıcı çıkması.
- **Koşulun gerçekleşme biçimi:** Aday model, mevcut `SharedTextSummary` çıktısıyla
  Türkçe referans/akademik metinlerde yan yana ölçülür (kalite + paket boyutu);
  ölçüm bu ADR'e ek kayıt olarak yazılır, karar sahibi denetler.
- **Yeniden incelede hüküm:** destekleniyor / desteklenmiyor / belirlenemiyor
  (üç değerli; "belirlenemiyor" olumsuza çevrilmez — hangi hükmü düşürdüğü yazılır).