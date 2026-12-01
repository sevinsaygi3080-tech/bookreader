// Büyük dosya tam yedek performansı: base64 kodlama/çözme ve SHA-256 süreleri.
const assert = require('assert');
const test = require('node:test');
const { arrayBufferToBase64, base64ToArrayBuffer } = require('../src/shared/base64.js');

test('büyük dosya (20 MB ve 40 MB) base64 round-trip', async () => {
    for (const size of [20, 40]) {
        const bytes = new Uint8Array(size * 1024 * 1024).map((_, i) => i % 251);
        const started = Date.now();
        const encoded = arrayBufferToBase64(bytes.buffer);
        const decoded = base64ToArrayBuffer(encoded);
        const elapsed = Date.now() - started;
        assert.strictEqual(decoded.byteLength, bytes.byteLength);
        assert.deepStrictEqual(new Uint8Array(decoded), bytes);
        assert.ok(elapsed < 30000, `${size} MB dönüşüm çok yavaş: ${elapsed} ms`);
        console.log(`ok  ${size} MB base64 round-trip: ${elapsed} ms`);
    }
});

test('boyut sınırı büyük dosya yedeğini reddeder', () => {
    const { validateBackupSize, MAX_FULL_BACKUP_BYTES } = require('../src/shared/backup.js');
    assert.throws(() => validateBackupSize(MAX_FULL_BACKUP_BYTES + 1), /çok büyük/);
    assert.strictEqual(validateBackupSize(MAX_FULL_BACKUP_BYTES), true);
});
