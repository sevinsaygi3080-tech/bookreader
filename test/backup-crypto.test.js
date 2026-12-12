const assert = require('assert');
const test = require('node:test');
const { ENCRYPTED_FORMAT, encryptObject, decryptEnvelope } = require('../src/shared/backup-crypto.js');

test('şifreli yedek doğru parolayla açılır ve metin sızdırmaz', async () => {
    const backup = { format: 'bookreader-backup', version: 1, books: [{ id: 'b1', title: 'Kitap' }] };
    const envelope = await encryptObject(backup, 'gizli-parola');
    assert.strictEqual(envelope.format, ENCRYPTED_FORMAT);
    assert.strictEqual(envelope.crypto.alg, 'AES-GCM');
    assert.strictEqual(envelope.crypto.kdf, 'PBKDF2-SHA256');
    assert.ok(!JSON.stringify(envelope).includes('Kitap'), 'yedek düz metin içeriyor');
    const plain = await decryptEnvelope(envelope, 'gizli-parola');
    assert.deepStrictEqual(plain.books, backup.books);
});

test('yanlış parola ve değiştirilmiş veri reddedilir', async () => {
    const envelope = await encryptObject({ books: [] }, 'dogru');
    await assert.rejects(() => decryptEnvelope(envelope, 'yanlis'));
    const tampered = { ...envelope, data: `${envelope.data.slice(0, -6)}AAAAAA` };
    await assert.rejects(() => decryptEnvelope(tampered, 'dogru'));
});

test('yanlış biçimdeki zarf şifreli yedek değil diye reddedilir', async () => {
    await assert.rejects(
        () => decryptEnvelope({ format: 'bookreader-backup', data: '' }, 'parola'),
        /şifreli bir yedek değil/
    );
    await assert.rejects(() => decryptEnvelope(null, 'parola'), /şifreli bir yedek değil/);
});

test('boş parola ile şifreleme ve parolasız açma reddedilir', async () => {
    await assert.rejects(() => encryptObject({}, '   '));
    const envelope = await encryptObject({}, 'parola');
    await assert.rejects(() => decryptEnvelope(envelope, ''));
});
