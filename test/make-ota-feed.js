// OTA feed üretici: AppImage için latest-linux.yml + SHA512SUMS yazar (electron-updater
// Generic provider; bkz. docs/RELEASE.md). CLI: node test/make-ota-feed.js <appImage> [surum] [hedefDizin]
// Testler bu dosyayı require edip makeOtaFeed'i doğrudan kullanır (require.main korumalı).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const OtaFeed = require('../src/shared/ota-feed.js');

function sha512File(filePath) {
    const buf = fs.readFileSync(filePath);
    return {
        size: buf.length,
        base64: crypto.createHash('sha512').update(buf).digest('base64'),
        hex: crypto.createHash('sha512').update(buf).digest('hex'),
    };
}

// appImagePath: AppImage dosyası; version: '4.0.0' (tag'den de türetilebilir); outDir: feed dosyalarının yazılacağı dizin.
function makeOtaFeed({ appImagePath, version, tag, outDir, releaseDate, channel = 'latest' }) {
    if (channel !== 'latest' && channel !== 'beta') throw new Error(`geçersiz kanal: ${channel}`);
    if (!appImagePath || !fs.existsSync(appImagePath)) throw new Error('AppImage bulunamadı: ' + appImagePath);
    const ver = version || OtaFeed.parseVersionFromTag(tag || '');
    if (!ver) throw new Error('sürüm çözülemedi (version veya vX.Y.Z tag verin)');
    const fileName = path.basename(appImagePath);
    const out = outDir || path.dirname(appImagePath);
    fs.mkdirSync(out, { recursive: true });
    const { size, base64, hex } = sha512File(appImagePath);
    const yml = OtaFeed.buildLatestLinuxYml({
        version: ver, fileName, size, sha512Base64: base64, releaseDate,
    });
    const sums = OtaFeed.buildSha512Sums([{ fileName, sha512Hex: hex }]);
    const ymlPath = path.join(out, `${channel}-linux.yml`);
    const sumsPath = path.join(out, 'SHA512SUMS');
    fs.writeFileSync(ymlPath, yml, 'utf8');
    fs.writeFileSync(sumsPath, sums, 'utf8');
    return { version: ver, fileName, ymlPath, sumsPath, size, sha512Base64: base64, channel };
}

if (require.main === module) {
    const args = process.argv.slice(2);
    const positional = [];
    let channel = 'latest';
    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--channel') { channel = args[++i] || ''; continue; }
        positional.push(args[i]);
    }
    const [appImage, versionArg, outDirArg] = positional;
    try {
        const tag = process.env.GITHUB_REF_NAME || '';
        const r = makeOtaFeed({ appImagePath: appImage, version: versionArg, tag, outDir: outDirArg, channel });
        console.log(`ok  OTA feed: ${r.ymlPath}`);
        console.log(`ok  SHA512SUMS: ${r.sumsPath} (${r.fileName}, ${r.size} bayt, v${r.version})`);
    } catch (err) {
        console.error('OTA feed üretilemedi:', err.message);
        process.exit(1);
    }
}

module.exports = { makeOtaFeed, sha512File };
