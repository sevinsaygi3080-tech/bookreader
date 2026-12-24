# BookReader — En değerli takip işleri

Bu belge 4.0.14 hazırlığında tazelenmiştir: tamamlanan işler tek paragrafa budandı,
özgün notlar (1b/2b/3b) ana maddelere tek satırla bağlandı, özet tablo gövdeyle
eşleştirildi. Sıra, "değer / emek" oranına göre en yüksekten aşağıya; açık işler
gövdede ayrıntılıdır.

Değer ölçütü: (1) kullanıcıyı doğrudan etkileyen veri kaybı/bozulma riski, (2) ürünün
vaadini (çevrimdışı, güvenli, hızlı) gerçekten tutup tutmaması, (3) sonraki işleri
ucuzlatan altyapı, (4) bakım yükü.

---

## 1. Belge ↔ kod gerçeği denetimi (doküman sürüklenmesi) — **TAMAMLANDI**

`npm run docs:check` (`test/docs-check.js`) çalışıyor: belgelerdeki AppImage sürüm adları
(`package.json`), sabit test sayısı iddiaları, ARCHITECTURE IndexedDB sürümü, belgedeki
dosya yolları ve `npm run` adları koda bağlı; sapma `EXIT=1`. Denetimin kendisi
`test/docs-check.test.js` ile sınanıyor; koşu CI/release ortak adımında (bkz. #16).

## 1b. (özgün not) — tek satır

Özgün sapma tablosu gövdeye işlendi; ayrı iş değil.

## 2. OCR iş kuyruğu üstüne toplu OCR — **TAMAMLANDI**

`src/renderer/ocr/ocr-batch.js` (`runBatchOcr`, `normalizeRange`) + `PdfViewer.recognizePages`
+ araç çubuğu düğmeleri; önbellek atlama, ilerleme, iptal ve toplu yazma çalışıyor.
Test: `test/ocr-batch.test.js` + smoke adımı.

## 2b. (özgün not) — tek satır

Özgün gerekçe gövdeye işlendi; ayrı iş değil.

## 3. Kitaplık ölçeklenmesi: metaveri ayrımı + sanallaştırma — **TAMAMLANDI**

Sanallaştırılmış ızgara (DOM'da ~30 kart), parça parça metaveri okuma, tembel kapak,
DB v4 normalize indeksleri ve sıcak metaveri önbelleği var. Ölçüm (5000 kitap):
çizim 0,49 sn, DOM'da 30 kart; Türkçe arama 3000 kitapta 8,33 sn → 1,00 sn.
**Sayfalı okuma:** toplu metaveri yolu da artık parça parça (500'lük imleç
sayfaları) okuyor; kapak blob'ları listeye taşınmıyor. Kapaksız metaveri 5000
kitapta ~1 MB olduğundan UI tarafında ek sayfalama gerekmedi; performans
bütçesi CI startup adımında kapılı.

## 3b. (özgün not) — tek satır

Özgün gerekçe gövdeye işlendi; ayrı iş değil.

## 4. Yıkıcı işlemler için geri alınabilirlik (undo) ve çöp kutusu — **TAMAMLANDI**

`trashBook`/`restoreBook`/`getTrashedBooks` (soft delete), Çöp Kutusu görünümü,
30 gün süre dolumu, Çöp Kutusunu Boşalt. Test: test_library + smoke.

## 5. Ortak bildirim (toast) katmanı — **TAMAMLANDI**

`src/shared/notify.js` saf kuyruk + `#toasts` DOM katmanı; güncelleme, vurgulama ve
yedek bildirimleri buradan geçer. Test: `test/notify.test.js`.

## 6. Güncelleme akışının görünür hâle gelmesi — **TAMAMLANDI**

Açılışta sessiz denetim (varsayılan açık, Ayarlar'dan kapatılır);
`update-available/downloaded/error` toast'ları Yükle / Şimdi yeniden başlat eylemleriyle.
Test: test_main + notify.

## 7. `src/renderer/script.js` için kademeli ayrıştırma — **P2, sınıf/yardımcı düzeyi tamamlandı (4.0.35)**

script.js ~50 satıra indi (yalnızca ReadableStream polyfill'i + işaretçi yorumları); başlatma kodu `bootstrap.js`'tedir. Kalan iş: BookReaderApp içi metot gruplarının isteğe bağlı alt-modüllere bölünmesi (davranışsal değer düşük, fırsat maliyeti yüksek — yalnızca yeni özellik eklenirken değerlendirilir).

**Durum:** Sürüyor — kırılgan iddia ratchet'i 159 → 0'a indi; toast katmanı `renderer/toast.js`'e, bağlam menüsü `renderer/context-menu.js`'e, ilerleme çizimi `renderer/progress-ui.js`'e, kenar menüsü kromu `renderer/sidebar-chrome.js`'e, güvenlik yardımcıları `renderer/security-helpers.js`'e, loglayıcı/tanılama `renderer/logger.js`'e, hata sınırı `renderer/error-boundary.js`'e, not yardımcıları `renderer/notes-helpers.js`'e, depolama sarmalayıcısı `renderer/storage.js`'e taşındı (trLower sarmalayıcısı kaldırıldı, çağrılar doğrudan SharedText.trLower'a gidiyor), EpubViewer sınıfı `renderer/epub-viewer.js`'e, PdfViewer sınıfı `renderer/pdf-viewer.js`'e, BookReaderApp sınıfı `renderer/app.js`'e, sözlük popup'ı `renderer/dictionary-popup.js`'e, genel API cephesi `renderer/public-api.js`'e, güncelleme UI bağlaması `renderer/update-ui.js`'e, odak modu `renderer/focus-mode.js`'e, okuma sekmeleri `renderer/reader-tabs.js`'e, OCR dil seçici senkronizasyonu `renderer/ocr-language-ui.js`'e, yer imi UI `renderer/bookmark-ui.js`'e, TTS denetleyicisi `renderer/tts-controller.js`'e, okuma istatistikleri denetleyicisi `renderer/reading-stats-controller.js`'e, OCR denetleyicisi `renderer/ocr-controller.js`'e, EPUB notları denetleyicisi `renderer/epub-notes.js`'e, bilgi sekmesi denetleyicisi `renderer/info-controller.js`'e, yer imi denetleyicisi `renderer/bookmark-controller.js`'e, rapor denetleyicisi `renderer/report-controller.js`'e, yedek denetleyicisi `renderer/backup-controller.js`'e, konum denetleyicisi `renderer/position-controller.js`'e, arama tercihleri denetleyicisi `renderer/search-preferences-controller.js`'e, okuyucu durumu denetleyicisi `renderer/reader-status-controller.js`'e, okuyucu girdileri denetleyicisi `renderer/reader-input-controller.js`'e taşındı (script.js başlatma + pano kısayolu kaldı); şema-v2 yazımı,
crash-recovery ve kuyruk flush davranış testlerine taşındı (`test_highlights`,
`test/crash-recovery.test.js`, `test_main`). Saf mantık taşımaları: TTS durumu
(`shared/tts-state.js`), arama durumu (`shared/search-state.js`), kitap açma hedef
planı (`shared/open-flow.js`), OCR sayfa durumu (`shared/ocr-page-state.js`), PDF
hedef çözümü + outline düzleştirme (`shared/pdf-destination.js`), EPUB bölüm çentiği
yüzdesi (`shared/reading-progress.js` `epubChapterPercentOf`); tetik/DOM yürütmesi
renderer'da kaldı. Her taşımada ratchet eşiği aynı commit'te düşürülür.

**Ne:** `BookReaderApp` + `PdfViewer` + `EpubViewer` + `ErrorBoundary` tek dosyada;
kapsam ölçümünden bilinçli hariç (`coverage:check`), UI davranışı AppImage duman
testiyle doğrulanıyor. Doğrudan kullanıcı değeri düşük, ama sonraki işlerin test
edilebilirliğini belirleyen çarpan etkisi yüksek. Ölçüt: dışlanan satır azalırken
eşik yükselir; her adım tek sorumluluk.

## 8. EPUB vurgularında PDF ile parite — **TAMAMLANDI**

EPUB derin bağlantısı `highlight=<cfi>` ile vurguya gider/odaklanır; ilerleme
işaretleri tıklanabilir (PDF sayfa / EPUB CFI). Test: deep-link vm + reading-progress.

## 9. Taranmış PDF'lerde vurgu → PDF'e gömme — **TAMAMLANDI**

Vurgular OCR kelime konumlarından çizilir; çizilemeyen sayısı dışa aktarma sonunda
bildirilir. Test: pdf-annotations + smoke.

## 10. i18n kapsam denetimi — **TAMAMLANDI**

`docs:check` tr/en anahtar eşitliği + birebir değer denetimi ve sabit Türkçe metin
baseline kapısını (`test/i18n-baseline.json`) uygular; yeni sabit metin bilinçli
baseline güncellemesi olmadan geçemez.

## 11. Arama ve dışa aktarmada "tüm kitaplık" kapsamı — **TAMAMLANDI**

Kitaplık geneli arama sonuçları MD/CSV dışa aktarımı ve tüm kitaplardaki vurguların
tek dosyada toplanması var. Test: search-export/highlight-export + smoke.

## 12. Erişilebilirlik: otomatik denetim — **TAMAMLANDI**

Smoke'ta axe-core adımı (paketli sayfada kitaplık görünümü); bulunan ihlaller
(`<main>` landmark'i, boş-durum kontrastı) düzeltildi.

## 13. "Okuma oturumu" modu (odak modu) — **TAMAMLANDI (4.0.11)**

Üst bardaki odak düğmesi veya **F** tuşu kenar menüsü ve barları gizler (ilerleme
çubuğu ve çıkış düğmesi kalır); **Esc** kapatır, kitaplık dönüşünde mod kapanır.
Oturumluk durum; okuma istatistikleri çalışmaya devam eder.

## 14. ISBN/DOI ile üstveri zenginleştirme (opt-in) — **TAMAMLANDI**

Açılışta tanımlayıcılardan ISBN/DOI çıkarılır; düzenleme panelindeki DOI/ISBN
alanıyla kullanıcı eylemiyle Open Library (ISBN) veya DataCite/Crossref (DOI)
üstverisi (başlık/yazar/konu/kapak) çekilir — 4.0.14'te yalnızca boş
alanları dolduracak şekilde korundu (bkz. CHANGELOG). Başlıktaki toplu çalıştırma
düğmesi adayları sırayla tamamlar (dolu alan ezilmez). Test: book-isbn, test_main,
test_library.

## 15. "Raf" / koleksiyon ve akıllı liste — **TAMAMLANDI**

"Devam et" rafı (son açılan, yarım kalanlar, yüzde), kayıtlı görünümler
(4.0.14: adıyla kaydedilen arama/biçim/sıralama, `shared/library-views.js`) ve
kural tabanlı akıllı listeler ("Okunmadı", "Bu ay eklenenler") var; kurallar
oturumluk çiplerle açılır, kayıtlı görünümlerden bağımsızdır. Test:
library-views `matchesRule` + features.

## 16. Teknik borç: yinelenen yayın doğrulama blokları — **TAMAMLANDI**

Ortak adımlar `.github/actions/verify` composite action'ında; test listesi glob
deseninde (`test/*.test.js test/test_*.js`), elle sayılan dosya listesi yok.

## 17. Yedek orkestrasyonunun tek modülde toplanması — **TAMAMLANDI**

Geri yükleme yürütmesi zaten `shared/backup-import.js` orkestratöründeydi (fazlı
yazım, anlık görüntü + rollback; enjekte edilen api/lib/storage). Dışa aktarma
toplama kuralları da `shared/backup.js` `assembleExport` saf planına taşındı
(ayrıştırma yedekleri, yer imi/istatistik dahil etme kuralları); renderer yalnızca
ham okuma + şifreleme + kaydetme yürütür. Test: backup, backup-import, features.


## 19. Main süreç i18n'leştirme (menü/diyalog/filtreler) — **TAMAMLANDI (4.1.146)**

`app.getLocale()` + paylaşımlı `shared/i18n.js` ile IPC gerektirmeden çözüldü:
40 kullanıcıya görünür main süreç metni (menü, dosya diyalogları/filtreleri,
pencere başlıkları, hata mesajları, hata raporu gövdesi) `main.*` anahtarlarına
taşındı ve `mt()` yardımcısıyla yerel dile göre üretiliyor. Yalnızca `[Main]`
iç günlükleri ve `BOOKREADER_ISSUE_URL` ortam uyarısı Türkçe sabit olarak kaldı
(bilinçli baseline kapsamı). Test: test_main, unit, features + docs:check.

## 18. Prettier kararı — **TAMAMLANDI (karar: kaldırıldı)**

Seçenek (c) uygulandı: prettier bağımlılığı, `format` scripti ve `.prettierrc.json`
kaldırıldı. Gerekçe: kök `prettier --check`'te 136 dosya uyarıyordu ve mevcut
config fiili ev stiliyle (4 boşluk, 120 sütun, tek tırnak) ayrıntılarda uyuşmuyordu;
toplu format (a) blame/diff gürültüsü üretir, değişen-dosyaya format (b) dokunulan
dosyada ilgisiz bölge churn'ü yaratırdı. Biçim kapısı yok; ESLint kalite kapısıdır.

---

## Tamamlananlar

| İş | Durum |
| --- | --- |
| Vurgu silme politikası + Geri al (12 sn) | Tamamlandı (`test/highlight-delete-policy.test.js`) |
| Döndürülmüş PDF'te metin katmanı/seçim geometrisi | Tamamlandı — katmana `data-main-rotation` yazılıyor, `style.css` katmanı döndürüyor; `fitToWidth` döndürmeyi hesaba katıyor (`test/pdf-view.test.js` + duman adımı) |
| Döndürmede "sığdır" kipi yeniden uygulanması + sol kırpma | Tamamlandı — W/F kipinde döndürme sonrası otomatik yeniden sığdırma (`#fitMode`); sayfa kapsayıcıları `justify-content: safe center` ile taşmada sol kenar kırpılmıyor; smoke'a `rot-fit` adımı eklendi |
| Toast kapsayıcısının araç çubuğu tıklamalarını emmesi | Tamamlandı — `#toasts` `pointer-events: none` (yalnızca `.toast` kartı tıklanabilir) ve `bottom: 64px` ile alt barda üst üste binmiyor; gerçek fare tıklaması (CDP) ile doğrulandı, smoke'a hit-test adımı eklendi |
| Kitaplık klavye gezinmesi | Tamamlandı — kartlar roving tabindex ile odaklanabilir; ok tuşları/Home/End ızgarada gezdirir, Enter/Boşluk açar; saf indeks hesabı `shared/library-nav.js` + birim testleri; akış smoke adımında |
| Soğuk açılışta doğrudan dosya açma | Tamamlandı — `loadBookFromBuffer` artık `#showReader()` çağırıyor (önceden taze uygulamada sürükle-bırak/CLI ile açılan PDF görünmez, EPUB hiç çizilmezdi); smoke'a soğuk-açılış adımı eklendi |
| EPUB aramasında bölüm vurgularının gezinmede kaybolması | Tamamlandı — sonuç tıklama/gezinme sonrası `display()` bitince `#addSearchHighlights()` yeniden çağrılıyor; smoke'a 3 bölümlü EPUB ile regresyon adımı eklendi |
| İstatistikler sekmesine depolama özeti | Tamamlandı — toplam/biçim kırılımı/en büyükler `shared/storage-stats.js` saf özeti üzerinden; `loadBookFromBuffer` artık `fileSize` saklıyor; smoke adımı eklendi |
| Coverage kapısı sıkılaştırma | Tamamlandı (4.0.36) — eşikler satır/ifadede %90, dalda %75, fonksiyonda %75 (güncel ölçüm %96/%96/%83/%82) |
| Günlük okuma hedefi | Tamamlandı — Ayarlar'da hedef çipleri + İstatistikler'de ilerleme satırı (`SharedReadingStats.goalProgress`); smoke adımı eklendi |
| Haftalık okuma hedefi satırı | Tamamlandı — `summarize` `weekSeconds` (son 7 gün) döndürür; İstatistikler'de haftalık ilerleme satırı; smoke adımı genişletildi |
| Hedef aşımı bildirimi | Tamamlandı — günlük hedef aşıldığında günde bir kez toast (`goal-toast-<tarih>` bayrağı); smoke adımı eklendi |
| Haftalık hedef aşımı bildirimi | Tamamlandı — haftalık hedef aşıldığında haftada bir kez toast (`goal-week-toast-<pazartesi>`, `weekKey`); smoke adımı genişletildi |
| Okuma serisi kilometre taşı bildirimi | Tamamlandı — 7/30 günlük seride bir kez toast (`streak-toast-<gün>-<başlangıç>`); smoke adımı eklendi |
| Gerçek giriş olayları test yardımcısı | Tamamlandı — `test/real-input.js` (CDP tık/sürükle/tuş + overlay denetimi + durum beklemesi) ve ağsız birim testleri; kalıcı-toast döndürme adımı gerçek fareyle çalışıyor |
| CI tetikleyici tekilleştirme | Tamamlandı — `ci.yml` yalnızca `main` push'larında; etiket doğrulaması `release.yml` ile, aynı SHA'da yinelenen koşular azaltıldı |
| Vurgu silme + geri alma zamanlaması | Tamamlandı — silme sonrası doğrulanan düğme ek bekleme/API yedeği olmadan gerçek CDP fare olayıyla hemen tıklanıyor; 12 sn penceresinin test içinde tüketilmesi ve kitap değişiminin bekleyen kaydı temizlemesi (hazırlık `awaitPromise=true`) önlendi |
| Sözlük araması uygulama içi pencerede | Tamamlandı — `open-dictionary-window` IPC ile tek örnekli sözlük penceresi (http/https kısıtı, `isAllowedDictionaryUrl`); smoke adımı eklendi |
| Aylık okuma hedefi | Tamamlandı — aylık ilerleme satırı (`monthSeconds`) + ayda bir aşım bildirimi (`goal-month-toast-`); smoke adımı genişletildi |
| Yer imi konum senkronu | Tamamlandı — `#queuePositionSave` bellek konumunu da anında günceller (bayat konumla yanlış yer imi silme düzeltildi); smoke'a yer imi adımı eklendi |
| Toplu seçim kalıcılığı | Tamamlandı — seçim `#selectedIds` kümesinde (sanallaştırma/yeni çizimde korunur), Tümünü Seç/Temizle düğmeleri, silinen kimlikler budanır; smoke adımı eklendi |
| Toplu etiketleme | Tamamlandı — seçili kitaplara tek seferde etiket ekleme (`addTagsToBooks`, birleşim + eleme) ve toplu kaldırma (`removeTagsFromBooks`); smoke adımı eklendi |
| rAF bekçisi zamanlayıcı kaydı temizliği | Tamamlandı — kare tamamlanınca yedek zamanlayıcı iptal ediliyor ve zamanlayıcı eşlemesinden düşüyor; iptal/eşzamanlı ateşleme yolları `test/raf-watchdog.test.js` ile doğrulandı |
| OPDS modalı odak tuzağı | Tamamlandı — `Tab`/`Shift+Tab` görünür öğeler arasında sarıyor, gizli bölüm listeye girmiyor, kapanış odağı açana dönüyor; birim + gerçek tuş duman adımıyla doğrulandı |
| Sözlük penceresi adres izin listesi | Tamamlandı — yalnızca https + `sozluk.gov.tr`/`wiktionary.org` kökleri (alt alanlar dahil), kimlik bilgisi/sahte kök reddi; kural `SharedDictionary.isAllowedDictionaryUrl` tek kaynağında, gezinme ve açılışta uygulanıyor |
| Release hazırlama otomasyonu | Tamamlandı — `npm run bump -- <x.y.z>` tek adımda sürümü ve AppImage adlarını güncelliyor; hata durumunda yazma yok, geçici kök birim testleriyle doğrulandı |
| Odak-modu eylem menüsü | Tamamlandı — çıkış yanında yer imi (durumu senkron) + kitaplığa dönüş düğmeleri, özgün düğmelere vekâlet; gerçek fare/tuş duman adımıyla doğrulandı |
| EPUB tam occurrence vurguları | Tamamlandı — `findAllHighlightRanges`/`highlightAllOccurrences` tek geçişte üst sınırsız tüm tekrarları topluyor; önceden vurgulu aralıklar atlanıyor, 50 sınırı kaldırıldı |
| TTS yaşam döngüsü (kitaplığa dönüş) | Tamamlandı — `#showLibrary` sessizce `#stopTts` çağırıyor; denetimler görünmezken konuşma sürmüyor, duman adımında cancel sayacıyla doğrulandı |
| Doğrudan açılışta okuma istatistiği oturumu | Tamamlandı — `loadBookFromBuffer` yeni kitapta da `#startReadingStats` çağırıyor; önceden yalnız kitaplık tıklamasıyla açılan kitaplarda süre/hedef takibi çalışıyordu |
| Karma PDF geometrisi (sığdır) | Tamamlandı — `fitToWidth`/`fitToPage` ilk sayfa yerine aktif sayfayı ölçüyor; dikey/yatay karışık fixture ile duman adımında doğrulandı |
| Büyük kitaplık ölçek testi | Tamamlandı — 600 kayıtla sanallaştırma penceresi ve sona kaydırma duman adımında doğrulandı; DOM kartı sayısı sınırlı kalıyor |
| Anahtarlı i18n (EPUB arama boş durumu) | Tamamlandı — `search.noResults` anahtarı tr/en eklendi, EPUB boş durumu anahtardan besleniyor; sabit metin tabanı değişmedi (yedek korunuyor) |
| Async yarışlar (ardışık EPUB/PDF yükleme) | Tamamlandı — EpubViewer ve uygulama EPUB belirteçleri eski yükleme geri çağrılarını yoksayıyor; PDF yüklemesinde belge sonrası belirteç denetimi eklendi; ardışık EPUB duman adımıyla doğrulandı |
| OPDS feed yükleme yarışı | Tamamlandı — `feedLoadToken` geç gelen eski feed yanıtını yoksayıyor, katalog listesine dönüş bekleyen yanıtı geçersiz kılıyor; ertelenmiş yanıtla birim testiyle doğrulandı |
| TTS senkron vurgu kapsamı + İ kayması | Tamamlandı — `tts-sync` DOM yolu jsdom testleriyle kapsanıyor; `İ` genişlemesinin indeks eşlemesini kaydırdığı bulundu ve düzeltildi |
| OCR sözlük düzeltmesi kapsamı | Tamamlandı — karışık harf yedeği ve kullanıcı sözlüğü yükleme/ekleme/kalıcılık yolları birim testleriyle kapsanıyor |
| Release imzalama runtime indirmesi | Tamamlandı — appimagetool runtime'ı `curl -L` + `--runtime-file` ile alınıyor (302 takılması giderildi, v4.0.69 release hatası) |
| OTA feed CLI kapsamı | Tamamlandı — `make-ota-feed.js` release yolundaki gibi süreç olarak sınanıyor (başarı çıktısı + hata çıkışı) |
| library.toml kurtarma kapsamı | Tamamlandı — bozuk yedek, kopyalama hatası ve bozuk-ana kopyası yolları `test/recovery.test.js` ile kapsanıyor |
| Arama kaydırma kenar durumları | Tamamlandı — bağlam/katman/eşleşme yokluğu ve occurrence kenetlenmesi birim testleriyle kapsanıyor |
| Sürüm yükseltme CLI kapsamı | Tamamlandı — `bump-version.js` süreç olarak (başarı + hata çıkışları) geçici kökle sınanıyor; `BUMP_VERSION_ROOT` kök geçersiz kılma |
| Yedek geri yükleme kapsamı | Tamamlandı — dosyalı sağlıklı yol, anlık görüntü hatası ve rollback hata etiketleri birim testleriyle kapsanıyor |
| LRU önbellek kapsamı | Tamamlandı — üzerine yazma muhasebesi/tazeleme, silme ve oversize kayıt atma testleriyle kapsanıyor |
| Vurgulu PDF özet sarmalama kapsamı | Tamamlandı — sayfa genişliğinden uzun tek kelimenin karakter bazlı bölünmesi birim testiyle kapsanıyor |
| EPUB vurgu hata yolları kapsamı | Tamamlandı — okuma hatası, yazılamayan karantina ve listeleyemeyen depoda purge davranışları testleriyle kapsanıyor |
| Vurgu deposu hata yolları kapsamı | Tamamlandı — okuma hatası, karantina listeleme hatası, salvage dengesizlikleri ve kısmi purge sayımı testleriyle kapsanıyor |
| Vurgu çöpü hata yolları kapsamı | Tamamlandı — yazma/okuma/silme hataları ve eski depo biçimi testleriyle kapsanıyor |
| OPDS adres doğrulama kenar durumları | Tamamlandı — bozuk IPv4 parçası reddi ve çözülemeyen IPv4-mapped adres engeli testleriyle kapsanıyor |
| Yedek şifreleme/base64 kenar durumları | Tamamlandı — yanlış zarf biçimi reddi ve btoa-suz ortamda Buffer yedeği testleriyle kapsanıyor |
| Vurgu geri yükleme kenar durumları | Tamamlandı — aynı aralığa çözülen ikinci grubun span birleşmesi ve katman dışı sınır -1 davranışı testleriyle kapsanıyor |
| OCR iptal işareti sıfırlama kapsamı | Tamamlandı — `resetBook` sonrası kitabın yeniden iş kabul etmesi testiyle kapsanıyor |
| Toplu OCR hata yolları kapsamı | Tamamlandı — önbellek/görüntü hataları, kuyruk iptalinde cancelled bitiş ve onPageDone hata yutması testleriyle kapsanıyor |
| Şifreli PDF reddi kapsamı | Tamamlandı — sahte /Encrypt trailer'lı fixture ile vurgulu dışa aktarım reddi testiyle kapsanıyor |
| Arama endeksi yönetici/IDB kapsamı | Tamamlandı — yazma hatası yutma, sayfa sınırı, boş metin önbelleği ve fake-indexeddb deposu testleriyle kapsanıyor |
| Küçük modül kenar durumları kapsamı | Tamamlandı — ses seçimi yedeği, Intl dil yedeği, arama debug günlükleri, boş vurgu kaydı ve rollback vurgu geri yazımı testleriyle kapsanıyor |
| Son kenar durumları kapsamı | Tamamlandı — OCR iğnesi modelden uzunsa null, stil/sarma hata yolları testleriyle kapsanıyor |
| Sözlük penceresi ana süreç kapsamı | Tamamlandı — izin listesi reddi, tek örnek yaşamı, popup/gezinme reddi sahte Electron testiyle kapsanıyor |
| Atomik TOML yazımı hata yolları | Tamamlandı — yedek/rename/kopya hata yolları ve bozuk arama ayarı varsayılanı ana süreç testinde kapsanıyor |
| Pencere durumu ana süreç kapsamı | Tamamlandı — durum kaydetme/yeniden kurma, bozuk dosyada varsayılan ve dış bağlantı koruması sahte Electron testiyle kapsanıyor |
| Pencere durumu gecikme/hata yolları | Tamamlandı — debounce kayıt, yazma hatası yutma ve günlük budama hatası ana süreç testinde kapsanıyor |
| Uygulama menüsü ana süreç kapsamı | Tamamlandı — menü eylemleri ve kitap açma diyaloğu/IPC varyantları sahte Electron testiyle kapsanıyor |
| app:// protokol koruması kapsamı | Tamamlandı — kodlanmış kök aşımı 403'ü, kök içi fetch ve window-all-closed çıkışı ana süreç testinde kapsanıyor |
| Küçük IPC ana süreç kapsamı | Tamamlandı — OPDS ikili/yönlendirme, ISBN hata, pano, tam ekran ve yazdırma IPC'leri ana süreç testinde kapsanıyor |
| Kapanış/ikinci örnek ana süreç kapsamı | Tamamlandı — before-quit hata yolu, web-contents koruması ve derin bağlantı/dosya iletimi ana süreç testinde kapsanıyor |
| Diyaloglu kaydetme IPC kapsamı | Tamamlandı — yedek/dışa aktarma diyalog yolları, filtre adları ve arama günlüğü hata dönüşleri ana süreç testinde kapsanıyor |
| Vurgulu PDF/güncelleme hata yolları | Tamamlandı — veri/diyalog hataları, güncelleme denetim hataları, bozuk TOML koruması ve dizin yeniden kurma ana süreç testinde kapsanıyor |
| Son ana süreç kenar durumları | Tamamlandı — darwin odak dalı, diyalog hata dönüşleri ve metadata okuma/silme uçları ana süreç testinde kapsanıyor |
| Açılış dalları + ölü kod | Tamamlandı — kullanılmayan `flushDeepLinksOnReady` kaldırıldı; izin denetimi ve ikinci bağlam açılış dalları (kilit yok/defaultApp/argv) ana süreç testinde kapsanıyor |
| Ratchet 94 → 90 (büyük PDF arama) | Tamamlandı — iç detay iddiaları `search-progress` + yeni `pdf-toolbar-search` davranış testlerine taşındı; `features` kırılgan tavanı aynı commit'te düşürüldü |
| Ratchet 90 → 88 (OCR eylemi) | Tamamlandı — `ocr-page` eylemi davranışsal testle kapsanıyor; iç izleme/eylem kaynak iddiaları kaldırıldı, tavan düşürüldü |
| Ratchet 88 → 84 (arama gezinmesi) | Tamamlandı — next/prev/clearSearch davranış testine taşındı (pdf-toolbar-search); kırılgan tavan düşürüldü |
| Ratchet 84 → 81 (tam ekran/Esc/sürükle-bırak) | Tamamlandı — bootstrap tam ekran düğmesi ve Esc temizliği davranış testlerine taşındı; kırılgan tavan düşürüldü |
| Ratchet 81 → 78 (zoom/pencere durumu) | Tamamlandı — zoom kalıcılığı ve pencere durumu IPC/debounce iddiaları duman + ana süreç davranış testlerine taşındı; tavan düşürüldü |
| Ratchet 78 → 74 (minyatür/döndürme) | Tamamlandı — minyatür paneli ve döndürme saklama iddiaları duman davranışına taşındı; tavan düşürüldü |
| Ratchet 74 → 71 (EPUB CFI vurgu) | Tamamlandı — CFI iç detay iddiaları duman + birim davranışına taşındı; tavan düşürüldü |
| Ratchet 71 → 69 (OCR uygulama API) | Tamamlandı — `startOcr()` duman adımına taşındı; kırılgan tavan düşürüldü |
| Ratchet 69 → 67 (yazdırma) | Tamamlandı — print iç çağrı iddiaları ana süreç + duman davranışına taşındı; tavan düşürüldü |
| Ratchet 67 → 64 (kenar menüsü/pan) | Tamamlandı — sidebar düğmesi bootstrap, pan modu duman davranışına taşındı; tavan düşürüldü |
| Ratchet 64 → 62 (derin bağlantı/Y2) | Tamamlandı — bootstrap derin bağlantı akışı davranış testine taşındı; tavan düşürüldü |
| Ratchet 62 → 60 (arama klavye gezinmesi) | Tamamlandı — ArrowDown yönlendirme ve ilerleme sayacı pdf-toolbar-search davranış testine taşındı; tavan düşürüldü |
| Ratchet 60 → 58 (X kısayolu) | Tamamlandı — X ile temizleme PDF + EPUB bağlamında duman davranışına taşındı; tavan düşürüldü |
| Ratchet 58 → 57 (yedek iç metotları) | Tamamlandı — OCR/meta iç metot iddiaları yedek geri yükleme davranış testlerine bırakıldı; tavan düşürüldü |
| Ratchet 57 → 55 (TOC aktif işareti) | Tamamlandı — aria-current + scrollIntoView iddiaları duman davranışına taşındı; tavan düşürüldü |
| Ratchet 55 → 53 (ortak arama temizliği) | Tamamlandı — X temizleme delegasyonu duman davranışına taşındı (PDF + EPUB); tavan düşürüldü |
| Ratchet 53 → 51 (metin seçimi koruması) | Tamamlandı — saklı seçim aralığı iç detayları duman davranışına taşındı; tavan düşürüldü |
| Ratchet 51 → 49 (bilgi sekmesi) | Tamamlandı — PDF/EPUB bilgi iç detayları duman + birim davranışına taşındı; tavan düşürüldü |
| Ratchet 49 → 47 (not editörü) | Tamamlandı — not kaydedici/panel iç detayları duman davranışına taşındı; tavan düşürüldü |
| Ratchet 47 → 45 (EPUB arama gezinmesi) | Tamamlandı — gezinme/temizleme iç detayları duman davranışına taşındı; tavan düşürüldü |
| Ratchet 45 → 43 (read-file realpath) | Tamamlandı — realpath/symlink reddi ana süreç davranışına taşındı; tavan düşürüldü |
| Ratchet 43 → 42 (K3/derin bağlantı kopya) | Tamamlandı — izin listesi ve kopyalama düğmesi davranış testlerine taşındı; tavan düşürüldü |
| Ratchet 42 → 41 (arama günlüğü kırpma) | Tamamlandı — 150 karakter kırpma ana süreç davranış testine taşındı; tavan düşürüldü |
| Ratchet 41 → 39 (EPUB vurgu kimliği) | Tamamlandı — kimlikli saklama iç detayları duman davranışına taşındı; tavan düşürüldü |
| Ratchet 39 → 34 (tekil iç detaylar) | Tamamlandı — silme/sekmeler/TTS metni/kitap silme/derin bağlantı/ready iddiaları davranış testlerine taşındı; tavan düşürüldü |
| Ratchet 34 → 32 (vurgulu PDF/yazdırma) | Tamamlandı — dışa aktarma ve yazdırma sonuç denetimi iç detayları duman/ana süreç davranışına taşındı; tavan düşürüldü |
| Ratchet 32 → 10 (tekil iç detaylar) | Tamamlandı — kalan tekil iç detay iddiaları davranış testlerine taşındı; kalan 10 kasıtlı koruyucu (çift işleyici/onclick yasağı, kapak biçimi, bağlama kabloları) |
| Ratchet 10 → 9 (gece modu) | Tamamlandı — gece modu aç/kapa duman davranışına taşındı; tavan düşürüldü |
| Ratchet 9 → 8 (Ctrl+F odak) | Tamamlandı — arama kutusuna odak duman davranışına taşındı; tavan düşürüldü |
| Ratchet 8 → 7 (ölü kapak metodu) | Tamamlandı — kullanılmayan `#blobToDataUrl` kaldırıldı; kart yer tutucu davranışı kitaplık testinde kapsanıyor; tavan düşürüldü |
| OPDS/bootstrap kenar kapsamı | Tamamlandı — sayısal entity, tırnaksız öznitelik, Ctrl+C pano ve data-external akışları testleriyle kapsanıyor |
| Profil betikleri başlatma tekrarı | Tamamlandı — bellek profili/benchmark CDP hedefi bulunamazsa yeni portla bir kez yeniden deniyor (CI flake'ine karşı) |
| Klavye kısayolu kapsamı | Tamamlandı — toolbar zoom/sığdır/döndür/yazdır kısayolları ve korumaları ile sürüm etiketi testleriyle kapsanıyor |
| Bootstrap/toolbar kalan dallar kapsamı | Tamamlandı — tam ekran yedeği, başlatma hatası, kurulum/olaylar, yaşam döngüsü, arama hatası ve dışa aktarma/günlük akışları testleriyle kapsanıyor |
| Toolbar son dal kapsamı | Tamamlandı — TOML günlük hata logları ve cümle sınırı bağlam ayırma testleriyle kapsanıyor |
| Bootstrap eylemleri + araç çubuğu kapsamı | Tamamlandı — kaydetme durumu, sıfırlama, dil çipleri, onOpenBook, file:// katmanı ve toolbar eylem yönlendirmesi testleriyle kapsanıyor |
| Güncelleme bekleyen durumu kapsamı | Tamamlandı — taze bağlamda install-update pending dönüşü ve indirme sonrası kurulum kapısı ana süreç testinde kapsanıyor |
| Metadata silme hata yolu kapsamı | Tamamlandı — kalan kaydın hash/isbn/etiket korunumu ve atomik yazım çöküşünde silme hatası ana süreç testinde kapsanıyor (`main.js` statement %100) |
| Ölü dal + OPDS ayrıştırıcı kapsamı | Tamamlandı — `transliterate` ulaşılamaz dalı kaldırıldı; değersiz öznitelik ve bozuk taban URL testleriyle kapsanıyor |
| Ratchet 7 → 6 (arama günlüğü ayarları) | Tamamlandı — kutu senkronu, gerçek tıklamayla ayar değişimi ve onaylı temizleme duman davranışıyla kapsanıyor; tavan düşürüldü |
| Ratchet 6 → 5 (güncelleme arayüzü) | Tamamlandı — yerel feed AppImage testinde gerçek denetim düğmesi, sürüm/Yükle durumu ve otomatik denetim kalıcılığı kapsanıyor; tavan düşürüldü |
| Ratchet 5 → 3 (tek kısayol işleyicisi) | Tamamlandı — gerçek +/− ve r/Shift+R tuşlarının tam bir adım uyguladığı duman davranışıyla kapsanıyor; çift işleyici iki katı sonuçla yakalanır; tavan düşürüldü |
| Ratchet 3 → 1 (kapak data URL) | Tamamlandı — gerçek Blob’un MIME/base64 data URL olarak yerleşimi ve `blob:` kullanılmaması kitaplık testinde; yalnızca kasıtlı inline-`onclick` yasağı kaldı |
| Ratchet 1 → 0 (inline `onclick`) | Tamamlandı — çalışan DOM'da `[onclick]` bulunmadığı duman testinde; kenar menüsü davranışı bootstrap testinde; kırılgan kaynak-metin iddiası kalmadı |
| Güncel sürümün güncelleme sayılması | Tamamlandı — ana süreç `isUpdateAvailable` kararını kullanıyor; aynı sürüm ve yeni sürüm yerel feed AppImage testinde, `updateInfo` dolu olsa da güncel durum ana süreç birim testinde kapsanıyor |
| Güncel sonuçta eski Yükle eylemi | Tamamlandı — yeni sürüm sonrası güncel sonuç dönerse Yükle düğmesi gizleniyor; feed geçişli AppImage regresyonu durum/bildirim/gizleme davranışını kapsıyor |
| OTA testi bildirim çakışması | Tamamlandı — kalıcı kartlar kritik tıklama öncesi test hazırlığında temizleniyor; ayar/denetim kontrolleri gerçek CDP ile sınanıyor (CI overlay flake'i) |
| Gerçek SIGKILL: kitap ekleme | Tamamlandı — paketli AppImage'da IDB commit/TOML IPC arasında süreç öldürülüyor; aynı HOME ile açılışta PDF baytları ve kimlik sağlam/tekil, TOML uzlaştırması tek kayıt; CI + Release kapısı |
| OTA sıfır-kart bekleme yarışı | Tamamlandı — yeni olaylar kart üretirken sonsuz sıfır bildirim beklenmiyor; kısa temizlik + en fazla üç gerçek CDP tıklama denemesi; Node 20 `ws` yedeği |
| OTA otomatik indirme politikası | Tamamlandı — denetim `autoDownload=false`, indirme Yükle eyleminde; `downloadPromise` reddi yakalanıyor; yerel feed testinde sıfır paket isteği + işlenmemiş ret yok |
| Windows/macOS gerçek paket dumanı | Tamamlandı — imzasız paketler CI'da açılıp app://, PDF/EPUB render/arama, PDF vurgusu, gerçek yedek ve ikinci açılış kalıcılığı doğrulanıyor; Linux karşı-kanıtı da var |
| Platform dumanı veri izolasyonu | Tamamlandı — Windows/macOS `HOME`/`APPDATA` yedeğini aşan yol `--user-data-dir` ile geçici profile sabitlendi; yedek konumu ve kalıcılık aynı profilde doğrulanıyor |
| macOS duman yolu realpath | Tamamlandı — `/var` → `/private/var` farkı `realpathSync` ile normalize edildi; Windows uçtan uca duman yeşil, macOS yedek gerçek geçici profilde doğrulandı |
| Otomatik yedek atomik yazım + hata uyarısı | Tamamlandı — JSON/şema + diskten okuma doğrulaması ve atomik rename; disk/yazma hatasında eski yedek korunuyor, geçici dosya temizleniyor, açık tr/en uyarı ve son başarılı zamanın korunumu platform dumanında |
| Otomatik yedek sağlığı | Tamamlandı — `backup-health` dosyaları JSON/şemayla denetler, şifreli/bozuk dosyayı sağlıklı saymaz; açılış kararı doğrulanmış son yedeğe dayanır ve dosyasız yakın kayıt yeni sağlam yedekle iyileşir |
| Elle yedek atomik yazım | Tamamlandı — seçilen hedef geçici dosya doğrulanmadan ezilmiyor; disk/yazma hatasında önceki elle yedek korunuyor ve geçici dosya temizleniyor |
| IndexedDB kota hatası | Tamamlandı — meta+dosya yazımı kota hatasında transaction geri alınıyor, yarım kayıt kalmıyor ve kullanıcıya açık tr/en depolama mesajı veriliyor |
| OTA bozuk paket (SHA-512) reddi | Tamamlandı — indirilen paket ilan edilen sha512 ile eşleşmezse kurulum reddedilir, yerelleştirilmiş açık hata verilir, uygulama ayakta kalır; kurulum öncesi ana süreçte yeniden doğrulama bozuk önbelleği siler; açılış sessiz denetimi elle denetimin sonucunu ezemez (sıra koruyucusu) |
| OTA gerçek kurulum (A→B) | Tamamlandı — gerçek paket feed üzerinden indirilir, eski AppImage silinip yenisi konur, yeni süreç kendiliğinden açılır, yeniden açılışta kitaplık/ayar kalıcılığı doğrulanır; güncelleme açılışında tek-örnek kilidi yeniden denenir |
| Release artefakt doğrulaması | Tamamlandı — `verify:release` ELF/feed/SHA512SUMS/GPG imzasını yerel ve uzak (yayınlanmış) varlıklarda denetliyor; release iş akışı yayından önce ve sonra bu kapıyı çalıştırıyor |
| Şifreli otomatik yedek | Tamamlandı — parola yalnız safeStorage'da; otomatik yedek AES-GCM zarfı olarak yazılır, `backup-health` gerçek decrypt + şema ile doğrular, bozuk/yanlış parola sağlıklı sayılmaz; şifreli otomatik yedek saklı parolayla geri yüklenebilir |
| Otomatik yedek boyut kotası | Tamamlandı — sayı sınırı (3) yanında toplam 32 MB kotası; aşımda en eskiden budanır, yeni yedek korunur, tek başına kotayı aşan yük reddedilir ve önceki sağlam yedek korunur |
| Ayarlar SIGKILL dayanıklılığı | Tamamlandı — arama ayarı atomik yazılır, yarım yazımda önceki geçerli ayar korunur; gerçek SIGKILL sonrası arama tercihi/pencere boyutu kalıcılığı doğrulanır; localStorage tabanlı okuma hedefi garanti kapsamı dışı (açıkça belgelenir) |
| Tanılama paketi bağlamı | Tamamlandı — rapor Electron/Node/Chromium/V8 + paketlenmiş/OTA yapılandırması ve yol/parolasız yedek sağlığı özeti içeriyor; ana süreç `get-diagnostics-info` tek kaynak |
| Okuyucu erişilebilirlik kapısı | Tamamlandı — axe artık kitaplık + PDF + EPUB okuyucuda zorunlu; `<main>` landmark, gizli ölçüm canvas'ı, geçerli boş-liste ve grup tabanlı reader-tabs semantiği |
| Yedek şema migrasyon testi | Tamamlandı — en eski/orta dönem v1 biçimleri, bilinmeyen alanlar, yanlış tipli opsiyoneller ve sürüm korumaları birim + geri yükleme entegrasyonuyla kilitli (biçim değişmedi) |
| CI flake otomatik retry | Tamamlandı — duman/OTA/SIGKILL adımları sınırlı retry ile koşulur; macOS kuyruk iptalinde watchdog işi ilk denemede bir kez yeniden başlatır (matrix toplam sonucu `failure` dönebildiğinden koşul genişletildi, kesin iptal denetimi adımda API ile) |
| Dış okuyucuda vurgulu PDF | Tamamlandı — dışa aktarım gerçek `/Highlight` annotasyonu taşıyor; pypdf + Ghostscript render ile dış doğrulama testi kilitli |
| OPDS kimlik doğrulama | Tamamlandı — Basic auth oturum belleğinde, parola diske yazılmaz; kullanıcı adı katalogla saklanır, URL gömülü kimlik reddedilir |
| OTA kanal seçimi | Tamamlandı — kalıcı stable/beta seçimi; beta `beta-linux.yml`, stable `latest-linux.yml`; kanal değişiminde indirilmiş güncelleme sıfırlanır, prerelease yayın beta feed üretir |
| FUSE'suz AppImage dokümanı | Tamamlandı — kurulum ve kullanım kılavuzunda extract-and-run + noexec /tmp için TMPDIR örneği ve veri konumu notu |
| RTL arayüz desteği | Tamamlandı — ar/he kısmi sözlük + İngilizce fallback, `dir` yönetimi ve RTL yerleşim (kenar menüsü/minyatürler); paketli dumanla doğrulandı |
| DOI üstveri zenginleştirmesi (DataCite/Crossref) | Tamamlandı — `book-doi.js` normalize/çıkarım (EPUB dc:identifier, PDF XMP), `doi` alanı TOML/yedek/IndexedDB'de; düzenleme panelinde elle DOI/ISBN girişi; Araçlar → Eksik Üstverileri Tamamla (ISBN/DOI) toplu çalıştırıyor |
| Kart kapağı köşe çakışması | Tamamlandı — seçim (sol üst), düzenleme (sağ üst), silme (sol alt), belge türü etiketi (sağ alt); `test/css-contract.test.js` ile kilitli |
| Elle DOI/ISBN girişi (düzenleme paneli) | Tamamlandı — girdi anında zenginleştirme açar; geçersiz girdi reddedilir; boşaltma kayıtlı tanımlayıcıyı kaldırır; birim + duman testiyle doğrulandı |
| Main süreç i18n'leştirme | Tamamlandı — `app.getLocale()` + `shared/i18n.js` (`module.exports` eklendi) ile 40 kullanıcı metni `main.*` anahtarlarına taşındı; `[Main]` günlükleri bilinçli baseline'da |
| Bundle boyut trendi raporu | Tamamlandı — `npm run bundle:report` AppImage + Linux paket boyutlarını `dist/bundle.json`'a yazar, önceki rapora göre MB farkını bildirir (`test/bundle-size-report.js`); 150 MB kapısı `test/bundle-size.test.js`'te |
| Düzenleme paneli açıkken a11y (axe) | Tamamlandı — smoke'ta panel açıkken (DOI girilmiş, düğme etkin) axe denetimi koşuyor; gizli öğeler analiz dışı kaldığından açık hal ayrıca doğrulanıyor |
| Service worker davranış testi | Tamamlandı — `public/sw.js` vm sandbox'ında sahte self/caches ile install/offline fetch/activate temizliği doğrulanıyor (`test/sw-behavior.test.js`); cache versiyonlama (v2) + skipWaiting/clients.claim eklendi |
| Main süreç sabit metin ratchet'i | Tamamlandı — `docs:check` baseline'ına `main/toml.js`, `main/recovery.js`, `main/annotated-pdf.js` eklendi; yeni sabit Türkçe metin bilinçli güncelleme olmadan geçemez (41 → 44 iddia) |
| Sayfalı metaveri okuma | Tamamlandı — toplu yol da 500'lük imleç sayfalarıyla okur; sayfalı/toplu yollar kapaksız + normalize-dolu aynı listeyi verir |

## Özet sıralama

| # | İş | Değer | Durum / emek |
| --- | --- | --- | --- |
| 1 | Belge ↔ kod gerçeği denetimi | P0 | tamamlandı |
| 2 | Toplu OCR | P0 | tamamlandı |
| 3 | Kitaplık ölçeklenmesi (sayfalı metaveri okuma dahil) | P1 | tamamlandı |
| 4 | Silmede geri alınabilirlik / çöp kutusu | P1 | tamamlandı |
| 5 | Ortak bildirim (toast) katmanı | P1 | tamamlandı |
| 6 | Güncelleme akışının görünür hâle gelmesi | P1 | tamamlandı |
| 7 | `script.js` kademeli ayrıştırma | P2 | sürekli |
| 8 | EPUB derin bağlantı + vurguya gitme paritesi | P2 | tamamlandı |
| 9 | Taranmış PDF'te vurgu→PDF dürüstlüğü | P2 | tamamlandı |
| 10 | i18n kapsam denetimi | P3 | tamamlandı |
| 11 | Kitaplık geneli arama/vurgu dışa aktarma | P3 | tamamlandı |
| 12 | Erişilebilirlik otomatik denetimi | P3 | tamamlandı |
| 13 | Okuma oturumu (odak) modu | P3 | tamamlandı (4.0.11) |
| 14 | ISBN/DOI ile isteğe bağlı üstveri | P4 | tamamlandı (opt-in) |
| 15 | Kayıtlı akıllı listeler/raflar | P4 | tamamlandı |
| 16 | CI/yayın adımları ve test listesi tekilleştirme | P4 | tamamlandı |
| 17 | Yedek orkestrasyonunu tek modülde toplama | P3 | tamamlandı |
| 18 | Prettier kararı | P4 | tamamlandı (kaldırıldı) |
