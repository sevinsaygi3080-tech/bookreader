const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const I18n = require('../src/shared/i18n.js');

test('okuyucudaki her globalThis.I18n anahtarı iki dilde de tanımlı', () => {
    const dir = path.join(__dirname, '..', 'src', 'renderer');
    const keys = fs.readdirSync(dir).filter((f) => f.endsWith('.js'))
        .flatMap((f) => [...fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/globalThis\.I18n\?\.t\?\.\('([\w.]+)'\)/g)].map((m) => m[1]));
    assert.ok(keys.length > 30);
    for (const key of keys) {
        assert.notEqual(I18n.t(key, 'tr'), key, `tr eksik: ${key}`);
        assert.notEqual(I18n.t(key, 'en'), I18n.t(key, 'tr'), `en çevirisi yok: ${key}`);
    }
});
