const assert = require('assert');
const { shouldRenderPage } = require('../src/shared/pagination.js');

assert.equal(shouldRenderPage(true, 1, 3), true, 'görünür sayfa çizilmeli');
assert.equal(shouldRenderPage(false, 3, 3), true, 'aktif sayfa görünüm dışında da çizilmeli');
assert.equal(shouldRenderPage(false, 2, 3), false, 'uzak sayfa çizilmemeli');
assert.equal(shouldRenderPage(true, 1, 1), true);
console.log('ok  zoom sonrası sayfa seçimi: aktif sayfa her zaman çiziliyor');
