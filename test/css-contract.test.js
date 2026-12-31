// CSS sözleşmesi: "taze gözle inceleme"de iki kez ısırılan tuzakları sabitler.
// (1) `.app button` sıfırlaması daha özgül olduğu için `.library-add-btn` padding'i
//     yutuldu; (2) `.danger` rengini !important'sız açmak kontrast ihlali verdi.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const CSS = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'style.css'), 'utf8');

const ruleBody = (selector) => {
    const m = CSS.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([\\s\\S]*?)\\}`));
    return m ? m[1] : null;
};

test('.app button sıfırlaması korunuyor', () => {
    const body = ruleBody('.app button');
    assert.ok(body, '.app button kuralı yok');
    assert.match(body, /padding:\s*0\s*;/);
    assert.match(body, /line-height:\s*1\s*;/);
});

test('kitaplık düğmeleri sıfırlamayı özgüllükle geçersiz kılıyor', () => {
    // Regex'ler değerden hemen sonra ';' bekler: padding/line-height'e !important
    // eklenirse bu iddia düşer. background/color'daki !important bilinçli (kontrast).
    const body = ruleBody('.app .library-add-btn');
    assert.ok(body, '.app .library-add-btn kuralı yok — padding yine yutulur');
    assert.match(body, /padding:\s*10px 20px\s*;/);
    assert.match(body, /line-height:\s*1\.35\s*;/);
});

test('panel/düğme [hidden] kuralları CSS display kuralını eziyor', () => {
    // Bunlar olmadan hidden özelliğine rağmen boş şeritler/apanelar görünür kalıyor.
    for (const selector of [
        '.book-edit-panel[hidden]',
        '.library-tools-menu[hidden]',
        '.library-primary-actions[hidden]',
        '.library-selection-actions[hidden]',
        '.library-global-search[hidden]',
    ]) {
        assert.ok(CSS.includes(selector), `${selector} kuralı yok`);
    }
});

test('kitap kartı köşe öğeleri üst üste binmiyor', () => {
    // Kart kapağında dört ayrı köşe: seçim (sol-üst), düzenleme (sağ-üst),
    // silme (sol-alt), belge türü etiketi (sağ-alt).
    const corners = {
        '.book-select': ['top', 'left'],
        '.book-edit': ['top', 'right'],
        '.book-delete': ['bottom', 'left'],
        '.book-format-badge': ['bottom', 'right'],
    };
    const seen = new Set();
    for (const [selector, keys] of Object.entries(corners)) {
        const body = ruleBody(selector) || ruleBody(selector + ',\n.book-restore');
        assert.ok(body, `${selector} kuralı yok`);
        for (const key of keys) assert.match(body, new RegExp(`${key}:\\s*8px\\s*;`), `${selector} ${key} konumu`);
        const corner = keys.join('-');
        assert.ok(!seen.has(corner), `${corner} köşesi iki öğe tarafından paylaşılıyor`);
        seen.add(corner);
    }
});

test('!important envanteri büyümüyor (ratchet)', () => {
    // Mevcut kullanımlar gerekçeli (gizleme, vurgu renkleri, odak modu).
    // Yeni bir !important eklenirse gerekçesini yazıp MAX'i bilinçli güncelle.
    const MAX = 52;
    const count = (CSS.match(/!important/g) || []).length;
    assert.ok(count <= MAX, `!important sayısı ${count} (max ${MAX})`);
});

test('PDF link katmanı yerleşim kuralları sabit (pdf_viewer.css portu)', () => {
    // pdf.js AnnotationLayer konteynerlerine satır içi % boyut yazar; position
    // tabanı + link anchor boyutlandırması UYGULAMA css'inden gelir (pdf_viewer.css
    // yüklenmez). Kurallar düşerse link katmanı yeniden ölür (inline 0×0 anchor —
    // smoke12'de kanıtlandı). Kilit: position:absolute + %100 anchor.
    const section = ruleBody('.annotationLayer section');
    assert.ok(section, '.annotationLayer section kuralı yok');
    assert.match(section, /position:\s*absolute\s*;/);
    const link = ruleBody('.annotationLayer :is(.linkAnnotation, .buttonWidgetAnnotation.pushButton) > a');
    assert.ok(link, 'linkAnnotation > a kuralı yok');
    assert.match(link, /position:\s*absolute\s*;/);
    assert.match(link, /width:\s*100%\s*;/);
    assert.match(link, /height:\s*100%\s*;/);
});
