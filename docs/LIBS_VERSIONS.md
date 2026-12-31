# Paketlenmiş kütüphaneler

Uygulama çalışma zamanında `node_modules` kullanmaz; tüm kütüphaneler `libs/` altından
`app://` şemasıyla yüklenir. Sürümlerin makine-okunur envanteri `libs/versions.json`
içindedir (danışman izlemi bunu okur); bu belge insan-okunur aynasıdır ve tutarlılığı
`test/vendored-watch.test.js` ile denetlenir. Dosya bütünlüğü `assets/integrity.sha256`
ile sabitlenir (10 varlık; `npm run verify:assets`).

| Bileşen | Sürüm | Konum | Lisans |
| --- | --- | --- | --- |
| pdf.js (`pdf.mjs`) | 6.5.438 (legacy build) | `libs/pdf.mjs`, `libs/pdf.worker.mjs`, `libs/cmaps/`, `libs/standard_fonts/` | Apache-2.0 |
| epub.js | 0.3.93 (npm resmi dist) | `libs/epub.js` | BSD-2-Clause |
| sanitize-html | 2.19.0 (esbuild IIFE paketi) | `libs/sanitize-html.min.js` | MIT |
| JSZip | 3.10.2 | `libs/jszip.min.js` | MIT / GPLv3 |
| normalize.css | 8.0.0 | `libs/normalize.min.css` | MIT |
| Tesseract.js | 5.1.1 | `libs/ocr/*` | Apache-2.0 |
| Türkçe dil verisi | `best_int` 4.0.0 | `libs/ocr/lang/tur.traineddata.gz` | Apache-2.0 |
| İngilizce dil verisi | `tessdata_fast` (ana dal) | `libs/ocr/lang/eng.traineddata.gz` | Apache-2.0 |
| Lato, Arbutus Slab, Material Icons | Google Fonts woff2 | `assets/fonts/` | OFL / Apache-2.0 |

## epub.js notu (CVE-2021-33040 düzeltmesi — 0.3.93 resmi dist)

Vendored `libs/epub.js` **pre-0.3.89** bir webpack paketi idi; `CVE-2021-33040`
(GHSA-c6rp-xvqv-mwmf: iframe sandbox eksikliği → kötü niyetli EPUB içeriğiyle XSS)
düzeltme öncesi sürümleri etkiler. Fix'in ayırt edici marker'ı (`allowScriptedContent`,
commit `ab4dd46`) eski pakette yoktu — vendored-watch bunu 2026-12-30'da yakaladı.

**Çözüm:** npm resmi `dist/epub.js` (0.3.93, fix içerir) ile değiştirildi. Uyum
doğrulandı (paketli uygulamada CDP ile): JSZip external `window.JSZip` ile birebir;
`ready → spine → içerik → renderTo` akışı çalışıyor; davranış kanıtı
`iframe.sandbox="allow-same-origin"` (fix'in kendisi) iframe üzerinde gözlemlendi.

**Bilinen davranış:** epub.js 0.3 binary girdiyi açık encoding ister — çıplak
`ePub(bytes)` çağrısı `book.ready`'de asılı kalır; her zaman
`{ encoding: 'binary' }` verilmelidir (bkz. `test/smoke-appimage.js` ve
`library.js` yorumları). `libs/epub33-parser.js` (EPUB33Parser global'i) hiçbir
kaynak tarafından referans alınmadığı için 2026-12-30'da ölü yük olarak
kaldırıldı (script tag'i + dosya).

**Scripted-EPUB davranışı değişmedi (swap güvenliği):** CSP `script-src` sıkıdır ve
EPUB içeriği srcdoc iframe'lerde render edilir; iframe, parent'ın CSP'sini miras
aldığından EPUB içerik scriptleri sandbox fix'inden (0.3.89) ÖNCE de bloktuydu.
Yeni `iframe.sandbox="allow-same-origin"` savunma derinliğidir; kullanıcıya
görünür davranış değişikliği yoktur (2026-12-31 doğrulandı).

## Güncelleme adımları

**pdf.js** (legacy build — `AnnotationLayer`/`TextLayer` ana export'ta kalmalı):
1. `npm pack pdfjs-dist@<sürüm>` → `legacy/build/pdf.mjs` + `legacy/build/pdf.worker.mjs`
   dosyalarını `libs/` altına kopyalayın; `cmaps/` ve `standard_fonts/` dizinlerini de
   tarball'dan tazelen (veriler sürümle birlikte ilerler).
2. `.github/actions/verify/action.yml` içindeki sürüm grep'i ve bu tabloyu güncelleyin.
3. `libs/versions.json` sürümünü yazın; `sha256sum` ile `assets/integrity.sha256`
   girdilerini yenileyin (`npm run verify:assets` ile doğrulayın).
4. 6.x'ten itibaren `PDFDocumentProxy.destroy()` kaldırıldı: temizlik `loadingTask.destroy()`
   üzerinden yapılır (bkz. `library.js`, testler). Sınıf sırası da değişebildi
   (`PageViewport` artık `RenderingCancelledException`'dan sonra) — kaynak kesimine
   dayalı testler süslü parantez eşleştirmesi kullanır (`test/pdf-view.test.js`).
5. `npm run lint && npm test` → `npm run dist` + AppImage duman testi (PDF render/arama/
   vurgu + EPUB akışları bu geçişin gerçek kapısıdır).

**JSZip:** `npm pack jszip@<sürüm>` → `dist/jszip.min.js` dosyasını `libs/jszip.min.js`
yapın; banner sürümünü doğrulayın; manifest + versions.json + bu tabloyu güncelleyin.

**sanitize-html** (npm paketi tarayıcı derlemesi içermez; esbuild ile türetilir):
```sh
npm i --no-save sanitize-html@<sürüm>
npx --yes esbuild node_modules/sanitize-html/index.js --bundle --format=iife \
  --global-name=sanitizeHtml --minify --legal-comments=eof --outfile=libs/sanitize-html.min.js
```
Sonra `security-helpers.js` option'larıyla eski/yeni çıktı karşılaştırması yapın
(enjekte vaka seti birebir aynı kalmalı) ve manifest/versions.json/tabloyu güncelleyin.

**Tesseract:** `TESS_SRC=/yol/node_modules npm run build:assets` (hash'ler
`assets/build-assets.sh` kanıt zinciriyle sabitlenir; bkz. `test/security-wasm.test.js`).

**Dil verisi kökeni (traineddata):** her iki dosya da repoya **2026-12-01**'de
eklendi (commit `90ca9d7`). Kanonik yeniden üretim yolu `assets/build-assets.sh`:
tur `@tesseract.js-data/tur/4.0.0_best_int`'ten; eng varsayılanı aynı paketin
`eng/4.0.0_best_int` yoludur (betik yorumu tessdata_fast'tan alındığını anar;
`ENG_TRAINEDDATA` geçersiz kılma yolu vardır). Hash'ler `integrity.sha256` ile
sabitlenir — dosya değişirse verify:assets gate'i manifestin elle yenilenmesini
zorunlu kılar. traineddata npm paketi olmadığı için `versions.json`/vendored-watch
kapsamı dışındadır: upstream kayması otomatik uyarılmaz; tazeleme kararı elle
verilir (`build:assets` yeniden koşumu + OCR duman doğrulaması).

**Hepsi:** `NOTICE.md` ve bu dosyayı + `libs/versions.json`'ı güncelleyin; gerekirse
lisans metinlerini `assets/fonts/licenses/` altına ekleyin.

## Danışman izlemi (vendored-watch)

`.github/workflows/vendored-watch.yml` her ay 1'inde `scripts/vendored-watch.js`'i
koşar: `libs/versions.json` envanterini npm registry "latest" ile karşılaştırır ve
her sürüm için OSV (api.osv.dev) danışman sorgusu yapar.

- **Bilinen açık (OSV)** → iş kırmızı (exit 1): güncelleme adımlarını izleyin.
- **Sürüm geriliği** → sarı uyarı (bloklamaz): güncelleme kararı bilinçli verilir.
- **Ağ hatası** → uyarı (açık yok demektir; elle `workflow_dispatch` ile tekrarlayın).
- Bilinçli gerilikler envanterde `acceptBehind: true` ile işaretlenir (şu an: epub.js).

Betik yalnızca yerleşik modüller kullanır (fetch dâhil); CI'da `npm ci` gerekmez.
Elle koşum: `node scripts/vendored-watch.js`.

**Bilinen gerilikler (bilinçli bekletiliyor, uyarı düzeyinde tutulur):**

- **Tesseract.js 5.1.1 (npm: 7.0.0, major geride):** güvenlik güdücüsü yok
  (OSV temiz); yükseltme `build-assets.sh` ile OCR varlıklarının yeniden
  üretilmesi + OCR duman doğrulaması gerektirir (gerçek iş, ayrı karar).
- **normalize.css 8.0.0 (npm: 8.0.1):** 8.0.1'in tek değişikliği "IE `main`
  öğesi render regresyonu düzeltmesi" (2018) — Electron/Chromium'da etkisiz;
  npm paketi min derleme içermez, cdnjs 8.0.1 barındırmıyor (değiş-tözdesi yok).