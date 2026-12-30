# Platform imzalama politikası

- **Durum:** Kabul edildi
- **Tarih:** 2026-12 (uygulama süredir; bu kayıtla resmileşti)
- **İlişkili:** docs/RELEASE.md, .github/workflows/release.yml, SECURITY.md

## Bağlam

Uygulama üç platformda dağıtılıyor: Linux (AppImage), macOS (dmg), Windows (exe).
Kod imzalama platform başına farklı maliyet/kimlik gerektirir:

- **Linux AppImage:** appimagetool ile GPG imzalama mümkün; depo Genel anahtarı
  (`docs/bookreader-release.asc`) ile doğrulanıyor. `APPIMAGE_SIGNING_KEY` secret'ı
  sağlandığında release akışı otomatik imzalar.
- **macOS:** Apple Developer hesabı + kimlik doğrulama (notarization için) gerekir.
- **Windows:** EV kod imzalama sertifikası (organizasyon kimliği + yıllık ücret) gerekir.

Proje bu sertifikalara sahip değil / bütçe ayrılmadı. İmzasız paketler kullanıcı
tarafında sürtünme yaratır: Windows SmartScreen "tanınmayan uygulama" uyarısı,
macOS Gatekeeper onayı ister.

## Karar

- **Linux AppImage GPG ile imzalanır** ve release'e eklenir (secret varsa).
- **macOS ve Windows paketleri imzasızdır** — bilinçli, kabul edilmiş karar.
  `CSC_IDENTITY_AUTO_DISCOVERY=false` ile derleme yapılır; imzalama gizli anahtarları
  (`CSC_LINK` / `CSC_KEY_PASSWORD`) sağlandığında etkinleştirilebilir.
- İmzasızlık kullanıcılarına README/CHANGELOG'da şeffafça belirtilir.

## Sonuçlar

- Windows SmartScreen / macOS Gatekeeper uyarıları beklenir; kullanıcı bilgilendirilir.
- Linux tarafı tedarik-zinciri güveni taşır (GPG imzası + SHA512SUMS + feed doğrulaması).
- İmzalama bütçe/kimlik gelirse (Apple Developer ~$99/yıl, EV cert) macOS/Windows da
  imzalanabilir hale getirilebilir; bu karar o zaman yeniden gözden geçirilir.
- Release akışı: imza yoksa paketler yine de yayınlanır ama imzasızlık belgelenir.

## Değerlendirilen alternatifler

- *Tüm platformları imzalamak:* maliyet/kimlik gerektirir; mevcut kaynakla mümkün değil.
- *Hiçbir platformu imzalamamak:* Linux'un ücretsiz GPG imzası varken kayıp; elendi.
