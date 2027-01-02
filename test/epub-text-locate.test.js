// epub-text-locate: CFI-yedek metin bulucu (jsdom). Yalnız CFI çözümsüzken
// devreye girer; reflowable'da CFI birinci kalır (bkz. modül başlığı).
const assert = require('assert');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const { locateTextNode } = require('../src/shared/epub-text-locate.js');

function doc(html) {
    return new JSDOM(`<!DOCTYPE html><html><body>${html}</body></html>`).window.document;
}

test('locateTextNode: metni içeren düğümü + ofsetleri döner', () => {
    const d = doc('<div class="label"><p>SAYFA IKI metni burada</p></div>');
    const loc = locateTextNode(d, 'SAYFA IKI', d.defaultView.NodeFilter);
    assert.ok(loc, 'bulunmalı');
    assert.strictEqual(loc.node.textContent.slice(loc.start, loc.end), 'SAYFA IKI');
});

test('locateTextNode: trim + boş/gelsiz needle güvenliği', () => {
    const d = doc('<p>merhaba dünya</p>');
    const loc = locateTextNode(d, '  merhaba  ', d.defaultView.NodeFilter);
    assert.ok(loc);
    assert.strictEqual(loc.node.textContent.slice(loc.start, loc.end), 'merhaba');
    assert.strictEqual(locateTextNode(d, '', d.defaultView.NodeFilter), null);
    assert.strictEqual(locateTextNode(d, null, d.defaultView.NodeFilter), null);
    assert.strictEqual(locateTextNode(null, 'x', d.defaultView.NodeFilter), null);
});

test('locateTextNode: mevcut vurgunun İÇİNDEN atlar (idempotent)', () => {
    const d = doc('<p><span class="user-highlight">SAYFA IKI</span> ve SAYFA IKI ikinci kez</p>');
    const loc = locateTextNode(d, 'SAYFA IKI', d.defaultView.NodeFilter);
    // İlk (vurgulu) metin reddedilir → ikincisi bulunur.
    assert.ok(loc);
    assert.ok(!loc.node.parentElement.closest('.user-highlight'), 'vurgulu metin atlanmalı');
    assert.strictEqual(loc.node.textContent.slice(loc.start, loc.end), 'SAYFA IKI');
});

test('locateTextNode: bulunamazsa null; tek düğüm sınırı (çok düğümlü metin null)', () => {
    const d = doc('<p>yok burada</p>');
    assert.strictEqual(locateTextNode(d, 'SAYFA', d.defaultView.NodeFilter), null);
    // Metin iki metin düğümüne bölünmüşse (ör. <em> ortada) tek düğümde
    // bulunamaz — bilinen sınır (bkz. modül başlığı):
    const d2 = doc('<p>SAYFA <em>ARA</em> IKI</p>');
    assert.strictEqual(locateTextNode(d2, 'SAYFA ARA IKI', d2.defaultView.NodeFilter), null);
    const loc2 = locateTextNode(d2, 'SAYFA', d2.defaultView.NodeFilter);
    assert.ok(loc2, 'tek düğümlü parça bulunur');
});

test('locateTextNode: NodeFilter enjeksiyonu yoksa güvenli null', () => {
    // jsdom'da global NodeFilter yok → enjeksiyonsuz null (güvenli çıkış).
    const d = doc('<p>metin</p>');
    assert.strictEqual(locateTextNode(d, 'metin'), null, 'NodeFilter yoksa null dönmeli');
});