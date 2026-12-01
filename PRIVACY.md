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

## Verilerin silinmesi

Kitap silme işlemi hem IndexedDB'deki meta kaydı/veriyi hem de TOML kaydını kaldırır.
Uygulamayı tamamen kaldırmak için `<userData>/user` klasörünü ve tarayıcı profilindeki
`BookLibrary` veritabanını silebilirsiniz.
