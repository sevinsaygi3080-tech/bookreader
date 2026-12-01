// Yedekleri parola ile şifreleme (PBKDF2-SHA256 + AES-GCM, WebCrypto).
// Renderer ve Node testleri aynı modülü kullanır; bağımlılık eklenmez.
(function (root, factory) {
    const base64 = typeof module !== 'undefined' && module.exports ? require('./base64.js') : root && root.SharedBase64;
    const api = factory(base64);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedBackupCrypto = api;
})(
    typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this,
    function (SharedBase64) {
        const ENCRYPTED_FORMAT = 'bookreader-backup-encrypted';
        const ITERATIONS = 150000;
        const encoder = new TextEncoder();
        const decoder = new TextDecoder();

        function subtleOrThrow() {
            const subtle = globalThis.crypto?.subtle;
            if (!subtle) throw new Error('WebCrypto kullanılamıyor');
            return subtle;
        }

        async function deriveKey(password, salt, subtle) {
            const material = await subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
            return subtle.deriveKey(
                { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
                material,
                { name: 'AES-GCM', length: 256 },
                false,
                ['encrypt', 'decrypt']
            );
        }

        function randomBytes(length) {
            const bytes = new Uint8Array(length);
            globalThis.crypto.getRandomValues(bytes);
            return bytes;
        }

        function pack(salt, iv, ciphertext) {
            const bytes = new Uint8Array(salt.length + iv.length + ciphertext.byteLength);
            bytes.set(salt, 0);
            bytes.set(iv, salt.length);
            bytes.set(new Uint8Array(ciphertext), salt.length + iv.length);
            return bytes;
        }

        async function encryptObject(value, password, subtle = subtleOrThrow()) {
            if (!String(password || '').trim()) throw new Error('Şifreleme için parola gerekli');
            const salt = randomBytes(16);
            const iv = randomBytes(12);
            const key = await deriveKey(String(password), salt, subtle);
            const encrypted = await subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(JSON.stringify(value)));
            return {
                format: ENCRYPTED_FORMAT,
                version: 1,
                exportedAt: new Date().toISOString(),
                crypto: { alg: 'AES-GCM', kdf: 'PBKDF2-SHA256', iterations: ITERATIONS },
                data: SharedBase64.arrayBufferToBase64(pack(salt, iv, encrypted).buffer),
            };
        }

        async function decryptEnvelope(envelope, password, subtle = subtleOrThrow()) {
            if (!envelope || envelope.format !== ENCRYPTED_FORMAT) {
                throw new Error('Bu dosya şifreli bir yedek değil');
            }
            if (!String(password || '').trim()) throw new Error('Şifreli yedek için parola gerekli');
            const bytes = new Uint8Array(SharedBase64.base64ToArrayBuffer(envelope.data));
            const salt = bytes.slice(0, 16);
            const iv = bytes.slice(16, 28);
            const ciphertext = bytes.slice(28);
            const key = await deriveKey(String(password), salt, subtle);
            const plain = await subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
            return JSON.parse(decoder.decode(plain));
        }

        return { ENCRYPTED_FORMAT, ITERATIONS, encryptObject, decryptEnvelope };
    }
);
