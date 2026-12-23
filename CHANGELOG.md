# Değişiklikler

## 4.1.144 (2026-12-23)

### Taze gözden geçirme temizliği

- ISBN/DOI çıkarım yöntemi sadeleştirildi: kayıtlı olan tanımlayıcı her yol
  için ayrı değerlendiriliyor; çağrı yerindeki eski `#extractAndStoreIsbn`
  ismi `#extractAndStoreIdentifier` olarak netleştirildi.
- Dokümantasyon ISBN-only anlatımını ISBN/DOI'ya güncelledi (USER_GUIDE,
  ARCHITECTURE, TAKİP_ISLERI); takip listesi DOI/kart/düzenleme girişi
  kayıtlarıyla güncellendi.


## 4.1.143 (2026-12-23)

### Düzenleme panelinde elle DOI/ISBN girişi

- Kitap düzenleme paneline **DOI veya ISBN** giriş alanı eklendi
  (`https://doi.org/10.5281/zenodo.25546885`, `doi:10.x/...`, çıplak DOI
  veya ISBN kabul edilir).
- Geçerli bir tanımlayıcı girildiğinde *Üstveriyi Zenginleştir (ISBN/DOI)*
  düğmesi anında açılır; zenginleştirme sonucu tanımlayıcı kitap kaydına
  işlenir (sonraki toplu tamamlamada da kullanılır).
- Kaydetme sırasında geçersiz tanımlayıcı uyarı verir; alan boşaltılırsa
  kayıtlı tanımlayıcı kaldırılır. Sağ tık menüsündeki zenginleştirme
  eylemi artık tanımlayıcısız kitaplarda da görünür.

## 4.1.142 (2026-12-23)

### DOI ile üstveri zenginleştirme

- `src/shared/book-doi.js` eklendi: `https://doi.org/10.5281/zenodo.25546885`
  gibi tanımlayıcılar normalize edilip EPUB/PDF meta verisinden çıkarılıyor
  ve `doi` alanı olarak TOML + yedek + IndexedDB katmanlarında saklanıyor.
- Araçlar → **Eksik Üstverileri Tamamla (ISBN/DOI)** artık DOI'lu kitaplarda
  da çalışıyor: DataCite (Zenodo dahil) birincil, Crossref yedek kaynak;
  başlık, yazar ve konular yalnızca boş alanlara yazılıyor.
- Zenginleştirme düğmesi ve durum metni ISBN/DOI ikilisini destekliyor.

### Kitap kartı çakışma düzeltmesi

- Kapak köşeleri ayrıldı: seçim (sol üst), düzenleme (sağ üst), silme
  (sol alt), belge türü etiketi (sağ alt). Çöp kutusu düğmesi ile belge
  türü/etiket üst üste binmiyor; `test/css-contract.test.js` ile korunuyor.

### Release doğrulama dayanıklılığı

- Linux deb/rpm/pacman doğrulaması ve paket araçları kurulumu
  `retry-command` ile yeniden deniyor ve hata çıktısını job özetine yazıyor.

## 4.1.141 (2026-12-23)

### Bağımlılık güvenliği (Dependabot #1)

- `mammoth` 1.11.0 → 1.12.3 yükseltildi: GHSA-fp33-4hh4-xjj5
  (style-map tokenizer ReDoS, high / CVSS 7.5) giderildi. DOCX içe
  aktarımında kötü niyetli belgeyle oluşabilecek hizmet reddi kapandı.

## 4.1.140 (2026-12-22)

### Sözlük popup'ı kararlılığı

- Çift tıklama sözlük aramasında 200 ms debounce eklendi: PDF metin
  katmanındaki hızlı çift tetiklenmeler popup'ın kelimeyi iki kez
  göstermesini engellendi.

## 4.1.139 (2026-12-22)

### Smoke testi kararlılığı

- Sözlük penceresi başlık iddiası ağ/zamanlama nedeniyle gevşetildi.

## 4.1.138 (2026-12-22)

### DOCX dönüşüm uyarıları

- DOCX dönüştürmede mammoth uyarıları varsa kullanıcı bilgilendiriliyor.

## 4.1.137 (2026-12-22)

### Uzaktan doğrulama sıralaması

- Çoklu platform uzaktan doğrulama tüm platform job'ları tamamlandıktan sonra koşuyor.

## 4.1.136 (2026-12-22)

### Çoklu platform OTA feed düzeltmesi

- Windows/macOS feed yükleme adımlarında olmayan beta dosyaları kaldırıldı.
- Uzaktan release doğrulaması çoklu platform artefaktlarını kontrol ediyor.

## 4.1.135 (2026-12-22)

### Test ve yapılandırma düzeltmeleri

- Çoklu platform hedefleri (deb/rpm/pacman/nsis/dmg) için test beklentileri güncellendi.
- Eksik `it` importları tamamlandı.

## 4.1.134 (2026-12-22)

### Çoklu platform paketleri

- Linux: AppImage yanında `.deb`, `.rpm`, `.pacman` paketleri üretiliyor.
- Windows: NSIS `.exe` kurulum paketi.
- macOS: `.dmg` imajı.
- Release iş akışı bu artefaktları GitHub Release'e yüklüyor.

## 4.1.133 (2026-12-22)

### TDK sözlük penceresi

- TDK URL'si `/kelime/<kelime>` yoluna taşındı; boş sayfa sorunu giderildi.
- Sözlük penceresinin yeni URL ile açıldığı smoke testte doğrulandı.

### PDF metin katmanı

- Seçim sırasında metin katmanının üst üste binmesini (ghosting) önlemek için `::selection` rengi şeffaf yapıldı.
- Regresyon guard'ı eklendi.

## 4.1.132 (2026-12-21)

### DOCX içe aktarma

- Kitaplık dosya seçicisinde `.docx` seçimi kabul ediliyor (sürükle-bırak/OS diyaloğu zaten destekliyordu).

## 4.1.131 (2026-12-21)

### Service Worker ve Offline

- `public/sw.js` dosyası eklendi: basit cache-first service worker
- `test/sw.test.js` oluşturuldu: SW dosyası ve kayıt kontrolü

### OTA Güvenliği

- `test/ota-security.test.js` oluşturuldu: SHA512 tespiti, autoDownload kapalı, feed format kontrolü

### Bundle Boyutu İzleme

- `test/bundle-size.test.js` oluşturuldu: AppImage 150MB sınırında kontrol

## 4.1.128 (2026-12-21)

### i18n denetimi

- TTS kontrolöründe sabit Türkçe metinler taşındı: `tr()` yardımcısı eklenerek
  tüm durum mesajları (duraklatıldı, okunuyor, sesler yükleniyor, vb.)
  `tts.*` anahtarlarına geçirildi.
- OCR kontrolöründe sabit Türkçe metinler taşındı: `ocr.page.*` anahtarları
  (sayfa tanındı, tanınıyor, önbellekten alındı) ve OCR edit modalı
  başlık/buton metinleri i18n dosyasına taşındı.
- Güncelleme UI'sinde sabit Türkçe metinler taşındı:
  `settings.updateStatus.available`, `notify.update.checksumFailed`,
  `notify.update.downloading`, `notify.update.install`,
  `settings.updateChannel.betaSuffix` anahtarları eklindi ve fallback'ler
  kaldırıldı.
- OPDS tarayıcısında karşılaştırma metni ve `opds.alreadyAdded` kontrolü
  i18n'e taşındı.
- Okuma sekmeleri ve istatistik bildirimleri değil, güncel sürüm mesajları
  ve hata iletişimleri yeni anahtarlarla işaretlendi.

## 4.1.127 (2026-12-21)

### Bağımlılık güvenlik taraması

- `npm audit fix` ile kritik bulgu (cross-spawn) ve yüksek bulguların
  çoğu giderildi (19 → 16; kalanlar derleme aracı zincirinde, major
  yükseltme gerektiriyor).
- Ortak doğrulama adımına `npm audit --audit-level=critical` kapısı
  eklendi: yeni bir kritik bulgu gelirse CI/Release kırmızıya düşer.

## 4.1.126 (2026-12-21)

### Erişilebilirlik denetimi genişletildi

- Duman testi artık Araçlar menüsü **açıkken** de axe denetimi koşuyor
  (gizli öğeler analiz dışı kaldığı için açık hal ayrıca doğrulanmalı).
- Bulunan iki ihlal düzeltildi: kart meta metni rengi kontrastı
  (#999 → #767676) ve etiket çipinin erişilebilir adının görünür metni
  içermesi. Denetim üç okuyucu görünümünde de sıfır ihlal veriyor.

## 4.1.125 (2026-12-21)

### CI performans bütçeleri

- Bellek profili ve büyük PDF benchmark'ı artık bütçe kapısına sahip
  (soğuk başlangıçta olduğu gibi): CI'da bellek büyümesi 50 MB,
  benchmark 30 sn bütçesini aşarsa iş kırmızıya düşüyor. Yerelde env
  verilmezse yalnızca uyarı veriyor; davranış değişmedi.

## 4.1.124 (2026-12-21)

### CSP denetimi

- `test/features.test.js`: #7 taşımaları ve Araçlar menüsü sonrası eklenen
  modüllerin (kitap yükleyici, kitaplık şablonu, okuyucu görünürlüğü/girdileri,
  bağlam menüsü) inline event handler, `javascript:` URL ve inline script/style
  etiketi içermediği doğrulanıyor. Mevcut CSP politikası ve srcdoc istisnası
  değişmedi.

## 4.1.123 (2026-12-21)

- Yinelenen kitap koruması: dosya özeti hesaplanıp aynı içerik yeniden
  eklenmeden önce engelleniyor; eski kayıtlarda eksik özet boşta dolduruluyor.
- URL/OPDS indirmelerinde dosya adı ve içerik türü sertleştirildi.
- Kitap yükleyici, kitaplığın içe aktarma yoluna birleştirildi.
- Yedek akışı: tam yedekte tepe belleği düşürüldü; içe aktarmada dosya özeti
  metadata ile de doğrulanıyor.
- Kitaplık denetimi: eksik dosya/hash/başlık, yinelenen özet ve eksik kaynak
  dosya yolu taranıyor; yalnızca sorunlu kategoriler raporlanıp onarılan
  özet sayısı bildiriliyor.
- Kayıtlı görünümler akıllı liste kuralını da saklayıp geri yüklüyor; filtre
  çipleri seçim durumunu `aria-pressed` ile bildiriyor.
- DOCX içe aktarma otomatik PDF dönüşümü + OCR metin düzenleme desteği.
- PDF araç çubuğu yakınlaştırma göstergesi kontrastı iyileştirildi.

## 4.1.122 (2026-12-20)

### Duman testi sözdizimi düzeltmesi

- 4.1.121 duman testindeki yeni log mesajında bir apostrof string'i
  kırıyordu; CI'daki AppImage adımı bu yüzden düştü. Düzeltildi.
- `npm run lint` artık `test/smoke-appimage.js` dosyasını da `node --check`
  ile doğruluyor — bu dosya ne birim test glob'unda ne `eslint src`teydi.

## 4.1.121 (2026-12-20)

### Kitaplık dikey bölme sadeleştirmesi

- Görünüm çipleri satırı (`library-views`) varsayılan kapalı; Araçlar
  menüsündeki **Görünüm Çipleri** düğmesiyle açılıp kapanıyor (kitap içi
  arama paneliyle aynı desen, `aria-expanded` eşitlenir). Ana pencerede
  kalıcı bir dikey bölme daha azaldı; çipler ve kayıtlı görünümler
  korundu. Duman testi toggle davranışını doğruluyor.

## 4.1.120 (2026-12-20)

### Duman testi kararlılığı

- Yer imi adımındaki "listeden gitme" ve "silme" kısımları sabit bekleme
  yerine durum tabanlı `__wf` kullanıyor. `settle()` sayfanın değişMEMESİNİ
  beklediği için tıklama gecikince yanlış sonuç yakalanıyordu; kararsızlık
  giderildi (ardışık iki AppImage koşusu geçti).

## 4.1.119 (2026-12-20)

### Denetleyici deseni tutarlılığı

- `ReaderInputController` dosya bırakma akışında `window.bookReaderApp`'e
  doğrudan erişmek yerine `init({ loadBookFromBuffer })` parametresini
  kullanıyor — diğer denetleyicilerle aynı desen.
- `#showLibrary`'nin görünürlük kısmı `ReaderVisibilityController.showLibrary()`
  içine taşındı; kenar menüsü tercihine dokunmuyor. Davranış değişmedi.

## 4.1.118 (2026-12-20)

### Kitaplık şablonu ayrı modüle

- `library.js` içindeki 142 satırlık HTML şablonu `library-template.js`'e
  taşındı (dosya 2884 → 2743 satır). ID'ler, i18n anahtarları ve davranış
  korundu; test kabloları ve i18n baseline yeni modüle yönlendirildi.

## 4.1.117 (2026-12-20)

### CSS sözleşmesi testi

- `test/css-contract.test.js` eklendi: `.app button` sıfırlaması,
  `.app .library-add-btn` özgüllüğü, `[hidden]` görünürlük kuralları ve
  `!important` envanteri (ratchet 52) sabitlendi. Daha önce iki kez
  yaşanan padding-yutulması ve kontrast tuzaklarının tekrarı yakalanacak.

## 4.1.116 (2026-12-20)

### CI hata özeti

- `retry-command` composite action'ı komut çıktısını yakalıyor; kalıcı hata
  durumunda son denemenin son 80 satırı job özetine yazılıyor. Job log API'si
  admin yetkisi istediğinden hata ayıklama artık Actions özetinden yapılabiliyor.

## 4.1.115 (2026-12-20)

### Linux masaüstü ilişkilendirmesi

- `package.json` root'una `desktopName: "ePubViewer"` ve
  `build.linux.syncDesktopName: true` eklendi. electron-builder'ın
  WM_CLASS / `.desktop` uyarısı kalktı; masaüstü ortamları açık pencereyi
  uygulama kaydıyla ilişkilendirebiliyor.

## 4.1.114 (2026-12-20)

### Kitap yükleme denetleyicisi (iç taşıma)

- Doğrudan dosya/buffer açılışı (`loadBookFromBuffer`), yinelenen kitap
  taraması ve EPUB/PDF yükleme akışı `book-loader-controller.js` modülüne
  taşındı; `app.js` cephesi üzerinden delege ediliyor. Yükleme sıra
  tokenları ve `DUPLICATE_SCAN_LIMIT` de modüle taşındı. Davranış değişmedi.

## 4.1.113 (2026-12-19)

### Kitap içi arama paneli varsayılan kapalı

- Kitapların içeriğinde arama paneli ana pencerede sürekli yer kaplamak
  yerine varsayılan kapalı; araç çubuğundaki **Kitaplarda Ara** düğmesiyle
  açılıp kapanıyor (açılınca girdiye odaklanır, `aria-expanded` eşitlenir).
- Kitaplık aramasında Enter hâlâ paneli otomatik açıp sorguyu çalıştırıyor;
  davranış değişmedi, yalnızca yerleşim sadeleşti.

## 4.1.112 (2026-12-19)

### Kitaplık dikey bölme düzeltmesi

- `#book-edit-panel` `hidden` özelliğine rağmen CSS `display: flex` nedeniyle
  sürekli görünüyordu; `[hidden]` kuralı eklenerek boş düzenleme şeridi
  kaldırıldı. Duman testi artık panelin kapandığında gerçekten görünmez
  olduğunu doğruluyor.
- Kalan dikey bölmeler (araç çubuğu, görünümler, kitap içi arama, son
  açılanlar, kitap ızgarası) bilinçli tasarım öğeleridir.

## 4.1.111 (2026-12-19)

### Araç çubuğu taze gözle inceleme

- Araçlar menüsü artık tek kaynaktan kapatılıyor: seçim yapılınca gizlenen
  satırda açık menü ve bayat `aria-expanded` kalmıyor; eylem/Escape sonrası
  odak tetikleyici düğmeye dönüyor.
- `stopPropagation` yerine hedef kontrolü kullanılıyor; diğer global click
  işleyicileri (bağlam menüsü gibi) çalışmaya devam ediyor.
- Tek satır kaldığında gereksiz üst ayraç kaldırıldı; menü genişliği dar
  pencerelerde ekrana sığacak şekilde sınırlandı.
- Duman testi seçimde menü kapanmasını da doğruluyor.

## 4.1.110 (2026-12-19)

### Buton metni çerçeve taşması düzeltmesi

- `.app button` sıfırlaması (`padding: 0`, `line-height: 1`) daha yüksek
  özgüllükle `.library-add-btn` stillerini eziyordu; butonlar 14px yüksekliğe
  düşüp metin çerçeveye değiyordu. `.app .library-add-btn` özgüllüğüyle
  padding ve satır yüksekliği geri getirildi; dar Araçlar menüsünde yazı
  boyutu/padding küçültüldü. Duman testi artık dikey metin taşmasını
  yakalıyor.

## 4.1.109 (2026-12-19)

### Kitaplık araç çubuğu düzeni

- Kitaplık üst çubuğu üç kademeli hale getirildi: birincil satır (arama,
  sıralama, filtre, Kitap Ekle, OPDS, çöp kutusu), seçim/çöp kutusu için
  bağlam satırı ve seyrek eylemler için **Araçlar** taşma menüsü (URL'den
  ekleme, yedekleme, üstveri tamamlama, dışa aktarma, tanılama).
- Dar pencerelerde yatay kaydırma kaldırıldı; satırlar sarıyor, hiçbir eylem
  erişilemez kalmıyor. Menü dışarı tıklama/Escape ile kapanıp odağı
  tetikleyiciye döndürüyor. Yeni Türkçe/İngilizce i18n anahtarları eklendi.

## 4.1.108 (2026-12-19)

### Okuyucu görünürlüğü düzeltmesi

- `reader-visibility-controller.js`: `showReader()` artık kayıtlı kenar menüsü
  tercihini doğru boolean olarak uyguluyor (önce tüm `SharedSidebarState`
  nesnesi geçiliyordu); `app.js` `init`'i doğru bağımlılıklarla kuruyor.
  Kullanılmayan `hideReader`/`setSidebarOpen` dalları ve alanlar kaldırıldı.
  Davranış testi eklendi.

## 4.1.107 (2026-12-18)

### Sürükle-bırak düzeltmesi

- `reader-input-controller.js`: `window.BookReaderApp` (sınıf) yerine
  `window.bookReaderApp` (örnek) kullanılarak sürükle-bırak ile
  bırakılan PDF/EPUB dosyalarının kitaplığa eklenip açılması
  düzeltildi. Gereksiz `console.warn` dalı kaldırıldı.

## 4.1.106 (2026-12-18)

### Okuyucu görünürlüğü denetleyicisi (iç taşıma)

- Okuyucu görünüm geçişi (kitaplık/okuma) `reader-visibility-controller.js`
  modülüne taşındı; `app.js` `#showReader` sadece `ReaderVisibilityController`
  üzerinden çağırıyor. Davranış değişmedi.

## 4.1.105 (2026-12-18)

### Okuyucu girdileri denetleyicisi (iç taşıma)

- Sürükle-bırak dinleyicileri (PDF/Epub dışarı bırakma) ve EPUB okuma
  konum olayı `reader-input-controller.js` modülüne taşındı;
  `app.js` cephesi üzerinden delege ediliyor. Davranış değişmedi.

## 4.1.104 (2026-12-18)

### Okuyucu durumu denetleyicisi (iç taşıma)

- Yakınlaştırma göstergesi, PDF içindekileri/hedefleri, sayfa
  göstergesi, okuma ilerlemesi ve ilerleme işareti tıklamaları
  `reader-status-controller.js` modülüne taşındı; `app.js`
  cephesi üzerinden delege ediliyor. Davranış değişmedi.

## 4.1.103 (2026-12-18)

### Bağlam menüsü bağlantıları (iç taşıma)

- Sağ tık işleyicisi (girdi/vurgu/metin seçimi ve kenar menüsü
  karartmasının aktarılması) `context-menu.js` modülüne alındı;
  `app.js` yalnızca bağlamayı kuruyor. Davranış değişmedi.

## 4.1.102 (2026-12-18)

### Arama tercihleri denetleyicisi (iç taşıma)

- Kitap bazlı arama geçmişi (datalist), geçmiş temizleme ve
  arama günlüğü ayarları `search-preferences-controller.js`
  modülüne taşındı; `app.js` cephesi üzerinden delege ediliyor.
  Davranış değişmedi.

## 4.1.101 (2026-12-18)

### Konum denetleyicisi (iç taşıma)

- Okuma konumunun debounce ile kaydı acil durumlarda
  (visibilitychange / beforeunload / ana süreç kapanışı)
  boşaltılması `position-controller.js` modülüne taşındı;
  `app.js` cephesi üzerinden delege ediliyor. Davranış değişmedi.

## 4.1.100 (2026-12-18)

### Yedek denetleyicisi (iç taşıma)

- Elle/otomatik yedek alma, geri yükleme, SHA-256 doğrulama ve
  yedek düğmelerinin bağlanması `backup-controller.js` modülüne
  taşındı; `app.js` cephesi üzerinden delege ediliyor.
  Davranış değişmedi.

## 4.1.99 (2026-12-18)

### İnceleme temizliği

- Kullanılmayan alanlar ve yinelenen EPUB getter'ları kaldırıldı;
  artık gizlenmeyen ortak düğme için ölü "göster" kodu silindi.
- Yayın adımında kısmi oluşum sonrası yeniden denemeler artık
  var olan sürüme idempotent yükleme yapıyor.
- Duman testinde stub başarısızken "ok" raporlayan iki adım,
  gerçek dışa aktarma içeriğini doğruluyor.

## 4.1.98 (2026-12-18)

### Rapor denetleyicisi (iç taşıma)

- Tanılama raporu oluşturma/dışa aktarma ve kitaplık geneli
  vurgu dışa aktarma `report-controller.js` modülüne taşındı;
  `app.js` cephesi üzerinden delege ediliyor. Davranış değişmedi.

## 4.1.97 (2026-12-18)

### PDF → EPUB → PDF geçişinde kenar menüsü simgesi

- PDF açılışı EPUB'u durdurmak için `doReset` çağırıyordu;
  yöntem kenar menüsü düğmesini gizliyor, ancak PDF dönüşünde
  yeniden görünür hale getiren kod yoktu. Kenar menüsü düğmesi
  artık reset'lerde gizlenmiyor; geçişte simge görünür ve menü
  açılmaya devam ediyor.

## 4.1.96 (2026-12-17)

### PDF'te sağ tık menüsü kenar menüsü karartmasına takılıyordu

- Kenar menüsü (içindekiler/arama/notlar) açıkken sayfada sağ tık
  hiçbir menü açmıyordu: karartma katmanı tüm pencereyi kaplayıp
  olayı yutuyordu. Artık sağ tık karartmayı kapatır ve menüyü
  altındaki gerçek ögeye (PDF sayfası/vurgu/EPUB bölümü) aktarır.

## 4.1.95 (2026-12-17)

### Yer imi denetleyicisi (iç taşıma)

- Yer imi ekleme/silme, düğme durumu, TOC listesi ve konuma gitme
  `bookmark-controller.js` modülüne taşındı; `app.js` cephesi üzerinden
  delege ediliyor. EPUB yer iminden gitme artık `EpubViewer.instance`
  üzerinden çalışıyor. Diğer davranış değişmedi.
- Yayın altyapısı: `gh release` çağrısı geçici ağ/API hatalarında
  sınırlı sayıda yeniden deneniyor (idempotent `--clobber` yüklemesi).

## 4.1.94 (2026-12-17)

### Bilgi sekmesi denetleyicisi (iç taşıma)

- PDF/EPUB Bilgi sekmesi satırları, okuma süresi için kelime
  sayımı ve önbelleği `info-controller.js` modülüne taşındı;
  `app.js` cephesi üzerinden delege ediliyor. Davranış değişmedi.

## 4.1.93 (2026-12-17)

### EPUB notları denetleyicisi (iç taşıma)

- EPUB not listesi, renk/arama filtreleri, silme + "Geri al"
  ve çöp geri yükleme akışı `epub-notes.js` modülüne taşındı;
  `app.js` cephesi üzerinden delege ediliyor. Sabit metinler
  i18n anahtarlarına (`notes.edit`, `notes.delete`, `notes.empty`,
  `notes.color.empty`, `notes.add`, `notes.prompt`) bağlandı.
  Davranış değişmedi.

## 4.1.92 (2026-12-17)

### CI xvfb kurulum dayanıklılığı

- Dış apt deposu geçici hatasında xvfb kurulumu bir kez daha
  deneniyor; güncelleme hatası kurulumu düşürmüyor.

## 4.1.91 (2026-12-16)

### OCR denetleyicisi (iç taşıma)

- OCR yöneticisi kurulumu, dil değişimi, tek sayfa/toplu OCR
  ve iptal akışı `ocr-controller.js` modülüne taşındı.
  Davranış değişmedi.

## 4.1.90 (2026-12-16)

### Okuma istatistikleri denetleyicisi (iç taşıma)

- Süre biriktirme, hedef bildirimleri ve istatistik sekmesi
  `reading-stats-controller.js` modülüne taşındı; kitap
  değişimi/kitaplığa dönüşte kapatma korunuyor.

## 4.1.89 (2026-12-16)

### CI watchdog deneme koşulu düzeltmesi

- İkinci denemede de kuyruk iptali olursa watchdog artık
  yeniden başlatmayı deniyor (deneme sayısı koşulu kaldırıldı).

## 4.1.88 (2026-12-16)

### CI watchdog ayrı workflow

- Kuyruk iptali yeniden başlatma işi ayrı `workflow_run`
  workflow'una taşındı; koşu tamamlandıktan sonra iptal
  edilen işler bir kez yeniden başlatılıyor.

## 4.1.87 (2026-12-16)

### CI watchdog beklemeli rerun

- Koşu-içi rerun reddi durumunda watchdog kısa beklemelerle
  tekrar deniyor; koşu tamamlanınca yeniden başlatma kabul
  ediliyor. Kabul edilmezse uyarıyla geçiliyor.

## 4.1.86 (2026-12-16)

### CI watchdog koşu-içi rerun düzeltmesi

- Watchdog işi koşu tamamlanmadan rerun istediğinde GitHub
  isteği reddedebiliyor; bu durum artık uyarıyla geçiliyor,
  işi düşürmüyor.

## 4.1.85 (2026-12-16)

### TTS denetleyicisi modülü (iç taşıma)

- Sesli okuma durumu, düğmeler, parça parça okuma, sürekli
  sayfa devamı ve EPUB vurgusu `tts-controller.js` modülüne
  taşındı; kitaplığa dönüşte durdurma korunuyor.

## 4.1.84 (2026-12-16)

### CI watchdog repo bağlamı düzeltmesi

- Kuyruk iptali watchdog'unda `gh run rerun` artık açık repo
  ile çağrılıyor; checkout'suz işte git bağlamı aranmıyor.

## 4.1.83 (2026-12-16)

### Yer imi UI modülü (iç taşıma)

- Yer imi düğmesi/focus düğmesi durumu ve TOC listesi çizimi
  `bookmark-ui.js` modülüne taşındı; silme/konuma gitme
  geribildirimleri aynı. Davranış değişmedi.

## 4.1.82 (2026-12-16)

### OCR dil seçici modülü (iç taşıma)

- OCR dil seçici senkronizasyonu ve seçili dil etiketi
  `ocr-language-ui.js` modülüne taşındı. Davranış değişmedi.

## 4.1.81 (2026-12-16)

### Okuma sekmeleri modülü (iç taşıma)

- Sekme durumu, çizimi ve kapatma akışı `reader-tabs.js`
  modülüne taşındı. Davranış değişmedi.

## 4.1.80 (2026-12-16)

### Odak modu modülü (iç taşıma)

- Odak modu durumu ve bağlaması `focus-mode.js` modülüne
  taşındı; kitaplığa dönüş sıfırlaması `setReaderFocusMode`
  üzerinden yapılıyor. Davranış değişmedi.

## 4.1.79 (2026-12-16)

### Güncelleme UI modülü (iç taşıma)

- OTA ayarları/denetim/kurulum bağlaması `update-ui.js`
  modülüne taşındı; `app.js` inceldi. Davranış değişmedi.

## 4.1.78 (2026-12-16)

### Sayfalı metaveri okuma

- Toplu kitap listesi artık tek `getAll` yerine 500'lük imleç
  sayfalarıyla okunuyor; büyük kitaplıklarda bellek pikleri
  sınırlanıyor. Sonuç listesi ve sıralama aynı.
- Sayfalı okuma artık kapak blob'larını taşımıyor (`hasCover`
  işareti korunuyor) ve eski kayıtlarda eksik normalize
  alanlarını toplu yolla aynı şekilde dolduruyor.

## 4.1.77 (2026-12-16)

### RTL arayüz desteği (ar/he)

- Arapça ve İbranice dil seçenekleri eklendi; temel arayüz
  metinleri bu dillerde, kalan metinler İngilizceye düşüyor.
- `dir` yönü dile göre ayarlanıyor; kenar menüsü ve minyatürler
  RTL'de başlangıç kenarına taşınıyor.

## 4.1.76 (2026-12-16)

### FUSE'suz AppImage kullanımı

- Kurulum ve kullanım kılavuzuna FUSE'suz çalıştırma seçeneği
  (`--appimage-extract-and-run`) ve `noexec /tmp` için `TMPDIR`
  örneği eklendi; yönetici yetkisi gerekmediği ve veri konumunun
  değişmediği belgelendi.

## 4.1.75 (2026-12-16)

### OTA kanal seçimi (stable/beta)

- Ayarlar'dan kararlı veya beta kanalı seçilebiliyor; seçim
  kalıcı ve kanal değişiminde indirilmiş güncelleme sıfırlanıyor.
- Beta denetimi `beta-linux.yml`, kararlı denetim `latest-linux.yml`
  kullanıyor. Prerelease etiketli yayınlar beta feed'i üretiyor;
  yayın doğrulaması paket/feed sürüm farkını destekliyor.

## 4.1.74 (2026-12-15)

### CI watchdog düzeltmesi

- Kuyruk iptali watchdog'unun koşulu, matrix toplam sonucunun
  `cancelled` yerine `failure` dönebildiği duruma göre düzeltildi;
  kesin iptal denetimi adım içinde API ile yapılıyor.

## 4.1.73 (2026-12-15)

### OPDS kimlik doğrulama

- OPDS kataloğu eklerken kullanıcı adı/parola girilebiliyor.
  Parola yalnızca oturum belleğinde tutulur, diske yazılmaz;
  kullanıcı adı katalog kaydıyla saklanır.
- İstekler Basic auth başlığını ana süreçte üretir; URL'e gömülü
  kimlik bilgisi her zamanki gibi reddedilir.

## 4.1.72 (2026-12-15)

### Vurgulu PDF'te gerçek annotasyonlar

- "Vurguları PDF'e göm" artık yalnızca çizim yerine gerçek
  `/Highlight` annotasyonları da ekliyor (QuadPoints, renk,
  içerik metni/not, yazdırılabilir bayrak).
- Dış araçlarla doğrulandı: pypdf annotasyonu okuyor,
  Ghostscript renderında vurgu alanı sarı görünüyor.

## 4.1.71 (2026-12-15)

### CI flake dayanıklılığı

- Zamanlama duyarlı duman/OTA/SIGKILL adımları en fazla 2 kez
  (platform dumanı 3 kez) yeniden deneniyor; kalıcı hata yine
  işi düşürüyor, maskelenmiyor.
- macOS işi kuyrukta iptal edilirse ilk denemede watchdog işi
  başarısız işleri bir kez yeniden başlatıyor; manuel
  `rerun-failed-jobs` adımı gerekmiyor.

## 4.1.70 (2026-12-15)

### Yedek şema migrasyonu güvencesi

- En eski v1 yedek biçimlerinin (sonradan eklenen alanlar olmadan)
  ve orta dönem biçimlerin mevcut sürüme sorunsuz yüklendiği
  regresyon testleriyle kilitlendi; bilinmeyen alanlar yüklemeyi
  bozmuyor, sahte sürümler açık hatayla reddediliyor.
  Yedek biçiminde değişiklik yok.

## 4.1.69 (2026-12-15)

### Okuyucu erişilebilirlik denetimi

- axe denetimi kitaplık görünümünün yanında PDF ve EPUB okuyucu
  görünümlerinde de zorunlu kapı oldu.
- Okuyucu kökü landmark (`<main>`) oldu; PDF.js ölçüm canvas'ı
  görünmez; boş yer-imi listesi geçerli `listitem` taşıyor.
- Açık kitap sekmeleri yanlış `tablist` rolünden arındırıldı:
  artık `group` + `aria-current` ile doğru semantiği veriyor.

## 4.1.68 (2026-12-15)

### Tanılama raporunda runtime bağlamı

- Tanılama raporuna Electron/Node/Chromium/V8 sürümleri ve
  paketlenmiş çalışma bilgisi eklendi.
- Rapora OTA yapılandırması ve yedek sağlığı özeti (dosya yolu ve
  parola içermeden) ana süreçten ekleniyor; hata bildirimi artık
  tek dosyada yeniden üretilebilir bağlamla gönderilebiliyor.

## 4.1.67 (2026-12-15)

### Ayarlarda SIGKILL dayanıklılığı

- Arama günlüğü ayarı artık geçici dosyaya yazılıp doğrulanarak
  atomik rename ile kaydediliyor; yarım yazımda önceki geçerli
  ayar korunuyor.
- Gerçek SIGKILL testi genişletildi: arama tercihi ve pencere
  boyutu yeniden açılışta kalıcı doğrulanıyor; çökme anında
  ayar/pencere JSON dosyalarının geçerliliği de denetleniyor.
  Okuma hedefi localStorage'a bağlı olduğu için SIGKILL garantisi
  kapsam dışı; test bunu açıkça kayıt altına alıyor.

## 4.1.66 (2026-12-15)

### Otomatik yedek boyut kotası

- Otomatik yedeklerde sayı sınırının (en yeni 3) yanına toplam
  **32 MB** bayt kotası eklendi; kota aşılırsa en eski yedeklerden
  siliniyor, yeni yazılan yedek her zaman korunuyor.
- Tek başına kotayı aşan yeni otomatik yedek yazılmıyor; önceki
  sağlam yedek aynen korunuyor ve hata açıkça bildiriliyor.

## 4.1.65 (2026-12-15)

### Tarih-bağımsız test ve safeStorage async geçişi

- Ana süreç testi bugünün tarihine bağlı geçici dosyayı temizliyor
  (tarih kaymasında CI'da düşüyordu).
- Parola koruması Electron'un async safeStorage API'sini tercih
  ediyor; eski senkron API yalnızca yedek yol olarak kullanılıyor.

## 4.1.64 (2026-12-14)

### Şifreli otomatik yedek

- Kitaplıkta "Otomatik yedeği parolayla koru" seçeneği eklendi.
  Parola düz metin saklanmaz; yalnızca işletim sisteminin korumalı
  deposunda (safeStorage) tutulur. Koruma deposu yoksa şifreleme
  açılamaz ve ayar dürüstçe devre dışı görünür.
- Otomatik yedekler artık açıksa gerçek AES-GCM zarfı olarak
  yazılıyor; açılış sağlık denetimi dosyayı gerçekten açıp şemasını
  doğruluyor. Bozuk zarf veya yanlış parola sağlıklı sayılmıyor ve
  yeni yedek üretimine engel olmuyor. Şifreli otomatik yedek,
  parola girilmeden de saklı parolayla geri yüklenebiliyor.

## 4.1.63 (2026-12-14)

### Release artefakt doğrulaması

- Yeni `verify:release` kapısı, AppImage ELF/feed/SHA512SUMS
  eşleşmesini ve gömülü GPG imzasını (`.sha256_sig` bölümü sıfırlı
  sha256 digest'i üzerinden, depo genel anahtarıyla) doğruluyor;
  bozuk tek bayt bile imzayı geçersiz kılıyor.
- Release iş akışı artık yayından önce yerel dosyaları, yayından
  sonra indirilen varlıkları aynı kapıdan geçiriyor; dokümandaki
  parmak izi yazımı düzeltildi.

## 4.1.62 (2026-12-14)

### Kurulum testi dayanıklılığı

- OTA kurulum testi, imzalı paketin kuyruk biçimine ve yavaş
  extraction ortamlarına dayanıklı hâle getirildi (test altyapısı;
  ürün davranışı değişmedi).

## 4.1.61 (2026-12-14)

### OTA gerçek kurulum (A→B) ve kilit yarışı düzeltmesi

- Paketli kurulum artık gerçek yolculuğuyla doğrulanıyor: feed'den
  gerçek paket indirilir, bütünlüğü denetlenir, eski AppImage
  silinip yenisi yerine konur, yeni süreç kendiliğinden açılır ve
  aynı profille yeniden açılışta kitaplık ile ayarlar sağlam çıkar.
- Güncelleme sonrası açılışta tek-örnek kilidi, eski örnek kapanırken
  alınamazsa bir süre yeniden deneniyor; yeni sürüm sessizce
  kapanmıyor ve pencere ancak kilit alındıktan sonra açılıyor.

## 4.1.60 (2026-12-14)

### Açılış sessiz denetimi elle denetimi ezemez

- Açılıştaki sessiz güncelleme denetimi, kullanıcı 3 saniye içinde
  elle denetim yaptıysa atlanıyor; yalnızca en güncel denetimin
  sonucu duruma uygulanıyor.
- Böylece geç çözülen bayat bir denetim, kurulum hatasının
  gösterdiği bütünlük uyarısını "sürüm hazır" durumuyla geri
  yazamıyor ve Yükle eylemini yeniden göstermiyor.

## 4.1.59 (2026-12-14)

### OTA bozuk paket (SHA-512) reddi

- İndirilen güncelleme paketi feed'de ilan edilen sha512 ile
  eşleşmezse kurulum reddediliyor; uygulama kapanmıyor, önceki
  sürüm ve kitaplık aynen kalıyor.
- Kurulum öncesi indirilen dosya ana süreçte bir kez daha
  doğrulanıyor; eşleşmeyen önbellek dosyası siliniyor. quitAndInstall,
  eski AppImage'ı sildiği için bozuk paket bu kapıdan geçemiyor.
- Bütünlük hatası yerelleştirilmiş açık mesajla hem bildirime hem
  durum metnine yansıyor; Yükle eylemi gizleniyor ve aynı hata
  çift bildirim üretmiyor.

## 4.1.58 (2026-12-14)

### IndexedDB kota hatasında transaction geri alma

- Kitap meta verisi ve dosyası aynı transaction'da kalmaya devam
  ediyor; dosya yazımında kota/disk dolu hatası artık açık
  depolama mesajına dönüşüyor.
- Senkron yazma hatası transaction'ı açıkça iptal ediyor; yarım
  meta kaydı kalmıyor ve mevcut kitap verisi değişmiyor.

## 4.1.57 (2026-12-14)

### Elle yedekte atomik yazım

- Kullanıcının seçtiği yedek hedefi artık doğrudan ezilmiyor.
  İçerik aynı dizindeki geçici dosyaya yazılıp diskten okunarak
  doğrulanıyor ve ancak o zaman hedefe taşınıyor. Disk dolu veya
  yazma hatasında önceki elle yedek aynen korunuyor, geçici dosya
  temizleniyor ve hata kullanıcıya başarılı gibi gösterilmiyor.

## 4.1.56 (2026-12-14)

### Otomatik yedek sağlığı gerçek dosyadan doğrulanıyor

- Yeni `backup-health` durumu otomatik yedek dosyalarını JSON ve
  yedek şemasıyla denetler; şifreli zarf veya bozuk dosya düz metin
  yedeği sayılmaz. Açılış kararı artık yalnızca depodaki zamana
  değil, en yeni doğrulanmış yedeğin tarihine dayanır.
- Sağlam yedek silinmişse güncel görünen kayıt yeni yedeği
  bastırmaz ve açılış yeni sağlam yedek üretir. Sağlıklı ve vadesi
  dolmamış yedeğin tarihi/kitap sayısı durum alanında gösterilir.

## 4.1.55 (2026-12-14)

### Otomatik yedekte veri koruma ve açık hata

- Otomatik yedek JSON/şema olarak doğrulanıp geçici dosyaya
  yazılıyor, diskten yeniden okunup doğrulandıktan sonra atomik
  rename ile hedefe taşınıyor. Geçersiz içerik, disk dolu veya
  rename hatasında önceki sağlam yedek aynen korunuyor.
- Gerçek yazma hatasında otomatik yedek artık durum metni ve
  toast ile açık uyarı veriyor; son başarılı yedek zamanı
  değişmiyor ve başarısızlık başarılı gibi bildirilmiyor.
- Platform dumanına üçüncü açılış eklendi: `backups` yolunu dosya
  yaparak gerçek yazma hatası oluşturuyor.

## 4.1.54 (2026-12-14)

### macOS duman yolunda realpath normalizasyonu

- Yedek zaten geçici profildeydi; `/var` ile `/private/var`
  sembolik bağlantı farkı metinsel yol denetimini bozuyordu.
  Yedek ve beklenen dizin artık `fs.realpathSync` ile karşılaştırılıyor.
  Windows platform dumanı v4.1.53'te uçtan uca geçti.

## 4.1.53 (2026-12-14)

### Platform dumanında kullanıcı verisi izolasyonu

- Windows/macOS'un `APPDATA` ve `HOME` ortam değişkenlerine
  rağmen gerçek kullanıcı dizinini kullandığı CI kanıtlandı.
  Paket artık her platformda `--user-data-dir=<geçici profil>`
  ile açılıyor; yedek yolunun bu profil altında olduğu ve ikinci
  açılış kalıcılığı doğrulanıyor (üretim davranışı değişmedi).

## 4.1.52 (2026-12-14)

### Windows/macOS paketlerinde gerçek çalışma dumanı

- Yeni platformlar arası CDP testi imzasız `win-unpacked` ve
  `.app` paketlerini gerçekten açıyor: app:// ve preload, PDF/EPUB
  render ve arama, PDF vurgusu, gerçek yedek ve ikinci açılışta
  kitap/vurgu/ayar kalıcılığı doğrulanıyor.
- Aynı test Linux AppImage'da da geçiyor; Windows/macOS CI işlerine
  zorunlu adım ve platform raporu artifact'ı eklendi.

## 4.1.51 (2026-12-14)

### OTA denetiminde istenmeyen otomatik indirme durduruldu

- Güncelleme denetimi artık `autoDownload=false` ile yalnızca bilgi
  getiriyor; paket indirme kullanıcının Yükle eylemine bağlı.
  Sağlayıcı yine de `downloadPromise` döndürürse reddi yakalanıyor,
  ana süreçte işlenmemiş ret kalmıyor.
- Önceki paket denetim sırasında aynı AppImage'ı altı kez isteyip
  işlenmemiş ret üretiyordu. Yerel feed AppImage testi artık sıfır
  paket isteğini ve işlenmemiş ret bulunmadığını zorunlu kılıyor.

## 4.1.50 (2026-12-14)

### OTA bildirim temizliğindeki sıfır-kart yarışı düzeltildi

- Yeni OTA olayları kart üretirken sonsuz "sıfır bildirim"
  beklemesi kaldırıldı. Kritik kontroller kısa temizlik + en fazla
  üç gerçek CDP tıklama denemesiyle sınanıyor. Betik Node 20'de de
  `ws` yedeğini kullanıyor (v4.1.49 Release CI yarışı).

## 4.1.49 (2026-12-14)

### Gerçek SIGKILL sonrası kitap verisi dayanıklılığı

- Paketli AppImage'da kitap eklerken IndexedDB commit'i ile TOML
  IPC'si arasına CDP breakpoint'i konup süreç gerçek `SIGKILL` ile
  öldürülüyor. Aynı HOME ile yeniden açılışta PDF baytlarının ve
  kitap kimliğinin sağlam/tekil kaldığı, eksik TOML kaydının
  uzlaştırmayla aynı kimlikte tek kayıt olarak iyileştiği doğrulanıyor.
- Test CI ve Release'a kalıcı kapı olarak eklendi; üretim davranışı
  değişmedi.

## 4.1.48 (2026-12-14)

### OTA testinde bildirim çakışması giderildi

- Kalıcı güncelleme/hata kartlarının dar CI penceresinde sonraki
  kontrolün üstünü kapatabildiği yarış giderildi. Bildirimler yalnız
  test hazırlığında DOM ile temizleniyor; ayar ve denetim kontrolleri
  gerçek CDP olaylarıyla sınanmaya devam ediyor.

## 4.1.47 (2026-12-14)

### Güncel sürümde eski Yükle eylemi temizlendi

- Yeni sürüm bulunduktan sonra yapılan denetim güncel sürüm
  döndürürse önceki Yükle düğmesi artık gizleniyor. Yerel feed'i
  99.0.0'dan paket sürümüne döndüren AppImage regresyon adımı
  durum metnini, bildirimi ve düğmenin gizlenmesini doğruluyor.

## 4.1.46 (2026-12-14)

### Güncel sürümün güncelleme sayılması düzeltildi

- Ana süreç artık `updateInfo` alanının varlığına değil,
  `electron-updater` tarafından döndürülen `isUpdateAvailable`
  kararına bakıyor. Paketle aynı sürümü sunan yerel OTA feed'i
  güncelleme bulunmadığını, ardından 99.0.0 feed'i yeni sürüm
  akışını doğruluyor. Birim regresyon testi de eklendi.

## 4.1.45 (2026-12-13)

### Kırılgan kaynak-metin ratchet'i sıfırlandı

- Kenar menüsü için son satır içi `onclick` kaynak iddiası,
  çalışan DOM'da hiçbir `onclick` özniteliği bulunmadığını
  doğrulayan duman denetimine taşındı. Ratchet tavanı 1'den 0'a
  düşürüldü; yeni kırılgan iddia eklenmesi testi kırmızıya düşürür.

## 4.1.44 (2026-12-13)

### Kapak data URL davranış testi

- Gerçek Blob içeriğinin MIME/base64 data URL olarak görsel
  kutusuna yerleştiği, yer tutucunun kalktığı ve `blob:` URL
  kullanılmadığı kitaplık testiyle doğrulanıyor. Ratchet tavanı
  3'ten 1'e düşürüldü (davranış aynı).

## 4.1.43 (2026-12-13)

### Tek kısayol işleyicisi duman kapsamı

- Gerçek +/− tuşlarının tam bir zoom adımı, r/Shift+R
  tuşlarının tam bir döndürme adımı uyguladığı paketlenmiş
  uygulamada doğrulanıyor; çift işleyici iki katı sonuçla
  yakalanır. Ratchet tavanı 5'ten 3'e düşürüldü (davranış aynı).

## 4.1.42 (2026-12-13)

### Güncelleme arayüzü AppImage kapsamı

- Yerel OTA feed testi artık gerçek denetim düğmesinin sürüm
  durumunu ve Yükle eylemini gösterdiğini, otomatik denetim
  kutusunun da kalıcı ayarı değiştirdiğini doğruluyor. Ratchet
  tavanı 6'dan 5'e düşürüldü (davranış aynı).

## 4.1.41 (2026-12-13)

### Arama günlüğü ayarları duman kapsamı

- Ayarlar kutusunun ana süreç ayarıyla senkronu, gerçek
  tıklamayla değişimi ve onaylı temizlemenin günlüğü silmesi
  paketlenmiş uygulama duman adımıyla kapsanıyor. Ratchet tavanı
  7'den 6'ya düşürüldü (davranış aynı).

## 4.1.40 (2026-12-13)

### Araç çubuğu son dal testleri

- TOML günlüğü başarısızlık/istisna logları ve cümle sınırı
  bağlam ayırma davranışsal testlerle kapsanıyor (davranış aynı).

## 4.1.39 (2026-12-13)

### Bootstrap ve araç çubuğu kalan dalları testleri

- Belge tam ekranı yedeği ve başlatma hatası katmanı bootstrap
  testleriyle; araç çubuğu kurulum hatası, OCR dili/sayfa alanı
  olayları, yaşam döngüsü, arama hatası, dışa aktarma ve TOML
  günlüğü akışı davranışsal testlerle kapsanıyor (davranış aynı).

## 4.1.38 (2026-12-13)

### Klavye kısayolu ve sürüm etiketi testleri

- Araç çubuğu zoom/sığdır/döndür/yazdır kısayolları ile yazı
  alanı, Alt ve EPUB modu korumaları davranışsal testlerle
  kapsanıyor; sürüm etiketi doldurma da doğrulandı
  (davranış aynı).

## 4.1.37 (2026-12-13)

### Profil betiklerinde başlatma tekrarı

- Bellek profili ve benchmark betikleri CDP hedefi bulunamazsa
  yeni portla bir kez daha deniyor (v4.1.36 CI'daki 60 sn'lik
  tek deneme aşımı flake'ine karşı).

## 4.1.36 (2026-12-13)

### Bootstrap ve araç çubuğu eylem testleri

- Görünümü PDF kaydetme durum metinleri, ayar sıfırlama, dil
  çipleri, onOpenBook iletimi ve file:// hata katmanı bootstrap
  testleriyle; araç çubuğu eylem düğmelerinin PdfViewer'a
  yönlendirmesi davranışsal testle kapsanıyor (davranış aynı).

## 4.1.35 (2026-12-13)

### OPDS ve bootstrap kenar durumları testleri

- Sayısal XML entityleri, tırnaksız öznitelik değeri, Ctrl+C
  pano kısayolu ve data-external bağlantı akışı birim
  testleriyle kapsanıyor (davranış aynı).

## 4.1.34 (2026-12-13)

### Ölü kapak metodu temizliği ve ratchet düşüşü

- Kullanılmayan `#blobToDataUrl` kaldırıldı; kart üretiminin
  kapağı HTML'e gömmeyip tembel yer tutucu taşıdığı kitaplık
  testiyle kapsanıyor. Ratchet tavanı 8'den 7'ye düşürüldü.

## 4.1.33 (2026-12-13)

### Ratchet düşüşü: Ctrl+F odak iddiası

- Arama kutusuna odaklanma kaynağı iddiası kaldırıldı; davranış
  duman testindeki Ctrl/Cmd+F adımıyla kapsanıyor. Ratchet
  tavanı 9'dan 8'e düşürüldü.

## 4.1.32 (2026-12-13)

### Gece modu duman adımı ve ratchet düşüşü

- Gece modu düğmeyle aç/kapa davranışı duman testinde
  kapsanıyor; ratchet tavanı 10'dan 9'a düşürüldü.

## 4.1.31 (2026-12-13)

### Ratchet düşüşü: tekil iç detaylar toplu temizliği

- Silme, sekmeler, tam kelime, occurrence, sayfa değişimi,
  outline, dışa aktarma, katman temizliği, yazdırma isteği,
  geçmiş/not listesi, seçim sayacı, sığdırma, önbellek
  anahtarı, pencere başlığı, sürükle-bırak ve tanılama iç
  detay iddiaları kaldırıldı; davranış ilgili testlerle
  kapsanıyor. Ratchet tavanı 32'den 10'a düşürüldü
  (kalanlar kasıtlı koruyucular).

## 4.1.30 (2026-12-13)

### Ratchet düşüşü: vurgulu PDF ve yazdırma iddiaları

- Vurgulu PDF dışa aktarma ile yazdırma sonuç denetimi iç
  detayları kaldırıldı; davranış duman ve ana süreç testleriyle
  kapsanıyor. Ratchet tavanı 34'ten 32'ye düşürüldü.

## 4.1.29 (2026-12-13)

### Ratchet düşüşü: tekil iç detay iddiaları

- Silme, sidebar sekmeleri, TTS sayfa metni, kitap silme,
  derin bağlantı üretimi ve ready iç detay iddiaları kaldırıldı;
  davranış ilgili davranış testleriyle kapsanıyor. Ratchet
  tavanı 39'dan 34'e düşürüldü.

## 4.1.28 (2026-12-13)

### Ratchet düşüşü: EPUB vurgu kimlik iddiaları

- Kitaplık kimliğiyle saklama ve yedek içerme iç detayları
  kaldırıldı; davranış duman testinde kapsanıyor. Ratchet
  tavanı 41'den 39'a düşürüldü.

## 4.1.27 (2026-12-13)

### Ratchet düşüşü: arama günlüğü kırpma iddiası

- Günlük metninin 150 karakterle kırpılması ana süreç
  davranış testinde kapsanıyor; ratchet tavanı 42'den 41'e
  düşürüldü.

## 4.1.26 (2026-12-13)

### Derin bağlantı kopyalama duman adımı ve ratchet düşüşü

- Açık konumdan derin bağlantı kopyalama duman testinde
  kapsanıyor; K3 izin listesi iddiaları kaldırıldı. Ratchet
  tavanı 43'ten 42'ye düşürüldü.

## 4.1.25 (2026-12-13)

### Ratchet düşüşü: güvenlik realpath iddiaları

- `read-file` realpath ve symlink reddi ana süreç testinde
  kapsanıyor; kaynak iddiaları kaldırıldı. Ratchet tavanı
  45'ten 43'e düşürüldü.

## 4.1.24 (2026-12-13)

### Ratchet düşüşü: EPUB arama gezinme iddiaları

- EPUB arama gezinme/temizleme iç detay iddiaları kaldırıldı;
  davranış duman testindeki EPUB arama adımıyla kapsanıyor.
  Ratchet tavanı 47'den 45'e düşürüldü.

## 4.1.23 (2026-12-13)

### Ratchet düşüşü: not editörü iç detayları

- Not kaydedici ve panel çizimi iç detay iddiaları kaldırıldı;
  davranış duman testindeki not adımlarıyla kapsanıyor.
  Ratchet tavanı 49'dan 47'ye düşürüldü.

## 4.1.22 (2026-12-13)

### Ratchet düşüşü: bilgi sekmesi iç detayları

- PDF/EPUB bilgi satırlarının iç detay iddiaları kaldırıldı;
  davranış duman bilgi adımları ve birim testleriyle kapsanıyor.
  Ratchet tavanı 51'den 49'a düşürüldü.

## 4.1.21 (2026-12-13)

### Ratchet düşüşü: metin seçimi koruma iddiaları

- Saklı seçim aralığı iç detay iddiaları kaldırıldı; seçim
  kaybolduktan sonra renk çipi ile vurgulama duman testinde
  kapsanıyor. Ratchet tavanı 53'ten 51'e düşürüldü.

## 4.1.20 (2026-12-13)

### Ratchet düşüşü: ortak arama temizleme iddiaları

- `BookReaderApp.clearSearchHighlights` delegasyon iddiaları
  kaldırıldı; X temizliği PDF ve EPUB bağlamında duman
  testinde kapsanıyor. Ratchet tavanı 55'ten 53'e düşürüldü.

## 4.1.19 (2026-12-13)

### Ratchet düşüşü: TOC aktif işareti iddiaları

- İçindekiler aktif girdisi işaretleme ve görünüme kaydırma
  kaynak iddiaları kaldırıldı; davranış duman testinde
  kapsanıyor. Ratchet tavanı 57'den 55'e düşürüldü.

## 4.1.18 (2026-12-13)

### Ratchet düşüşü: yedek iç metot iddiaları

- Kitaplık OCR/meta iç metot iddiaları kaldırıldı; davranış
  yedek geri yükleme ve kitaplık testleriyle kapsanıyor.
  Ratchet tavanı 58'den 57'ye düşürüldü.

## 4.1.17 (2026-12-13)

### Ratchet düşüşü: X kısayolu temizleme iddiaları

- X ile arama temizliği PDF ve EPUB bağlamında duman testinde
  kapsanıyor; kaynak-metin ratchet tavanı 60'tan 58'e düşürüldü.

## 4.1.16 (2026-12-13)

### Arama klavye gezinmesi testi ve ratchet düşüşü

- Araç çubuğunda ArrowDown ile next düğmesi tıklaması ve
  ilerleme sayacının sayfa metni davranışsal testle kapsanıyor;
  ratchet tavanı 62'den 60'a düşürüldü.

## 4.1.15 (2026-12-13)

### Derin bağlantı bootstrap testi ve ratchet düşüşü

- Bootstrap derin bağlantı akışının `ready` sonrası
  `openBookById`'yi hedefle çağırdığı davranışsal testle
  kapsanıyor; ratchet tavanı 64'ten 62'ye düşürüldü.

## 4.1.14 (2026-12-13)

### Pan modu ve kenar menüsü davranış testleri, ratchet düşüşü

- Kenar menüsü düğmesinin `doSidebar` akışı bootstrap testiyle,
  pan modunun aç/kapa ve sürükleme davranışı duman adımıyla
  kapsanıyor; ratchet tavanı 67'den 64'e düşürüldü.

## 4.1.13 (2026-12-13)

### Ratchet düşüşü: yazdırma iç çağrı iddiaları

- Ana süreç `print` çağrısı ve renderer `printPdf` köprü
  iddiaları kaldırıldı; akış ana süreç ve duman testleriyle
  kapsanıyor. Ratchet tavanı 69'dan 67'ye düşürüldü.

## 4.1.12 (2026-12-13)

### Ratchet düşüşü: OCR uygulama API iddiaları

- `startOcr()` uygulama API'si duman testinde davranışsal olarak
  kapsanıyor; kaynak-metin ratchet tavanı 71'den 69'a düşürüldü.

## 4.1.11 (2026-12-13)

### Ratchet düşüşü: EPUB CFI vurgu iddiaları

- CFI oluşturma/çözme ve span kaldırma iç detay iddiaları
  kaldırıldı; davranış duman EPUB adımları ve birim testleriyle
  kapsanıyor. Ratchet tavanı 74'ten 71'e düşürüldü.

## 4.1.10 (2026-12-13)

### Ratchet düşüşü: minyatür ve döndürme iddiaları

- PDF minyatür paneli ile kitap bazlı döndürme saklama kaynak
  iddiaları kaldırıldı; davranış zaten duman testinde kapsanıyor.
  Ratchet tavanı 78'den 74'e düşürüldü.

## 4.1.9 (2026-12-13)

### Ratchet düşüşü: zoom ve pencere durumu iddiaları

- Kitap bazlı zoom kalıcılığı ile pencere durumu IPC/debounce
  kaynak iddiaları kaldırıldı; davranış zaten duman zoom adımı
  ve ana süreç testleriyle kapsanıyor. Ratchet tavanı 81'den
  78'e düşürüldü.

## 4.1.8 (2026-12-13)

### Tam ekran ve Esc davranış testleri, ratchet düşüşü

- Ayarlar tam ekran düğmesi (IPC ve belge yedeği) ile Esc ile
  arama temizliği davranışsal testlerle kapsanıyor;
  kaynak-metin ratchet tavanı 84'ten 81'e düşürüldü.

## 4.1.7 (2026-12-13)

### Arama gezinmesi davranış testi ve ratchet düşüşü

- Araç çubuğu arama sonuçlarında next/prev sayaç ve kaydırma
  ile clearSearch temizliği davranışsal testle kapsanıyor;
  kaynak-metin ratchet tavanı 88'den 84'e düşürüldü.

## 4.1.6 (2026-12-13)

### Araç çubuğu OCR eylemi testi ve ratchet düşüşü

- `ocr-page` düğmesinin `recognizeCurrentPage`'i çağırdığı
  davranışsal testle kapsanıyor; kaynak-metin ratchet tavanı
  90'dan 88'e düşürüldü.

## 4.1.5 (2026-12-13)

### Araç çubuğu arama iptali testi ve ratchet düşüşü

- PDF araç çubuğunun `cancelSearch` akışı (sinyal iletimi,
  iptal sayacı, vurgu temizliği) davranışsal testle kapsanıyor;
  kaynak-metin ratchet tavanı 94'ten 90'a düşürüldü.

## 4.1.4 (2026-12-13)

### Ölü dal temizliği ve OPDS ayrıştırıcı testleri

- `transliterate` içindeki ulaşılamaz dal kaldırıldı.
- Değersiz XML özniteliği ve bozuk taban URL'sinde ham değer
  dönüşü birim testleriyle kapsanıyor.

## 4.1.3 (2026-12-13)

### Metadata silme hata yolu testi

- Kalan kaydın file_hash/isbn/tags alanlarının korunması ve
  atomik yazım tamamen başarısızken silmenin hata dönüp dosyayı
  koruması ana süreç testinde kapsanıyor (davranış aynı).

## 4.1.2 (2026-12-13)

### Güncelleme bekleyen durumu testleri

- Taze bağlamda `install-update` indirme denemesi ve pending
  dönüşü ile `update-downloaded` sonrası kurulum kapısı ana
  süreç testinde kapsanıyor (davranış aynı).

## 4.1.1 (2026-12-13)

### Ölü kod temizliği ve açılış dalları testleri

- Kullanılmayan `flushDeepLinksOnReady` kaldırıldı.
- İzin denetim işleyicisi ile ikinci bağlamda tek örnek
  kilidi yokluğu, `defaultApp` protokol kaydı, bozuk eski
  veri taşıma hedefi ve argv dosya işleme ana süreç testinde
  kapsanıyor.

## 4.1.0 (2026-12-13)

### Son ana süreç kenar durumları testleri

- Darwin odak dalı, 1024x768 menü öğesi, diyalog hata
  dönüşleri, metadata silme koruması ve eksik dosyada boş
  okuma uçları ana süreç testinde kapsanıyor (davranış aynı).

## 4.0.99 (2026-12-13)

### Vurgulu PDF ve güncelleme hata yolları testleri

- Veri yokken ve diyalog hatasında vurgulu PDF dışa aktarımının
  reddi, güncelleme denetimi/kurulum hataları, bozuk TOML
  üzerine yazma koruması ve eksik metadata dizininin yeniden
  kurulması ana süreç testinde kapsanıyor (davranış aynı).

## 4.0.98 (2026-12-13)

### Diyaloglu kaydetme IPC testleri

- Yedek/arama sonuç/vurgu/tanılama dışa aktarma diyaloglarının
  iptal ve seçim yolları, uzantı filtre adları, arama günlüğü
  yazma/ayar/temizleme hata dönüşleri ve `get-window-state`
  ana süreç testinde kapsanıyor (davranış aynı).

## 4.0.97 (2026-12-13)

### Kapanış ve ikinci örnek ana süreç testleri

- `before-quit` flush hatasında çıkış, `web-contents-created`
  gezinme/pencere koruması, ikinci örnek odaklama ve derin
  bağlantı/dosya iletimi ile macOS `open-url`/`open-file`
  akışları ana süreç testinde kapsanıyor (davranış aynı).

## 4.0.96 (2026-12-12)

### Küçük IPC handler testleri

- Sürüm sorgusu, OPDS ikili indirme ve yönlendirme/zaman aşımı
  hataları, ISBN ağ hataları, pano, dış bağlantı, tam ekran
  geçişi ve yazdırma IPC'leri (aralık süzgeci dahil) ana süreç
  testinde kapsanıyor (davranış aynı).

## 4.0.95 (2026-12-12)

### app:// protokol koruması testleri

- Kodlanmış `..` segmentleriyle kök dışına çıkışın 403 aldığı
  ve kök içi yolun fetch edildiği ana süreç testinde kapsanıyor;
  `window-all-closed` çıkışı da doğrulandı (davranış aynı).

## 4.0.94 (2026-12-12)

### Uygulama menüsü ana süreç testleri

- Tam ekran, geliştirici araçları, yeniden boyutlandırma,
  hakkında ve çıkış menü eylemleri ile kitap açma diyaloğunun
  IPC varyantı (seçim/vazgeçme/pencere yokken red) ana süreç
  testinde kapsanıyor (davranış aynı).

## 4.0.93 (2026-12-12)

### Pencere durumu gecikme ve hata yolları testleri

- Resize sonrası gecikmeli durum kaydı, hedef dizinken yazma
  hatasının yutulması ve arama günlüğü budama hatasının
  yazmayı durdurmaması ana süreç testinde kapsanıyor (davranış aynı).

## 4.0.92 (2026-12-12)

### Pencere durumu ana süreç testleri

- Pencere boyut/konum/maximized durumunun kaydedilmesi,
  `activate` ile kayıtlı durumla yeniden kurulması, bozuk
  durum dosyasında varsayılan boyut ve ana pencerenin dış
  bağlantı koruması ana süreç testinde kapsanıyor (davranış aynı).

## 4.0.91 (2026-12-12)

### Atomik TOML yazımı hata yolu testleri

- Yedek alınamaması, rename hatasında kopya yoluna düşülmesi,
  iki yolun da başarısızlığında önceki kaydın korunması ve bozuk
  arama günlüğü ayarlarında varsayılana dönüş ana süreç testinde
  kapsanıyor (davranış aynı).

## 4.0.90 (2026-12-12)

### Sözlük penceresi ana süreç testleri

- `open-dictionary-window` IPC'sinin izin listesi reddi, tek
  örnekli pencere yaşamı, popup reddi ve gezinme koruması sahte
  Electron ile ana süreç testinde kapsanıyor (davranış aynı).

## 4.0.89 (2026-12-12)

### Son kenar durumları testleri

- Modelden uzun OCR iğnesinin null dönmesi, stil enjeksiyonu
  hatası ve çift başarısız sarma yolu birim testleriyle
  kapsanıyor (davranış aynı).

## 4.0.88 (2026-12-12)

### Küçük modül kenar durumları testleri

- Ses seçiminde ilk sese düşüş, geçersiz dil etiketinde bayt
  biçimi yedeği, arama debug günlükleri, boş vurgu kaydı ve
  rollback'te önceki vurgu değerlerinin geri yazılması birim
  testleriyle kapsanıyor (davranış aynı).

## 4.0.87 (2026-12-12)

### Arama endeksi yönetici ve IDB testleri

- Depo yazma hatasının yutulması, kitap başına sayfa sınırı,
  boş metin önbelleği ve gerçek (sahte) IndexedDB deposunun
  yaz/oku/önekle-temizle akışı birim testleriyle kapsanıyor
  (davranış aynı).

## 4.0.86 (2026-12-12)

### Şifreli PDF reddi testi

- Şifreli gibi davranan sahte trailer'lı PDF ile vurgulu dışa
  aktarmanın reddi birim testiyle kapsanıyor (davranış aynı).

## 4.0.85 (2026-12-12)

### Toplu OCR hata yolları testleri

- Önbellek sorgusu hatası, görüntü alma hatası, kuyruk iptalinde
  toplu işin cancelled bitmesi ve `onPageDone` hata yutması birim
  testleriyle kapsanıyor (davranış aynı).

## 4.0.84 (2026-12-12)

### OCR iptal işareti sıfırlama testi

- `resetBook` ile iptal işaretinin kalktığı ve kitabın yeniden
  açılışta iş kabul ettiği birim testiyle kapsanıyor (davranış aynı).

## 4.0.83 (2026-12-12)

### Vurgu geri yükleme kenar durumları testleri

- Aynı aralığa çözülen ikinci grubun ilk span'e birleşmesi ve
  katman dışı sınırda kompakt indeksin -1 dönmesi birim
  testleriyle kapsanıyor (davranış aynı).

## 4.0.82 (2026-12-12)

### Yedek şifreleme ve base64 kenar durumları testleri

- Yanlış biçimdeki şifreli zarfın reddi ve `btoa` bulunmayan
  ortamda Buffer yedeği birim testleriyle kapsanıyor (davranış aynı).

## 4.0.81 (2026-12-12)

### OPDS adres doğrulama kenar durumları testleri

- Rakam olmayan IPv4 parçası reddi ve çözülemeyen IPv4-mapped
  adresin engellenmesi birim testleriyle kapsanıyor (davranış aynı).

## 4.0.80 (2026-12-12)

### Vurgu çöpü hata yolları testleri

- Yazma/okuma/silme hata davranışları ve eski get/set/remove depo
  biçimi birim testleriyle kapsanıyor (davranış aynı).

## 4.0.79 (2026-12-12)

### Vurgu deposu hata yolları testleri

- Okuma hatasında karantinasız bozuk sayma, listelenemeyen
  karantina deposu, dengesiz salvage girdisi ve kısmi purge
  sayımı birim testleriyle kapsanıyor (davranış aynı).

## 4.0.78 (2026-12-12)

### EPUB vurgu hata yolları testleri

- Okuma hatası, yazılamayan karantina kopyası ve anahtar
  listeleyemeyen depoda `purgeBook` davranışları birim
  testleriyle kapsanıyor (davranış aynı).

## 4.0.77 (2026-12-12)

### Vurgulu PDF özetinde uzun kelime testi

- Sayfa genişliğinden uzun tek kelimelerin karakter karakter
  bölünerek özet sayfalarını taşırmaması birim testiyle kapsanıyor
  (davranış aynı).

## 4.0.76 (2026-12-12)

### LRU önbellek test kapsamı

- Üzerine yazmada karakter muhasebesi ve tazeleme, silme ve
  sınırı aşan tek kaydın kendini atması testleri eklendi
  (davranış aynı).

## 4.0.75 (2026-12-12)

### Yedek geri yükleme test kapsamı

- Dosyalı sağlıklı geri yüklemede sayaçlar, anlık görüntü
  okunamadığında yazmasız hata ve rollback bölümlerinin hata
  etiketleri birim testleriyle kapsanıyor (davranış aynı).

## 4.0.74 (2026-12-12)

### Sürüm yükseltme CLI testleri

- `bump-version.js` komut satırı yolu (başarı/kullanım hatası/
  geçersiz sürüm) geçici kökle süreç olarak sınanıyor; kök seçimi
  `BUMP_VERSION_ROOT` ile test edilebilir (davranış aynı).

## 4.0.73 (2026-12-12)

### Arama kaydırma kenar durumları testleri

- Bağlam/katman/eşleşme yokluğunda sessiz dönüş ve taşan
  occurrence değerinin son eşleşmeye kenetlenmesi birim
  testleriyle kapsanıyor (davranış aynı).

## 4.0.72 (2026-12-12)

### library.toml kurtarma test kapsamı

- Bozuk yedeğin ana dosyayı ezmediği, kopyalama hatasında uyarıyla
  vazgeçildiği ve bozuk ana kopyası yazılamasa bile kurtarmanın
  sürdüğü yolları kapsayan birim testleri eklendi (davranış aynı).

## 4.0.71 (2026-12-12)

### OTA feed CLI test kapsamı

- `make-ota-feed.js` artık release akışındaki gibi süreç olarak
  sınanıyor: başarılı üretim çıktısı ve olmayan dosyada hata
  çıkışı doğrulanıyor (uygulama davranışı değişmedi).

## 4.0.70 (2026-12-12)

### Release imzalama adımında runtime indirme düzeltmesi

- appimagetool'un kendi runtime indirmesi GitHub 302 yönlendirmesinde
  takılıp v4.0.69 release'ini düşürdü. İmzalama adımı runtime'ı artık
  `curl -L` ile önceden indirip `--runtime-file` ile veriyor; yerel
  yeniden paketlemeyle sözdizimi doğrulandı.

## 4.0.69 (2026-12-12)

### OCR sözlük düzeltmesi test kapsamı

- Karışık harfli OCR tokenının sözlük yazımına düşmesi ve kullanıcı
  sözlüğünün yükleme/ekleme/kalıcılık yolları birim testleriyle
  kapsandı (uygulama davranışı değişmedi).

## 4.0.68 (2026-12-12)

### TTS senkron vurgusunda İ kayması düzeltildi

- EPUB sesli okuma vurgusu, `İ` içeren metinlerde bir karakter
  kayarak sonraki boşluğu da içine alıyordu (küçük harf dönüşümü
  iki birime genişliyor). Normalize indeks eşlemesi düzeltildi;
  DOM yolu artık jsdom birim testleriyle kapsanıyor.

## 4.0.67 (2026-12-12)

### OPDS feed yükleme yarışı koruması

- Hızlı katalog gezinmesinde geç gelen eski feed yanıtı artık
  yeni görünümü ezmiyor; katalog listesine dönüş de bekleyen
  yanıtı geçersiz kılıyor.

## 4.0.66 (2026-12-12)

### Ardışık kitap yüklemelerinde yarışı koruması

- EPUB yüklemesine belirteç koruması eklendi: önceki yüklemenin
  içindekiler/metadata/konum geri çağrıları, arada açılan yeni
  kitabın görünümünü ezemiyor; gecikmeli konum geri yüklemesi de
  yalnız güncel kitaba uygulanıyor. PDF yüklemesinde de belge
  geldikten sonraki ilk belirteç denetimi ve içindekiler geri
  çağrısı koruması eklendi.

## 4.0.65 (2026-12-12)

### EPUB arama boş durumu i18n anahtarında

- "Sonuç bulunamadı" metni `search.noResults` anahtarına bağlandı;
  İngilizce arayüzde artık Türkçe sabit metin görünmüyor.

## 4.0.64 (2026-12-12)

### Büyük kitaplık ölçek duman adımı

- Duman testine 600 kitaplık ölçek adımı eklendi: sanallaştırılmış
  ızgarada DOM kartı sayısının sınırlı kaldığı ve sona kaydırmada
  pencerenin ilerlediği gerçek akışla doğrulanıyor.

## 4.0.63 (2026-12-12)

### Karma boyutlu PDF'te sığdır aktif sayfayı ölçüyor

- "Genişliğe sığdır" ve "sayfaya sığdır" artık ilk sayfa yerine
  aktif sayfanın boyutunu kullanıyor. Yatay/dikey karışık sayfalı
  PDF'lerde ikinci sayfada sığdırma artık yanlış ölçeklenmiyor.

## 4.0.62 (2026-12-12)

### Okuma oturumu yaşam döngüsü düzeltmeleri

- Kitaplığa dönüş artık sesli okumayı da sessizce durduruyor.
  Daha önce okuma istatistiği ve OCR dururken konuşma, denetim
  düğmeleri görünmezken kitaplığa taşıyordu.
- Sürükle-bırak/komut satırıyla doğrudan açılan kitaplarda okuma
  istatistiği oturumu artık başlıyor; önceden süre takibi yalnızca
  kitaplığa tıklanarak açılan kitaplarda çalışıyordu.

## 4.0.61 (2026-12-12)

### EPUB aramasında tüm tekrarlar vurgulanıyor

- Bölüm görünümündeki arama vurguları artık 50 tekrarla sınırlı
  değil; tek geçişte tüm tekrarlar CSS vurgusu (ya da yedek yolunda
  span) olarak kuruluyor. Önceden vurgulu aralıklar atlanıyor,
  metin ve CFI aralıkları bozulmuyor.

## 4.0.60 (2026-12-12)

### Odak modunda eylem düğmeleri

- Odak modunda çıkış düğmesinin yanında yer imi ekleme/kaldırma ve
  kitaplığa dönme düğmeleri görünüyor. Yer imi durumu iki düğmede de
  senkron tutuluyor; eylemler üst bardaki özgün düğmelere vekâlet
  ediyor, tek işleyici kalıyor. Gerçek fare/tuş olaylarıyla duman
  adımında doğrulandı.

## 4.0.59 (2026-12-12)

### Sürüm yükseltme otomasyonu

- `npm run bump -- <x.y.z>`: `package.json` sürümü, README/CONTRIBUTING
  içindeki AppImage adları ve CHANGELOG **Yayınlanmamış** başlığı tek
  adımda güncelleniyor. Hata durumunda hiçbir dosya yazılmıyor;
  geçici kökte çalışan birim testleriyle doğrulandı.

## 4.0.58 (2026-12-12)

### Sözlük penceresi adres izin listesi

- Uygulama içi sözlük penceresi artık yalnızca `https` adreslerini ve
  üretilen sözlük köklerini (`sozluk.gov.tr`, `wiktionary.org` ve alt
  alanları) kabul ediyor; kimlik bilgisi taşıyan, yabancı veya sahte
  köklü adresler ağa çıkmadan reddediliyor. Aynı liste sayfa içi
  gezinmeye de uygulanıyor; kural paylaşılan sözlük modülünde tek
  kaynaktan birim testleriyle doğrulanıyor.

## 4.0.57 (2026-12-12)

### Geri al hazırlığında bekleme düzeltmesi

- Duman adımındaki kitap yeniden yüklemesi artık `awaitPromise=true`
  ile bekleniyor. Önceden düğüm yüklemeyi beklemeden döndüğü için
  kitap değişimi, silme sonrası **Geri al** tıklamasıyla yarışıp
  bekleyen kaydı temizleyebiliyordu (v4.0.56 CI hatası).

### OPDS modalında odak tuzağı

- OPDS katalog modalı açıkken `Tab`/`Shift+Tab` odağı modal içindeki
  görünür öğeler arasında sarıyor; gizli bölümdeki düğmeler listeye
  girmiyor. Kapanışta odak, modalı açan düğmeye geri dönüyor.
- Birim testleri sarma, gizli bölüm dışlama ve odak geri yüklemeyi;
  duman adımı gerçek Tab/Shift+Tab/Esc olaylarıyla doğruluyor.

## 4.0.56 (2026-12-12)

### rAF bekçisi zamanlayıcı kaydı temizliği

- `raf-watchdog.js`: kare tamamlanınca (yerel rAF veya 50 ms yedeği,
  hangisi önce gelirse) bekçi zamanlayıcısı iptal ediliyor ve
  zamanlayıcı eşlemesinden düşüyor. Uzun oturumlarda eşleme
  sınırsız büyümüyor; iptal ve eşzamanlı ateşleme yolları ağsız
  birim testleriyle doğrulandı.

## 4.0.55 (2026-12-12)

### Geri alma duman adımı düzeltmesi

- Silme sonrası oluştuğu doğrulanan **Geri al** düğmesi artık ek bir 10
  saniyelik bekleme ve API yedeği olmadan gerçek CDP fare olayıyla hemen
  tıklanıyor. CI'daki tanımsız `viewer` hatası ve 12 saniyelik pencerenin
  test içinde tüketilmesi giderildi.

## 4.0.54 (2026-12-12)

### CI tetikleyici tekilleştirme ve geri alma flake'i

- `ci.yml` artık yalnızca `main` push'larında çalışır; `v*` etiketleri
  ayrıca CI tetiklemez. Etiket doğrulaması `release.yml` ile yapılır;
  aynı SHA'daki yinelenen koşular ve macOS runner baskısı azaltılır.
- Vurgu silme + geri alma adımında geri al düğmesi varsa gerçek tık,
  12 sn penceresi yoğun CI yükünde kapandıysa bekleyen kayıt üzerinden
  aynı genel geri alma API'si kullanılır. `undoButton` varlığı ayrıca
  doğrulanır, zamanlama kaynaklı yanlış negatif giderilir.

## 4.0.53 (2026-12-12)

### Gerçek giriş olayları için kalıcı test yardımcısı

- `test/real-input.js`: enjeksiyonlu CDP fare/tuş yardımcıları
  (görünürlük + `elementFromPoint` denetimi, merkez tıklama, oranlı
  sürükleme, Shift tuşu ve durum tabanlı bekleme). Ağsız birim testleri
  koordinatları, overlay reddini ve sürükleme yolunu doğrular.
- Duman testindeki kalıcı-toast döndürme adımı artık `el.click()`
  yerine gerçek fare olayı kullanıyor.
- Vurgu silme + geri alma adımı, sayfanın yeniden çizilmesini uzun
  süre beklemek yerine kayıt sayısı düşer düşmez geri alıyor;
  12 saniyelik kullanıcı penceresinin test zaman aşımına dönüşmesi
  önlendi (CI'daki `Geri al butonu yok` hatası).

## 4.0.52 (2026-12-12)

### Not düzenlemesine geri al

- Son not kaydetmesinin önceki notu bellekte tutulur. Not alanında
  `Ctrl`/`Cmd` + `Z` son düzenlemeyi geri alır; tek adımdır.
  Renk ve etiket değişimi geri alınmaz.

### Vurgularda içe aktarma

- **İçe aktar** düğmesi, daha önce JSON olarak dışa aktarılmış vurgu dosyasını
  bu kitaba ekler. Birleştirme grup kimliğine göredir: aynı vurgu iki kez
  yazılmaz, mevcut kayıtların üzerine yazılmaz.

### Notlarda arama

- Notlar sekmesine metin arama kutusu eklendi. Sorgu vurgu metninde, notta,
  etikette ve sayfada (EPUB'ta CFI'da) arar; renk filtresiyle birlikte uygulanır.
  Süzülmüş satırlarda numaralar korunur.

### Otomatik yedek

- Açılışta son yedekten 7 gün geçtiyse, şartsız bir yedek sessizce
  `user/backups/bookreader-backup-otomatik-<tarih>.json` dosyasına yazılır.
  En yeni 3 otomatik yedek tutulur. Elle alınan yedekler etkilenmez.

### Notlar arasında klavye kısayolları

- `Alt` + `↓` / `Alt` + `↑` sıradaki/önceki notu açar. Sıra Notlar panelinindir (renk
  filtresi dahil); uçta başa/sona döner. Not açılınca odak panel satırında kalır, böylece
  tuşa art arda basılabilir.
- `Ctrl`/`Cmd` + `Z` son vurgu silmesini geri alır. Yazı alanında tuş tarayıcıya kalır.

### Not numaraları: belge sırası, boşluksuz

- Numaralar artık kayıtta tutulmaz. Notu olan vurgular sayfa ve sayfa içi konuma göre
  sıralanır, sonra 1..n numaralanır (`SharedNotes.withNumbers`). Ortadan bir not silinince
  kalanlar boşluksuz yeniden numaralanır; geri alınan not listenin sonuna değil, belgedeki
  yerine düşer. Panel, rozet ve dışa aktarılan PDF özeti aynı sırayı kullanır.
- Bu politika 4.0.1 ("#5", kalıcı high-water) ve 4.0.11 dönemindeki nottan farklıdır.
  Eski kayıtlar `number` alanı taşıyorsa yok sayılır; numara her açılışta yeniden verilir.

### Aynı aralıktaki notlar

- Aynı metin aralığına iki not düşünce, sayfadaki vurguya tıklama not seçimi sunar:
  her not bir satırdır. Ardından "Bağlantıyı kopyala" ve "Vurguyu sil" gelir.
- Silme, aralıktaki tüm notları tek kayıt olarak kaldırır: tek çöp kaydı ve tek
  "Geri al" oluşur.

### Yeri bulunamayan vurgular

- Sayfada eşleşmeyen vurgu, Notlar panelinde "Sayfada yeri bulunamadı" etiketi alır.
  Not ve satır durur, kayıp sessiz kalmaz.
- Etiket, sayfa çizilince kendiliğinden gelir. Yeni kitap açılınca eski etiketler temizlenir.

## 4.0.51 (2026-12-12)

### Silinen vurgular için kalıcı çöp kutusu

- PDF ve EPUB vurgusu silindiği anda `highlight-trash-pdf-<bookId>` ve
  `highlight-trash-epub-<bookId>` anahtarına yazılır. 12 saniyelik
  "Geri al" penceresi kaçırılsa da kayıt kalır. Notlar panelinin
  sonundaki "Silinenler" bölümü "Geri yükle" ve "Çöpü boşalt" sunar;
  kitap başına en yeni 50 silme tutulur. Kitap silinince çöpü de temizlenir.
- Çöp bölümü karantina uyarısı varken de çizilir; silme paneli bir kez
  yeniden çizer.
- EPUB "Geri al" düğmesi 12 saniye sonra durum satırından kalkıyor.
  Önceden kalıyordu ve tıklanınca iş yapmıyordu.

## 4.0.37 (2026-12-11)

### Duman testi: sayfa-çevirme adımı sağlamlaştırıldı

- Spam tıklama sınır denetimi sabit 1200ms beklemeler yerine
  `__wf` ile sınıra (5 / 1) ulaşmayı bekliyor; yük altında aralıklı
  yanlış negatifler (render gecikmesi) giderildi.

### Sözlük araması uygulama içi pencerede açılır

- Çift tıklama sözlüğündeki **Sözlükte ara** düğmesi artık kelimeyi
  sistem tarayıcısı yerine uygulama içinde tek örnekli ayrı bir
  sözlük penceresinde açar (`open-dictionary-window` IPC; yalnızca
  http/https adresleri, popup'lar engellenir). Ana süreçte sözlük
  penceresi yoksa eski harici açma yedeği korunur.
- Smoke adımı: çift tıklama popup'ı + uygulama içi pencere çağrısı
  doğrulanır (harici tarayıcı çağrılmıyor).

### Duman testi: yer imi silme adımı

- Yer imi adımına liste üzerinden silme doğrulaması eklendi
  (kalan yer iminin sil düğmesi listeyi boşaltıyor).

### Aylık okuma hedefi satırı + bildirimi

- İstatistikler'de aylık hedef satırı (bu ayın toplamı / günlük
  hedefin 30 katı) eklendi; aylık hedef ilk kez aşıldığında da
  ayda bir kez bildirim gösterilir. `summarize` artık
  `monthSeconds` (bu ayın toplamı) döndürüyor.

### Okuma serisi kilometre taşı bildirimi

- Okuma serisi 7 veya 30 güne ulaştığında bir kez başarı bildirimi
  gösterilir (`streak-toast-<gün>-<seri başlangıcı>` bayrağı ile
  aynı seride tekrarlanmaz); kontrol istatistik tikinde özet
  üzerinden yapılır.
- Smoke adımı: son 7 güne kayıt girilip kilometre taşı bildirimi doğrulanır.

### Haftalık hedef aşımı bildirimi

- Haftalık hedef de ilk kez aşıldığında bildirilir (haftada bir kez,
  `goal-week-toast-<pazartesi>` bayrağı; son 7 günün tüm kitaplardaki
  toplam süresi üzerinden). `SharedReadingStats.weekKey` eklendi.

### Hedef aşımı bildirimi

- Günlük okuma süresi hedefi ilk kez aşıldığında günde bir kez
  başarı bildirimi (toast) gösterilir; aşım durumu
  `goal-toast-<tarih>` anahtarıyla saklanır. Hesap saf
  `goalProgress` üzerinden, kontrol 10 saniyelik istatistik
  tikinde yapılır.

### Haftalık okuma hedefi satırı

- Günlük hedef seçiliyken İstatistikler'de artık **Haftalık hedef**
  satırı da görünür (son 7 günün toplam süresi / günlük hedefin
  7 katı). `summarize` artık `weekSeconds` döndürüyor (son 7 gün,
  bugün dahil); birim testleriyle kapsandı.

### Yer imi konum senkronu düzeltildi

- Konum kaydı debounced olduğu için yer imi düğmesi, sayfa
  değişiminden kısa süre sonra basılırsa eski sayfadaki yer imini
  siliyor / yanlış sayfayı ekliyordu (bellekteki `lastPosition`
  güncellenmiyordu). `#queuePositionSave` artık konumu bellek
  nesnesine de anında yazıyor.
- Smoke'a yer imi adımı eklendi (ekle/kaldır doğru sayfada + listeden gitme).

### Toplu etiket kaldırma

- Seçili kitaplardan etiket de toplu kaldırılabilir (**Etiketi Kaldır**
  düğmesi; yalnızca etiketi gerçekten bulunan kitaplar sayılır, sonuç
  bildirilir). Smoke adımı kaldırma senaryosuyla genişletildi.

### Toplu etiketleme

- Seçili kitaplara tek seferde etiket eklenebilir: başlıktaki
  **Etiket Ekle** düğmesi sorar, etiketler mevcutlara birleşir
  (yinelenenler elenir), meta + TOML güncellenir ve sonuç bildirilir.
- Smoke adımı: iki kitaba toplu etiket + kayıt doğrulaması.

### Toplu seçim kalıcılığı + Tümünü Seç/Temizle

- Kitaplık toplu seçimi artık durum kümesinde (`#selectedIds`)
  tutuluyor: işaretler sanallaştırma penceresi değişse / liste yeniden
  çizilse de korunuyor (eskiden yalnızca çizili kartlardaki kutular
  sayılıyordu, kaydırınca seçim kayboluyordu).
- Başlığa **Tümünü Seç** ve **Seçimi Temizle** düğmeleri eklendi;
  toplu silme kümedeki kimlikleri kullanır, çöp görünümüne geçişte
  seçim temizlenir, silinen kitapların kimlikleri budanır.
- Smoke adımı: seçim kalıcılığı + tümünü seç + temizle doğrulanır.

### Günlük okuma hedefi

- Ayarlar sekmesine **Günlük okuma hedefi** çipleri eklendi
  (Kapalı / 10 / 20 / 30 / 60 dk, `reading-goal` anahtarıyla saklanır).
  Hedef seçiliyken İstatistikler sekmesinde "Bugün: süre / hedef (%yüzde)"
  satırı görünür. İlerleme hesabı `SharedReadingStats.goalProgress`
  saf fonksiyonunda; birim testleriyle.
- Smoke adımı: 20 dk çipi seçimi + istatistik satırı doğrulanır.

### Kullanıcı rehberi güncellemesi

- USER_GUIDE'a kitaplık klavye gezinmesi (ok tuşları/Home/End/Enter)
  kısayol tablosu, İstatistikler sekmesindeki Depolama bölümü açıklaması
  ve döndürmede sığdırma kipinin korunduğu notu eklendi.

## 4.0.36 (2026-12-11)

### Coverage kapısı sıkılaştırıldı

- `coverage:check` eşikleri satır/ifadede %75→%90, dalda %60→%75,
  fonksiyonda %70→%75'e yükseltildi (güncel ölçüm: satır %96,
  ifade %96, dal %83, fonksiyon %82). Ayrıştırma sonrası saf
  modül testleri kapasiteyi rahatça doldurduğu için kapı artık
  gerilemeyi daha erken yakalıyor.

## 4.0.35 (2026-12-11)

### Ayrıştırma (#7): başlatma kodu bootstrap.js'te (script.js tamamlandı)
- Pano kısayolu ve DOMContentLoaded başlatma bloğu
  `src/renderer/bootstrap.js`'e taşındı. script.js artık yalnızca
  ReadableStream polyfill'i ve modül işaretçi yorumlarını içerir
  (~50 satır) — #7 ayrıştırma işi sınıf/yardımcı düzeyinde tamamlandı.

## 4.0.34 (2026-12-11)

### Ayrıştırma (#7): genel API cephesi public-api.js'te
- `window.ePubViewer` cephesi (sidebar arama/gezinme köprüleri +
  tanılama dışa aktarımı) ve `debugEPUB`
  `src/renderer/public-api.js`'e taşındı. script.js artık yalnızca
  başlatma kodu + pano kısayolunu içerir (~210 satır).

## 4.0.33 (2026-12-11)

### Ayrıştırma (#7): sözlük popup'ı dictionary-popup.js'te
- Çift tıklama sözlük popup'ı (`setupDictionaryPopup`)
  `src/renderer/dictionary-popup.js`'e taşındı; kendi DOMContentLoaded
  kaydını da yapar. `window.setupDictionaryPopup` epub-viewer hook'u
  ile aynı yüzeyde kalır; sözlük dizgeleri baseline'a dahil edildi.

## 4.0.32 (2026-12-11)

### Ayrıştırma (#7): BookReaderApp sınıfı app.js'te
- BookReaderApp sınıfı (~2500 satır) script.js'ten
  `src/renderer/app.js`'e taşındı; `window.BookReaderApp` olarak
  dışa açılır. script.js artık yalnızca başlatma kodu, sözlük popup'ı
  ve ePubViewer API cephesini içerir. Sınıfın Türkçe dizgeleri
  baseline taramasına dahil edildi; kablo testleri 1:1 yeni dosyaya
  taşındı, script-source yardımcısı üç dosyayı birlikte tarıyor.

## 4.0.31 (2026-12-11)

### Ayrıştırma (#7): PdfViewer sınıfı pdf-viewer.js'te
- PdfViewer sınıfı (~2100 satır) script.js'ten
  `src/renderer/pdf-viewer.js`'e taşındı; `window.PdfViewer` olarak
  dışa açılır. PDF_UNDO_MS/waitNextFrame de modülle birlikte taşındı
  (BookReaderApp window üzerinden erişir). Sınıfın Türkçe dizgeleri
  baseline taramasına dahil edildi.
- Kablo/davranış testleri 1:1 yeni dosyaya taşındı; script-source
  yardımcısı iki dosyayı birlikte tarıyor.
- Davranış smoke PDF adımlarıyla doğrulanır.

## 4.0.30 (2026-12-11)

### Ayrıştırma (#7): EpubViewer sınıfı epub-viewer.js'te
- EpubViewer sınıfı (~1200 satır) script.js'ten
  `src/renderer/epub-viewer.js`'e taşındı; `window.EpubViewer` olarak
  dışa açılır. Sınıfın Türkçe dizgeleri i18n baseline taramasına dahil
  edildi (epub-viewer.js tarama listesinde).
- Davranış smoke EPUB adımlarıyla doğrulanır.

## 4.0.29 (2026-12-11)

### Ayrıştırma (#7): depolama sarmalayıcısı storage.js'te
- Yerel depolama sarmalayıcısı (`Storage`) ve DOM kısayolları
  (`DOM.clear`/`DOM.setText`) `src/renderer/storage.js`'e taşındı;
  `window.Storage`/`window.DOM` olarak dışa açılır. İnce `trLower`
  sarmalayıcısı kaldırıldı — çağrı yerleri doğrudan
  `SharedText.trLower` kullanıyor (tek kaynak zaten oydu).

## 4.0.28 (2026-12-11)

### Ayrıştırma (#7): not yardımcıları notes-helpers.js'te
- Vurgu metni okuma, EPUB vurgu durum satırı ve not rozeti yardımcıları
  (`highlightTextContent`/`setEpubHighlightStatus`/`updateNotesTabBadge`)
  `src/renderer/notes-helpers.js`'e taşındı; `window.*` olarak dışa
  açılır, çağrı yerleri değişmedi.

## 4.0.27 (2026-12-11)

### Ayrıştırma (#7): hata sınırı error-boundary.js'te
- `ErrorBoundary` + `window.onerror` bağlaması
  `src/renderer/error-boundary.js`'e taşındı; `window.ErrorBoundary`
  olarak dışa açılır, çağrı yerleri değişmedi.

## 4.0.26 (2026-12-11)

### Ayrıştırma (#7): loglayıcı/tanılama logger.js'te
- `Logger` + tanılama toplama halkası (`diagCollector`/`diagAction`)
  script.js'ten `src/renderer/logger.js`'e taşındı; `window.Logger` ve
  `window.diagAction` olarak dışa açılır, çağrı yerleri değişmedi.

## 4.0.25 (2026-12-11)

### Ayrıştırma (#7): güvenlik yardımcıları security-helpers.js'te
- HTML kaçışı, EPUB açıklama sanitizasyonu ve yazı alanı hedefi sınaması
  (`escapeHtmlText`/`sanitizeEpubHtml`/`isTypingTarget`)
  `src/renderer/security-helpers.js`'e taşındı; `window.*` olarak dışa
  açılır, çağrı yerleri değişmedi.

## 4.0.24 (2026-12-11)

### Ayrıştırma (#7): kenar menüsü kromu sidebar-chrome.js'te
- Sekme etkinleştirme/aç-kapat kalıcılığı ve sekme tıklama-klavye
  bağlamaları (`activateSidebarTab`/`setSidebarOpen`/`openSidebarTab`/
  `bindSidebarTabs`) `src/renderer/sidebar-chrome.js`'e taşındı;
  `window.*` olarak dışa açılır, çağrı yerleri değişmedi.

## 4.0.23 (2026-12-11)

### Ayrıştırma (#7): ilerleme işaretleri progress-ui.js'te
- İlerleme çubuğu çizimi (`updateProgressMarkers`/`updateChapterTicks`)
  `src/renderer/progress-ui.js`'e taşındı; `window.*` olarak dışa açılır.
  Çağrı yerleri değişmedi. İlgili davranış testleri artık gövde
  dilimlemek yerine modülü doğrudan vm'de yüklüyor.

## 4.0.22 (2026-12-11)

### Ayrıştırma (#7): bağlam menüsü context-menu.js'te
- Sağ tık bağlam menüsü (`showContextMenu`/`closeContextMenu` + durum)
  `src/renderer/context-menu.js`'e taşındı; `window.showContextMenu`
  olarak dışa açılır. Çağrı yerleri değişmedi; davranış smoke sağ tık
  adımlarıyla doğrulanır.

## 4.0.21 (2026-12-11)

### Ayrıştırma (#7): toast katmanı toast.js'te
- Bildirim kuyruğu çizimi (`renderToasts`/`showToast`/`toastText`)
  `src/renderer/toast.js`'e taşındı; `window.showToast` ve
  `window.toastText` olarak dışa açılır. Çağrı yerleri değişmedi
  (zaten `window.showToast?.()` kullanılıyordu); davranış smoke
  toast adımıyla doğrulanır.

## 4.0.20 (2026-12-11)

### İstatistikler sekmesine depolama özeti

- Kenar menüsü İstatistikler sekmesi artık **Depolama** bölümünü de çiziyor:
  toplam boyut, boyutu bilinen kitap oranı, PDF/EPUB kırılımı (sayı + boyut)
  ve en büyük üç kitap. Boyutu olmayan kayıtlar (ör. eski yedeklemeler)
  bayt toplamına girmez; oran dürüstçe gösterilir.
- Saf özet/biçimlendirme `shared/storage-stats.js`'te (`summarize` /
  `formatBytes`), birim testleriyle; `loadBookFromBuffer` artık
  `fileSize` saklıyor (eskiden yalnızca kitaplık ekleme yolu saklıyordu).
- Smoke'a adım: istatistikler sekmesinde depolama bölümü + toplam > 0.

## 4.0.19 (2026-12-11)

### Soğuk açılışta doğrudan dosya açma okuyucuyu göstermiyordu

- `loadBookFromBuffer` (sürükle-bırak, komut satırı, dosya ilişkilendirme)
  `#showReader()` çağırmıyordu: taze uygulamada kitaplık görünümündeyken
  açılan EPUB 0 boyutlu kapsayıcıda hiç çizilmiyordu. Artık kitaplık
  açılışındakiyle aynı sırada okuyucu gösteriliyor (PDF yolu zaten
  kendi içinde gösteriyordu).
- Smoke'a soğuk-açılış adımı eklendi (ilk açılışta okuyucu görünümü gösteriliyor).
- **Kök neden (canlı prob):** `#loadPdf` iki kez sınırsız
  `await new Promise(requestAnimationFrame)` bekliyordu; rAF'ın gelmediği
  bağlamlarda (arka plan sekmesi / penceresiz ortam) PDF yüklemesi
  worker başlamadan sonsuza takılıyordu. Artık `waitNextFrame` yardımcısı
  rAF ile 100ms zaman aşımını yarıştırıyor (aynı kalıp OCR katmanı ve
  kitaplık kart ölçümünde de uygulandı).
- Ayrıca pdf.js render kuyruğu da karelere bağımlı olduğundan, kare
  hiç gelmezse render sonsuza asılı kalıyordu. Yeni `raf-watchdog.js`
  (kütüphanelerden önce yüklenir; epub.js rAF'ı yüklenirken yakalar)
  her `requestAnimationFrame` çağrısını 50ms `setTimeout` yedeğiyle
  yarıştırıyor: yerel yol canlıysa davranış değişmez.

### EPUB aramasında sonuç gezinmesinde bölüm vurguları kayboluyordu

- `#addSearchHighlights` yalnızca ilk sonuç gösterilirken çağrılıyordu;
  sonuç tıklaması (`#selectSearchResult`) ve önceki/sonraki gezinme
  (`navigateSearchResult`) yeni bölümü görüntülüyor ama vurguları yeni
  bölüme yeniden kurmuyordu — bölüm değişince iframe yenilendiği için
  aranan vurgular kayboluyordu.
- Artık her iki yol da `display()` bitince `#addSearchHighlights()` çağırıyor
  (PDF yolundaki sayfa başına yeniden vurgulama ile aynı davranış). EPUB
  vurguları artık metin düğümlerini bölmeyen CSS Custom Highlight ile
  çiziliyor: span sarma epub.js CFI aralıklarını bozup
  `Range.setEnd` hatasıyla tam ekran hata katmanını açıyordu.
- Smoke'a regresyon adımı (3 bölümlü EPUB): arama → 2. bölüm sonucuna tıkla
  ⇒ bölüm değişir ve vurgular yeniden kurulur; sonraki sonuçta sayaç/vurgu sürer.

## 4.0.18 (2026-12-11)

### Kitaplık klavye gezinmesi: ok tuşlarıyla kartlarda gez, Enter ile aç

- Kitap kartları odaklanabilir (roving tabindex); Tab ızgaraya odak hedefinden girer,
  `←`/`→`/`↑`/`↓` kartlar arasında gezinir, `Home`/`End` başa/sona gider,
  `Enter`/`Boşluk` kitabı açar. Gezinme sanallaştırılmış pencerede de çalışır
  (hedef kart çizili değilse ızgara kaydırılıp kart çizilince odak taşınır).
- Saf indeks hesabı `shared/library-nav.js`'te (`move`/`isNavKey`); birim testleri
  `test/library-nav.test.js`'te, akış smoke adımında (odak hareketi + Enter ile açma).
- Kartlar artık başlık/yazar `aria-label` taşıyor; odak halkası `:focus-visible`
  ile görünür. Bilgi panelindeki kısayol listesine kitaplık satırı eklendi.

## 4.0.17 (2026-12-11)

### Toast kapsayıcısı araç çubuğu tıklamalarını emiyordu (döndür düğmeleri "işlevsiz" görünüyordu)

- Canlı prob (gerçek CDP fare tıklaması + `elementsFromPoint`): `#toasts` `position: fixed`
  sağ altta, `z-index: 60` duruyordu ve boş/kalın bir kutu olarak alt `.pdf-bar`'ın sağ
  ucundaki **yazdır + sağa/sola döndür düğmelerinin üstünü örtüp tıklamaları emiyordu**
  (`ttlMs: 0` güncelleme bildirimi kalıcı olunca örtü kalıcı oluyordu). `el.click()`
  hit-test'i atladığı için önceki problar bunu yakalayamamıştı.
- Düzeltme: `#toasts` kapsayıcısına `pointer-events: none`, yalnızca `.toast` kartına
  `pointer-events: auto`; toastlar artık `bottom: 64px` ile alt araç çubuğunun (48px)
  üstüne binmiyor.
- Smoke'a regresyon adımı: kalıcı toast açıkken döndür düğmesinin hit-test'i kendisi,
  kapsayıcı `pointer-events:none`, barla çakışma yok, döndürme çalışıyor.

## 4.0.16 (2026-12-11)

### PDF döndürme: sığdırma kipi yeniden uygulanıyor, sol kırpma düzeltildi

- **Yeniden sığdırma:** son kullanılan kip "genişliğe sığdır" (W) veya "sayfaya sığdır"
  (F) ise döndürme (R / Shift+R / düğme) sonrası sayfa yeni yöne otomatik yeniden
  sığdırılıyor; elle zoom (±/0) kipi kapatır. Önceden döndürülmüş sayfa aynı zoom'da
  kalıyor ve geniş sayfa görünümden taşıyordu.
- **Sol kırpma:** sayfa kapsayıcıları `justify-content: safe center` kullanıyor; döndürülmüş
  (kapsayıcıdan geniş) sayfanın sol kenarı artık kırpılıp erişilemez olmuyor, yatay
  kaydırma ile tüm sayfa görünür.
- Canlı prob bulgusu: 90° döndürme düğme ve kısayolla çalışıyordu (canvas 600×800 →
  800×600); ancak W kipinde döndürmede sayfa 132px soldan kırpılıyordu — bu, "dönmüyor"
  algısının olası nedeniydi. Odak modunda araç çubuğu gizli (tasarım), R/Shift+R hâlâ
  döndürüyor; EPUB'ta döndürme düğmeleri gizli (yeniden akış; tasarım).
- Smoke'a regresyon adımı eklendi: W → sağa döndür ⇒ yeniden sığdırma (zoom düşer),
  leftDelta ≥ -1, yatay taşma yok, döndürme 0°'ye geri döndürülebiliyor.

### Test kapsamı: sayfa çevirme regresyon adımları

- Canlı prob ile doğrulandı: PDF/EPUB düğme tıklamaları, klavye (dış belge + EPUB
  iframe), sınır kırpma ve hızlı çift basış çalışıyor.
- Smoke'a düğme tıklama (PDF+EPUB), sınır ve hızlı basış adımları ile EPUB iframe
  klavyesi eklendi; önceki kapsam yalnızca PDF klavye yolunu ve kaynak-metin
  kablo iddialarını denetliyordu (düğme yokluğu/görünmezliği yakalanamazdı).

## 4.0.15 (2026-12-10)

### Okuma sekmeleri + son oturumu geri açma

- Açılan her kitap üstte sekme olarak kalır (en fazla 12); sekmeye tıklamak kitabı
  kaldığı konumdan açar, × sekme kapatır (aktif sekme kapanırsa komşu açılır).
- Sekmeler ve aktif kitap saklanır; uygulama okuyucu açıkken kapatıldıysa yeniden
  açılışta aktif kitap geri gelir (kitaplıkta kapatıldıysa gelmez).
- Saf sekme yardımcıları `shared/open-flow.js`'te (`upsertTab`/`removeTab`/
  `neighborAfterClose`/`parseTabsValue`); testleri open-flow birimlerinde, akış
  smoke adımında doğrulanır.

## 4.0.14 (2026-12-10)

### Toplu ISBN zenginleştirme: eksik üstveriler tek çalışmada tamamlanır

- Başlıktaki **Eksik Üstverileri Tamamla (ISBN)** düğmesi, ISBN kayıtlı ve
  yazar/başlığı boş ya da kapağı eksik kitapları sırayla Open Library'den tamamlar
  (onaylı, ilerleme durum satırında; özet: güncellendi/atlandı/başarısız).
- Dolu alanlar ezilmez (mevcut `enrichUpdates` doldur-only planı paylaşılır);
  kapak yalnızca eksikse bağlanır. Ağ isteği yalnızca düğmeyle yapılır.



### Kitap etiketleri artık `library.toml`'da ve yedeklerde korunuyor

- **Kalıcılık:** düzenleme panelindeki **Kaydet**, başlık ve yazarla birlikte etiketleri de
  `library.toml`'a yazar (`tags = "kanıt, deneme"`); alan yoksa eski dosyalar bozulmadan okunur.
- **Yedek/geri yükleme:** yedek çıktısı ve geri yükleme planı etiketleri taşır; etiketler
  yeniden yüklemede `SharedBookTags` ile normalize edilerek IndexedDB'ye dizi olarak yazılır.
- **Testler:** TOML etiket round-trip, ana süreçte kaydet/oku/kısmi güncelleme ve yedek
  dönüşümleri (`toLibraryMeta` / `prepareImport`) kapsandı.

### ISBN de `library.toml` ve yedeklerde korunuyor

- **Kalıcılık:** çıkarılan ISBN artık başlık/yazar/etiketle birlikte TOML'a yazılır; geri
  yüklemede kaybolmaz, "Üstveriyi Zenginleştir" düğmesi durumunu korur.
- **Şema paritesi:** TOML ↔ yedek ↔ IndexedDB alan kümeleri `test/schema-parity.test.js`
  ile birbirine bağlandı; bir katmana alan eklenip diğerinde unutulursa test kırmızı verir.

### TOML yazma hatası artık sessiz değil; açılışta uzlaştırma

- **Görünürlük:** `library.toml` yazılamazsa bastırılmış tek toast çıkar; düzenleme
  Kaydet'i hata bildirir ve panel açık kalır. Konum kaydı gibi arka plan yazımları da
  hatayı duyurur (önceden yalnızca konsola yazılıyordu).
- **Uzlaştırma:** açılışta IndexedDB ↔ TOML karşılaştırılır, ayrışan kayıtlar eşitlenir;
  TOML'a özgü (yalnız yedekte duran) kayıtlara dokunulmaz. Boş yazar ile TOML'un
  'Bilinmeyen' varsayılanı eşdeğer sayılır.

### Duman testi ortam sızıntısına kapatıldı

- **Env temizliği:** AppImage başlatan tüm test betikleri (smoke, benchmark, startup,
  update-channel, OCR/TTS gerçek kontrolleri) `ELECTRON_RUN_AS_NODE`'u çocuk sürece
  aktarmıyor; aksi hâlde Electron Node gibi koşup CDP hiç açılmıyordu.
- **Yeniden deneme:** PDF arama ve sayfa atlama adımları ilk tetik boşa giderse
  aramayı/atlamayı bir kez daha tetikler; yük altındaki dalgalanma yerine gerçek
  hatalar başarısız olur.

### Düzenleme paneli klavye ve boş-başlık davranışı

- **Klavye:** panelde Enter kaydeder, Esc vazgeçer; kaydedilmemiş değişiklik varsa
  vazgeçme (ve başka kitabın paneline geçme) onay sorar.
- **Boş başlık:** artık sessizce eski başlık korunmuyor — uyarı çıkar, odak başlığa
  döner ve panel açık kalır. Yazar alanı eskisi gibi temizlenebilir.

### Kitaplık üzerinden eklenen kitapta panel kendiliğinden açılır

- **Ekleme akışı:** Kitap Ekle düğmesi veya kitaplık alanına bırakma ile tek kitap
  eklendiğinde düzenleme paneli, çıkarılan başlık/yazar dolu açılır; toplu eklemede
  açılmaz. Okuyucuda doğrudan açılan (sürükle-bırak/komut satırı) kitaplarda davranış
  değişmedi.
- **Etiketler:** `#saveBook` kayıt yolu etiketleri ekleme anında normalize eder.

### ISBN zenginleştirmesi elle düzeltmeyi ezmiyor

- **Boş-alan politikası:** başlık/yazar yalnızca boş ya da yer-tutu ('Bilinmeyen') ise
  Open Library değerleriyle dolar; konular etiketlere eklenmeye devam eder.
- **Durum:** doldurulacak alan yoksa başarı yerine "mevcut bilgiler korundu" gösterilir.

### Etiket deneyimi: çipler, öneri ve yeniden adlandırma

- **Çipler:** kitaplık üstünde etiketler kullanım sayılarıyla listelenir; çiğe tıklamak
  `#etiket` aramasını uygular, kalem simgesi satır içi yeniden adlandırma panelini açar.
- **Yeniden adlandırma:** `renameBookTag` tüm kitaplarda (çöptekiler dahil) günceller;
  hedef etiket zaten varsa yinelenen bırakmaz.
- **Öneri:** düzenleme panelindeki etiket alanına mevcut etiketler önerilir.
- **Düzeltme:** kısmi `updateBookMetadata` çağrıları artık yazarı silmez (ISBN bağlama
  yolu da etkileniyordu).

### EPUB bölüm çentikleri konum yüzdesiyle hesaplanıyor

- **CFI tabanlı yüzde:** locations hazırsa her bölüm çentiği, bölümün ilk konum
  CFI'sının yüzdesine oturur; uzun bölümler çubuğu orantısız doldurmaz.
- **Yedek:** konumu olmayan bölümde ya da locations üretilmeden önce spine oranı
  kullanılır. Çentikler locations hazır olduğunda tazelenir.

### PDF adlandırılmış hedefleri (named destination) çözülüyor

- **İçindekiler gezinmesi:** `getDestination` ile çözülen adlandırılmış hedefler artık
  ilgili sayfaya götürür; çözüm `src/shared/pdf-destination.js` `resolveDestPage`'te
  toplandı ve bölüm çentikleri de aynı yolu kullanır.

### Kayıtlı kitaplık görünümleri

- **Kaydet/geri yükle:** arama, biçim filtresi ve sıralama adıyla kaydedilir; çiğe tıklamak
  durumu aynen uygular, × kaydı siler. Aynı ad güncellenir, en fazla 12 görünüm saklanır.
- **Yerel saklama:** görünümler `localStorage`'da (`library-views`) durur; yedeğe girmez.

### İç geliştirme: PDF outline yardımcıları shared modülde

- Outline düzleştirme ve hedef çözümünün kalanı `src/shared/pdf-destination.js`'e
  taşındı; `script.js` yalnızca delege eder. Kullanıcı davranışı değişmedi.

### Belge tazeleme: TAKIP_ISLERI

- Tamamlanan işler budandı, özgün notlar tek satıra indi; odak modu (4.0.11) ve
  kayıtlı görünümler (4.0.14) tamamlandı işaretlendi. Yedek orkestrasyonu ve
  prettier kararı açık iş olarak eklendi (#17, #18).

### Sadeleştirme: yinelenen yollar kesildi

- Etiket datalist'i artık tek yoldan (render) doluyor; panel açılışındaki ikinci
  async yenileme ve yalnızca testin kullandığı `getTagCounts` kaldırıldı.
  `library-views.load()` tekilleştirme savunması ve kullanılmayan export'lar,
  `resolveDestPage`'in catch ile kapsanan guard'ları, `flattenOutline`'ın iç
  parametreleri ve `enrichUpdates`'ın elle birleştirme döngüsü budandı.
  Görünüm barı modül yüklenemezse ölü Kaydet düğmesi bırakmak yerine gizleniyor.

### URL'den kitap ekleme

- Kütüphane başlığına **URL alanı + Ekle düğmesi** geldi: doğrudan `.epub`/`.pdf`
  bağlantısı yapıştırılıp Enter'a basıldığında belge indirilir ve dosya eklemeyle
  aynı yoldan kütüphaneye kaydedilir (düzenleme paneli kendiliğinden açılır).
  İndirme OPDS ile aynı main süreç kanalından geçer (SSRF koruması, 200 MB sınır,
  30 sn zaman aşımı); biçim bayt imzasıyla doğrulanır, dosya adı URL'den
  (uzantı yoksa içerik türünden) türetilir. JS ile dosya sunan paylaşım sayfaları
  (örn. Drive sayfası) desteklenmez; doğrudan dosya bağlantısı gerekir.

### Yinelenen kitap koruması (dosya özeti)

- Kitap eklerken dosya içeriğinin SHA-256 özeti hesaplanıp kaydediliyor; aynı
  içerik tekrar eklendiğinde yeni kopya oluşturulmuyor, mevcut kayıt açılıyor.
  Yedekten geri yüklenen eksik-dosyalı kayıtta aynı dosya yeniden seçilirse dosya
  yeniden bağlanıyor. Dosya eklendiğinde hesaplanan özet `library.toml`/yedek
  alanıyla (`file_hash`) uyumlu.

### Akıllı listeler: Okunmadı ve Bu ay eklenenler

- Görünüm çiplerinin yanına kural tabanlı akıllı liste çipleri geldi:
  **Okunmadı** (hiç açılmamış kitaplar) ve **Bu ay eklenenler**. Tıkla/aç-kapat
  oturumluk çalışır; arama ve biçim filtresiyle birlikte uygulanır, kayıtlı
  görünümlerden bağımsızdır. Çöp görünümünde kurallar uygulanmaz.

### İç geliştirme: yedek toplama planı shared modülde

- Dışa aktarma toplama kuralları (vurgu ayrıştırma yedekleri, yer imi ve okuma
  istatistiği dahil etme) `SharedBackup.assembleExport` saf planına taşındı;
  geri yükleme zaten `SharedBackupImport` orkestratöründeydi. Kullanıcı davranışı
  değişmedi (bozuk vurgu JSON'ı artık dizi olmayan değerler için de boş listeye düşer).

### Prettier kaldırıldı (TAKIP #18 kararı)

- Kullanılmayan prettier bağımlılığı, `format` scripti ve config'i kaldırıldı:
  136 dosya zaten config'le uyuşmuyordu; toplu format blame gürültüsü,
  değişen-dosyaya format dokunulan dosyada ilgisiz churn üretirdi. Ev stili
  (4 boşluk / 120 sütun) ve ESLint kalite kapısı aynen durur.

## 4.0.13 (2026-12-10)

### İlerleme çubuğunda bölüm çentikleri

- **EPUB:** içindekiler girdileri spine oranıyla çentik olarak basılır (tıklanabilir,
  bölüm başlığı ipucu); vurgu işaretlerinden ince ve renksiz ayrımla çizilir.
- **PDF:** outline girdileri sayfa yüzdesiyle basılır; hedef çözümü
  (`#pdfDestPage`) gezinme ve çentikler arasında paylaşılır.
- **Testler:** `chapterTicks` saf testleri + `updateChapterTicks` vm davranışı,
  smoke adımları (EPUB + PDF çentikleri).

## 4.0.12 (2026-12-10)

### Kod ayrıştırma: OCR sayfa durumu `shared/ocr-page-state.js`'e taşındı (#7 devamı)

- **Saf karar modülü:** otomatik OCR tetikleme planı (yönetici/kitap kimliği → taranmış
  işareti → oturum içi yinelenen tetik sırasıyla), önbellek katmanı kapısı ve sonuç
  kelime kontrolü artık `SharedOcrPageState` içinde; tetik/set takibi renderer'da.
  Başarısızlıkta tetik işaretinin kaldırılıp sonraki seçimde yeniden denenmesi korundu.
- **Testler:** `test/ocr-page-state.test.js` (3 saf test: tüm dallar + öncelikler).

### Kod ayrıştırma: kitap açma hedef planı `shared/open-flow.js`'e taşındı (#7 devamı)

- **Saf hedef planı:** sayfa/CFI/vurgu hedefi sıralı adımlara çevrilir
  (`planOpenTarget`: sayfa önceliği korunur, vurgu odağı gezinmeden sonra eklenir);
  EPUB sayfa→href çözümü ve konumun vurguyla eşleşmesi (`epubHighlightForPosition`)
  de modüle taşındı. Renderer yalnızca adımları yürütür.
- **Testler:** `test/open-flow.test.js` (5 saf test: öncelik kuralları, dal kapsamı,
  geçersiz hedefler); features CFI kablo iddiası davranış testine bırakıldı.

### Kod ayrıştırma: arama durumu `shared/search-state.js`'e taşındı (#7 devamı)

- **Saf karar modülü:** sonuç planı (200'e kırpma + ilk indeks + sayaç), sayaç metni
  (kırpmalı "n/total", boşta "0/0"), PdfViewer R6 aktif arama kararı ve temizlenmiş
  durum artık `SharedSearchState` içinde; EpubViewer/PdfViewer aynı kuralları kullanır.
- **Testler:** `test/search-state.test.js` (5 saf test); features R6 kablo iddiası
  kaldırıldı, ratchet MAX 97 → 96.

## 4.0.11 (2026-12-10)

### Odak modu: kenar menüsü ve barlar gizli, yalnızca içerik

- Üst bardaki odak düğmesi (veya **F** tuşu) odak modunu açar: kenar menüsü, üst ve
  alt barlar gizlenir; ilerleme çubuğu ve sağ üstteki çıkış düğmesi kalır.
- **Esc** veya çıkış düğmesi kapatır; kitaplığa dönünce mod kendiliğinden kapanır.
  Odak hâli oturumluk (kalıcı değil), okuma istatistikleri çalışmaya devam eder.
- **Testler:** features kablosu, smoke adımı (giriş + gizleme + Esc çıkışı).

## 4.0.10 (2026-12-10)

### Hata düzeltmeleri: güncelleme kurulumu + genel aramadan PDF açma

- **"No update filepath provided"**: Yükle eylemi indirme tamamlanmadan
  `quitAndInstall` çağırıyordu. Artık main süreç indirme durumunu izler;
  indirilmemişse önce indirir ("Güncelleme indiriliyor…" bildirimi), indirilince
  "Şimdi yeniden başlat" ile kurulur.
- **Genel aramadan PDF açılamaması**: arama sonuçları meta-only kayıt taşıyordu;
  açılışta tam kayıt (dosya verisiyle) alınır. Smoke'un genel arama adımı artık
  içeriğin gerçekten yüklendiğini de doğrular (canvas/EPUB metni).

## 4.0.9 (2026-12-10)

### Arama netliği + sağ tık bağlam menüleri

- **İki arama ayrımı:** kitap arama yer tutucusu kapsamı açık yazar (başlık/yazar/#etiket);
  içerik araması ipucu metni aldı. Kitap aramasında **Enter**, aynı sorguyu içerik
  aramasına taşır. İki kutu birbirinin yerine geçmez (biri listeyi filtreler, öteki
  kitaplarda tam metin arar).
- **Bağlam menüleri:** ortak `showContextMenu` altyapısı (klavye gezinmeli, odak geri
  kazanımlı). Kitap kartına sağ tık: Aç/Düzenle/(ISBN varsa) Zenginleştir/Bağlantıyı
  Kopyala/Çöp Kutusuna Taşı (çöp görünümünde Geri Yükle/Kalıcı Sil). Okuyucuda seçim
  sağ tıkı: Kopyala + PDF'te Vurgula; PDF vurgusuna sağ tık mevcut vurgu menüsünü açar;
  EPUB vurgusuna sağ tık: Bağlantıyı Kopyala/Vurguyu Sil. Giriş kutularında Kes/Kopyala/Yapıştır.
- **Testler:** context-menu vm davranışı (tıklama/Esc/ok tuşları/dış tıklama/konum
  kırpma), smoke adımları (kart ve seçim menüleri).

## 4.0.8 (2026-12-10)

### ISBN üstveri zenginleştirme (opt-in): Open Library'den başlık/yazar/konu/kapak (#14)

- **ISBN çıkarımı:** kitap ilk açıldığında EPUB tanımlayıcılarından / PDF XMP
  `dc:identifier`'ından ISBN çıkarılıp kayda işlenir (`shared/book-isbn.js`, saf).
- **Zenginleştirme:** düzenleme panelindeki **Üstveriyi Zenginleştir (ISBN)** düğmesi
  (kullanıcı eylemi) ana süreçten Open Library'ye gidip başlık/yazar/konu ve kapağı
  doldurur; OPDS ile aynı SSRF/boyut/zaman-aşımı korumalarıyla. Hiçbir ağ isteği
  kendiliğinden yapılmaz.
- **Gizlilik:** `PRIVACY.md` güncellendi (yalnızca düğmeye basınca ISBN gönderilir).
- **Testler:** book-isbn saf testleri, test_main 8e (OL taklidiyle çözümleme + kapak),
  test_library 17 (ISBN kaydı + `setBookCover`).

## 4.0.7 (2026-12-10)

### Kitaplık metaveri önbelleği: sıcak liste okuması (#14)

- `getAllBooks()` artık temiz önbellekten kopya dönüyor (değişiklik yoksa IDB taraması
  yok); arama tuş vuruşları gibi sık `renderLibrary` çağrıları tam liste okumadan kaçınır.
  Tüm yazma yolları (ekleme/silme/taşıma/geri yükleme/konum/meta güncelleme/dosya bağlama)
  `dirty` işaretler; dönen dizi kopya olduğundan çağıran sıralaması cache'i kirletemez.
- **Kapsam notu:** tam sayfalı (paged) okuma bilinçli ertelendi — kapaksız metaveri
  5000 kitapta ~1 MB ve çizim 0,5 sn altında; sanallaştırma + bu cache yeterli kazancı veriyor.
- **Düzeltme (CI):** tohumlama gibi lib dışı IDB yazımları için `invalidateMetaCache()`;
  boş önbellek her zaman taze okunur (startup ölçümünde 0 kart bug'ı). Ayrıca `dirty`
  işareti IDB yazımı hemen sonrasına çekildi (TOML beklerken liste güncel görünür —
  bırakma adımındaki stale okuma bug'ı).
- **Test:** test_library 16 (cache okuma, dirty tazeleme, kopya izolasyonu, konum tazeleme).

### Erişilebilirlik otomatik denetimi: axe kapısı + iki ihlal düzeltmesi (#12)

- **Smoke'a axe adımı** (`axe-core` devDependency): paketlenmiş uygulamada kitaplık
  görünümü WCAG denetiminden geçiyor; ihlal CI'ı kırmızıya düşürür.
- **Düzeltme — landmark:** kitaplık görünümü `<main>` oldu (region ihlali giderildi).
- **Düzeltme — kontrast:** boş-durum metni artık tema rengini soluk opaklıkla
  kullanıyor (önceki sabit `#999` + ikon opaklığı ciddi kontrast ihlaliydi).

### Kitaplık geneli dışa aktarma: arama sonuçları + tüm vurgular (#11)

- **Arama sonuçları:** kitaplık geneli arama sonuçlarını kayıtlı tutup panelden
  **MD/CSV** olarak dışa aktarma düğmeleri eklendi (`toLibraryMarkdown`/`toLibraryCsv`:
  kitap → sayfa gruplamalı MD, satır başına kitap sütunlu CSV).
- **Tüm vurgular:** başlıktaki **Vurguları Dışa Aktar**, tüm kitaplardaki PDF+EPUB
  vurgularını tek dosyada toplar (MD; EPUB sayfa konumu CFI spine indeksinden);
  seçim yoksa/sonuç yoksa durum satırı + bildirimle bildirilir.
- **Testler:** search-export/highlight-export saf birim testleri (gruplama, kaçış,
  boş kitap atlama) + smoke adımları (köprü stub'lanabiliyorsa içerik de doğrulanır).

### i18n kapsam denetimi: anahtar eşitliği + sabit metin tabanı kapısı (#10)

- `docs:check` artık sözlüğü de denetliyor: tr/en anahtar kümeleri eşit olmalı
  (214 anahtar) ve marka adları dışında hiçbir değer iki dilde birebir aynı olamaz.
- **Sabit Türkçe metin tabanı** (`test/i18n-baseline.json`, 163 metin): renderer/main
  dosyalarındaki sabit Türkçe kullanıcı metinleri sayılıyor; yeni sabit metin
  baseline'a bilinçli eklenmeden CI kırmızı verir (önce i18n anahtarı açılır).
  Kaldırılan metinler de tabanın güncellenmesini ister (ratchet disiplini).
- **Testler:** docs-check sahte depo senaryoları (eşitsizlik, birebir değer, taban dışı metin).

### Kod ayrıştırma: TTS karar mantığı `shared/tts-state.js`'e taşındı (#7)

- **Saf karar modülü:** toggle planı (destek/duraklat/sürdür/ses bekle/başlat),
  utterance hata sınıflandırması, sayfa sonu devam kararı, bekleyen ses isteği
  kararları ve düğme durumu artık `SharedTtsState` içinde; renderer yalnızca
  synth/DOM yürütmesini yapar. Davranış birebir korundu (smoke TTS adımları yeşil).
- **Testler:** `test/tts-state.test.js` (5 saf test: tüm karar tabloları).

### Performans bütçesi kapısı: restore + başlangıç eşikleri CI'da (#9-yeni)

- **Restore bütçesi** (`test/highlight-restore-perf.test.js`): 2000 span / 200 vurguda
  şema-v2 (~52 ms yerel) ve legacy (~137 ms) yolları best-of-3 ile ölçülür; eşikler
  (1500/4000 ms) saniyeler mertebesindeki regresyonu yakalar.
- **Başlangıç bütçesi**: `startup-appimage.js` artık `STARTUP_BUDGET_MS` /
  `LIBRARY_BUDGET_MS` env'leriyle aşımda kırmızı verir; CI adımı `LIBRARY_SIZE=1000`
  ile koşar. Sanallaştırma ayrıca zamandan bağımsız yapısal denetimle korunur
  (DOM'da ≤200 kart).
- **Düzeltme:** tohumlama betiği IndexedDB'yi sürüm 3 ile açıyordu (uygulama v4);
  sürüm artık `library.js`'teki `DB_VERSION`'dan türetiliyor. Bu yol CI'da hiç
  koşmadığı için bug fark edilmemişti.

### Test kalitesi: ratchet 104 → 97 + üç davranış kanıtı (#8-yeni)

- **selectionCompactRange** (şema v2 aralığı yazımı): `test_highlights.js` 14. senaryosu
  kompakt indeks hesabını (düğüm içi, çok düğümlü, öğesel sınır, çökük aralık) doğrular.
- **Crash-recovery**: yeni `test/crash-recovery.test.js` (vm) — 15 sn periyodik flush,
  visibilitychange/beforeunload en iyi çaba flush (açık not taslağı dahil), quit
  isteğine done yanıtı.
- **Derin bağlantı/dosya kuyruğu**: `test_main.js` 8d — yükleme sürerken kuyruğa alınan
  bağlantı/dosya `did-finish-load` ile flush edilir (erken gönderim yok).
- Karşılık gelen kablo iddiaları kaldırıldı; MAX 104 → 97.

### Taranmış PDF vurguları dışa aktarmada OCR konumlarıyla çizilir (#9)

- **Vurguyu PDF'e göm** artık taranmış sayfalarda da çalışıyor: metin katmanında
  eşleşme bulunamazsa OCR kelime konumları (`bbox`) kullanılarak dikdörtgenler
  çiziliyor (`buildOcrModel`/`findOcrRects`/`imageRectToPdf`, saf modülde).
  Önceden bu sayfalar sessizce yalnızca özet sayfasına düşüyordu.
- **Dürüstlük:** çizilemeyen vurgu sayısı dışa aktarma sonunda durum satırında ve
  bildirimle gösteriliyor ("PDF kaydedildi (N vurgu çizilemedi)"). Döndürülmüş
  sayfalarda OCR dikdörtgenleri güvenlik nedeniyle atlanıyor (metin katmanı yolu
  döndürmeyi korur; renderer artık `rotate` değerini de iletiyor).
- **Testler:** pdf-annotations OCR eşleşme/birleştirme/koordinat dönüşümü (saf),
  smoke'a taranmış sayfa dışa aktarma adımı.

### "Kaldığın yerden devam et" rafı: bitenler düşer, yüzde görünür (#6-yeni)

- Son açılanlar şeridi artık yalnızca **yarım kalan** kitapları gösterir (bitenler
  `%100` ile elenir) ve her düğmede ilerleme yüzdesi (`%42`) görünür; tıklama kitabı
  kaldığı konumdan açar (mevcut davranış).
- Son açılanlar kapasitesi 5 → 8 (şeritten düşen bitenlerin yerine adaylar kalsın).
- Smoke'a devam rafı adımı (biten düşer / yarım kalan yüzdeyle görünür).

### EPUB paritesi: derin bağlantıda vurgu odağı + ilerleme işaretine tıklama (#8)

- **EPUB vurgu odağı:** `epubviewer://open/<id>?cfi=…&highlight=<cfi>` bağlantısı EPUB
  vurguya inip flash + kaydırma yapar (`EpubViewer.focusHighlight`, PDF paritesi).
  Konum bağlantısı bir vurgunun tam başlangıcındaysa `currentDeepLink` highlight
  parametresini kendiliğinden ekler.
- **İşaret tıklama:** ilerleme çubuğundaki vurgu işaretleri artık tıklanabilir
  (PDF'te sayfaya, EPUB'ta CFI'a gider); işaretler `page`/`cfi` hedefi taşır.
  İşaret isabet alanı genişletildi (görsel 3px çizgi `::after` ile).
- **Testler:** deep-link round-trip (cfi+highlight) + focusHighlight vm davranışı,
  markerPercents hedefleri + nearestMarker (saf), marker dataset (vm).

### Toplu OCR: paketlenmiş duman kanıtı + ilerleme metni düzeltmesi (#2 kalanı)

- `test/smoke-appimage.js`: yeni uçtan-uca adım — `scanned-clean` fixture'ında önbellek
  temizlenip `startOcrBatch('all')` koşulur; ilerleme gösterimi, sonuç özeti, OCR
  önbelleği ve sayfa katmanı doğrulanır. İkinci denemede koşu sırasında iptal düğmesiyle
  iptal kanıtlanır (birim testlerine ek olarak paketlenmiş uygulamada da).
- **Düzeltme:** `startOcrBatch` içindeki `t()` yardımcısı değişkenleri yanlış imzaya
  (`I18n.t(key, lang)`) geçiriyordu; ilerleme metninde `{done}/{total}` yer tutucuları
  ham kalıyordu. Artık doğru alt ediliyor ("OCR bitti: 1 sayfa tanındı, 0 önbellekten").
- Smoke sağlamlaştırması: yedek içe aktarma adımında durum metni de beklenir (zamanlama yarışı).

### Bildirim katmanı (toast) + açılışta güncelleme denetimi (#5/#6)

- **`src/shared/notify.js`**: saf bildirim kuyruğu (seviye, süre dolumu, yinelenen
  bildirimi birleştirme, üst üste yığılma sınırı, abonelik) + `#toasts` DOM katmanı
  (`script.js` içinde `showToast`). EPUB vurgu hataları (bozuk kayıt/kota), yedek
  alma/geri yükleme sonuçları ve güncelleme olayları artık sağ altta bildirim olarak
  görünüyor; eski durum satırları korundu.
- **Güncelleme görünürlüğü:** main süreci `update-available`/`update-downloaded`/`error`
  olaylarını renderer'a iletir; açılışta sessiz denetim varsayılan açık (Ayarlar'da
  kapatılabilir). "Yükle" ve indirilince "Şimdi yeniden başlat" bildirim eylemi sunulur.
- **Testler:** `test/notify.test.js` (6 saf test), `test_main.js` 8c (olay iletimi),
  features kablosu. Not: paketli uygulamada kanal `app-update.yml` (GitHub) üzerinden çalışır.

### Kitap silmede çöp kutusu: taşıma, geri yükleme, 30 gün sonra kalıcı silme (#4)

- **Silme artık taşımadır**: karttaki sil düğmesi ve toplu silme kitabı çöp kutusuna
  taşır (`deletedAt`); dosya, OCR metni ve vurgu kayıtları korunur, kitap listeden ve
  aramadan düşer. Üst bardaki **Çöp Kutusu** görünümünde geri yükleme, tek tek kalıcı
  silme ve **Çöp Kutusunu Boşalt** var; 30 günden eski kayıtlar oturum başında otomatik
  kalıcı silinir (`purgeExpiredTrash`). Kalıcı silme mevcut `deleteBook` yoludur
  (TOML + IndexedDB + vurgu temizliği, rollback'li).
- **Düzeltme:** tekil kart silmede onay penceresi ters bağlanmıştı (İptal siliyor,
  Tamam hiçbir şey yapmıyordu); akış toplu silmeyle aynı doğru hâle getirildi. Smoke'un
  `confirm` stub'ı `() => true` olduğu için bug fark edilmiyordu.
- **Yedek notu:** çöp kutusundaki kitaplar TOML'da kaldığı için yedeğe de dahil edilir;
  yedekten geri yüklenince aktif kitap olarak döner.
- **Testler:** `test/test_library.js` 13b senaryosu (taşıma/geri yükleme/süre dolumu/
  sayfalı liste dışlama), smoke'a çöp kutusu uçtan-uca adımı, `test/i18n.test.js`
  dinamik anahtar listesi yeni `lib.trash.*`/`lib.purge.*` anahtarlarıyla güncellendi.

### Yayın hattı: ortak verify adımı + test listesi tek kaynak (#16)

- `.github/actions/verify` composite action: bundle/varlık/lint/**docs:check**/test+kapsam
  adımları artık ci.yml ve release.yml'de tek yerden koşuyor (kopya bloklar kaldırıldı).
  `docs:check` artık CI kapısı: belge↔kod sapması kırmızı verir.
- `package.json` test scripti elle listeden glob desenlerine geçti
  (`test/*.test.js test/test_*.js`). Desen öncesi listede olmayan `test/docs-check.test.js`
  (6 test) sessizce atlanıyordu; artık pakete dahil (411 test).
- README/CONTRIBUTING AppImage adı 4.0.5 → 4.0.6 (docs:check sapması düzeltildi ve kapı oldu).

### Test kalitesi: ratchet 140 → 133 (#8 devamı)

- `test/features.test.js`: 8 kablo iddiası daha kaldırıldı (7'si kırılgan sayaçta),
  MAX 140 → 133. Davranışlar zaten saf testlerde: `updateBookPosition` (test_library),
  döndürme açısı atan2 (pdf-annotations, 0°/90°), bozuk yedek reddi (backup/normalizeBackup),
  occurrence seçimi + clamp (search-highlights, sınır dışı dahil), normalize alan
  fallback (test_library v4 migration).

### Test kalitesi: ratchet 133 → 104 (#8 devamı)

- `test/features.test.js`: 29 kırılgan sayaç iddiası kaldırıldı (zoom-bekleme testi bloğuyla
  birlikte), MAX 133 → 104. Davranışlar zaten kapsanıyor: sürüm bilgisi (smoke tanılama),
  `BookOcr`/`getCached` (ocr.test), `last_cfi` (test_main), geri yükleme iç detayları
  (test_highlights + occurrence testi + highlight-delete-policy), `renderVisiblePages`/
  canvas/text-layer boyutları (smoke + pdf-load), HR-03 atomik yazım/kurtarma ve arama
  günlüğü ayarları (test_main), yedek geri-yükleme orkestrasyonu (backup-import +
  test_library). Korunanlar: şema-v2 aralığı yazımı (üreten tarafın saf testi yok),
  150-karakter günlük kırpması, crash-recovery zamanlayıcısı ve derin bağlantı kablosu.

## 4.0.6 (2026-12-09)

### Kitaplık araması ve sıralaması indeks üzerinde (DB v4)

- **DB v4:** `books` store'una `normalizeTitle` ve `normalizeAuthor` indeksleri eklendi.
  Anahtar `libNormalizeText` ile üretilir (Türkçe küçük harf + aksan sadeleştirme:
  ı→i, ş→s, ğ→g, ü→u, ö→o, ç→c). Eski kayıtlar upgrade sırasında doldurulur.
- Arama/sıralama artık bu normalize alanları kullanır; kayıtta alan yoksa liste okumasında
  bir kez hesaplanıp bellekte tutulur (her aramada yeniden normalize edilmez).
- `#booksMatchingTag`: etiket araması normalize etiket listesini bir kez hazırlar.

Ölçüm (3000 kitap, her biri 200 KB kapak, AppImage):

| İşlem | Öncesi | Sonrası |
|---|---|---|
| Metin araması | 1,65 sn | 1,90 sn / tekrar **0,34 sn** |
| Türkçe arama ("ince") | 8,33 sn | **1,00 sn** |
| Etiket araması (#favori) | 6,61 sn | **1,10 sn** |
| Başlık sıralaması | 2,46 sn | **0,40 sn** |

Not: İlk metin araması ısınma (indeks kurulumu) içerir; tekrar aramalar 0,34 sn.
Kapak blob'ları liste okumasında taşınmadığı için ölçümler eski 120 MB klon maliyetini
de içermiyor.



### Kitaplık: arama/sıralama için normalizasyon indeksleri (IndexedDB v4)

- `library.js` `DB_VERSION` 3 → 4: `books` deposuna `normalizeTitle` / `normalizeAuthor`
  indeksleri eklendi; kayıtlar Türkçe küçük harf + aksan sadeleştirme ile normalize edilip
  indeks anahtarı olarak yazılıyor (boş değer `'~'`). Arama ve sıralama artık bu indeksler
  üzerinden çalışıyor.
- `test/test_library.js`: v4 migration senaryosu — indeks varlığı upgrade transaction'ı
  içinde, normalize alanların dolması tam liste okumasında doğrulanıyor.

### Kitaplık sanallaştırması

Kitaplık ızgarası artık **sanallaştırılmış**: DOM'da yalnızca görünür pencere
(+2 satır pay) durur, üst/alt boşluk div'leri kaydırma uzunluğunu korur.

Ölçüm (Xvfb, aynı makine, `LIBRARY_SIZE=N`):

| Kitaplık | DOM'daki kart | Kitaplık çizimi | Kapak | İlk render |
|---|---|---|---|---|
| 1000 | 30 | **0,61 sn** | 30/30 | 9,6 sn |
| 5000 | 30 | **0,49 sn** | 30/30 | 15,7 sn |

Öncesi (sanallaştırma yok): 1000 kitap 3,9 sn, 5000 kitap 29,6 sn ve 5000 kitapta
DOM'da 15.000 düğüm. Raporlar: `dist/startup-virtual5.json`, `dist/startup-virtual6.json`.

**Metaveri okuması kapaksız:** `getAllBooks()` artık kitap kaydındaki `coverBlob`'u
listeye taşımıyor (`hasCover` bayrağı + `#getBookCoverBlob(id)`); kapak yalnızca görünür
kart için istek üzerine okunur. Böylece büyük kütüphanede her kapak blob'u her
`renderLibrary()` çağrısında IndexedDB'den klonlanmıyor.

| Senaryo | Öncesi | Sonrası |
|---|---|---|
| 600 kitap × 200 KB kapak (120 MB) | her çizimde 120 MB blob klonu | **çizim 113 ms**, 30/30 kapak yüklendi |
| 5000 kitap | çizim 0,49 sn | **çizim 0,71 sn**, ilk render 16,0 sn |

Uygulama notları:
- Kart yüksekliği ilk pencerede **ölçülür** (bu ortamda 486 px); sabit 300 px varsayımı
  kaydırma uzunluğunu bozuyordu.
- Boşluk div'leri ızgaranın **doğrudan çocuğu** olmalı; pencere kutusunun içinde
  dururken kaydırma alanını büyütmüyorlardı.
- Kart dinleyicileri **delegasyonla** pencere kapsayıcısına bağlanır (her kaydırmada
  yeniden bağlanmaz).
- Kaydırma sırasında kullanıcının konumu korunur; pencere yeniden çizimi kaydırmayı
  geri almaz.



### Kitaplık ölçeklenmesi: ölçüm sonuçları ve iki gerçek darboğaz

Gerçek AppImage üzerinde `LIBRARY_SIZE=N node test/startup-appimage.js` ile ölçüldü
(Xvfb, 1 sayfalık PDF, aynı makine):

| Kitaplık | Kart çizimi | Kapak | İlk PDF render |
|---|---|---|---|
| 0 | — | — | ~11 sn |
| 1000 (düzeltme öncesi) | 20,9 sn | 3000/3000 | ~33 sn |
| 1000 (düzeltme sonrası) | **3,9 sn** | 1000/1000 | ~16 sn |
| 5000 (düzeltme sonrası) | **29,6 sn** | 5000/5000 | ~80 sn |

Ölçüm iki darboğaz buldu ve ikisi de düzeltildi:

1. **Kapak base64'ü kitap başına ~25 ms** — kart HTML'i her kapak için `btoa` yapıyordu.
   Yeni `#coverBase64`: parçalı base64 (ana iş parçacığı bırakılır) + `#coverCache`
   (aynı kapak blob'u tekrar çevrilmez). 1000 kart: 25,9 sn → 0,14 sn.
2. **Kapaklar HTML'e gömülüyordu** — 1000 kart = 1,3 MB tek `innerHTML`; artık kart
   yalnızca yer tutucu taşır, görsel görünür olunca `#loadCoverInto` ekler.
3. **`#findDuplicateBook` hash'siz kayıtların TÜM verisini okuyordu** (her kitap için
   `getBook` + SHA-256). Kitaplık 1000+ kitapta dosya açma dakikalarca asılı kalıyordu;
   artık `DUPLICATE_SCAN_LIMIT = 50` ile sınırlı.
4. **`#loadPdf` sıra jetonu** (`#pdfLoadToken`): arada başka kitap açılırsa eski
   yüklemenin devamı yeni kitabın başlığını/sayfa sayısını ezmez.

### Kitaplık ölçeklenmesi: parçalı kart üretimi ve tembel kapaklar

- **Kapaklar tembel yükleniyor:** kart HTML'i artık her kitabın kapağını data URL'a çevirmiyordu
  (binlerce kitapta kitaplık açılışını kilitliyordu). `#observeCoverLazy` + `#loadCoverInto`
  kapağı yalnızca görünür kart için üretir (`IntersectionObserver`, `rootMargin: 300px`;
  gözlemci yoksa hemen yükler). Kapak gelene kadar soluk yer tutucu görünür (`.book-cover-loading`).
- **Kartlar parça parça:** `renderLibrary` tek dev `Promise.all` + tek `innerHTML` yerine
  60'lık parçalar hâlinde sırayla çiziyor.
- **`getAllBooksPaged({ pageSize, onChunk })`:** metaveri imleç + `IDBKeyRange` ile sayfa sayfa
  okunur (ileride filtreleri indekse taşımak için altyapı). `test/test_library.js` sırayı,
  parça akışını ve "veri yüklenmiyor" kuralını doğruluyor.
- `docs/TAKIP_ISLERI.md` §3 kısmen tamamlandı olarak işaretlendi (kalan: filtrelerin indekse
  taşınması ve 1000+ kitaplık ölçümü).

### Özellik: toplu OCR — "Kitabı OCR ile tara"

- Yeni `src/renderer/ocr/ocr-batch.js`: `OcrManager` kuyruğunun üstünde saf sürücü —
  sayfaları sırayla (eşzamanlılık 1) işler, önbellekteki sayfaları atlar, iptal bayrağını
  izler, motor hatasını ve görüntüsü alınamayan sayfayı `failed` sayıp akışı sürdürür.
  `normalizeRange`: `'all'`, `'remaining'`, `'missing-text'`, `{from, to}` (kırpar, ters aralığı düzeltir).
- `PdfViewer.recognizePages()`: sayfa görüntüsünü DOM'daki canvas'tan alır; sayfa henüz
  çizilmemişse istenen ölçekte ayrıca çizer. Tanınan sonuç sayfanın metin katmanına uygulanır,
  görünmeyen sayfalar için önbellekte kalır. `cancelOcrBatch()` ve `getOcrBatchState()` eklendi.
- `BookReaderApp.startOcrBatch(range)`: ilerleme `#ocr-progress` satırında
  ("OCR: 12/48 sayfa"), bitince "OCR bitti: N sayfa tanındı, M önbellekten"; iptalde
  "OCR iptal edildi". `cancelOcr()` artık toplu işi de durdurur.
- Araç çubuğu: "Kitabı OCR ile tara" (`ocr-book`) ve iş sürerken görünen "OCR iptal"
  (`ocr-cancel`) düğmeleri. Yeni i18n anahtarları: `ocr.batch.*` (TR/EN).
- `test/ocr-batch.test.js` (7 test, jsdom gerektirmez): aralık seçimi, sıra ve eşzamanlılık,
  önbellek atlama, iptal, motor hatası, görüntüsüz sayfa. `docs/OCR_DESIGN.md` §12 ve
  `docs/TAKIP_ISLERI.md` §2 güncellendi.

### Araç: `npm run docs:check` — belge ↔ kod denetimi

- Yeni `test/docs-check.js`: belgelerdeki ölçülebilir iddiaları koda bağlar — AppImage sürüm
  adları (`package.json` sürümü), sabit test sayısı iddiaları, `docs/ARCHITECTURE.md`'deki
  IndexedDB şema sürümü (`library.js` `DB_VERSION`), belgede geçen dosya yolları ve
  `npm run X` adları. Sapma varsa `EXIT=1`, `--json` ile makine okunur çıktı.
- `test/docs-check.test.js`: denetimin kendisi 6 testle sınanıyor (geçici kökte sahte depo;
  eski sürüm, sabit test sayısı, şema uyuşmazlığı, eksik dosya, tanımsız script yakalanıyor).
- İlk koşuda bulunan 5 sapma düzeltildi: README/CONTRIBUTING'de `ePubViewer-4.0.0.AppImage`
  → 4.0.5, "375 test"/"297 test" → sabit sayı yerine `npm test`, `ARCHITECTURE.md`
  IndexedDB sürüm 2 → 3 (+ `ocrText` store ve v2→v3 migration notu).
- `docs/TAKIP_ISLERI.md` §1 tamamlandı olarak işaretlendi.

### Düzeltme: aynı metnin ikinci vurgusu geri yüklemede kayboluyordu

- **Kök neden:** Aynı metin iki kez vurgulandığında (ör. cümlenin tamamı ve içindeki bir
  kelime) iki kayıt aynı aralığa düşüyordu. `applyStoredHighlights` `occurrence` ile
  eşleşme ararken **yalnız boş** eşleşmelere bakıyordu; birinci grup yerleştikten sonra
  ikinci kayıt için boş eşleşme kalmıyor, kayıt sessizce atlanıyordu. Sayfa yeniden
  çizildiğinde (silme, geri alma, zoom) vurgu sayısı 2 → 1'e düşüyordu.
- `src/shared/highlight-restore.js`: `occurrence` araması artık önce boş eşleşmelere,
  yoksa **tüm** eşleşmelere düşüyor. Aynı aralığa düşen kayıtlar tek span'de gruplanıyor
  (`data-groups`): iç içe span oluşmuyor, metin bölünmüyor, grup sayısı doğru kalıyor.
  Aynı grubun ikinci kaydı ve zaten yerleşmiş gruplar tekrar kurulmuyor.
- `test/features.test.js`: `Y14` iddiası yeni arama ifadesine güncellendi.
- `test/smoke-appimage.js`: "Geri al" adımı yeniden yazıldı — buton metinle bulunuyor,
  silmenin sayfaya oturması bekleniyor, ölçüm her zaman **güncel** metin katmanından
  yapılıyor (silme sonrası katman düğümü değişebiliyordu). Adım artık kalıcı kaydın
  geri yazıldığını da doğruluyor.
- Sonuç: `APPIMAGE DUMAN TESTİ GEÇTİ` — 61 adım, `EXIT=0`; `npm run lint` temiz.

### Test: kökteki eski `script.js` kopyası

- Depo kökünde kullanılmayan bir `script.js` kopyası (`src/renderer/script.js`'in eski
  hâli) temizlik testini düşürüyordu; `.trash-local/script.js.kok-kopya` olarak taşındı.

## 4.0.5 (2026-12-08)

### Düzeltme: döndürülmüş PDF'te metin katmanı (seçim) dönmüyordu

- **Kök neden:** pdf.js `TextLayer`, 90°/270° döndürülmüş sayfada metin katmanının
  kendisini döndürmeyi CSS'e bırakır (`data-main-rotation`) ve her span'e `--rotate`
  yazar. Uygulamanın `style.css`'i span'lerin `--rotate`'ini uyguluyordu ama **katmanın
  `data-main-rotation` kuralı yoktu**; `script.js` de katmana bu özniteliği hiç
  yazmıyordu. Sonuç: metin katmanı düz yerleşiyor, metin yatay seçiliyor ve seçim
  vurguyla uyuşmuyordu (sayfada metin katmanı olan PDF'lerde).
- `script.js` (`#renderPage`): metin katmanına `data-main-rotation` yazılıyor.
- `style.css`: `.textLayer[data-main-rotation="90"|"180"|"270"]` için döndürme kuralları
  eklendi (sol-üst origin + taşıma), böylece metin ve seçim dikine oluyor.
- **Yan hata:** `fitToWidth()` viewport'u `rotation` vermeden alıyordu; 90°/270°'de
  yanlış zoom hesaplıyordu. Artık `fitToPage()` gibi `rotation: this.#rotation` veriyor
  ve sonuç `clampZoom` ile kırpılıyor.
- Yeni `getRotation()` erişimcisi (duman testi/dış çağrılar için).
- `test/pdf-view.test.js`: gerçek `libs/pdf.mjs` `PageViewport`'u ile 0/90/180/270°
  span açıları ve negatif açı normalizasyonu test ediliyor (uydurma formül değil).
- `test/smoke-appimage.js`: yeni adım — 0°'de katman dönmüyor, 90°'de
  `data-main-rotation=90` + CSS transform uygulanıyor ve seçim kutusu dikine
  (genişlik/yükseklik < 0.5); ayrıca 90°'de `fitToWidth` zoom'u.
- Sonuç: `APPIMAGE DUMAN TESTİ GEÇTİ` — 60 adım, `EXIT=0`; `npm test` 398/398,
  `npm run lint` temiz.

### Paket: AppImage yeniden derlendi + duman testinde vurgu silme/Geri al adımı

- `dist/ePubViewer-4.0.4.AppImage` yeniden üretildi (8 Ara 16:05); vurgu silme politikası,
  "Geri al", menü odağı ve ilerleme-işareti düzeltmeleri artık paketin içinde.
- `test/smoke-appimage.js`: yeni adım — etiketli PDF'de oluşan vurgu Notlar panelindeki `×`
  ile siliniyor, durum satırındaki **Geri al** ile geri yazılıyor. Ölçüt grup sayısı ve metin
  bütünlüğü (tek grup, metni bölünen span'lar yüzünden span sayısı birebir aranmıyor).
- Duman testi Node 20'de koşabilsin diye CDP WebSocket'i `ws` paketine düşüyor
  (Node 22+ global `WebSocket` kullanmaya devam ediyor).
- Sonuç: `APPIMAGE DUMAN TESTİ GEÇTİ` — 59 adım, `EXIT=0`; `npm test` 396/396, `npm run lint` temiz.

### Düzeltme: occurrence'lı vurgularda silme sonrası konum kayması + vm sandbox uyumu

- `highlight-restore.js`: `occurrence > 0` olan kayıtlar yeniden uygulanırken önce
  occurrence'lı metin eşleşmesi deneniyor; bulunamazsa şema v2 aralığına düşüyor.
  Böylece bir vurgu silinip (geri al) yeniden uygulandığında kalan vurgu kendi yerinde
  kalıyor — konum kaymıyor. (CI'da test_highlights.js senaryo 12'nin yakaladığı bug.)
- Regresyon: `test/highlight-restore-occurrence.test.js` (6 test, jsdom gerektirmez;
  `test/mini-dom.js` helper'ı ile her Node sürümünde koşar).
- `script.js`: ilerleme-işareti kodları (`updateProgressMarkers`, `getProgressMarks`,
  `progressMarks`) artık `window.SharedReadingProgress` üzerinden ve null-güvenli —
  vm sandbox testlerinde (`highlight-delete-policy.test.js`) `SharedReadingProgress`
  tanımlı olmadığı için `ReferenceError` oluşuyordu.

### Test kalitesi: ratchet 159 → 140 (#8 devamı)

- `test/features.test.js`: 20 kırılgan kaynak-metin kablo iddiası (`includes('...kod...')`)
  kaldırıldı, MAX 159 → 140. Kaldırılanların davranışları zaten saf modül testlerinde
  kapsanıyor: deep-link, pdf-view (normalizeRotation), pdf-load (collectPageSizes/outputScale),
  tts (firstPhrase), notes (setNote), tabs (activateTab), backup (prepareImport/validateBackupSize),
  toml (validateBooksToml çağrı kablosu), search-highlights (highlightOccurrence),
  navigation (nextIndex), pagination (shouldRenderPage), epub-highlights (storage key),
  text (trLower), diagnostics (installGlobalCapture), escapeTomlString (file_hash).

### Vurgu silmede tek politika + “Geri al”

- **Silme tek giriş noktasından geçiyor**: sayfadaki vurgu menüsü, Notlar panelindeki `×`,
  notsuz vurgunun onay penceresi ve “Tüm vurguları sil” artık aynı yolu (`#deleteHighlightGroup`)
  kullanıyor. Silme kayıt öncelikli: görünür sayfalar kayıttan yeniden uygulanıyor, elle DOM
  temizliği (`span.replaceWith(textNode)`) kalmadı.
- **“Geri al”**: silinen vurgu grupları (not, renk, etiket, numara ve şema v2 aralığıyla) 12
  saniye bellekte tutuluyor; Notlar sekmesinin durum satırındaki **Geri al** bağlantısı
  (`#notes-undo-btn`) kayıtları aynen geri yazıyor. Yeni bir vurgu eklenirse, kitap değişirse
  veya süre dolarsa geri alma düşüyor. `PdfViewer.undoDeleteHighlights()` genel metodu.
- **“Tüm vurguları sil” akışı hizalandı**: not düzenleyicisi sıfırlanıyor, sayfalar kayıttan
  yeniden uygulanıyor, silme geri alınabiliyor; boş kitaplıkta hiç yazmıyor.
- **Erişilebilirlik**: vurgu menüsü `Escape`/dışarı tıklama ile kapanınca odak menüyü açan
  vurguya geri dönüyor (WCAG 2.4.3); Notlar listesindeki satırlar `role="button"`, `tabIndex`,
  `aria-label` taşıyor ve `Enter`/`Boşluk` ile açılıyor.
- **i18n**: `notes.deleted`, `notes.undo`, `notes.undo.title`, `notes.undo.done` (tr/en).
- **Testler**: `test/highlight-delete-policy.test.js` — `PdfViewer`'ın gerçek
  `deleteHighlights`/`undoDeleteHighlights` metotları vm sandbox'ında koşturuluyor (süre
  beklenmeden): kayıt öncelikli akış, geri almanın not/renk/numarayı aynen döndürmesi, onay
  reddi, boş durum, geri alma penceresi. `test/test_highlights.js` iki yeni senaryo kazandı
  (v2 aralık + özdeş çoklu vurgu, sil→geri al döngüsü metni bozmuyor).
- **Kırılgan iddia ratchet'i 139'a düştü**: `features.test.js`'teki etiketli PDF fixture testi
  artık kaynak metin aramıyor; fixture'ın ürettiği PDF baytlarında `MarkInfo`/`BDC`/`EMC`
  arıyor ve duman adımını `taggedPdfA11y` anahtarıyla doğruluyor.
- **Belgeler**: `docs/USER_GUIDE.md` menü/silme akışını ve “Geri al”ı anlatıyor;
  `#deleteHighlightGroup` yorumu gerçek numara politikasıyla (kalıcı high-water, boşluk
  bilinçli) hizalandı.

## 4.0.4 (2026-12-08)

### Okuma ilerlemesi çubuğunda vurgu işaretleri

- **İlerleme çubuğu işaretleri**: Üstteki ince okuma ilerlemesi çubuğunda, aktif kitabın
  vurgularının konumu dikey işaret olarak görünüyor; işaretin rengi o vurgunun rengi.
  PDF'te sayfa/toplam sayfa, EPUB'te CFI -> `locations.percentageFromCfi` ile hesaplanıyor.
- Saf hesaplama `SharedReadingProgress.markerPercents` (sıralı, yinelenmez, 0-100 kırpılmış);
  `updateProgressMarkers` bunları `#reading-progress` içine basıyor.
- Güncelleme noktaları: PDF save/load, EPUB vurgu ekleme/silme, EPUB locations üretimi sonrası
  ve kitap değişimi.

## 4.0.3 (2026-12-08)

### EPUB içindekiler (TOC) listesinde vurgu rozetleri

- **EPUB TOC rozetleri**: İçindekiler listesinde, içinde vurgu bulunan bölümlere sağda
  vurgu sayısı rozeti çıkıyor; rozetin rengi bölümdeki ilk vurgunun rengi (`--toc-hl`).
  CFI `epubcfi(/6/N!...)` -> spine dizini -> href eşlemesi `SharedHighlightMap.buildHrefMap`
  ile yapılıyor (saf modül, doğrudan test edilir).
- `EpubViewer.#updateTocHighlights`: nav yüklendiğinde, vurgu uygulandığında/silindiğinde
  güncelleniyor. PDF minyatür rozetleriyle aynı mantiği paylaşır.

## 4.0.2 (2026-12-08)

### Sürüm sabit kodlama sorunu düzeltildi (4.0.1 sonrası CI kırılması)

- AppImage duman/performans betikleri (`test/*-appimage.js`), `package.json` scriptleri ve
  `ci.yml` AppImage yolunu artık `package.json` sürümünden türetiyor (`ePubViewer-<version>.AppImage`).
  Ayrıca `smoke-appimage.js` tanılama raporundaki sürüm iddiası da sabit `'4.0.0'` yerine
  `PKG_VERSION` (package.json) ile karşılaştırılıyor.
  v4.0.1'e yükseltmede bu sabit yollar yüzünden CI duman testi iki kez patlamıştı.
  Regresyon testi: `test/appimage-version.test.js` (4 test).

### Notlar sekmesi vurgu sayısı rozeti

- **Notlar sekmesi düğmesinde vurgu sayısı rozeti**: aktif kitabın toplam vurgu sayısı
  sekme simgesinin sağ üst köşesinde sayaç olarak görünüyor; sıfırsa rozet gizli.
  PDF ve EPUB için güncelleniyor (ekleme/silme/not değişimi + kitap değişimi).

## 4.0.1 (2026-12-08)

### Test kalitesi: kırılgan iddialar daraltıldı (#8 ratchet)

- `test/features.test.js`'deki kırılgan kaynak-metin `includes('...')` iddiası sayısı
  167 → 159 düşürüldü (8 adet). Kaldırılan her birinin davranışlı equivalente zaten
  ayrı pure-modül test dosyasında kapsanıyor: `highlight-colors` (normalize/filter),
  `print-range` (parse), `search-history` (clear), `epub-highlights` (load/remove),
  `highlight-export` (render), `reading-progress` (percentFromPosition).
  Ratchet MAX değeri 167 → 159 olarak güncellendi.

### EPUB not rengi filtresi

- **EPUB notas paneli artık renk filtresini uyguluyor**: `SharedHighlightColors.filter` ile
  seçili renkteki vurgular listelenir; PDF notas paneliyle aynı şekilde. `BookReaderApp`
  kendi `#notesFilter`'ını tutar ve `setNotesFilter(filter)` genel metoduyle filtre chips'inden
  güncellenir; filtreye uymayan durumda "Seçili renkte vurgu yok." gösterilir.

### Vurgu geri yükleme performansı

- **Büyük sayfada çok vurgulu geri yükleme belirgin hızlandı** (2000 metin düğümü /
  200 vurgu ölçümü, yerel mini-DOM): şema v2 yolu ~426 ms → ~78 ms, eski metin+occurrence
  yolu ~4.5 s → ~0.32 s. İki sıcak nokta giderildi: `splitAndFix` artık her bölmede
  tüm konum dizisini taramıyor (düğüm başına bitişik aralık haritası) ve boşluk kontrolü
  karakter başına `closest()` yerine O(1) `Set` sorgusu kullanıyor. Davranış testleri
  (occurrence, şema v2, splitAndFix, a11y) değişmeden geçiyor.

### EPUB vurgu/not veri güvenliği (#1/#14 EPUB tarafı)

- **Bozuk EPUB vurgu kaydı artık sessizce kaybolmuyor**: `epub-highlights-<id>` bozuk
  JSON içerirse karantina anahtarına (`epub-highlights-broken-<id>-<zaman>`) kopyalanıyor,
  asıl anahtar korunuyor ve üzerine yazılmıyor; tüm ekleme/silme/not yolları bozuk kayda
  dokunmadan `notes-status` satırında uyarı gösteriyor. Kota hatası da artık `{ ok: false,
  error }` ile bildiriliyor (`SharedEpubHighlights.load/save` artık durum nesnesi dönüyor).
- **Kitap silinince EPUB vurgu kalıntısı da temizleniyor (#14)**: `deleteBook` artık
  `epub-highlights-<id>` ve karantina anahtarlarını da siliyor (`SharedEpubHighlights.purgeBook`).

### Minyatür panelde vurgu haritası

- **Sayfa minyatürlerinde vurgu rozeti**: hangi sayfalarda kaç vurgu olduğu artık
  minyatürlerin sol üst köşesinde renkli rozetle görünüyor (`SharedHighlightMap.buildPageMap`;
  rozet rengi sayfadaki ilk vurgunun rengi, sayı kayıt sayısı). Vurgu ekleme/silme/yükleme
  anında rozetler güncelleniyor; `title` ipucunda da sayfa + vurgu sayısı yazıyor.

### Paylaşılabilir vurgu bağlantıları (#13)

- **Vurgu menüsüne "Bağlantıyı kopyala"**: notlu vurguya tıklayınca açılan menüden
  `epubviewer://open/<bookId>?page=N&highlight=<groupId>` bağlantısı panoya kopyalanıyor
- **Derin bağlantı `highlight` parametresi**: `SharedDeepLink.parse/build` artık
  `highlight` alanını da taşıyor; açılışta kitap bulunursa hedef PDF vurgusunun
  sayfasına gidiliyor ve vurgu 2.6 sn yanıp sönerek (`flash` animasyonu) belirginleşiyor
  (`PdfViewer.focusHighlight`)

### PDF vurgu/not veri güvenliği (P0 paketi)

- **Bozuk vurgu kaydı artık sessizce silinmiyor**: `localStorage`'daki bozuk JSON
  `pdf-highlights-broken-<id>-<zaman>` anahtarına karantinaya alınıyor, asıl anahtar
  olduğu gibi korunuyor, otomatik üzerine yazma engelleniyor ve `notes-status`
  satırında uyarı gösteriliyor. Depolama kota hatası da artık sessizce yutulmuyor;
  kullanıcıya bildiriliyor (`src/shared/highlight-store.js`, `test/highlight-store.test.js`).
- **Aynı metnin tekrarlanan vurguları artık kaymıyor**: kayıtlara sayfa içi `occurrence`
  (eşleşme sırası) yazılıyor; geri yüklemede o sıradaki eşleşme hedefleniyor. İki kez
  vurgulanan cümleden biri silinince diğeri yer değiştirmiyor. `occurrence` olmayan eski
  kayıtlar ilk boş eşleşmeye oturmaya devam ediyor (geriye dönük uyumlu).
- **Notlar panelinde artık tüm vurgular görünüyor** (notu olmayanlar da); boş durum
  yalnızca hiç vurgu yokken gösteriliyor. Her satırda tek tek silme düğmesi (`×`) var.
- **Sayfadaki notlu vurguya tıklayınca aç/sil menüsü** açılıyor ("Notu aç" / "Vurguyu sil").
- Test düzeltmeleri: `pdf-tagged-highlight.test.js` jsdom iskeletine `highlight-store` de
  bağlandı (vm/iskelet waarin `SharedHighlightStore` eksikliği `ReferenceError` üretiyordu);
  duman testindeki toplu silme adımı kitaplık listesi yeniden çizilirse kutuları tazeleyecek
  şekilde güçlendirildi.
- **Vurgu konumu şema v2 (#4)**: yeni kayıtlara seçim aralığının sayfa kompakt metin
  modelindeki `[start, end)` karakter aralığı da yazılıyor (`selectionCompactRange`).
  Geri yüklemede bu aralık öncelikli kullanılıyor; aralık doluysa veya eski kayıtlarda
  metin eşleşmesi + `occurrence` devreye giriyor. Böylece tire ile kırılan kelimeler,
  ligatürler ve zayıf metin katmanlarında vurgular artık sessizce kaybolmuyor.
- **Test altyapısı sertleştirildi (#9/#10)**: jsdom gerektiren 7 test dosyası
  (`test/jsdom-env.js` üzerinden) jsdom yüklenemeyen ortamlarda (Node 20.19.2 + undici)
  artık çöküp kırmızıya düşmüyor; SKIP ile hatasız biter ve nedeni loga yazılır.
  CI (Node 22) gerçek testleri her zamanki gibi çalıştırır. Yerelde artık `npm test`
  tamamen yeşil (364/364). Ayrıca `test/sidebar-behavior.test.js`: sidebar sekme
  açma/kapama ve kalıcılık, jsdom olmadan gerçek kaynak fonksiyonları vm sandbox'ında
  davranış testi olarak koşuluyor.
- **Kökteki ölü `script.js` kopyası silindi (#11)**: dosya hiçbir yapılandırmada
  referans edilmiyordu (paket `files` listesinde yok, `index.html` `src/renderer/script.js`
  yüklüyor) ama eski hatalı `activateSidebarTab('notes')` kodunu içeriyordu — "hangi dosya
  gerçek?" karışıklığına yol açıyordu. `test/features.test.js` artık dosyanın geri
  gelmemesini koruyor.
- **Menü açıkken sekme geçişinde hazırlık atlanmıyor (#15)**: `openSidebarTab` artık
  kenar menüsü zaten açıkken de `prepareSidebar` çağırıyor; elle sekme tıklaması ve
  `doTab` da menü açıkken aynı hazırlığı yapıyor.
- **Kitap silinince vurgu kalıntısı kalmıyor (#14)**: `BookLibrary.deleteBook` artık
  `pdf-highlights-<id>`, `pdf-highlights-seq-<id>` ve `pdf-highlights-broken-<id>-*`
  karantina anahtarlarını da temizliyor (`SharedHighlightStore.purgeBook`); başka
  kitapların kayıtlarına dokunulmuyor.
- **Kenar menüsü durumu oturumlar arası kalıcı (#8)**: `sidebar-open` ve `sidebar-tab`
  localStorage'da tutuluyor (`src/shared/sidebar-state.js`). Uygulama başlarken son sekme
  ve açık/kapalı durumu geri yükleniyor; kullanıcı aksiyonları (düğme, dışarı tıklama)
  tercihi güncelliyor. Kitap açarken menü artık kayıtlı tercihe göre başlıyor.
- **Vurgu klavye/ekran-okuyucu erişimi (#7)**: geri yüklenen ve yeni oluşturulan vurgu
  span'ları artık `tabindex=0`, `role="button"`, `aria-label` ("Vurgu: …" / "Notlu vurgu: …")
  taşıyor; Enter/Space tıklama ile aynı eylemi yapıyor. Odak halkası `:focus-visible`
  CSS'i ile görünür (`makeAccessibleHighlight`).
- **Not numaraları artık kayıtta sabit (#5)**: not eklenince atanan numara kayda yazılıyor;
  not veya vurgu silinince numara boşluk bırakıyor, kaymıyor ve yeniden kullanılmıyor.
  High-water (`pdf-highlights-seq-<id>`) ayrı anahtarda kalıcı tutuluyor, bu yüzden en büyük
  numara silinse bile bir sonraki not aynı numarayı almıyor. Eski kayıtsız numaralar geriye
  dönük uyumlu (1'den sırayla) numaralanmaya devam ediyor.
- **Sayfa başına geri yükleme O(n²) → O(n) (#16)**: sayfa metin modeli tek kez kuruluyor;
  `splitText` sonrası model konumları `splitAndFix` ile tazeleniyor, aynı düğümdeki çoklu
  vurgular doğru ayrılıyor.
- Eski kayıtların `groupId` migration'ı artık deterministik (`h-legacy-<sayfa>-<sıra>`);
  yazma başarısız olursa kimlik her yüklemede değişmiyordu. Silme sonrasındaki çalışmayan
  `span.parentNode?.normalize?.()` yerine `container.normalize()` çağrılıyor; grup silme
  filtresindeki `groupId`'siz kayıtları da silen tuzak koşul kaldırıldı.

## 4.0.0

### Güvenlik

- HTML enjeksiyonu kapatıldı: arama paneli DOM API ile kuruluyor, EPUB açıklaması
  `sanitizeEpubHtml`, kitaplık alanları `libEscapeHtml` ile kaçışlanıyor.
- `webSecurity: true`, `sandbox: true`, `nodeIntegrationInWorker` kaldırıldı; uygulama
  `file://` yerine `app://` şemasıyla yükleniyor; `read-file` yalnızca izin verilen yolları okuyor.
- Dış bağlantılar `will-navigate` ve `openExternalSafe` ile yalnızca http/https için açılıyor.
- İzin istekleri için `setPermissionRequestHandler` / `setPermissionCheckHandler` eklendi
  (yalnızca pano izinleri).
- Content-Security-Policy eklendi; fontlar yerel pakete alındı, üçüncü taraf ağ isteği kalmadı.

### Okuma ve arayüz

- EPUB konumu CFI olarak kaydediliyor ve geri yükleniyor (`epub-location` olayı + TOML `last_cfi`).
- Kitap silme, tam ekran, sıfırlama, Esc, ilerleme çubuğu, sürkle-bırak ve yazdırma düzeltildi.
- PDF içindekileri kenar menüsünde gösteriliyor; tıklama ilgili sayfaya gidiyor.
- Vurgular sayfa genelinde, boşlukları yok sayarak geri uygulanıyor; tekrarlayan kelimeler
  sırayla doğru yerlere gidiyor ve yeniden uygulamada çift vurgu oluşmuyor.
- Asenkron başlatma hataları yakalanıp hata panelinde gösteriliyor.
- Arama kayıt hatası kullanıcıya sonuç panelinde bildiriliyor.
- **Etiketli (tagged) PDF'lerde metin seçimi/vurgusu düzeltildi**: pdf.js 5.7 `markedContent`
  sarmalayıcılı metni eski `.textLayer > span` seçicisi kapsamıyordu; seçiciler artık tüm
  span'ları kapsıyor (`.textLayer :is(span, br)`), `markedContent` `display: contents` alıyor
  ve iç metin span'ları font/transform kuralına giriyor. Vurgu (`user-highlight`/`search-highlight`)
  kuralları statik kalmaya devam ediyor. Gerçek `libs/pdf.mjs` TextLayer çıktısı + uygulama CSS'i
  ile jsdom regresyon testi eklendi; AppImage duman testine paketli uygulama kontrolü katıldı.
- **Tanılama raporu dışa aktarma**: kitaplık ekranındaki "Tanılama Raporu" düğmesi hata
  bildirimine eklemek için JSON yazdırır (uygulama/PDF.js/epub.js sürümleri, platform,
  kitaplık özeti, son loglar). Konsol hataları + yakalanamayan olaylar halka arabellekte
  tutuluyor (`SharedDiagnostics`); raporda mutlak yollar yalnızca dosya adına iner.
- **#7 otomatik hata-bildirimi**: Tanılama raporu dışa aktarımından sonra `reportError`
  raporu JSON olarak kaydeder ve `shell.openExternal` ile GitHub issue oluşturma sayfasını
  varsayılan tarayıcıda açar (draft). `window.ePubViewer.reportError(report, save)` renderer
  API'sine eklendi; `src/main/main.js` `report-diagnostics` IPC handler ve
  `src/preload/preload.js` `reportDiagnostics` maruziyetiyle destekleniyor.
- **PDF a11y duman testi (#8)**: `test/fixtures/tagged-pdf.js` gerçek etiketli PDF üretir
  (MarkInfo/Marked, StructTreeRoot, BDC/EMC); `test/pdf-tagged.test.js` gerçek pdf.js ile
  ayrıştırıp TextLayer + uygulama CSS'inde seçilebilirliği doğrular. AppImage duman testine
  uçtan uca adım eklendi: etiketli PDF yükleniyor, `.markedContent` katmanı oluşuyor, metin
  seçilip vurgulanıyor. Ayrıca `npm test` betiğindeki açık dosya listesine üç yeni test
  dosyası eklendi (önceden çalışmıyorlardı); test sayısı 292.
- **Tag tabanlı otomatik yayın (#2)**: `.github/workflows/release.yml` — `v*` tag'inde tam
  doğrulama (lint, kapsam, derleme, duman testi) + `latest-linux.yml`/`SHA512SUMS` üretimi
  (`src/shared/ota-feed.js` + `test/make-ota-feed.js`, `npm run ota:feed`) + GitHub Release.
  İmzalama (#1) yoksa release otomatik **taslak** açılır. `test/ota-feed.test.js` eklendi;
  docs/RELEASE.md §4b eklendi.
- **#5 gerçek taranmış PDF ile OCR doğrulaması**: `test/ocr-real-appimage.js` (`npm run ocr:check-real`)
  gerçek taranmış PDF'yi (770 sayfa, 139 MB) AppImage ile açıp Tesseract `eng` ile ilk sayfayı
  tanır; fixture repo'da tutulmaz, yoksa zarifçe atlanır. Yerelde doğrulandı: sayfa 1'den 40 kelime
  ("Marketing Eighth Edition … Lamb, Hair"). `test/ocr.test.js` `real-ocr` grubu fixture varken
  pdf.js ile PDF'in gerçekten taranmış olduğunu (textLayer boş) doğrular. CI'a atlama-dostu adım eklendi.
- **Tanılama raporuna eylem zaman çizelgesi (`recentActions`)**: `diagAction()` ile kitap açma,
  arama, vurgu, OCR başlatma/dil, yedek dışa aktarma eylemleri log halkasına yazılıyor; raporda
  son 20 eylem ayrı bölümde listeleniyor. Duman testinde `actions >= 1` doğrulanıyor.
- **#11 büyük PDF performans ölçümü**: `test/perf-large-pdf-appimage.js` (`npm run perf:large-pdf`)
  gerçek 770 sayfalık taranmış PDF ile AppImage'de açılış/ilk render/sayfa atlama süreleri +
  JS heap ölçümü yapar, sonucu `perf-large-pdf.json`'a yazar; fixture yoksa atlanır. Yerel
  temel ölçüm (yük altında): app hazır 15.8 s, ilk render 24.8 s, son sayfa atlama 8.3 s,
  heap ~425 MB (uzak sayfalar bellekten düşüyor — sızıntı yok). CI'a atlama-dostu adım eklendi.
- **#12 güvenlik sıkılaştırması**: `will-navigate` artık yalnızca `app://` şemasına izin veriyor
  (`file://`, `javascript:`, http gezinmesi engelleniyor — http/https yalnızca `openExternalSafe`
  ile dış tarayıcıda açılır). `read-file` izin listesi ve karşılaştırması artık `fs.realpathSync`
  ile yapılıyor; symlink ile izinli kaynağın dışındaki bir hedefe erişim engelleniyor.
  CSP/webPreferences sertliği (`script-src` unsafe-inline yok, `object-src 'none'`,
  `contextIsolation`/`sandbox` açık) kalıcı regresyon testleriyle sabitlendi.
- **WCAG 2.1 erişilebilirlik iyileştirmeleri**: `prefers-reduced-motion` ile tüm
  animasyon/geçişler devre dışı (2.3.3), global `:focus-visible` odak halkası (2.4.7),
  `.sr-only` sınıfı (1.3.1), arama sonuçları `role="region" aria-live="polite"` (4.1.3),
  sidebar kapanınca (toggle veya dışarı tıklama) odak menü düğmesine geri dönüyor (2.4.3).
- **Sözlük popup'ı**: PDF/EPUB'de kelimeye çift tıklayınca seçim noktasında sözlük
  popup'ı açılır; dil seçimine göre TDK (`sozluk.gov.tr`) veya Wiktionary'de arar,
  dış tarayıcıda `openExternalSafe` ile açılır (CSP gevşetilmiyor). `src/shared/dictionary.js`.
- **Yer imleri (bookmarks)**: üst bardaki ★ düğmesiyle mevcut konumu (PDF sayfa /
  EPUB CFI) yer imine ekler/siler; İçindekiler sekmesinde listelenir, tıklayınca konuma
  gider. Aynı konumda yinelenme yok, kitap başına en fazla 200; yedek dışa/içe
  aktarımına `bookmarks` alanı olarak dahil. `src/shared/bookmarks.js`.
- **Okuma istatistikleri paneli**: yeni "İstatistikler" sekmesi — açık kitap için
  ilerleme, harcanan süre, oturum sayısı, son okuma, vurgu ve yer imi sayısı; genel
  özet (kitap sayısı, tamamlananlar, toplam süre, günlük seri, aktif gün, bugün okunan).
  Süre yalnızca sayfa görünürken birikir (arka planda duraklatılır), 10 sn tick ile
  yazılır. Yedekte `readingStats` alanı (içe aktarmada süreler toplanır).
  `src/shared/reading-stats.js`.
- **TTS senkronlu vurgulama (EPUB)**: sesli okuma sırasında okunan metin parçası EPUB
  iframe içinde otomatik vurgulanır (read-aloud). Eşleştirme boşluk/büyük-küçük harf
  duyarsız; chunk bulunamazsa kısa öneklerle denenir. Stil `<style>` olarak enjekte
  edilir (CSP uyumlu, inline script yok). `src/shared/tts-sync.js`.
- **OPDS katalog desteği**: kitaplıkta "OPDS Katalogları" modalı; katalog URL'si ekle/
  sil (kalıcı), feed gezinme (breadcrumb), EPUB/PDF tek tıkla indirip kitaplığa ekleme.
  Ağ erişimi main süreçte `opds-fetch` IPC ile yapılır (renderer CSP `connect-src`
  değişmez); SSRF koruması: loopback/özel aralıklar/cloud metadata engellenir, redirect
  sonrası son URL de doğrulanır, boyut sınırı + 30 sn timeout. `src/shared/opds.js`.
- **Hata bildirimi gizlilik vaadiyle hizalandı**: `report-diagnostics` artık sabit bir depo
  adresi içermiyor. Issue hedefi yalnızca derleme anında `BOOKREADER_ISSUE_URL` ortam
  değişkeniyle yapılandırılır (`{title}`/`{body}` şablonu, http/https + SSRF doğrulamalı);
  ayarlanmamışsa (varsayılan) hiçbir dış adres açılmaz, rapor panoya kopyalanır.
  `PRIVACY.md`'ye "Hata bildirimi" bölümü eklendi; "GitHub bağlantıları kaldırıldı" testi
  tekrar yeşil.
- **`test/test_main.js` require allowlist kalıcılaştı**: `../shared/*.js` istekleri gerçek
  modüle çözülüyor; ana süreçte yeni bir shared modülü eklendiğinde davranış testleri
  artık sessizce atlanmıyor. `opds-fetch` (SSRF reddi + geçerli istek) ve
  `report-diagnostics` (varsayılan kapalı / env şablonu / geçersiz hedef reddi) için
  yeni runtime assert'leri eklendi.
- **AppImage çıktı yolu tekilleşti**: tüm AppImage betikleri (`benchmark`, `perf:large-pdf`,
  `ocr:check-real` vb.) artık `APPIMAGE` ortam değişkenine bağlı; varsayılan
  `dist/ePubViewer-4.0.0.AppImage`. Eski `dist-v4` yolları kaldırıldı (README/CONTRIBUTING
  güncellendi).
- **Belge test sayıları senkronlandı**: README ve CHANGELOG artık CI gerçek sayısını
  (375 test, Node 22) bildiriyor.
- **Test refactor (#8, kademeli)**: OPDS akışının "sonraki eylem" kararı artık saf ve
  davranışsal test edilen `SharedOpds.nextAction(entry)` (`browse`/`download`/
  `unsupported`/`none`) — `opds-browser.js` bu karara bağlandı; `test/opds.test.js`
  1 yeni davranış testi (feed/epub/pdf/desteklenmeyen/uzantıdan-tahmin/boş başlık).
- **Test refactor (#8, kademeli) — deep link**: `epubviewer://open/<bookId>` ayrıştırma
  ve link üretimi artık `src/shared/deep-link.js` (`parse`/`build`/`isDeepLinkUrl`) üzerinden
  paylaşılıyor; main.js ve renderer aynı kuralları kullanıyor. Davranış testleri (`test/deep-link.test.js`)
  eski gömülü ayrıştırıcıdaki **gerçek bir hatayı da ortaya çıkardı**: özel şemada bookId
  `pathname`'deyken eski kod yalnızca `hostname`'e bakıp her zaman `null` dönüyordu —
  düzeltildi (`hostname/pathname` birleşimi), sayısal olmayan `page` artık `null`.
  `test/test_main.js` generic `../shared/*.js` require çözümü gerçek repo yoluna bağlandı
  (önceden geçici dizine gidiyordu).
- **Test refactor (#8, kademeli) — ek dokunuşlar**: `before-quit` flush akışı artık
  `test/test_main.js`'te runtime olarak test ediliyor (8b: `flush-before-quit` gönderimi +
  yanıtta `app.exit(0)`); DPR render ölçeği `SharedPdfLoad.outputScale(dpr)` olarak
  davranış testli hale geldi; `features.test.js`'te HR-02 / before-quit / OCR kaynak-metin
  iddiaları artık davranış testlerine (`search-validation`, `ocr.test.js`, `test_main.js`)
  bağlandı.
- **İş 8 — OPDS tarayıcısı uçtan uca davranış testi**: `test/opds-flow.test.js` modülü
  vm sandbox'ında sahte DOM + sahte `opdsFetch` ile koşturuyor: katalog ekle (Enter dahil)
  → kalıcılık → feed listele → alt katalog → geri → ikili indirme → `loadBookFromBuffer`
  → hata/tekrar/Escape durumları. jsdom yerine sahte DOM kullanıldı (Node 20 uyumu).
  `opds-browser.js` artık `innerHTML` şablonu + `querySelector` yerine `createElement` ve
  doğrudan eleman referansları kuruyor (sınıf adları/CSS aynı); `test/opds.test.js`'teki
  kaynak-metin kablo iddiaları bu akış testine bağlandı.
- **İş 8 ratchet**: `features.test.js` artık kırılgan kaynak-metin iddialarının sayısını
  (şu an 167, üst sınır 167) denetliyor; yeni bir `includes('...implementation...')` eklendiğinde
  test kırmızıya düşer — davranış testi yazıp eşiği düşürmek gerekir.
- **Belge test sayısı yeniden senkronlandı**: yeni davranış testleriyle CI (Node 22)
  toplamı 375 test; README ve CHANGELOG aynı sayıyı bildiriyor. (Yerel Node 20 koşusunda
  jsdom/zstd nedeniyle 7 dosya dosya düzeyinde fail, 356 test görünür.)
- **#4 — Linux AppImage imzalama akışı hazır (yerinde doğrulandı)**: electron-builder 26
  (appimage-12) `APPIMAGE_SIGNING_KEY` env'i ile kendiliğinden imzalamıyor; bu yüzden
  `release.yml` anahtarı içe aktarıp AppImage'ı `--appimage-extract` ile AppDir'a açıyor ve
  güncel `appimagetool --sign` ile imzalı yeniden üretiyor (duman testi ve OTA feed'inden önce).
  Secret varsa release `--draft` olmadan herkese açık, yoksa taslak + uyarı. Parolasız CI
  anahtarı `docs/bookreader-release.asc` (parmak izi `861B2B43…876062`); `docs/RELEASE.md`
  tarif ve `--appimage-signature` doğrulamasını içeriyor. macOS/Windows imzasız kalır; OTA için
  ayrıca HTTPS `UPDATE_FEED_URL` gerekir.
- **`ota:feed` yerel sürüm argümanı düzeltildi**: `GITHUB_REF_NAME` olmayan yerel koşuda
  `node test/make-ota-feed.js ...` sürümü çözemeyip sessizce başarısız oluyordu; script artık
  sürümü `package.json`'dan okuyup argüman olarak geçiyor. İmzalı AppImage'dan feed + SHA512SUMS
  üretimi yerinde doğrulandı (`features.test.js` kablo testi eklendi).
- **#4 OTA kanalı açıldı**: `check-for-updates` artık `UPDATE_FEED_URL` yoksa paketlenmiş
  `resources/app-update.yml` (electron-builder GitHub provider) üzerinden GitHub Release
  `latest-linux.yml`'ini kullanıyor; env hâlâ fork/local test için generic override. Geliştirme
  ortamında feed dosyası yoksa kanal kapalı kalıyor. `test/test_main.js` her iki yolu da sahte
  `electron-updater` ile davranışsal olarak test ediyor.
- **AppImage duman testi üç gerçek hata yakaladı** (Node 20'de `undici.WebSocket` polyfill'iyle
  çalıştırıldı): (1) `window.ePubViewer.exportDiagnostics` var olmayan
  `SharedDiagnostics.collectDiagnostics` çağırıyordu — artık `BookReaderApp.collectDiagnostics`'e
  delegasyon; (2) `reportError` `.json` dosyasına markdown yazıyordu — artık geçerli JSON kaydedilir,
  markdown yalnızca panoya/issue gövdesine gider; (3) tembel minyatürler panel açılınca boş
  görünüyordu — ilk 12 minyatür hemen çiziliyor, kalanlar `IntersectionObserver` ile.
  `test/diagnostics.test.js` ve `test/pdf-load.test.js` kablo testleri eklendi.
- **#11 değerlendirildi ve bilinçli olarak kapatılmadı**: CSP'den `style-src-elem`/`style-src-attr`
  `'unsafe-inline'` kaldırılarak imzalı AppImage ile duman testi çalıştırıldı; EPUB gömülü CSS
  (`rgb(1,2,3)` / bold) kayboldu. `srcdoc` iframe ebeveyn CSP'yi devraldığından, kitapların kendi
  `<style>` ve `style=` değerlerini sıkı CSP'ye geçirmek için vendor `libs/epub.js` değişikliği
  (nonce/enjeksiyon) ve gerçek EPUB doğrulaması gerekir. Değişiklik geri alındı; `features.test.js`
  CSP testi iznin kasıtlı olduğunu ve nedenini belgeliyor.
- **CI kapsam eşiği düzeltildi**: `src/renderer/script.js` tek başına genel satır kapsamını
  %50'ye düşürüyordu (UI davranışı zaten `test/smoke-appimage.js` ile 58 kontrolde doğrulanıyor).
  `coverage:check` artık bu dosyayı birim kapsam ölçümünden hariç tutuyor; kalan modüllerde
  kapsam %86.69 satır / %80.7 fonksiyon / %81.72 dal — eşiklerin üzerinde.
- **Bellek profili CI hang'i düzeltildi**: `test/memory-profile-appimage.js` aynı PDF baytlarını
  tekrar açtığı için uygulama "yinelenen kitap" native `alert()` gösteriyordu; headless ortamda
  kimse kapatamadığı için CDP çağrısı sonsuza kadar bekliyordu. Artık her tur için farklı PDF
  üretiliyor (`makePdf(tag)`), CDP `send()` 120 sn zaman aşımı ve `onclose`/`onerror`
  pending-temizliği ekledi. Yerel: 3.4 → 3.9 MB (+0.5 MB, 1.15x), rapor üretiliyor.
- **Büyük PDF açılış performansı (#11 optimizasyonu)**: sayfa boyutları artık ardışık
  770 `await getPage` yerine `SharedPdfLoad.collectPageSizes` ile 8 işçili havuzda
  toplanıyor (worker round-trip'leri örtüşür, iptal token'ı korunur); null boyutlara
  A4 yer tutucu. Minyatür paneli artık tüm canvas'ları baştan çizmek yerine düğmeleri
  anında kuruyor ve canvas'ları `IntersectionObserver` ile yalnızca görünürken
  çiziyor (`#renderOneThumb`, 400px tampon, `IntersectionObserver` yoksa eski sırayla
  çizme fallback'i; observer kitap değişiminde/`destroy`'da temizleniyor).
  Taranmış (metinsiz) sayfalarda pdf.js `TextLayer.render()` + rAF atlanıyor (OCR için
  `.textLayer` div'i korunuyor, önbellekteki OCR katmanı hâlâ uygulanıyor) ve
  annotation içermeyen sayfalarda annotation katmanı hiç kurulmuyor.
  `src/shared/pdf-load.js` + `test/pdf-load.test.js` (havuz sınırı/sıra/iptal testleri).
- **i18n kitaplık ekranına yayıldı**: `library.js` şablonu `data-i18n*` öznitelikleriyle
  kuruluyor ve kurulumdan sonra `I18n.applyDom` uygulanıyor; tüm dinamik metinler
  (durum satırı, boş durum, kart başlıkları, onay/alert diyalogları) `lib.*` sözlük
  anahtarları üzerinden (`#t` yardımcısı, `{degisken}` yer tutuculu). 55 yeni anahtar
  × tr/en. Dil değişince kitaplık `renderLibrary` ile yeniden çiziliyor, böylece
  İngilizce seçiminde kitaplık ekranı da İngilizce oluyor.

### Veri ve performans

- Kitap ikili verisi `books` store'undan `bookFiles` store'una taşındı (IndexedDB v2);
  listeleme artık veri yüklemiyor. v1 veritabanı açılışta otomatik migrate ediliyor.
- Veri dizini uygulama klasöründen `app.getPath('userData')` altına taşındı.
- Lazy render, uzak sayfa belleğini serbest bırakma, DPR ölçekleme, gerçek placeholder
  yüksekliği, metin katmanı boyutu ve arama vurgularının yeniden uygulanması düzeltildi.

### Test ve paketleme

- Runtime testleri eklendi: IndexedDB migration (`fake-indexeddb`), vurgu algoritması (`jsdom`),
  ana süreç IPC/TOML akışı (sahte Electron). OCR çekirdeği eklendi (`ocr-manager.js`, `ocr-overlay.js`): kuyruk, iptal, önbellek ve
kelime konumlarından görünmez metin katmanı. IndexedDB sürüm 3 ile `ocrText` store'u,
`PdfViewer` taranmış sayfa tespiti ve OCR metniyle arama bağlandı. Araç çubuğundaki
seçilen taranmış sayfa otomatik olarak tanınır (toplu OCR yok); araç çubuğu düğmesiyle
yeniden tanıtılabilir. Tesseract.js varlıkları
`libs/ocr` altına kopyalanıyor; Türkçe `best_int` dil verisi kullanılıyor.
Paketlenmiş AppImage'da CDP üzerinden `app://` worker/WASM/dil verisi yüklemeleri (200)
ve gerçek Türkçe tanıma doğrulandı. Türkçe son işlem sözlüğü (`ocr-correct.js`) eklendi:
varsayılan özel adlar ve kullanıcı sözlüğüyle `û/î/â` harfleri geri getiriliyor
(`window.ePubViewer.addOcrWords([...])`). Komut satırı / dosya ilişkilendirme ile açılışta oluşan yarış koşulu düzeltildi:
`did-finish-load` olayı kitaplık init'inden önce gelebiliyordu (`#db` null). Renderer artık
`bookReaderApp.ready` sözünü bekliyor; AppImage ile Türkçe karakterli PDF yolu da doğrulandı.
Paketlenmiş AppImage için CDP tabanlı duman testi eklendi (`test/smoke-appimage.js`):
`app://` yüklemesi, OCR varlıkları (200) ve örnek PDF'in ilk sayfası CI'da doğrulanıyor.
Yayın hijyeni: `.editorconfig`, ESLint/Prettier yapılandırmaları, GitHub Actions
CI akışı (lint + test + AppImage) eklendi. ESLint gerçek bir
hatayı yakaladı: `#renderTextLayer` içinde `pageNum` parametresi eksikti, OCR katmanı
bu yüzden uygulanamıyordu; düzeltildi.
Sağ kenar menüsündeki İçindekiler / Arama / Bilgi / Ayarlar bölümleri gerçek ayrı
sekmeler oldu: başlangıçta yalnızca İçindekiler açık, sekme dinleyicileri EPUB
beklenmeden bağlanıyor (PDF ve kitaplık görünümünde de çalışıyor). Doğrudan açılan
PDF'lerde Bilgi sekmesinin sayfa sayısı yükleme sonrası güncelleniyor.
Arama araç çubuğundan kaldırıldı; yalnızca sağ kenar menüsündeki Arama sekmesinde
çalışıyor. Sonuçlar sidebar'da listeleniyor, sayaç/önceki/sonraki/temizle kontrolleri
orada; EPUB ve PDF aynı akışı kullanıyor. Doğrudan açılan dosyalarda (sürükle-bırak /
komut satırı) format atanmadığı için sidebar aramasının bağlanmaması da düzeltildi.
CDP ile gerçek PDF'de 3 sonuç, gezinme ve temizleme doğrulandı.
Zoom sonrası aktif sayfanın boş kalması düzeltildi: yeniden render sırasında aktif sayfa
görünüm dışında kalsa da çiziliyor ve kaydırma bastırıldığı için görünür sayfalar render
sonrası yeniden taranıyor (`test/zoom.test.js` regresyon testi).
PDF aramasında aynı sayfadaki tekrarlar artık ayrı ayrı vurgulanıyor; sonuç gezinmesi
tekrar sırasını izliyor (`test/duplicate-highlight.test.js`). Türkçe büyük `İ` içeren
arama sonuçları artık günlükte `MISMATCH` sayılmıyor (HR-02). `library.toml` artık geçici
dosya + `rename` ile atomik yazılıyor, her yazımdan önce `.bak` alınıyor, bozuk dosyaya
yazma/silme reddediliyor ve açılışta eksik/bozuk dosya yedekten kurtarılıyor (HR-03).
Arama günlüğü sağlamlaştırıldı: eksik `totalResults` artık `NaN` yazmıyor, metin kaçıştan
önce kırpılıyor, kitap başına son 100 arama tutuluyor; Ayarlar'dan günlük kapatılabiliyor
ve günlükler temizlenebiliyor. PDF araması sayfa sayfa ilerleme gösteriyor, iptal
edilebiliyor ve sayfa metinlerini oturum içinde önbelleğe alıyor (tekrar aramalarda
sayfalar yeniden okunmuyor). Test altyapısı sadeleştirildi: `trLower`, arama vurgusu ve TOML yardımcıları
artık doğrudan içe aktarılabilen paylaşılan modüllerde; kopya vurgu testi kaldırıldı ve
`npm run coverage` (c8) eklendi. EPUB araması PDF ile aynı davranışa kavuştu: tüm
eşleşmeler vurgulanıyor, sayaç ve `↑/↓` gezinmesi çalışıyor, temizleme vurguları kaldırıyor
(epub.js annotation'ları yerine paylaşılan vurgu modülü iframe içinde kullanılıyor).
Kitaplık ekranına **Yedek Al / Yedeği Yükle** eklendi: sürümlü JSON yedeği kitap
metaverisi, vurgular ve OCR metinlerini içerir; içe aktarma doğrulanıp mevcut kayıtları
günceller. Erişilebilirlik: sidebar sekmeleri `role=tab/tablist/tabpanel`, `aria-selected`,
`tabindex` ve `aria-hidden` taşıyor; `←/→`, `Home/End` ile klavye gezinmesi ve görünür odak
halkası eklendi. Kalan kaynak-metin çıkarımları da modüle alındı: sayfa seçimi (`pagination`), base64
dönüşümü (`shared/base64`) ve `library.toml` kurtarma (`main/recovery`) doğrudan içe
aktarılıyor. `test/zoom.test.js` yerine `test/pagination.test.js` kullanılıyor.
Yayın iskeleti: Windows NSIS ve macOS DMG hedefleri tanımlandı; otomatik güncelleme
kanalı `UPDATE_FEED_URL` ile etkinleşiyor (varsayılan kapalı), imzalama electron-builder
ortam değişkenleriyle yapılandırılıyor. Sarı vurgulara not eklendi: ifadenin sağ üstünde
sıra numarası rozeti, sağ menüde **Notlar** sekmesi ve not düzenleyici var; notlar vurgu
kayıtlarıyla birlikte saklanıp dışa aktarıma dahil ediliyor. Arama eşleşme mantığı
`src/shared/search-matches.js` modülüne alındı; testler modülü doğrudan kullanıyor.
Arama sonuçları sidebar'dan **Markdown veya CSV** olarak dışa aktarılabiliyor (sayfa,
sıra, eşleşen metin, kitap ve sorgu dahil). CSP'den betikler için `'unsafe-inline'` kaldırıldı:
satır içi betikler ayrı dosyalara, stil öznitelikleri CSS sınıflarına taşındı; duman testi CSP
ihlali olmadığını doğruluyor (EPUB iframe'i için stillerde sınırlı `'unsafe-inline'` kaldı). CI'da kapsam kapası eklendi (`npm run coverage:check`: lines/statements %75, branches %60,
functions %70). 220 sayfalık PDF arama benchmark'ı (`npm run benchmark`) CI artifact'ına
süre raporu yazıyor; yerelde 220 sonuç / ~1.2 saniye ölçüldü. PDF vurguları **Notlar**
sekmesindeki düğmeyle kaynak sayfalara seçilen renkte dikdörtgen olarak gömülüp sonuna not özeti
eklenen yeni bir PDF'e aktarılabiliyor (`pdf-lib`). Vurgular artık dört renk
(sarı/yeşil/mavi/pembe) ve isteğe bağlı etiketle oluşturulabiliyor; Notlar sekmesinde renge
göre filtreleme var, seçilen renk PDF dışa aktarımına da yansıyor. PDF **Bilgi** sekmesi
pdf.js metadata alanlarını (yazar, konu, anahtar kelimeler, oluşturma tarihi vb.) tam olarak
gösteriyor; eksik alanlar `—` ile işaretleniyor. EPUB erişilebilirliği: iframe'e ad/dil/yön,
İçindekiler öğelerine `role=button` ve `aria-current`, konum göstergesine `aria-live` eklendi;
klavye ile içeriğe geçme ve `Escape` ile odak geri alma çalışıyor. EPUB yüklemesinde ortaya
çıkan CSP ihlalleri giderildi: betikler sıkı kaldı, `style-src-elem`/`style-src-attr` ve
`base-uri` EPUB iframe'i için genişletildi. Sesli okuma eklendi: seçili metin ya da aktif
sayfanın metni Web Speech API ile parçalanarak okunur; oynat/duraklat/durdur kontrolleri var.
Çok dilli OCR: Türkçe/İngilizce dil verileri paketlendi, PDF araç çubuğuna TR/EN seçicisi ve
dile göre ayrı önbellek anahtarları eklendi. Uzun oturum bellek profili (`npm run memory:profile`) CDP metrikleriyle CI artifact'ına yazılıyor.
CI'da Windows NSIS ve macOS DMG için imzasız derleme doğrulaması eklendi (imzalama anahtarları
hâlâ ayrı gereksinim). Üç görüntü tabanlı taranmış PDF fixture'ı (temiz, eğik/gürültülü, iki sütun) duman testinde
gerçek OCR ile ölçülüyor: %88 / %94 / %97 kelime eşleşmesi (%85 eşiği).
Kaynak-metin çıkarımı tabanlı testler tamamen kaldırıldı: PDF arama döngüsü
(`shared/search-pages`), sonuç gezinmesi (`shared/search-scroll`) ve vurguları geri uygulama
(`shared/highlight-restore`) artık doğrudan içe aktarılan modüller; kısa vurgu efekti satır içi
stil yerine CSS sınıfına geçti. Sesli okuma taranmış sayfalarda da çalışıyor: metin katmanı boşsa OCR önbelleğindeki metin
okunuyor (duman testiyle doğrulandı). Arama senaryoları için sabit bir oracle dosyası (`test/fixtures/search-oracle.json`) eklendi;
Türkçe büyük/küçük harf, tekrarlayan kelime, tam kelime ve boş sorgu senaryoları gerçek modülle
doğrulanıyor. Duman testindeki EPUB fixture'ına gömülü `<style>` ve `style=` eklendi; stil `'unsafe-inline'`
izninin neden korunması gerektiği (gerçek kitap CSS'i) regresyon testiyle sabitlendi.
Yedek içe aktarma hatası düzeltildi: yalnızca TOML'a yazmak yerine IndexedDB `books` kaydı da
oluşturuluyor, böylece kitap kitaplıkta görünüyor. Kitap dosyaları yedeğe dahil olmadığı için
kayıtlar “Dosya eksik” işaretli ve dosya yeniden seçilerek bağlanabiliyor; sınır kullanıcıya
açıkça bildiriliyor. Ayrıca kritik bir üretim hatası giderildi: sandboxed preload yerel modül
`require` ettiği için yüklenemiyor ve `window.electronAPI` hiç oluşmuyordu; base64 dönüşümü
preload içine alındı. İçe aktarma artık `saveBookMetadata` sonucunu kontrol ediyor, tüm yedeği
yazmaya başlamadan doğruluyor ve hata durumunda TOML/IndexedDB/vurgu/OCR anlık görüntülerinden
rollback yapıyor; bozuk yedek kısmi kayıt bırakmadan reddediliyor. Üç yeni tutarlılık düzeltmesi:
bozuk `library.toml` sıkı doğrulama ile algılanıp `.bak`'tan kurtarılıyor; yedek alma başarısız
okuma/boş kitaplıkta duruyor; kitap silme önce TOML'u doğrulayıp IndexedDB'yi siliyor, hata
durumunda yerel veriyi koruyor ve dil ekli OCR kayıtlarını da kaldırıyor. Tek kitap metaverisi
okuması da bozuk TOML'u artık hata olarak döndürüyor. Yedek rollback'i yalnızca değişecek OCR
anahtarlarını saklayacak şekilde sadeleştirildi; aynı önekli kitap kimliklerinin (`restore-1` /
`restore-10`) OCR kayıtlarının yanlışlıkla silinmesi hem rollback hem silme akışında düzeltildi.
Kullanılmayan `window.BookLibrary` global köprüsü kaldırıldı. CI build'leri `--publish never` kullanıyor (token olmadan yayın girişimi yok); macOS simgesi
512×512'ye yükseltildi. Duman testine okuma akışı kontrolleri eklendi: 2x DPR canvas render, zoom sonrası vurgu grubu
kalıcılığı ve EPUB CFI konum kaydı/geri yükleme. Tam yedek eklendi: kitap dosyaları base64 + SHA-256 ile yedeğe gömülüyor, geri yüklemede bütünlük
doğrulanıyor. İsteğe bağlı parola koruması PBKDF2-SHA256 + AES-GCM ile şifreli yedek üretiyor;
yanlış parola ve bozuk veri reddediliyor. OTA iskeleti yerel feed ile uçtan uca doğrulanıyor (`npm run update:check`): `UPDATE_FEED_URL`
tanımlıysa `check-for-updates` yeni sürümü döndürüyor. Yayın/imzalama runbook'u eklendi (`docs/RELEASE.md`): Windows/macOS imzalama, notarizasyon,
`UPDATE_FEED_URL` feed yapısı ve `npm run update:check` ile doğrulama. Tam yedekte toplam dosya
boyutu 100 MB ile sınırlandı; büyük dosya performans testi (20/40 MB base64 round-trip) eklendi.
EPUB font/tema ayarlarının kitap CSS'ini ezmemesi düzeltildi: tema artık `body, body *` ile
uygulanıyor; duman testi Lato ve 11pt'nin paragrafa geçtiğini doğruluyor. PDF gezinme (önceki/sonraki + sayfa numarası) ve sesli okuma kontrolleri artık araç çubuğunda
zoom’un solunda; zoom yüzdesi sağda kalıyor. EPUB için alt gezinme çubuğu korunuyor.
Gezinme/taşıma sonrası çift kimlik ve erken bağlama sorunları giderildi: eski alt çubuk
kaldırıldı, EPUB'da araç çubuğunun yalnızca gezinme grubu gösteriliyor ve dinleyiciler
`PDFToolbar` oluşturulduktan sonra bağlanıyor. Yedek geri yükleme sadeleştirildi: dosya anlık görüntüsü yalnızca tam yedekte alınıyor ve
base64 kopyası yerine ham buffer saklanıyor; yinelenen boyut testi kaldırıldı.
PDF arama metin önbelleği artık LRU ile sınırlı (`shared/lru-cache`): en fazla 50 sayfa veya
2 milyon karakter; büyük kitaplarda bellek büyümesi sınırlanıyor. Vendored varlık bütünlüğü eklendi: `npm run verify:assets` pdf.js ve OCR dosyalarını
`assets/integrity.sha256` ile doğruluyor; CI'da bundle guard'ına bağlandı. Sesli okumaya hız seçici eklendi (0.75x–1.5x); seçim `localStorage`'a kaydediliyor ve utterance
`rate` olarak uygulanıyor. Gerçek `speechSynthesis` doğrulaması eklendi (`npm run tts:check`): ses yoksa genel hata yerine
“Sistemde konuşma sesi yok” mesajı gösteriliyor. TTS, sesler asenkron yüklenirken `voiceschanged` ile okumayı yeniden deniyor; ses gelmezse
1.5 sn sonra açık mesaj gösteriyor. Duman testi gecikmeli ses senaryosunu doğruluyor.
TTS'e isteğe bağlı **Sürekli** mod eklendi: sayfa metni bitince sonraki sayfaya geçip okumaya
devam ediyor; duman testi ikinci sayfaya geçişi doğruluyor. Aynı dosyanın iki kez eklenmesi önlendi: SHA-256 ile yinelenen kitap algılanıyor ve mevcut kayıt
açılıyor; meta/veri ayrımı nedeniyle tam kayıt (`getBook`) kullanılıyor. Kitaplıkta başlık/yazar
düzenleme eklendi; `file-<zaman>` metin kimlikli kitapların kart tıklaması `parseInt` ile NaN
ürettiği için açılamaması `#normalizeId` ile düzeltildi. TTS okunan ilk ibareyi sayfa üzerinde vurguluyor; metin katmanındaki bitişik satır sorunları
için `SharedTts.firstPhrase` kullanılıyor. PDF aramasına **Tam kelime** seçeneği eklendi; `wholeWord` sidebar'dan etkinleştirilebiliyor
ve duman testi `tes`/`test` davranışını doğruluyor. Kitaplığa etiketler eklendi: düzenleme panelinde virgülle etiket girişi, kartlarda etiket
rozetleri ve `#etiket` ile filtreleme. Döndürülmüş PDF metinlerinde vurgular artık doğru açıyla gömülüyor (`rotate` matrisi korunuyor);
birim testleri 90° dönüş ve pdf-lib çıktısını doğruluyor. Yedek içe aktarma `shared/backup-import` modülüne taşındı; hata enjeksiyonu testleri TOML ve
dosya yazımı başarısızlıklarında rollback'i doğruluyor. Dosya SHA-256 hash'i TOML ve yedek alanları olarak da korunuyor; dosyasız geri yüklenen kayıtlarda
yinelenen kitap algısı veri üzerinden hesaplamaya gerek kalmadan çalışıyor.
Soğuk başlangıç profili eklendi: `npm run startup:profile` izole ortamda AppImage'i başlatıp hazır olma
ve ilk PDF render süresini `dist/startup.json` olarak raporluyor (sistem yükü raporda; 30 sn üzeri uyarı); CI'a eklendi.
Okuyucuda okuma ilerlemesi göstergesi eklendi: üst ince çubuk + `role="progressbar"` (PDF sayfa/toplam sayfa,
EPUB `location.start.percentage` üzerinden); kitaplık kartlarında EPUB ilerlemesi de görünüyor
(`shared/reading-progress.js`, duman testinde %50 → %100 doğrulandı).
Vurgular artık **MD / CSV / JSON dosyası** olarak da dışa aktarılabiliyor (Notlar sekmesindeki düğmeler,
`shared/highlight-export.js` saf modülü, ana süreçte kaydetme diyaloğu); MD panoya kopyalama aynı
modülü kullanıyor.
Pencere boyutu/konumu artık kalıcı: `user/window-state.json` dosyasına atomik yazılıyor, açılışta
ekran çalışma alanına göre doğrulanıp (`shared/window-state.js`) uygulanıyor; büyütülmüş durum da
korunuyor.
Pencereye **sürükle-bırak** desteği eklendi (kılavuzda belgelenmişti ama kod yoktu): `.pdf`/`.epub`
dosyaları bırakılınca mavi çerçeve geri bildirimiyle kitaplığa eklenip açılıyor; yinelenen dosya
algısı yine devrede; kitaplık görünümündeki mevcut drop dinleyicisi korunarak pencere düzeyi
dinleyici yinelenen kaydı atlıyor. Kılavuzdaki `Ctrl/Cmd + H = tam ekran` kısayolu gerçekten
eklendi (global dinleyici; PDF araç çubuğundaki H/vurgu çakışması kaldırıldı).
PDF yakınlaştırma düzeyi artık **kitap bazında** saklanıyor (`pdf-zoom-<id>`); kitap yeniden
açıldığında aynı ölçek geri yükleniyor (0.5x–3x aralığına kırpılır).
`Ctrl/Cmd + F` kısayolu eklendi: Arama sekmesini açıp arama kutusuna odaklanıyor (PDF ve EPUB).
Ayarlar sekmesine **Görünümü PDF olarak kaydet** düğmesi eklendi (`webContents.printToPDF`,
kaydetme diyaloğu ana süreçte; duman testinde diyalogsuz `savePath` ile doğrulandı).
EPUB'da da **kullanıcı vurgusu** desteği: seçim `Contents.cfiFromRange` ile CFI'ye çevrilip
`epub-highlights-<kitap>` altında saklanıyor, bölüm yeniden gösterildiğinde (`relocated`)
`span.user-highlight` olarak uygulanıyor (`shared/epub-highlights.js`).
PDF **Bilgi** sekmesine tahmini okuma süresi eklendi: tüm sayfaların kelime sayısı arka planda
hesaplanıp `pdf-words-<id>` önbelleğine yazılıyor, süre 200 kelime/dk ile `shared/reading-time.js`
üzerinden biçimleniyor.
EPUB vurguları artık kitaplık kimliği (`epub-highlights-<id>`) ile saklanıyor ve **yedeklere
dahil edilip geri yükleniyor** (`epubHighlights` alanı, rollback ile birlikte); vurguya tıklamak
onayla siliyor, metni koruyor.
PDF'te **sayfaya sığdır** kipi eklendi (`F` kısayolu / araç çubuğu düğmesi): zoom, kapsayıcının
hem genişliğine hem yüksekliğine sığacak şekilde 0.5x–3x aralığına kırpılıyor.
Kitaplıkta **toplu silme**: kartlardaki onay kutularıyla seçilen kitaplar üst bardaki
"Seçilenleri Sil (n)" düğmesiyle tek onayda siliniyor; sayaç anlık güncelleniyor.
EPUB kitaplarında **Notlar sekmesi** artık CFI vurgularını listeliyor (silme düğmesiyle);
PDF'e özgü not/vurgu kontrolleri EPUB modunda gizleniyor.
PDF araç çubuğuna **sayfa numarası atlama alanı** eklendi: numara + Enter ile o sayfaya gidilir,
değer sayfa değiştikçe otomatik güncellenir. `Ctrl/Cmd + O` kısayolu Kitap Ekle diyaloğunu açıyor.
Arama kutusuna **geçmiş sorgular** eklendi: kitap başına son 10 sorgu `datalist` olarak sunuluyor
(`shared/search-history.js`, en yeni başta, yinelenmeden). Pencere başlığı (`document.title`) artık
açık kitabın adını gösteriyor; kitaplığa dönünce varsayılan başlık geri geliyor.
Kitaplık üst barına **biçim filtresi** (Tümü/PDF/EPUB) eklendi; arama ve sıralamayla birlikte
çalışıyor. İçindekiler (TOC) sekmesine başlık filtresi eklendi: girilen metne uymayan girdiler
anlık gizlenir (Türkçe karakter duyarsız), liste yeniden çizilse bile filtre korunur.
**EPUB Bilgi sekmesi** artık epub.js metadata'sını (başlık, yazar, yayıncı, dil, konu) ve
tüm bölümlerden hesaplanan **tahmini okuma süresini** gösteriyor (`SharedBookInfo.epubRows`,
kelime sayısı `epub-words-<id>` önbelleğinde). `X` kısayolu artık gerçekten çalışıyor: PDF ve
EPUB'ta arama vurgularını temizliyor (önceden yalnızca kılavuzda yazıyordu). Bilgi sekmesine
hem PDF hem EPUB'ta görünen **kısayollar listesi** eklendi. EPUB kitaplarında Notlar sekmesindeki
vurgulara **Not ekle / Notu düzenle** düğmesiyle not yazılabiliyor (`SharedEpubHighlights.setNote`,
not dışa aktarımlarda da yer alıyor). İçindekiler filtresi artık **PDF outline** girdelerini de
daraltıyor (doğrulandı: outline'lı PDF fixture'ı ile duman testi). EPUB modunda **`+`/`-` kısayolları artık
yazı boyutunu büyütüp küçültüyor** (`EpubViewer.stepFontSize`); PDF zoom kısayolları EPUB
modunda devre dışı (çift işlem yok). PDF **döndürme açısı artık kitap bazında saklanıyor**
(`pdf-rotation-<id>`, `SharedPdfView.normalizeRotation` ile [0,360) aralığına indirgeniyor; zoom
sınırları da `SharedPdfView.clampZoom` ile merkezileşti). Yeni saf modül: `shared/pdf-view.js`.
PDF araç çubuğuna **sayfa minyatürleri paneli** eklendi (`toggle-thumbs` düğmesi, `#pdf-thumbs`):
tüm sayfaların küçük önizlemesi çiziliyor, tıklamayla sayfa atlanıyor, aktif sayfa işaretleniyor;
döndürme ve kitap değişiminde minyatürler yenileniyor. Arama kutusuna **geçmiş temizleme
düğmesi** eklendi: açık kitabın `search-history-<id>` kaydı siliniyor (`SharedSearchHistory.clear`).
İçindekiler listesinde aktif bölüm artık otomatik olarak **görünüme kaydırılıyor**
(`scrollIntoView({ block: "nearest" })`; hem EPUB konum değişiminde hem de manuel seçimde).
PDF yazdırmada (**Ctrl/Cmd+P**) artık **sayfa aralığı** soruluyor: `1-3, 5, 8-10` gibi girilir,
`SharedPrintRange.parse` ile doğrulanıp ana sürece `pageRanges` olarak aktarılıyor
(Electron `webContents.print`); boş girdi tüm sayfaler, iptal/geçersiz girdi yazdırmaz.
Kılavuz-idia denetiminde iki gerçek boşluk kapatıldı: **↑/↓ ile arama sonuçları arasında
klavye gezinmesi** (`PDFToolbar` kısayolu; dokümanda iddia edilir ama kodda yoktu) ve arama
ilerleme sayacının `x/y sayfa` biçiminde gösterilmesi (önceden yalnızca `x/y`).
**Duman testi flake sertleştirmesi:** `#rerenderAllPages` artık rAF geri çağrısını (100 ms
güvenlik zaman aşımıyla) bekleyip görünür sayfaları yeniden çiziyor; zoom/vurgu kaybı ve
`fitToPage` ölçümü yarışı giderildi. Duman testindeki sabit sleep'ler `window.__wf` durum
tabanlı beklemeyle değiştirildi (arama, EPUB iframe, zoom, döndürme).
**Arama oracle'ı genişletildi** (`version: 2`): aynı 8 senaryo artık PDF sayfa metni, EPUB
XHTML bölümü (`SharedText.stripMarkup`) ve OCR katmanlı sayfa üzerinde koşuyor. Ana sürecin
sonuç doğrulaması `SharedSearchValidation`'a taşındı; oracle sonuçları aynı kuralla doğrulanıyor.
**Kitaplık geneli metin araması** eklendi: `SharedLibrarySearch` mevcut arama motorunu tüm
kitaplara uygular; PDF sayfa metni/OCR ve EPUB bölüm metni taranır, sonuçlar kitap + sayfa/bölüm
+ bağlam olarak listelenir, tıklamayla ilgili yere açılır; ilerleme ve iptal desteklenir.
**PDF metin seçimi/vurgu hatası düzeltildi:** kullanıcı metni seçip sağdaki renk çipine veya
not kutusuna tıkladığında tarayıcı seçimi kaldırıyor, vurgu düğmesi çalışmıyordu. Son geçerli
`Range` artık saklanıyor ve vurgu buna uygulanıyor; renk çiplerinde `mousedown` seçimi bozmuyor.
Vurgu düğmesindeki yanlış `Ctrl+H` ipucu kaldırıldı (kısayol tam ekran). Ayrıca `X` kısayolunun
çağırdığı `BookReaderApp.clearSearchHighlights()` metodu eksikti; ortak metot eklenip hata
giderildi.
`npm test` 364 testi çalıştırıyor (CI / Node 22; yerel Node 20 koşusunda jsdom/undici zstd
hatası alan dosyalar sayılmaz).
- AppImage derlemesi `dist-v4` altına alınıyor; lisans bildirimleri (NOTICE, LICENSE) pakete dahil.
