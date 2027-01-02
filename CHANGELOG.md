# Değişiklikler

## Yayınlanmamış

### Özellikler
- **Hızlı kitap geçişi paletinde (Ctrl/Cmd+K) fuzzy eşleşme**: 4.1.179'daki "subsequence/fuzzy eşleşme ileride" notunun gerçekleşmesi — alt-dize araması puanlı eşleşmeyle değiştirildi: prefix (1000) > alt-dize (600−konum) > subsequence (100), başlık yazardan ağır basılır, eşleşmeler puana göre sıralanır (en iyi üstte). Parçalı sorgu da çalışır ("md" → "Moby Dick"); komut paleti geleneği (VS Code tarzı). 2 yeni birim test (subsequence + sıralama); mevcut 7 aynen geçer. Smoke davranışı değişmedi (filtreleme aynı kalıp).

## 4.1.179 (2027-01-02)

### Özellikler
- **Hızlı kitap geçişi paleti (Ctrl/Cmd+K)**: kitaplıkta başlık/yazara göre alt-dize araması, `Enter` ile aç, ok tuşlarıyla gezinme, `Esc` ile kapat. Klavye-odaklı akış (F1 kısayol paneliyle aynı ruh) — grid'i taramaya gerek yok. `<dialog>` + stopPropagation + showModal (ask-text/shortcuts kalıbı); kitaplar `getLibrary().getAllBooks()`, açma `bookReaderApp.openBookById(id)` (tek çağrı, temiz entegrasyon). Ctrl+Shift/Alt+K tetiklemez; düz "k" açmaz. Kapsam v1: yalnız kitaplar (eylem kayıt defteri yok — basitlik + tamamlanabilirlik; subsequence/fuzzy eşleşme ileride). F1 kısayol paneline + USER_GUIDE'a Ctrl/Cmd+K satırı eklendi (panel 20→21 satır). Birim (jsdom: açılış+silinmiş filtresi/filtre/gezinme+açma/boş durum/kapat/guard'lar/kablo) + smoke (Ctrl+K → listeler → filtreler → boş durum → kapatır).

## 4.1.178 (2027-01-02)

### Özellikler
- **Kısayol yardım paneli (F1)**: uygulama içinde F1, USER_GUIDE "Kısayollar" bölümünü yansıtan gruplu kısayol listesini modal diyalogda açar (Kitaplık + PDF okuyucu, 20 satır; tuş sütunu evrensel semboller, açıklamalar tr/en i18n). Ask-text diyalog kalıbıyla (`<dialog>` + stopPropagation + showModal); Ctrl/Alt/Meta+F1 çakışmaz, kapatma diyaloğu DOM'dan kaldırır. In-app kısayol keşfi için tek giriş noktası (bağlama duyarlı filtre yok — basitlik). Birim (jsdom: açılış/içerik/i18n/kapat/guard'lar) + smoke (F1 → 2 grup + 20 satır → kapatır).
- **Kitaplık vurgu dışa aktarma: MD/CSV/JSON** (birleşik vurgu dışa aktarma): "Vurguları Dışa Aktar" ana düğmesi Markdown'da kalır; yanındaki yeni biçim grubu (CSV/JSON) tüm kitapların vurgularını diğer biçimlerde kaydeder. Veri katmanı zaten çok biçimliydi (`SharedHighlightExport.renderLibrary` + birim testli) — boşluk yalnız akıştı (format `md` sabitlenmişti). Kitap başlı başına dışa aktarmadaki (notlar paneli) MD/CSV/JSON deseniyle tutarlı; dosya adı uzantısı biçimle üretilir.

## 4.1.177 (2027-01-02)

### Özellikler
- **Şifreli bulut otomatik yedeği** (#6 follow-up): otomatik-şifre (parola kasası) açıkken otomatik WebDAV yedeği artık atlanmıyor — yük main sürecinde kasa parolasıyla PBKDF2+AES-GCM ile şifrelenip (`backup-auto-encrypt` IPC; parola renderer'a geçmez, düz metin cihazdan çıkmaz) buluta zarf olarak yükleniyor; mevcut restore akışı (parola istemi/kasa decrypt) ile geri yükleniyor. Kasa kullanılamıyorsa (ör. OS keyring yok) akış tamamen atlanır — düz metne düşürme yok. `autoBackupPlan` saf kapısı genişletildi (şifre modu; cadence her modda yönetilir); smoke vault-farkındalıklı: IPC zarf kanıtı + geçersiz yük reddi + akış davranışı + kasa yokken zarf üretmeme.

## 4.1.176 (2027-01-02)

### Özellikler
- **Okuma geçmişi ısı haritası (görsel)**: İstatistikler sekmesindeki "X/30 gün" özet satırı gerçek bir ısı haritasıyla değiştirildi — son 13 haftanın okuma süreleri hafta×gün grid'i olarak render edilir (hücre gölgesi = günlük süre, Az→Çok lejantı, hücre ipuçlarında tarih+süre, aktif gün/toplam süre özet satırı). Saf mantık `SharedReadingStats.heatmapGrid` (Pazartesi-başlangıçlı grid, future işaretli) + `heatLevel` (sabit kovalar 0-4) — birim testli. Veri `mergedDaysAll`'dan (tüm kitapların gün→saniye haritası); accent-tabanlı CSS tema/night-mode ile uyumlu. Not: veri katmanı (`heatMapData`) zaten vardı ama UI yalnız aktif gün sayıyordu — görselleştirme boşluğuydu. Smoke: 13×7 grid + lejant + özet + hücre ipuçları.
- **Otomatik WebDAV yedeği**: Ayarlar → WebDAV'a "Yedeklemeleri otomatik olarak buluta yükle" anahtarı — açılışta haftalık ritimle (yerel otomatik yedek cadence'i; bağımsız son-iyi damgası `webdav-auto-backup-last`) metadata yedeği (vurgu/not/yer imi/çizim/istatistik; kitap dosyaları hariç — yerel otomatik yedekle aynı kapsam) aynı klasöre `bookreader-backup.json` olarak yüklenir. Sessiz arka plan görevi: toast YOK; durum satırı + diagAction (çevrimdışı öncelikli akışta bulut hatası normaldir). **Gizlilik kapısı**: otomatik-şifre (parola kasası) açıkken düz metin yüklenmez — atlanır + durum bildirimi (parola renderer'da değil main kasasında; şifreli bulut yedeği ayrı adım adayı). Saf kapı kararı `SharedWebdavSync.autoBackupPlan` (birim testli: anahtar → URL → şifre → cadence sırası) + smoke kapı testi (şifre kapısı atlıyor + sunucusuz koşum zarif başarısız). Manuel WebDAV yedek akışıyla aynı desen: `backupUrlFor` türetmesi + `buildBackupPayload` + ETag'li koşullu PUT.

### Düzeltmeler
- **Sabit yerleşimli EPUB vurgu yeniden gösterimi**: pre-paginated EPUB'larda epub.js CFI gidiş-dönüşü asimetrik — iç içe yapıda (`cfiFromRange` üretimi ile `findNode` tüketimi anlaşamıyor; smoke teşhisi: "No startContainer found" + `range` null) vurgular kaydediliyor (CFI + metin) ama yeniden gösterilemiyordu. Düzeltme: **metin-tabanlı yedek** (`SharedEpubTextLocate.locateTextNode`) — CFI BİRİNCİL kalır (reflowable + kesin), yedek yalnız CFI çözümsüzken koşar; idempotent (mevcut vurgu içi metin atlanır). İzolasyon kanıtı: düz yapı çalışır, iç içe `.page` sarmalayıcı kırar — gerçek çocuk kitabı sayfaları iç içe yapı kullanır (tam sayfa görsel + konumlanmış metin katmanları), bu yüzden yedek nişin gerçek yapısını da kapsar. Testler: 5 birim (jsdom) + derin doğrulama smoke adımı.

### Diğer
- **Sabit yerleşimli EPUB derin doğrulama smoke adımı (#4)**: seçim → vurgu (CFI kaydı) → CFI ile yeniden gösterim + spread etkileşimi (çökmesiz + içerik kalıcı) + AI özet sabit sayfada. İzolasyon koşusu CFI asimetrisinin tetikleyicisini kayda geçirdi (iç içe sarmalayıcı). AI panel kapatma adımında transform animasyonu yarışına dair not: close programmatikleştirildi (düğmenin gerçek tık yolu mevcut AI adımında ayrı testli).

## 4.1.175 (2027-01-02)

### Düzeltmeler
- **askText sessiz iptali — eşzamanlı çağrılar artık kuyruğa alınır**: Yeniden-giriş koruması (`if (open) return null`), close olayı task olarak geciktiğinde ikinci çağrıyı pencere açmadan null döndürüyordu — çağıran (bulk-untag akışı) bunu "kullanıcı iptal etti" sanıp işlemi atlıyordu (smoke kanıtı 2027-01-01: ikinci pencere hiç açılmadı; önceki "close fırtınası" teşhisi yanlıştı — closeCount oturum boyunca birikiyordu, artık per-çağrı sıfırlanır). Düzeltme: çağrılar kuyruğa alınır, pencereler sırayla açılır — iç zamanlama asla kullanıcı iptali olarak yüzeye çıkmaz; gerçek iptal (Escape/İptal) hâlâ null döner. Yaşam döngüsü diagAction kaydına bağlandı (faz: open/queued/closed — içerik yok, gizlilik): bir dahaki flake'te zaman damgalı seri mekanizmayı davranış varsayımıyla değil kayıtla belirler. Testler: sözleşme değişimi (anında null → kuyruk) + iki yeni zincir testi (3/3).

### Diğer
- **Sabit yerleşimli (pre-paginated) EPUB desteği doğrulandı**: epub.js 0.3.93'ün olgun pre-paginated yolu (contents.fit ile görünüme sığdırma; spread/divisor mantığı kaynakta mevcut) paketli uygulamada duman kanıtıyla doğrulandı: sayfa + görsel render, sayfalar arası gezinme, hata afişi yok (126 adım). Çocuk kitabı/sanat kitabı/EPUB çizgi roman niche'i standart formattan açılıyor — CBZ moduna aciliyet düştü (docs/ERTENLEME-KAYDI.md CBZ notu güncellendi). Uygulama kodu değişmedi (yetenek vendored kütüphanede zaten vardı; doğrulanmamıştı). Fixture: makeFixedEpub (rendition:layout/viewport + sabit 800x600 sayfa + assets/icon.png görseli). Dürüst yüzey: sabit sayfalarda seçim/vurgu/arama/özet ve spread etkileşimi doğrulanmadı.
- **Smoke ortam hijyeni**: başlangıçta yalnızca 2 saatten eski `appimage_extracted_*` artık temizlenir (tmpfs sızıntısı koruması — 10 artık = 3.2GB → "uygulama açılmadı" yanlışı; 2027-01-01 kanıtı). Başka hiçbir şeye dokunmaz (best-effort, koşuyu durdurmaz).
- **Smoke wait-ify denetimi (#3)**: 129 sabit bekleme denetlendi — çoğu zararsız (senkron DOM + bol zaman aşımı, ya da zaten yoklama döngüsü içinde); tek gerçek aday (seçim temizleme → asenkron yeniden çizim + assert) sınırlı yoklamaya çevrildi (10 sn; koşul: birincil satır döner + bağlam satırı gizlenir; zaman aşımında assertion sinyali bozulmadan okunur). Adet ratcheti BİLİNÇLİ EKLENMEDİ: yoklama pacing'ini de sayardı (her yeni evaluate-içi bekleme kırmızıya düşerdi — sürtünme üretir, güvenlik değil); yerine konvansiyon yazıldı (smoke başlığı + CONTRIBUTING).

## 4.1.174 (2027-01-01)

### Özellikler
- **Yerel özet motoru yükseltmesi (TextRank)**: `SharedTextSummary` frekans-ortalaması puanlamadan gözetimsiz grafik özetlemesine geçti — TextRank/LexRank tarzı cümle merkeziliği (grafik belgenin kendi istatistiklerinden kurulur: "belgeden öğrenme"nin gradient'siz hâli) + konum eğilimi (tez cümleleri) + MMR yinelenme elemesi (neredeyse aynı cümleler artık üç kez seçilmiyor; Jaccard > 0.75 sert kapı). Türkçe hafif kök ayrıştırma (YALNIZ eşleştirme katmanı, çıktı yüzey biçiminde): çoğul/hâl/iyelik + -lık/-sız türetme; bilinçli dışlanmalar modül yorumunda belgelendi (çıplak 1./2.tekil iyelik — 'film'→'fil' tehlikesi; ünsüz yumuşaması p→b — kural tabanlı soyucu tersine çeviremez, familya-içi tutarlılık korunur). Cümle bölme iyileşti (üç nokta, ondalık, kısaltmalar, baş harfleri, ardışık noktalama, tırnak başlangıcı); stopword listesi temizlendi. Sıfır yeni bağımlılık (+0KB paket); API aynı (ai-summary-controller dokunulmadı). 18 birim test (9 sözleşme korumalı + 9 yeni yetenek). Neden gradient-eitimli model değil: cihaz-içi eğitim/korpus-ğırlıklı öğrenme sinyal üretmez; hazır mikro model Türkçe kalite/paket maliyeti taşır (değerlendirme: sohbet 2027-01-01).
- **Akıllı liste: "Devam eden" kuralı**: Kitaplık görünümüne okuma durumu filtri eklendi — "Okunmadı" (hiç açılmamış) ve "Bu ay eklenenler"e katılan yeni "Devam eden" (başlanmış ama bitirilmemiş — "eldeki olanak" yüzeyi) kuralı. İlerleme, karttaki çubukla aynı kaynaktan (`SharedReadingProgress.percentFromPosition`) hesaplanır: kullanıcı gördüğü ilerleme ≠ filtrenin girdisi değil, aynısı. Kural doğrulaması tek kaynaktan (`SharedLibraryViews.RULES`) türetilir; kural eklemek için UI ile shared modül ayrı ayrı güncellenmez. Kaynak: "Karar Alanının Dönüşümü" karar alanı katmanları (seçenek karar alanına hiç girmedi / girdi ama tamamlanmadı ayrımı).

### Diğer
- **Yöntem: kayıt disiplini** ("Karar Alanının Dönüşümü" kaynaklı): ADR şablonuna üç değerli hüküm (elendi/ertelendi/belirlenemiyor) + koşullu yeniden değerlendirme bölümü; `docs/ERTENLEME-KAYDI.md` birleşik erteleme defteri (her erteleme üç öğeli: konu + koşul + gerçekleşme biçimi — sınanamayan erteleme kalmaz); CONTRIBUTING'e bulgu disiplini (beş bileşenli bulgu; "davranıştan süreç çıkarılmaz" — 2027-01 flake koşularının kanıtı); USER_GUIDE'a akıllı liste bölümü.

### Düzeltmeler
- **EPUB→PDF geçişinde hata afişi (epub.js destroy kuyruk mayını)**: `Rendition.destroy()` (vendored epub.js 0.3.93) `book` referansını `undefined` yapar ama kuyruğu temizlemez (kaynakta `q.clear()` satırı yorum satırı). `book.opened`'ı bekleyen `start` görevi imha sonrası koşarsa `this.book.package` üzerinden yakalanmamış hata fırlıyor, ErrorBoundary afişi UI'yı örtüp tıklamaları kilitliyordu. Düzeltme: `doReset` kuyruğu önce resmi `Queue.clear()` API'siyle boşaltır — çökme ön koşulu yapısal olarak ortadan kalkar (timing'e değil). Kanıt: smoke'ta EPUB→PDF geçişi sonrası afiş yokluğu artık doğrudan denetleniyor; teşhis altyapısı (real-input) kök nedeni log'a taşıdı.

## 4.1.173 (2027-01-01)

### Özellikler
- **Taranmış PDF kenar kırpma**: Araç çubuğundaki "Kenarları kırp" düğmesi örnek sayfalardan (5 sayfa, taraf başına medyan) kenar boşluklarını algılar ve yalnız içerik alanını gösterir. Muhafazakâr algılama: net beyaz/siyah arkaplan + kesintisiz kenar gerekir; belirsizlikte kırpma yapılmaz (içerik kaybı koruması — tarama gürültüsü/krem kağıt toleransı ile). Kitap bazında kayıtlı (pdf-zoom deseni; sayfa uzayında saklanır, kitap döndürüldüğünde kenarlar takip edilir); view-only: metin/link/OCR/vurgular tüm sayfa üzerinde çalışmaya devam eder. Saf mantık `src/shared/pdf-crop.js` + 17 birim test (algılama eşikleri, rotasyon eşlemesi gerçek pdf.js viewport math'ine karşı kanıtlı); paketli duman adımı (toggle → çerçeve < sayfa + kalıcılık).
- **EPUB sayfa düzeni (spread)**: Ayarlar paneline "Sayfa Düzeni" chip grubu — Tek sayfa (varsayılan; mevcut davranış), Otomatik (epub.js varsayılan 800px eşiğinin üzerinde yayılı) ve İki sayfa (her zaman yayılı). `rendition.spread()` API'si üzerinden uygulanır (settings + layout + manager.updateLayout — mevcut görünüm anında yeniden dizilir); seçim diğer okuma ayarları gibi global saklanır ve kitap açılışında otomatik uygulanır. Smoke kanıtı: spread=always → iframe içerik column-width'ı daralır + kalıcılık.

### Diğer
- **SBOM (CycloneDX 1.5)**: Her yayında `bookreader-sbom-<tag>.json` asset'i — npm üretim ağacı + vendored kütüphaneler (versions.json) + Electron çalışma zamanı birleşimi (`scripts/sbom.js` + `.github/actions/generate-sbom`; yerel yeniden üretim: `docs/SBOM.md`). Bu sürümde (4.1.173) SBOM publish sonrası elle eklendi — ayrı workflow'nun `release: published` tetikleyicisi GITHUB_TOKEN kuralı gereği ateşlenmedi (ders: otomatik yol artık release.yml build işinin parçası; sonraki sürümlerde asset otomatik). Güven yığınını tamamlar: GPG + attestation + audit-gate + envanter.
- **Smoke hit-test sertleştirme**: `real-input` başarısızlığında teşhis (pencere/dikdörtgen/kaydırma/hata afişi durumu) + sınırlı self-heal retry (5×200ms) — geçici yerleşim durumlarındaki yanlış kırmızılar azalır, kalıcı örtmeler teşhisli kalır.
- **Test düzeltmesi**: reading-stats aylık toplam iddiası ay sınırına bağlandı (ayın 1'inde deterministik kırılıyordu).

## 4.1.172 (2026-12-31)

### Düzeltmeler
- **PDF link/form katmanı düzeltmesi (dört katmanlı sessiz ölüm)**: Linkli PDF'lerde tıklanabilir bağlantı katmanı hiç çalışmıyordu — dört birleşik eksik: (1) pdf.js AnnotationLayer'ın koşulsuz çağırdığı LinkService metodları (`getDestinationHash`, `addLinkAttributes`, `getAnchorUrl`, `executeNamedAction`) uygulamada yoktu (hata `console.warn` ile yutuluyordu); (2) `pdf_viewer.css` yüklenmediği için `.annotationLayer` çocuklarına `position:absolute` yerleşim kuralı eksikti (kurallar olmadan anchor'lar inline 0×0 → tıklanamaz; kurallar port edildi, `css-contract` ile kilitlendi); (3) pdf.js katman boyutunu `var(--total-scale-factor)` calc'i ile ayarlıyor (`setLayerDimensions`) — bu değişkenler uygulamada yalnız textLayer'da tanımlıydı, annotation katmanı 0×0 çözülüyordu (katman div'ine de set ediliyor, R5 kalıbı); (4) linkli PDF fixture'i hiç yoktu. Böcekler pdf.js 5.7'den beri mevcuttu; pdf.js 6.x kapsama çalışması sırasında bulundu. LinkService sözleşmesi artık `src/shared/pdf-link-service.js` (saf, enjekte edilebilir bağımlılıklar); harici linkler yalnız http/https için sistem tarayıcısına açılır, tıklama uygulama içi gezinme yapmaz.

### Diğer
- **pdf.js 6.x az-sualanan yolların kapsaması**: link annotation'ları (iç /Dest + harici /URI + named action) ve cmaps/CJK metin çıkarımı artık birim (10 test, jsdom + gerçek pdf.js entegrasyonu dahil) ve paketli duman adımlarında (iç link gerçek tık → sayfa 2; CJK "中文" text layer). Fixture'lar runtime'da üretiliyor (`test/pdf-fixtures.js`); CJK için font dosyası gerekmez — Unicode, UniCNS-UCS2-H encoding CMap'inden gelir.
- **Duman testi ask-text dialog helpersına kanıta dayalı self-heal**: motor düzeyi close-olayı yarışı (~%50; dialog kapanır ama close olayı handler'a ulaşmaz → element DOM'da kalır) zaman aşımında teşhis ediliyor ve eksik olay bir kez elle iletiliyor (idempotent, güvenli); `still-open` durumunda tam tanıyla hata yüzeye çıkar. Uygulama mantığı sağlam (önceki dialogların close sayacı normal); CI log'larında `warn` izi bırakır.

## 4.1.171 (2026-12-31)

### Güvenlik
- **epub.js 0.3.93 — CVE-2021-33040 düzeltmesi**: Paketteki epub.js, 0.3.89 düzeltmesi öncesi sürümdü ve kötü niyetli EPUB içeriğiyle XSS'e açıktı (iframe sandbox eksikliği; GHSA-c6rp-xvqv-mwmf). Fix içeren npm resmi dist ile değiştirildi; EPUB okuma akışı ve sandbox davranışı paketli uygulamada doğrulandı. Bu CVE'yı aylık danışman izlemi (`vendored-watch`) ilk koşusunda yakaladı.
- **JSZip 3.10.2**: Paketteki 3.1.5 sürümünde GHSA-36fh-84j7-cv5h danışmanı vardı (loadAsync path traversal; 3.8.0'da düzeltilmiş). Yükseltildi; epub.js uyumluluğu book.ready koşuları ve duman testiyle kanıtlandı.
- **sanitize-html 2.19.0**: EPUB açıklama sanitizasyon kütüphanesi güncel sürüme yükseltildi (esbuild tarayıcı kütüğü); enjeksiyon vaka çıktıları eski sürümle birebir aynı — davranış korundu.
- **Build provenance attestation**: Üç platformun tüm release artefaktları GitHub Actions ile kayda geçiyor; indirilen dosyanın bu deponun CI'ından üretildiği kryptografik doğrulanabilir (`gh attestation verify <dosya> --repo sevinsaygi3080-tech/bookreader` — Kullanım kılavuzu → "Yayın bütünlüğünü doğrulama"). Linux AppImage GPG imzası sürüyor.
- **js-yaml 4.3.3**: Release penceresi açılmadan hemen önce build araç zincirine (electron-builder; uygulamaya paketlenmez) yüksek advisory çıktı (GHSA-2xrw-5p2q-h55j, DoS). Audit-gate release'i bloke etti ve düzeltmeye zorladı: lock transitive aralık içinde 4.3.3'e güncellendi (package.json değişmedi).

### Diğer
- **pdf.js 6.5.438**: PDF motoru güncel sürüme (legacy build) yükseltildi; 6.x kırılma değişiklikleri (`PDFDocumentProxy.destroy` → `loadingTask.destroy`, sınıf sırası) uygulama ve test koduna uygulandı. PDF render/arama/vurgu paketli duman testiyle doğrulandı.
- **Main süreç çökme günlüğü**: Main süreç çökmeleri (uncaughtException/unhandledRejection) yerel kaydedilir (`main-errors.log`, son 50 kayıt; mesaj/stack kırpılmış — PII-dikkatli) ve "Tanılama Raporu" dışa aktarımına dahil edilir. Hiçbir yere gönderilmez — bkz. PRIVACY.md ve ADR 0007.
- **Vendored kütüphaneler için aylık danışman izlemi** (`vendored-watch`): `libs/versions.json` envanterini npm latest + OSV danışmanlarıyla karşılaştırır; bilinen açıkta kırmızıya düşer. Bilinen sürüm gerilikleri (Tesseract.js major, normalize.css) `docs/LIBS_VERSIONS.md`'de gerekçeleriyle belgeledi.
- **Dış PDF doğrulaması CI'da artık gerçekten koşuyor**: verify adımına pypdf + Ghostscript kuruluyor; önceki sürümlerde araç yokluğu koşullu skip'e düşürüyordu ("dış doğrulama kilitli" iddiası fiilen hayaldı).
- **Test paketi 917 teste çıktı**: İki yüksek riskli IPC handler'a (`convert-docx-to-pdf`, `backup-auto-decrypt`) kapsama eklendi; ölü vendored yük `epub33-parser.js` kaldırıldı; release notları artık CHANGELOG'dan üretiliyor.

## 4.1.170 (2026-12-29)

### Düzeltmeler
- Windows OTA düzeltmesi: güncelleme indirmesi 404 vererek otomatik güncellemeyi bozuyordu. Kök neden: electron-updater feed'deki boşlukları tireye çeviriyor, NSIS varsayılan artefakt adı ise boşluk içeriyordu (`ePubViewer Setup …`); feed url, güncelleyicinin aradığı ad ve gerçek varlık birbirinden farklıydı. Windows artefakt adı artık boşluksuz (`ePubViewer-<sürüm>-setup.exe`) ve regresyon testi bu sözleşmeyi kilitliyor. macOS feed'i baştan doğruydu.
- Yedek performansı: base64 kodlama/çözme Node'da native Buffer yoluna alındı; 20-40 MB'lık dosyalarda dönüşüm ~10 sn'den ~0,3 sn'ye indi, `backup-large` titrek testi kalıcı olarak geçti.

### Diğer
- `SECURITY.md`: bilinen SAST yanlış pozitifleri (vendored Tesseract wasm, sentetik test parolası) kanıt/hash ile kayıt altına alındı.
- CI: macOS DMG derlemesi per-push yerine günlük nightly koşusuna taşındı (runner kuyruk gecikmesi); GitHub Actions Node 24 major'lerine yükseltildi; Dependabot (github-actions + npm) ve CircleCI test-only kapısı eklendi.
- Canlı OTA yükseltme provası betiği (`test/ota-live-rehearsal.js`) eklendi; Linux/macOS update feed doğrulamaları yapıldı.

## 4.1.169 (2026-12-28)

### Yayın
- Tüm platform paketleri yayında: Windows kurulum (exe), macOS (arm64 dmg), Linux (deb/rpm/pacman/AppImage) ve OTA feed'leri (latest.yml / latest-mac.yml / latest-linux.yml); Linux AppImage GPG imzalıdır ve uzak doğrulamadan geçti (feed, SHA512SUMS, runtime, imza). Windows/macOS paketleri kod imzalama sertifikası bulunmadığından imzasızdır (bilinen karar)

- WebDAV çok cihaz güvenliği: yükleme artık önce bulutu indirip zaman damgasına göre birleştiriyor (koşullu PUT/If-Match); başka cihaz arada güncellediyse üzerine yazılmıyor, çakışma hatası veriliyor
- EPUB düzeltmesi: kapatılan kitabın yok edilmiş (destroy) örneği ön yükleme önbelleğinden yeniden kullanılmıyordu; aynı kitap yeniden açılınca oluşan `reading 'navigation'` hatasının kökü buydu — önbellek artık temizleniyor ve yok edilmiş örnek taze yüklemeyle değiştiriliyor
- WebDAV kapsamı genişledi: konumların yanında yedek (vurgu, not, yer imi, çizim, istatistik) de aynı sunucuya koşullu yazma ile yüklenip geri yüklenebiliyor; istenirse mevcut yedek parolasıyla şifreli
- OTA sağlamlığı: canlı yükseltme provasıyla bulunan kırık diferansiyel indirme yolu kapatıldı (özel beslemede blockmap yok); tam indirme ve sha512 kapısı canlıda doğrulandı
- Güvenlik: SAST path-traversal bulguları kapatıldı — dosya yolu birleştirmeleri artık ortak base-sınırlı helper'dan geçiyor (main süreç + sürüm betiği); izinli okuma yolu ek olarak verilen dizin içinde olma denetimine sahip
- Güvenlik: SAST XSS bulguları kapatıldı — AI anahtar sözcükleri ve PDF hata iletileri artık DOM/textContent ile yazılıyor; kitaplık kartı ve son okunanlar şeridindeki kitap kimlikleri öznitelik bağlamında kaçışlanıyor (ucuz kaçışlanmış ve sanitize edilmiş kalıplar korundu)

## 4.1.168 (2026-12-28)

- Çizim düzeltmesi: PDF'te mod kapatılınca sayfa çiziminin gizlenmesi ve aynı sayfaya yeniden çizilememe hatası giderildi (işaretçi olayları yanlış canvas'ı kullanıyordu)
- Çizim araç çubuğu: renk seçici eklendi; kalem/vurgu/silgi/çöp yalnızca çizim modu açıkken görünüyor; mod simgesi kalemden ayrıldı (gesture)
- Çöp düğmesi artık ekranda görünen çizimleri onay sorarak siliyor (önceki sürümde yalnızca geçerli sayfa siliniyordu)
- EPUB çizimleri artık yüzde yerine ekranın CFI konumuyla kaydediliyor; sayfa çevirip geri dönünce görünüyor ve silinebiliyor. Eski sürüm çizimleri kitabın başında görünmeye devam eder

## 4.1.167 (2026-12-28)

- Senkron birleştirme zaman damgasına duyarlı: eski yedek/bulut konumu, yerel konumdan yeniyse ezilmez (atlandı sayılır); içe aktarılan konum kendi damgasını korur, gelecek damgası şimdiye kısılır

## 4.1.166 (2026-12-27)

- OTA güncelleme kanalı etkin: paketlenmiş uygulama artık GitHub Releases beslemesinden (latest-*.yml) güncelleme denetler; ayrıca CI watchdog'u Release akışını da kapsar

## 4.1.165 (2026-12-27)

- Erişilebilirlik düzeltmesi: OCR dil seçicisine erişilebilir ad eklendi (axe `select-name` kritik ihlali; 4.1.164 release duman testi bu nedenle düşmüştü)

## 4.1.164 (2026-12-27)

- Kapak üretimi (fallback): kapağı olmayan kitaplarda başlık+yazar tabanlı renkli kapak otomatik gösterilir; "Kapaksız kitaplara kapak üret" düğmesi kalıcı kapak yazar
- Bulut senkronizasyonu (WebDAV): okuma konumları kendi WebDAV sunucunuza (Nextcloud vb.) tek JSON dosyası olarak yüklenir/indirilır; ağ erişimi main süreçte, CSP korunur
- Windows/macOS paketleri (imzasız) release iş akışında taslak sürüme ekleniyor (#7, önceden hazırdı)

## 4.1.163 (2026-12-27)

- script.js kaldırıldı: sadece tekrarlanan ReadableStream polyfill'i içeriyordu; artık index.html'de stream-polyfill.js yüklü
- OCR dil seçici UI'si eklendi: PDF okurken dil değiştirme dropdown'ı (#8)
- test/i18n-baseline.json'dan script.js kaydı kaldırıldı

## 4.1.162 (2026-12-27)

- PDF ve EPUB okuyucudaki bildirim ve menü metinleri İngilizce arayüzde artık İngilizce

## 4.1.161 (2026-12-27)

- Geliştirme bağımlılıklarındaki orta düzey güvenlik uyarıları kapatıldı (semver, glob, minimatch sabitlemeleri)

## 4.1.160 (2026-12-27)

- PDF çizimleri her sayfada yapılabiliyor ve çizim modu kapalıyken de görünüyor

## 4.1.159 (2026-12-27)

- Sayfa çizimleri yedeğe ekleniyor ve geri yükleniyor
- Release, tüm platformlar doğrulanana kadar taslak kalıyor
- Güncelleme hatası kısa mesajla gösteriliyor; sessiz denetim bildirim çıkarmıyor

## 4.1.158 (2026-12-26)

- Yazdırma, toplu etiket ekleme/kaldırma, EPUB vurgu notu ve "Konuma git" düzeltildi: Electron'un desteklemediği prompt() yerine uygulama içi pencere
- Kapalı özet paneli erişilebilirlik ağacından çıkarıldı
- Duman testi bu akışları taklit kullanmadan sınıyor; çizim modu ve özet adımları eklendi; lint prompt() kullanımını yasaklıyor

## 4.1.157 (2026-12-26)

- Duman testi yazdırma uyarısını toast üzerinden denetliyor (4.1.156 sonrası alert beklentisi kalmıştı)
- Çizim modu düzeltildi: düğmedeki çift dinleyici, gizli kalan katman, kaydedilmeyen ve canlı görünmeyen çizgiler, silgiden sonra beyaz kalan kalem
- AI özet düzeltildi: text-summary.js artık yükleniyor, PDF sayfa metni doğru görüntüleyiciden okunuyor
- Sözlük: PDF belge dili sayfa metninden tahmin ediliyor; İngilizce belgede çeviri yönü İngilizce → Türkçe, TDK düğmesi gizli; Tureng adresi güncellendi

## 4.1.156 (2026-12-26)

- Bağımlılık temizliği: kullanılmayan electron-store kaldırıldı
- Production side effect temizliği: console.log (3) ve alert (13) kaldırıldı, showToast ile değiştirildi

## 4.1.155 (2026-12-26)

- Test kapsamı genişletildi (+38 test, toplam 828): sync-controller (konum dışa/içeri aktarma), position-controller (debounce + çökme kurtarma flush), ai-summary-controller (özet/soru-cevap paneli), cover-theme-controller (kapak teması kalıcılığı), drawing-controller (dokunmatik çizim, araçlar, sayfa yeniden çizimi)

## 4.1.154 (2026-12-25)

- Sözlük: "Türkçe → İngilizce" düğmesi artık Google Translate tr→tr yerine Tureng'i açıyor
- Kapanış onayı artık alınıyor; uygulama süren konum kaydını bekleyip çıkıyor
- Güvenlik: OPDS filtresinde IPv6 yerel adres açığı kapatıldı; yönlendirme hedefi istek gönderilmeden denetleniyor
- OPDS indirmesi boyut sınırı aşılınca kesiliyor
- `print-page-to-pdf` artık renderer'dan gelen yola diyalogsuz yazmıyor
- `electron-updater` altındaki `semver` güvenlik uyarısı giderildi

## 4.1.153 (2026-12-25)

- Test kapsamı artırıldı (search-pages, search-scroll)
- signal abort testi düzeltildi

## 4.1.152 (2026-12-25)

- Test kapsamı artırıldı (base64, text, search-pages, search-scroll, highlight-restore)

## 4.1.151 (2026-12-25)

- i18n sabit metin düzeltmeleri (senkronizasyon, PWA SW kayıt hatası)
- Yeni test dosyaları: cover-colors, drawing-annotations, epub-preload
- docs-check: info.isbn i18N_IDENTICAL_ALLOWED'e eklendi

## 4.1.150 (2026-12-25)

- i18n sabit metin düzeltmeleri (senkronizasyon, PWA SW kayıt hatası)
- Yeni test dosyaları: cover-colors, drawing-annotations, epub-preload
- docs-check: info.isbn i18N_IDENTICAL_ALLOWED'e eklendi

## 4.1.150 (2026-12-25)

- cover-colors.js lint hatası düzeltildi (quantize() içinde 'clusters' değişkeni erişilebilir kılındı)

## 4.1.149 (2026-12-25)

### Çoklu özellik geliştirmesi (4.1.149)

- Tureng çeviri yönü belge diline göre düzeltildi (TR→EN / EN→TR)
- Web çeviri desteği tüm dil çiftleri için (Tureng TR↔EN, diğerleri Google Translate)
- EPUB meta veri paneli genişletildi (yayınevi, yayın tarihi, ISBN, dil, telif hakkı)
- Okuma konumu JSON dışa/içeri aktarma (senkronizasyon)
- EPUB ön yükleme ile hızlı kitap açılış (fare üzerine gelindiğinde ön hazırlık)
- Gelişmiş okuma istatistikleri ve eğitim analitiği (okuma hızı, tahmini bitiş, haftalık dağılım, ısı haritası, CSV dışa aktar)
- Dokunmatik çizim ve vurgulama modu (kalem, rengarenk kalem, silgi, tablet/stylus dostu)
- Kitap kapak renginden otomatik tema oluşturma (arkaplan, metin, akcent renkleri)
- Progressive Web App (PWA) desteği (manifest, service worker, yükleme ipucu)
- Kod sadeliklemesi ve hata düzeltmeleri (EPUB ön yükleme render hatası, CSS !important kısıtı, özel alan erişimi)

## 4.1.148 (2026-12-24)

### Tureng çevirisi yönü düzeltildi

- Sözlük popup'ındaki Tureng çevirisi, **belge diline** göre yön alıyor.
  - Türkçe EPUB'de Tureng'de Türkçe→İngilizce çeviri
  - İngilizce EPUB'de Tureng'de İngilizce→Türkçe çeviri
- PDF'de hala UI dil (Türkçe/İngilizce) kullanılıyor çünkü PDF metadata'sında
  belge dili bulunmamaktadır.

## 4.1.147 (2026-12-24)

### Sözlükte çeviri sözlüğü seçeneği (Tureng)

- Çift tıklamayla açılan sözlük popup'ına ana düğmenin altına ikinci düğme
  eklendi: Türkçe arayüzde "Türkçe → İngilizce (Tureng)", İngilizce arayüzde
  "English → Turkish (Tureng)".
- Ana düğmeyle aynı uygulama içi sözlük penceresinde açılır (`tureng.com`
  allowlist'e eklendi; `https` + kök/alt alan kuralları geçerli).

## 4.1.146 (2026-12-24)

### Main süreç i18n'leştirme

- Uygulama menüsü, dosya diyalogları/filtreleri, pencere başlıkları ve hata
  mesajları artık `app.getLocale()` ile paylaşımlı sözlükten seçiliyor (40
  `main.*` anahtarı, tr/en); IPC gerektirmiyor.
- `shared/i18n.js` diğer paylaşımlı modüller gibi `module.exports` de veriyor.
- Yalnızca `[Main]` iç günlükleri ve `BOOKREADER_ISSUE_URL` ortam uyarısı
  Türkçe sabit olarak baseline kapsamında kalıyor.


## 4.1.145 (2026-12-23)

### Güvenlik kapısı high seviyeye yükseltildi

- `tar` 7.5.24 → 8.1.12 (`overrides`): 20+ kritik/yüksek tar bulgusu kapandı.
- Ortak doğrulama adımındaki `npm audit --audit-level=critical` kapısı
  `scripts/audit-gate.js` ile değiştirildi: her **critical** bulgu ve kabul
  listesinde olmayan **high** bulgu CI'ı kırmızıya düşürür.
- Kabul listesi: `plist` zinciri (plist, @electron/osx-sign, @electron/universal,
  app-builder-lib) — app-builder-lib 26.18.1 (en güncel electron-builder)
  plist@3.1.0 pin'li; plist@5.0.1+ `parsePlistFile`/`savePlistFile` API'sini kaldırdığı
  için macOS paketlemeyi kırar. Yalnızca macOS paketlemede kullanılan, üçüncü taraf
  girdi ayrıştırmayan bir yol. tar@8 ile kapandı.


