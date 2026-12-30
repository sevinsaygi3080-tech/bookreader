// Main süreç çökme günlüğü — saf mantık (yerel, gönderimsiz; PRIVACY.md uyumlu).
// main.js process.on('uncaughtException'/'unhandledRejection') ile çağırır; testler
// doğrudan içe aktarır (Electron gerekmez). SharedDiagnostics yalnızca renderer'ı
// kapsar; bu modül main süreç çökmelerini aynı "Tanılama Raporu" akışına hazır,
// sınırlı ve PII-dikkatli biçimde yerel dosyaya yazar.
// Gizlilik: yalnızca zaman/tip/mesaj + kırpılmış stack; kitap içeriği/arama metni yok.
'use strict';
const fs = require('fs');
const path = require('path');

const MAX_ENTRIES = 50;    // dosyada tutulacak son kayıt sayısı
const MAX_MESSAGE = 300;   // tek mesaj karakter sınırı
const MAX_STACK = 1500;    // tek stack karakter sınırı

function errorsFile(dir) {
    return path.join(dir, 'main-errors.log');
}

// Son kayıtları okur; dosya yok/bozuksa boş dizi. Asla fırlatmaz.
function readErrors(dir) {
    try {
        return fs.readFileSync(errorsFile(dir), 'utf8').split('\n').filter(Boolean)
            .slice(-MAX_ENTRIES)
            .map((line) => { try { return JSON.parse(line); } catch { return null; } })
            .filter(Boolean);
    } catch { return []; }
}

// Bir çökme kaydı ekler (JSONL), son MAX_ENTRIES'e budar. Asla fırlatmaz.
function recordError(dir, type, err) {
    try {
        const file = errorsFile(dir);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const e = err instanceof Error ? err : new Error(String(err));
        const entry = {
            time: new Date().toISOString(),
            type: String(type || 'error'),
            message: String(e.message ?? err).slice(0, MAX_MESSAGE),
            stack: String(e.stack || '').slice(0, MAX_STACK),
        };
        let lines = [];
        try { lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean); } catch { /* ilk kayıt */ }
        lines.push(JSON.stringify(entry));
        fs.writeFileSync(file, lines.slice(-MAX_ENTRIES).join('\n') + '\n');
        return entry;
    } catch { return null; }
}

module.exports = { readErrors, recordError, errorsFile, MAX_ENTRIES, MAX_MESSAGE, MAX_STACK };
