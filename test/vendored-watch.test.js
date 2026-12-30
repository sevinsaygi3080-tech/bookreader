// vendored-watch denetimleri: envanter tutarlılığı (versions.json ↔ dosyalar ↔
// LIBS_VERSIONS.md), durum mantığı ve fetch stub'lı main() (ağ yok, deterministik).
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const W = require('../scripts/vendored-watch.js');

const ROOT = path.join(__dirname, '..');

test('versions.json: geçerli ve tüm vendored dosyalar diskte', () => {
    const m = W.readManifest();
    assert.ok(m.libraries.length >= 6, 'en az 6 kütüphane envanterde olmalı');
    for (const lib of m.libraries) {
        assert.ok(lib.package && lib.version, `${lib.label}: package/version zorunlu`);
        assert.ok(Array.isArray(lib.files) && lib.files.length, `${lib.label}: files zorunlu`);
        for (const f of lib.files) {
            assert.ok(fs.existsSync(path.join(ROOT, f)), `${f} diskte yok`);
        }
    }
});

test('versions.json ↔ docs/LIBS_VERSIONS.md sürüm tutarlılığı', () => {
    const m = W.readManifest();
    const docs = fs.readFileSync(path.join(ROOT, 'docs', 'LIBS_VERSIONS.md'), 'utf8');
    for (const lib of m.libraries) {
        assert.ok(docs.includes(lib.version), `LIBS_VERSIONS.md içinde ${lib.label} ${lib.version} geçmiyor`);
    }
});

test('semverCompare sayısal karşılaştırır (sözdizimsel değil)', () => {
    assert.strictEqual(W.semverCompare('1.0.0', '1.0.1'), -1);
    assert.strictEqual(W.semverCompare('2.0.0', '10.0.0'), -1);
    assert.strictEqual(W.semverCompare('1.2.3', '1.2.3'), 0);
    assert.strictEqual(W.semverCompare('0.3', '0.3.93'), -1);
    assert.strictEqual(W.semverCompare('2.0.0', '1.9.9'), 1);
});

test('statusFor: açık > güncel/gerilik; acceptBehind bilinen geriliği sakinleştirir', () => {
    assert.strictEqual(W.statusFor({ version: '1.0.0', latest: '1.0.0', vulns: [] }).state, 'current');
    assert.strictEqual(W.statusFor({ version: '1.0.0', latest: '1.0.1', vulns: [] }).state, 'behind');
    assert.strictEqual(W.statusFor({ version: '1.0.0', latest: '2.0.0', vulns: [] }).state, 'major-behind');
    assert.strictEqual(W.statusFor({ version: '1.0.0', latest: '1.0.1', vulns: [{ id: 'GHSA-x' }] }).state, 'vulnerable');
    // "Güncel" olsa bile açık varsa risk kazanır.
    assert.strictEqual(W.statusFor({ version: '1.0.0', latest: '1.0.0', vulns: [{ id: 'GHSA-x' }] }).state, 'vulnerable');
    assert.strictEqual(W.statusFor({ version: '1.0.0', latest: '2.0.0', vulns: [], acceptBehind: true }).state, 'accepted');
    // Açık varken acceptBehind sakinleştirmez.
    assert.strictEqual(W.statusFor({ version: '1.0.0', latest: '2.0.0', vulns: [{ id: 'x' }], acceptBehind: true }).state, 'vulnerable');
});

test('parseOsvResponse: vulns/boş/ null yanıtı normalize eder', () => {
    assert.deepStrictEqual(
        W.parseOsvResponse({ vulns: [{ id: 'GHSA-1', summary: 'satır1\nsatır2' }] }),
        [{ id: 'GHSA-1', summary: 'satır1' }],
    );
    assert.deepStrictEqual(W.parseOsvResponse({}), []);
    assert.deepStrictEqual(W.parseOsvResponse(null), []);
});

test("main(): fetch stub'lı — açık varsa exit 1, temizse exit 0, ağ yok", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vw-'));
    const mf = path.join(tmp, 'versions.json');
    fs.writeFileSync(mf, JSON.stringify({
        libraries: [
            { package: 'aaa', version: '1.0.0', label: 'A', files: [] },
            { package: 'bbb', version: '1.0.0', label: 'B', files: [] },
        ],
    }));
    const npmOk = async (url) => ({ ok: true, json: async () => ({ version: '1.0.0' }) });
    const osvClean = async () => ({ ok: true, json: async () => ({}) });
    const osvHit = async () => ({ ok: true, json: async () => ({ vulns: [{ id: 'GHSA-test', summary: 'test açığı' }] }) });
    const route = (osvImpl) => async (url, init) => (
        String(url).startsWith('https://api.osv.dev') ? osvImpl() : npmOk(url)
    );
    const logs = [];
    const origLog = console.log;
    const origErr = console.error;
    console.log = (...a) => logs.push(a.join(' '));
    console.error = (...a) => logs.push(a.join(' '));
    try {
        const riskCode = await W.main({ manifestFile: mf, fetchImpl: route(osvHit) });
        assert.strictEqual(riskCode, 1, 'bilinen açık → exit 1');
        assert.ok(logs.some((l) => l.includes('GHSA-test')), 'rapor açık kimliğini içermeli');
        logs.length = 0;
        const cleanCode = await W.main({ manifestFile: mf, fetchImpl: route(osvClean) });
        assert.strictEqual(cleanCode, 0, 'temiz + güncel → exit 0');
    } finally {
        console.log = origLog;
        console.error = origErr;
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});

test('vendored-watch workflow: aylık cron + betik referansı', () => {
    const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'vendored-watch.yml'), 'utf8');
    assert.ok(wf.includes('scripts/vendored-watch.js'), 'workflow betiği referans almalı');
    assert.match(wf, /cron:/, 'zamanlanmış tetikleyici gerekli');
    assert.ok(wf.includes('workflow_dispatch'), 'elle tetikleme gerekli');
});