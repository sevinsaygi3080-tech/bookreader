// base64: güvenli base64 encode/decode (saf mantık, DOM yok).
const assert = require('assert');
const test = require('node:test');
const B = require('../src/shared/base64.js');

test('base64: arrayBufferToBase64 ve base64ToArrayBuffer çifti', () => {
    const buf = new Uint8Array([72, 101, 108, 108, 111]).buffer; // "Hello"
    const encoded = B.arrayBufferToBase64(buf);
    assert.ok(encoded.length > 0);
    const decoded = B.base64ToArrayBuffer(encoded);
    const bytes = new Uint8Array(decoded);
    assert.strictEqual(bytes.length, 5);
    assert.strictEqual(bytes[0], 72);
    assert.strictEqual(bytes[4], 111);
});

test('base64: boş input', () => {
    const enc = B.arrayBufferToBase64(new Uint8Array(0).buffer);
    assert.strictEqual(enc, '');
    const dec = B.base64ToArrayBuffer('');
    assert.strictEqual(new Uint8Array(dec).length, 0);
});

test('base64: tek bayt', () => {
    const buf = new Uint8Array([65]).buffer; // "A"
    const encoded = B.arrayBufferToBase64(buf);
    const decoded = B.base64ToArrayBuffer(encoded);
    assert.strictEqual(new Uint8Array(decoded)[0], 65);
});
