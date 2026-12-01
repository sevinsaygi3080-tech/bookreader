#!/bin/sh
# OCR varlıklarını uygulama paketine kopyalar.
# Kullanım: TESS_SRC=/yol/node_modules sh build-assets.sh /yol/libs/ocr
# Not: sadece LSTM çekirdeği ve Türkçe "best_int" dil verisi alınır (en küçük güvenilir set).
set -e
SRC="${TESS_SRC:-node_modules}"
DEST="${1:-libs/ocr}"
mkdir -p "$DEST/lang"
cp "$SRC/tesseract.js/dist/tesseract.min.js" "$DEST/"
cp "$SRC/tesseract.js/dist/worker.min.js" "$DEST/"
cp "$SRC/tesseract.js-core/tesseract-core-lstm.wasm.js" "$DEST/"
cp "$SRC/tesseract.js-core/tesseract-core-lstm.wasm" "$DEST/"
cp "$SRC/@tesseract.js-data/tur/4.0.0_best_int/tur.traineddata.gz" "$DEST/lang/"

# İngilizce dil verisi tessdata_fast deposundan alınır (Apache-2.0).
# Pakette varsa yerel kopyayı kullan; yoksa mevcut libs/ocr/lang/eng.traineddata.gz korunur.
ENG_SRC="${ENG_TRAINEDDATA:-$SRC/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz}"
if [ -f "$ENG_SRC" ]; then
    cp "$ENG_SRC" "$DEST/lang/"
elif [ -f "$DEST/lang/eng.traineddata.gz" ]; then
    echo "İngilizce dil verisi mevcut kopyadan korundu: $DEST/lang/eng.traineddata.gz"
else
    echo "UYARI: İngilizce dil verisi bulunamadı; yalnızca Türkçe OCR kullanılabilir."
fi
echo "OCR varlıkları kopyalandı: $DEST"
du -sh "$DEST"
