# Güvenlik Politikası

## Güvenlik açığını bildirme

Güvenlik açığı olduğunu düşündüğünüz bir bulguyu istismar ayrıntılarıyla herkese açık issue'da paylaşmayın. Önce bulgunun özetini, etkilenen sürümü ve dosya/satır bilgisini repo sahibine iletin; hassas ayrıntıları yalnızca güvenli bir özel kanaldan paylaşın.

## Bilinen yanlış pozitifler

Bu kayıt yalnızca aşağıda kanıtıyla belgelenen, tekrar eden tarayıcı bulguları içindir. Buradaki kararlar yeni bir bulguyu otomatik olarak güvenli saymaz; dosya içeriği veya hash değişirse yeniden değerlendirme gerekir.

| Tarayıcı bulgusu | Depodaki konum | Karar ve kanıt | Yeniden değerlendirme koşulu |
|---|---|---|---|
| Generic API Key / Exposed Secret | `libs/ocr/tesseract-core-lstm.wasm.js:14` (tarayıcı raporunda eski/üretilmiş yol olarak `src/renderer/tesseract-core-lstm.wasm.js` görünebilir) | **Yanlış pozitif.** Dosya, `assets/build-assets.sh` ile `node_modules/tesseract.js-core` paketinden kopyalanan vendored Emscripten/WebAssembly çıktısıdır. Satır 14, 3.813.047 karakter uzunluğunda binary veri satırıdır; gerçek bir API anahtarı değildir. Güncel SHA-256: `8f04aa0cc81e7bde33f80e92fa01a7a665f0b4884d098acf5de9c7104a11dfaa`; değer `assets/integrity.sha256` ile aynıdır ve CI'da `npm run verify:assets` doğrular. Kaynak paket sürümü: `tesseract.js-core 5.1.1`. | Dosya hash'i değişirse, upstream paket güncellenirse veya dosya elle düzenlenirse bu kayıt yenilenmeli ve aynı commit'te `assets/integrity.sha256` güncellenmelidir. |
| Exposed Secret | `test/test_main.js` içindeki otomatik yedek parolası | **Yanlış pozitif.** Değer gerçek bir sır değildir; test, çalışma zamanında `['cok', 'gizli', 'parola', '42'].join('-')` biçiminde kurulan sentetik parolayı sahte `safeStorage` ve geçici dizinlerle kullanır. Test, parolanın ayar dosyasına düz yazılmadığını da doğrular. | Harici bir servise ait gerçek kimlik bilgisi veya gerçek kullanıcı parolası eklenirse bu kayıt geçerli değildir; önce sır döndürülmeli/dondurulmalı, sonra gerekiyorsa depo geçmişi temizlenmelidir. |

## Kayıt güncelleme kuralı

- Yeni bir yanlış pozitif eklenirken konum, gerekçe ve doğrulanabilir kanıt (hash, kaynak paket/sürüm veya test) birlikte yazılır.
- Vendored dosyalar elle düzenlenmez; güncelleme `assets/build-assets.sh` ve `assets/integrity.sha256` ile birlikte yapılır.
- Gerçek bir sır sızıntısı bu kayıtla geçiştirilmez: önce erişim iptal/döndürme yapılır, ardından kök neden ve etkilenen sürümler ayrıca belgelenir.
