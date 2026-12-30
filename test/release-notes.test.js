// release-notes.js saf mantık birim testleri (CHANGELOG ayrıştırma, ağ yok).
const assert = require('assert');
const test = require('node:test');
const { extractSection } = require('../scripts/release-notes.js');

const CHANGELOG = `# Değişiklikler

## 4.1.170 (2026-12-29)

### Düzeltmeler
- Windows OTA düzeltmesi
- base64 performansı

### Diğer
- CI iyileştirmeleri

## 4.1.169 (2026-12-28)

- Eski sürüm değişikliği
`;

test('extractSection: sürüm bölümünü sonraki ## başlığına kadar çıkarır', () => {
    const out = extractSection(CHANGELOG, '4.1.170');
    assert.ok(out.includes('Windows OTA düzeltmesi'));
    assert.ok(out.includes('CI iyileştirmeleri'));
    assert.ok(!out.includes('Eski sürüm'), 'sonraki sürümün içeriği sızmasın');
});

test('extractSection: v öneki ve beta soneki tolere edilir', () => {
    assert.ok(extractSection(CHANGELOG, 'v4.1.170').includes('Windows OTA'));
    const betaCl = '## 4.1.171-beta.1 (2026-12-30)\n\n- beta değişikliği\n\n## 4.1.170 (2026-12-29)\n\n- eski\n';
    assert.ok(extractSection(betaCl, '4.1.171-beta.1').includes('beta değişikliği'));
    assert.ok(!extractSection(betaCl, '4.1.171-beta.1').includes('eski'));
});

test('extractSection: olmayan sürüm null döner', () => {
    assert.strictEqual(extractSection(CHANGELOG, '9.9.9'), null);
});

test('extractSection: kısmi sürüm yanlış eşleşmez (4.1.17 ≠ 4.1.170)', () => {
    assert.strictEqual(extractSection(CHANGELOG, '4.1.17'), null);
    assert.strictEqual(extractSection(CHANGELOG, '4.1.1701'), null);
});

test('extractSection: boş/girdisiz sürüm null', () => {
    assert.strictEqual(extractSection(CHANGELOG, ''), null);
    assert.strictEqual(extractSection(CHANGELOG, null), null);
});
