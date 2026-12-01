# Paketlenmiş kütüphaneler

Uygulama çalışma zamanında `node_modules` kullanmaz; tüm kütüphaneler `libs/` altından
`app://` şemasıyla yüklenir. `package.json` içindeki `pdfjs-dist` bağımlılığı yalnızca
geliştirme/test içindir ve çalışma zamanında kullanılmaz.

| Bileşen | Sürüm | Konum | Lisans |
| --- | --- | --- | --- |
| pdf.js (`pdf.mjs`) | 5.7.284 | `libs/pdf.mjs`, `libs/pdf.worker.mjs` | Apache-2.0 |
| epub.js | (vendored) | `libs/epub.js`, `libs/epub33-parser.js` | BSD-2-Clause |
| sanitize-html | (vendored) | `libs/sanitize-html.min.js` | MIT |
| JSZip | 3.1.5 | `libs/jszip.min.js` | MIT / GPLv3 |
| normalize.css | 8.0.0 | `libs/normalize.min.css` | MIT |
| Tesseract.js | 5.1.1 | `libs/ocr/*` | Apache-2.0 |
| Türkçe dil verisi | `best_int` 4.0.0 | `libs/ocr/lang/tur.traineddata.gz` | Apache-2.0 |
| İngilizce dil verisi | `tessdata_fast` (ana dal) | `libs/ocr/lang/eng.traineddata.gz` | Apache-2.0 |
| Lato, Arbutus Slab, Material Icons | Google Fonts woff2 | `assets/fonts/` | OFL / Apache-2.0 |

## Güncelleme adımları

1. Yeni `pdf.js` sürümünü indirip `libs/pdf.mjs` ve `libs/pdf.worker.mjs` dosyalarını değiştirin.
2. Tesseract varlıkları için `TESS_SRC=/yol/node_modules npm run build:assets` çalıştırın.
3. `npm run lint && npm test` çalıştırın.
4. `npm run dist` ile paketleyin; CI'daki `Bundle sürümünü doğrula` adımı sürümleri kontrol eder.
5. `NOTICE.md` ve bu dosyayı güncelleyin; gerekirse lisans metinlerini `assets/fonts/licenses/` altına ekleyin.
