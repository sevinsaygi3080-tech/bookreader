const { test, describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

describe('Service Worker', () => {
    it('sw.js dosyası var (offline çalışma)', () => {
        const swPath = path.join(ROOT, 'public', 'sw.js');
        console.log('sw.js path:', swPath);
        const exists = fs.existsSync(swPath);
        assert.ok(exists, 'public/sw.js dosyası bulunmalı (offline mode için)');
        
        const content = fs.readFileSync(swPath, 'utf8');
        assert.ok(content.includes('CACHE_NAME'), 'SW cache adı tanımlı olmalı');
        assert.ok(content.includes('addEventListener'), 'SW event listenerları olmalı');
        assert.ok(content.includes('install'), 'SW install eventi olmalı');
        assert.ok(content.includes('fetch'), 'SW fetch eventi olmalı');
        assert.ok(content.includes('activate'), 'SW activate eventi olmalı (cache temizliği)');
        assert.ok(content.includes('skipWaiting'), 'SW skipWaiting olmalı (hemen devralma)');
    });

    it('service-worker.js SW kaydı yapıyor', () => {
        const swRegPath = path.join(ROOT, 'src', 'renderer', 'service-worker.js');
        const content = fs.readFileSync(swRegPath, 'utf8');
        assert.ok(content.includes("navigator.serviceWorker.register"), 
            'service-worker.js SW kaydını içermeli');
    });
});
