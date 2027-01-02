# Kullanım kılavuzu

## Kitap açma

- Kitaplıktaki bir kitaba tıklayın, veya
- `Ctrl/Cmd + O` ile dosya seçme diyaloğu, veya
- Kitabı pencereye sürükleyip bırakın, veya
- Komut satırında `BookReader kitap.pdf` / `kitap.epub` çalıştırın (Türkçe karakterli yollar desteklenir), veya
- Dosya ilişkilendirmesiyle (`.epub`, `.pdf`) açın.

İkinci örnek açılışta dosya mevcut pencerede açılır (tek örnek kilidi).

**Yinelenen kitaplar**: aynı içerikli dosya ikinci kez eklenmeye çalışıldığında
yinelenen oluşturulmaz — kitaplıkta zaten var bildirimi gösterilir. Tespit
içerik özetine (SHA-256) dayalıdır; dosya adı veya yolu farklı olsa da aynı
içerik yakalanır.

**Sabit yerleşimli EPUB'lar** (çocuk kitabı, sanat kitabı, EPUB biçiminde çizgi
romanlar): `rendition:layout: pre-paginated` kitaplar desteklenir — her sayfa
olduğu gibi görünüme sığdırılır (yeniden akış yoktur); sayfalar arası gezinme
eskisi gibi çalışır.

Kitap kartının sol üst köşesindeki **onay kutusu** ile birden fazla kitabı seçip üst bardaki
**Seçilenleri Sil** düğmesiyle toplu silebilirsiniz (onay ister). Tek karttaki çöp düğmesi
yalnızca o kitabı siler. Silme, kitabı **çöp kutusuna taşır**: dosya, OCR metni ve vurgular
korunur; kitap listeden ve arama sonuçlarından düşer. Üst bardaki **Çöp Kutusu** düğmesiyle
görünümü açıp kitabı geri yükleyebilir veya kalıcı olarak silebilirsiniz; 30 günden eski
kayıtlar otomatik kalıcı silinir (**Çöp Kutusunu Boşalt** ile hepsini hemen de silebilirsiniz).
Kitap kartına sağ tıklamak **Aç / Düzenle / Bağlantıyı Kopyala / Çöp Kutusuna Taşı**
menüsünü açar (çöp görünümünde geri yükle/kalıcı sil). Metin seçimine sağ tıklamak
**Kopyala** (PDF'te ayrıca **Vurgula**) sunar; giriş kutularında sağ tık
**Kes/Kopyala/Yapıştır** sağlar.
Üst bardaki kontrollerle başlık/yazara göre arama (`#etiket` ile
etiket), sıralama (eklenme tarihi / son okunan / başlık) ve **biçim filtresi** (Tümü/PDF/EPUB)
yapılır. Kitaplık üstündeki **“Tüm kitaplarda ara…”** kutusu yalnızca açık kitapta değil,
kitaplıktaki **her kitabın içeriğinde** metin arar: sonuçlar kitap adı, biçim, sayfa/bölüm ve bağlam parçası
olarak listelenir; bir sonuca tıklamak o kitabı ilgili yerde açar. Uzun kitaplıklarda ilerleme
gösterilir, **İptal** düğmesi aramayı durdurur; taranmış sayfalarda OCR metni de aranır.
Sonuçlar panelden **MD/CSV** olarak dışa aktarılabilir; başlıktaki **Vurguları Dışa Aktar**
ise tüm kitaplardaki vurguları tek dosyada toplar (ana düğme Markdown; düğmenin yanındaki
**CSV** / **JSON** biçim grubu aynı içeriği diğer biçimlerde kaydeder — notlar panelindeki
kitap bazlı MD/CSV/JSON düğmelerinin kitaplık karşılığı). İki arama birbirinin
yerine geçmez: üstteki **Kitap ara** başlık/yazara göre anında filtrelerken alttaki
**Tüm kitaplarda ara** içeriklerde arar; kitap aramasında **Enter** aynı sorguyu
içerik aramasına taşır. Okuyucuda üst bardaki odak düğmesi (veya **F** tuşu) kenar
menüsünü ve barları gizler; **Esc** odak modundan çıkar. Kitap düzenleme
panelindeki **DOI veya ISBN** alanına bir tanımlayıcı girdikten sonra
**Üstveriyi Zenginleştir (ISBN/DOI)** düğmesi basıldığında Open Library (ISBN)
veya DataCite/Crossref (DOI) üstverisini çekip başlık/yazar/konu/kapağı doldurur.
Başlıktaki **Eksik Üstverileri Tamamla (ISBN/DOI)** düğmesi aynı işi ISBN/DOI
kaydı olan ve eksiği olan
kitapların tamamına uygular; dolu alanlar ezilmez, kapak yalnızca eksikse bağlanır.
Son açılan ve henüz bitirilmemiş kitaplar kitaplık üstündeki şeritte ilerleme yüzdesiyle
görünür; biten kitaplar şeritten düşer.

## Akıllı listeler

Kitaplık görünümünde okuma durumuna göre listeyi daraltan hazır filtreler vardır:

- **Okunmadı:** hiç açılmamış kitaplar.
- **Devam eden:** başlanmış ama bitirilmemiş kitaplar — kapaktaki ilerleme çubuğu
  bu filtreyle aynı kaynaktan hesaplanır (gördüğünüz ilerleme = filtrenin girdisi).
- **Bu ay eklenenler:** bu ay kütüphaneye eklenen kitaplar.

Filtreler arama/biçim/sıralama ile birleşir; birleşim adlandırılmış görünüm olarak
kaydedilebilir (en fazla 12 görünüm, aynı ad yeniden kaydedilir).

## Kısayollar

Uygulama içinde **F1** her bağlamın kısayollarını gösteren yardım panelini açar
(aşağıdaki tabloların uygulama içi karşılığı; `Esc` veya **Kapat** ile kapanır).

### Kitaplık

| Tuş | İşlev |
| --- | --- |
| `←`, `→`, `↑`, `↓` | Kartlar arasında gezin (odak halkası görünür) |
| `Home` / `End` | İlk / son kart |
| `Enter`, `Boşluk` | Odaktaki kitabı aç |
| `Ctrl/Cmd + K` | Hızlı kitap geçişi paleti: başlık/yazara göre ara, `Enter` ile aç |

Kitaplık ızgarasında `Tab` odak noktasına (son gezilen karta) girer.

### PDF okuyucu

| Tuş | İşlev |
| --- | --- |
| `←`, `PageUp` | Önceki sayfa |
| `→`, `Space`, `PageDown` | Sonraki sayfa |
| `Home` / `End` | İlk / son sayfa |

Araç çubuğundaki sayfa numarası alanına bir numara yazıp `Enter` ile o sayfaya atlayabilirsiniz.
Araç çubuğundaki **minyatür düğmesi** sol kenarda bir sayfa minyatürleri paneli açar; minyatüre
tıklamak o sayfaya gider, aktif sayfanın minyatürü vurgulanır (döndürmede minyatürler de döner).
| `+`, `=` | Yakınlaştır |
| `-`, `_` | Uzaklaştır |
| `0` | Yakınlaştırmayı sıfırla |
| `w`, `W` | Genişliğe sığdır |
| `f`, `F` | Sayfaya sığdır (tüm sayfa görünür; sığdırma kipi etkinken döndürmede sayfa yeni yöne yeniden sığdırılır) |
| `r` | Sağa döndür (sayfa dönerken metin katmanı da döner; seçim dikine olur) |
| `R` (Shift+R) | Sola döndür |
| `Enter` | Arama sonucunu uygula |
| `↑`, `↓` | Önceki / sonraki arama sonucu |
| `Esc` | Arama panelini kapat |
| `Alt` + `↓` / `Alt` + `↑` | Sonraki / önceki notu aç (Notlar paneli sırası; uçta başa/sona döner) |
| `Ctrl`/`Cmd` + `Z` | Son vurgu silmesini geri al; not alanındayken son not düzenlemesini geri al |

Not düzenlemesine geri al tek adımdır: yanlış yazılan not, not alanında `Ctrl`/`Cmd` + `Z` ile eski hâline döner. Not kısayolları yazı alanı dışında çalışır. `Alt` + `↓` notu açar ve odağı Notlar
panelindeki satırda bırakır; tuşa art arda basarak notlar arasında gezebilirsiniz.
| `Ctrl/Cmd + P` | Yazdırma (sayfa aralığı sorar: `1-3, 5, 8-10`; boş = tümü, iptal = vazgeç) |
| `Ctrl/Cmd + H` | Tam ekran |

Yakınlaştırma düzeyi ve **döndürme açısı kitap bazında saklanır** (`pdf-zoom-<id>`,
`pdf-rotation-<id>`): aynı kitabı yeniden açtığınızda kaldığınız ölçek ve açı ile açılır.

### Arama ve kopyalama

- Arama **yalnızca sağ kenar menüsündeki "ara" sekmesinde** yapılır (PDF ve EPUB için aynı).
  Araç çubuğunda arama kutusu veya sonuç paneli yoktur. `Ctrl/Cmd + F` arama sekmesini açar
  ve kutuya odaklanır.
- Sonuçlar aynı sekmede listelenir; `↑/↓` düğmeleriyle sonuçlar arasında gezinebilir,
  `X` düğmesiyle aramayı temizleyebilirsiniz. Büyük PDF'lerde sayaç `x/y sayfa` olarak
  ilerler ve arama sürerken `X` düğmesi aramayı iptal eder. Bir sonuca tıklamak ilgili
  sayfaya götürür. `MD` / `CSV` düğmeleriyle sonuçları dosyaya dışa aktarabilirsiniz.
  **Tam kelime** kutusu yalnızca kelime sınırındaki eşleşmeleri gösterir (ör. `tes` sonuç
  vermez, `test` sonuç verir).
  EPUB'ta da aynı sayaç, vurgular ve gezinme çalışır; `X` arama vurgularını temizler.
  Arama kutusu, o kitap için yapılan son sorguları (en fazla 10, en yenisi üstte) açılır liste
  olarak önerir; yanındaki **saat ikonu** o kitabın arama geçmişini temizler.
- Ayarlar sekmesinde **"Aramaları yerel dosyaya kaydet"** kutusunu kaldırabilir,
  **"Günlükleri temizle"** ile yerel arama kayıtlarını silebilirsiniz. Kitap başına en son
  100 arama saklanır (bkz. [Gizlilik](../PRIVACY.md)).
- Seçili metni kopyalamak için `Ctrl/Cmd + C`.
- Input alanlarındayken ok tuşları sayfa gezinmesi için kullanılmaz.

## Okuma ilerlemesi

Okuyucunun en üstünde ince bir **ilerleme çubuğu** vardır; ekran okuyucular için
`role="progressbar"` ile yüzdeniz duyurulur (ör. "%50 okundu", kitap bitince
"Kitap tamamlandı"). PDF'de sayfa / toplam sayfa, EPUB'da bölüm yüzdesi
(`location.start.percentage`) üzerinden hesaplanır. Kitaplık kartlarında da aynı
yüzde ince çubuk olarak görünür. Çubuk üzerindeki ince gri çentikler içindekilerdeki
bölümleri gösterir; tıklamak ilgili bölüme/sayfaya götürür. Açılan kitaplar üstte
sekme olarak kalır; sekmeye tıklamak kitaba döner, × konumdan ayrılmadan kapatır.
Kitaplık görünümüne dönerseniz sekmeler korunur; uygulama yeniden açıldığında
okuyucu açıksa kaldığınız kitap geri gelir. EPUB'da çentik
konumları, konumlar (locations) hazırsa bölümün ilk konum yüzdesinden hesaplanır;
hazır değilse spine sırasındaki yaklaşık konum kullanılır.

**Okuma geçmişi ısı haritası:** **İstatistikler** sekmesi son 13 haftanın okuma
sürelerini görsel bir ısı haritasıyla gösterir (hafta × gün grid'i): hücre
gölgesi o günkü okuma süresini belirtir (Az → Çok lejantı), hücre üzerine gelmek
tarihi ve süreyi gösterir. Veri tüm kitapların istatistiklerinden yerel olarak
toplanır (ağ kullanılmaz); haritanın üstünde aktif gün sayısı ve toplam süre
özet satırı bulunur.

## Özet ve soru-cevap (yerel)

Okuma çubuğundaki **AI Özet** düğmesi yerel bir özet ve soru-cevap paneli açar —
**ağ yok, API anahtarı yok**: her şey okuduğunuz sayfa/bölümün metni üzerinde çalışır.

- **Özet**: Cümleler belgenin kendi istatistiklerinden kurulan bir grafikte
  puanlanır (TextRank tarzı merkezilik + ilk cümle eğilimi); neredeyse aynı
  cümleler elenir (MMR). Üç cümle seçilir, orijinal sırayla gösterilir; anahtar
  sözcükler ve sıkıştırma oranı panelde görünür.
- **Soru**: Sorunuz Türkçe hafif kök ayrıştırmasıyla cümlelerle eşleştirilir
  ("kitapların" sorgusu "kitapta" cümlesini bulur); en ilgili cümleler listelenir.
- Dürüst sınır: extractive — orijinal cümleler seçilir, yeniden ifade üretilmez;
  özet referans/akademik metinde en başarılı sonuç verir.

## Kenar menüsü

PDF ve EPUB için ortak düğme açar. **İçindekiler, Arama, Notlar, Bilgi, İstatistikler ve Ayarlar ayrı sekmelerdir** (İstatistikler'de açık kitabın ilerleme/süre özeti, genel özet ve toplam boyut + PDF/EPUB kırılımı + en büyük kitaplar Depolama bölümü gösterilir; Ayarlar'dan günlük okuma hedefi seçilirse günlük, haftalık ve aylık hedef ilerleme satırları da görünür, hedefler aşıldığında birer kez bildirim gösterilir);
bir sekmeli tıkladığınızda diğerleri gizlenir. Açılışta İçindekiler sekmesi açıktır.
PDF modunda Ayarlar sekmesi gizlidir (EPUB'e özeldir). PDF içindekileri PDF outline'tan
doldurulur; bir girdiye tıklamak ilgili sayfaya gider. Adlandırılmış hedef (named destination) kullanan PDF'lerde içindekiler bağlantıları
da ilgili sayfaya götürür. İçindekiler listesinin üstündeki
**filtre kutusu** ile girdi başlıklarına göre anlık daraltılabilir (Türkçe karakter duyarsız);
liste yeniden yüklendiğinde filtre korunur. Filtre, EPUB içindekiler kadar PDF outline
girdelerine de uygulanır. Okurken aktif bölüm (EPUB) her zaman liste içinde **görünüme
kaydırılır** (`scrollIntoView`) ve `aria-current` ile işaretlenir. **Bilgi** sekmesinde dosya adı,
sayfa sayısı, başlık, yazar, konu, anahtar kelimeler, oluşturan/üretici ve oluşturma/değiştirme
tarihleri gösterilir; PDF'de tanımlı olmayan alanlar `—` olarak görünür. EPUB Bilgi sekmesinde
başlık, yazar, yayıncı, dil, konu ve **tahmini okuma süresi** gösterilir; EPUB'te bu süre tüm
bölüm (spine) metninin kelime sayısından hesaplanır (200 kelime/dk varsayımıyla, kitap bazında
`epub-words-<id>` önbelleğine alınır). PDF'de sayfa metinlerinden hesaplanan **tahmini okuma
süresi** de gösterilir (kelime sayısı kitap bazında önbelleğe alınır). Klavye ile gezinirken
**İçeriğe geç** düğmesi EPUB içeriğine (PDF'de sayfa alanına) odaklanır; içerikten `Escape`
ile geri dönebilirsiniz. Konum göstergesi ekran okuyuculara değişiklikleri bildirir. Bilgi
sekmesinin en altında, hem PDF hem EPUB'ta geçerli **kısayollar listesi** yer alır
(`X` ile arama vurguları temizlenir, `Ctrl/Cmd+H` tam ekran, `Ctrl/Cmd+F` arama, `Ctrl/Cmd+O`
kitap ekleme, EPUB'ta `+`/`-` yazı boyutunu büyütür/küçültür).
PDF'de önceki/sonraki sayfa düğmeleri, sayfa numarası ve sesli okuma kontrolleri araç
çubuğunda zoom'un solundadır; zoom yüzdesi sağda kalır. EPUB'da bunlar alt gezinme çubuğundadır.
Gezinme çubuğundaki **oynat** düğmesi seçili metni, seçim yoksa açık sayfanın metnini sesli
okur; **durdur** düğmesi okumayı sonlandırır. Hız seçici ile 0.75x, 1x, 1.25x veya 1.5x
okuma hızı seçilebilir; seçim saklanır. Okunan ilk ibare sayfa üzerinde sarı vurgulanır.
**Sürekli** kutusu açıksa sayfa bitince okuma
sonraki sayfaya geçer. Taranmış sayfalarda OCR ile tanınan metin
okunur. Türkçe ses sistemde yüklüyse tercih edilir; hiç konuşma sesi yoksa oynat düğmesi
“Sistemde konuşma sesi yok” mesajını gösterir.

## Vurgu notları

Bir metni vurguladığınızda **Notlar** sekmesi otomatik açılır. Metni seçtikten sonra renk
çipine veya not kutusuna tıklasanız da seçim korunur; **vurgu düğmesi** son seçime uygulanır.
Buradan vurgu rengini
(sarı, yeşil, mavi, pembe) ve isteğe bağlı bir etiket seçebilir, notunuzu yazıp Kaydet'e
basabilirsiniz; ifadenin sağ üstünde belge sırasına göre sıra numarası görünür. Notlu bir vurguya tıkladığınızda
bir menü açılır: **Notu aç** (not düzenleyici), **Bağlantıyı kopyala** (`epubviewer://` konum
bağlantısı) ve **Vurguyu sil**. Notsuz vurguda menünün ilk maddesi **Not ekle** olur; Notlar panelindeki
`×` düğmesi onay sormadan siler. **Silinen vurgu, Notlar sekmesindeki durum satırında çıkan
“Geri al” bağlantısıyla geri getirilebilir** (12 saniye boyunca; yeni bir vurgu eklenirse,
kitap değişirse veya süre dolarsa silme kalıcı olur). “Tüm vurguları sil” de aynı yolu kullanır.
Vurgu kaydı bozulursa uygulama ham veriyi karantinaya alır ve yeni değişiklikleri yazmaz; Notlar
sekmesindeki **Kurtarmayı dene** düğmesi karantinadaki kayıttan okunabilen vurguları geri yükler
ve geri alınabilir. EPUB'da da vurgu bağlantısı çalışır: konum tam bir vurgunun başlangıcıysa
kopyalanan bağlantı vurguyu hedefler ve açan kişi vurguya götürülüp yanıp sönen vurguyu görür.
Üstteki ilerleme çubuğundaki renkli işaretlere tıklamak da ilgili sayfaya/bölüme gider. Notlar listesi klavyeyle gezilebilir: satırlar `Tab` ile odaklanır,
`Enter`/`Boşluk` ile not düzenleyici açılır; vurgu menüsü `Escape` ile kapanınca odak
vurgunun kendisine döner. Üstteki renk
düğmeleriyle not listesini renge göre filtreleyebilirsiniz. Notlar sekmesindeki arama kutusu
vurgu metninde, notta, etikette ve sayfada (EPUB'ta CFI'da) arar; sonuç renge göre filtreyle
birlikte daralır. Süzülmüş satırların numaraları değişmez. Notlar ve etiketler vurgu
kayıtlarıyla birlikte saklanır, yedekte ve dışa aktarmada yer alır. **Vurguları PDF'e göm**
düğmesi vurguları seçilen renkte kaynak sayfalara çizer, sonuna numaralı not özeti ekler ve
yeni bir PDF kaydeder. Taranmış sayfalarda metin katmanı yoksa vurgulanan metin, OCR
kelime konumlarından çizilir (sayfa döndürülmüşse veya OCR yoksa yalnızca özet sayfası
oluşur; çizilemeyen vurgu sayısı dışa aktarma sonunda bildirilir). **Etiketli (tagged/erişilebilir) PDF'lerde de metin seçimi ve vurgu çalışır:**
metin katmanı pdf.js'in `markedContent` yapısına uygun olarak konumlandırılır.

## Yedekleme

Kitaplık ekranındaki **Yedek Al** düğmesi kitap metaverisi, PDF ve EPUB vurguları (CFI) ve
OCR metinlerini sürümlü bir JSON dosyasına yazar. **Yedeği Yükle** ile bu dosyayı geri yükleyebilirsiniz;
mevcut kitap kayıtları güncellenir, vurgular ve OCR metinleri geri getirilir. **Kitap
dosyaları (PDF/EPUB) yedeğe dahil değildir:** geri yüklenen kitaplar kitaplıkta “Dosya eksik”
olarak görünür; karta tıklayıp dosyayı yeniden seçtiğinizde kayıt açılabilir hale gelir. **Tam
Yedek Al** düğmesi PDF/EPUB dosyalarını da yedeğe ekler; her dosyanın SHA-256 özeti geri
yüklemede doğrulanır ve bozuk dosya işlemi durdurur. Toplam dosya boyutu **100 MB**'ı aşarsa tam
yedek oluşturulmaz; büyük kitapları ayrı ayrı yedekleyin veya normal yedeği kullanın. **Parola ile şifrele** kutusunu işaretleyip
parola yazarsanız yedek PBKDF2 + AES-GCM ile şifrelenir; içe aktarmak için aynı parola gerekir.
Parolanızı unutursanız yedek açılamaz, bu yüzden güvenli bir yerde saklayın. Uygulama açılışında,
son otomatik yedekten 7 gün geçtiyse kitap dosyası olmadan aynı içerikli bir yedek sessizce alınır
(`user/backups/bookreader-backup-otomatik-<tarih>.json`); en yeni 3 yedek tutulur, eskileri silinir.
Toplam otomatik yedek boyutu **32 MB**'ı aşarsa en eski yedeklerden silinir; tek başına bu sınırı
aşan yeni yedek yazılmaz ve önceki sağlam yedek korunur.
Bu yedek de **Yedeği Yükle** ile geri yüklenebilir. İçe aktarma öncesinde
yedek doğrulanır; yazma sırasında bir hata olursa önceki kitaplık durumu geri yüklenir ve
kısmi kayıt bırakılmaz.

## FUSE'suz AppImage çalıştırma

Linux'ta FUSE yoksa, AppImage bağlanamazsa veya geçici dizin çalıştırmaya kapalıysa:
`--appimage-extract-and-run` seçeneğiyle çalıştırın. Bu seçenek FUSE veya yönetici
yetkisi gerektirmez; uygulama verisi aynı kullanıcı dizininde kalır.

```bash
./ePubViewer-<surum>.AppImage --appimage-extract-and-run
# noexec /tmp için:
mkdir -p "$HOME/.cache/appimage-run"
TMPDIR="$HOME/.cache/appimage-run" ./ePubViewer-<surum>.AppImage --appimage-extract-and-run
```

İmzayı doğrulamak için paketi yeniden imzalamayın; aynı dosya üzerindeki GPG doğrulama
adımları `docs/RELEASE.md` içindeki gibi çalışır.

## Tanılama raporu

Kitaplık ekranındaki **Tanılama Raporu** düğmesi hata bildirimine eklemek üzere bir JSON dosyası
yazdırır: uygulama/PDF.js/epub.js sürümleri, platform, kitaplık özeti (toplam kitap sayısı, biçim
dağılımı, kitap adları), son log kayıtları ve **son 20 kullanıcı eylemi** (kitap açma, arama,
vurgu, OCR, yedek) zaman çizelgesini içerir. **Gizlilik:** raporda mutlak dosya yolları
yer almaz (yalnızca dosya adları) ve loglar sınırlı uzunlukta tutulur.

## Taranmış PDF'ler (OCR)

Bir sayfa metin katmanı içermiyorsa, o sayfaya geldiğinizde OCR otomatik başlar. Yalnızca
seçili sayfa işlenir; kitabın tamamı taranmaz. Aynı sayfayı yeniden tanıtmak için ara
çubuğundaki **"Bu sayfayı OCR ile tanı"** düğmesini kullanın. Sonuç önbelleğe alınır,
sayfa yeniden açıldığında otomatik uygulanır ve aramaya dahil edilir. İlerleme araç
çubuğunda gösterilir; kitaplığa dönerek işlemi iptal edebilirsiniz. Araç çubuğundaki **TR/EN**
seçicisi OCR dilini değiştirir; her dilin sonuçları ayrı önbellekte tutulur ve dil değişince
sayfayı yeniden tanımanız gerekir.

`Kûfe`, `Akîl` gibi özel adlarda kaybolan `û/î` harfleri varsayılan sözlükle geri getirilir.
Kendi terimlerinizi eklemek için Konsol'dan `ePubViewer.addOcrWords(['Kûfe', 'Akîl'])`
çağrısını kullanabilirsiniz.

**Not:** Düşük çözünürlük, eğiklik ve iki sütunlu düzen tanıma doğruluğunu düşürür.

## Taranmış PDF'lerde kenar kırpma

Taranmış kitaplarda tarayıcı sık sık sayfa çevresinde geniş, düzensiz kenar
boşlukları bırakır. Araç çubuğundaki **"Kenarları kırp"** düğmesi (kırpma işareti
simgesi) örnek sayfalardaki kenar boşluklarını algılar ve yalnız içerik alanını
gösterir:

- Algılama muhafazakârdır: sayfa arkaplanı net beyaz veya siyah ve kenarlar
  kesintisizse kırpılır. Arkaplan belirsizse (fotoğraf, karışık renkler) veya
  sayfa büyük ölçüde içerikle doluysa kırpma YAPILMAZ — yanlış kırpma (içerik
  kaybı) yanlış kırpamamaktan kötüdür.
- Kırpma kitap bazında kaydedilir (zoom ayarı gibi) ve kitap yeniden açılınca
  otomatik uygulanır. Kitap döndürüldüğünde ayar korunur: kenarlar sayfa
  koordinat sisteminde takip edilir.
- Kırpma yalnız gösterimdir: metin seçimi, linkler, OCR ve vurgular tüm sayfa
  üzerinde eskisi gibi çalışır; yalnız görünen alan daralır.
- Aynı düğmeye yeniden basmak kırpma ayarını kaldırır.

Algılama beş örnek sayfada (baş, çeyrek, orta, üç çeyrek, son) yerel olarak
yapılır; ağ erişimi gerekmez.

## PDF form doldurma

Form alanları (AcroForm — metin alanı vb.) içeren PDF'lerde alanlar okuyucu içinde
doldurulabilir biçimde çizilir. Girilen değerler kitap açıkken korunur; kitap
kapatıldıktan veya uygulamadan çıkıldıktan sonra kaydedilmez.

## Vurgular

Bir metin parçasını seçip vurgulayabilirsiniz. Vurgu birden fazla satıra yayılabilir;
kitap yeniden açıldığında aynı yerde görünür. Vurguya tıklamak menüyü açar (notu aç /
bağlantıyı kopyala / sil); notsuz vurguda ilk madde **Not ekle** olur. Hiçbir silme yolu onay
penceresi açmaz; silme “Geri al” ile 12 saniye içinde geri getirilebilir.
EPUB'da da aynı şekilde seçim vurgulanır; EPUB vurguları CFI olarak (`epub-highlights-<kitap>`)
saklanır, bölüm yeniden gösterildiğinde otomatik uygulanır ve vurguya tıklamak onay sormadan
siler (aynı “Geri al” süresi geçerlidir).
EPUB vurguları yedeklere de dahil edilir. EPUB kitaplarında **Notlar** sekmesi bu vurguları
listeler; listedeki **Not ekle / Notu düzenle** düğmesi vurguya bir not yazmanızı sağlar
(not, vurgunun altında ve dışa aktarımlarda görünür), **Sil** düğmesi (veya içerikte vurguya
tıklamak) onay sormadan siler; Notlar sekmesinin durum satırındaki “Geri al” geri getirir.

Notlar sekmesindeki **MD / CSV / JSON** düğmeleri o anki kitabın tüm vurgularını (sayfa,
metin, renk, etiket, not) dosya olarak kaydeder; **Vurguları PDF'e göm** aynı vurguları
kaynak PDF'e çizerek kaydeder. **İçe aktar** düğmesi daha önce JSON olarak dışa aktarılmış
vurgu dosyasını bu kitaba ekler; aynı vurgu iki kez yazılmaz.

Kitap kartındaki **Düzenle** ile başlık, yazar ve etiketleri değiştirebilirsiniz. Etiketleri
virgülle ayırın; kitaplık aramasında `#etiket` yazarak o etikete sahip kitapları filtreleyin.
Üç alan da **Kaydet** ile hem kitaplığa hem `library.toml` dosyasına yazılır; bu yüzden
etiketler yedek alıp geri yüklediğinizde de korunur. Panelde **Enter** kaydeder,
**Esc** vazgeçer; kaydedilmemiş değişiklikte vazgeçme onay sorar, boş başlık kabul edilmez. Kitaplık üzerinden tek kitap
eklediğinizde (Kitap Ekle düğmesi ya da kitaplık alanına bırakma) bu panel kendiliğinden
açılır; toplu eklemede açılmaz. ISBN/DOI zenginleştirmesi yalnızca boş ya da yer-tutu
başlık/yazarı doldurur; elle düzelttiğiniz değerleri ezmez, konuları etiketlerinize ekler. Kitaplık üstündeki etiket çipleri (kullanım
sayılı) tıklamak `#etiket` filtresini uygular; çipteki kalem simgesi etiketi tüm
kitaplarda yeniden adlandırır. Düzenleme panelinde etiket alanına yazarken mevcut
etiketler önerilir. Arama/biçim/sıralama durumunuzu adıyla kaydedip (Görünümü Kaydet)
tek tıkla geri yükleyebilirsiniz; çipteki × kaydı siler. Kayıtlı görünümler bu cihazda
(localStorage) saklanır.

## Ayarlar

Tema, yazı tipi (Lato, Arbutus Slab, sistem fontları), boyut ve satır aralığı ayarlanabilir.
Seçim kitabın kendi CSS'ini de ezer; yani paragraf/span stilleri olan kitaplarda da uygulanır.
**Sayfa Düzeni** (EPUB): Tek sayfa (varsayılan), Otomatik (yeterli genişlikte — 800px
üzerinde — yayılı mode geçer) ve İki sayfa (her zaman yayılı) okuma modları seçilebilir;
seçim diğer okuma ayarları gibi global saklanır.
"Tüm Ayarları Sıfırla" yalnızca okuma ayarlarını siler; kitap konumları ve vurgular korunur.
**Tam Ekran** pencereyi tam ekran yapar (`Ctrl/Cmd + H`), **Görünümü PDF olarak kaydet** ise
o anki görünümü (PDF sayfası veya EPUB bölümü) PDF dosyasına kaydeder.
**Güncellemeler:** "Açılışta güncellemeleri denetle" işaretliyken uygulama açıldıktan kısa
süre sonra sessizce yeni sürüm denetler; sürüm hazır/indirilmiş ise ekranın sağ altındaki
bildirimden **Yükle / Şimdi yeniden başlat** ile uygulayabilirsiniz. Denetim yalnızca
GitHub Releases beslemesine gider (geliştirme ortamında kanal kapalıdır).

**Konum senkronizasyonu:** Okuma konumları **JSON dışa/içeri aktar** ile cihazlar arasında
dosyayla taşınır. **Buluta yükle (WebDAV)** aynı JSON'ı kendi WebDAV sunucunuzdaki
(Nextcloud vb.) adrese gönderir; **Buluttan indir** karşı cihazdan geri alır. Adres,
kullanıcı adı ve parola yalnızca bu cihazda saklanır; ağ erişimi yalnızca düğmeye
basınca olur. Yalnızca masaüstü uygulamasında çalışır. Birleştirme zaman damgasına
göre yapılır: gelen konum yerel konumdan eskiyse üzerine yazılmaz (atlandı sayılır).
Yükleme de önce bulutu indirip iki tarafı birleştirir ve koşullu yazar; başka cihaz
arada dosyayı değiştirmişse üzerine yazmak yerine hata verir. **Yedeği buluta yükle**,
aynı klasöre `bookreader-backup.json` olarak vurgu/not/yerimi/çizim/istatistik içeren
yedeği gönderir (kütüphanedeki yedek parolası işaretliyse şifreli); **Buluttan yedeği
indir** bu yedeği mevcut geri yükleme onayıyla uygular.

**Otomatik bulut yedeği:** Ayarlar → WebDAV bölümündeki **Yedeklemeleri otomatik
olarak buluta yükle** anahtarı, açılışta haftalık ritimle (yerel otomatik yedekle
aynı cadence) metadata yedeğini (vurgu/not/yer imi/çizim/istatistik — kitap
dosyaları hariç) aynı klasöre `bookreader-backup.json` olarak yükler. Sessiz arka
plan görevidir: sonuç durum satırında ve tanılama raporunda görünür, okuma akışı
toast'le kesilmez (çevrimdışıysanız ya da sunucuya ulaşamıyorsanız başarısızlık
normaldir — uygulama çevrimdışı önceliklidir). İki kapı: anahtar kapalıyken hiç
çalışmaz; **otomatik yedek şifresi (parola kasası) açıksa yükleme şifreli yapılır**
— yedek, ana süreçte kasa parolasıyla şifrelenir (düz metin cihazdan çıkmaz, parola
arayüze geçmez), aynı parola ile geri yüklenir; işletim sistemi kasası
kullanılamıyorsa akış tamamen atlanır (düz metin yüklenmez). Kurtarma: **Buluttan
yedeği indir** + dosyası eksik kitapları yeniden ekleyin (eksik dosya onarımı
otomatik bağlanır).

**Kapak üretimi:** Kapağı olmayan kitapların kartında başlık ve yazarından renkli bir
kapak otomatik gösterilir. Kalıcı olmasını isterseniz Ayarlar'daki **Kapaksız kitaplara
kapak üret** düğmesi bu kapakları kitap kaydına yazar.

## Sözlük

Metinde bir kelimeye çift tıkladığınızda sözlük açıklaması küçük bir kutuda görünür.
**Sözlükte ara (TDK)** düğmesi kelimeyi uygulama içinde ayrı bir sözlük penceresinde açar
(İngilizce arayüzde Wiktionary); harici tarayıcı kullanılmaz.

## Yayın bütünlüğünü doğrulama

Her yayın artefaktı GitHub Actions **build provenance attestation** ile kayıtlıdır:
dosyanın bu deposunun CI'ından, hangi etiketten üretildiği kryptografik olarak
kanıtlanabilir. Depo sayfasında **Actions → ilgili release koşusu → Attestations**
bölümünden de izlenebilir.

Doğrulamak için (GitHub CLI gerekir); indirdiğiniz dosyayla çalıştırın:

```sh
gh attestation verify ePubViewer-<sürüm>.AppImage --repo sevinsaygi3080-tech/bookreader
```

Windows (`ePubViewer-<sürüm>-setup.exe`) ve macOS (`*.dmg`) paketleri için de aynı
komut geçerlidir. Linux AppImage ayrıca GPG ile imzalıdır (bkz. RELEASE.md);
attestation katmanı, özellikle imzasız Windows/macOS paketlerinde "bu depo + bu CI"
güvencesini sunar.

## SSS

**Verilerim nerede?** Cihazınızda: `<userData>/user` ve IndexedDB. Bkz. [Gizlilik](../PRIVACY.md).

**Çevrimdışı çalışır mı?** Evet. Fontlar ve kütüphaneler pakete dahil; açılışta ağ isteği yok.

**Kitabı sildim, konumu kaldı mı?** Çöp kutusuna taşıma konumu korur; kitap geri yüklenirse
kaldığınız yerden devam edersiniz. Kalıcı silme (çöp kutusundan) hem IndexedDB'deki kaydı/veriyi
hem de TOML kaydını kaldırır. Not: çöp kutusundaki kitaplar da yedeğe dahil edilir.

**EPUB'da kaldığım yerden devam ediyor mu?** Evet; CFI hem IndexedDB hem TOML'da saklanır.
