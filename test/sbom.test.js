// SBOM birleştirme testleri: scripts/sbom.js deterministik, sürüm-tutarlı ve
// drift-korumalı olmalı. Gerçek versions.json + package.json + lock kullanılır
// (envanter kayması yakalanır); npm BOM girdisi fixture'dır (ağ gerekmez).
const assert = require('assert');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { buildSbom, vendoredComponents, electronComponent, assertCycloneDx } = require('../scripts/sbom.js');

const ROOT = path.join(__dirname, '..');
const VERSIONS = JSON.parse(fs.readFileSync(path.join(ROOT, 'libs', 'versions.json'), 'utf8'));
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const LOCK = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));

// Gerçekçi ama minimal npm BOM fixture'ı (cyclonedx-npm çıktısının şekli).
function npmFixture() {
    return {
        bomFormat: 'CycloneDX',
        specVersion: '1.5',
        serialNumber: 'urn:uuid:test-1234',
        version: 1,
        metadata: {
            component: { type: 'application', name: PKG.name, version: PKG.version, 'bom-ref': `${PKG.name}@${PKG.version}` },
            tools: [{ vendor: 'CycloneDX', name: '@cyclonedx/cyclonedx-npm', version: '7.0.1' }],
        },
        components: [
            { type: 'library', name: 'js-yaml', version: '4.3.3', purl: 'pkg:npm/js-yaml@4.3.3', 'bom-ref': 'js-yaml@4.3.3' },
            { type: 'library', name: 'electron-updater', version: '6.3.9', purl: 'pkg:npm/electron-updater@6.3.9', 'bom-ref': 'electron-updater@6.3.9' },
            { type: 'library', name: 'mammoth', version: '1.6.0', purl: 'pkg:npm/mammoth@1.6.0', 'bom-ref': 'mammoth@1.6.0' },
        ],
    };
}

test('buildSbom: vendored + electron birleşimi, deterministik dizilim', () => {
    const bom = buildSbom(npmFixture(), VERSIONS, PKG, LOCK);
    assert.strictEqual(bom.bomFormat, 'CycloneDX');
    assert.strictEqual(bom.specVersion, '1.5');
    assert.strictEqual(bom.serialNumber, 'urn:uuid:test-1234', 'npm BOM seri no korunmalı');

    // Bileşen sayısı: npm fixture (3) + vendored (versions.json) + electron (1)
    const expected = 3 + VERSIONS.libraries.length + 1;
    assert.strictEqual(bom.components.length, expected);

    // Determinizm: iki koşu birebir aynı
    assert.deepStrictEqual(buildSbom(npmFixture(), VERSIONS, PKG, LOCK), bom);

    // Dizilim (name, version, bom-ref) DEMETİ sıralı — bileşik dize sırası
    // değil: 'electron|…' ile 'electron-updater|…' karşılaştırılmasında '|'
    // (0x7C) > '-' (0x2D) olduğundan dize sırası demet sırasından sapar.
    const tuples = bom.components.map((c) => [String(c.name), String(c.version), String(c['bom-ref'])]);
    const cmp3 = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
    const sorted = [...tuples].sort((a, b) => cmp3(a[0], b[0]) || cmp3(a[1], b[1]) || cmp3(a[2], b[2]));
    assert.deepStrictEqual(sorted, tuples, 'bileşenler (name, version, bom-ref) demeti sıralı olmalı');
});

test('buildSbom: her vendored kütüphane doğru sürüm + purl ile mevcut', () => {
    const bom = buildSbom(npmFixture(), VERSIONS, PKG, LOCK);
    for (const lib of VERSIONS.libraries) {
        const comp = bom.components.find((c) => c['bom-ref'] === `vendored-${lib.package}`);
        assert.ok(comp, `vendored bileşen yok: ${lib.package}`);
        assert.strictEqual(comp.version, lib.version, `${lib.package} sürümü versions.json ile tutarlı olmalı`);
        assert.strictEqual(comp.purl, `pkg:npm/${lib.package}@${lib.version}`);
        assert.ok(comp.description.includes('Vendored:'), `${lib.package} açıklaması dosya izi içermeli`);
    }
});

test('buildSbom: Electron çalışma zamanı lock\'tan çözümlenmiş sürümle eklenir', () => {
    const bom = buildSbom(npmFixture(), VERSIONS, PKG, LOCK);
    const electron = bom.components.find((c) => c['bom-ref'] === 'electron-runtime');
    assert.ok(electron, 'electron-runtime bileşeni yok');
    const locked = LOCK.packages['node_modules/electron']?.version;
    if (locked) {
        assert.strictEqual(electron.version, locked, 'sürüm lock ile birebir olmalı');
    } else {
        assert.ok(electron.version, 'lock yoksa devDeps\'ten sürüm çözülmeli');
    }
    assert.ok(!electron.version.startsWith('^'), 'caret\'li aralık asla sürüm olamaz');
    assert.strictEqual(electron.purl, `pkg:npm/electron@${electron.version}`);
});

test('buildSbom: metadata.tools birleştirme aracıyla zenginleşir, component korunur', () => {
    const bom = buildSbom(npmFixture(), VERSIONS, PKG, LOCK);
    assert.ok(bom.metadata.tools.some((t) => t.name === 'scripts/sbom.js'));
    assert.ok(bom.metadata.tools.some((t) => t.name === '@cyclonedx/cyclonedx-npm'));
    assert.strictEqual(bom.metadata.component.name, PKG.name);
});

test('assertCycloneDx: yanlış format temiz hata verir', () => {
    assert.throws(() => assertCycloneDx({ foo: 1 }, 'x'), /CycloneDX BOM değil/);
    assert.throws(() => assertCycloneDx({ bomFormat: 'CycloneDX' }, 'x'), /components dizisi yok/);
    assert.throws(() => assertCycloneDx(null, 'x'), /CycloneDX BOM değil/);
});

test('vendoredComponents: versions.json boşsa güvenli', () => {
    assert.deepStrictEqual(vendoredComponents({}), []);
    assert.deepStrictEqual(vendoredComponents({ libraries: [] }), []);
});

test('SBOM otomasyon deseni: ortak action + release.yml entegrasyonu + pin', () => {
    // Tek uygulama: .github/actions/generate-sbom (release.yml otomatik yol +
    // sbom.yml manual yolu bunu kullanır). Pin action'da yaşar.
    const action = fs.readFileSync(path.join(ROOT, '.github', 'actions', 'generate-sbom', 'action.yml'), 'utf8');
    assert.ok(action.includes('@cyclonedx/cyclonedx-npm@7.0.1'), 'cyclonedx-npm sürümü pinlenmeli (ADR 0004 ruhu)');
    assert.ok(action.includes('--package-lock-only') && action.includes('--omit dev'), 'üretim ağacı üretilmeli');
    assert.ok(action.includes('scripts/sbom.js'), 'birleştirme betiği çağrılmalı');
    assert.ok(action.includes('versions.json'), 'envanter tutarlılığı doğrulanmalı (SBOM envanterden sapamaz)');

    // Otomatik yol: release.yml action'ı kullanır + SBOM asset listesindedir.
    // Neden ayrı release/published tetikleyicisi DEĞİL: release GITHUB_TOKEN
    // ile yayınlanır; token'ın ürettiği olaylar başka workflow'ları tetiklemez
    // (v4.1.173 kanıtı: tetikleyici tanımlıydı, sıfır koşu; asset elle eklendi).
    const rel = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
    assert.ok(rel.includes('.github/actions/generate-sbom'), 'release.yml SBOM action\'ını kullanmalı');
    assert.ok(rel.includes('bookreader-sbom-*.json'), 'SBOM release asset listesine eklenmeli');

    // Manual yol: sbom.yml dispatch-only + aynı action + release tetikleyicisi YOK.
    const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'sbom.yml'), 'utf8');
    assert.ok(wf.includes('workflow_dispatch'), 'elle yeniden üretim yolu');
    assert.ok(!/^\s*release:/m.test(wf), 'release tetikleyicisi geri gelmemeli (GITHUB_TOKEN kuralı — ölü konfigürasyon)');
    assert.ok(wf.includes('.github/actions/generate-sbom'), 'sbom.yml ortak action\'ı kullanmalı');
});