// SharedOcrPageState: OCR sayfa durumu kararları (saf birim testleri).
const assert = require('assert');
const test = require('node:test');
const S = require('../src/shared/ocr-page-state.js');

test('ocr-page-state: planAutoOcr[tümü] dalları ve öncelikleri', () => {
    assert.strictEqual(S.planAutoOcr({ hasManager: true, hasBookId: true, isScanned: true, alreadyTriggered: false }), 'run');
    assert.strictEqual(S.planAutoOcr({ hasManager: false, hasBookId: true, isScanned: true }), 'skip-unavailable');
    assert.strictEqual(S.planAutoOcr({ hasManager: true, hasBookId: false, isScanned: true }), 'skip-unavailable');
    assert.strictEqual(S.planAutoOcr({ hasManager: false, hasBookId: false, isScanned: false, alreadyTriggered: true }), 'skip-unavailable', 'yönetici kontrolü önce gelir');
    assert.strictEqual(S.planAutoOcr({ hasManager: true, hasBookId: true, isScanned: false, alreadyTriggered: false }), 'skip-not-scanned');
    assert.strictEqual(S.planAutoOcr({ hasManager: true, hasBookId: true, isScanned: false, alreadyTriggered: true }), 'skip-not-scanned', 'tarama kontrolü tetikten önce gelir');
    assert.strictEqual(S.planAutoOcr({ hasManager: true, hasBookId: true, isScanned: true, alreadyTriggered: true }), 'skip-already-triggered');
    assert.strictEqual(S.planAutoOcr({}), 'skip-unavailable');
    assert.strictEqual(S.planAutoOcr(), 'skip-unavailable');
});

test('ocr-page-state: planCachedOverlay kapısı', () => {
    assert.strictEqual(S.planCachedOverlay({ scanned: true, hasManager: true, hasBookId: true }), 'apply');
    assert.strictEqual(S.planCachedOverlay({ scanned: false, hasManager: true, hasBookId: true }), 'skip-not-scanned');
    assert.strictEqual(S.planCachedOverlay({ scanned: true, hasManager: false, hasBookId: true }), 'skip-unavailable');
    assert.strictEqual(S.planCachedOverlay({ scanned: true, hasManager: true, hasBookId: false }), 'skip-unavailable');
    assert.strictEqual(S.planCachedOverlay({}), 'skip-not-scanned');
});

test('ocr-page-state: hasOcrWords yalnızca dolu kelime dizisinde true', () => {
    assert.strictEqual(S.hasOcrWords({ words: [{ text: 'a' }] }), true);
    assert.strictEqual(S.hasOcrWords({ words: [] }), false);
    assert.strictEqual(S.hasOcrWords({ words: 'metin' }), false);
    assert.strictEqual(S.hasOcrWords({}), false);
    assert.strictEqual(S.hasOcrWords(null), false);
    assert.strictEqual(S.hasOcrWords(undefined), false);
});
