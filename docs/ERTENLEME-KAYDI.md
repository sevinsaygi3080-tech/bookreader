# Erteleme Kaydı

Bu depo ertelenen/bloke kararların birleşik kaydıdır. Her erteleme **üç öğeyle**
yazılır: ertelenen konu, yeniden inceleme koşulu ve koşulun gerçekleştiğine nasıl
karar verileceği. Üçüncü öğe olmadan erteleme sınanamaz; hakkında "geçici" ya da
"kapatıcı" hüküm verilemez ve kayıt "belirlenemiyor" olarak kalır.

Yöntem kaynağı: "Karar Alanının Dönüşümü" (V. Şahbaz, Ekim 2026) — B16 (erteleme
kaydı) + Ek E (yorum disiplini). Bu depodaki ADR ekleri, tarihli erteleme notları
ve watch uyarıleriyle pratikte zaten aynı yönde ilerleniyordu; bu dosya onları
tek yerde, sınanabilir koşullarla toplar.

**Kurallar:**
- Yeni erteleme, kararla aynı gün üç öğeyle bu dosyaya eklenir (ilgili ADR'a bağlantıyla).
- Tetikleyici gerçekleştiğinde yeniden inceleme yapılır; hüküm üç değerlidir
  (destekleniyor / desteklenmiyor / belirlenemiyor) ve sonuç burada + ilgili ADR'da
  kaydedilir. "Belirlenemiyor" olumsuza çevrilmez.
- Araştırmacının gerekçeyi henüz bulamamış olması, gerekçenin bulunmadığını
  kanıtlamaz — koşullar açık kalır.
- Erteleme ile reddetme aynı hane değildir: reddedilen karar ADR'da yaşar,
  ertelenen karar bu dosyada bekler.

## Kayıt defteri

### 1. Kod imzalama (Windows/macOS) — BLOKE (bütçe/kimlik)
- **Konu:** Win/mac paketlerine kod imzası + notarizasyon (SmartScreen/Gatekeeper sürtünmesi).
- **Koşul:** Bütçe + sertifika temini (EV ~$100-450/yıl; Apple Developer $99/yıl).
- **Nasıl karar verilir:** Sahibinin açık onayı ("bütçe var"); onaydan sonra ADR 0001
  runbook'u (RELEASE.md §2-3) yürütülür.
- **Ara durum:** Attestation + GPG (Linux) + SBOM geçici güven katmanı; imza asıl çözümü değil.

### 2. CBZ / çizgi roman desteği — ERTELENDİ (talep sinyali)
- **Konu:** CBZ arşiv okuma modu (görsel tabanlı okuma + panel vurguları).
- **Koşul:** Gözlenebilir talep sinyali — issue/discussion üzerinden en az iki ayrı
  kullanıcı talebi VEYA sahibinin açık stratejik kararı. Tek kişilik projede "talep"
  varsayılamaz; ya kullanıcı kaydıdır ya sahip kararı.
- **Nasıl karar verilir:** Issue/discussion kaydının sayısı ya da sahibinin bu dosyaya
  tarihli kararı; ikisinden biri varsa mod planlanır (ayrı proje, yüksek efor).
- **Not (2027-01-01 güncelleme):** Sabit yerleşimli EPUB desteği DOĞRULANDI (duman kanıtı:
  sayfa + görsel render + gezinme, 126 adım) — CBZ'nin aciliyeti düştü: aynı kitle standart
  formattan açılıyor. CBZ yalnızca sabit yerleşimli EPUB'un yetersiz kaldığı için gündeme
  gelir (ör. panel düzeyinde vurgu/etkileşim gereken içerik). Karar değişmedi: ERTELENDİ
  (koşul = talep sinyali/sahip kararı).

### 3. Tesseract 7.0.0 yükseltmesi — ERTELENDİ (güvenlik sürücüsü yok)
- **Konu:** Vendored Tesseract.js 5.1.1 → 7.x.
- **Koşul:** Vendored dosyaları etkileyen güvenlik advisory'si VEYA gerçek doğruluk/
  performans şikâyeti (kullanıcı raporu).
- **Nasıl karar verilir:** vendored-watch uyarısı + audit-gate bulgusu ya da kullanıcı
  raporu; koşullar docs/LIBS_VERSIONS.md watch çıktısında görünür durumda tutulur.
- **Ara durum:** 5.1.1 çalışıyor; Türkçe `best_int` ayrıştırıcı korunuyor (yükseltme
  bunu bozabilir — gerçek iş, gerekçeli erteleme).

### 4. CircleCI tut/kaldır — DEĞERLENDİRME TARİHLİ
- **Konu:** İkincil test kapısının (CircleCI) tutulması mı kaldırılması mı.
- **Koşul:** 2027-01-31 (ilk resmî değerlendirme; CONTRIBUTING.md'de tanımlı ölçütler).
- **Nasıl karar verilir:** Usage snapshot + "GitHub CI'ı kaçıran regresyon yakalandı mı"
  denetimi; ölçütler CONTRIBUTING.md "CircleCI test kapısı" bölümünde. Hatırlatıcı
  otomasyonla kurulu (2027-01-31'de ateşlenir).

### 5. OTA win/mac provası — KAPATILDI (ulaşılabilir kapsam mevcut; tam provası ertelendi)
- **Konu:** electron-updater akışının win/mac'te uçtan uca provası.
- **Kapanış bulgusu (2027-01-02):** win/mac OTA'nın ulaşılabilir kapsamı **zaten mevcut**:
  feed tutarlılığı (`ota-health-check.js`: `latest.yml`/`latest-mac.yml` — 404/size/
  version; gerçek bir Windows 404 olayından sonra yazıldı), tam güncelleme akışı
  provası (`ota-live-rehearsal.js` — Linux/AppImage: keşif→indirme→sha512→
  quitAndInstall→yeniden açılış→veri kalıcılığı), channel sözleşmesi
  (`update-channel-appimage.js`).
- **Kalan boşluk:** win/mac install/restart provası (NSIS kurulum + .app değişimi +
  Gatekeeper, headless CI). Maddenin "PLANLI" bırakılma nedeni bu: headless win/mac
  kurucu/yeniden-başlatma orkestrasyonu kırılgan + yerelden doğrulanamaz (CI-bağımlı,
  çok turlu). Ulaşılabilir alt küme (yalnız *tespit*) düşük marjinal değerli (feed +
  electron-updater zaten doğrulanmış).
- **Karar / tetikleyici:** ulaşılabilir kapsam yapılmış sayılır; tam win/mac install/
  restart provası **olay-güdümlü** ertelenir (ad hoc CI bahri yerine). Tetikleyici:
  win/mac'te bildirilen gerçek bir OTA güncelleme hatası — o hata gerçekleşmeden
  provaya dönülmez.

### 6. glob ≥15 advisory / normalize.css — KABUL EDİLDİ (gerekçeli)
- **Konu:** Dev-only glob advisory'leri + normalize.css 8.0.1 atlama.
- **Koşul:** ADR 0004'ün yeniden değerlendirme tetikleyicileri (test-exclude için
  upstream düzeltme yolu; vendored kopyayı etkileyen advisory).
- **Nasıl karar verilir:** vendored-watch + audit-gate bulgusu; ADR 0004 ekleriyle
  tarihli iz.

### 7. Flatpak — REDDEDİLDİ (erteleme değil)
- ADR 0006'da living ret; tetikleyici (dağıtım talebi/ekosistem değişimi) ADR'da kayıtlı.
  Erteleme sayılmaz — ret kararıdır.

---

*Bu dosya bir kayıt defteridir: her satırı okuyanın "koşul gerçekleşti mi?" sorusunu
yanıtlayabilecek kadar somut olması beklenir. Belirsiz koşul ("talep artarsa") yazılmaz;
ya gözlenebilir eşiktir ya da "belirlenemiyor" olarak işaretlenir.*