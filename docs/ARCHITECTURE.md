# Mimari

## Katmanlar

| Katman | Dosyalar | Görev |
| --- | --- | --- |
| Main | `src/main/main.js` | Pencere, uygulama yaşam döngüsü, dosya izinleri, `app://` şeması, TOML metaverisi, yazdırma |
| Preload | `src/preload/preload.js` | `contextBridge` ile renderer'a izinli API yüzeyi; IPC invoke/listener köprüsü |
| Renderer | `src/renderer/` | `script.js` (BookReaderApp, PdfViewer), `library.js` (IndexedDB), `pdf-toolbar.js`, `index.html`, CSS |

Renderer'da `nodeIntegration` kapalı, `contextIsolation` ve `sandbox` açık. Dosya erişimi
yalnızca preload üzerinden, `read-file` allow-list'iyle yapılır.

## IPC kanalları

| Kanal | Yön | Açıklama |
| --- | --- | --- |
| `open-book-dialog` | renderer → main | Dosya seçme penceresi; seçilen yollar okuma listesine eklenir |
| `read-file` | renderer → main | İzin verilmiş dosyayı Base64 olarak okur |
| `get-app-version` | renderer → main | `app.getVersion()` değeri |
| `copy-text` | renderer → main | Panoya metin yazar |
| `open-external-safe` | renderer → main | Yalnızca http/https bağlantısını sistem tarayıcısında açar |
| `toggle-fullscreen` | renderer → main | Tam ekranı aç/kapat |
| `print-pdf` | renderer → main | Pencerenin yazdırma penceresini açar |
| `log-search-results` | renderer → main | Arama sonuçlarını yerel TOML'a yazar |
| `save-book-metadata` | renderer → main | Kitap metaverisini `library.toml`'a yazar/günceller |
| `load-book-metadata` | renderer → main | Tek kitabın metaverisini okur |
| `delete-book-metadata` | renderer → main | Kitap kaydını TOML'dan siler |
| `load-all-book-metadata` | renderer → main | Tüm metaveri kayıtları |
| `open-book` | main → renderer | Açılacak dosya yolu (kuyruk + `did-finish-load`) |

Yeni kanal eklenirken preload API'si ve bu tablo birlikte güncellenmelidir.

## Veri şeması

### IndexedDB (`BookLibrary`, sürüm 4)

- `books`: `id`, `title`, `author`, `format`, `totalPages`, `cover`, `lastPosition`,
  `lastReadAt`, `addedAt`, `last_cfi`, `normalizeTitle`, `normalizeAuthor` vb. meta alanları.
  İkili veri **bulunmaz**. `normalizeTitle` / `normalizeAuthor` indeksleri kitaplık araması ve
  başlık sıralaması için kullanılır (`libNormalizeText`: Türkçe küçük harf + aksan sadeleştirme).
- `bookFiles`: `{ id, data }` — kitabın ArrayBuffer verisi.
- `ocrText`: `{ bookId, page, text, … }` — OCR ile çıkarılmış sayfa metni (kitap geneli arama
  ve sesli okuma bu store'u kullanır).
- Migration'lar açılışta sırayla çalışır: v1 → v2 `books.data` alanını `bookFiles`'a taşır ve
  meta kayıttan siler; v2 → v3 `ocrText` store'unu ekler; v3 → v4 eski kayıtların
  `normalizeTitle` / `normalizeAuthor` alanlarını doldurup indekslerini ekler.

### `library.toml`

```
[[books]]
id = "..."
title = "..."
author = "..."
format = "pdf"
total_pages = 10
last_page = 3
last_cfi = ""
added_at = "..."
last_read_at = "..."
tags = "kanıt, deneme"   # isteğe bağlı; virgülle ayrılmış, normalize edilmiş etiketler
isbn = "978..."   # isteğe bağlı; ISBN/DOI zenginleştirmesi için kalıcı tutulur
doi = "10.5281/zenodo.25546885"   # isteğe bağlı; aynı amaçla tutulur
```

Dosya `<userData>/user/library.toml` altındadır; satır tabanlı ayrıştırıcı kaçışları
（`\"`, `\\`, `\n`, `\r`, `\t`) çözer. `tags` alanı `SharedBookTags` ile
normalize edilir (küçük harf, en fazla 10 etiket, etiket başına 30 karakter); yoksa boş
dizi kabul edilir. Açılışta IndexedDB ile TOML karşılaştırılır; ayrışan kayıtlar IndexedDB lehine TOML'a yeniden yazılır, yazma hatası toast ile bildirilir. Arama günlükleri `<userData>/user/search/` altındadır.

## Akışlar

**Kitap açma:** kullanıcı dosya seçer veya dosya ilişkilendirmesiyle gelir → main
`grantReadAccess` + `open-book` gönderir → renderer `readFile` ile ArrayBuffer alır →
`pdf` ise `loadBookFromBuffer`, `epub` ise `EpubViewer.doBook`.

**Konum kaydı:** `relocated`/sayfa değişimi → `epub-location` olayı veya PDF sayfa olayı →
`#queuePositionSave` → IndexedDB `updateBookPosition` → `save-book-metadata` ile TOML `last_cfi`.

**Vurgu geri yükleme:** sayfa render edildikten sonra `#applyStoredHighlights` çalışır;
metin düğümleri karakter konumlarıyla modellenir, boşluklar yok sayılır, daha önce
vurgulanmamış ilk eşleşme işaretlenir.

## Paketleme

`electron-builder` AppImage üretir (`build.files`: `src`, `libs`, `assets`, README,
NOTICE, LICENSE). `app://` şeması uygulama kök dizinini sunar; CSP uzak kaynakları engeller.
