# Katkı kılavuzu

## Geliştirme ortamı

```bash
npm install
npm start     # Electron ile çalıştır
npm test      # tüm testler (sayı `node --test` çıktısında)
npm run coverage # c8 kapsam raporu (UI davranışı AppImage duman testinde doğrulanır)
npm run lint  # ESLint (biçim kapısı yok; ev stili 4 boşluk / 120 sütun elle korunur)

CI sırası: `npm ci → bundle sürüm guard'ı → lint → test + kapsam eşiği → AppImage build → duman testi → benchmark → bellek profili → soğuk başlangıç profili → OTA kanalı doğrulaması → SIGKILL dayanıklılığı`.
Zamanlama duyarlı duman/OTA/SIGKILL adımları `.github/actions/retry-command` ile en fazla 2 kez (platform dumanı 3 kez) koşulur; kalıcı hata yine işi düşürür. macOS işi kuyrukta iptal edilirse `rerun-cancelled` watchdog işi başarısız işleri toplam en fazla üç denemeye kadar yeniden başlatır.
Tüm build komutları `--publish never` kullanır; CI token olmadan yayın denemesi yapılmaz.
`npm run verify:assets` vendored varlıkları `assets/integrity.sha256` ile doğrular; vendor
güncellemesinden sonra manifesti yeniden üretin. macOS
DMG için `assets/icon.png` 512×512 olmalı (küçük simge electron-builder tarafından reddedilir).
Windows NSIS derlemesi per-push CI'da koşar; macOS DMG derlemesi macos-latest kuyruk
gecikmesi nedeniyle günlük `nightly.yml` koşusunda ve release tag akışında doğrulanır.
İkisi de imzasız NSIS/DMG derlemesi alır ve çıktıyı artifact olarak yükler; imzalama gizli
anahtarları sağlandığında `CSC_LINK` / `CSC_KEY_PASSWORD` ile etkinleştirilir. Aynı işler
`npm run desktop:smoke` ile imzasız paketi gerçekten açıp PDF/EPUB
render ve arama, PDF vurgusu, gerçek yedek ve ikinci açılışta kitap/vurgu/ayar kalıcılığını;
sağlam yedek dosyaları silinip yakın kayıt bırakıldığında doğrulanmış yeni yedek üretilmesini ve
sonraki açılışta gerçek yedek yazma hatasında açık uyarı ile son başarılı zamanın korunumunu
doğrular (`dist/desktop-smoke-<platform>.json`).
Duman testi `xvfb-run` + CDP ile paketlenmiş uygulamayı açar, `app://` OCR varlıklarını,
yüksek DPR'de 2x canvas render'ını, zoom sonrası vurgu gruplarını, örnek PDF'in ilk sayfasını,
sidebar aramasını, vurguların PDF koordinatlarına çevrilmesini ve
küçük bir EPUB ile iframe/odak erişilebilirliğini, sahte `speechSynthesis` ile TTS akışını ve
OCR dil seçimini, görüntü tabanlı üç taranmış PDF'in gerçek OCR doğruluğunu (%85 eşiği) ve
EPUB bölümündeki gömülü CSS + `style=` özniteliğinin ve font ayarlarının belgeye uygulandığını,
preload API'sinin
yüklendiğini, EPUB CFI konumunun kaydedilip geri yüklendiğini, tam yedeğin dosyayı SHA-256 ile
bağladığını, şifreli yedeğin parola ile açıldığını, yedek içe aktarmanın kitabı listeye eklediğini ve
bozuk yedeğin yazmadan
reddedildiğini doğrular; CSP ihlali olup
olmadığını kontrol eder. `npm run benchmark` 220 sayfalık bir PDF'te arama süresini ölçüp `dist/benchmark.json`
olarak CI artifact'ına yazar (30 sn üzeri uyarı verir, eşiği geçmezse build'i düşürmez).
`npm run memory:profile` 80 sayfalık PDF'te gezinme/arama ve tekrarlı kitap açışları sonrası
CDP `Performance`/`HeapProfiler` verisiyle `dist/memory.json` üretir; belirgin büyümede uyarır,
build'i düşürmez. `npm run startup:profile` izole bir ortamda AppImage'i başlatıp hazır olma ve ilk
PDF render süresini ölçer, `dist/startup.json` olarak yazar (sistem yükü rapora eklenir;
30 sn üzeri uyarı verir). `npm run crash:check` kitap eklerken CDP breakpoint'iyle
IndexedDB commit'i ile TOML IPC'si arasında gerçek `SIGKILL` uygular; aynı HOME ile yeniden
açılışta PDF baytlarının sağlam ve tekil kaldığını, TOML kaydının aynı kimlikle iyileştiğini
doğrulayıp `dist/crash-recovery.json` yazar.
npm run dist  # AppImage
```

Node.js 22.22.2+ gerekir; CI Node 22 koşar. Yerel ortamı hizalayın: `nvm install && nvm use` (kök `.nvmrc` = 22). `package.json` `engines` uyumsuz sürümde npm uyarısı verir; `scripts/check-engines.js` (CI doğrulama kapısı) tüm bağımlılık ağacının `engines.node` gereksinimini proje minimumuna karşı denetler. Node 20 gibi eski sürümler test suite'ini kırar — örn. jsdom 31 `^22.22.2` ister (undici/zstd). Electron binary'si kurulmazsa `npm install electron@45.5.0`.

## CircleCI test kapısı (ikincil)

`.circleci/config.yml` yalnızca hızlı test kapısıdır: lint + docs:check +
verify:assets + tam test paketi Linux Docker'da koşar. Paketleme, duman testleri,
benchmark ve release GitHub Actions'ta kalır; CircleCI secret kullanmaz, artifact
veya release üretmez. Kapsam sözleşmesi `test/circleci-config.test.js` ile denetlenir.

**Kullanım izleme:** Kredi/süre tüketimi CircleCI plan sayfasında görünür
(Plan Overview → usage snapshot). Ücretsiz plan ayda 30.000 kredi verir; Linux
Docker işi başına yaklaşık 60–100 kredi harcanır. İlk koşu ~47 sn sürdü ve ~11
kredi tüketti.

**Kalma ölçütü (ayda bir değerlendir):** Pipeline aşağıdakilerden en az biriyle
değerliyse tutulur:
- Ayda en az bir gerçek regresyonu GitHub CI'dan önce veya paralel yakalar.
- GitHub Actions macOS kuyruk gecikmesi sırasında hızlı geri bildirim sağlar.
- Aylık kredi tüketimi bütçenin küçük bir parçasıdır ve trend sürülebilirdir.

**Kaldırma ölçütü:** Art arda iki ay boyunca (a) GitHub CI'ın yakalamadığı hiçbir
sorun bulamadıysa ve (b) kullanım istikrarlı düşükse config ve proje bağlantısı
kaldırılır; GitHub CI tek kaynak olur. Değerlendirme her ayın ilk `main` push'unda
usage snapshot'e bakılarak yapılır; ilk resmi değerlendirme tarihi **2027-01-31**.

## Kod standartları

- Girinti: 4 boşluk (mevcut `pdf-toolbar.js` 2 boşluk kullanır; yeni kod 4 boşluk yazılır).
- Private alanlar için `#` kullanın (`#state`, `#init`, `#renderPdfOutline`).
- Kullanıcı metnini asla doğrudan `innerHTML`'e vermeyin; `textContent`,
  `libEscapeHtml` veya `sanitizeEpubHtml` kullanın.
- Türkçe duyarlı küçük harf için `trLower()` kullanın (ayrıntı: denetim notu aşağıda).
- Yeni yorumlara iç iş kimlikleri (`K1`, `Y14`, ...) yazmayın; bunlar commit mesajında yer alsın.
- Konsol çıktısı yerine `Logger` kullanın; üretimde log seviyesi kapatılabilir olmalı.
- Yeni IPC kanalı ekliyorsanız `preload.js` allow-list'ini ve `ARCHITECTURE.md` tablosunu güncelleyin.

**Türkçe yerel denetim notu (2027-01):** Yüzey denetlendi — **kusur bulunmadı**; bu
not kilittir, yapılacaklar listesi değil. Konvansiyonlar: içerik eşleştirme (arama
sorgusu + sayfa metni + doğrulama) = `SharedText.trLower` ('İ'→'i', 'I'→'ı' özel
işlemi; regresyon kilidi: `features.test.js`); kitaplık başlık/yazar araması =
`libNormalizeText` (tr-duyarlı + diyakritik katlama — aksan-duyarsız arama bilinçli
özellik); tarih/saat = daima `tr-TR`; kullanıcı-metni sıralaması = `localeCompare(x,
'tr')`. Ham `toLowerCase()`/`toUpperCase()` YALNIZCA ASCII bağlamlarda güvenlidir
(tuş kısayolları, dosya uzantıları, MIME, URL'ler, biçim etiketleri) — kullanıcı
Türkçe metninde eşleştirme için kullanılmaz. Yeni bir eşleştirme/sıralama noktası
eklerken bu listeye bakın; denetimi yenilemek yerine bu kaydı doğrulayın.

## Test

- `test/unit.test.js`, `test/toml.test.js`, `test/features.test.js`: statik/birim kontroller.
- `test/fixtures/search-oracle.json` + `test/search-oracle.test.js`: sabit arama senaryoları
  ve beklenen sonuçlar; modül davranışı değişirse oracle sapmayı yakalar.
- Saf mantık ve DOM yerleştirme yardımcıları `src/shared/*` modüllerinde tutulur; testler
  kaynak metinden metod çıkarmaz (`new Function` / `indexOf` tabanlı çıkarım kalmadı).
- `test/test_library.js`: `fake-indexeddb` ile IndexedDB migration ve CRUD.
- `test/test_highlights.js`: `jsdom` ile vurgu geri yükleme algoritması.
- Smoke bekleme konvansiyonu: `evaluate` içinde assertion'ı koruyan bekleme
  sınırlı yoklama döngüsüyle (`for` + `break`) yazılır; sabit `setTimeout`
  yalnız senkron DOM güncellemelerinin ritmi için güvenlidir (2027-01 #3
  denetimi: 129 sabit bekleme denetlendi, tek gerçek aday dönüştürüldü).
- `test/test_main.js`: sahte Electron ile ana süreç IPC/TOML akışı.
- **Gerçek OCR doğrulaması (#5)**: `npm run ocr:check-real` komutu, `test/fixtures/real-ocr/`
  altında gerçek taranmış bir PDF arar (örn. `taranmıs-ingilizce.pdf`, ~146 MB). Bu dosya çok
  büyük olduğu için **repo'ya konmaz**; yoksa test zarifçe atlanır (exit 0). Yerel makinede
  dosyayı o klasöre koyarak gerçek Tesseract (`eng`) çıktısını AppImage üzerinden
  doğrulayın. Birim tarafında `test/ocr.test.js` içindeki `real-ocr` grubu, fixture varsa
  pdf.js ile PDF'in gerçekten taranmış olduğunu (metin katmanı yetersiz) doğrular.
- **Büyük PDF performans ölçümü (#11)**: `npm run perf:large-pdf` komutu aynı fixture ile
  AppImage'de açılış/ilk render/sayfa atlama sürelerini ve JS heap belleğini ölçer, sonucu
  `dist/perf-large-pdf.json`'a yazar (AppImage yolu `APPIMAGE` ortam değişkeniyle değişir, varsayılan `dist/ePubViewer-4.1.175.AppImage`). Fixture yoksa zarifçe atlanır (exit 0).

Yeni bir hata düzeltmesi için en az bir test ekleyin. `npm test` geçmeden PR açmayın.

## Sürüm yükseltme

Değişiklik notları `CHANGELOG.md` içinde **Yayınlanmamış** bölümüne yazıldıktan sonra:

```bash
npm run bump -- x.y.z   # package.json + README/CONTRIBUTING AppImage adları + CHANGELOG başlığı
```

Yardımcı (`scripts/bump-version.js`) önce tüm yeni içerikleri hesaplar; hata
durumunda hiçbir dosyayı yazmaz. Ardından commit, `v<version>` etiketi ve push yapılır.

## Kayıt ve bulgu disiplini

Yöntem kaynağı: "Karar Alanının Dönüşümü" (V. Şahbaz, Ekim 2026) kayıt disiplini.
Bu depodaki pratikle (ADR ekleri, smoke teşhis katmanı, dürüst "belirlenemiyor"
hükümleri) zaten aynı yönde ilerleniyor; bölüm onları adlandırır ve kalıcı kılar.

- **Davranıştan süreç çıkarılmaz.** Aynı belirti farklı mekanizmalardan çıkabilir;
  mekanizma davranıştan değil kayıttan belirlenir. Kanıt: 2027-01'de EPUB→PDF
  geçişindeki "hata afişi" aynı `DIV.error` belirtisinin ardında üç farklı kök
  neden saklıyordu (destroy kuyruk mayını, dialog yarışı, ortam baskısı). Her arıza
  mekanizmayı belirleyen bir kayıt bırakır — smoke teşhis katmanı (real-input:
  pencere/dikdörtgen/kaydırma/afiş durumu) bunu zorunlu kılar.
- **Bulgu beş bileşen taşır:** belirti → kayıt (kanıt) → mekanizma → üç değerli
  hüküm (destekleniyor / desteklenmiyor / belirlenemiyor) → açık kalan soru.
  Beşincisi boş bırakılamaz.
- **"Belirlenemiyor" bir hükümdür, başarısızlık değil.** Olumsuza çevrilmez; hangi
  hükmü düşürdüğü yazılır.
- **Aynı haneye yazma yasağı.** "Yeniden koşum yeşildi" ≠ "düzeldi": mekanizması
  kaydedilmemiş bir arıza kapalı sayılmaz; flake şüphesi teşhis kaydı ister.
- **Erteleme sınanabilir olur:** her erteleme üç öğeyle kaydedilir (konu + koşul +
  koşulun gerçekleşme biçimi) — `docs/ERTENLEME-KAYDI.md`. Üçüncü öğesiz erteleme
  hakkında "geçici/kapatıcı" hüküm verilemez.

## PR kontrol listesi

- [ ] `npm test` geçiyor
- [ ] `npm run dist` başarılı
- [ ] Kullanıcıya görünen metinler tutarlı (BookReader markası)
- [ ] Yeni veri alanları `ARCHITECTURE.md`'ye işlendi
- [ ] Lisans gerektiren yeni bağımlılık varsa `NOTICE.md` güncellendi
