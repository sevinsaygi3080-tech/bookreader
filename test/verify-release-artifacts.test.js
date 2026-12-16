// Release artefakt doğrulama betiği birim testi: feed ayrıştırma, ELF bölüm
// bulma ve yerel doğrulama (imzasız sahte paket üzerinde; imza yolu gerçek
// imzalı pakette uçtan uca doğrulanır, bkz. --remote koşusu).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
    parseLatestLinuxYml,
    parseSha512Sums,
    findElfSections,
    findElfSection,
    verifyLocalArtifacts,
} = require('./verify-release-artifacts.js');
const OtaFeed = require('../src/shared/ota-feed.js');
const { sha512File } = require('./make-ota-feed.js');

// Sentinel: ELF64 header + 3 section header (.sha256_sig, .shstrtab) içeren sahte paket.
function makeFakeAppImage(filePath) {
    const buf = Buffer.alloc(8192);
    buf.set([0x7f, 0x45, 0x4c, 0x46], 0); // \x7fELF
    buf[4] = 2; // ELFCLASS64
    buf[5] = 1; // ELFDATA2LSB
    buf[6] = 1; // EV_CURRENT
    buf[8] = 0x41; buf[9] = 0x49; buf[10] = 2; // AppImage type 2 magic (0x414902)
    const shoff = 4096;
    buf.writeBigUInt64LE(BigInt(shoff), 40);
    buf.writeUInt16LE(64, 52); // e_ehsize
    buf.writeUInt16LE(56, 54); // e_phentsize
    buf.writeUInt16LE(10, 56); // e_phnum (parser kullanmaz)
    buf.writeUInt16LE(64, 58); // e_shentsize
    buf.writeUInt16LE(3, 60); // e_shnum
    buf.writeUInt16LE(2, 62); // e_shstrndx
    const strtab = Buffer.from('\0.sha256_sig\0.shstrtab\0', 'utf8');
    strtab.copy(buf, 512);
    const shdr = (index, nameOff, type, off, size) => {
        const at = shoff + index * 64;
        buf.writeUInt32LE(nameOff, at);
        buf.writeUInt32LE(type, at + 4);
        buf.writeBigUInt64LE(BigInt(off), at + 24);
        buf.writeBigUInt64LE(BigInt(size), at + 32);
    };
    shdr(1, 1, 1, 1024, 256); // .sha256_sig
    shdr(2, 13, 3, 512, strtab.length); // .shstrtab
    buf.write('SAHTE-PAKET-ICERIGI', 2048, 'utf8');
    fs.writeFileSync(filePath, buf);
    return filePath;
}

test('feed ayrıştırma: latest-linux.yml ve SHA512SUMS', () => {
    const yml = OtaFeed.buildLatestLinuxYml({
        version: '4.1.63',
        fileName: 'ePubViewer-4.1.63.AppImage',
        size: 12345,
        sha512Base64: Buffer.alloc(64, 7).toString('base64'),
    });
    const parsed = parseLatestLinuxYml(yml);
    assert.strictEqual(parsed.version, '4.1.63');
    assert.strictEqual(parsed.fileName, 'ePubViewer-4.1.63.AppImage');
    assert.strictEqual(parsed.size, 12345);
    assert.strictEqual(parsed.sha512Base64, Buffer.alloc(64, 7).toString('base64'));

    const sums = OtaFeed.buildSha512Sums([{ fileName: 'ePubViewer-4.1.63.AppImage', sha512Hex: 'ab'.repeat(64) }]);
    assert.strictEqual(parseSha512Sums(sums, 'ePubViewer-4.1.63.AppImage'), 'ab'.repeat(64));
    assert.strictEqual(parseSha512Sums(sums, 'baska-dosya'), null);
});

test('ELF bölüm bulma: .sha256_sig konumu', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-artifact-'));
    try {
        const fake = makeFakeAppImage(path.join(dir, 'ePubViewer-4.1.63.AppImage'));
        const sections = findElfSections(fake);
        assert.strictEqual(sections.length, 3);
        const sig = findElfSection(fake, '.sha256_sig');
        assert.deepStrictEqual([sig.offset, sig.size], [1024, 256]);
        assert.strictEqual(findElfSection(fake, '.yok'), null);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('beta feedi paket sürümünden farklı sürümle doğrulanır', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-artifact-beta-'));
    try {
        const fake = makeFakeAppImage(path.join(dir, 'ePubViewer-4.1.75.AppImage'));
        const { size, base64, hex } = sha512File(fake);
        fs.writeFileSync(path.join(dir, 'beta-linux.yml'), OtaFeed.buildLatestLinuxYml({
            version: '4.1.75-beta.0', fileName: path.basename(fake), size, sha512Base64: base64,
        }), 'utf8');
        fs.writeFileSync(path.join(dir, 'SHA512SUMS'),
            OtaFeed.buildSha512Sums([{ fileName: path.basename(fake), sha512Hex: hex }]), 'utf8');
        const ok = await verifyLocalArtifacts({
            appImagePath: fake, version: '4.1.75', feedVersion: '4.1.75-beta.0',
            channel: 'beta', feedDir: dir, allowUnsigned: true, quiet: true,
        });
        assert.strictEqual(ok.signed, false);
        await assert.rejects(verifyLocalArtifacts({
            appImagePath: fake, version: '4.1.75', feedVersion: '4.1.75',
            channel: 'beta', feedDir: dir, allowUnsigned: true, quiet: true,
        }), /sürüm|beklenen/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('yerel doğrulama: sağlam imzasız paket geçer, bozuk paket reddedilir', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-artifact-'));
    try {
        const fake = makeFakeAppImage(path.join(dir, 'ePubViewer-4.1.63.AppImage'));
        const { size, base64, hex } = sha512File(fake);
        fs.writeFileSync(path.join(dir, 'latest-linux.yml'), OtaFeed.buildLatestLinuxYml({
            version: '4.1.63', fileName: path.basename(fake), size, sha512Base64: base64,
        }), 'utf8');
        fs.writeFileSync(path.join(dir, 'SHA512SUMS'),
            OtaFeed.buildSha512Sums([{ fileName: path.basename(fake), sha512Hex: hex }]), 'utf8');

        const ok = await verifyLocalArtifacts({ appImagePath: fake, version: '4.1.63', feedDir: dir, allowUnsigned: true, quiet: true });
        assert.strictEqual(ok.signed, false);

        // İmza zorunluyken imzasız paket reddedilmeli.
        await assert.rejects(
            verifyLocalArtifacts({ appImagePath: fake, version: '4.1.63', feedDir: dir, expectSignature: true, quiet: true }),
            /imza/);

        // Sürüm uyumsuzluğu reddedilmeli.
        await assert.rejects(
            verifyLocalArtifacts({ appImagePath: fake, version: '4.1.64', feedDir: dir, allowUnsigned: true, quiet: true }),
            /sürüm|beklenen/);

        // Bayt bozulması sha512 denetiminde yakalanmalı.
        const corrupted = Buffer.from(fs.readFileSync(fake));
        corrupted[3000] ^= 0xff;
        fs.writeFileSync(fake, corrupted);
        await assert.rejects(
            verifyLocalArtifacts({ appImagePath: fake, version: '4.1.63', feedDir: dir, allowUnsigned: true, quiet: true }),
            /sha512|bütünlük|uyumsuz/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
