// ota-health-check saf mantık birim testleri (ağ yok; sabit feed'ler).
// Amaç: Windows 404 sınıfını (boşluklu/eşleşmeyen feed url) ve boyut/sürüm
// kaymasını yakalayan denetimlerin davranışını kilitlemek.
const assert = require('assert');
const test = require('node:test');
const { parseFeed, checkFeed, checkRequired } = require('./ota-health-check.js');

const FEED_OK = `version: 4.1.170
files:
  - url: ePubViewer-4.1.170-setup.exe
    sha512: abc123
    size: 133717759
path: ePubViewer-4.1.170-setup.exe
sha512: abc123
releaseDate: '2026-12-29T20:12:22.661Z'
`;

test('parseFeed: version/url/sha512/size doğru çıkarılır', () => {
    const f = parseFeed(FEED_OK);
    assert.strictEqual(f.version, '4.1.170');
    assert.strictEqual(f.url, 'ePubViewer-4.1.170-setup.exe');
    assert.strictEqual(f.sha512, 'abc123');
    assert.strictEqual(f.size, 133717759);
});

test('checkFeed: url varlıkla eşleşiyor + boyut doğru → sorun yok', () => {
    const f = parseFeed(FEED_OK);
    const assets = new Map([['ePubViewer-4.1.170-setup.exe', { name: 'ePubViewer-4.1.170-setup.exe', size: 133717759 }]]);
    assert.deepStrictEqual(checkFeed(f, assets), []);
});

test('checkFeed: Windows 404 sınıfı — boşluklu url + varlık eşleşmiyor', () => {
    const f = parseFeed('version: 4.1.169\nfiles:\n  - url: ePubViewer Setup 4.1.169.exe\n    sha512: x\n    size: 100\n');
    const assets = new Map([['ePubViewer.Setup.4.1.169.exe', { name: 'ePubViewer.Setup.4.1.169.exe', size: 100 }]]);
    const problems = checkFeed(f, assets);
    assert.ok(problems.some((p) => p.includes('eşleşmiyor')), 'eşleşmeme yakalanmalı');
    assert.ok(problems.some((p) => p.includes('boşluk')), 'boşluk uyarısı çıkmalı');
});

test('checkFeed: boyut uyuşmazlığı (artefakt kayması)', () => {
    const f = parseFeed('version: 1.0.0\nfiles:\n  - url: a.exe\n    sha512: x\n    size: 100\n');
    const assets = new Map([['a.exe', { name: 'a.exe', size: 200 }]]);
    assert.ok(checkFeed(f, assets).some((p) => p.includes('size uyumsuz')));
});

test('checkFeed: sha512/size eksik', () => {
    const f = parseFeed('version: 1.0.0\nfiles:\n  - url: a.exe\n');
    const assets = new Map([['a.exe', { name: 'a.exe', size: 1 }]]);
    const problems = checkFeed(f, assets);
    assert.ok(problems.some((p) => p.includes('sha512 eksik')));
    assert.ok(problems.some((p) => p.includes('size eksik')));
});

test('checkRequired: boş varlık listesi en az 3 sorun verir; tam listede sorun yok', () => {
    assert.ok(checkRequired([]).length >= 3);
    const ok = checkRequired([
        { name: 'ePubViewer-4.1.170.AppImage' },
        { name: 'latest-linux.yml' },
        { name: 'SHA512SUMS' },
    ]);
    assert.deepStrictEqual(ok, []);
});
