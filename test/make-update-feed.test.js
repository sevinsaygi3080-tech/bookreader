// make-update-feed.js (Windows/macOS OTA feed üretimi) birim testleri.
// Linux karşılığı (make-ota-feed.js) ota-feed.test.js'te kapsanmıştı; burada
// win/mac'e özel kablolama (outputName, platform/kanal) ve üretilen feed'in
// ota-health-check parseFeed'i ile sözleşme uyumu sınanır. Amaç: win/mac feed
// üretimindeki testsiz boşluğu kapatmak (release.yml latest.yml/latest-mac.yml
// için bunu kullanır).
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { makeUpdateFeed, outputName } = require('./make-update-feed.js');
const { parseFeed } = require('./ota-health-check.js');

function tmpArtifact(name, fill = 7) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'muf-'));
    const file = path.join(dir, name);
    fs.writeFileSync(file, Buffer.alloc(2048, fill));
    return { dir, file };
}

test('outputName: platform × kanal doğru dosya adını verir', () => {
    assert.strictEqual(outputName('win', 'latest'), 'latest.yml');
    assert.strictEqual(outputName('win', 'beta'), 'beta.yml');
    assert.strictEqual(outputName('mac', 'latest'), 'latest-mac.yml');
    assert.strictEqual(outputName('mac', 'beta'), 'beta-mac.yml');
});

test('makeUpdateFeed: win/latest → latest.yml; içerik sürüm+url+sha512+size', () => {
    const { dir, file } = tmpArtifact('ePubViewer-9.9.9-setup.exe');
    const outDir = path.join(dir, 'out');
    const r = makeUpdateFeed({ artifactPath: file, version: '9.9.9', outDir, platform: 'win', channel: 'latest' });
    assert.strictEqual(path.basename(r.ymlPath), 'latest.yml');
    const text = fs.readFileSync(r.ymlPath, 'utf8');
    assert.ok(text.includes('version: 9.9.9'), 'sürüm alanı');
    assert.ok(text.includes('ePubViewer-9.9.9-setup.exe'), 'url/path alanı');
    assert.ok(text.includes('sha512:'), 'sha512 alanı');
    assert.strictEqual(r.size, fs.statSync(file).size, 'size gerçek artefaktla eşleşmeli');
    fs.rmSync(dir, { recursive: true, force: true });
});

test('makeUpdateFeed: mac/beta → beta-mac.yml', () => {
    const { dir, file } = tmpArtifact('ePubViewer-9.9.9-arm64.dmg');
    const outDir = path.join(dir, 'out');
    const r = makeUpdateFeed({ artifactPath: file, version: '9.9.9', outDir, platform: 'mac', channel: 'beta' });
    assert.strictEqual(path.basename(r.ymlPath), 'beta-mac.yml');
    fs.rmSync(dir, { recursive: true, force: true });
});

test('makeUpdateFeed: geçersiz platform/kanal ve eksik artefakt reddedilir', () => {
    const { dir, file } = tmpArtifact('a.exe');
    assert.throws(() => makeUpdateFeed({ artifactPath: file, version: '1.0.0', platform: 'linux' }), /geçersiz platform/);
    assert.throws(() => makeUpdateFeed({ artifactPath: file, version: '1.0.0', channel: 'stable' }), /geçersiz kanal/);
    assert.throws(() => makeUpdateFeed({ artifactPath: path.join(dir, 'yok.exe'), version: '1.0.0' }), /artefakt bulunamadı/);
    fs.rmSync(dir, { recursive: true, force: true });
});

test('makeUpdateFeed: version verilmezse tag\'den çözülebilir', () => {
    const { dir, file } = tmpArtifact('a.exe');
    const r = makeUpdateFeed({ artifactPath: file, tag: 'v9.9.9', outDir: path.join(dir, 'o') });
    assert.strictEqual(r.version, '9.9.9');
    fs.rmSync(dir, { recursive: true, force: true });
});

test('üretilen win/mac feed ota-health-check parseFeed ile çözülür (sözleşme uyumu)', () => {
    const { dir, file } = tmpArtifact('ePubViewer-9.9.9-setup.exe');
    const outDir = path.join(dir, 'out');
    const r = makeUpdateFeed({ artifactPath: file, version: '9.9.9', outDir, platform: 'win' });
    const parsed = parseFeed(fs.readFileSync(r.ymlPath, 'utf8'));
    assert.strictEqual(parsed.version, '9.9.9');
    assert.strictEqual(parsed.url, 'ePubViewer-9.9.9-setup.exe');
    assert.ok(parsed.sha512, 'sha512 çözümlenmeli');
    assert.strictEqual(parsed.size, fs.statSync(file).size, 'size tutarlı olmalı');
    fs.rmSync(dir, { recursive: true, force: true });
});

test('make-update-feed CLI: süreç olarak win/mac feed üretir', () => {
    const { dir, file } = tmpArtifact('ePubViewer-9.9.9-arm64.dmg');
    const outDir = path.join(dir, 'out');
    const script = path.join(__dirname, 'make-update-feed.js');
    const out = execFileSync(process.execPath,
        [script, file, '9.9.9', outDir, '--platform', 'mac', '--channel', 'latest'],
        { encoding: 'utf8' });
    assert.ok(out.includes('update feed'), 'CLI başarı mesajı');
    assert.ok(fs.existsSync(path.join(outDir, 'latest-mac.yml')), 'latest-mac.yml üretildi');
    fs.rmSync(dir, { recursive: true, force: true });
});
