const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const { resolveDestPage, flattenOutline } = require('../src/shared/pdf-destination.js');

const ROOT = path.join(__dirname, '..');
const SCRIPT = ''; // eski script.js kaldırıldı; kaynak diğer dosyalarda
const PDFVIEWER = fs.readFileSync(path.join(ROOT, 'src/renderer/pdf-viewer.js'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'src/renderer/app.js'), 'utf8');
const READER = fs.readFileSync(path.join(ROOT, 'src/renderer/reader-status-controller.js'), 'utf8');
const INDEX = fs.readFileSync(path.join(ROOT, 'src/renderer/index.html'), 'utf8');

function fakePdf(overrides = {}) {
    const pages = new Map([
        ['5,0', 4],
        ['9,0', 8],
    ]);
    return {
        numPages: 10,
        async getPageIndex(ref) {
            const key = `${ref?.num},${ref?.gen}`;
            if (!pages.has(key)) throw new Error(`bilinmeyen ref: ${key}`);
            return pages.get(key);
        },
        async getDestination(name) {
            return name === 'bolum1' ? [{ num: 5, gen: 0 }, { name: 'XYZ' }] : null;
        },
        ...overrides,
    };
}

test('açık hedef dizisi ve doğrudan referans sayfaya çözülür', async () => {
    const pdf = fakePdf();
    assert.strictEqual(await resolveDestPage(pdf, [{ num: 5, gen: 0 }, { name: 'XYZ' }]), 5);
    assert.strictEqual(await resolveDestPage(pdf, { num: 9, gen: 0 }), 9);
});

test('adlandırılmış hedef getDestination ile çözülür', async () => {
    assert.strictEqual(await resolveDestPage(fakePdf(), 'bolum1'), 5);
    assert.strictEqual(await resolveDestPage(fakePdf(), 'yok-hedef'), null);
    assert.strictEqual(await resolveDestPage(fakePdf({ getDestination: undefined }), 'bolum1'), null);
});

test('tam sayı sayfa numarası 0 tabanlıdır ve aralık denetlenir', async () => {
    const pdf = fakePdf();
    assert.strictEqual(await resolveDestPage(pdf, [2, { name: 'Fit' }]), 3);
    assert.strictEqual(await resolveDestPage(pdf, [10, { name: 'Fit' }]), null); // 11. sayfa yok
    assert.strictEqual(await resolveDestPage(pdf, [-1]), null);
    assert.strictEqual(await resolveDestPage(pdf, [1.5]), null);
});

test('çözülemeyen hedefler reddetmeden null döner', async () => {
    const pdf = fakePdf();
    assert.strictEqual(await resolveDestPage(pdf, [{ num: 99, gen: 0 }]), null); // getPageIndex fırlatır
    assert.strictEqual(await resolveDestPage(pdf, []), null);
    assert.strictEqual(await resolveDestPage(pdf, null), null);
    assert.strictEqual(await resolveDestPage(null, 'bolum1'), null);
});

test('pdf-viewer.js ve index.html modülü doğru sırada bağlar', () => {
    assert.ok(READER.includes('SharedPdfDestination?.resolveDestPage'), 'reader-status-controller çözücüye delege etmiyor');
    const destIdx = INDEX.indexOf('shared/pdf-destination.js');
    const viewerIdx = INDEX.indexOf('src="pdf-viewer.js"');
    assert.ok(destIdx > 0 && viewerIdx > destIdx, 'pdf-destination pdf-viewer.js öncesi yüklenmiyor');
});

test('flattenOutline: derinlik önceliğiyle düzleştirir, girdiyi değiştirmez', () => {
    const dest = [{ num: 1, gen: 0 }];
    const outline = [
        { title: 'Bir', dest, items: [
            { title: 'Bir.1', dest: 'adli' },
            { title: 'Bir.2', items: [{ title: 'Bir.2.a' }] },
        ] },
        { title: 'İki' },
        null,
        'bozuk',
    ];
    const flat = flattenOutline(outline);
    assert.deepStrictEqual(flat.map((f) => [f.title, f.depth]), [
        ['Bir', 0], ['Bir.1', 1], ['Bir.2', 1], ['Bir.2.a', 2], ['İki', 0],
    ]);
    assert.strictEqual(flat[0].dest, dest);
    assert.strictEqual(flat[1].dest, 'adli');
    assert.ok(!('page' in outline[0]) && !('depth' in outline[0]), 'özgün girdi değişti');
    assert.deepStrictEqual(flattenOutline(null), []);
    assert.deepStrictEqual(flattenOutline('yok'), []);
    assert.ok(READER.includes('flattenOutline'), 'script.js düzleştirmeyi kullanmıyor');
});
