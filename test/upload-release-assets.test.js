// upload-release-assets.js saf yardımcıları: argüman ayrıştırma ve asset kararı.
// Ağ çağrıları yapılmaz; her test geçici dosya ile çalışır.
const assert = require('assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { parseArgs, planAssetAction } = require('../scripts/upload-release-assets.js');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'upload-assets-'));
const small = path.join(tmp, 'SHA512SUMS');
const big = path.join(tmp, 'ePubViewer-4.1.156.AppImage');
fs.writeFileSync(small, 'abc');
fs.writeFileSync(big, Buffer.alloc(4096, 0x41));

test('parseArgs: tag + dosyaları alır, küçük dosyaları öne sıralar', () => {
    const opts = parseArgs(['v4.1.156', big, small]);
    assert.equal(opts.tag, 'v4.1.156');
    assert.deepEqual(opts.files, [small, big]);
    assert.equal(opts.attempts, 5);
    assert.equal(opts.replace, false);
});

test('parseArgs: seçenekleri doğru ayrıştırır', () => {
    const opts = parseArgs([
        'v4.1.156', big, '--replace', '--attempts', '3',
        '--timeout-ms', '60000', '--repo', 'sahip/depo',
    ]);
    assert.equal(opts.replace, true);
    assert.equal(opts.attempts, 3);
    assert.equal(opts.timeoutMs, 60000);
    assert.equal(opts.repo, 'sahip/depo');
});

test('parseArgs: eksik argüman veya geçersiz seçenek hata fırlatır', () => {
    assert.throws(() => parseArgs([]), /kullanım/);
    assert.throws(() => parseArgs(['v1']), /kullanım/);
    assert.throws(() => parseArgs(['v1', small, '--bilinmeyen']), /tanınmayan/);
    assert.throws(() => parseArgs(['v1', small, '--attempts', '0']), /pozitif/);
    assert.throws(() => parseArgs(['v1', small, '--timeout-ms', '10']), /≥1000/);
    assert.throws(() => parseArgs(['v1', small, '--repo', 'kotu']), /sahip\/depo/);
});

test('planAssetAction: yoksa yüklenir', () => {
    const p = planAssetAction(small, []);
    assert.equal(p.action, 'upload');
    assert.equal(p.name, 'SHA512SUMS');
    assert.equal(p.size, 3);
});

test('planAssetAction: tamamlanmış ve boyutu uyuşan asset atlanır', () => {
    const assets = [{ name: 'SHA512SUMS', state: 'uploaded', size: 3, id: 1 }];
    assert.equal(planAssetAction(small, assets).action, 'skip');
});

test('planAssetAction: starter (yarım kalmış) asset değiştirilir', () => {
    const assets = [{ name: 'SHA512SUMS', state: 'starter', size: 3, id: 7 }];
    const p = planAssetAction(small, assets);
    assert.equal(p.action, 'replace');
    assert.equal(p.existing.id, 7);
});

test('planAssetAction: boyutu uyuşmayan uploaded asset değiştirilir', () => {
    const assets = [{ name: 'SHA512SUMS', state: 'uploaded', size: 999, id: 9 }];
    assert.equal(planAssetAction(small, assets).action, 'replace');
});

test('planAssetAction: --replace ile zaten yüklü asset de değiştirilir', () => {
    const assets = [{ name: 'SHA512SUMS', state: 'uploaded', size: 3, id: 4 }];
    assert.equal(planAssetAction(small, assets, { replace: true }).action, 'replace');
});
