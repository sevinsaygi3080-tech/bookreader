// SharedNotify: toast kuyruğunun saf durumu (süre/dedupe/kırpma/abonelik).
const assert = require('assert');
const test = require('node:test');
const { createNotifier, LEVELS } = require('../src/shared/notify.js');

test('notify: push/list temel akış ve kopya izolasyonu', () => {
    const n = createNotifier();
    const id = n.push({ level: 'success', message: 'Tamam', now: 1000 });
    assert.strictEqual(id, 1);
    const list = n.list(1000);
    assert.strictEqual(list.length, 1);
    assert.strictEqual(list[0].level, 'success');
    assert.strictEqual(list[0].message, 'Tamam');
    assert.strictEqual(list[0].expiresAt, 1000 + 6000);
    list[0].message = 'değiştirildi';
    assert.strictEqual(n.list(1000)[0].message, 'Tamam', 'list() kopya döner, iç durum korunur');
});

test('notify: geçersiz seviye info olur, boş mesaj eklenmez', () => {
    const n = createNotifier();
    assert.strictEqual(n.push({ level: 'ucarsu', message: 'x', now: 0 }), 1);
    assert.strictEqual(n.list(0)[0].level, 'info');
    assert.strictEqual(n.push({ message: '   ', now: 0 }), null);
    assert.strictEqual(n.push({ now: 0 }), null);
    assert.strictEqual(n.list(0).length, 1);
    assert.deepStrictEqual(LEVELS, ['info', 'success', 'warning', 'error']);
});

test('notify: aynı seviye+mesaj yinelenmez (süre tazelenir), farklı seviye yinelenir', () => {
    const n = createNotifier();
    const a = n.push({ level: 'info', message: 'merhaba', ttlMs: 1000, now: 0 });
    const b = n.push({ level: 'info', message: 'merhaba', ttlMs: 5000, now: 500 });
    assert.strictEqual(a, b);
    assert.strictEqual(n.list(500).length, 1);
    assert.strictEqual(n.list(500)[0].expiresAt, 5500);
    const c = n.push({ level: 'error', message: 'merhaba', now: 500 });
    assert.notStrictEqual(c, a);
    assert.strictEqual(n.list(500).length, 2);
});

test('notify: süre dolumu budanır, ttlMs=0 kalıcıdır', () => {
    const n = createNotifier();
    n.push({ message: 'gecici', ttlMs: 1000, now: 0 });
    n.push({ message: 'kalici', ttlMs: 0, now: 0 });
    assert.strictEqual(n.list(999).length, 2);
    assert.deepStrictEqual(n.list(1000).map(i => i.message), ['kalici']);
    assert.strictEqual(n.list(10 ** 9).length, 1);
});

test('notify: max aşıldığında en eski düşer; dismiss çalışır', () => {
    const n = createNotifier({ max: 2 });
    n.push({ message: 'a', now: 0 });
    n.push({ message: 'b', now: 0 });
    n.push({ message: 'c', now: 0 });
    assert.deepStrictEqual(n.list(0).map(i => i.message), ['b', 'c']);
    assert.strictEqual(n.dismiss(2), true);
    assert.deepStrictEqual(n.list(0).map(i => i.message), ['c']);
    assert.strictEqual(n.dismiss(999), false);
});

test('notify: subscribe push/dismiss sonrası anlık görüntüyü iletir, abonelik iptali çalışır', () => {
    const n = createNotifier();
    const seen = [];
    const off = n.subscribe(items => seen.push(items.map(i => i.message)));
    n.push({ message: 'bir', now: 0 });
    n.push({ message: 'iki', now: 0 });
    off();
    n.push({ message: 'uc', now: 0 });
    assert.deepStrictEqual(seen, [['bir'], ['bir', 'iki']]);
});
