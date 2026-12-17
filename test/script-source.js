// script.js + pdf-viewer.js kaynaklarından tek bir metot gövdesini çıkarır.
// Testler sınıfın #-özel metotlarını doğrudan çağıramadığı için gövde kaynaktan alınır ve
// sınıf dışında koşturulur. Kopyayı tek yerde tutmak, testlerin sessizce ayrışmasını önler.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'script.js'), 'utf8')
    + '\n' + fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'pdf-viewer.js'), 'utf8')
    + '\n' + fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8')
    + '\n' + fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'bootstrap.js'), 'utf8')
    + '\n' + fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'epub-notes.js'), 'utf8')
    + '\n' + fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'info-controller.js'), 'utf8')
    + '\n' + fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'bookmark-controller.js'), 'utf8');

// Gövde, parametre listesinin kapanışından sonraki ") {" ile başlar; böylece varsayılan
// parametre nesnesi «{ refresh = true }» gövde sanılmaz. `#özel` adlar `_özel` olur.
function methodSource(name) {
    // async metotlar da çıkarılabilir: imza "async ad(" ile başlar.
    let start = SCRIPT.indexOf(`    ${name}(`);
    if (start < 0) start = SCRIPT.indexOf(`    async ${name}(`);
    assert.ok(start > 0, `${name} bulunamadı`);
    const bodyStart = SCRIPT.indexOf(') {', start) + 2;
    let depth = 0;
    let i = bodyStart;
    for (; i < SCRIPT.length; i++) {
        if (SCRIPT[i] === '{') depth++;
        else if (SCRIPT[i] === '}') {
            depth--;
            if (depth === 0) break;
        }
    }
    return SCRIPT.slice(start, i + 1)
        .replace(/#(\w)/g, '_$1')
        .replace(/^\s*(async\s+)?_?(\w+)\(/, (_m, async, fn) => `${async ? 'async ' : ''}function ${fn}(`);
}

module.exports = { SCRIPT, methodSource };
