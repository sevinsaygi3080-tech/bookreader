# Değişiklikler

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
uygulanıyor; duman testi Lato ve 11pt'nin paragrafa geçtiğini doğruluyor. `npm test` 166 testi çalıştırıyor (gerçek
Tesseract ile uçtan uca tanıma ve düzeltme dahil).
- AppImage derlemesi `dist-v4` altına alınıyor; lisans bildirimleri (NOTICE, LICENSE) pakete dahil.
