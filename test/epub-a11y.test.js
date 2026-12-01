const assert = require('assert');
const { normalizeLang, iframeAttributes, focusTarget } = require('../src/shared/epub-a11y.js');

assert.strictEqual(normalizeLang('tr-TR'), 'tr-TR');
assert.strictEqual(normalizeLang('en_US'), 'en-US');
assert.strictEqual(normalizeLang('  '), 'tr');
assert.strictEqual(normalizeLang('<script>'), 'tr');

const attrs = iframeAttributes({ title: 'Erisilebilirlik Testi', language: 'tr-TR', direction: 'ltr' });
assert.strictEqual(attrs.title, 'EPUB içeriği: Erisilebilirlik Testi');
assert.strictEqual(attrs.lang, 'tr-TR');
assert.strictEqual(attrs.dir, 'ltr');

const empty = iframeAttributes({});
assert.strictEqual(empty.title, 'EPUB içeriği');
assert.strictEqual(empty.lang, 'tr');
assert.strictEqual(iframeAttributes({ direction: 'rtl' }).dir, 'rtl');

assert.strictEqual(focusTarget('epub'), '#epub-container iframe');
assert.strictEqual(focusTarget('pdf'), '#pdf-container');
assert.strictEqual(focusTarget(null), '#epub-container iframe');

console.log('ok  EPUB erişilebilirlik yardımcıları');
