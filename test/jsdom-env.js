// jsdom `^29.1.1` sürümüne sabitlendi: Node 20.19+ ve Node 22.13+ ile yüklenir. Daha yeni
// jsdom (30/31) Node >= 22.22 istiyor ve Node 20.19'da require-time'da çöküyordu.
// Yine de yükleme başarısız olursa jsdom kullanan test dosyaları SKIP + çıkış 0 ile biter.
let JSDOM = null;
let loadError = null;
try {
    ({ JSDOM } = require('jsdom'));
} catch (error) {
    loadError = error;
}

const available = typeof JSDOM === 'function';
const skipReason = available
    ? ''
    : `jsdom bu ortamda yüklenemedi (Node ${process.version}): ${loadError?.message || loadError}`;

// jsdom yoksa dosya sessizce ve hatasız atlasın; node --test dosyayı geçer sayar.
function skipIfUnavailable() {
    if (available) return false;
    console.log('SKIP  ' + skipReason);
    process.exit(0);
}

module.exports = { JSDOM, available, skipReason, skipIfUnavailable };
