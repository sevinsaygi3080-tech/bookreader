# BookReader — Taranmış PDF için OCR tasarımı

Durum: çekirdek + entegrasyon tamamlandı (`src/renderer/ocr/`, IndexedDB v3 `ocrText`,
`PdfViewer` tespit/arama/görünmez katman). OCR yalnızca seçilen tek sayfa için otomatik başlar;
toplu tarama yok. Electron içinde `app://` üzerinden worker/WASM yüklemesi gerçekten doğrulandı
(bkz. §13).

## 1. Amaç

Metin katmanı olmayan (taranmış) PDF sayfalarında:
- metin seçimi ve vurgulama,
- Türkçe arama,
- arama sonuçlarında bağlam gösterimi

sağlamak. OCR işlemi kullanıcı onayıyla başlar, çevrimdışı çalışır ve sonuçlar önbelleğe alınır.

## 2. Ölçülen seçenekler

Tesseract.js 5.1.1, Türkçe dil verisi, tek test görüntüsü (sentetik, temiz baskı, 3 satır):

| Dil verisi | Dosya boyutu (sıkıştırılmış) | Tanıma süresi | Kelime isabeti |
|---|---|---|---|
| `4.0.0` (tam) | 8,0 MB | ~384 ms | 13/16 |
| `4.0.0_best_int` (kuantize) | 2,1 MB | ~378 ms | 13/16 |

Sonuç: aynı isabet, dörtte bir boyut. **`best_int` varsayılan olarak seçildi.** Tam sürüm yalnızca gerektiğinde indirilebilir (bkz. §8).

Hata örüntüsü: `û` → `ü` ve `î` → `i`. Arapça kökenli adlar (Kûfe, Akîl) bu yüzden bozulur. Akademik metinler için bu kritik; §8'de ele alındı.

Tek görüntüyle ölçüm kesin değildir. Gerçek taranmış sayfalarla (eğik, düşük çözünürlüklü, iki sütunlu) test edilmeli.

## 3. Varlıklar ve boyut

`assets/build-assets.sh` ile `libs/ocr/` altına kopyalanır:

| Dosya | Boyut |
|---|---|
| `tesseract.min.js` | 67 KB |
| `worker.min.js` | 124 KB |
| `tesseract-core-lstm.wasm.js` | 3,9 MB |
| `tesseract-core-lstm.wasm` | 2,9 MB |
| `lang/tur.traineddata.gz` (best_int) | 2,1 MB |
| **Toplam** | **~9 MB** |

`.wasm.js` ve `.wasm` birlikte kopyalanıyor. Tarayıcı çekirdeği yükleyicisinin hangisine ihtiyaç duyduğu Electron'da doğrulanmalı. Yalnızca biri yeterliyse paket ~6 MB'a iner.

Çekirdeğin SIMD sürümü (`simd-lstm`) de mevcut. Hız için eklenebilir, ama ek ~7 MB getirir. Şimdilik kullanılmıyor.

## 4. Mimari

```
PdfViewer (renderer)
   │  sayfa render edildi
   ├─ needsOcr(textItems)? ──hayır──> normal akış
   │  evet
   ▼
OcrManager (renderer)  ── kuyruk (eşzamanlılık 1), kitap bazlı iptal
   │  önbellek var mı? (IndexedDB 'ocrText')
   ├─ evet ──> sonuç
   │  hayır
   ▼
Tesseract worker (tesseract.js, kendi Web Worker'ı)
   │  kelimeler + bbox + güven
   ▼
ocr-overlay  ──> .textLayer içine görünmez span'lar (mevcut arama/vurgu çalışır)
effectivePageText ──> arama, pdf metni yetersizse OCR metni
```

Neden renderer? Tesseract zaten bir Web Worker kullanıyor, WASM ana süreçte çalıştırılmaya gerek yok. IPC gerekmez, ana süreç değişmez. Dosya okuma mevcut `read-file` izin listesiyle yapılır.

## 5. Veri

- **Önbellek:** IndexedDB, yeni store `ocrText`, anahtar `bookId:page`, değer `{ words, text, width, height }`.
- **Şema:** DB sürümü 2 → 3. Migration yalnızca store oluşturur, mevcut veriye dokunmaz.
- **Silme:** `deleteBook` kitabın `ocrText` kayıtlarını da silmeli (mevcut `deleteBook` iki store ile çalışıyor, üçüncü store eklenmeli).

## 6. Kullanıcı akışı

1. Kitap açılır; taranmış sayfalar algılanır (`needsOcr`) ve önbellekteki OCR sonuçları
   sayfa render edilirken otomatik olarak katmana uygulanır.
2. Kullanıcı **tek bir sayfayı** seçtiğinde (kaydırma, `goToPage` veya ilk açılış) OCR yalnızca
   o sayfa için otomatik başlar; motor ilk taranmış sayfada oluşur. Belgenin tamamı için toplu
   OCR yapılmaz. Araç çubuğundaki "Bu sayfayı OCR ile tanı" düğmesi aynı sayfayı yeniden tanıtır.
3. İlerleme durumu "Sayfa x tanınıyor / tanındı" olarak gösterilir; iptal edilirse
   `cancelBook(bookId)` çağrılır ve sonuç önbelleğe yazılmaz.
4. Tanınan sayfada arama ve vurgulama çalışır; sonuç paneline "OCR" etiketi eklenebilir.
5. Başka bir sayfa için OCR istenirse aynı düğme tekrar kullanılır; önbellekteki sayfalar
   motor çağrılmadan geri yüklenir.

Kullanıcı taranmış PDF için OCR'ın doğrulukta hata yapabileceğini bilmeli (yardım metni).

## 7. Güvenlik ve CSP

Önceki yamada eklenen `app://` şemasıyla:

```
default-src 'self' app:;
script-src 'self' app: 'wasm-unsafe-eval';
worker-src 'self' app: blob:;
connect-src 'self' app:;
img-src 'self' app: blob: data:;
style-src 'self' app: 'unsafe-inline';
font-src 'self' app:;
```

- `'wasm-unsafe-eval'` yalnızca WASM derlemesi için. `'unsafe-eval'` açılmaz.
- Dil verisi ve çekirdek yalnızca `app://` üzerinden yüklenir, CDN yok. Böylece OCR çevrimdışı çalışır ve kullanıcının metni dışarı gitmez.
- `blob:` worker için gerekli; Tesseract worker'ı blob URL'si üzerinden başlatabilir. Electron'da doğrulanmalı.

Motor çağrısında gerekli yollar:

```js
const factory = BookOcr.tesseractRecognizerFactory(window.Tesseract, {
  lang: 'tur',
  langPath: 'app://bundle/libs/ocr/lang',
  workerPath: 'app://bundle/libs/ocr/worker.min.js',
  corePath: 'app://bundle/libs/ocr/tesseract-core-lstm.wasm.js',
  gzip: true,
});
```

Bu yollar Electron'da doğrulanmadı. Tesseract.js sürümüne göre `corePath` bir dosya ya da klasör bekleyebilir.

## 8. Doğruluk iyileştirmeleri

- **Türkçe karakter düzeltmesi (tamamlandı):** `ocr-correct.js`, `û/ü`, `î/i/ı`, `â/a`
  adaylarını sözlükte arar; yalnızca karşılığı olan kelimeleri değiştirir, bbox'ları korur.
  Varsayılan sözlük: `Kûfe`, `Akîl`, `Müslim`, `İmam`, `Âlim`, `Şûra`.
- **Kullanıcı sözlüğü (tamamlandı):** `window.ePubViewer.addOcrWords([...])` ile eklenen
  kelimeler `localStorage`'da saklanır ve bir sonraki OCR'da kullanılır.
- **Ön işleme:** Gri tonlama, eşikleme ve eğim düzeltme (deskew). Taranmış sayfalarda isabeti belirgin artırır, ama tanıma süresini de artırır.
- **Tam dil verisi:** Kullanıcı isterse 8 MB'lık sürüm indirilir (ayrı isteğe bağlı paket).

## 9. Lisans

- Tesseract.js: Apache-2.0
- Tesseract çekirdeği: Apache-2.0
- Türkçe dil verisi (tessdata): Apache-2.0

`NOTICE` dosyasına ve uygulama içi "Hakkında" bölümüne eklenmeli. Lisans metinleri paketlenmeli.

## 10. Bilinen sınırlar

- Düşük çözünürlüklü (<200 dpi) taramalarda isabet düşer.
- Tablolar, formüller ve dipnotlar genellikle bozulur.
- Eğik ve iki sütunlu sayfalarda kelime sırası karışabilir.
- Hız: tek sayfa saniyeler sürer. 300 sayfalık kitap dakikalar sürebilir. Tahmini süreler gerçek makinede ölçülmeli.
- Metin katmanı yalnızca kelime konumlarına dayanır. Seçim hizalaması yaklaşıktır; bu, pdf.js'in gerçek metin katmanı kadar kesin değildir.

## 11. Test planı

Otomatik (`tests/ocr.test.js`, 9 test, hepsi geçiyor):
- Geometri ve taranmış sayfa tespiti
- Kuyruk sırası, eşzamanlılık 1
- Önbellek isabeti, motor çağrısının tekrarlanmaması
- Kitap bazlı iptal ve diğer kitabın etkilenmemesi
- Motor hatasının kuyruğu durdurmaması
- Görünmez katman yerleştirmesi (jsdom)
- Gerçek tesseract.js ile Türkçe örnek görüntü tanıma

Manuel (Electron içinde, gerçek kitaplarla):
1. Metinli PDF: OCR istenmemeli, düğme görünmemeli.
2. Düz taranmış PDF (300 dpi, tek sütun): tanıma ve arama çalışmalı.
3. Düşük çözünürlüklü tarama (150 dpi): hata oranı ölçülmeli.
4. İki sütunlu akademik sayfa: kelime sırası kontrol edilmeli.
5. Eğik tarama: isabet ve süre ölçülmeli.
6. Tek sayfa OCR süresi ve bellek kullanımı; iptal sonrası önbellek temizliği.
7. Uygulamayı OCR sırasında kapatıp açma: önbellekten devam etmeli.
8. Çevrimdışı çalışma: ağ kapalıyken OCR çalışmalı.

## 12. Yapılacaklar

1. ~~IndexedDB sürüm 3 ve `ocrText` store.~~ **Tamamlandı** (`library.js`, test_library.js).
2. ~~`PdfViewer` entegrasyonu: `needsOcr`, overlay, `effectivePageText` ile arama.~~ **Tamamlandı** (`script.js`, testlerle korunuyor).
3. ~~Araç çubuğu düğmesi, ilerleme ve iptal arayüzü.~~ **Tamamlandı.**
   - Tek sayfa: `data-action="ocr-page"` (seçili sayfa).
   - **Toplu OCR:** `data-action="ocr-book"` → `BookReaderApp.startOcrBatch('missing-text')`
     → `PdfViewer.recognizePages` → `src/renderer/ocr/ocr-batch.js` (`runBatchOcr`).
     Sayfalar `OcrManager` kuyruğundan sırayla (eşzamanlılık 1) geçer, önbellekteki sayfalar
     atlanır, ilerleme `#ocr-progress` satırında `OCR: {done}/{total} sayfa` olarak görünür.
     İptal düğmesi (`data-action="ocr-cancel"`) iş sürerken görünür; kitap kapanışı ve dil
     değişimi de iptal eder. Sonuç satırı: "OCR bitti: N sayfa tanındı, M önbellekten".
     Aralıklar: `'all'`, `'remaining'`, `'missing-text'` (varsayılan: taranmış sayfalar) ve
     `{from, to}`. Davranış testleri: `test/ocr-batch.test.js` (7 test).
4. ~~`build-assets.sh` paketleme adımına bağlanması (`electron-builder` `extraResources`).~~
   **Tamamlandı** (farklı mekanizmayla): OCR varlıkları `libs/ocr/` altında `package.json`
   `build.files` içindeki `libs/**/*` ile asar'a paketleniyor, `app://bundle/libs/ocr/...`
   üzerinden yükleniyor; `assets/integrity.sha256` ile bütünlük doğrulanıyor ve CI'da
   `npm run verify:assets` çalışıyor.
5. ~~CSP ekleme (§7).~~ **Tamamlandı** (`worker-src blob:`, `'wasm-unsafe-eval'`).
6. ~~Electron'da worker ve WASM yüklemesinin doğrulanması.~~ **Doğrulandı** (bkz. §13).
7. ~~Türkçe sözlük ile düzeltme (§8).~~ **Tamamlandı** (`ocr-correct.js`, varsayılan +
   kullanıcı sözlüğü, `window.ePubViewer.addOcrWords`).
8. Gerçek taranmış PDF'lerle manuel test (§11).

## 13. Electron doğrulama sonucu (CDP)

Paketlenmiş AppImage, sanal ekran altında `--remote-debugging-port` ile açıldı ve
Chrome DevTools Protocol üzerinden renderer içinde şu kontroller yapıldı:

- Global nesneler: `Tesseract`, `BookOcr`, `BookOcrOverlay`, `bookReaderApp` yüklü.
- `app://bundle/libs/ocr/worker.min.js`, `tesseract-core-lstm.wasm.js` ve
  `lang/tur.traineddata.gz` istekleri **200** döndü (CDN'e çıkılmadı).
- Gerçek çağrı: `Tesseract.createWorker('tur', 1, {...app:// yolları...})` ve
  `worker.recognize()` başarılı; 15 kelime ve konum verisi döndü.

Örnek çıktı: `Müslim b. Akil hakkında Küfe ve ırmak üzerine ...` — yani `Akîl → Akil`
ve `Kûfe → Küfe` dönüşümü Electron içinde de tekrarlandı. Bu nedenle §8'deki son işlem
sözlüğü uygulandı; Node uçtan uca testinde aynı görüntü `Kûfe` ve `Akîl` olarak düzeltiliyor.

Bu doğrulama sentetik, temiz baskılı bir görüntüyle yapıldı; eğik/iki sütunlu/düşük
çözünürlüklü taramalar artık `test/fixtures/scanned-*.pdf` ile paketlenmiş uygulamada
otomatik olarak ölçülüyor (duman testi, §14). Bunlar gerçek kitap taraması değil, 150 dpi
A4 görüntülerden üretilmiş kontrollü fixture'lardır; yine de metin katmanı içermezler.

## 14. Taranmış PDF fixture doğrulama sonucu (CDP)

`node test/smoke-appimage.js` üç görüntü tabanlı, metin katmanı içermeyen PDF'i açar,
sayfa bazlı gerçek Tesseract.js OCR'ını çalıştırır ve `.ocr-word` öğelerinden beklenen
kelimeleri eşleştirir (eşik %85):

| Fixture | Koşul | Doğruluk |
| --- | --- | --- |
| `scanned-clean.pdf` | 150 dpi, tek sütun, temiz | %88 |
| `scanned-skew.pdf` | 150 dpi, 1.4° eğik, gürültülü, hafif bulanık | %94 |
| `scanned-two-column.pdf` | 150 dpi, iki sütun | %97 |

Beklenen metinler `test/fixtures/*.txt` dosyalarındadır. Bu ölçüm "çalışıyor" iddiasını
kontrollü veriyle destekler; gerçek kitap/arsiv taramaları için manuel listenin (§11) bazı
maddeleri (iptal sonrası yeniden açma, çevrimdışı çalışma) hâlâ insan doğrulaması bekler.
