# İddia doğrulama — PDF Vurgu/Not Akışı takip işleri

**Tarih:** 8 Aralık 2026 · **Yöntem:** her iddia kod, test ve git durumu üzerinden tek tek
kontrol edildi. Dosya değiştirilmedi; yalnızca okuma + `node --test` + `node -e` probu.

## Özet

| Sonuç | Madde |
| --- | --- |
| **Doğru** | 2, 5, 6, 8, 9, 11 |
| **Doğru (gerekçe yanlış)** | 1 (git durumu yanlış; paket iddiası doğru), 7 (test sayısı iddiası yanlış) |
| **Kısmen doğru** | 3, 10 |
| **Yanlış** | 4 |

Yani listede **1 yanlış, 2 yanlış gerekçeli, 2 kısmen** var. Aşağıda kanıtlarla.

---

## 1. "Düzeltmeleri commit'le + AppImage'ı yeniden üret" — **Kısmen doğru**

**Yanlış olan kanıt:** "`git status` → `script.js`, `style.css`, `highlight-restore.js`,
`features.test.js`, `test_highlights.js`, `unit.test.js` değişmiş, commit edilmemiş."

Gerçek `git status`: yalnızca `?? docs/TAKIP_ISLERI.md` (bu turda benim eklediğim belge).
O altı dosyanın hepsi temiz; son commit `71aeb95 Sürüm 4.0.4`. Yani **commit edilmemiş
düzeltme yok** — "önce commit" adımı gereksiz.

**Doğru kalan kısım:** `dist/ePubViewer-4.0.0.AppImage` 6 Ara 21:33, `dist-v4/...` 5 Ara 17:11.
Son vurgu düzeltmeleri (v4.0.4, 8 Ara) bu tarihlerden sonra commit'lendiği için **paket
gerçekten eski**. "Kullanıcıya ulaşan yol eski" sonucu doğru; gerekçesi (commit bekliyor)
yanlış — sorun *derleme* bekliyor, *commit* değil.

---

## 2. "Not düzenleyici taslağının sessizce kaybolması" — **Yanlış (iddia edilen hâliyle)**

İddia: not yalnızca `#note-save-btn` tıklaması ve Enter ile kaydediliyor; başka nota
geçmek yazılanı atıyor.

Kod bunu **açıkça** çürütüyor:

- `#openNoteEditor` ilk satırı: `if (this.#editingNoteGroup !== groupId) this.#saveNoteFromInput();`
  ve hemen üstünde yorum: *"Başka bir nota/vurguya geçmeden önce açık taslağı kaydet: yazı
  sessizce kaybolmaz."* (script.js:2556-2558)
- Renk çipi dinleyicisi: `if (this.#editingNoteGroup) this.#saveNoteFromInput();` (script.js:1388)
- Etiket girişi: `'change'` → `#saveNoteFromInput()` (script.js:1367)
- `flushNoteDraft()` → `#saveNoteFromInput({ refresh: false })` kitap/pencere kapanışı için
- `#saveNoteFromInput` değişiklik yoksa dokunmuyor (`unchanged` kontrolü), yani tekrar yazma yok.

Yani maddenin tarif ettiği "koşulsuz üzerine yazma" davranışı **zaten düzeltilmiş**.
Liste bunu bir "takip işi" olarak sunuyor; gerçek durum: yapılmış.

**Yine de geçerli bir kalıntı var:** kaydedilmediği hâlde görünür bir "taslak kaydedilmedi"
göstergesi yok (otomatik kaydetme sessiz çalışıyor) ve `input` olayında değil, geçişte
kaydediliyor. Bu bir iyileştirme, veri kaybı hatası değil.

---

## 3. "Şema v2 aralığının metin doğrulaması olmadan kullanılması" — **Kısmen doğru (ama test kasıtlı)**

Kod iddiası doğru: `highlight-restore.js:181-188` aralık varsa ve boşsa metin eşleşmesine
bakmadan kullanıyor.

Ancak: `test/test_highlights.js` madde 9 **tam olarak bu davranışı** doğruluyor
(`text: 'eşleşme-yok'` + `start/end` → aralık vurgulanıyor) ve testin adı "metin eşleşmesi
**olmadan** doğru konuma oturuyor". Yani bu bir eksiklik değil, **bilinçli tasarım**: aralık,
tire kırılması/ligatür/zayıf metin katmanında metin eşleşmesinin kaçırdığı vurguları
kurtarmak için öncelikli (CHANGELOG 4.0.1, "#4 şema v2"). Madde bunu bilmeden "hata" sayıyor.

**Doğru kalan risk:** aralık *bayat* ise (pdf.js sürümü/font değişimi, yeniden render)
yanlış cümleye oturabilir; metinle çapraz doğrulama bir *sertleştirme* olarak makul, ama
mevcut testlerin kilitlediği davranışı değiştireceği için "birkaç satırlık düzeltme" değil,
tasarım kararı.

---

## 4. "Numara politikası çelişkisi" — **Yanlış**

İddia: kodun bir yeri "boşluksuz yeniden numaralama" diyor, gerçek uygulama çelişiyor.

`#deleteHighlightGroup` yorumu: *"rozet numaraları kalan notlara göre yeniden hesaplanır"* —
bu, "1,2,3 → 1,2 → 1" gözleminin kaynağı. Ama `SharedNotes.withNumbers` kayıtlı numarayı
koruyor (`h.number > 0 ? h.number : ++n`) ve `setNote` + `#noteHighWater` + `saveSeq`
"silinen numara yeniden kullanılmaz" politikasını uyguluyor (CHANGELOG 4.0.1, "#5").

Yani **tek politika var ve doğru çalışıyor**: sondan silmede 1,2 görünür (3 zaten gitmişti),
ortadan silmede 1,3 kalır. İddiadaki prob `withNumbers([{number:1},{number:3}])` → `[1,3]`
**beklenen** sonuç, çelişki kanıtı değil. Gerçek kusur yalnızca **yorum metni**: yorum
"yeniden hesaplanır" diyerek politikayı yanlış anlatıyor. Belge/test değil, tek bir yorum
düzeltmesi.

**Bu politika değişti (12 Aralık 2026):** Numaralar artık kayıtta tutulmuyor; `#noteHighWater`
ve `saveSeq` kaldırıldı. `withNumbers` notu olan vurguları belge sırasıyla 1..n numaralıyor,
ortadan silmede boşluk kalmıyor. Yukarıdaki 10 Aralık değerlendirmesi o günkü kod için
doğrudur; bugünkü davranışı anlatmaz. Ayrıntı: `CHANGELOG.md`, 4.0.52.

---

## 5. "'Tüm vurguları sil' yolu yeni silme akışından kopuk" — **Doğru**

`deleteHighlights()` (script.js:2928) hâlâ elle `span.replaceWith(document.createTextNode(...))`
yapıyor; `#container.normalize()` yok, `#editingNoteGroup`/`note-input` sıfırlanmıyor,
`#pagesRendered` yeniden uygulanmıyor. `#deleteHighlightGroup` ise kayıt-öncelikli desende.
İddia kodla birebir uyuşuyor.

---

## 6. "Onay ve geri alma tutarsızlığı" — **Doğru**

- notlu vurgu → `#showHighlightMenu` → "Vurguyu sil" → `#deleteHighlightGroup` (onay yok)
- notsuz vurgu → `confirm('Bu vurguyu silmek istiyor musunuz?')` (script.js:2679)
- panel `×` → `#deleteHighlightGroup` (onay yok)

Üç yol, iki farklı politika; geri alma hiçbirinde yok. Doğru tespit.

---

## 7. "Geri yükleme + tıklama + silme döngüsü için davranış testi" — **Kısmen doğru**

**Yanlış kanıt:** "`node --test test/test_highlights.js` bugün geçiyor: **1 test**."
Bu sayı Node'ın dosya düzeyi sonucudur (dosya tek bir "subtest" olarak raporlanır). Dosyada
**11 ayrı senaryo / 32 assert** var (occurrence, şema v2, aralık dolu → fallback, renk sınıfı,
erişilebilir span, rozet metni…). Yani "tek test" bilgisi yanıltıcı.

**Doğru kalan kısım:** *menü → tıkla → sil → yeniden aç* döngüsünün (UI akışı) süitte
karşılığı yok; `features.test.js` hâlâ `includes()` ile kaynak metni sabitliyor (ratchet
MAX=159, şu an dosyada 770 `includes` çağrısı var — ratchet yalnızca `brittle` desenini sayıyor).
Maddenin önerdiği jsdom + gerçek `PdfViewer` testi değerli.

---

## 8. "Menü kapanınca odak geri verilmiyor; Notlar listesi klavyeyle gezilemiyor" — **Doğru**

- `#closeHighlightMenu` yalnızca `remove()` + temizlik yapıyor; odak geri verilmiyor
  (script.js:2753-2758). Menü açılırken yalnızca `openItem.focus()` var.
- `#renderNotesPanel` içinde `.note-item` bir `div`; `tabIndex`/`role` yok, yalnızca `click`
  dinliyor. CSS'te de yalnızca `:hover/.active` var, `:focus-visible` yok.
Doğru tespit; `makeAccessibleHighlight` ile yapılan işin panel tarafı eksik kalmış.

---

## 9. "Karantinaya alınan bozuk kayıt için görünür kurtarma yolu" — **Doğru**

`#saveHighlights`: `if (this.#highlightsLoadFailed) { setNotesStatus('Bozuk vurgu kaydı: …
(veri karantinada).'); return false; }` — kaydetme tamamen duruyor. Karantina anahtarına
(`pdf-highlights-broken-<id>-<stamp>`) erişmek/dışa aktarmak/sıfırlamak için arayüz yok.
Doğru; "çıkmaz sokak" değerlendirmesi de yerinde.

---

## 10. "Aynı metnin çoklu vurgusu: occurrence + v2 aralık etkileşimi" — **Kısmen doğru**

`test/test_highlights.js` madde 7 zaten "iki özdeş vurgu → ilkini sil → ikincisi yerinde kalır"
senaryosunu test ediyor; madde 10 ise **aralık (v2) dolu iken** fallback'in devreye girdiğini
test ediyor. Yani "hiç test yok" iddiası yanlış.

**Doğru kalan kısım:** *aralık varken* (v2 kayıtlarında) iki özdeş vurgudan birinin silinmesi
durumu test edilmemiş — aralık öncelikli olduğu için `occurrence` devreye girmiyor. Dar ama
gerçek bir boşluk.

---

## 11. "Kullanıcı rehberindeki eski akış anlatımı" — **Doğru**

`docs/USER_GUIDE.md:116-117`: *"Notlu bir vurguya tıkladığınızda not düzenleyici açılır;
notsuz vurguya tıklamak ise silme onayı ister."* Kod ise notlu vurguda **menü** açıyor
("Notu aç" / "Bağlantıyı kopyala" / "Vurguyu sil"). `:167`'deki genel "Vurguya tıklamak silme
onayı ister" de aynı şekilde eksik. Doğru tespit.

---

## Düzeltilmiş sıralama önerisi

| # | İş | Durum |
| --- | --- | --- |
| 1 | AppImage'ı yeniden derle + paket içi duman kontrolü (commit gerekmiyor) | geçerli |
| 2 | Silmede tek politika + geri alma (`#deleteHighlightGroup` tek giriş noktası) | geçerli (eski 6) |
| 3 | `deleteHighlights()`'ı kayıt-öncelikli desene taşı | geçerli (eski 5) |
| 4 | Karantina için görünür kurtarma/sıfırlama yolu | geçerli (eski 9) |
| 5 | Menü odağı + `.note-item` klavye erişimi | geçerli (eski 8) |
| 6 | Menü → tıkla → sil → yeniden aç jsdom testi | geçerli (eski 7) |
| 7 | `USER_GUIDE.md` menü/silme anlatımını gerçeğe çek | geçerli (eski 11) |
| 8 | `#deleteHighlightGroup` yorumunu politika ile hizala (tek satır) | küçültülmüş (eski 4) |
| 9 | v2 aralık + özdeş çoklu vurgu testi | küçültülmüş (eski 10) |
| — | "Taslak sessizce kayboluyor" | **çıkarıldı** (zaten çözülmüş) |

**Durum (8 Ara 2026):** 2, 3, 5, 6, 8 ve 11 numaralı işler uygulandı —
bkz. `CHANGELOG.md` "Yayınlanmamış" ve `docs/TAKIP_ISLERI.md`. Kalan: AppImage'ı yeniden
derle (commit bekleyen değişiklik yok), karantina kurtarma arayüzü (9) ve jsdom UI döngü testi (7).
| — | "Şema v2 metin doğrulaması yok" | **tasarım kararına indirildi** (test kasıtlı kilitliyor) |
