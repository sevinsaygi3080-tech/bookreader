# AppStream metadata

- **Durum:** Reddedildi
- **Tarih:** 2026-12-30
- **İlişkili:** .github/workflows/release.yml (appimagetool uyarısı), docs/adr/0001

## Bağlam

Release build'inde appimagetool şu informatif uyarıyı veriyor:
*"AppStream upstream metadata is missing, please consider creating it in
usr/share/metainfo/ePubViewer.appdata.xml."*

AppStream metadata (appdata.xml / metainfo.xml), Linux yazılım-merkezlerinin
(GNOME Software, KDE Discover) uygulama adı/açıklama/ekran görüntüleri/güncelleme
bilgisini göstermesi için kullanılır.

## Değerlendirme

İki boyutu vardı:

1. **Teknik engelleme:** electron-builder'da `usr/share/metainfo/` yoluna temiz
   appdata.xml gömme mekanizması **yok**. `AppImageTool.js`'de metainfo/appdata
   desteği bulunmuyor; `extraResources` dosyaları `usr/share/metainfo/`'ye değil
   `resources/`'ya kopyalıyor. Uyarıyı kaldırmak için squashfs'i açıp dosya ekleyip
   yeniden paketlemek + yeniden imzalamak gerekir — kırılgan ve orantısız.

2. **Dağıtım gerçeği:** AppStream metadata aslında **dağıtım/repo paketi** iştir —
   distro paketçileri appdata.xml'i kendi repolarında paketler. Bu uygulama
   **GitHub Releases üzerinden AppImage** ile dağıtılıyor, yazılım-merkezlerine
   gönderilmiyor. AppImage metadata'sız da sorunsuz çalışıyor; uyarı yalnızca
   "consider" önerisi, fonksiyonel hata değil.

## Karar

**AppStream metadata eklenmiyor.** Uyarı informatif kabul edilir ve yok sayılır.

Eğer ileride distro/yazılım-merkezi dağıtımı hedeflenirse bu karar yeniden
gözden geçirilir — o senaryoda appdata.xml distro paketinin parçası olarak
(ayrıca) hazırlanır; AppImage'i post-process etmek yerine distro paketi kullanılır.

## Sonuçlar

- appimagetool uyarısı release build'inde görünmeye devam eder (bilinçli, kabul edildi).
- AppImage fonksiyonu/kurulumu etkilenmez.
- Kırılgan AppImage post-process'e (orantısız efor) girilmez.

## Değerlendirilen alternatifler

- *appdata.xml'i AppImage'e post-process ile gömmek:* kırılgan, yavaş, marjinal uyarı için
  orantısız; elendi.
- *appdata.xml'i yalnızca depoda tutmak (gömmeden):* uyarı kalkmaz (appimagetool AppDir'de
  bulamaz); faydası yok, elendi.
