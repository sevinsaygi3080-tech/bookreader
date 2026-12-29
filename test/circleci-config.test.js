// .circleci/config.yml sözleşme denetimi (ucuz, bağımlılıksız).
// Amaç: config'in "yalnızca test kapısı" rolü bir düzenlemeyle bozulursa
// (paketleme, release, secret veya artifact sızarsa) yerelde yakalamak.
// Depo stili korunur: tam YAML ayrıştırması yerine string sözleşme denetimi
// (features.test.js'teki CI.includes kalıbı). CircleCI şemasının kendisi ilk
// pipeline koşulunda doğrulanır; burada yalnızca kapsam sözleşmesi sınanır.
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');

const CONFIG = fs.readFileSync(path.join(__dirname, '..', '.circleci', 'config.yml'), 'utf8');

test('CircleCI config: test-only sözleşmesi korunur', () => {
    assert.ok(CONFIG.includes('version: 2.1'), 'schema sürümü 2.1 olmalı');
    assert.ok(CONFIG.includes('image: cimg/node:'), 'Node Docker imajı tanımlı olmalı');
    // Kapının koştuğu adımlar: GitHub CI ortak doğrulama sözleşmesinin alt kümesi.
    for (const command of ['npm ci', 'npm run lint', 'npm run docs:check', 'npm run verify:assets', 'npm test']) {
        assert.ok(CONFIG.includes(command), `beklenen adım eksik: ${command}`);
    }
    // Yalnızca main; tag'ler yok sayılır (release.yml tag ile ayrı çalışır).
    assert.ok(CONFIG.includes('only: main'), 'yalnızca main dalı koşmalı');
    assert.ok(CONFIG.includes('ignore: /.*/'), 'tag\'ler yok sayılmalı');
});

test('CircleCI config: paketleme/release/secret sızıntısı yok', () => {
    for (const banned of ['npm run dist', 'gh release', 'secrets', 'store_artifacts', 'persist_to_workspace', 'electron-builder']) {
        assert.ok(!CONFIG.includes(banned), `kapsam dışı içerik sızdı: ${banned}`);
    }
});
