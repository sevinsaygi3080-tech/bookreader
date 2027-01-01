const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const Views = require('../src/shared/library-views.js');

const ROOT = path.join(__dirname, '..');
const LIBRARY = fs.readFileSync(path.join(ROOT, 'src/renderer/library.js'), 'utf8');
const TEMPLATE = fs.readFileSync(path.join(ROOT, 'src/renderer/library-template.js'), 'utf8');
const INDEX = fs.readFileSync(path.join(ROOT, 'src/renderer/index.html'), 'utf8');

function fakeStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v)),
        map,
    };
}

test('normalizeView: ad zorunlu, biçim/sıralama kümeye düşürülür', () => {
    assert.deepStrictEqual(
        Views.normalizeView({ name: '  Deneme  ', query: '#kanıt', format: 'pdf', sort: 'title' }),
        { name: 'Deneme', query: '#kanıt', format: 'pdf', sort: 'title', rule: '' });
    assert.strictEqual(Views.normalizeView({ name: '   ' }), null);
    assert.strictEqual(Views.normalizeView(null), null);
    assert.deepStrictEqual(
        Views.normalizeView({ name: 'X', format: 'mobi', sort: 'ağırlık' }),
        { name: 'X', query: '', format: 'all', sort: 'added', rule: '' });
    assert.strictEqual(Views.normalizeView({ name: 'a'.repeat(60) }).name.length, 40);
    // Akıllı liste kuralı görünüm durumuna dahildir; bilinmeyen kural boş sayılır.
    assert.strictEqual(Views.normalizeView({ name: 'A', rule: 'unread' }).rule, 'unread');
    assert.strictEqual(Views.normalizeView({ name: 'A', rule: 'added-month' }).rule, 'added-month');
    assert.strictEqual(Views.normalizeView({ name: 'A', rule: 'nope' }).rule, '');
});

test('load/save: bozuk veri boş liste, kayıt geri yüklenir', () => {
    assert.deepStrictEqual(Views.load(fakeStorage({ [Views.KEY]: '{bozuk' })), []);
    assert.deepStrictEqual(Views.load(fakeStorage({ [Views.KEY]: '{"a":1}' })), []);
    assert.deepStrictEqual(Views.load(null), []);
    const storage = fakeStorage();
    const views = [{ name: 'A', query: 'soru', format: 'epub', sort: 'recent' }];
    assert.strictEqual(Views.save(storage, views), true);
    assert.deepStrictEqual(Views.load(storage), [{ name: 'A', query: 'soru', format: 'epub', sort: 'recent', rule: '' }]);
    assert.strictEqual(Views.save({ setItem() { throw new Error('kota'); } }, views), false);
    // Eski kayıtlar (rule yok) yüklenirken boş kurala normalize edilir.
    const legacy = fakeStorage({ [Views.KEY]: JSON.stringify([{ name: 'Eski', query: '', format: 'all', sort: 'added' }]) });
    assert.strictEqual(Views.load(legacy)[0].rule, '');
});

test('upsert: aynı ad (küçük/büyük duyarsız) yerinde güncellenir', () => {
    let views = Views.upsert([], { name: 'Bir', query: 'a' });
    views = Views.upsert(views, { name: 'İki', query: 'b' });
    views = Views.upsert(views, { name: 'bir', query: 'yeni-a', format: 'pdf' });
    assert.strictEqual(views.length, 2);
    assert.deepStrictEqual(views[0], { name: 'bir', query: 'yeni-a', format: 'pdf', sort: 'added', rule: '' });
    assert.strictEqual(Views.findView(views, 'İKİ').query, 'b');
    assert.deepStrictEqual(Views.removeView(views, 'BİR').map((v) => v.name), ['İki']);
    assert.strictEqual(Views.findView(views, 'yok'), null);
});

test('upsert: sınır aşımında en eski görüş düşer', () => {
    let views = [];
    for (let i = 0; i < Views.MAX_VIEWS + 3; i++) views = Views.upsert(views, { name: `v${i}` });
    assert.strictEqual(views.length, Views.MAX_VIEWS);
    assert.strictEqual(views[0].name, 'v3');
    assert.strictEqual(views.at(-1).name, `v${Views.MAX_VIEWS + 2}`);
});

test('sameState: varsayılanlar denk sayılır', () => {
    assert.strictEqual(Views.sameState({ name: 'A' }, { query: '', format: 'all', sort: 'added' }), true);
    assert.strictEqual(Views.sameState({ query: '#x' }, { query: '', format: 'all', sort: 'added' }), false);
    assert.strictEqual(Views.sameState(null, {}), false);
    // Akıllı liste kuralı da durumun parçasıdır.
    assert.strictEqual(Views.sameState({ rule: 'unread' }, { query: '', format: 'all', sort: 'added', rule: 'unread' }), true);
    assert.strictEqual(Views.sameState({ rule: 'unread' }, { query: '', format: 'all', sort: 'added', rule: '' }), false);
});

test('matchesRule: okunmadı + bu ay eklenenler kuralları', () => {
    const now = new Date(2026, 11, 10).getTime(); // 10 Ara 2026
    assert.strictEqual(Views.matchesRule({ lastReadAt: null }, 'unread', now), true);
    assert.strictEqual(Views.matchesRule({ lastReadAt: 0 }, 'unread', now), true);
    assert.strictEqual(Views.matchesRule({}, 'unread', now), true);
    assert.strictEqual(Views.matchesRule({ lastReadAt: now }, 'unread', now), false);
    assert.strictEqual(Views.matchesRule({ addedAt: new Date(2026, 11, 1).getTime() }, 'added-month', now), true);
    assert.strictEqual(Views.matchesRule({ addedAt: new Date(2026, 10, 30).getTime() }, 'added-month', now), false);
    assert.strictEqual(Views.matchesRule({ addedAt: new Date(2025, 11, 10).getTime() }, 'added-month', now), false, 'aynı ay ama geçen yıl');
    assert.strictEqual(Views.matchesRule({}, 'added-month', now), false, 'addedAt yoksa bu ay eklenen sayılmaz');
    assert.strictEqual(Views.matchesRule({ lastReadAt: now }, 'bilinmeyen-kural', now), true, 'tanınmayan kural filtrelemez');
    assert.strictEqual(Views.matchesRule(null, 'unread', now), false);
});

test('matchesRule: in-progress — başlanmış ama bitirilmemiş ("eldeki olanak")', () => {
    const now = new Date(2026, 11, 10).getTime();
    // Yedek dal (SharedReadingProgress global'i yok — sayfa tabanlı kaba hesap):
    assert.strictEqual(Views.matchesRule({ lastReadAt: now, lastPosition: { page: 2 }, totalPages: 5 }, 'in-progress', now), true, 'yarısı okunmuş');
    assert.strictEqual(Views.matchesRule({ lastReadAt: now, lastPosition: { page: 5 }, totalPages: 5 }, 'in-progress', now), false, 'bitmiş');
    assert.strictEqual(Views.matchesRule({ lastReadAt: now, lastPosition: { page: 6 }, totalPages: 5 }, 'in-progress', now), false, 'toplam aşıldıysa bitmiş');
    assert.strictEqual(Views.matchesRule({ lastReadAt: now, lastPosition: { page: 1 }, totalPages: 0 }, 'in-progress', now), true, 'toplam bilinmiyorsa bitmiş sayılmaz');
    assert.strictEqual(Views.matchesRule({ lastReadAt: now }, 'in-progress', now), true, 'konum yoksa başlanmış sayılır');
    assert.strictEqual(Views.matchesRule({ lastReadAt: now, lastPosition: null, totalPages: 5 }, 'in-progress', now), true);
    assert.strictEqual(Views.matchesRule({ lastReadAt: null, lastPosition: { page: 2 }, totalPages: 5 }, 'in-progress', now), false, 'hiç okunmamış unread alanına ait');

    // SharedReadingProgress dalı: karttaki ilerleme çubuğuyla AYNI kaynak.
    const SP = require('../src/shared/reading-progress.js');
    globalThis.SharedReadingProgress = SP;
    try {
        assert.strictEqual(Views.matchesRule({ lastReadAt: now, lastPosition: { percentage: 50 }, totalPages: 5 }, 'in-progress', now), true, '%50 devam ediyor');
        assert.strictEqual(Views.matchesRule({ lastReadAt: now, lastPosition: { percentage: 100 }, totalPages: 5 }, 'in-progress', now), false, '%100 bitmiş');
        assert.strictEqual(Views.matchesRule({ lastReadAt: now, lastPosition: { page: 2 }, totalPages: 5 }, 'in-progress', now), true, 'sayfa dalı SP üzerinden (%40)');
        assert.strictEqual(Views.matchesRule({ lastReadAt: now, lastPosition: { percentage: 0 }, totalPages: 5 }, 'in-progress', now), true, 'yeni açılmış (pct=0) dahil');
    } finally {
        delete globalThis.SharedReadingProgress;
    }
    assert.strictEqual(Views.RULES.includes('in-progress'), true, 'kural RULES kümesinde olmalı');
});

test('library.js görünüm çiplerini ve kayıt panelini bağlar', () => {
    assert.ok(LIBRARY.includes('SharedLibraryViews'), 'görünüm modülü kullanılmıyor');
    assert.ok(TEMPLATE.includes('id="library-views-chips"'), 'çip alanı yok');
    assert.ok(TEMPLATE.includes('id="library-view-name"'), 'ad girişi yok');
    const viewsIdx = INDEX.indexOf('shared/library-views.js');
    const libIdx = INDEX.indexOf('src="library.js"');
    assert.ok(viewsIdx > 0 && libIdx > viewsIdx, 'library-views.js library.js öncesi yüklenmiyor');
    // Akıllı liste kuralı görünüm durumuna taşınır (yakala/uygula).
    assert.ok(LIBRARY.includes('rule: this.#smartList'));
    assert.ok(LIBRARY.includes('view.rule'));
    // Kural doğrulaması tek kaynaktan (SharedLibraryViews.RULES) + in-progress çipi bağlı.
    assert.ok(LIBRARY.includes('SharedLibraryViews?.RULES'), 'kural doğrulaması RULES kümesinden türetilmeli');
    assert.ok(LIBRARY.includes('lib.smart.inProgress'), 'in-progress çip etiketi bağlı değil');
});
