// path-safety: base dışına kaçışı engelleyen güvenli birleştirme (SAST path-traversal düzeltmesi).
const assert = require('assert');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const P = require('../src/shared/path-safety.js');
const BASE = path.join(path.sep, 'tmp', 'bookreader-base');

test('path-safety: normal iç içe yollar çözümlenir', () => {
    assert.strictEqual(P.joinWithinBase(BASE, 'a', 'b.txt'), path.join(BASE, 'a', 'b.txt'));
    assert.strictEqual(P.joinWithinBase(BASE), BASE);
    assert.strictEqual(P.joinWithinBase(BASE, '.'), BASE);
});

test('path-safety: ../ kaçışı ve mutlak segment reddedilir', () => {
    assert.throws(() => P.joinWithinBase(BASE, '..', 'secret'), /path traversal/);
    assert.throws(() => P.joinWithinBase(BASE, 'a', '..', '..', 'secret'), /path traversal/);
    assert.throws(() => P.joinWithinBase(BASE, '/etc/passwd'), /path traversal/);
});

test('path-safety: kardeş önek tuzağı (base + sep sınırı)', () => {
    // /tmp/bookreader-base2, /tmp/bookreader-base'in altı değildir
    assert.throws(() => P.joinWithinBase(BASE, '..', 'bookreader-base2', 'x'), /path traversal/);
    assert.strictEqual(P.isWithinBase(BASE, path.join(BASE, 'x.txt')), true);
    assert.strictEqual(P.isWithinBase(BASE, BASE), true);
    assert.strictEqual(P.isWithinBase(BASE, `${BASE}2`), false);
    assert.strictEqual(P.isWithinBase(BASE, path.join(BASE, '..', 'other')), false);
});

test('path-safety sözleşmesi: main ve bump-version güvenli birleşimi kullanır', () => {
    const main = fs.readFileSync(path.join(ROOT, 'src/main/main.js'), 'utf8');
    assert.ok(main.includes("require('../shared/path-safety.js')"), 'main path-safety yüklemiyor');
    const joins = main.split('joinWithinBase').length - 1;
    assert.ok(joins >= 6, `main içinde joinWithinBase kullanımı az: ${joins}`);
    assert.ok(main.includes('isWithinBase'), 'read-file izin denetimi isWithinBase kullanmıyor');
    const bump = fs.readFileSync(path.join(ROOT, 'scripts/bump-version.js'), 'utf8');
    assert.ok(bump.includes('joinWithinBase(root, rel)'), 'bump-version read güvenli değil');
    assert.ok(bump.includes('joinWithinBase(root, file.rel)'), 'bump-version write güvenli değil');
});
