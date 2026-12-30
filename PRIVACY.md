# Gizlilik

BookReader çevrimdışı çalışır. Uygulama kodu, fontlar ve kütüphaneler paketin içindedir;
açılış sırasında üçüncü taraf bir sunucuya istek gönderilmez.

## Yerel olarak saklanan veriler

| Veri | Yer | Amaç |
| --- | --- | --- |
| Kitap dosyaları ve kapaklar | IndexedDB (`BookLibrary`) | Kitaplığı oluşturmak |
| Meta veri ve son okuma konumu | `<userData>/user/library.toml` | Kitapları listelemek, kaldığın yerden devam etmek |
| Arama sorgusu ve eşleşen metin parçaları | `<userData>/user/search/` | Arama geçmişi / tanılama |
| Vurgular ve okuma ayarları | IndexedDB / `localStorage` | Kullanıcı tercihleri |
| Main süreç çökme kaydı (zaman/tip/mesaj/kırpılmış stack) | `<userData>/user/main-errors.log` | Tanılama (son 50 kayıt) |

Bütün bu veriler cihazınızdadır; uygulama bunları hiçbir yere göndermez.

## Arama günlüğü

`log-search-results` IPC'si, aradığınız metni ve eşleşen parçaları yerel bir TOML dosyasına
yazar. Kitap başına **en son 100 arama** tutulur; eski dosyalar otomatik silinir.

Ayarlar sekmesindeki **"Aramaları yerel dosyaya kaydet"** kutusunu kaldırarak günlüğü
tamamen kapatabilir, **"Günlükleri temizle"** düğmesiyle mevcut kayıtları silebilirsiniz.
Dosyalar `<userData>/user/search/<kitap>/` altındadır ve hiçbir yere gönderilmez.

**Yedek dosyası** (`Yedek Al`) kitap metaverisi, vurgular ve OCR metinlerini içerir;
arama günlüklerini içermez. Yedek dosyası cihazınızdan çıkarılırsa bu veriler de çıkar.

## Ağ erişimi

- Harici bağlantılar yalnızca siz tıkladığınızda, http/https şemalarıyla sistem tarayıcısında açılır.
- PDF içindeki bağlantılar aynı güvenli açma kuralına tabidir.
- İzin istekleri (kamera, mikrofon, bildirim vb.) reddedilir; yalnızca pano izinleri kullanılır.
- OPDS katalogları: katalog/feed istekleri yalnızca siz bir kataloga göz attığınızda veya kitap
  indirdiğinizde, ana süreçten http/https üzerinden yapılır. Yerel/ağ içi adresler (loopback,
  özel IP aralıkları, cloud metadata) SSRF korumasıyla engellenir; renderer tarafı dış ağa
  erişmez (CSP `connect-src` yalnızca yerel şemaları kapsar).
- ISBN üstveri zenginleştirme: yalnızca kitabı düzenlerken "Üstveriyi Zenginleştir" düğmesine
  basarsanız kitabın ISBN'i Open Library'ye (openlibrary.org) ana süreçten gönderilir;
  başlık/yazar/konu/kapak yanıtı cihazınızda saklanır, başka hiçbir yere gönderilmez.

## Hata bildirimi (tanılama raporu)

"Tanılama Raporu" düğmesi yalnızca cihazınıza bir JSON dosyası yazar; bu dosya hiçbir yere
gönderilmez. Dosya kaydedildikten sonra:

- Derleme sırasında `BOOKREADER_ISSUE_URL` ortam değişkeniyle bir rapor hedefi yapılandırılmışsa
  (ör. kendi issue takipçiniz), bu adres varsayılan tarayıcınızda **taslak** olarak açılır;
  siz göndermeden hiçbir veri çıkmaz. Bu değişken ayarlı değilse (varsayılan) hiçbir dış adres
  açılmaz ve rapor panoya kopyalanır.
- Rapor içindeki mutlak dosya yolları yalnızca dosya adına indirilir.
- Rapor, main süreç çökme kayıtlarını (`main-errors.log`, en son 50 kayıt) da içerir;
  bunlar yalnızca zaman/tip/mesaj ve kırpılmış stack bilgisidir, kitap içeriği veya
  arama metni içermez.

## Verilerin silinmesi

Kitap silme işlemi hem IndexedDB'deki meta kaydı/veriyi hem de TOML kaydını kaldırır.
Uygulamayı tamamen kaldırmak için `<userData>/user` klasörünü ve tarayıcı profilindeki
`BookLibrary` veritabanını silebilirsiniz.
