const assert = require('assert');
const { JSDOM, skipIfUnavailable } = require('./jsdom-env.js');
skipIfUnavailable(); // #10: jsdom yoksa dosya SKIP ile hatasız biter (CI Node 22'de gerçek test)
const { activateTab } = require('../src/shared/tabs.js');

const dom = new JSDOM(`<!doctype html><body><div class="sidebar">
  <div class="tab-list" role="tablist">
    <a data-tab="toc" class="item active" aria-selected="true" tabindex="0">1</a>
    <a data-tab="search" class="item" aria-selected="false" tabindex="-1">2</a>
    <a data-tab="info" class="item" aria-selected="false" tabindex="-1">3</a>
  </div>
  <div class="tab-container">
    <div class="tab" data-tab="toc">TOC</div>
    <div class="tab hidden" data-tab="search" hidden>Arama</div>
    <div class="tab hidden" data-tab="info" hidden>Bilgi</div>
  </div>
</div></body>`);
const doc = dom.window.document;

activateTab(doc, 'info');
const items = [...doc.querySelectorAll('.tab-list .item')];
assert.deepStrictEqual(items.map(i => i.getAttribute('aria-selected')), ['false', 'false', 'true']);
assert.deepStrictEqual(items.map(i => i.tabIndex), [-1, -1, 0]);
const panels = [...doc.querySelectorAll('.tab-container .tab')];
assert.deepStrictEqual(panels.map(p => p.hasAttribute('hidden')), [true, true, false]);
assert.deepStrictEqual(panels.map(p => p.getAttribute('aria-hidden')), ['true', 'true', 'false']);
assert.ok(panels[2].classList.contains('hidden') === false);

activateTab(doc, 'toc');
assert.equal(items[0].getAttribute('aria-selected'), 'true');
assert.ok(!panels[0].hasAttribute('hidden'));
assert.ok(panels[2].hasAttribute('hidden'));

console.log('ok  sidebar sekmeleri: ARIA durumu, tabindex ve panel görünürlüğü');
