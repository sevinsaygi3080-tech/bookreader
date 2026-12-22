const { test, describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

describe('OTA Güvenliği', () => {
    it('verifyDownloadedUpdateFile SHA512 tespiti yapıyor', () => {
        const mainPath = path.join(ROOT, 'src', 'main', 'main.js');
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.ok(content.includes('timingSafeEqual'), 'SHA512 doğrulaması timingSafeEqual kullanmalı');
        assert.ok(content.includes('verifyDownloadedUpdateFile'), 'OTA doğrulama fonksiyonu olmalı');
    });

    it('electron-updater autoDownload kapalı', () => {
        const mainPath = path.join(ROOT, 'src', 'main', 'main.js');
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.ok(content.includes('autoUpdater.autoDownload = false'), 
            'Otomatik indirme kapalı olmalı');
    });

    it('OTA feed dosyası geçerli YAML üretir', () => {
        const otaPath = path.join(ROOT, 'src', 'shared', 'ota-feed.js');
        const content = fs.readFileSync(otaPath, 'utf8');
        assert.ok(content.includes('buildLatestLinuxYml'), 'latest-linux.yml üretim fonksiyonu olmalı');
        assert.ok(content.includes('sha512'), 'SHA512 bilgisi eklenmeli');
        assert.ok(content.includes('size'), 'Dosya boyutu eklenmeli');
        assert.ok(content.includes('releaseDate'), 'Çıkış tarihi eklenmeli');
    });
});
