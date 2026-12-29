// Windows OTA artefakt adı sözleşmesi.
// electron-updater GitHubProvider, indirme URL'sini kurarken feed'deki boşlukları
// tireye çevirir (resolveFiles -> p.replace(/ /g, "-")). Bu yüzden Windows
// artefakt adı boşluk İÇERMEZ; aksi halde feed url ile gerçek varlık adı
// eşleşmez ve güncelleme indirmesi 404 verir.
// Gerçek vaka (v4.1.169): NSIS varsayılanı "ePubViewer Setup 4.1.169.exe"
// (boşluklu) feed'i üretti; electron-updater "ePubViewer-Setup-...exe" (tireli)
// aradı, varlık ise "ePubViewer.Setup....exe" (noktalı) idi -> üçü de farklı,
// indirme 404. Düzeltme: build.win.artifactName boşluksuz ve açıkça tanımlı.
const assert = require('assert');
const test = require('node:test');
const fs = require('fs');
const path = require('path');

const PKG = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));

test('Windows artefakt adı boşluksuz ve açıkça tanımlı (electron-updater 404 koruması)', () => {
    const build = PKG.build || {};
    const productName = String(build.productName || '');
    assert.ok(!productName.includes(' '), `productName boşluk içermemeli: ${productName}`);

    const win = build.win || {};
    const artifactName = win.artifactName;
    assert.ok(
        artifactName,
        'build.win.artifactName açıkça tanımlı olmalı — NSIS varsayılanı boşluklu " Setup " üretir ve OTA indirmesini 404\'e uçurur'
    );
    assert.ok(
        !artifactName.includes(' '),
        `Windows artefakt adı boşluk içermemeli (electron-updater boşlukları tireye çevirir): ${artifactName}`
    );
    // Şablon geçerli makrolar kullanmalı; sabit/garip bir ad değil.
    assert.ok(
        artifactName.includes('${version}') || artifactName.includes('${productName}'),
        `artifactName sürüm/ürün makrosu içermeli: ${artifactName}`
    );
});
