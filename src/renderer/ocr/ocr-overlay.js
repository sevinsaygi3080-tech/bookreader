/**
 * OCR kelimelerini sayfanın .textLayer katmanına görünmez span olarak yerleştirir.
 * Böylece mevcut arama ve vurgulama kodu (textLayer span'ları üzerinden çalışan) değişmeden çalışır.
 * Görsel olarak metin şeffaf olduğu için sayfa görüntüsü değişmez.
 */
(function (root) {
  'use strict';

  /**
   * @param {HTMLElement} textLayer  sayfanın .textLayer öğesi
   * @param {Array<{text:string,bbox:{x0,y0,x1,y1}}>} words
   * @param {{width:number,height:number}} image   OCR'a giren görüntünün piksel boyutu
   * @param {{width:number,height:number}} viewport sayfanın CSS px boyutu
   * @param {Function} bboxToViewport  ocr-manager'daki dönüşüm
   * @returns {number} eklenen span sayısı
   */
  function renderOcrOverlay(textLayer, words, image, viewport, bboxToViewport) {
    if (!textLayer || !words || words.length === 0) return 0;
    const doc = textLayer.ownerDocument;
    let added = 0;
    words.forEach((w) => {
      const r = bboxToViewport(w.bbox, image.width, image.height, viewport.width, viewport.height);
      if (r.width <= 0 || r.height <= 0) return;
      const span = doc.createElement('span');
      span.className = 'ocr-word';
      span.textContent = w.text + ' ';
      span.style.cssText = [
        'position:absolute',
        `left:${r.left.toFixed(2)}px`,
        `top:${r.top.toFixed(2)}px`,
        `font-size:${r.height.toFixed(2)}px`,
        'line-height:1',
        'white-space:pre',
        'color:transparent',
        'transform-origin:0 0',
      ].join(';');
      textLayer.appendChild(span);
      added++;
    });
    return added;
  }

  /** Daha önce eklenmiş OCR kelimelerini kaldırır (sayfa yeniden render edilirken). */
  function clearOcrOverlay(textLayer) {
    if (!textLayer) return;
    textLayer.querySelectorAll('span.ocr-word').forEach((el) => el.remove());
  }

  const api = { renderOcrOverlay, clearOcrOverlay };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.BookOcrOverlay = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
