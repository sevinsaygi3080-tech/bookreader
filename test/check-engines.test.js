// check-engines saf mantık birim testleri (gerçek node_modules'a dokunmaz).
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { minNodeFromRange, collectPackages, findViolations } = require('../scripts/check-engines.js');

test('minNodeFromRange: engines aralığından proje minimum sürümü çıkarılır', () => {
    assert.strictEqual(minNodeFromRange('>=22.22.2'), '22.22.2');
    assert.strictEqual(minNodeFromRange('^20.0.0'), '20.0.0');
    assert.strictEqual(minNodeFromRange('>=18 || >=20'), '18.0.0');
    assert.strictEqual(minNodeFromRange(null), null);
});

test('findViolations: proje minimumunu karşılamayan bağımlılık ihlal (jsdom vakası)', () => {
    const pkgs = [
        { name: 'jsdom', version: '31.3.0', range: '^22.22.2 || ^24.15.0 || >=26.0.0' },
        { name: 'undici', version: '8.14.1', range: '>=22.19.0' },
        { name: 'utils', version: '1.0.0', range: '>=18' },
    ];
    // min 22.19.0: jsdom ihlal (22.19.0 < 22.22.2), undici ve utils geçer.
    const { violations, scanned } = findViolations(pkgs, '22.19.0');
    assert.strictEqual(scanned, 3);
    assert.strictEqual(violations.length, 1);
    assert.ok(violations[0].includes('jsdom'));
});

test('findViolations: beyan 22.22.2 olunca jsdom da geçer (düzeltmenin kanıtı)', () => {
    const pkgs = [{ name: 'jsdom', version: '31.3.0', range: '^22.22.2 || ^24.15.0 || >=26.0.0' }];
    assert.deepStrictEqual(findViolations(pkgs, '22.22.2').violations, []);
});

test('findViolations: ACCEPTED listesi bilinçli istisnayı atlar', () => {
    const pkgs = [{ name: 'jsdom', version: '31.3.0', range: '^22.22.2' }];
    const accepted = new Map([['jsdom', 'bilinçli istisna']]);
    assert.deepStrictEqual(findViolations(pkgs, '22.19.0', accepted).violations, []);
});

test('findViolations: aynı name@version tekrarları tek sayılır', () => {
    const pkgs = [
        { name: 'dup', version: '1.0.0', range: '>=99' },
        { name: 'dup', version: '1.0.0', range: '>=99' },
    ];
    const { violations, scanned } = findViolations(pkgs, '22.19.0');
    assert.strictEqual(scanned, 1);
    assert.strictEqual(violations.length, 1);
});

test('collectPackages: düz, scoped ve iç içe node_modules paketlerini toplar', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'engines-'));
    const write = (dir, name, range) => {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'package.json'),
            JSON.stringify({ name, version: '1.0.0', engines: { node: range } }));
    };
    write(path.join(tmp, 'alpha'), 'alpha', '>=18');
    write(path.join(tmp, '@scoped', 'beta'), '@scoped/beta', '>=22.22.2');
    write(path.join(tmp, 'gamma'), 'gamma', '>=16');
    write(path.join(tmp, 'gamma', 'node_modules', 'delta'), 'delta', '>=20');

    const names = collectPackages(tmp).map((p) => p.name);
    assert.ok(names.includes('alpha'));
    assert.ok(names.includes('@scoped/beta'));
    assert.ok(names.includes('gamma'));
    assert.ok(names.includes('delta'), 'iç içe node_modules taranmalı');
    fs.rmSync(tmp, { recursive: true, force: true });
});
