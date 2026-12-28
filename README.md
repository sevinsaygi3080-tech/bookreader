# BookReader

Electron tabanlı, çevrimdışı çalışan EPUB ve PDF okuyucu. Paket kimliği `ePubViewer` olup
arayüz markası **BookReader**'dır.

## Özellikler

- EPUB ve PDF okuma; kitaplık, kapaklar, arama, içindekiler (TOC / PDF outline), vurgular.
- PDF vurguları **Notlar** sekmesinden dört renkle (sarı/yeşil/mavi/pembe) seçilebilir,
  etiketlenebilir ve renge göre filtrelenebilir; seçilen renk PDF dışa aktarımında da korunur.
- Vurgular **Notlar** sekmesinden yeni bir PDF'e gömülebilir; vurgu dikdörtgenleri seçilen
  renkte kaynak sayfalara çizilir ve sonuna notları içeren bir özet sayfası eklenir.
- PDF **Bilgi** sekmesi pdf.js metadata'sındaki yazar, konu, anahtar kelimeler, oluşturma
  tarihi gibi alanları gösterir; eksik alanlar `—` ile işaretlenir.
- EPUB içerik iframe'i ad/dil/yön bilgisi taşır; klavye ile “İçeriğe geç” düğmesi içeriğe
  odaklanır, `Escape` odağı geri alır. Konum göstergesi `aria-live` bölgesidir.
- Sesli okuma: seçili metin yoksa aktif sayfanın metni Web Speech API ile okunur; taranmış
  sayfalarda OCR önbelleğindeki metin kullanılır. Oynat/duraklat, durdur ve hız seçici vardır.
  Gerçek ses sistemdeki konuşma seslerine bağlıdır; ses yoksa açıkça “Sistemde konuşma sesi
  yok” mesajı gösterilir (`npm run tts:check` ile doğrulanır).
- Arama yalnızca **sağ kenar menüsündeki** Arama sekmesinde yapılır; sonuçlar orada listelenir,
  önceki/sonraki ve temizleme kontrolleri de oradadır.
- Okuma konumu EPUB'da CFI, PDF'de sayfa olarak saklanır; kitap yeniden açıldığında kaldığın yerden devam eder.
- Kitap verisi IndexedDB'de meta kayıttan ayrı tutulur; liste sorguları ikili veriyi yüklemez.
  **Tam Yedek Al** kitap dosyalarını da (base64 + SHA-256) içerir; geri yüklemede dosya bütünlüğü
  doğrulanır. Bellek kullanımını sınırlamak için toplam dosya boyutu **100 MB** ile sınırlıdır;
  daha büyük kitaplıklarda kitaplar ayrı ayrı yedeklenmelidir. **Parola ile şifrele** seçiliyken yedek PBKDF2 + AES-GCM ile şifrelenir ve yalnızca
  doğru parola ile açılabilir. Normal **Yedek Al** yalnızca metaveri/vurgu/OCR taşır; geri
  yüklenen kayıtlar “Dosya eksik” olarak işaretlenir ve dosya yeniden seçilerek bağlanabilir.
- Yerel fontlar (Lato, Arbutus Slab, Material Icons Outlined): çalışma zamanında üçüncü taraf ağ isteği yok.
- Sürükle-bırak, komut satırı argümanı ve dosya ilişkilendirme ile kitap açma. Aynı dosya
  hash'iyle (SHA-256) yinelenen kitap algılanır ve yeni kayıt yerine mevcut kayıt açılır.
- Koyu tema, yazı tipi/boyut ayarları, tam ekran, yazdırma. EPUB font/tema ayarları kitabın
  kendi CSS'ini de ezer (`body, body *`), duman testiyle doğrulanır.
- Taranmış PDF'ler için sayfa bazlı OCR: IndexedDB v3 `ocrText` önbelleği, sayfa tespiti,
  görünmez metin katmanı ve OCR metniyle arama. Araç çubuğundaki "Bu sayfayı OCR ile tanı"
  seçilen taranmış sayfa otomatik olarak (yalnızca o sayfa) tanınır; araç çubuğu düğmesi
  yeniden tanıtmak içindir — belge tamamı otomatik taranmaz. Varsayılan sözlük `Kûfe`,
  `Akîl` gibi adlarda `û/î` harflerini geri getirir; kendi terimlerinizi
  `window.ePubViewer.addOcrWords([...])` ile ekleyebilirsiniz. Electron içinde `app://`
  üzerinden worker/WASM/dil verisi yüklemesi ve gerçek Türkçe tanıma doğrulandı
  OCR dili PDF araç çubuğundaki **TR/EN** seçiciyle değiştirilebilir; dil başına ayrı önbellek
  tutulur. Görüntü tabanlı, metin katmanı içermeyen üç taranmış PDF fixture'ı duman testinde
  gerçek OCR ile doğrulanır (%85 eşiği; bkz. [OCR tasarımı](docs/OCR_DESIGN.md)).

## Kurulum

Node.js 22+ ve npm gerekir.

```bash
npm install
npm start          # geliştirme (Electron)
npm test           # tüm testler (CI / Node 22; sayıyı `npm test` çıktısı verir)
npm run coverage   # kapsam raporu (text + HTML)
npm run lint       # ESLint
node test/smoke-appimage.js dist/ePubViewer-4.1.169.AppImage  # paketlenmiş AppImage duman testi
npm run benchmark      # 220 sayfalık PDF arama süresi -> dist/benchmark.json
npm run memory:profile # uzun oturum bellek profili -> dist/memory.json
npm run startup:profile # soğuk başlangıç (hazır olma + ilk render) -> dist/startup.json
npm run update:check  # yerel feed ile OTA kanalı doğrulaması
npm run verify:assets # vendored varlıkların SHA-256 bütünlüğü
npm run dist       # AppImage -> dist/ePubViewer-4.1.169.AppImage
```

Derlenen AppImage'ı çalıştırmak için:

```bash
./dist/ePubViewer-4.1.169.AppImage   # veya: APPIMAGE=/yol/baska.AppImage npm run perf:large-pdf
```

**FUSE bulunmayan veya AppImage bağlanamayan sistemlerde** yönetici yetkisi gerekmez:
`--appimage-extract-and-run` paketi geçici dizine çıkarıp çalıştırır.
`/tmp` üzerinde `noexec` varsa `TMPDIR` ile kullanıcıya ait çalıştırılabilir bir dizin seçin.

```bash
./dist/ePubViewer-4.1.169.AppImage --appimage-extract-and-run
# noexec /tmp için:
mkdir -p "$HOME/.cache/appimage-run"
TMPDIR="$HOME/.cache/appimage-run" ./dist/ePubViewer-4.1.169.AppImage --appimage-extract-and-run
```

> `electron` binary'si `node_modules/electron/dist/electron` altında olmalı.
> Yeniden kurulum gerekirse `npm install electron@45.5.0`.

## Veri konumu

Uygulama verileri **uygulama klasörüne yazılmaz**; işletim sisteminin kullanıcı dizininde tutulur:

| Veri | Konum |
| --- | --- |
| Kitap metaverisi | `<userData>/user/library.toml` |
| Arama günlükleri | `<userData>/user/search/<kitap>/` |
| Kitap dosyaları, vurgular ve OCR | IndexedDB (`BookLibrary`, şema sürümü 3) |

Linux'ta `<userData>` genellikle `~/.config/epubviewer-desktop`'tir. Eski sürümlerin
`data/user` klasöründeki verileri ilk açılışta otomatik olarak kullanıcı dizinine kopyalanır
(orijinal dosyalar yedek olarak bırakılır).

## Desteklenen formatlar

`.epub` (EPUB 2/3) ve `.pdf`. Dosya ilişkilendirmesi bu iki uzantı için kaydedilir.

## Yayın ve güncellemeler

Derleme hedefleri: Linux AppImage (varsayılan), Windows NSIS ve macOS DMG. CI build'leri
`--publish never` ile çalışır; macOS için 512×512 simge kullanılır. İmzalama ve OTA yapılandırması
için bkz. [Yayın kılavuzu](docs/RELEASE.md). Windows/macOS
imzalama için electron-builder'ın `CSC_LINK` / `CSC_KEY_PASSWORD` ortam değişkenleri
kullanılır; anahtarlar depoda tutulmaz.

Otomatik güncelleme varsayılan olarak kapalıdır. `UPDATE_FEED_URL` ortam değişkeni bir
güncelleme beslemesi URL'sine ayarlandığında Ayarlar sekmesindeki "Güncellemeyi kontrol et"
düğmesi etkinleşir ve `electron-updater` generic provider ile çalışır.

## Bilinen sınırlamalar

### ⚠️ v4.1.169 Sürüm Kısıtlaması

**Sadece Linux AppImage yayındı.** macOS ve Windows sürümlerinde:
- **imzasızdır** (CSC_IDENTITY_AUTO_DISCOVERY: false)
- **kullanıcılar v4.1.156 sürümüne önerilir**
- `APPIMAGE_SIGNING_KEY` mevcut değil → Linux AppImage de imzasızdır

macOS/Windows için gerekli sertifika/değişkenler eklendikçe v4.1.170'de tam sürüm hedeflenebilir.

- Yüksek DPR (2x canvas), zoom sonrası vurgu kalıcılığı ve EPUB CFI konum geri yükleme
  paketlenmiş AppImage duman testinde otomatik doğrulanıyor; 190+ sayfalık PDF performansı
  `npm run benchmark` ile ölçülüyor. Yalnızca gerçek cihazlardaki görsel/elden gelen kontroller
  (ör. farklı yazı tipleri ve işletim sistemi temaları) elle yapılır.
- CSP'de betikler için `'unsafe-inline'` yok; WASM için `'wasm-unsafe-eval'` gereklidir.
  EPUB iframe'ini yerleştiren epub.js satır içi stil öznitelikleri ve boş `<style>` öğeleri
  kullandığı için `style-src-elem`/`style-src-attr` ve EPUB base için `base-uri app: blob:`
  izinleri vardır. Gerçek kitapların bölümleri de kendi `<style>` ve `style=` değerlerini
  taşır; bu izinleri kaldırmak kitapları bozar. Duman testi gömülü CSS'in uygulandığını
  doğrulayarak bu sınırı korur; tam kaldırma vendor (`libs/epub.js`) değişikliği gerektirir.
- CI Windows NSIS ve macOS DMG derlemelerini **imzasız** olarak doğrular; kod imzalama
  (`CSC_LINK` / `CSC_KEY_PASSWORD`) ve gerçek güncelleme kanalı sertifika/karar bekliyor.
- PDF "Bilgi" sekmesinde pdf.js metadata'sındaki alanlar gösterilir; PDF'de tanımlı
  olmayan alanlar `—` olarak görünür.

## Belgeler

- [Mimari ve IPC](docs/ARCHITECTURE.md)
- [Kullanım kılavuzu ve kısayollar](docs/USER_GUIDE.md)
- [Gizlilik](PRIVACY.md)
- [Katkı ve kod standardı](CONTRIBUTING.md)
- [Sürüm notları](CHANGELOG.md)
- [Üçüncü taraf bildirimleri](NOTICE.md)
- [Paketlenmiş kütüphaneler ve güncelleme](docs/LIBS_VERSIONS.md)

## Lisans

BSD-2-Clause — bkz. [LICENSE](LICENSE). Üçüncü taraf bileşenlerin lisansları [NOTICE.md](NOTICE.md)
ve `assets/fonts/licenses/` içindedir.
