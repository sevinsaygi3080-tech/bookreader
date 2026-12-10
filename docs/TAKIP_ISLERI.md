# BookReader — En değerli takip işleri

Bu belge, depo durumunun (README, CHANGELOG 4.0.4, CONTRIBUTING, docs/*, `src/` taraması,
git geçmişi) incelenmesiyle çıkarılmış **yapılacak iş listesidir**. Hiçbiri başlatılmadı;
hepsi öneri. Sıra, "değer / emek" oranına göre en yüksekten aşağıya.

Değer ölçütü: (1) kullanıcıyı doğrudan etkileyen veri kaybı/bozulma riski, (2) ürünün
vaadini (çevrimdışı, güvenli, hızlı) gerçekten tutup tutmaması, (3) sonraki işleri
ucuzlatan altyapı, (4) bakım yükü.

---

## 1. Belge ↔ kod gerçeği denetimi (doküman sürüklenmesi) — **TAMAMLANDI**

**Durum:** `npm run docs:check` (`test/docs-check.js`) eklendi ve çalışıyor. Denetim şunları
koda bağlar: belgelerdeki AppImage sürüm adları (`package.json` sürümü), sabit test sayısı
iddiaları, `docs/ARCHITECTURE.md`'deki IndexedDB şema sürümü (`library.js` `DB_VERSION`),
belgede geçen dosya yolları ve `npm run X` adları. Sapma varsa `EXIT=1`.
`test/docs-check.test.js` denetimin kendisini sınar (6 test, geçici kökte kurulmuş sahte depo).

İlk koşuda bulunan 5 sapma düzeltildi: README/CONTRIBUTING `ePubViewer-4.0.0.AppImage` →
4.0.5, "375 test"/"297 test" → sabit sayı yerine `npm test`, ARCHITECTURE IndexedDB
sürüm 2 → 3 (+ `ocrText` store ve v2→v3 migration notu).

**Durum (güncelleme):** `docs:check` artık `.github/actions/verify` composite action'ı içinde
ci + release hatlarında koşuyor (aşağıda #16). README/CONTRIBUTING AppImage adı 4.0.6'ya çekildi.

---

## 1b. (özgün not) Belge ↔ kod gerçeği denetimi — **P0, ~yarım gün**

**Ne:** README/CONTRIBUTING/USER_GUIDE/ARCHITECTURE içindeki ölçülebilir iddiaları tek
komutla koda bağla. Şu an elle bulunan sapmalar:

| Belge | Belge diyor | Kod diyor |
| --- | --- | --- |
| `docs/ARCHITECTURE.md` | IndexedDB **sürüm 2** | `library.js` `DB_VERSION = 3` (+ `ocrText`) |
| `CONTRIBUTING.md` | "297 test" | README "375 test" |
| `CONTRIBUTING.md` | `npm run ocr:check-real` 770 sayfa / 139 MB | README "~146 MB" |
| `README.md` | `test/smoke-appimage.js` duman testi | `test/` listesinde dosya **yok** (silinmiş ya da taşınmış) |
| README/CONTRIBUTING | `npm run dist` → `ePubViewer-4.0.0.AppImage` | sürüm 4.0.4 |

**Neden değerli:** Bu tür sapmalar 4.0.1/4.0.2'de CI'ı iki kez kırdı (sabit sürüm yolları) ve
ARCHITECTURE şeması yanlış olduğu için yeni gelen geliştirici migration'ı yanlış varsayımla
okur — veri kaybı riski doğrudan buradan çıkar. Ayrıca `test/smoke-appimage.js`'in gerçekten
yok olması, CI'ın en değerli testini sessizce kaybetmek demektir; bu **hemen** doğrulanmalı.

**Adımlar:**
1. `test/smoke-appimage.js` var mı, yoksa git geçmişinden kurtarılmalı mı? (CI `ci.yml` bu
   dosyayı çağırıyor — yoksa CI duman adımı patlıyor demektir.)
2. Test sayısını `node --test` çıktısından okuyup README/CONTRIBUTING'i senkronlayan küçük
   bir script (`npm run docs:check`) + CI adımı; sürüm/şema sayıları için de aynı denetim.
3. ARCHITECTURE.md'deki IndexedDB şemasını v3 (`books`, `bookFiles`, `ocrText`) olarak düzelt.

---

## 2. OCR iş kuyruğu zaten var — "toplu OCR" özelliğini üstüne kurmak — **TAMAMLANDI**

**Durum:** `src/renderer/ocr/ocr-batch.js` (`runBatchOcr`, `normalizeRange`) + `PdfViewer.recognizePages`
+ `BookReaderApp.startOcrBatch` + araç çubuğunda "Kitabı OCR ile tara" ve "OCR iptal" düğmeleri.
Önbellekteki sayfalar atlanır, ilerleme `#ocr-progress`'te, iptal kitap kapanışı/dil değişimiyle de
çalışır. `test/ocr-batch.test.js` 7 test (aralık, sıra, önbellek, iptal, motor hatası, görüntüsüz sayfa).
**Kalan:** Yok — duman adımına eklendi (`startOcrBatch` tamamlanma + ilerleme + önbellek/katman
doğrulaması ve koşu sırasında iptal; `scanned-clean` fixture, smoke sonunda koşar).

---

## 2b. (özgün not) OCR iş kuyruğu zaten var — "toplu OCR" özelliğini üstüne kurmak — **P0, 1–2 gün**

**Ne:** `OcrManager` kuyruk, kitap bazlı iptal, önbellek ve eşzamanlılık 1 desteğiyle hazır
(`src/renderer/ocr/ocr-manager.js`), ama üründe **yalnızca tek sayfa** tanınıyor
(`#autoOcrForPage` + "Bu sayfayı OCR ile tanı"). `docs/OCR_DESIGN.md` §12 "toplu OCR yok"
diyor ve §8'de ön işleme (gri tonlama/eşikleme/deskew) ile 8 MB tam dil verisi
"yapılacak" olarak duruyor.

**Neden değerli:** Taranmış PDF'lerde kitap geneli arama (`SharedLibrarySearch`) ve sesli
okuma OCR metnine bağlı; tek sayfa tek sayfa gezmek 300 sayfalık bir tarama için kullanılamaz
bir akış. Motor, kuyruk ve önbellek **zaten yazılmış**; eksik olan yalnızca ilerleme/iptal
arayüzü ve sayfa döngüsü. Yatırımın karşılığı en yüksek maddelerden biri.

**Adımlar:** Araç çubuğuna "Kitabı OCR ile tara" (aralık: tümü / kalan / seçili aralık) →
`OcrManager.enqueue` döngüsü → ilerleme çubuğu + iptal → bitince `ocrText` store'a toplu yaz →
kitap geneli aramayı yeniden indeksle. Test: kuyruk sırası/iptal zaten `test/ocr.test.js`'te;
eklenecek olan akış testi (vm sandbox) ve AppImage duman adımı.

---

## 3. Kitaplık ölçeklenmesi: metaveri ayrımı — **TAMAMLANDI (sanallaştırma dahil)**

**Sanallaştırma (tamamlandı):**
- `#renderVirtualGrid`: DOM'da yalnızca görünür pencere (+2 satır pay) tutulur; üst/alt
  boşluk div'leri kaydırma uzunluğunu korur. Kaydırma/boyut değişimi rAF ile sınırlanır.
- Kart yüksekliği ilk pencerede **ölçülür** (`#measureVirtualCard`) — sabit varsayım
  kaydırma uzunluğunu bozuyordu.
- Boşluklar ızgaranın doğrudan çocuğudur (pencere kutusunun içinde kaydırma alanını
  büyütmüyorlardı).
- Kart dinleyicileri delegasyonla bağlanır; kaydırma sırasında kullanıcının konumu korunur.

**Ölçüm (sanallaştırma sonrası, AppImage):** 1000 kitap → DOM'da 30 kart, çizim **0,61 sn**,
ilk render 9,6 sn; 5000 kitap → DOM'da 30 kart, çizim **0,49 sn**, ilk render 15,7 sn
(`dist/startup-virtual5.json`, `dist/startup-virtual6.json`).

**Durum (önceki adımlar):**
- `getAllBooksPaged({ pageSize, onChunk })` eklendi: imleç + `IDBKeyRange` ile metaveri parça
  parça okunur (test: `test/test_library.js` — sıra korunuyor, parçalar akıyor, veri yüklenmiyor).
- Kitaplık kartları artık 60'lık parçalar hâlinde sırayla üretiliyor (tek dev `Promise.all` +
  tek `innerHTML` yerine).
- **Kapaklar tembel:** kart HTML'i artık data URL üretmiyor; `#observeCoverLazy` +
  `#loadCoverInto` kapak verisini yalnızca görünür kartlar için çeviriyor
  (`IntersectionObserver`, `rootMargin: 300px`; gözlemci yoksa hemen yükler).

**Ölçüm (gerçek AppImage, `LIBRARY_SIZE=N node test/startup-appimage.js`):**
0 kitap → ilk render ~11 sn; 1000 kitap → kitaplık çizimi **3,9 sn** (düzeltme öncesi 20,9 sn),
ilk render ~16 sn; 5000 kitap → çizim **29,6 sn**, ilk render ~80 sn. Düzeltmeler:
kapak base64 önbelleği + parçalı üretim (kitap başına 25,9 ms → 0,14 ms), kapakların
HTML'e gömülmemesi, `DUPLICATE_SCAN_LIMIT` (yinelenen tarama en fazla 50 hash'siz kayıt),
`#pdfLoadToken` (eski yükleme yeni kitabı ezmesin).

**Metaveri okuması (tamamlandı):** `getAllBooks()` kapak blob'unu taşımıyor; liste kaydı
`hasCover` bayrağı ile döner, kapak yalnızca görünür kart için `#getBookCoverBlob(id)` ile
istek üzerine okunur. Ölçüm: 600 kitap × 200 KB kapak (120 MB) → çizim **113 ms**,
30/30 kapak yüklü; 5000 kitap → çizim 0,71 sn.

**Arama ve sıralama (tamamlandı):** DB v4 ile `normalizeTitle` / `normalizeAuthor`
indeksleri eklendi (`libNormalizeText`: Türkçe küçük harf + aksan sadeleştirme); eski
kayıtlar upgrade'de doldurulur. Arama, sıralama ve etiket filtresi bu normalize alanları
kullanır; kayıtta alan yoksa liste okumasında bir kez hesaplanıp bellekte tutulur.

Ölçüm (3000 kitap × 200 KB kapak): Türkçe arama 8,33 sn → **1,00 sn**, etiket araması
6,61 sn → **1,10 sn**, başlık sıralaması 2,46 sn → **0,40 sn**, tekrar metin araması
**0,34 sn**.

**Kalan (P3):** sayfalı okumaya geçiş — bilinçli ertelendi: kapaksız metaveri 5000 kitapta
~1 MB ve çizim 0,5 sn altında; bunun yerine metaveri önbelleği sıcak okuma yolu eklendi
(dirty işaretli, kopya dönen). Performans bütçesi: CI startup adımı `LIBRARY_SIZE=1000`
+ bütçe kapılarıyla koşar; sanallaştırma yapısal denetimi (DOM kart sayısı ≤200)
zamandan bağımsızdır.

---

## 3b. (özgün not) Kitaplık ölçeklenmesi: metaveri ayrımı — **P1, 2–3 gün**

**Ne:** `Library.getAllBooks()` tüm `books` store'unu **tek istekte** çekiyor; kitap sayısı
binlere çıkınca kitaplık ekranı ilk çizimde tüm metaveriyi (ve kapak blob'larını) belleğe alır.
`indexedDB` indeksleri (`title`, `addedAt`) var ama arama/sıralama/filtre hâlâ bellekte.

**Neden değerli:** "Kitaplık" bir okuyucunun en sık gördüğü ekran; 500+ kitaplık bir arşivde
açılış süresi ve bellek doğrudan hissedilir. `npm run startup:profile` ve `memory:profile`
altyapısı hazır olduğu için etkisi ölçülebilir (kanıtlanabilir kazanç = kolay onay).

**Adımlar:** Kapakları ayrı store'a almak veya `coverBlob`'u yalnızca görünür kartlar için
tembel okumak (minyatür panelindeki `IntersectionObserver` deseni burada da geçerli), sayfalı
okuma (`getAll` yerine imleç + sayfa boyutu), arama/sıralamayı indeks üzerinden yapmak.

---

## 4. Yıkıcı işlemler için geri alınabilirlik (undo) ve çöp kutusu — **P1, 1–2 gün**

**Durum:** TAMAMLANDI — `trashBook`/`restoreBook`/`getTrashedBooks` (soft delete),
Çöp Kutusu görünümü, 30 gün süre dolumu otomatik kalıcı silme, Çöp Kutusunu Boşalt.
Kalıcı silme mevcut `deleteBook` yolu. Test: test_library 13b + smoke adımı.
Yan bulgu: tekil kart silmede ters onay bug'ı düzeltildi.

**Ne:** Kitap silme ve toplu silme `confirm()` + "Bu işlem geri alınamaz" diyor; silme anında
TOML kaydını, `bookFiles` verisini, vurguları, OCR metnini ve EPUB vurgularını **kalıcı**
kaldırıyor (`deleteBook`, `purgeBook`). Vurgu silme de onaydan sonra kalıcı.

**Neden değerli:** Projenin son üç sürümdeki bütün enerjisi veri güvenliğine gitmiş
(bozuk kayıt karantinası, atomik TOML, rollback). Ama kullanıcının **kendi yanlış tıklaması**
hâlâ en büyük veri kaybı kanalı ve tek koruma bir `confirm()` penceresi. "Son 30 gün çöp
kutusu" (silinen kitabı `deletedAt` ile işaretlemek, dosya baytını tutmak) mevcut
`needsFile` / "Dosya eksik" akışına küçük bir ekleme.

**Adımlar:** `deletedAt` alanı + kitaplıkta "Çöp kutusu" görünümü → kalıcı silme ayrı eylem →
vurgu/OCR temizliği yalnızca kalıcı silmede → yedek formatına geriye dönük uyumlu alan.
Alternatif (daha ucuz): silme sonrası 10 sn "Geri al" şeridi + bekleyen temizlik kuyruğu.

---

## 5. Okuma durumu göstergesi: hata ve işlem geri bildirimi birleşsin (toast katmanı) — **P1, ~1 gün**

**Durum:** TAMAMLANDI — `src/shared/notify.js` saf kuyruk + `#toasts` DOM katmanı
(`script.js` `showToast`); güncelleme akışı, EPUB vurgu hataları ve yedek
tamamlanma/hataları toast'a taşındı. Test: `test/notify.test.js` (6 test).

**Ne:** Bildirimler dağınık: `#backup-status`, `#diagnostics-status`, `#library-global-status`,
`notes-status`, `#setTtsStatus`, hata paneli (`ErrorBoundary`), `alert/confirm`. Ortak bir
erişilebilir bildirim (toast / `role="status"` + `aria-live`) katmanı yok.

**Neden değerli:** Bu proje çok sayıda sessiz başarısızlık sınıfını **bilinçli olarak**
kullanıcıya bildirmeye başladı (kota hatası, karantina, rollback). Ama mesajlar farklı
yerlerde, farklı ömürlerde ve bazıları yalnızca konsolda (`console.warn`). Tek bir bildirim
katmanı, hem bu yatırımı görünür kılar hem de sonraki her özelliğin hata yolunu tek yere
bağlar (ve `CONTRIBUTING.md`'nin "Konsol çıktısı yerine Logger" kuralıyla tutarlı olur).

**Adımlar:** `src/shared/notify.js` (saf kuyruk + öncelik + kalıcı/geçici) → DOM katmanı →
mevcut `*-status` span'lerini buraya taşımak → i18n anahtarları (`notify.*`) → jsdom testi.

---

## 6. Güncelleme akışının kullanıcıya görünür hâle gelmesi — **P1, ~1 gün**

**Durum:** TAMAMLANDI — açılışta sessiz denetim (varsayılan açık, Ayarlar'dan kapatılabilir),
`update-available`/`update-downloaded`/`update-error` olayları main→preload→renderer
toast'ı (Yükle / Şimdi yeniden başlat eylemleri). Test: test_main 8c + notify.

**Ne:** OTA altyapısı olgun (`electron-updater`, `app-update.yml`, `UPDATE_FEED_URL`,
imzalı AppImage, `install-update` IPC). Ama güncelleme **varsayılan kapalı** ve tek giriş
noktası Ayarlar'daki "Güncellemeyi kontrol et" düğmesi; indirme ilerlemesi/`update-downloaded`
akışının arayüzü ve "yeniden başlatınca uygula" bildirimi belgeli değil.

**Neden değerli:** Yayın hattına (imzalama, feed, taslak release) ciddi emek verilmiş; bu
emeğin kullanıcıya dönüşmesi için paketlenmiş uygulamada sessiz bir "yeni sürüm var" bildirimi
gerekiyor. Kapalı varsayılan güvenli, ama kullanıcıya **"denetle" seçeneği** sunulmalı
(ör. açılışta tek seferlik kontrol + Ayarlar'da "otomatik denetle" kutusu).

**Adımlar:** `update-available` / `update-downloaded` IPC olayları → toast (#5 ile birleşir)
→ "Şimdi yeniden başlat" → `test/update-channel-appimage.js` akışına UI adımı → RELEASE.md.

---

## 7. `src/renderer/script.js` (6.395 satır) için kademeli ayrıştırma — **P2, sürekli**

**Durum:** Sürüyor — kırılgan iddia ratchet'i 159 → 95'e indi; korunan son bekçiler
(şema-v2 yazımı, crash-recovery, kuyruk flush) davranış testlerine taşındı
(`test_highlights` 14, `test/crash-recovery.test.js`, `test_main` 8d).
TTS karar mantığı `shared/tts-state.js`'e taşındı (toggle planı, hata sınıflandırması,
devam kararı, düğme durumu); synth/DOM yürütmesi renderer'da kaldı. Arama durumu
`shared/search-state.js`'e, kitap açma hedef planı `shared/open-flow.js`'e ve OCR
sayfa durumu `shared/ocr-page-state.js`'e taşındı (tetikleme planı, önbellek kapısı,
kelime kontrolü); tetik/set takibi renderer'da kaldı. PDF hedef çözümü (adlandırılmış
hedefler dahil) ve outline düzleştirme `shared/pdf-destination.js`'de
(`resolveDestPage`/`flattenOutline`); EPUB bölüm çentiği yüzdesi
`shared/reading-progress.js` `epubChapterPercentOf`'ta. Ratchet bu turda 96 → 95.

**Ne:** `BookReaderApp` + `PdfViewer` + `EpubViewer` + `ErrorBoundary` tek dosyada; kapsam
ölçümünden **bilinçli olarak hariç** (`coverage:check`), UI davranışı yalnızca AppImage duman
testiyle doğrulanıyor.

**Neden değerli:** Proje "İş 8" ile kaynak-metin iddialarını davranış testlerine çevirip
ratchet koydu (167 → 159). Aynı disiplinin doğal sıradaki adımı: bu dosyadaki saf mantığı
`src/shared/*`'a taşımak (TTS durum makinesi, OCR sayfa durumu, kitap açma sırası) ve her
taşımada ratchet eşiğini düşürmek. Doğrudan kullanıcı değeri düşük, ama #2/#4/#6'nın
test edilebilirliğini belirleyen **çarpan** etkisi yüksek.

**Adımlar:** Her PR'da tek sorumluluk: örn. `#toggleTts/#speakText/#stopTts` →
`shared/tts-state.js`; `#showReader/#loadPdf/#loadEpub` sırası → `shared/open-flow.js`.
Ölçüt: `coverage:check`'in dışladığı satır sayısı azalırken eşik yükselir.

---

## 8. EPUB vurgularında PDF ile parite: bağlantı paylaşımı ve sayfa haritası — **P2, ~1 gün**

**Durum:** TAMAMLANDI — EPUB derin bağlantısı `highlight=<cfi>` ile vurguya gidip
odaklanır (flash + kaydırma); ilerleme çubuğu işaretleri tıklanabilir (PDF sayfa /
EPUB CFI); `currentDeepLink` açık konum vurguyla eşleşirse highlight ekler.
Test: deep-link vm + reading-progress (marker hedefleri, nearestMarker).

**Ne:** 4.0.x'te PDF tarafına gelen özellikler EPUB'da eksik ya da kısmi:
derin bağlantıda `&highlight=` yalnızca PDF'te odaklanıyor (`PdfViewer.focusHighlight`);
`epubviewer://...&cfi=` biçimi `SharedDeepLink.parse` içinde yok; ilerleme çubuğu işaretleri
EPUB'da `percentageFromCfi` ile çalışıyor ama vurguya **tıklayıp gitme** yok.

**Neden değerli:** "Bağlantıyı kopyala" özelliğinin yarısı EPUB kitaplarda sessizce işe
yaramaz durumda; kullanıcı bağlantıyı paylaşır, karşı taraf kitabı açar ama vurguya gitmez.
Küçük, net, ölçülebilir bir parite boşluğu; `test/deep-link.test.js` genişletilerek kapanır.

---

## 9. Taranmış PDF'lerde vurgu → PDF'e gömme dürüstlüğü — **P2, yarım gün**

**Durum:** TAMAMLANDI — taranmış sayfalarda vurgular OCR kelime konumlarından
(`buildOcrModel`/`findOcrRects`/`imageRectToPdf`) çizilir; çizilemeyen vurgu sayısı
dışa aktarma sonunda bildirilir (toast + durum satırı). Döndürülmüş sayfalarda OCR
dikdörtgenleri atlanır. Test: pdf-annotations (saf) + smoke adımı.

**Ne:** `exportAnnotatedPdf` taranmış sayfada metin katmanı yoksa yalnızca özet sayfası
üretiyor (README'de yazılı). Kullanıcı bunu ancak çıktıyı açınca fark ediyor.

**Neden değerli:** Ürünün "vurguları PDF'e göm" vaadi, en çok vurgulanan belge türünde
(taranmış kitap) kısmen çalışmıyor. Çözüm pahalı değil: OCR kelime konumları zaten
(`ocrText` → `words[].bbox`) var; vurgu metni OCR katmanında eşlenip dikdörtgen çizilebilir.
En azından dışa aktarma öncesi "bu sayfalarda vurgu çizilemeyecek, yalnızca özet eklenecek"
onayı verilmeli.

---

## 10. i18n kapsam denetimi — **P3, yarım gün**

**Durum:** TAMAMLANDI — `docs:check`'e eklendi: tr/en anahtar eşitliği + birebir değer
denetimi (marka adları hariç) ve sabit Türkçe metin baseline kapısı
(`test/i18n-baseline.json`, 163 metin; yeni sabit metin baseline'a bilinçli
eklenmeden geçemez). Sahte depo testleri: `docs-check.test.js`.

**Ne:** `library.js` şablonu i18n'e taşındı, ama `script.js` içinde hâlâ sabit Türkçe metinler
var (ör. `'OCR iptal edildi'`, `console.warn('[OCR] Sayfa tanınamadı: ...')`, çeşitli
`title=` metinleri). `i18n.js` tr/en sözlük çiftlerinin anahtar kümeleri eşit mi, test
edilmiyor.

**Neden değerli:** İngilizce arayüz seçen bir kullanıcı yarı Türkçe bir uygulama görüyor;
uluslararası kullanıcı için ilk izlenim. Test ucuz: `tr` ve `en` anahtar kümelerinin eşitliği
+ `src/` içinde sözlükte olmayan görünür metin taraması (yalnızca `src/` dosyaları, kırılgan
kaynak-metin ratchet'ine dahil edilmeden).

---

## 11. Arama ve dışa aktarmada "tüm kitaplık" kapsamı — **P3, 1 gün**

**Durum:** TAMAMLANDI — kitaplık geneli arama sonuçları MD/CSV dışa aktarımı
(`toLibraryMarkdown`/`toLibraryCsv`) ve tüm kitaplardaki vurguların tek dosyada
toplanması (`renderLibrary`: MD/CSV/JSON, EPUB sayfası CFI spine indeksinden).
Test: search-export/highlight-export saf testleri + smoke adımları.

**Ne:** Arama dışa aktarma (MD/CSV) kitap başına çalışıyor; kitaplık geneli arama sonuçları
(`#library-global-results`) dışa aktarılamıyor. Vurgu dışa aktarma da kitap başına.

**Neden değerli:** Araştırma/akademik kullanımda "tüm kitaplıktaki eşleşmeleri CSV al"
doğal bir ihtiyaç; mevcut `shared/search-export.js` ve `highlight-export.js` modülleri
zaten saf ve test edilmiş — yalnızca çağrı yeri eklemek gerekiyor.

---

## 12. Erişilebilirlik: otomatik denetim — **P3, yarım gün**

**Durum:** TAMAMLANDI — smoke'a axe-core adımı eklendi (paketli sayfada kitaplık
görünümü). Bulunan iki ihlal düzeltildi: `<main>` landmark'i ve boş-durum kontrastı.

**Ne:** WCAG 2.1 için elle yapılmış iyileştirmeler var (`prefers-reduced-motion`,
`:focus-visible`, `aria-live`, `role=tab/tabpanel`), ama **otomatik denetim yok**.
`test/epub-a11y.test.js` var; jsdom tabanlı eksen denetimi (ör. `axe-core` ile `index.html`
+ kitaplık ekranı) CI'a eklenebilir.

**Neden değerli:** Erişilebilirlik regresyonları sessizdir; tek bir `aria-live` kaybı
ekran okuyucu kullanıcısını tamamen dışlar. Otomatik denetim, elle yapılan işi korur.

---

## 13. Yeni fikir — "Okuma oturumu" modu (odak modu) — **P3, 1–2 gün**

**Ne:** Tam ekran + kenar menüsü kapalı + yalnızca ilerleme çubuğu + isteğe bağlı sayaç;
`reading-stats` altyapısı (sayfa görünürken süre biriktirme, 10 sn tick) zaten var.

**Neden değerli:** Mevcut parçalar (tam ekran, sidebar durumu kalıcı, okuma istatistikleri,
`prefers-reduced-motion`) tek bir niyet etrafında birleşince yeni bir **kullanıcı değeri**
çıkıyor; yeni altyapı gerektirmiyor. Riski düşük, görünürlüğü yüksek.

---

## 14. Yeni fikir — ISBN ile üstveri zenginleştirme (isteğe bağlı, çevrimdışı-varsayılan) — **P4, 2–3 gün**

**Durum:** TAMAMLANDI (opt-in) — açılışta EPUB/PDF tanımlayıcılarından ISBN çıkarılıp
kayda işlenir; düzenleme panelinden kullanıcı eylemiyle Open Library üstverisi
(başlık/yazar/konu/kapak) ana süreçten çekilir. Test: book-isbn (saf), test_main 8e
(OL taklidi), test_library 17 (kayıt + kapak).

**Ne:** EPUB `dc.identifier` ve PDF XMP'den ISBN/DOI çıkarımı (`libs/epub.js` metadata'da
`identifier` var); kullanıcı **açıkça isterse** Open Library/Wikidata'dan kapak+yazar+konu
çekmek. Varsayılan kapalı, `PRIVACY.md`'ye yeni bir "ağ erişimi" satırı, SSRF/kota
koruması OPDS'teki desenle.

**Neden değerli:** Kitaplıkta "kapaksız, yazarsız" kayıtlar en sık görülen kusur; ama
uygulamanın **temel vaadi çevrimdışı ve ağ isteği yok**. Bu yüzden değeri yüksek, riski de
yüksek: yalnızca opt-in ve kapatılabilir olarak, OPDS'in güvenlik desenleri yeniden
kullanılarak yapılmalı. OPDS zaten ağ erişimini main sürece taşıdığı için teknik zemin var.

---

## 15. Yeni fikir — Kitaplıklar arası "raf" / koleksiyon ve akıllı liste — **P4, 2–3 gün**

**Durum:** Kısmen tamamlandı — "devam et" rafı (son açılan, yarım kalanlar, yüzde)
eklendi; kayıtlı görünümler/akıllı listeler duruyor.

**Ne:** Etiketler (`#etiket`) ve biçim filtresi var; ama kullanıcı tanımlı **kayıtlı
görünümler** yok ("Okunmadı", "Bu ay eklenenler", "Yarım bıraktıklarım"). `reading-progress`
ve `reading-stats` alanları bunu beslemeye hazır.

**Neden değerli:** #3 (ölçeklenme) ve #11 (kapsam) ile aynı yöne bakar: kitaplık büyüdükçe
"hangi kitap" sorusu önem kazanır. Ekran değişikliği küçük, veri modeli değişikliği yok
(kayıtlı sorgular `localStorage`/TOML'da tutulabilir).

---

## 16. Teknik borç: yinelenen yayın doğrulama blokları — **P4, yarım gün**

**Durum:** TAMAMLANDI — ortak adımlar `.github/actions/verify/action.yml` composite action'ında
(bundle/varlık/lint/docs:check/test+kapsam tek kaynaktan); test listesi glob deseninde
(`test/*.test.js test/test_*.js`). Desen, listede olmayıp sessizce atlanan
`test/docs-check.test.js`'i (6 test) pakete kattı.

**Ne:** `ci.yml` ile `release.yml` içindeki "Bundle sürümünü doğrula / varlık bütünlüğü /
lint / test" adımları birebir kopya; ayrıca test dosyası listesi `package.json`'daki
`test` scriptinde **62 dosya** olarak elle sayılıyor (yeni test dosyası eklenince
çalışmıyor — bu hata daha önce bir kez yaşanmış, CHANGELOG 4.0.0).

**Neden değerli:** Elle tutulan liste, sessizce çalışmayan testler üretir; bu projenin test
kültüründe en pahalı hata türü. `node --test test/` glob'una geçmek + ortak doğrulama
adımını composite action'a almak küçük ama tekrar eden bir kazayı kapatır.

---

## Tamamlananlar

| İş | Durum |
| --- | --- |
| Vurgu silme politikası + Geri al (12 sn) | Tamamlandı (`test/highlight-delete-policy.test.js`) |
| Döndürülmüş PDF'te metin katmanı/seçim geometrisi | Tamamlandı — katmana `data-main-rotation` yazılıyor, `style.css` katmanı döndürüyor; `fitToWidth` döndürmeyi hesaba katıyor (`test/pdf-view.test.js` + duman adımı) |

## Özet sıralama

| # | İş | Değer | Emek |
| --- | --- | --- | --- |
| 1 | Belge ↔ kod gerçeği denetimi (smoke dosyası + şema + test sayısı) | P0 | 0,5 gün |
| 2 | Toplu OCR (mevcut kuyruğun üstüne) | P0 | 1–2 gün |
| 3 | Kitaplık ölçeklenmesi (sayfalı okuma, tembel kapak) | P1 | 2–3 gün |
| 4 | Silmede geri alınabilirlik / çöp kutusu | P1 | tamamlandı |
| 5 | Ortak bildirim (toast) katmanı | P1 | tamamlandı |
| 6 | Güncelleme akışının görünür hâle gelmesi | P1 | tamamlandı |
| 7 | `script.js` kademeli ayrıştırma | P2 | sürekli |
| 8 | EPUB derin bağlantı + vurguya gitme paritesi | P2 | tamamlandı |
| 9 | Taranmış PDF'te vurgu→PDF dürüstlüğü | P2 | tamamlandı |
| 10 | i18n kapsam denetimi | P3 | tamamlandı |
| 11 | Kitaplık geneli arama/vurgu dışa aktarma | P3 | tamamlandı |
| 12 | Erişilebilirlik otomatik denetimi | P3 | tamamlandı |
| 13 | Okuma oturumu (odak) modu — *yeni fikir* | P3 | 1–2 gün |
| 14 | ISBN ile isteğe bağlı üstveri — *yeni fikir* | P4 | tamamlandı (opt-in) |
| 15 | Kayıtlı akıllı listeler/raflar — *yeni fikir* | P4 | kısmen tamamlandı |
| 16 | CI/yayın adımları ve test listesi tekilleştirme | P4 | tamamlandı |
