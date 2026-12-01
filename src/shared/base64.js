// Base64 -> ArrayBuffer (IPC ile gelen dosya verisi için).
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.SharedBase64 = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
    function base64ToArrayBuffer(base64) {
        const binary = atob(String(base64 || ''));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return bytes.buffer;
    }
    function arrayBufferToBase64(buffer) {
        const bytes = new Uint8Array(buffer || []);
        let binary = '';
        const chunkSize = 0x8000;
        for (let i = 0; i < bytes.length; i += chunkSize) {
            binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
        }
        if (typeof btoa === 'function') return btoa(binary);
        return Buffer.from(bytes).toString('base64');
    }

    return { base64ToArrayBuffer, arrayBufferToBase64 };
});
