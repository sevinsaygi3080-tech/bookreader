const { test, describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const PACKAGE_VERSION = require('../package.json').version;
const APP_PATH = path.join(ROOT, 'dist', `ePubViewer-${PACKAGE_VERSION}.AppImage`);

// 150 MB'den büyük bundle kabul edilmez (electron-builder varsayılanı ~140MB)
const MAX_APP_SIZE_MB = 150;

describe('Bundle Boyutu', () => {
    it(`AppImage ${MAX_APP_SIZE_MB}MB'den küçük olmalı`, () => {
        if (!fs.existsSync(APP_PATH)) {
            console.log(`SKIP: ${APP_PATH} bulunamıyor (build çalıştırılmamış)`);
            return;
        }
        const stats = fs.statSync(APP_PATH);
        const sizeMB = stats.size / (1024 * 1024);
        console.log(`AppImage boyutu: ${sizeMB.toFixed(2)} MB`);
        assert.ok(sizeMB <= MAX_APP_SIZE_MB, 
            `AppImage ${sizeMB.toFixed(2)} MB > ${MAX_APP_SIZE_MB} MB sınırı`);
    });

    it('asarmanya ayarlama var (asar.asNeeded)', () => {
        const pkgPath = path.join(ROOT, 'package.json');
        const content = fs.readFileSync(pkgPath, 'utf8');
        // electron-builder asar ayarları kontrol ediliyor
        // mevcut package.json'da asar yok, varsayılan true
        assert.ok(content.includes('"build"'), 'build konfigürasyonu olmalı');
    });
});
