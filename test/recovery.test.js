// library.toml kurtarma: bozuk yedek ve kopyalama hatası yolları (gerçek fs, sahte doğrulayıcı).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { recoverLibraryToml } = require('../src/main/recovery.js');

function setup() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recovery-'));
    const file = path.join(dir, 'library.toml');
    const bak = `${file}.bak`;
    const logs = [];
    const validate = (content) => {
        if (String(content).includes('BOZUK')) throw new Error('geçersiz TOML');
    };
    const run = (overrides = {}) => recoverLibraryToml({
        fs,
        path,
        getUserDataDir: () => dir,
        validateBooksToml: validate,
        logger: { log: (m) => logs.push(['log', m]), warn: (m) => logs.push(['warn', m]) },
        ...overrides,
    });
    return { dir, file, bak, logs, run, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('recovery: dizin veya yedek yoksa dokunmadan false', () => {
    const s = setup();
    try {
        assert.equal(recoverLibraryToml({
            fs, path,
            getUserDataDir: () => path.join(s.dir, 'yok'),
            validateBooksToml: () => {},
            logger: { log() {}, warn() {} },
        }), false);
        fs.writeFileSync(s.file, 'gecerli');
        assert.equal(s.run(), false, 'yedek yokken kurtarma olmamalı');
        assert.equal(fs.readFileSync(s.file, 'utf8'), 'gecerli');
    } finally { s.cleanup(); }
});

test('recovery: sağlıklı dosya değiştirilmez', () => {
    const s = setup();
    try {
        fs.writeFileSync(s.file, 'gecerli icerik');
        fs.writeFileSync(s.bak, 'yedek icerik');
        assert.equal(s.run(), false);
        assert.equal(fs.readFileSync(s.file, 'utf8'), 'gecerli icerik');
    } finally { s.cleanup(); }
});

test('recovery: eksik dosya geçerli yedekten geri yüklenir', () => {
    const s = setup();
    try {
        fs.writeFileSync(s.bak, 'yedek icerik');
        assert.equal(s.run(), true);
        assert.equal(fs.readFileSync(s.file, 'utf8'), 'yedek icerik');
    } finally { s.cleanup(); }
});

test('recovery: yedek de bozuksa üzerine yazılmaz, uyarı verilir', () => {
    const s = setup();
    try {
        fs.writeFileSync(s.file, 'BOZUK ana dosya');
        fs.writeFileSync(s.bak, 'BOZUK yedek');
        assert.equal(s.run(), false);
        assert.equal(fs.readFileSync(s.file, 'utf8'), 'BOZUK ana dosya', 'bozuk yedek ana dosyayı ezmemeli');
        assert.ok(s.logs.some(([level, msg]) => level === 'warn' && /yedek bozuk/.test(msg)), `uyarı yok: ${JSON.stringify(s.logs)}`);
    } finally { s.cleanup(); }
});

test('recovery: yedek kopyalama hatası false döner ve uyarır', () => {
    const s = setup();
    try {
        fs.writeFileSync(s.file, 'BOZUK ana dosya');
        fs.writeFileSync(s.bak, 'gecerli yedek');
        const failingFs = {
            ...fs,
            copyFileSync: (src, dest) => {
                if (dest.endsWith('library.toml')) throw new Error('disk hatası');
                return fs.copyFileSync(src, dest);
            },
        };
        assert.equal(s.run({ fs: failingFs }), false);
        assert.ok(s.logs.some(([level, msg]) => level === 'warn' && /kurtarılamadı/.test(msg)), `uyarı yok: ${JSON.stringify(s.logs)}`);
    } finally { s.cleanup(); }
});

test('recovery: bozuk ana kopyası yazılamasa bile kurtarma sürer', () => {
    const s = setup();
    try {
        fs.writeFileSync(s.file, 'BOZUK ana dosya');
        fs.writeFileSync(s.bak, 'gecerli yedek');
        const failingFs = {
            ...fs,
            copyFileSync: (src, dest) => {
                if (dest.includes('.corrupt-')) throw new Error('yazılamadı');
                return fs.copyFileSync(src, dest);
            },
        };
        assert.equal(s.run({ fs: failingFs }), true);
        assert.equal(fs.readFileSync(s.file, 'utf8'), 'gecerli yedek');
    } finally { s.cleanup(); }
});
